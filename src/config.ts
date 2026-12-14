import { join, normalize, resolve, relative, isAbsolute } from "node:path";
import type { AppSettings, ProfileMeta } from "./types.ts";

/** Subcarpeta de trabajo (dentro de la carpeta de descargas) para lo que se envía por Telegram y luego se borra. */
export const TELEGRAM_TMP_DIR = ".telegram-tmp";

export const PROJECT_ROOT = resolve(Deno.env.get("VEYRA_PROJECT_ROOT")?.trim() || Deno.cwd());
export const DATA_DIR = join(PROJECT_ROOT, "data");
export const SETTINGS_PATH = join(DATA_DIR, "settings.json");
export const HISTORY_PATH = join(DATA_DIR, "history.json");
export const ARCHIVE_PATH = join(DATA_DIR, "archive.txt");

export const PROFILES: ProfileMeta[] = [
  {
    id: "video_1080p60",
    label: "Video Pro 1080p 60fps",
    shortLabel: "MP4 1080p60",
    kind: "video",
    badge: "1080p • 60fps",
    description: "MP4 universal hasta 1080p a 60fps con audio óptimo, miniatura y capítulos.",
  },
  {
    id: "video_720p60",
    label: "Video Ligero 720p 60fps",
    shortLabel: "MP4 720p60",
    kind: "video",
    badge: "720p • 60fps",
    description: "Más rápido y liviano para celular o ahorrar espacio manteniendo 60fps.",
  },
  {
    id: "music_mp3",
    label: "Música Pro MP3",
    shortLabel: "MP3 VBR",
    kind: "audio",
    badge: "Alta calidad VBR",
    description: "MP3 con codificación VBR de alta calidad, carátula y metadatos. El bitrate final varía según el audio.",
  },
  {
    id: "music_flac",
    label: "Música Pro FLAC",
    shortLabel: "FLAC Lossless",
    kind: "audio",
    badge: "Sin pérdida",
    description: "Convierte a FLAC sin pérdida adicional durante la codificación; no recupera calidad que la fuente no tenga.",
  },
  {
    id: "music_m4a",
    label: "Música Pro M4A",
    shortLabel: "M4A / AAC",
    kind: "audio",
    badge: "AAC Nativo",
    description: "Audio AAC/M4A nativo sin transcodificación pesada cuando el origen lo soporta.",
  },
  {
    id: "music_opus",
    label: "Música Pro OPUS",
    shortLabel: "OPUS Hi-Fi",
    kind: "audio",
    badge: "Ultra eficiente",
    description: "Códec moderno con calidad transparente ocupando menos espacio.",
  },
];

