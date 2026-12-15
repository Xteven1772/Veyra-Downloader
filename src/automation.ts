import type { AppSettings, DownloadOptions, ProfileId, ResolutionCap } from "./types.ts";

export type AutomationScheduleType = "once" | "daily" | "weekly" | "interval";

export interface AutomationSchedule {
  type: AutomationScheduleType;
  /** Unix timestamp in milliseconds, used by one-time schedules. */
  runAt?: number;
  /** Local 24-hour time, HH:mm, used by daily and weekly schedules. */
  time?: string;
  /** Local weekday numbers: Sunday = 0, Saturday = 6. */
  weekdays?: number[];
  /** Interval between runs, in minutes. */
  intervalMinutes?: number;
}

export interface AutomationRule extends AutomationSchedule {
  id: string;
  name: string;
  url: string;
  profile: ProfileId;
  enabled: boolean;
  createdAt: number;
  nextRunAt: number | null;
  lastRunAt?: number;
  lastRunStatus?: string;
  lastJobIds?: string[];
}

export interface AutomationCreateInput extends AutomationSchedule {
  name: string;
  url: string;
  profile: ProfileId;
}

interface AutomationJobInput {
  url: string;
  title: string;
  options: DownloadOptions;
}

const VALID_PROFILES = new Set<ProfileId>([
  "video_1080p60", "video_720p60", "music_mp3", "music_flac", "music_m4a", "music_opus",
]);

function parseClock(value: string | undefined): { hours: number; minutes: number } {
  const match = (value ?? "").match(/^(\d{2}):(\d{2})$/);
  if (!match) throw new Error("La hora debe tener el formato HH:mm.");
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error("La hora indicada no es válida.");
  return { hours, minutes };
}

function nextDaily(time: string | undefined, now: number): number {
  const { hours, minutes } = parseClock(time);
  const candidate = new Date(now);
  candidate.setHours(hours, minutes, 0, 0);
  if (candidate.getTime() <= now) candidate.setDate(candidate.getDate() + 1);
  return candidate.getTime();
}

function nextWeekly(time: string | undefined, weekdays: number[] | undefined, now: number): number {
  const { hours, minutes } = parseClock(time);
  const days = [...new Set((weekdays ?? []).map(Number))].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  if (days.length === 0) throw new Error("Selecciona al menos un día de la semana.");
  const candidates = days.map((day) => {
    const candidate = new Date(now);
    const delta = (day - candidate.getDay() + 7) % 7;
    candidate.setDate(candidate.getDate() + delta);
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() <= now) candidate.setDate(candidate.getDate() + 7);
    return candidate.getTime();
  });
  return Math.min(...candidates);
}

export function calculateNextRunAt(schedule: AutomationSchedule, now = Date.now()): number {
  switch (schedule.type) {
    case "once": {
      const runAt = Number(schedule.runAt);
      if (!Number.isFinite(runAt) || runAt <= now) throw new Error("La fecha programada debe estar en el futuro.");
      return runAt;
    }
    case "daily":
      return nextDaily(schedule.time, now);
    case "weekly":
      return nextWeekly(schedule.time, schedule.weekdays, now);
    case "interval": {
      const minutes = Number(schedule.intervalMinutes);
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10080) {
        throw new Error("El intervalo debe estar entre 5 minutos y 7 días.");
      }
      return now + minutes * 60_000;
    }
    default:
      throw new Error("Tipo de programación no válido.");
  }
}

function normalizeRule(value: unknown): AutomationRule | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<AutomationRule>;
  if (
    typeof item.id !== "string" || typeof item.name !== "string" || typeof item.url !== "string" ||
    !VALID_PROFILES.has(item.profile as ProfileId) ||
    !["once", "daily", "weekly", "interval"].includes(String(item.type))
  ) return null;
  return {
    ...item,
    id: item.id,
    name: item.name.slice(0, 80),
    url: item.url,
    profile: item.profile as ProfileId,
    type: item.type as AutomationScheduleType,
    enabled: Boolean(item.enabled),
    createdAt: Number(item.createdAt) || Date.now(),
    nextRunAt: Number.isFinite(item.nextRunAt) ? Number(item.nextRunAt) : null,
    weekdays: Array.isArray(item.weekdays) ? item.weekdays.map(Number).filter((day) => day >= 0 && day <= 6) : undefined,
    lastJobIds: Array.isArray(item.lastJobIds) ? item.lastJobIds.filter((id): id is string => typeof id === "string") : [],
  } as AutomationRule;
}

export class AutomationManager {
  private rules: AutomationRule[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private checking = false;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly getSettings: () => AppSettings,
    private readonly enqueue: (input: AutomationJobInput) => Array<{ id: string }>,
  ) {}

