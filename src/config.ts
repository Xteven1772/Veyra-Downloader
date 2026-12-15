import { join, normalize, resolve, relative, isAbsolute } from "node:path";
import type { AppSettings, ProfileMeta } from "./types.ts";

/** Subcarpeta de trabajo (dentro de la carpeta de descargas) para lo que se envía por Telegram y luego se borra. */
export const TELEGRAM_TMP_DIR = ".telegram-tmp";

export const PROJECT_ROOT = resolve(Deno.env.get("VEYRA_PROJECT_ROOT")?.trim() || Deno.cwd());
export const DATA_DIR = join(PROJECT_ROOT, "data");
export const SETTINGS_PATH = join(DATA_DIR, "settings.json");
export const SECRETS_PATH = join(DATA_DIR, "secrets.json");
export const HISTORY_PATH = join(DATA_DIR, "history.json");
export const ARCHIVE_PATH = join(DATA_DIR, "archive.txt");

export const PROFILES: ProfileMeta[] = [
  {
    id: "video_1080p60",
    label: "Vídeo automático · mejor calidad disponible",
    shortLabel: "Vídeo automático",
    kind: "video",
    badge: "Auto · fuente original",
    description: "Detecta los formatos ofrecidos por cada plataforma y descarga la mejor combinación disponible, sin límite de resolución ni FPS.",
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
  defaultResolutionCap: "best",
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

async function restrictLocalFilePermissions(path: string): Promise<void> {
  // Windows hereda la ACL del directorio privado del usuario; POSIX limita a propietario.
  if (Deno.build.os !== "windows") await Deno.chmod(path, 0o600).catch(() => {});
}

async function readJsonWithBackup<T>(path: string): Promise<T | null> {
  try {
    const raw = await Deno.readTextFile(path);
    return JSON.parse(raw) as T;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    if (error instanceof SyntaxError) {
      const backupPath = `${path}.bak`;
      try {
        const backup = JSON.parse(await Deno.readTextFile(backupPath)) as T;
        // Recuperar desde la copia anterior sin destruir el archivo original corrupto.
        const corruptPath = `${path}.corrupt-${Date.now()}`;
        await Deno.rename(path, corruptPath).catch(() => {});
        await Deno.copyFile(backupPath, path);
        await restrictLocalFilePermissions(path);
        console.warn(`Veyra: ${path} estaba dañado; se recuperó la última copia válida. El original se conservó como ${corruptPath}.`);
        return backup;
      } catch (backupError) {
        if (backupError instanceof Deno.errors.NotFound || backupError instanceof SyntaxError) {
          throw new Error(`El archivo ${path} no contiene JSON válido y no existe una copia de seguridad recuperable. El archivo original se ha conservado; corrígelo o restaura ${backupPath}.`);
        }
        throw backupError;
      }
    }
    throw error;
  }
}

async function writeJsonSafely(path: string, value: unknown): Promise<void> {
  await Deno.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  const backup = `${path}.bak`;
  const contents = JSON.stringify(value, null, 2);
  try {
    await Deno.writeTextFile(temporary, contents, { create: true, mode: 0o600 });
    await restrictLocalFilePermissions(temporary);
    const existing = await Deno.stat(path).catch(() => null);
    // Crear siempre la copia anterior, también cuando el rename atómico funciona
    // (POSIX). En Windows el reemplazo se hace con restauración ante fallos.
    if (existing?.isFile) {
      await Deno.copyFile(path, backup);
      await restrictLocalFilePermissions(backup);
    }
    try {
      await Deno.rename(temporary, path);
    } catch (renameError) {
      if (!existing?.isFile) throw renameError;
      await Deno.remove(path);
      try {
        await Deno.rename(temporary, path);
      } catch (replaceError) {
        await Deno.copyFile(backup, path).catch(() => {});
        await restrictLocalFilePermissions(path);
        throw new Error(`No se pudo reemplazar ${path}; se intentó restaurar la copia anterior. ${replaceError instanceof Error ? replaceError.message : String(replaceError)}`);
      }
    }
    await restrictLocalFilePermissions(path);
  } finally {
    await Deno.remove(temporary).catch(() => {});
  }
}

interface StoredSecrets {
  telegramBotToken?: string;
  telegramAllowedIds?: string;
  giphyApiKey?: string;
}

// Serialize settings and secrets writes so quick form submissions cannot race.
let settingsSaveQueue: Promise<void> = Promise.resolve();

export async function loadSettings(): Promise<AppSettings> {
  await Deno.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const envPort = (() => {
    try {
      const raw = Deno.env.get("PORT");
      return raw ? Number(raw) : undefined;
    } catch { return undefined; }
  })();

  // No se restablecen preferencias silenciosamente ante un error de lectura:
  // una configuración dañada se recupera desde .bak o produce un error explícito.
  const parsed = await readJsonWithBackup<Partial<AppSettings>>(SETTINGS_PATH);
  const secretsFromDisk = await readJsonWithBackup<StoredSecrets>(SECRETS_PATH);
  const storedSecrets = secretsFromDisk ?? {};
  if (!parsed) {
    // Si settings.json se movió o falta, nunca se descartan secretos que ya
    // estaban guardados por separado en secrets.json.
    const initial: AppSettings = {
      ...DEFAULT_SETTINGS,
      telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") || storedSecrets.telegramBotToken?.trim() || DEFAULT_SETTINGS.telegramBotToken,
      telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") || storedSecrets.telegramAllowedIds?.trim() || DEFAULT_SETTINGS.telegramAllowedIds,
      giphyApiKey: readEnvStr("GIPHY_API_KEY") || storedSecrets.giphyApiKey?.trim() || DEFAULT_SETTINGS.giphyApiKey,
    };
    await ensureAppDirs(initial);
    await saveSettings(initial);
    return initial;
  }

  const legacyToken = typeof parsed.telegramBotToken === "string" ? parsed.telegramBotToken.trim() : "";
  const legacyIds = typeof parsed.telegramAllowedIds === "string" ? parsed.telegramAllowedIds.trim() : "";
  const legacyGiphyKey = typeof parsed.giphyApiKey === "string" ? parsed.giphyApiKey.trim() : "";
  const hadLegacySecrets = Boolean(legacyToken || legacyIds || legacyGiphyKey);
  const hadLegacyPin = Boolean(parsed.pinCode);
  const hadLegacyResolution = parsed.defaultResolutionCap !== "best";
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...parsed,
    // La calidad de vídeo siempre se elige automáticamente por plataforma.
    // Normaliza valores antiguos (720p/1080p) sin alterar las demás preferencias.
    defaultResolutionCap: "best",
    // Precedencia: .env explícito > almacén local de secretos > campos heredados.
    telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") || storedSecrets.telegramBotToken?.trim() || legacyToken || DEFAULT_SETTINGS.telegramBotToken,
    telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") || storedSecrets.telegramAllowedIds?.trim() || legacyIds || DEFAULT_SETTINGS.telegramAllowedIds,
    giphyApiKey: readEnvStr("GIPHY_API_KEY") || storedSecrets.giphyApiKey?.trim() || legacyGiphyKey || DEFAULT_SETTINGS.giphyApiKey,
    pinCode: "",
    maxConcurrent: clampInt(parsed.maxConcurrent ?? DEFAULT_SETTINGS.maxConcurrent, 1, 4),
    downloadRateLimit: sanitizeRateLimit(parsed.downloadRateLimit ?? DEFAULT_SETTINGS.downloadRateLimit),
    port: clampInt(envPort ?? parsed.port ?? DEFAULT_SETTINGS.port, 1024, 65535),
  };
  await ensureAppDirs(merged);
  if (hadLegacySecrets || hadLegacyPin || hadLegacyResolution || !secretsFromDisk) {
    await saveSettings(merged);
    // writeJsonSafely deja un respaldo del archivo anterior. Tras migrar
    // credenciales antiguas, sustituimos ese respaldo por la versión saneada
    // para no conservar tokens en texto plano dentro de settings.json.bak.
    if (hadLegacySecrets) {
      await Deno.copyFile(SETTINGS_PATH, `${SETTINGS_PATH}.bak`).catch(() => {});
      await restrictLocalFilePermissions(`${SETTINGS_PATH}.bak`);
    }
  } else {
    await restrictLocalFilePermissions(SETTINGS_PATH);
    await restrictLocalFilePermissions(SECRETS_PATH);
  }
  // Normaliza también copias antiguas si el proceso se interrumpió justo
  // después de migrar el archivo principal y antes de sanear su respaldo.
  await Deno.copyFile(SETTINGS_PATH, `${SETTINGS_PATH}.bak`).catch(() => {});
  await restrictLocalFilePermissions(`${SETTINGS_PATH}.bak`);
  return merged;
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const clean: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
    defaultResolutionCap: "best",
    maxConcurrent: clampInt(settings.maxConcurrent, 1, 4),
    downloadRateLimit: sanitizeRateLimit(settings.downloadRateLimit),
    port: clampInt(settings.port, 1024, 65535),
    downloadsDir: settings.downloadsDir.trim() ? resolve(settings.downloadsDir.trim()) : DEFAULT_SETTINGS.downloadsDir,
    cookiesFilePath: settings.cookiesFilePath?.trim() ?? "",
    cookiesProfile: settings.cookiesProfile?.trim() ?? "",
    pinCode: "",
    telegramBotEnabled: settings.telegramBotEnabled ?? true,
    telegramBotToken: readEnvStr("TELEGRAM_BOT_TOKEN") || settings.telegramBotToken?.trim() || "",
    telegramAllowedIds: readEnvStr("TELEGRAM_ALLOWED_IDS") || settings.telegramAllowedIds?.trim() || "",
    telegramMode: settings.telegramMode === "instant" ? "instant" : "buttons",
    telegramDefaultProfile: settings.telegramDefaultProfile ?? DEFAULT_SETTINGS.telegramDefaultProfile,
    telegramShowProgress: settings.telegramShowProgress ?? true,
    telegramAllowPlaylists: settings.telegramAllowPlaylists ?? true,
    telegramMaxPlaylistItems: clampInt(settings.telegramMaxPlaylistItems ?? DEFAULT_SETTINGS.telegramMaxPlaylistItems, 1, 50),
    telegramKeepFiles: settings.telegramKeepFiles ?? false,
    giphyApiKey: readEnvStr("GIPHY_API_KEY") || settings.giphyApiKey?.trim() || "",
  };
  await ensureAppDirs(clean);

  const performSave = async () => {
    // Los secretos se separan del archivo general. En POSIX se limita a 0600;
    // en Windows hereda la ACL del directorio de datos del usuario. No se exportan.
    const envHasToken = Boolean(readEnvStr("TELEGRAM_BOT_TOKEN"));
    const envHasIds = Boolean(readEnvStr("TELEGRAM_ALLOWED_IDS"));
    const envHasGiphy = Boolean(readEnvStr("GIPHY_API_KEY"));
    await writeJsonSafely(SECRETS_PATH, {
      telegramBotToken: envHasToken ? "" : clean.telegramBotToken,
      telegramAllowedIds: envHasIds ? "" : clean.telegramAllowedIds,
      giphyApiKey: envHasGiphy ? "" : clean.giphyApiKey,
    } satisfies StoredSecrets);

    const persisted: AppSettings = {
      ...clean,
      telegramBotToken: "",
      telegramAllowedIds: "",
      giphyApiKey: "",
    };
    await writeJsonSafely(SETTINGS_PATH, persisted);
    // El respaldo de settings contiene exactamente el mismo JSON sin secretos.
    await Deno.copyFile(SETTINGS_PATH, `${SETTINGS_PATH}.bak`).catch(() => {});
    await restrictLocalFilePermissions(`${SETTINGS_PATH}.bak`);
  };
  const pending = settingsSaveQueue.catch(() => {}).then(performSave);
  settingsSaveQueue = pending.then(() => undefined, () => undefined);
  await pending;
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