function readEnvPort(): number {
  try {
    return Number(Deno.env.get("PORT") ?? 8765) || 8765;
  } catch {
    return 8765;
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  port: readEnvPort(),
  downloadsDir: join(PROJECT_ROOT, "downloads"),
  maxConcurrent: 2,
  downloadRateLimit: "",
  defaultProfile: "video_1080p60",
  defaultResolutionCap: "1080p60",
  cookiesBrowser: "none",
  cookiesFilePath: "",
  cookiesProfile: "",
  pinCode: "",
  matrixRainEnabled: true,
  telegramBotEnabled: true,
  telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN"),
  telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS"),
  telegramMode: "buttons",
  telegramDefaultProfile: "music_mp3",
  telegramShowProgress: true,
  telegramAllowPlaylists: true,
  telegramMaxPlaylistItems: 15,
  telegramKeepFiles: false,
  giphyApiKey: readEnvStr("GIPHY_API_KEY"),
};

function readEnvStr(name: string): string {
  try {
    return Deno.env.get(name)?.trim() ?? "";
  } catch {
    return "";
  }
}

export async function ensureAppDirs(settings: AppSettings): Promise<void> {
  await Deno.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  if (Deno.build.os !== "windows") {
    await Deno.chmod(DATA_DIR, 0o700).catch(() => {});
  }
  await Deno.mkdir(settings.downloadsDir, { recursive: true });
}

async function restrictSettingsFilePermissions(): Promise<void> {
  // On Windows the ACL is controlled by the user profile; on POSIX restrict secrets to the owner.
  if (Deno.build.os !== "windows") {
    await Deno.chmod(SETTINGS_PATH, 0o600).catch(() => {});
  }
}

export async function loadSettings(): Promise<AppSettings> {
  await Deno.mkdir(DATA_DIR, { recursive: true });
  const envPort = (() => {
    try {
      const raw = Deno.env.get("PORT");
      return raw ? Number(raw) : undefined;
    } catch {
      return undefined;
    }
  })();
  try {
    const raw = await Deno.readTextFile(SETTINGS_PATH);
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const hadLegacyPin = Boolean(parsed.pinCode);
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Environment credentials override settings.json and keep secrets out of the shared project.
      telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") || parsed.telegramBotToken?.trim() || DEFAULT_SETTINGS.telegramBotToken,
      telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") || parsed.telegramAllowedIds?.trim() || DEFAULT_SETTINGS.telegramAllowedIds,
      giphyApiKey: readEnvStr("GIPHY_API_KEY") || parsed.giphyApiKey?.trim() || DEFAULT_SETTINGS.giphyApiKey,
      // Veyra Desktop/local mode no longer uses PIN authentication. Clear legacy PINs on migration.
      pinCode: "",
      maxConcurrent: clampInt(parsed.maxConcurrent ?? DEFAULT_SETTINGS.maxConcurrent, 1, 4),
      downloadRateLimit: sanitizeRateLimit(parsed.downloadRateLimit ?? DEFAULT_SETTINGS.downloadRateLimit),
      port: clampInt(envPort ?? parsed.port ?? DEFAULT_SETTINGS.port, 1024, 65535),
    };
    await ensureAppDirs(merged);
    if (hadLegacyPin) await saveSettings(merged);
    else await restrictSettingsFilePermissions();
    return merged;
  } catch {
    await ensureAppDirs(DEFAULT_SETTINGS);
    await saveSettings(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const clean: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
    maxConcurrent: clampInt(settings.maxConcurrent, 1, 4),
    downloadRateLimit: sanitizeRateLimit(settings.downloadRateLimit),
    port: clampInt(settings.port, 1024, 65535),
    downloadsDir: settings.downloadsDir.trim()
      ? resolve(settings.downloadsDir.trim())
      : DEFAULT_SETTINGS.downloadsDir,
    cookiesFilePath: settings.cookiesFilePath?.trim() ?? "",
    cookiesProfile: settings.cookiesProfile?.trim() ?? "",
    // Legacy field retained only for compatibility with older settings files.
    pinCode: "",
    telegramBotEnabled: settings.telegramBotEnabled ?? true,
    telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") || settings.telegramBotToken?.trim() || "",
    telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") || settings.telegramAllowedIds?.trim() || "",
    telegramMode: settings.telegramMode === "instant" ? "instant" : "buttons",
    telegramDefaultProfile: settings.telegramDefaultProfile ?? DEFAULT_SETTINGS.telegramDefaultProfile,
    telegramShowProgress: settings.telegramShowProgress ?? true,
    telegramAllowPlaylists: settings.telegramAllowPlaylists ?? true,
    telegramMaxPlaylistItems: clampInt(
      settings.telegramMaxPlaylistItems ?? DEFAULT_SETTINGS.telegramMaxPlaylistItems,
      1,
      50,
    ),
    telegramKeepFiles: settings.telegramKeepFiles ?? false,
    giphyApiKey: readEnvStr("GIPHY_API_KEY") || settings.giphyApiKey?.trim() || "",
  };
  await ensureAppDirs(clean);
  // If a secret is supplied through .env, persist only an empty value in settings.json.
  // The runtime object returned to the server still contains the environment value.
  const persisted: AppSettings = {
    ...clean,
    telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") ? "" : clean.telegramBotToken,
    telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") ? "" : clean.telegramAllowedIds,
    giphyApiKey: readEnvStr("GIPHY_API_KEY") ? "" : clean.giphyApiKey,
  };
  await Deno.writeTextFile(SETTINGS_PATH, JSON.stringify(persisted, null, 2), { mode: 0o600 });
  await restrictSettingsFilePermissions();
  return clean;
}

/**
 * Resolves a relative file path inside downloadsDir and prevents path traversal.
 */
export function resolveSafeDownloadPath(downloadsDir: string, relPath: string): string | null {
  const base = resolve(downloadsDir);
  const cleaned = normalize(relPath).replace(/^([/\\])+/, "");
  const target = resolve(base, cleaned);
  const rel = relative(base, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return null;
  }
  return target;
}


/** Creates a subdirectory under downloadsDir and verifies its canonical path stays inside it. */
export async function ensureSafeDownloadDirectory(
  downloadsDir: string,
  relativeDir: string,
): Promise<string> {
  const base = resolve(downloadsDir);
  const lexicalPath = resolveSafeDownloadPath(base, relativeDir);
  if (!lexicalPath) throw new Error("La carpeta de destino no es válida.");
  const lexicalRel = relative(base, lexicalPath);
  const parts = lexicalRel.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) {
    throw new Error("La carpeta de destino no es válida.");
  }

  const realBase = await Deno.realPath(base);
  let current = realBase;
  // Create and verify one component at a time. If an existing component is a symlink
  // outside the library, stop before creating anything beneath that external target.
  for (const part of parts) {
    const candidate = join(current, part);
    try {
      await Deno.mkdir(candidate);
    } catch (error) {
      const existing = await Deno.stat(candidate).catch(() => null);
      if (!existing?.isDirectory) throw error;
    }
    const realCandidate = await Deno.realPath(candidate);
    const rel = relative(realBase, realCandidate);
    if (!rel || rel === "." || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error("La carpeta de destino sale del directorio de descargas permitido.");
    }
    const info = await Deno.stat(realCandidate);
    if (!info.isDirectory) throw new Error("El destino no es una carpeta.");
    current = realCandidate;
  }
  return current;
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

/** Accepts yt-dlp rate limits such as 800K, 2M or 1.5M. */
export function sanitizeRateLimit(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return "";
  return /^\d+(?:\.\d+)?(?:K|M|G)?$/.test(trimmed) ? trimmed : "";
}


/**
 * Resolves an existing file inside downloadsDir and also verifies the canonical real path.
 * This blocks symlinks inside the library that point to files outside it.
 */
export async function resolveSafeExistingDownloadPath(
  downloadsDir: string,
  relPath: string,
): Promise<string | null> {
  const lexicalPath = resolveSafeDownloadPath(downloadsDir, relPath);
  if (!lexicalPath) return null;

  try {
    const [realBase, realTarget, realDataDir] = await Promise.all([
      Deno.realPath(downloadsDir),
      Deno.realPath(lexicalPath),
      Deno.realPath(DATA_DIR).catch(() => null),
    ]);
    const rel = relative(realBase, realTarget);
    if (!rel || rel === "." || rel.startsWith("..") || isAbsolute(rel)) return null;

    // Even if the user manually points downloadsDir at the project root, never expose
    // Veyra configuration, history, automation data or local credentials through file APIs.
    if (realDataDir) {
      const dataRel = relative(realDataDir, realTarget);
      if (dataRel === "" || (!dataRel.startsWith("..") && !isAbsolute(dataRel))) return null;
    }
    for (const secretFile of [".env", ".env.local", ".env.production", ".env.development"]) {
      const protectedPath = await Deno.realPath(join(PROJECT_ROOT, secretFile)).catch(() => null);
      if (protectedPath && protectedPath === realTarget) return null;
    }
    return realTarget;
  } catch {
    return null;
  }
}
