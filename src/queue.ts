import { basename, extname, join } from "node:path";
import { HISTORY_PATH, ensureSafeDownloadDirectory, resolveSafeExistingDownloadPath } from "./config.ts";
import {
  buildYtDlpArgs,
  detectPhaseFromLine,
  diagnoseYtDlpError,
  killProcessTree,
  parseFinalFileLine,
  parseProgressLine,
} from "./ytdlp.ts";
import type { AppSettings, DownloadOptions, QueueJob, VideoCompressionOptions } from "./types.ts";
import { createStudioOperationPlan, type StudioOperation } from "./studio.ts";
import { buildCompressionPassArgs, buildCompressionPlan, buildCrfCompressionArgs, normalizeCompressionOptions, parseFfmpegProgressBlock } from "./videoCompression.ts";

export interface CreateCompressionJobInput {
  relativePath: string;
  title?: string;
  options?: Partial<VideoCompressionOptions>;
  telegramChatId?: number;
  telegramStatusMessageId?: number;
}

export interface CreateStudioJobInput {
  relativePath: string;
  operation: StudioOperation;
  title?: string;
}

export interface CreateWorkflowJobInput {
  relativePath: string;
  title?: string;
  workflowName: string;
  steps: StudioOperation[];
}

export interface CreateJobInput {
  url: string;
  title: string;
  thumbnail?: string;
  extractor?: string;
  groupLabel?: string;
  options: DownloadOptions;
}

export type QueueEvent =
  | { type: "snapshot"; jobs: QueueJob[]; paused: boolean }
  | { type: "job_update"; job: QueueJob }
  | { type: "log"; jobId: string; line: string; level: "info" | "error" | "success" }
  | { type: "queue_state"; paused: boolean };

interface ActiveProcess {
  pid: number;
  child: Deno.ChildProcess;
  cancelled: boolean;
}

/** Read the mutable job state through a function so TypeScript does not
 * incorrectly keep a pre-await status narrowing across asynchronous work.
 * Cancellation can be requested by another request while this job is awaiting.
 */
function isJobCancelled(job: QueueJob): boolean {
  return job.status === "cancelled";
}

export class DownloadQueue {
  private jobs: QueueJob[] = [];
  private active = new Map<string, ActiveProcess>();
  /** Jobs doing preflight work (FFprobe) also reserve a concurrency slot. */
  private starting = new Set<string>();
  private paused = false;
  private listeners = new Set<(event: QueueEvent) => void>();
  private getSettings: () => AppSettings;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(getSettings: () => AppSettings) {
    this.getSettings = getSettings;
  }

  async init(): Promise<void> {
    try {
      const raw = await Deno.readTextFile(HISTORY_PATH);
      const parsed = JSON.parse(raw) as QueueJob[];
      if (Array.isArray(parsed)) {
        // Recover interrupted jobs as cancelled/queued safely
        this.jobs = parsed.slice(0, 200).map((j) =>
          j.status === "downloading" || j.status === "processing" || j.status === "analyzing"
            ? { ...j, status: "cancelled", phase: "Interrumpida al reiniciar" }
            : j
        );
      }
    } catch {
      this.jobs = [];
    }
  }

  subscribe(fn: (event: QueueEvent) => void): () => void {
    this.listeners.add(fn);
    fn({ type: "snapshot", jobs: this.getJobs(), paused: this.paused });
    return () => this.listeners.delete(fn);
  }

  getJobs(): QueueJob[] {
    return this.jobs.map((j) => ({ ...j }));
  }

  isPaused(): boolean {
    return this.paused;
  }

  enqueue(items: CreateJobInput[]): QueueJob[] {
    const created: QueueJob[] = items.map((item) => ({
      id: crypto.randomUUID(),
      taskType: "download" as const,
      url: item.url.trim(),
      title: item.title.trim() || item.url.trim(),
      thumbnail: item.thumbnail,
      extractor: item.extractor,
      groupLabel: item.groupLabel,
      options: { ...item.options },
      status: "queued",
      phase: "En espera en la cola",
      progress: 0,
      speed: "—",
      eta: "—",
      totalSize: "—",
      outputFiles: [],
      createdAt: Date.now(),
    }));

    this.jobs.unshift(...created);
    this.trimHistory();
    this.scheduleSave();
    this.broadcastSnapshot();
    this.pump();
    return created;
  }

  enqueueCompression(input: CreateCompressionJobInput): QueueJob {
    return this.enqueueCompressionBatch([input])[0];
  }