  async init(): Promise<void> {
    let raw: string | null = null;
    try { raw = await Deno.readTextFile(this.filePath); }
    catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) {
        throw new Error(`No se pudo leer automatizaciones.json; el archivo original no se modificó: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) throw new Error("El archivo de automatizaciones no contiene una lista.");
        this.rules = parsed.map(normalizeRule).filter((rule): rule is AutomationRule => rule !== null).slice(0, 100);
      } catch {
        const backupPath = `${this.filePath}.bak`;
        try {
          const backup = JSON.parse(await Deno.readTextFile(backupPath)) as unknown;
          if (!Array.isArray(backup)) throw new Error("El respaldo de automatizaciones no es válido.");
          await Deno.rename(this.filePath, `${this.filePath}.corrupt-${Date.now()}`).catch(() => {});
          await Deno.copyFile(backupPath, this.filePath);
          this.rules = backup.map(normalizeRule).filter((rule): rule is AutomationRule => rule !== null).slice(0, 100);
          console.warn("Veyra: se recuperaron las automatizaciones desde su respaldo.");
        } catch (backupError) {
          const corruptPath = `${this.filePath}.corrupt-${Date.now()}`;
          await Deno.rename(this.filePath, corruptPath).catch(() => {});
          this.rules = [];
          console.error(`Veyra: las automatizaciones estaban dañadas y no había respaldo válido. Se conservó el original como ${corruptPath}; no se sobrescribirá hasta una nueva modificación. ${backupError instanceof Error ? backupError.message : String(backupError)}`);
        }
      }
    }
    this.timer = setInterval(() => void this.processDue(), 15_000);
    await this.processDue();
  }

  getRules(): AutomationRule[] {
    return this.rules.map((rule) => ({ ...rule, weekdays: rule.weekdays ? [...rule.weekdays] : undefined, lastJobIds: [...(rule.lastJobIds ?? [])] }));
  }

  async create(input: AutomationCreateInput): Promise<AutomationRule> {
    if (this.rules.length >= 100) throw new Error("Has alcanzado el límite de 100 automatizaciones.");
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new Error("Escribe un nombre para la automatización.");
    const url = input.url.trim();
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") throw new Error("Solo se admiten enlaces HTTP o HTTPS.");
    if (!VALID_PROFILES.has(input.profile)) throw new Error("Selecciona un perfil válido.");
    const schedule: AutomationSchedule = {
      type: input.type,
      runAt: input.runAt,
      time: input.time,
      weekdays: input.weekdays,
      intervalMinutes: input.intervalMinutes,
    };
    const now = Date.now();
    const rule: AutomationRule = {
      ...schedule,
      id: crypto.randomUUID(),
      name,
      url,
      profile: input.profile,
      enabled: true,
      createdAt: now,
      nextRunAt: calculateNextRunAt(schedule, now),
      weekdays: input.weekdays ? [...new Set(input.weekdays)] : undefined,
    };
    this.rules.unshift(rule);
    await this.persist();
    return { ...rule };
  }

  async setEnabled(id: string, enabled: boolean): Promise<AutomationRule | null> {
    const rule = this.rules.find((entry) => entry.id === id);
    if (!rule) return null;
    if (enabled && rule.type === "once" && (!rule.runAt || rule.runAt <= Date.now())) {
      throw new Error("Esta tarea única ya pasó. Crea una nueva programación.");
    }
    rule.enabled = enabled;
    rule.nextRunAt = enabled ? calculateNextRunAt(rule, Date.now()) : null;
    await this.persist();
    return { ...rule };
  }

  async delete(id: string): Promise<boolean> {
    const before = this.rules.length;
    this.rules = this.rules.filter((rule) => rule.id !== id);
    if (this.rules.length === before) return false;
    await this.persist();
    return true;
  }

  async runNow(id: string): Promise<AutomationRule | null> {
    const rule = this.rules.find((entry) => entry.id === id);
    if (!rule) return null;
    await this.execute(rule, true);
    await this.persist();
    return { ...rule };
  }

  async processDue(now = Date.now()): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const rule of this.rules) {
        if (!rule.enabled || rule.nextRunAt === null || rule.nextRunAt > now) continue;
        await this.execute(rule, false, now);
        await this.persist();
      }
    } finally {
      this.checking = false;
    }
  }

  private async execute(rule: AutomationRule, manual: boolean, now = Date.now()): Promise<void> {
    const settings = this.getSettings();
    try {
      const options: DownloadOptions = {
        profile: rule.profile,
        resolutionCap: settings.defaultResolutionCap as ResolutionCap,
        sponsorBlock: false,
        subtitles: false,
        splitChapters: false,
        embedMetadata: true,
        embedThumbnail: true,
        squareCover: true,
        organizeByArtist: false,
        useArchive: false,
        allowPlaylist: true,
        deliveryMode: "individual",
      };
      const jobs = this.enqueue({ url: rule.url, title: rule.name, options });
      rule.lastRunAt = now;
      rule.lastRunStatus = manual ? "Añadida a la cola manualmente" : "Añadida a la cola automáticamente";
      rule.lastJobIds = jobs.map((job) => job.id);
    } catch (error) {
      rule.lastRunAt = now;
      rule.lastRunStatus = `Error: ${error instanceof Error ? error.message : String(error)}`.slice(0, 240);
    }

    if (rule.type === "once") {
      rule.enabled = false;
      rule.nextRunAt = null;
    } else if (rule.enabled) {
      // Calculate from the current time to avoid a burst of catch-up downloads after downtime.
      rule.nextRunAt = calculateNextRunAt(rule, Math.max(now, Date.now()));
    }
  }

  private async persist(): Promise<void> {
    const snapshot = JSON.stringify(this.rules, null, 2);
    this.persistChain = this.persistChain.catch(() => {}).then(async () => {
      const temporaryPath = `${this.filePath}.${crypto.randomUUID()}.tmp`;
      const backupPath = `${this.filePath}.bak`;
      await Deno.mkdir(this.filePath.replace(/[\\/][^\\/]+$/, ""), { recursive: true });
      try {
        await Deno.writeTextFile(temporaryPath, snapshot, { create: true });
        const existing = await Deno.stat(this.filePath).catch(() => null);
        if (existing?.isFile) await Deno.copyFile(this.filePath, backupPath);
        try { await Deno.rename(temporaryPath, this.filePath); }
        catch (renameError) {
          if (!existing?.isFile) throw renameError;
          await Deno.remove(this.filePath);
          try { await Deno.rename(temporaryPath, this.filePath); }
          catch (replaceError) { await Deno.copyFile(backupPath, this.filePath).catch(() => {}); throw replaceError; }
        }
      } finally { await Deno.remove(temporaryPath).catch(() => {}); }
    });
    await this.persistChain;
  }
}
