import { basename, extname, join } from "node:path";
import { ensureSafeDownloadDirectory, resolveSafeExistingDownloadPath } from "./config.ts";
import { studioDirectoryForExtension } from "./storage.ts";

export type StudioOperation =
  | "extract_mp3"
  | "to_flac"
  | "to_m4a"
  | "to_opus"
  | "normalize_mp3"
  | "to_mp4"
  | "compress_mp4"
  | "thumbnail"
  | "to_jpg"
  | "to_png"
  | "to_webp";

export interface StudioResult {
  operation: StudioOperation;
  input: string;
  output: string;
  outputSize: number;
  message: string;
}

const AUDIO_EXTENSIONS = new Set([".mp3", ".flac", ".m4a", ".aac", ".opus", ".ogg", ".wav"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi"]);
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".heic"]);

function safeStem(fileName: string): string {
  const stem = basename(fileName, extname(fileName));
  return stem.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 90) || "media";
}

function makeOutputName(stem: string, suffix: string, extension: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${stem} - ${suffix} ${stamp} ${crypto.randomUUID().slice(0, 8)}.${extension}`;
}

function buildArgs(operation: StudioOperation, inputPath: string, outputPath: string): string[] {
  const common = ["-hide_banner", "-loglevel", "error", "-y"];
  switch (operation) {
    case "extract_mp3":
      return [...common, "-i", inputPath, "-vn", "-map_metadata", "0", "-c:a", "libmp3lame", "-q:a", "2", outputPath];
    case "to_flac":
      return [...common, "-i", inputPath, "-vn", "-map_metadata", "0", "-c:a", "flac", outputPath];
    case "to_m4a":
      return [...common, "-i", inputPath, "-vn", "-map_metadata", "0", "-c:a", "aac", "-b:a", "192k", outputPath];
    case "to_opus":
      return [...common, "-i", inputPath, "-vn", "-map_metadata", "0", "-c:a", "libopus", "-b:a", "160k", outputPath];
    case "normalize_mp3":
      return [...common, "-i", inputPath, "-vn", "-map_metadata", "0", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "libmp3lame", "-q:a", "2", outputPath];
    case "to_mp4":
      return [...common, "-i", inputPath, "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outputPath];
    case "compress_mp4":
      return [...common, "-i", inputPath, "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0", "-c:v", "libx264", "-preset", "medium", "-crf", "28", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", outputPath];
    case "thumbnail":
      return AUDIO_EXTENSIONS.has(extname(inputPath).toLowerCase())
        ? [...common, "-i", inputPath, "-map", "0:v:0", "-frames:v", "1", "-q:v", "2", outputPath]
        : [...common, "-ss", "00:00:01", "-i", inputPath, "-frames:v", "1", "-q:v", "2", outputPath];
    case "to_jpg":
      return [...common, "-i", inputPath, "-frames:v", "1", "-q:v", "2", outputPath];
    case "to_png":
      return [...common, "-i", inputPath, "-frames:v", "1", outputPath];
    case "to_webp":
      return [...common, "-i", inputPath, "-frames:v", "1", "-q:v", "80", outputPath];
  }
}


const STUDIO_OUTPUT_EXTENSIONS: Record<StudioOperation, string> = {
  extract_mp3: "mp3", to_flac: "flac", to_m4a: "m4a", to_opus: "opus",
  normalize_mp3: "mp3", to_mp4: "mp4", compress_mp4: "mp4", thumbnail: "jpg",
  to_jpg: "jpg", to_png: "png", to_webp: "webp",
};

/** Returns the extension produced by a Studio operation. */
export function getStudioOutputExtension(operation: StudioOperation): string {
  return STUDIO_OUTPUT_EXTENSIONS[operation];
}

/** Validates a workflow chain before it enters the queue. */
export function validateStudioWorkflow(initialExtension: string, steps: StudioOperation[]): string | null {
  if (steps.length < 2 || steps.length > 4) return "Un workflow debe tener entre 2 y 4 pasos.";
  const audioVideo = new Set(["mp3", "flac", "m4a", "aac", "opus", "ogg", "wav", "mp4", "webm", "mkv", "mov", "m4v", "avi"]);
  const video = new Set(["mp4", "webm", "mkv", "mov", "m4v", "avi"]);
  const image = new Set(["jpg", "jpeg", "png", "webp", "bmp", "gif", "tif", "tiff", "heic"]);
  let current = initialExtension.replace(/^\./, "").toLowerCase();
  for (let index = 0; index < steps.length; index++) {
    const operation = steps[index];
    let compatible = false;
    if (operation === "to_mp4" || operation === "compress_mp4") compatible = video.has(current);
    else if (operation === "thumbnail") compatible = audioVideo.has(current);
    else if (operation === "to_jpg" || operation === "to_png" || operation === "to_webp") compatible = image.has(current);
    else compatible = audioVideo.has(current);
    if (!compatible) return `El paso ${index + 1} (${operation}) no admite una entrada .${current || "desconocida"}.`;
    current = STUDIO_OUTPUT_EXTENSIONS[operation];
  }
  return null;
}

export interface StudioOperationPlan {
  operation: StudioOperation;
  input: string;
  inputPath: string;
  output: string;
  outputPath: string;
  args: string[];
}

export function isStudioOperation(value: unknown): value is StudioOperation {
  return typeof value === "string" && [
    "extract_mp3", "to_flac", "to_m4a", "to_opus", "normalize_mp3",
    "to_mp4", "compress_mp4", "thumbnail", "to_jpg", "to_png", "to_webp",
  ].includes(value);
}

/** Builds a safe FFmpeg plan. Used by both the single-file API and the shared job queue. */
export async function createStudioOperationPlan(
  downloadsDir: string,
  relativePath: string,
  operation: StudioOperation,
): Promise<StudioOperationPlan> {
  const inputPath = await resolveSafeExistingDownloadPath(downloadsDir, relativePath);
  if (!inputPath) throw new Error("La ruta del archivo no es válida.");

  const inputStat = await Deno.stat(inputPath).catch(() => null);
  if (!inputStat?.isFile) throw new Error("No se encontró el archivo seleccionado.");

  const extension = extname(inputPath).toLowerCase();
  const isAudio = AUDIO_EXTENSIONS.has(extension);
  const isVideo = VIDEO_EXTENSIONS.has(extension);
  const isImage = IMAGE_EXTENSIONS.has(extension);

  if (operation === "to_mp4" || operation === "compress_mp4") {
    if (!isVideo) throw new Error("Esta operación requiere un archivo de vídeo.");
  } else if (operation === "to_jpg" || operation === "to_png" || operation === "to_webp") {
    if (!isImage) throw new Error("Esta operación requiere un archivo de imagen.");
  } else if (operation === "thumbnail") {
    if (!isAudio && !isVideo) throw new Error("La extracción de portada requiere audio o vídeo compatible.");
  } else if (!isAudio && !isVideo) {
    throw new Error("El formato del archivo no es compatible con esta herramienta.");
  }

  const outputExtension: Record<StudioOperation, string> = {
    extract_mp3: "mp3", to_flac: "flac", to_m4a: "m4a", to_opus: "opus",
    normalize_mp3: "mp3", to_mp4: "mp4", compress_mp4: "mp4", thumbnail: "jpg",
    to_jpg: "jpg", to_png: "png", to_webp: "webp",
  };
  const suffix: Record<StudioOperation, string> = {
    extract_mp3: "audio MP3", to_flac: "FLAC", to_m4a: "AAC", to_opus: "OPUS",
    normalize_mp3: "MP3 normalizado", to_mp4: "MP4", compress_mp4: "MP4 comprimido",
    thumbnail: "miniatura", to_jpg: "JPG", to_png: "PNG", to_webp: "WebP",
  };

  const studioRelativeDir = studioDirectoryForExtension(inputPath);
  const studioDir = await ensureSafeDownloadDirectory(downloadsDir, studioRelativeDir);
  const outputName = makeOutputName(safeStem(inputPath), suffix[operation], outputExtension[operation]);
  const outputPath = join(studioDir, outputName);
  const args = buildArgs(operation, inputPath, outputPath);
  // FFmpeg writes machine-readable progress to stdout for the shared queue UI.
  args.splice(args.length - 1, 0, "-progress", "pipe:1", "-nostats");

  return {
    operation,
    input: relativePath,
    inputPath,
    output: `${studioRelativeDir}/${outputName}`,
    outputPath,
    args,
  };
}

export async function processMediaFile(
  downloadsDir: string,
  relativePath: string,
  operation: StudioOperation,
): Promise<StudioResult> {
  const plan = await createStudioOperationPlan(downloadsDir, relativePath, operation);
  let result: Deno.CommandOutput;
  try {
    result = await new Deno.Command("ffmpeg", {
      args: plan.args,
      stdout: "piped",
      stderr: "piped",
    }).output();
  } catch (error) {
    throw new Error(`No se pudo ejecutar FFmpeg: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (!result.success) {
    await Deno.remove(plan.outputPath).catch(() => {});
    const stderr = new TextDecoder().decode(result.stderr).trim();
    const detail = stderr.split(/\r?\n/).filter(Boolean).slice(-4).join(" ");
    throw new Error(detail || "FFmpeg no pudo procesar el archivo.");
  }

  const outputStat = await Deno.stat(plan.outputPath).catch(() => null);
  if (!outputStat?.isFile || outputStat.size === 0) {
    throw new Error("FFmpeg terminó, pero no se generó un archivo de salida válido.");
  }

  return {
    operation,
    input: plan.input,
    output: plan.output,
    outputSize: outputStat.size,
    message: `Listo: ${basename(plan.outputPath)}`,
  };
}