  enqueueCompressionBatch(inputs: CreateCompressionJobInput[]): QueueJob[] {
    if (!inputs.length) return [];
    const settings = this.getSettings();
    const batchId = inputs.length > 1 ? crypto.randomUUID() : undefined;
    const created = inputs.map((input, index): QueueJob => {
      const options = normalizeCompressionOptions(input.options);
      const title = input.title?.trim() || basename(input.relativePath);
      return {
        id: crypto.randomUUID(),
        taskType: "video_compression",
        ...(batchId ? { batchId, batchIndex: index + 1, batchTotal: inputs.length } : {}),
        url: `local://compression/${encodeURIComponent(input.relativePath)}`,
        sourceFile: input.relativePath,
        title: `Comprimir: ${title}`,
        options: {
          profile: settings.defaultProfile,
          resolutionCap: settings.defaultResolutionCap,
          sponsorBlock: false,
          subtitles: false,
          splitChapters: false,
          embedMetadata: true,
          embedThumbnail: false,
          squareCover: false,
          organizeByArtist: false,
          useArchive: false,
        },
        compressionOptions: options,
        ...(input.telegramChatId ? { telegramChatId: input.telegramChatId } : {}),
        ...(input.telegramStatusMessageId ? { telegramStatusMessageId: input.telegramStatusMessageId } : {}),
        status: "queued",
        phase: "En espera en la cola de procesamiento",
        progress: 0,
        speed: "—",
        eta: "—",
        totalSize: "—",
        outputFiles: [],
        createdAt: Date.now(),
      };
    });
    // Queue is displayed newest-first but consumed oldest-first.
    this.jobs.unshift(...created.slice().reverse());
    this.trimHistory();
    this.scheduleSave();
    this.broadcastSnapshot();
    this.pump();
    return created.map((job) => ({ ...job }));
  }

  enqueueStudioBatch(inputs: CreateStudioJobInput[]): QueueJob[] {
    if (!inputs.length) return [];
    const settings = this.getSettings();
    const batchId = inputs.length > 1 ? crypto.randomUUID() : undefined;
    const created = inputs.map((input, index): QueueJob => ({
      id: crypto.randomUUID(),
      taskType: "studio_operation",
      studioOperation: input.operation,
      sourceFile: input.relativePath,
      ...(batchId ? { batchId, batchIndex: index + 1, batchTotal: inputs.length } : {}),
      url: `local://studio/${encodeURIComponent(input.relativePath)}`,
      title: `${studioOperationLabel(input.operation)}: ${input.title?.trim() || basename(input.relativePath)}`,
      options: {
        profile: settings.defaultProfile,
        resolutionCap: settings.defaultResolutionCap,
        sponsorBlock: false,
        subtitles: false,
        splitChapters: false,
        embedMetadata: true,
        embedThumbnail: false,
        squareCover: false,
        organizeByArtist: false,
        useArchive: false,
      },
      status: "queued",
      phase: "En espera en el lote de Studio",
      progress: 0,
      speed: "—",
      eta: "—",
      totalSize: "—",
      outputFiles: [],
      createdAt: Date.now(),
    }));
    this.jobs.unshift(...created.slice().reverse());
    this.trimHistory();
    this.scheduleSave();
    this.broadcastSnapshot();
    this.pump();
    return created.map((job) => ({ ...job }));
  }

  enqueueWorkflowBatch(inputs: CreateWorkflowJobInput[]): QueueJob[] {
    if (!inputs.length) return [];
    const settings = this.getSettings();
    const batchId = inputs.length > 1 ? crypto.randomUUID() : undefined;
    const created = inputs.map((input, index): QueueJob => ({
      id: crypto.randomUUID(),
      taskType: "workflow",
      workflowName: input.workflowName,
      workflowSteps: [...input.steps],
      sourceFile: input.relativePath,
      ...(batchId ? { batchId, batchIndex: index + 1, batchTotal: inputs.length } : {}),
      url: `local://workflow/${encodeURIComponent(input.relativePath)}`,
      title: `${input.workflowName}: ${input.title?.trim() || basename(input.relativePath)}`,
      options: {
        profile: settings.defaultProfile, resolutionCap: settings.defaultResolutionCap,
        sponsorBlock: false, subtitles: false, splitChapters: false, embedMetadata: true,
        embedThumbnail: false, squareCover: false, organizeByArtist: false, useArchive: false,
      },
      status: "queued", phase: "En espera en Workflow", progress: 0, speed: "—", eta: "—",
      totalSize: "—", outputFiles: [], createdAt: Date.now(),
    }));
    this.jobs.unshift(...created.slice().reverse());
    this.trimHistory();
    this.scheduleSave();
    this.broadcastSnapshot();
    this.pump();
    return created.map((job) => ({ ...job }));
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.broadcast({ type: "queue_state", paused: this.paused });
    if (!paused) this.pump();
  }

  async cancelJob(id: string): Promise<boolean> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return false;

    const proc = this.active.get(id);
    if (proc) {
      proc.cancelled = true;
      await killProcessTree(proc.pid, proc.child);
      this.active.delete(id);
    }

    if (job.status === "queued" || job.status === "analyzing" || job.status === "downloading" || job.status === "processing") {
      job.status = "cancelled";
      job.phase = "Cancelada por el usuario";
      job.speed = "—";
      job.eta = "—";
      job.finishedAt = Date.now();
      this.scheduleSave();
      this.broadcast({ type: "job_update", job: { ...job } });
      this.pump();
    }
    return true;
  }

  retryJob(id: string): boolean {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || (job.status !== "failed" && job.status !== "cancelled")) return false;
    job.status = "queued";
    job.phase = "En espera (reintento)";
    job.progress = 0;
    job.speed = "—";
    job.eta = "—";
    job.error = undefined;
    job.errorCauses = undefined;
    job.errorTips = undefined;
    job.startedAt = undefined;
    job.finishedAt = undefined;
    this.scheduleSave();
    this.broadcast({ type: "job_update", job: { ...job } });
    this.pump();
    return true;
  }

  prioritizeJob(id: string): boolean {
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx <= 0 || this.jobs[idx].status !== "queued") return false;
    const [job] = this.jobs.splice(idx, 1);
    // Place right after currently running jobs or at the top of queued items
    const firstQueuedIdx = this.jobs.findIndex((j) => j.status === "queued");
    if (firstQueuedIdx === -1) {
      this.jobs.unshift(job);
    } else {
      this.jobs.splice(firstQueuedIdx, 0, job);
    }
    this.scheduleSave();
    this.broadcastSnapshot();
    return true;
  }

  removeJob(id: string): boolean {
    if (this.active.has(id)) return false;
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) => j.id !== id);
    if (this.jobs.length === before) return false;
    this.scheduleSave();
    this.broadcastSnapshot();
    return true;
  }

  clearFinished(): number {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((j) =>
      j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing"
    );
    const removed = before - this.jobs.length;
    if (removed > 0) {
      this.scheduleSave();
      this.broadcastSnapshot();
    }
    return removed;
  }

  pump(): void {
    if (this.paused) return;
    const settings = this.getSettings();
    const maxConcurrent = Math.max(1, settings.maxConcurrent);

    while (this.active.size + this.starting.size < maxConcurrent) {
      // Pick oldest queued job (FIFO among queued, while keeping newest at top in UI)
      const queuedJobs = this.jobs.filter((j) => j.status === "queued");
      const next = queuedJobs[queuedJobs.length - 1];
      if (!next) break;
      if (next.taskType === "video_compression" || next.taskType === "studio_operation" || next.taskType === "workflow") this.starting.add(next.id);
      void this.runJob(next);
    }
  }

  private async runJob(job: QueueJob): Promise<void> {
    const settings = this.getSettings();
    if (job.taskType === "video_compression") {
      await this.runCompressionJob(job, settings);
      return;
    }
    if (job.taskType === "studio_operation") {
      await this.runStudioJob(job, settings);
      return;
    }
    if (job.taskType === "workflow") {
      await this.runWorkflowJob(job, settings);
      return;
    }
    job.status = "analyzing";
    job.phase = "Iniciando motor yt-dlp...";
    job.startedAt = Date.now();
    this.broadcast({ type: "job_update", job: { ...job } });

    const args = buildYtDlpArgs(job, settings);
    this.emitLog(job.id, `$ yt-dlp ${args.join(" ")}`, "info");

    let child: Deno.ChildProcess;
    try {
      const command = new Deno.Command("yt-dlp", {
        args,
        stdout: "piped",
        stderr: "piped",
      });
      child = command.spawn();
    } catch (err) {
      job.status = "failed";
      job.phase = "No se pudo ejecutar yt-dlp";
      const d = diagnoseYtDlpError(`yt-dlp program not found: ${String(err)}`);
      job.error = "No se pudo ejecutar yt-dlp.";
      job.errorCauses = d.causes;
      job.errorTips = d.tips;
      job.finishedAt = Date.now();
      this.scheduleSave();
      this.broadcast({ type: "job_update", job: { ...job } });
      this.pump();
      return;
    }

    const procState: ActiveProcess = { pid: child.pid, child, cancelled: false };
    this.active.set(job.id, procState);
    this.starting.delete(job.id);

    const stderrLines: string[] = [];

    const readStream = async (stream: ReadableStream<Uint8Array>, isStderr: boolean) => {
      const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            this.handleOutputLine(job, line, isStderr, stderrLines, settings);
          }
        }
        if (buffer.trim()) {
          this.handleOutputLine(job, buffer.trim(), isStderr, stderrLines, settings);
        }
      } catch {
        // Stream closed on cancellation
      }
    };

    await Promise.all([
      readStream(child.stdout, false),
      readStream(child.stderr, true),
    ]);

    const status = await child.status;
    this.active.delete(job.id);

    if (procState.cancelled) {
      this.pump();
      return;
    }

    if (status.success) {
      job.status = "completed";
      job.progress = 100;
      job.speed = "—";
      job.eta = "00:00";
      job.phase = job.outputFiles?.length
        ? "Completado y listo para reproducir"
        : "Completado (sin cambios / ya estaba en historial)";
      job.finishedAt = Date.now();
      this.emitLog(job.id, `✓ ${job.title} completado.`, "success");
    } else {
      job.status = "failed";
      job.speed = "—";
      job.eta = "—";
      const d = diagnoseYtDlpError(stderrLines.join("\n"));
      job.error = d.summary;
      job.errorCauses = d.causes;
      job.errorTips = d.tips;
      job.phase = "Error en descarga";
      job.finishedAt = Date.now();
      this.emitLog(job.id, `✗ Error: ${job.error}`, "error");
      this.emitLog(job.id, `Posibles motivos: ${d.causes.join(" | ")}`, "error");
      this.emitLog(job.id, `Prueba esto: ${d.tips.join(" | ")}`, "info");
    }

    this.scheduleSave();
    this.broadcast({ type: "job_update", job: { ...job } });
    this.pump();
  }

  private async runStudioJob(job: QueueJob, settings: AppSettings): Promise<void> {
    let outputPath = "";
    try {
      const operation = job.studioOperation;
      const sourceRelative = job.sourceFile ?? "";
      if (!operation) throw new Error("El trabajo no tiene una operación Studio válida.");
      job.status = "analyzing";
      job.phase = "Preparando archivo para Studio…";
      job.startedAt = Date.now();
      this.broadcast({ type: "job_update", job: { ...job } });

      const plan = await createStudioOperationPlan(settings.downloadsDir, sourceRelative, operation);
      outputPath = plan.outputPath;
      if (isJobCancelled(job)) return;

      let duration = 0;
      const ext = extname(plan.inputPath).toLowerCase();
      const probeSupported = [".mp3", ".flac", ".m4a", ".aac", ".opus", ".ogg", ".wav", ".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi"].includes(ext);
      if (probeSupported) {
        job.phase = "Analizando duración con FFprobe…";
        this.broadcast({ type: "job_update", job: { ...job } });
        const probeChild = new Deno.Command("ffprobe", {
          args: ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", plan.inputPath],
          stdout: "piped",
          stderr: "piped",
        }).spawn();
        const probeState: ActiveProcess = { pid: probeChild.pid, child: probeChild, cancelled: false };
        this.active.set(job.id, probeState);
        this.starting.delete(job.id);
        const [stdout, , status] = await Promise.all([
          new Response(probeChild.stdout).text(),
          new Response(probeChild.stderr).text(),
          probeChild.status,
        ]);
        if (this.active.get(job.id) === probeState) this.active.delete(job.id);
        if (probeState.cancelled || isJobCancelled(job)) return;
        this.starting.add(job.id);
        if (status.success) duration = Number(stdout.trim()) || 0;
      }
      if (isJobCancelled(job)) return;

      const result = await this.runFfmpegPhase(
        job,
        plan.args,
        `Studio · ${studioOperationLabel(operation)}`,
        duration,
        0,
        99,
      );
      if (result.cancelled || isJobCancelled(job)) return;
      if (!result.success) throw new Error(result.error || "FFmpeg no pudo completar la operación.");

      const outputStat = await Deno.stat(outputPath).catch(() => null);
      if (!outputStat?.isFile || outputStat.size <= 0) {
        throw new Error("FFmpeg terminó, pero no generó un archivo de salida válido.");
      }
      job.outputFile = plan.output;
      job.outputFiles = [plan.output];
      job.totalSize = formatQueueBytes(outputStat.size);
      job.status = "completed";
      job.progress = 100;
      job.speed = "—";
      job.eta = "00:00";
      job.phase = `Studio completado · ${studioOperationLabel(operation)}`;
      job.finishedAt = Date.now();
      this.emitLog(job.id, `✓ ${plan.input} → ${plan.output} (${job.totalSize})`, "success");
    } catch (error) {
      const proc = this.active.get(job.id);
      if (proc) {
        proc.cancelled = true;
        await killProcessTree(proc.pid, proc.child).catch(() => {});
        this.active.delete(job.id);
      }
      if (job.status !== "cancelled") {
        job.status = "failed";
        job.phase = "Error en Studio";
        job.error = error instanceof Error ? error.message : String(error);
        job.speed = "—";
        job.eta = "—";
        job.finishedAt = Date.now();
        this.emitLog(job.id, `✗ ${job.error}`, "error");
      }
      if (outputPath) await Deno.remove(outputPath).catch(() => {});
    } finally {
      this.starting.delete(job.id);
      if (isJobCancelled(job) && outputPath) await Deno.remove(outputPath).catch(() => {});
      this.scheduleSave();
      this.broadcast({ type: "job_update", job: { ...job } });
      this.pump();
    }
  }

  private async runWorkflowJob(job: QueueJob, settings: AppSettings): Promise<void> {
    const steps = job.workflowSteps ?? [];
    let currentRelative = job.sourceFile ?? "";
    let activeOutput = "";
    const outputs: string[] = [];
    try {
      if (steps.length < 2 || steps.length > 4) throw new Error("El workflow no tiene una cantidad válida de pasos.");
      job.startedAt = Date.now();
      job.status = "analyzing";
      this.broadcast({ type: "job_update", job: { ...job } });

      for (let index = 0; index < steps.length; index++) {
        if (isJobCancelled(job)) return;
        const operation = steps[index];
        const plan = await createStudioOperationPlan(settings.downloadsDir, currentRelative, operation);
        activeOutput = plan.outputPath;
        if (isJobCancelled(job)) return;
        const span = 100 / steps.length;
        job.phase = `Workflow · paso ${index + 1}/${steps.length}: ${studioOperationLabel(operation)}`;
        job.progress = Math.max(job.progress, index * span);
        job.status = "analyzing";
        this.broadcast({ type: "job_update", job: { ...job } });

        let duration = 0;
        const probeChild = new Deno.Command("ffprobe", {
          args: ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", plan.inputPath],
          stdout: "piped", stderr: "piped",
        }).spawn();
        const probeState: ActiveProcess = { pid: probeChild.pid, child: probeChild, cancelled: false };
        this.active.set(job.id, probeState);
        this.starting.delete(job.id);
        const [probeOut, , probeStatus] = await Promise.all([
          new Response(probeChild.stdout).text(),
          new Response(probeChild.stderr).text(),
          probeChild.status,
        ]);
        if (this.active.get(job.id) === probeState) this.active.delete(job.id);
        if (probeState.cancelled || isJobCancelled(job)) return;
        this.starting.add(job.id);
        if (probeStatus.success) duration = Number(probeOut.trim()) || 0;

        const result = await this.runFfmpegPhase(
          job, plan.args, `Workflow · ${index + 1}/${steps.length} · ${studioOperationLabel(operation)}`,
          duration, index * span, span,
        );
        if (result.cancelled || isJobCancelled(job)) return;
        if (!result.success) throw new Error(result.error || `Falló el paso ${index + 1}: ${operation}.`);
        const outputStat = await Deno.stat(plan.outputPath).catch(() => null);
        if (!outputStat?.isFile || outputStat.size <= 0) throw new Error(`El paso ${index + 1} no generó una salida válida.`);
        outputs.push(plan.output);
        job.outputFiles = [...outputs];
        job.outputFile = plan.output;
        job.totalSize = formatQueueBytes(outputStat.size);
        job.progress = Math.min(99, (index + 1) * span);
        currentRelative = plan.output;
        activeOutput = "";
        this.emitLog(job.id, `✓ Paso ${index + 1}/${steps.length}: ${plan.output}`, "success");
      }

      job.status = "completed";
      job.progress = 100;
      job.speed = "—";
      job.eta = "00:00";
      job.phase = `Workflow completado · ${steps.length} pasos`;
      job.finishedAt = Date.now();
      this.emitLog(job.id, `✓ Workflow «${job.workflowName || "Workflow"}» completado.`, "success");
    } catch (error) {
      if (job.status !== "cancelled") {
        job.status = "failed";
        job.phase = "Error en Workflow";
        job.error = error instanceof Error ? error.message : String(error);
        job.speed = "—"; job.eta = "—"; job.finishedAt = Date.now();
        this.emitLog(job.id, `✗ ${job.error}`, "error");
      }
      if (activeOutput) await Deno.remove(activeOutput).catch(() => {});
    } finally {
      this.starting.delete(job.id);
      if (isJobCancelled(job) && activeOutput) await Deno.remove(activeOutput).catch(() => {});
      this.scheduleSave();
      this.broadcast({ type: "job_update", job: { ...job } });
      this.pump();
    }
  }

  private async runCompressionJob(job: QueueJob, settings: AppSettings): Promise<void> {
    const sourceRelative = job.sourceFile ?? "";
    let outputPath = "";
    let passLogPath = "";
    try {
      job.status = "analyzing";
      job.phase = "Analizando vídeo con FFprobe…";
      job.startedAt = Date.now();
      this.broadcast({ type: "job_update", job: { ...job } });

      const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, sourceRelative);
      if (isJobCancelled(job)) return;
      if (!inputPath) throw new Error("La ruta del vídeo no es válida o sale de la biblioteca de Veyra.");
      const inputStat = await Deno.stat(inputPath).catch(() => null);
      if (isJobCancelled(job)) return;
      if (!inputStat?.isFile) throw new Error("No se encontró el vídeo seleccionado.");
      const videoExtensions = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi"]);
      if (!videoExtensions.has(extname(inputPath).toLowerCase())) {
        throw new Error("La compresión requiere un archivo de vídeo compatible.");
      }

      if (isJobCancelled(job)) return;
      // Track FFprobe as an active process so cancellation also works during preflight.
      const probeChild = new Deno.Command("ffprobe", {
        args: ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", inputPath],
        stdout: "piped",
        stderr: "piped",
      }).spawn();
      const probeState: ActiveProcess = { pid: probeChild.pid, child: probeChild, cancelled: false };
      this.active.set(job.id, probeState);
      this.starting.delete(job.id);
      const [probeStdout, probeStderr, probeStatus] = await Promise.all([
        new Response(probeChild.stdout).text(),
        new Response(probeChild.stderr).text(),
        probeChild.status,
      ]);
      if (this.active.get(job.id) === probeState) this.active.delete(job.id);
      if (probeState.cancelled || isJobCancelled(job)) return;
      // Reserve the same queue slot between FFprobe and the first FFmpeg pass.
      this.starting.add(job.id);
      if (!probeStatus.success) {
        throw new Error(`FFprobe no pudo analizar el vídeo seleccionado.${probeStderr.trim() ? ` ${probeStderr.trim().slice(-500)}` : ""}`);
      }
      const media = JSON.parse(probeStdout) as {
        format?: { duration?: string };
        streams?: Array<{ codec_type?: string }>;
      };
      const duration = Number(media.format?.duration);
      const hasVideo = media.streams?.some((stream) => stream.codec_type === "video") ?? false;
      const hasAudio = media.streams?.some((stream) => stream.codec_type === "audio") ?? false;
      if (!hasVideo) throw new Error("El archivo no contiene una pista de vídeo.");

      const compressionOptions = job.compressionOptions ?? { profile: "balanced" as const };
      const plan = buildCompressionPlan(duration, hasAudio, compressionOptions);
      if (isJobCancelled(job)) return;
      const outputDir = await ensureSafeDownloadDirectory(settings.downloadsDir, "Estudio/Videos");
      if (isJobCancelled(job)) return;
      const stem = basename(inputPath, extname(inputPath))
        .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_")
        .replace(/\s+/g, " ").trim().slice(0, 80) || "video";
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const outputName = `${stem} - ${plan.profile} ${stamp} ${job.id.slice(0, 8)}.mp4`;
      outputPath = join(outputDir, outputName);
      passLogPath = join(outputDir, `.veyra-pass-${job.id}`);
      const relativeOutput = `Estudio/Videos/${outputName}`;
      const nullOutput = Deno.build.os === "windows" ? "NUL" : "/dev/null";

      if (plan.twoPass) {
        // First pass allocates roughly half of the visible progress; second pass completes it.
        const firstArgs = buildCompressionPassArgs(inputPath, outputPath, passLogPath, plan, 1, nullOutput);
        const first = await this.runFfmpegPhase(job, firstArgs, "Analizando y calculando bitrate (1/2)", duration, 0, 45);
        if (first.cancelled) return;
        if (!first.success) throw new Error(first.error || "FFmpeg falló durante la primera pasada.");

        const secondArgs = buildCompressionPassArgs(inputPath, outputPath, passLogPath, plan, 2, nullOutput);
        const second = await this.runFfmpegPhase(job, secondArgs, "Codificando vídeo (2/2)", duration, 45, 54);
        if (second.cancelled) return;
        if (!second.success) throw new Error(second.error || "FFmpeg falló durante la segunda pasada.");

        let actualStat = await Deno.stat(outputPath).catch(() => null);
        if (!actualStat?.isFile || actualStat.size <= 0) throw new Error("FFmpeg no generó un archivo de salida válido.");
        // Two adaptive retries cover container overhead and bitrate variance. The final
        // file is still checked below; Veyra never uploads it when it remains over target.
        for (let attempt = 1; plan.targetBytes && actualStat.size > plan.targetBytes && attempt <= 2; attempt++) {
          const ratio = Math.max(0.5, Math.min(0.86, (plan.targetBytes / actualStat.size) * 0.84));
          const previousVideoBitrate = plan.videoBitrateKbps ?? 500;
          const nextBitrate = Math.max(100, Math.floor(previousVideoBitrate * ratio));
          const previousAudioBitrate = plan.audioBitrateKbps;
          const nextAudioBitrate = attempt === 1 ? Math.min(96, previousAudioBitrate) : Math.min(64, previousAudioBitrate);
          if (nextBitrate >= previousVideoBitrate && nextAudioBitrate >= previousAudioBitrate) break;
          plan.videoBitrateKbps = nextBitrate;
          plan.audioBitrateKbps = nextAudioBitrate;
          job.phase = `Ajustando bitrate para respetar el objetivo (${attempt}/2)…`;
          job.progress = 99;
          this.broadcast({ type: "job_update", job: { ...job } });
          const retryFirst = await this.runFfmpegPhase(
            job,
            buildCompressionPassArgs(inputPath, outputPath, passLogPath, plan, 1, nullOutput),
            `Recalculando compresión (${attempt}/2 · pasada 1)`, duration, 90, 4,
          );
          if (retryFirst.cancelled) return;
          if (!retryFirst.success) throw new Error(retryFirst.error || "Falló el ajuste de tamaño (primera pasada).");
          const retrySecond = await this.runFfmpegPhase(
            job,
            buildCompressionPassArgs(inputPath, outputPath, passLogPath, plan, 2, nullOutput),
            `Aplicando compresión ajustada (${attempt}/2 · pasada 2)`, duration, 94, 5,
          );
          if (retrySecond.cancelled) return;
          if (!retrySecond.success) throw new Error(retrySecond.error || "Falló el ajuste de tamaño (segunda pasada).");
          actualStat = await Deno.stat(outputPath).catch(() => null);
          if (!actualStat?.isFile || actualStat.size <= 0) throw new Error("FFmpeg no generó un archivo de salida válido durante el ajuste.");
        }
      } else {
        const args = buildCrfCompressionArgs(inputPath, outputPath, plan);
        const result = await this.runFfmpegPhase(job, args, "Comprimiendo vídeo", duration, 0, 99);
        if (result.cancelled) return;
        if (!result.success) throw new Error(result.error || "FFmpeg no pudo comprimir el vídeo.");
      }

      const outputStat = await Deno.stat(outputPath).catch(() => null);
      if (isJobCancelled(job)) return;
      if (!outputStat?.isFile || outputStat.size <= 0) throw new Error("La compresión terminó, pero el archivo generado está vacío.");
      const targetMet = !plan.targetBytes || outputStat.size <= plan.targetBytes;
      job.outputFile = relativeOutput;
      job.outputFiles = [relativeOutput];
      job.totalSize = formatQueueBytes(outputStat.size);
      job.status = "completed";
      job.progress = 100;
      job.speed = "—";
      job.eta = "00:00";
      job.phase = plan.targetBytes && !targetMet
        ? `Completado, pero supera el objetivo de ${Math.round(plan.targetBytes / 1_000_000)} MB`
        : `Compresión completada · perfil ${plan.profile}`;
      job.finishedAt = Date.now();
      this.emitLog(job.id, `✓ Vídeo comprimido: ${relativeOutput} (${job.totalSize})`, "success");
    } catch (error) {
      const proc = this.active.get(job.id);
      if (proc) {
        proc.cancelled = true;
        await killProcessTree(proc.pid, proc.child).catch(() => {});
        this.active.delete(job.id);
      }
      job.status = "failed";
      job.phase = "Error de compresión";
      job.error = error instanceof Error ? error.message : String(error);
      job.speed = "—";
      job.eta = "—";
      job.finishedAt = Date.now();
      if (outputPath) await Deno.remove(outputPath).catch(() => {});
      this.emitLog(job.id, `✗ ${job.error}`, "error");
    } finally {
      this.starting.delete(job.id);
      if (isJobCancelled(job) && outputPath) await Deno.remove(outputPath).catch(() => {});
      if (passLogPath) {
        for (const suffix of ["", ".log", ".log.mbtree", "-0.log", "-0.log.mbtree"]) {
          await Deno.remove(`${passLogPath}${suffix}`).catch(() => {});
        }
      }
      this.scheduleSave();
      this.broadcast({ type: "job_update", job: { ...job } });
      this.pump();
    }
  }

  private async runFfmpegPhase(
    job: QueueJob,
    args: string[],
    phase: string,
    durationSeconds: number,
    progressStart: number,
    progressSpan: number,
  ): Promise<{ success: boolean; cancelled: boolean; error?: string }> {
    if (isJobCancelled(job)) return { success: false, cancelled: true };
    job.status = "processing";
    job.phase = phase;
    this.broadcast({ type: "job_update", job: { ...job } });

    let child: Deno.ChildProcess;
    try {
      child = new Deno.Command("ffmpeg", { args, stdout: "piped", stderr: "piped" }).spawn();
    } catch (error) {
      return { success: false, cancelled: false, error: `No se pudo iniciar FFmpeg: ${error instanceof Error ? error.message : String(error)}` };
    }
    const procState: ActiveProcess = { pid: child.pid, child, cancelled: false };
    this.active.set(job.id, procState);
    this.starting.delete(job.id);
    const stderrLines: string[] = [];

    const readProgress = async () => {
      const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          let block: string[] = [];
          for (const line of lines) {
            block.push(line);
            if (line.startsWith("progress=")) {
              const parsed = parseFfmpegProgressBlock(block.join("\n"));
              block = [];
              if (parsed.outTimeSeconds !== undefined && durationSeconds > 0) {
                const fraction = Math.max(0, Math.min(1, parsed.outTimeSeconds / durationSeconds));
                job.progress = Math.max(job.progress, Math.min(99, progressStart + fraction * progressSpan));
                if (parsed.speed) job.speed = parsed.speed;
                const elapsed = (Date.now() - (job.startedAt ?? Date.now())) / 1000;
                const remaining = job.progress > 0 ? elapsed * (100 - job.progress) / job.progress : 0;
                job.eta = Number.isFinite(remaining) && remaining > 0 ? formatQueueDuration(remaining) : "—";
                if (parsed.totalBytes && parsed.totalBytes > 0) job.totalSize = formatQueueBytes(parsed.totalBytes);
                this.broadcast({ type: "job_update", job: { ...job } });
              }
            }
          }
        }
      } catch {
        // The reader can close early when the process is cancelled.
      }
    };
    const readErrors = async () => {
      const reader = child.stderr.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) if (line.trim()) {
            stderrLines.push(line.trim());
            if (stderrLines.length > 30) stderrLines.shift();
          }
        }
        if (buffer.trim()) stderrLines.push(buffer.trim());
      } catch {
        // Expected on forced termination.
      }
    };

    await Promise.all([readProgress(), readErrors()]);
    const status = await child.status;
    if (this.active.get(job.id) === procState) this.active.delete(job.id);
    if (procState.cancelled || isJobCancelled(job)) return { success: false, cancelled: true };
    // Keep this job's concurrency slot while its next phase/final validation starts.
    this.starting.add(job.id);
    return {
      success: status.success,
      cancelled: false,
      ...(!status.success ? { error: stderrLines.slice(-5).join(" ") || `FFmpeg terminó con código ${status.code}.` } : {}),
    };
  }

  private handleOutputLine(
    job: QueueJob,
    line: string,
    isStderr: boolean,
    stderrLines: string[],
    settings: AppSettings,
  ): void {
    const finalFile = parseFinalFileLine(line, settings.downloadsDir);
    if (finalFile) {
      job.outputFile = finalFile;
      if (!job.outputFiles) job.outputFiles = [];
      if (!job.outputFiles.includes(finalFile)) {
        job.outputFiles.push(finalFile);
      }
      this.emitLog(job.id, `Archivo guardado: ${finalFile}`, "success");
      this.broadcast({ type: "job_update", job: { ...job } });
      return;
    }

    const snap = parseProgressLine(line);
    if (snap) {
      job.status = snap.status === "finished" ? "processing" : "downloading";
      job.progress = snap.status === "finished" ? 99 : snap.progress;
      job.speed = snap.speed;
      job.eta = snap.eta;
      if (snap.totalSize !== "—") job.totalSize = snap.totalSize;
      job.phase = snap.status === "finished"
        ? "Procesando archivo..."
        : "Descargando flujo";
      this.broadcast({ type: "job_update", job: { ...job } });
      return;
    }

    if (isStderr) {
      stderrLines.push(line);
      if (stderrLines.length > 50) stderrLines.shift();
      this.emitLog(job.id, line, "error");
    } else {
      const detectedPhase = detectPhaseFromLine(line);
      if (detectedPhase) {
        if (detectedPhase.includes("FFmpeg") || detectedPhase.includes("Incrustando") || detectedPhase.includes("Dividiendo")) {
          job.status = "processing";
        }
        job.phase = detectedPhase;
        this.broadcast({ type: "job_update", job: { ...job } });
      }
      this.emitLog(job.id, line, "info");
    }
  }

  /** Quita de un trabajo las referencias a archivos que ya no existen (p. ej. borrados tras enviarse por Telegram). */
  releaseOutputs(jobIds: string[], note: string): void {
    for (const id of jobIds) {
      const job = this.jobs.find((j) => j.id === id);
      if (!job) continue;
      job.outputFile = undefined;
      job.outputFiles = [];
      job.phase = note;
      this.broadcast({ type: "job_update", job: { ...job } });
    }
    this.scheduleSave();
  }

  /** Actualiza la ruta de un archivo que se movió (de la carpeta temporal a la biblioteca). */
  relocateOutput(jobId: string, oldRel: string, newRel: string): void {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return;
    if (job.outputFile === oldRel) job.outputFile = newRel;
    if (job.outputFiles) job.outputFiles = job.outputFiles.map((f) => (f === oldRel ? newRel : f));
    this.broadcast({ type: "job_update", job: { ...job } });
    this.scheduleSave();
  }

  private emitLog(jobId: string, line: string, level: "info" | "error" | "success"): void {
    this.broadcast({ type: "log", jobId, line, level });
  }

  private broadcastSnapshot(): void {
    this.broadcast({ type: "snapshot", jobs: this.getJobs(), paused: this.paused });
  }

  private broadcast(event: QueueEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore stale listener errors
      }
    }
  }

  private trimHistory(): void {
    if (this.jobs.length > 200) {
      this.jobs = this.jobs.slice(0, 200);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== undefined) return;
    this.saveTimer = setTimeout(async () => {
      this.saveTimer = undefined;
      try {
        await Deno.writeTextFile(HISTORY_PATH, JSON.stringify(this.jobs, null, 2));
      } catch {
        // Ignore persistence write error
      }
    }, 500);
  }
}

function formatQueueBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatQueueDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function studioOperationLabel(operation: StudioOperation): string {
  const labels: Record<StudioOperation, string> = {
    extract_mp3: "Extraer MP3", to_flac: "Convertir a FLAC", to_m4a: "Convertir a M4A",
    to_opus: "Convertir a OPUS", normalize_mp3: "Normalizar MP3", to_mp4: "Convertir a MP4",
    compress_mp4: "Comprimir MP4", thumbnail: "Extraer miniatura", to_jpg: "Convertir a JPG",
    to_png: "Convertir a PNG", to_webp: "Convertir a WebP",
  };
  return labels[operation];
}
