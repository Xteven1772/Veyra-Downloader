import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import {
  DATA_DIR,
  SECRETS_PATH,
  PROJECT_ROOT,
  ensureSafeDownloadDirectory,
  loadSettings,
  PROFILES,
  resolveSafeExistingDownloadPath,
  saveSettings,
  TELEGRAM_TMP_DIR,
} from "./config.ts";
import { DownloadQueue } from "./queue.ts";
import { TelegramBotService } from "./telegram.ts";
import {
  getEngineVersions,
  inspectUrl,
  isValidHttpUrl,
  updateYtDlp,
} from "./ytdlp.ts";
import { streamZipArchive, type ZipFileInput } from "./zip.ts";
import { AutomationManager, type AutomationCreateInput } from "./automation.ts";
import { attachAudioCover, writeMediaMetadata, type MediaTags } from "./metadata.ts";
import type { AppSettings, DownloadOptions, InspectResult, MediaFileInfo, VideoCompressionOptions } from "./types.ts";
import { isStudioOperation, processMediaFile, validateStudioWorkflow, type StudioOperation } from "./studio.ts";
import { readLibraryIndex, removeLibraryAnnotation, updateLibraryAnnotations } from "./libraryIndex.ts";
import { validateLocalRequestHeaders } from "./security.ts";
import { resolveGiphyCategoryQuery } from "./giphyCategories.ts";
import { classifyExt, extFromUrl, findGalleryDl, isImageHeavySite, isInstagramPostUrl, isTikTokPhotoUrl, isTikTokProfileUrl, isTikTokUrl, mediaFromContentType, probeContentType, resolveWithGalleryDl, resolveXMedia } from "./extras.ts";

const PUBLIC_DIR = resolve(Deno.env.get("VEYRA_PUBLIC_DIR")?.trim() || join(PROJECT_ROOT, "public"));

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
  ".flv": "video/x-flv",
  ".ts": "video/mp2t",
  ".mts": "video/mp2t",
  ".m2ts": "video/mp2t",
  ".mpg": "video/mpeg",
  ".mpeg": "video/mpeg",
  ".3gp": "video/3gpp",
  ".ogv": "video/ogg",
  ".mpe": "video/mpeg",
  ".mpv": "video/mpeg",
  ".m2v": "video/mpeg",
  ".3g2": "video/3gpp2",
  ".vob": "video/dvd",
  ".asf": "video/x-ms-asf",
  ".mxf": "application/mxf",
  ".f4v": "video/x-f4v",
  ".divx": "video/divx",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".avif": "image/avif",
  ".jfif": "image/jpeg",
  ".jxl": "image/jxl",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".opus": "audio/opus",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".aiff": "audio/aiff",
  ".ape": "audio/ape",
  ".wv": "audio/wavpack",
  ".tta": "audio/tta",
  ".ac3": "audio/ac3",
  ".eac3": "audio/eac3",
  ".dts": "audio/vnd.dts",
  ".caf": "audio/x-caf",
  ".au": "audio/basic",
  ".ra": "audio/vnd.rn-realaudio",
  ".m4b": "audio/mp4",
  ".oga": "audio/ogg",
  ".aif": "audio/aiff",
  ".wma": "audio/x-ms-wma",
  ".amr": "audio/amr",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
};

const AUDIO_EXTS = new Set([".mp3", ".flac", ".m4a", ".m4b", ".aac", ".opus", ".ogg", ".oga", ".wav", ".aiff", ".aif", ".wma", ".amr", ".ape", ".wv", ".tta", ".ac3", ".eac3", ".dts", ".caf", ".au", ".ra"]);
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi", ".wmv", ".flv", ".ts", ".mts", ".m2ts", ".mpg", ".mpeg", ".mpe", ".mpv", ".m2v", ".3gp", ".3g2", ".ogv", ".vob", ".asf", ".mxf", ".f4v", ".divx"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".jfif", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".heic", ".heif", ".avif", ".jxl"]);

const SERVER_STARTED_AT = Date.now();
let settings: AppSettings = await loadSettings();
// Restos de envíos temporales de Telegram que quedaron si el programa se cerró a la mitad.
await Deno.remove(join(settings.downloadsDir, TELEGRAM_TMP_DIR), { recursive: true }).catch(() => {});
const queue = new DownloadQueue(() => settings);
await queue.init();
const telegramBot = new TelegramBotService(queue, () => settings);
const automationManager = new AutomationManager(
  join(DATA_DIR, "automations.json"),
  () => settings,
  (input) => queue.enqueue([{ url: input.url, title: input.title, options: input.options }]),
);
await automationManager.init();
const engineVersions = await getEngineVersions();
const galleryDlPath = await findGalleryDl();
let galleryDlVersion = "No instalado (opcional para carruseles)";
if (galleryDlPath) {
  try {
    const versionResult = await new Deno.Command(galleryDlPath, { args: ["--version"], stdout: "piped", stderr: "piped" }).output();
    const versionBytes = versionResult.stdout.length > 0 ? versionResult.stdout : versionResult.stderr;
    const versionText = new TextDecoder().decode(versionBytes).trim();
    if (versionResult.success && versionText) galleryDlVersion = versionText.split(/\r?\n/)[0];
  } catch { galleryDlVersion = "No disponible"; }
}
const runtimeEngineVersions = { ...engineVersions, galleryDl: galleryDlVersion };

function jsonResponse(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

/** Veyra is intentionally local-only. Reject DNS-rebinding hosts and cross-origin browser requests. */
function validateLocalRequest(req: Request): string | null {
  return validateLocalRequestHeaders(req.headers, settings.port);
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "no-referrer");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set(
    "content-security-policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: https:",
      `connect-src 'self' ws://localhost:${settings.port} ws://127.0.0.1:${settings.port}`,
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function listDownloadedFiles(baseDir: string): Promise<MediaFileInfo[]> {
  const results: MediaFileInfo[] = [];

  async function walk(dir: string, depth: number) {
    if (depth > 3) return;
    try {
      for await (const entry of Deno.readDir(dir)) {
        if (entry.isSymlink) continue;
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory) {
          if (entry.name === TELEGRAM_TMP_DIR) continue; // carpeta de trabajo temporal del bot
          await walk(fullPath, depth + 1);
          continue;
        }
        if (!entry.isFile) continue;
        if (entry.name.endsWith(".part") || entry.name.endsWith(".ytdl")) continue;
        const ext = extname(entry.name).toLowerCase();
        const kind: MediaFileInfo["kind"] = AUDIO_EXTS.has(ext)
          ? "audio"
          : VIDEO_EXTS.has(ext)
          ? "video"
          : IMAGE_EXTS.has(ext)
          ? "image"
          : "other";
        if (kind === "other") continue;

        const stat = await Deno.stat(fullPath);
        results.push({
          name: entry.name,
          relativePath: relative(baseDir, fullPath).replaceAll("\\", "/"),
          size: stat.size,
          ext: ext.replace(".", "").toUpperCase(),
          kind,
          modifiedAt: stat.mtime?.getTime() ?? Date.now(),
        });
      }
    } catch {
      // Directory might not exist yet or be inaccessible
    }
  }

  await walk(baseDir, 0);
  results.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return results.slice(0, 2000);
}


async function getStorageStats(baseDir: string) {
  let totalBytes = 0;
  let totalFiles = 0;
  let audioFiles = 0;
  let videoFiles = 0;
  let imageFiles = 0;
  const byExtension = new Map<string, { count: number; bytes: number }>();
  const byFolder = new Map<string, { count: number; bytes: number }>();
  const possibleDuplicates = new Map<string, Array<{ name: string; relativePath: string; size: number }>>();

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 8) return;
    try {
      for await (const entry of Deno.readDir(dir)) {
        if (entry.isSymlink) continue;
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory) {
          if (entry.name === TELEGRAM_TMP_DIR) continue;
          await walk(fullPath, depth + 1);
          continue;
        }
        if (!entry.isFile || entry.name.endsWith(".part") || entry.name.endsWith(".ytdl")) continue;
        const stat = await Deno.stat(fullPath).catch(() => null);
        if (!stat?.isFile) continue;
        const rel = relative(baseDir, fullPath).replaceAll("\\", "/");
        const ext = extname(entry.name).toLowerCase() || "(sin extensión)";
        const kind = AUDIO_EXTS.has(ext) ? "audio" : VIDEO_EXTS.has(ext) ? "video" : IMAGE_EXTS.has(ext) ? "image" : "other";
        totalFiles++;
        totalBytes += stat.size;
        if (kind === "audio") audioFiles++;
        if (kind === "video") videoFiles++;
        if (kind === "image") imageFiles++;
        const extStats = byExtension.get(ext) ?? { count: 0, bytes: 0 };
        extStats.count++;
        extStats.bytes += stat.size;
        byExtension.set(ext, extStats);
        const folderName = rel.includes("/") ? rel.split("/")[0] : "(raíz)";
        const folderStats = byFolder.get(folderName) ?? { count: 0, bytes: 0 };
        folderStats.count++;
        folderStats.bytes += stat.size;
        byFolder.set(folderName, folderStats);

        // Coincidencias orientativas: mismo nombre y tamaño; no se presentan como duplicados confirmados.
        const duplicateKey = `${entry.name.toLocaleLowerCase()}|${stat.size}`;
        const matches = possibleDuplicates.get(duplicateKey) ?? [];
        matches.push({ name: entry.name, relativePath: rel, size: stat.size });
        possibleDuplicates.set(duplicateKey, matches);
      }
    } catch {
      // Una subcarpeta inaccesible no debe impedir el resto del análisis.
    }
  }

  await walk(baseDir, 0);
  const duplicateGroups = [...possibleDuplicates.values()]
    .filter((items) => items.length > 1)
    .map((items) => ({ files: items, count: items.length, size: items[0].size }));
  return {
    totalBytes,
    totalFiles,
    audioFiles,
    videoFiles,
    imageFiles,
    otherFiles: totalFiles - audioFiles - videoFiles - imageFiles,
    byExtension: [...byExtension.entries()]
      .map(([extension, value]) => ({ extension, ...value }))
      .sort((a, b) => b.bytes - a.bytes),
    byFolder: [...byFolder.entries()]
      .map(([folder, value]) => ({ folder, ...value }))
      .sort((a, b) => b.bytes - a.bytes),
    possibleDuplicates: duplicateGroups,
  };
}

async function scanExactDuplicates(baseDir: string) {
  const candidates: Array<{ path: string; name: string; relativePath: string; size: number }> = [];
  const bySize = new Map<number, typeof candidates>();
  let skippedLarge = 0;
  let truncated = false;
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 8) return;
    try {
      for await (const entry of Deno.readDir(dir)) {
        if (entry.isSymlink || entry.name === TELEGRAM_TMP_DIR) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory) { await walk(full, depth + 1); continue; }
        if (!entry.isFile || entry.name.endsWith('.part') || entry.name.endsWith('.ytdl')) continue;
        const stat = await Deno.stat(full).catch(() => null);
        if (!stat?.isFile || stat.size === 0) continue;
        if (stat.size > 128 * 1024 * 1024) { skippedLarge++; continue; }
        const item = { path: full, name: entry.name, relativePath: relative(baseDir, full).replaceAll('\\', '/'), size: stat.size };
        const group = bySize.get(stat.size) ?? [];
        group.push(item);
        bySize.set(stat.size, group);
      }
    } catch { /* una carpeta inaccesible no detiene el escaneo */ }
  }
  await walk(baseDir, 0);
  for (const group of bySize.values()) {
    if (group.length > 1) candidates.push(...group);
  }
  const limited = candidates.slice(0, 400);
  if (candidates.length > limited.length) truncated = true;
  const hashes = new Map<string, typeof limited>();
  let scanned = 0;
  for (const item of limited) {
    try {
      const bytes = await Deno.readFile(item.path);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const group = hashes.get(hash) ?? [];
      group.push({ ...item });
      hashes.set(hash, group);
      scanned++;
    } catch { /* el archivo pudo cambiar o quedar inaccesible */ }
  }
  const groups = [...hashes.values()].filter((group) => group.length > 1).map((group) => ({
    files: group.map(({ name, relativePath, size }) => ({ name, relativePath, size })),
    count: group.length, size: group[0].size,
  }));
  return { groups, scanned, candidates: candidates.length, skippedLarge, truncated };
}

async function getDiagnostics() {
  const checkCommand = async (command: string, args: string[]) => {
    try {
      const result = await new Deno.Command(command, { args, stdout: "piped", stderr: "piped" }).output();
      const bytes = result.stdout.length > 0 ? result.stdout : result.stderr;
      const output = new TextDecoder().decode(bytes).trim();
      return { available: result.success, version: output.split(/\r?\n/)[0] ?? "" };
    } catch {
      return { available: false, version: "No detectado" };
    }
  };
  const [ffprobe, ytDlp, ffmpeg] = await Promise.all([
    checkCommand("ffprobe", ["-version"]),
    checkCommand("yt-dlp", ["--version"]),
    checkCommand("ffmpeg", ["-version"]),
  ]);
  const galleryPath = await findGalleryDl();
  const galleryDl = galleryPath ? await checkCommand(galleryPath, ["--version"]) : { available: false, version: "Opcional · no instalado" };
  let downloadsWritable = false;
  let dataWritable = false;
  const probe = async (dir: string) => {
    try {
      const path = await Deno.makeTempFile({ dir, prefix: ".veyra-check-" });
      await Deno.remove(path);
      return true;
    } catch {
      return false;
    }
  };
  downloadsWritable = await probe(settings.downloadsDir);
  dataWritable = await probe(DATA_DIR);
  const dataFiles = {
    secrets: SECRETS_PATH,
    settings: join(DATA_DIR, "settings.json"),
    history: join(DATA_DIR, "history.json"),
    automations: join(DATA_DIR, "automations.json"),
    libraryIndex: join(DATA_DIR, "library-index.json"),
  };
  const [secretsFilePresent, settingsFilePresent, historyFilePresent, automationsFilePresent, libraryIndexPresent] = await Promise.all([
    Deno.stat(dataFiles.secrets).then((stat) => stat.isFile).catch(() => false),
    Deno.stat(dataFiles.settings).then((stat) => stat.isFile).catch(() => false),
    Deno.stat(dataFiles.history).then((stat) => stat.isFile).catch(() => false),
    Deno.stat(dataFiles.automations).then((stat) => stat.isFile).catch(() => false),
    Deno.stat(dataFiles.libraryIndex).then((stat) => stat.isFile).catch(() => false),
  ]);
  const backups = await Promise.all(Object.entries(dataFiles).map(async ([key, path]) => [key, await Deno.stat(`${path}.bak`).then((stat) => stat.isFile).catch(() => false)] as const));
  let corruptFileCount = 0;
  try { for await (const entry of Deno.readDir(DATA_DIR)) if (entry.name.includes(".corrupt-")) corruptFileCount++; } catch { /* directory may not exist yet */ }
  return {
    app: "Veyra",
    version: "4.9.3",
    runtime: `Deno ${Deno.version.deno}`,
    platform: `${Deno.build.os} / ${Deno.build.arch}`,
    engines: { ytDlp, ffmpeg, ffprobe, galleryDl },
    folders: { downloadsWritable, dataWritable },
    storage: {
      settingsFilePresent, historyFilePresent, automationsFilePresent, libraryIndexPresent,
      secretsFilePresent, backupsEnabled: true,
      backups: Object.fromEntries(backups),
      preservedCorruptFiles: corruptFileCount,
    },
    credentials: {
      store: "data/secrets.json",
      filePresent: secretsFilePresent,
      encrypted: false,
      telegramConfigured: Boolean(settings.telegramBotToken && settings.telegramAllowedIds),
      giphyConfigured: Boolean(settings.giphyApiKey),
      valuesIncluded: false,
    },
    localOnly: true,
    checkedAt: Date.now(),
  };
}


async function inspectMediaMetadata(baseDir: string, relativePath: string) {
  const fullPath = await resolveSafeExistingDownloadPath(baseDir, relativePath);
  if (!fullPath) throw new Error("La ruta del archivo no es válida.");
  const stat = await Deno.stat(fullPath).catch(() => null);
  if (!stat?.isFile) throw new Error("No se encontró el archivo seleccionado.");

  let output: Deno.CommandOutput;
  try {
    output = await new Deno.Command("ffprobe", {
      args: ["-v", "error", "-show_format", "-show_streams", "-of", "json", fullPath],
      stdout: "piped",
      stderr: "piped",
    }).output();
  } catch (error) {
    throw new Error(`No se pudo ejecutar FFprobe: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!output.success) {
    const detail = new TextDecoder().decode(output.stderr).trim();
    throw new Error(detail || "FFprobe no pudo leer los metadatos de este archivo.");
  }

  const parsed = JSON.parse(new TextDecoder().decode(output.stdout)) as {
    format?: { format_name?: string; duration?: string; bit_rate?: string; tags?: Record<string, string> };
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; sample_rate?: string; channels?: number; bit_rate?: string; disposition?: { attached_pic?: number }; tags?: Record<string, string> }>;
  };
  const tags = parsed.format?.tags ?? {};
  const streamTags = (parsed.streams ?? []).find((stream) => stream.tags)?.tags ?? {};
  const mergedTags = { ...streamTags, ...tags };
  const findTag = (...keys: string[]) => {
    for (const key of keys) {
      const match = Object.entries(mergedTags).find(([name]) => name.toLowerCase() === key.toLowerCase());
      if (match?.[1]) return match[1];
    }
    return "";
  };
  const video = parsed.streams?.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  const audio = parsed.streams?.find((stream) => stream.codec_type === "audio");
  const duration = Number(parsed.format?.duration ?? 0);
  return {
    name: fullPath.split(/[\\/]/).pop() ?? relativePath,
    size: stat.size,
    modifiedAt: stat.mtime?.getTime() ?? 0,
    format: parsed.format?.format_name ?? "Desconocido",
    duration: Number.isFinite(duration) && duration > 0 ? duration : null,
    bitrate: parsed.format?.bit_rate ? Number(parsed.format.bit_rate) : null,
    title: findTag("title"),
    artist: findTag("artist", "album_artist", "performer"),
    album: findTag("album"),
    genre: findTag("genre"),
    date: findTag("date", "creation_time", "year"),
    comment: findTag("comment", "description"),
    video: video ? { codec: video.codec_name ?? "", width: video.width ?? null, height: video.height ?? null } : null,
    audio: audio ? { codec: audio.codec_name ?? "", sampleRate: audio.sample_rate ?? "", channels: audio.channels ?? null } : null,
    embeddedCover: Boolean(parsed.streams?.some((stream) => stream.disposition?.attached_pic)),
  };
}

async function serveMediaFile(req: Request, relPath: string, asDownload: boolean): Promise<Response> {
  const fullPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relPath);
  if (!fullPath) {
    return jsonResponse({ error: "Ruta de archivo inválida." }, 400);
  }

  let stat: Deno.FileInfo;
  try {
    stat = await Deno.stat(fullPath);
    if (!stat.isFile) return jsonResponse({ error: "Archivo no encontrado." }, 404);
  } catch {
    return jsonResponse({ error: "Archivo no encontrado." }, 404);
  }

  const ext = extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const fileName = fullPath.split(/[\\/]/).pop() ?? "media";
  const headers = new Headers({
    "content-type": contentType,
    "accept-ranges": "bytes",
    "cache-control": "no-cache",
  });

  if (asDownload) {
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  }

  const rangeHeader = req.headers.get("range");
  if (rangeHeader && !asDownload) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const total = stat.size;
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
      if (start >= total || start > end) {
        return new Response(null, {
          status: 416,
          headers: { "content-range": `bytes */${total}` },
        });
      }
      const chunkLength = end - start + 1;
      const file = await Deno.open(fullPath, { read: true });
      await file.seek(start, Deno.SeekMode.Start);
      const limitedStream = file.readable.pipeThrough(limitBytesTransform(chunkLength));
      headers.set("content-range", `bytes ${start}-${end}/${total}`);
      headers.set("content-length", String(chunkLength));
      return new Response(limitedStream, { status: 206, headers });
    }
  }

  const file = await Deno.open(fullPath, { read: true });
  headers.set("content-length", String(stat.size));
  return new Response(file.readable, { status: 200, headers });
}

function limitBytesTransform(maxBytes: number): TransformStream<Uint8Array, Uint8Array> {
  let remaining = maxBytes;
  return new TransformStream({
    transform(chunk, controller) {
      if (remaining <= 0) {
        controller.terminate();
        return;
      }
      if (chunk.byteLength <= remaining) {
        remaining -= chunk.byteLength;
        controller.enqueue(chunk);
      } else {
        controller.enqueue(chunk.subarray(0, remaining));
        remaining = 0;
        controller.terminate();
      }
    },
  });
}

// Firma de los recursos de interfaz para que el cliente pueda detectar cambios guardados.
const DEV_WATCH_FILES = ["index.html", "app.js", "styles.css", "mini.html", "mini.js", "mini.css", "veyra-avatar.svg", "icon.svg", "manifest.webmanifest"];
const DEV_BACKEND_FILES = ["server.ts", "config.ts", "storage.ts", "queue.ts", "telegram.ts", "ytdlp.ts", "studio.ts", "automation.ts", "libraryIndex.ts", "security.ts", "metadata.ts", "zip.ts", "types.ts", "extras.ts", "videoCompression.ts", "qr.ts", "giphyCategories.ts"];
async function getDevFileSignature(root: string, files: string[]): Promise<string> {
  const stamps: string[] = [];
  for (const name of files) {
    try {
      const stat = await Deno.stat(join(root, name));
      stamps.push(`${name}:${stat.size}:${stat.mtime?.getTime() ?? 0}`);
    } catch { stamps.push(`${name}:missing`); }
  }
  return stamps.join("|");
}

async function serveStatic(pathname: string): Promise<Response> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  const normalized = decoded.replaceAll("\\", "/").replace(/^\/+/, "");
  const filePath = resolve(PUBLIC_DIR, normalized);
  const rel = relative(PUBLIC_DIR, filePath);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return new Response("Forbidden", { status: 403 });
  }
  try {
    const [realPublicDir, realFilePath] = await Promise.all([
      Deno.realPath(PUBLIC_DIR),
      Deno.realPath(filePath),
    ]);
    const realRel = relative(realPublicDir, realFilePath);
    if (!realRel || realRel.startsWith("..") || isAbsolute(realRel)) {
      return new Response("Forbidden", { status: 403 });
    }
    const stat = await Deno.stat(realFilePath);
    if (!stat.isFile) return new Response("Not Found", { status: 404 });
    const data = await Deno.readFile(realFilePath);
    const ext = extname(filePath).toLowerCase();
    return new Response(data, {
      status: 200,
      headers: {
        "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
        "cache-control": ext === ".html" ? "no-cache" : "public, max-age=300",
      },
    });
  } catch {
    return new Response("Not Found", { status: 404 });
  }
}

async function buildZipResponseFromPaths(
  relPaths: string[],
  archiveName: string,
): Promise<Response> {
  const entries: ZipFileInput[] = [];
  const usedNames = new Set<string>();
  const requested = [...new Set(relPaths)].slice(0, 200);
  let selectedBytes = 0;

  for (const rel of requested) {
    const full = await resolveSafeExistingDownloadPath(settings.downloadsDir, rel);
    if (!full) continue;
    const stat = await Deno.stat(full).catch(() => null);
    if (!stat?.isFile) continue;
    selectedBytes += stat.size;
    if (selectedBytes > 0xffff_ffff) {
      return jsonResponse({ error: "La selección supera el límite de 4 GB del formato ZIP clásico. Divide el paquete en varios archivos." }, 413);
    }
    let entryName = rel.replaceAll("\\", "/").replace(/^\/+/, "");
    if (usedNames.has(entryName)) entryName = `${entries.length + 1}_${entryName}`;
    usedNames.add(entryName);
    entries.push({ path: full, name: entryName, size: stat.size, mtime: stat.mtime ?? new Date() });
  }

  if (entries.length === 0) {
    return jsonResponse({ error: "No se encontraron archivos válidos para empaquetar." }, 404);
  }
  if (entries.length > 0xffff) {
    return jsonResponse({ error: "ZIP clásico admite como máximo 65.535 archivos." }, 413);
  }

  const safeArchive = (archiveName.replace(/[<>:"/\\|?*]+/g, "_").trim() || "veyra-pack")
    .replace(/\.zip$/i, "") + ".zip";

  try {
    const stream = streamZipArchive(entries);
    return new Response(stream, {
      status: 200,
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(safeArchive)}`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
  }
}

async function createZipArchiveFileFromPaths(
  relPaths: string[],
  archiveName: string,
): Promise<Response> {
  const entries: ZipFileInput[] = [];
  const usedNames = new Set<string>();
  const requested = [...new Set(relPaths)].slice(0, 200);
  let selectedBytes = 0;
  for (const rel of requested) {
    const full = await resolveSafeExistingDownloadPath(settings.downloadsDir, rel);
    if (!full) continue;
    const stat = await Deno.stat(full).catch(() => null);
    if (!stat?.isFile) continue;
    selectedBytes += stat.size;
    if (selectedBytes > 0xffff_ffff) return jsonResponse({ error: "La selección supera el límite de 4 GB del formato ZIP clásico." }, 413);
    let name = rel.replaceAll("\\", "/").replace(/^\/+/, "");
    if (usedNames.has(name)) name = `${entries.length + 1}_${name}`;
    usedNames.add(name);
    entries.push({ path: full, name, size: stat.size, mtime: stat.mtime ?? new Date() });
  }
  if (entries.length === 0) return jsonResponse({ error: "No se encontraron archivos válidos para empaquetar." }, 404);

  const base = (archiveName.replace(/[<>:"/\\|?*]+/g, "_").trim() || "veyra-pack").replace(/\.zip$/i, "");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const folder = await ensureSafeDownloadDirectory(settings.downloadsDir, "Estudio/Archivos");
  const fileName = `${base} ${stamp} ${crypto.randomUUID().slice(0, 8)}.zip`;
  const output = join(folder, fileName);
  const temporary = `${output}.part`;
  try {
    const stream = streamZipArchive(entries);
    const file = await Deno.open(temporary, { write: true, createNew: true });
    await stream.pipeTo(file.writable);
    await Deno.rename(temporary, output);
    const stat = await Deno.stat(output);
    return jsonResponse({ output: `Estudio/Archivos/${fileName}`, outputSize: stat.size, fileCount: entries.length }, 201);
  } catch (error) {
    await Deno.remove(temporary).catch(() => {});
    return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
  }
}

function boundedString(value: unknown, fallback: string, maxLength = 2048): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : fallback;
}

function boundedBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? Math.max(min, Math.min(max, Math.round(numeric))) : fallback;
}

async function requestGiphy(resource: string, params: Record<string, string>): Promise<Response> {
  if (!settings.giphyApiKey) return jsonResponse({ error: "Configura tu clave API de GIPHY en Ajustes." }, 400);
  const query = new URLSearchParams({ api_key: settings.giphyApiKey, rating: "g", lang: "es", ...params });
  const endpoint = `https://api.giphy.com/v1/${resource}?${query.toString()}`;
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) });
    const data = await response.json().catch(() => ({})) as { data?: unknown[]; pagination?: unknown; meta?: { msg?: string } };
    if (!response.ok) {
      return jsonResponse({ error: data.meta?.msg || `GIPHY respondió HTTP ${response.status}.` }, 502);
    }
    return jsonResponse({ data: data.data ?? [], pagination: data.pagination ?? null });
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "No se pudo conectar con GIPHY." }, 502);
  }
}

async function searchGiphy(input: { type: string; mode: string; query: string; category: string; offset: number }): Promise<Response> {
  const type = input.type === "stickers" ? "stickers" : "gifs";
  const mode = input.mode === "search" || input.mode === "category" ? input.mode : "trending";
  const query = input.query.trim().slice(0, 100);
  const categoryQuery = mode === "category" ? resolveGiphyCategoryQuery(input.category) : undefined;
  const offset = Number.isFinite(input.offset) ? Math.max(0, Math.min(10_000, Math.floor(input.offset))) : 0;
  if (mode === "search" && !query) return jsonResponse({ error: "Escribe algo para buscar." }, 400);
  if (mode === "category" && !categoryQuery) return jsonResponse({ error: "La categoría de GIPHY no es válida." }, 400);
  const resource = mode === "trending" ? `${type}/trending` : `${type}/search`;
  const resolvedQuery = mode === "category" ? categoryQuery : query;
  return await requestGiphy(resource, {
    limit: "24",
    offset: String(offset),
    ...(mode !== "trending" ? { q: resolvedQuery } : {}),
  });
}

async function getGiphyFavorites(ids: string[]): Promise<Response> {
  const safeIds = [...new Set(ids)].filter((id) => /^[a-zA-Z0-9_-]{1,80}$/.test(id)).slice(0, 100);
  if (safeIds.length === 0) return jsonResponse({ data: [], pagination: { total_count: 0 } });
  return await requestGiphy("gifs", { ids: safeIds.join(",") });
}

async function handleApi(req: Request, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = req.method;

  if (path === "/api/health" && method === "GET") {
    return jsonResponse({ ok: true, appName: "Veyra", version: "4.9.3", mode: "local", localOnly: true, serverPid: Deno.pid, projectRoot: PROJECT_ROOT, uptimeSeconds: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000) });
  }

  if (path === "/api/auth/status" && method === "GET") {
    return jsonResponse({ pinRequired: false, authorized: true, mode: "local" });
  }

  if (path === "/api/giphy/config" && method === "GET") {
    return jsonResponse({ configured: Boolean(settings.giphyApiKey) });
  }

  if (path === "/api/giphy/search" && method === "GET") {
    return await searchGiphy({
      type: url.searchParams.get("type") ?? "gifs",
      mode: url.searchParams.get("mode") ?? "trending",
      query: url.searchParams.get("q") ?? "",
      category: url.searchParams.get("category") ?? "",
      offset: Number(url.searchParams.get("offset") ?? 0),
    });
  }

  if (path === "/api/giphy/favorites" && method === "GET") {
    const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 100);
    return await getGiphyFavorites(ids);
  }

  if (path === "/api/giphy/send" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { url?: string };
    if (!body.url) return jsonResponse({ error: "Falta la URL del GIF." }, 400);
    try {
      return jsonResponse(await telegramBot.sendGifToAllowedUsers(body.url));
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }


  if (path === "/api/info" && method === "GET") {
    return jsonResponse({
      appName: "Veyra",
      version: "4.9.3",
      mode: "local",
      localUrl: `http://127.0.0.1:${settings.port}`,
      engines: runtimeEngineVersions,
      profiles: PROFILES,
      telegram: telegramBot.getStatus(),
      settings: sanitizeSettingsForClient(settings),
    });
  }

  if (path === "/api/inspect" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { url?: string };
    if (!body.url || !isValidHttpUrl(body.url)) {
      return jsonResponse({ error: "Introduce una URL válida (http:// o https://)." }, 400);
    }
    const url = body.url.trim();
    let galleryAttempted = false;
    const galleryFallback = async (reason?: unknown): Promise<InspectResult> => {
      galleryAttempted = true;
      const resolved = await resolveWithGalleryDl(url, settings, 100);
      if (!resolved.media?.items.length) {
        const original = reason instanceof Error ? reason.message : String(reason ?? "El extractor de vídeo no encontró medios.");
        throw new Error(`${original}${resolved.error ? ` · gallery-dl: ${resolved.error}` : ""}`);
      }
      const host = new URL(url).hostname.replace(/^www\./i, "");
      const entries = resolved.media.items.map((item, index) => ({
        index: index + 1,
        id: String(index + 1),
        title: `${item.kind === "video" ? "Vídeo" : item.kind === "audio" ? "Audio" : "Imagen"} ${index + 1}.${item.ext}`,
        url: item.url,
        mediaKind: item.kind,
        extension: item.ext,
      }));
      return {
        url,
        isPlaylist: entries.length > 1,
        title: `Publicación / carrusel de ${host}`,
        uploader: host,
        extractor: "gallery-dl",
        thumbnail: undefined,
        isMusic: false,
        entries,
        entryCount: entries.length,
        downloadEngine: "gallery-dl",
      };
    };
    try {
      // Direct media URLs (CDN/file links) bypass platform extractors and enter the
      // same cancellable queue. Probe only URLs with a known media extension so normal
      // webpage inspection does not pay an unnecessary network round trip.
      const directExt = extFromUrl(url);
      if (directExt && classifyExt(directExt) !== "other") {
        const probed = await probeContentType(url, 6500);
        const media = probed ? mediaFromContentType(probed.type, url) : null;
        if (media) {
          return jsonResponse({
            url,
            isPlaylist: false,
            title: `Archivo ${media.kind} directo`,
            uploader: new URL(url).hostname,
            extractor: "Enlace directo",
            isMusic: media.kind === "audio",
            entries: [{ index: 1, id: "direct-1", title: `Archivo.${media.ext}`, url, mediaKind: media.kind, extension: media.ext }],
            entryCount: 1,
            downloadEngine: "direct-media",
          } satisfies InspectResult);
        }
      }

      // X posts: FxTwitter exposes the media assets directly, including photos and MP4-backed GIFs.
      // Those items enter the same shared queue, using a bounded streaming downloader.
      const xMedia = await resolveXMedia(url);
      if (xMedia?.items.length) {
        const host = new URL(url).hostname.replace(/^www\./i, "");
        const entries = xMedia.items.map((item, index) => ({
          index: index + 1,
          id: String(index + 1),
          title: `${item.gif ? "GIF" : item.kind === "video" ? "Vídeo" : item.kind === "audio" ? "Audio" : "Imagen"} ${index + 1}.${item.ext}`,
          url: item.url,
          mediaKind: item.kind,
          extension: item.ext,
        }));
        return jsonResponse({
          url,
          isPlaylist: entries.length > 1,
          title: `Publicación de ${host}`,
          uploader: host,
          extractor: "FxTwitter",
          isMusic: false,
          entries,
          entryCount: entries.length,
          downloadEngine: "direct-media",
        } satisfies InspectResult);
      }

      // TikTok Photo and profile URLs can contain image slideshows or mixed post types.
      // gallery-dl is the complementary extractor for those publications.
      if (isTikTokPhotoUrl(url) || isTikTokProfileUrl(url)) {
        try { return jsonResponse(await galleryFallback()); }
        catch { if (isTikTokPhotoUrl(url)) throw new Error("No se pudo resolver la publicación de fotos de TikTok. Comprueba gallery-dl y las cookies configuradas."); }
      }

      // Instagram carousel posts are better handled as a whole publication so photo/video
      // slides are not reduced to placeholder entries by the video-only extractor.
      if (isInstagramPostUrl(url)) {
        try { return jsonResponse(await galleryFallback()); }
        catch { /* fall through to yt-dlp when gallery-dl is not installed or cannot resolve it */ }
      }

      const result = await inspectUrl(url, settings);

      // TikTok slideshow URLs can expose only their soundtrack to yt-dlp. Try the gallery
      // extractor for the slide assets; preserve the audio-only result if that fallback fails.
      if (isTikTokUrl(url) && result.audioOnly) {
        try { return jsonResponse(await galleryFallback("TikTok expuso la pista de audio del slideshow; intentando recuperar sus imágenes.")); }
        catch {
          return jsonResponse({ ...result, compatibilityWarning: "La plataforma solo expuso el audio del slideshow. Para recuperar las diapositivas, instala/actualiza gallery-dl y configura cookies de TikTok si las solicita." });
        }
      }

      // If a platform playlist contains no usable child URLs, use gallery-dl rather than
      // sending repeated parent URLs to yt-dlp as if they were individual media items.
      if (isImageHeavySite(url) && result.entries.length === 0 && (result.isPlaylist || !result.formatInfo)) {
        return jsonResponse(await galleryFallback("La publicación no expone elementos descargables al extractor de vídeo."));
      }
      return jsonResponse(result);
    } catch (err) {
      if (isImageHeavySite(url) && !galleryAttempted) {
        try { return jsonResponse(await galleryFallback(err)); }
        catch (fallbackError) {
          return jsonResponse({ error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError) }, 422);
        }
      }
      return jsonResponse({ error: err instanceof Error ? err.message : String(err) }, 422);
    }
  }

  if (path === "/api/queue" && method === "GET") {
    return jsonResponse({ jobs: queue.getJobs(), paused: queue.isPaused() });
  }

  if (path === "/api/queue" && method === "POST") {
    const body = await req.json().catch(() => ({})) as {
      items?: Array<{
        url: string;
        title?: string;
        thumbnail?: string;
        extractor?: string;
        groupLabel?: string;
        engine?: "yt-dlp" | "gallery-dl" | "direct-media";
        extension?: string;
        mediaKind?: "video" | "audio" | "image" | "other";
        referer?: string;
      }>;
      options?: Partial<DownloadOptions>;
    };

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return jsonResponse({ error: "No hay elementos para agregar a la cola." }, 400);
    }

    const opts: DownloadOptions = {
      profile: body.options?.profile ?? settings.defaultProfile,
      resolutionCap: body.options?.resolutionCap ?? settings.defaultResolutionCap,
      clipStart: body.options?.clipStart,
      clipEnd: body.options?.clipEnd,
      sponsorBlock: Boolean(body.options?.sponsorBlock),
      subtitles: Boolean(body.options?.subtitles),
      splitChapters: Boolean(body.options?.splitChapters),
      embedMetadata: body.options?.embedMetadata ?? true,
      embedThumbnail: body.options?.embedThumbnail ?? true,
      squareCover: body.options?.squareCover ?? true,
      organizeByArtist: Boolean(body.options?.organizeByArtist),
      useArchive: Boolean(body.options?.useArchive),
      playlistItems: body.options?.playlistItems,
      allowPlaylist: Boolean(body.options?.allowPlaylist),
      deliveryMode: body.options?.deliveryMode === "zip" ? "zip" : "individual",
    };

    const validItems = body.items.filter((it) => it.url && isValidHttpUrl(it.url));
    if (validItems.length === 0) {
      return jsonResponse({ error: "Ninguna URL válida proporcionada." }, 400);
    }

    const jobs = queue.enqueue(
      validItems.map((it) => ({
        url: it.url,
        title: it.title ?? it.url,
        thumbnail: it.thumbnail,
        extractor: it.extractor,
        groupLabel: it.groupLabel,
        engine: it.engine === "gallery-dl" ? "gallery-dl" : it.engine === "direct-media" ? "direct-media" : "yt-dlp",
        extension: it.extension,
        mediaKind: it.mediaKind,
        referer: it.referer,
        options: opts,
      })),
    );
    return jsonResponse({ added: jobs.length, jobs }, 201);
  }

  if (path === "/api/queue/clear" && method === "POST") {
    return jsonResponse({ removed: queue.clearFinished() });
  }

  if (path === "/api/queue/pause" && method === "POST") {
    queue.setPaused(true);
    return jsonResponse({ paused: true });
  }

  if (path === "/api/queue/resume" && method === "POST") {
    queue.setPaused(false);
    return jsonResponse({ paused: false });
  }

  const queueActionMatch = path.match(/^\/api\/queue\/([^/]+)\/(cancel|retry|prioritize)$/);
  if (queueActionMatch && method === "POST") {
    const [, id, action] = queueActionMatch;
    if (action === "cancel") {
      return jsonResponse({ ok: await queue.cancelJob(id) });
    }
    if (action === "retry") {
      return jsonResponse({ ok: queue.retryJob(id) });
    }
    if (action === "prioritize") {
      return jsonResponse({ ok: queue.prioritizeJob(id) });
    }
  }

  const queueDeleteMatch = path.match(/^\/api\/queue\/([^/]+)$/);
  if (queueDeleteMatch && method === "DELETE") {
    return jsonResponse({ ok: queue.removeJob(queueDeleteMatch[1]) });
  }

  if (path === "/api/automations" && method === "GET") {
    return jsonResponse({ rules: automationManager.getRules() });
  }

  if (path === "/api/automations" && method === "POST") {
    const body = await req.json().catch(() => ({})) as AutomationCreateInput;
    try {
      const rule = await automationManager.create(body);
      return jsonResponse({ rule }, 201);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  const automationMatch = path.match(/^\/api\/automations\/([^/]+)(?:\/(run))?$/);
  if (automationMatch) {
    const [, id, action] = automationMatch;
    if (action === "run" && method === "POST") {
      try {
        const rule = await automationManager.runNow(id);
        return rule ? jsonResponse({ rule }) : jsonResponse({ error: "Automatización no encontrada." }, 404);
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
      }
    }
    if (!action && method === "PATCH") {
      const body = await req.json().catch(() => ({})) as { enabled?: boolean };
      if (typeof body.enabled !== "boolean") return jsonResponse({ error: "Indica enabled como booleano." }, 400);
      try {
        const rule = await automationManager.setEnabled(id, body.enabled);
        return rule ? jsonResponse({ rule }) : jsonResponse({ error: "Automatización no encontrada." }, 404);
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
      }
    }
    if (!action && method === "DELETE") {
      return jsonResponse({ ok: await automationManager.delete(id) });
    }
  }

  if (path === "/api/files" && method === "GET") {
    const [files, annotations] = await Promise.all([
      listDownloadedFiles(settings.downloadsDir),
      readLibraryIndex(DATA_DIR),
    ]);
    const enriched = files.map((file) => ({ ...file, ...(annotations[file.relativePath] ?? { tags: [], collection: "", notes: "" }) }));
    return jsonResponse({ files: enriched, downloadsDir: settings.downloadsDir });
  }

  if (path === "/api/library/annotations" && method === "POST") {
    const parsedBody = await req.json().catch(() => null);
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return jsonResponse({ error: "El cuerpo de la solicitud debe ser un objeto JSON." }, 400);
    }
    const body = parsedBody as { files?: string[]; tags?: string[]; collection?: string; notes?: string };
    if (!Array.isArray(body.files) || !Array.isArray(body.tags)
      || !body.files.every((file) => typeof file === "string")
      || !body.tags.every((tag) => typeof tag === "string")) {
      return jsonResponse({ error: "Indica una lista de rutas y etiquetas de texto válidas." }, 400);
    }
    if (body.files.length < 1 || body.files.length > 100 || body.tags.length > 20) {
      return jsonResponse({ error: "El máximo es 100 archivos y 20 etiquetas; selecciona al menos un archivo." }, 400);
    }
    if ((body.collection !== undefined && typeof body.collection !== "string")
      || (body.notes !== undefined && typeof body.notes !== "string")) {
      return jsonResponse({ error: "La colección y las notas deben ser texto." }, 400);
    }
    try {
      const updated = await updateLibraryAnnotations(DATA_DIR, settings.downloadsDir, body.files, {
        tags: body.tags.filter((tag): tag is string => typeof tag === "string"),
        collection: typeof body.collection === "string" ? body.collection : "",
        notes: typeof body.notes === "string" ? body.notes : "",
      });
      return jsonResponse({ ok: true, updated });
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  if (path === "/api/storage" && method === "GET") {
    try {
      return jsonResponse(await getStorageStats(settings.downloadsDir));
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
    }
  }

  if (path === "/api/storage/duplicates" && method === "GET") {
    try { return jsonResponse(await scanExactDuplicates(settings.downloadsDir)); }
    catch (error) { return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500); }
  }

  if (path === "/api/diagnostics" && method === "GET") {
    return jsonResponse(await getDiagnostics());
  }

  if (path === "/api/queue/studio-batch" && method === "POST") {
    const body = await req.json().catch(() => ({})) as {
      files?: string[];
      operation?: string;
      options?: Partial<VideoCompressionOptions>;
    };
    if (!Array.isArray(body.files) || body.files.length < 1 || body.files.length > 100) {
      return jsonResponse({ error: "Selecciona entre 1 y 100 archivos para el lote." }, 400);
    }
    if (!isStudioOperation(body.operation)) {
      return jsonResponse({ error: "Selecciona una operación Studio válida." }, 400);
    }
    const files = [...new Set(body.files.map((value) => String(value).trim()).filter(Boolean))];
    if (!files.length || files.length !== body.files.length) {
      return jsonResponse({ error: "El lote contiene rutas vacías o repetidas." }, 400);
    }

    const validated: Array<{ relativePath: string; title: string }> = [];
    for (const relativePath of files) {
      const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relativePath);
      if (!inputPath) return jsonResponse({ error: `La ruta no es válida: ${relativePath}` }, 400);
      const stat = await Deno.stat(inputPath).catch(() => null);
      if (!stat?.isFile) return jsonResponse({ error: `No se encontró el archivo: ${relativePath}` }, 404);
      const ext = extname(inputPath).toLowerCase();
      if (body.operation === "compress_mp4" && !VIDEO_EXTS.has(ext)) {
        return jsonResponse({ error: `La compresión de vídeo no admite: ${relativePath}` }, 422);
      }
      validated.push({ relativePath, title: inputPath.split(/[\\/]/).pop() || relativePath });
    }

    const jobs = body.operation === "compress_mp4"
      ? queue.enqueueCompressionBatch(validated.map((file) => ({
        relativePath: file.relativePath,
        title: file.title,
        options: body.options,
      })))
      : queue.enqueueStudioBatch(validated.map((file) => ({
        relativePath: file.relativePath,
        title: file.title,
        operation: body.operation as StudioOperation,
      })));
    return jsonResponse({ jobs, batchId: jobs[0]?.batchId ?? null, count: jobs.length }, 201);
  }

  if (path === "/api/queue/workflow-batch" && method === "POST") {
    const parsedBody = await req.json().catch(() => null);
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return jsonResponse({ error: "El cuerpo de la solicitud debe ser un objeto JSON." }, 400);
    }
    const body = parsedBody as { files?: string[]; name?: string; steps?: string[] };
    if (!Array.isArray(body.files) || body.files.length < 1 || body.files.length > 50
      || !body.files.every((file) => typeof file === "string")) {
      return jsonResponse({ error: "Selecciona entre 1 y 50 rutas de archivo válidas para el workflow." }, 400);
    }
    if (!Array.isArray(body.steps) || body.steps.length < 2 || body.steps.length > 4 || !body.steps.every(isStudioOperation)) {
      return jsonResponse({ error: "Define entre 2 y 4 pasos Studio válidos." }, 400);
    }
    const files = [...new Set(body.files.map((value) => String(value).trim()).filter(Boolean))];
    if (!files.length || files.length !== body.files.length) return jsonResponse({ error: "El workflow contiene rutas vacías o repetidas." }, 400);
    const steps = body.steps as StudioOperation[];
    const validated: Array<{ relativePath: string; title: string }> = [];
    for (const relativePath of files) {
      const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relativePath);
      if (!inputPath) return jsonResponse({ error: `Ruta no válida: ${relativePath}` }, 400);
      const stat = await Deno.stat(inputPath).catch(() => null);
      if (!stat?.isFile) return jsonResponse({ error: `No se encontró el archivo: ${relativePath}` }, 404);
      const compatibilityError = validateStudioWorkflow(extname(inputPath), steps);
      if (compatibilityError) return jsonResponse({ error: `${relativePath}: ${compatibilityError}` }, 422);
      validated.push({ relativePath, title: inputPath.split(/[\\/]/).pop() || relativePath });
    }
    const workflowName = boundedString(body.name, "Workflow personal", 60) || "Workflow personal";
    const jobs = queue.enqueueWorkflowBatch(validated.map((file) => ({
      relativePath: file.relativePath, title: file.title, workflowName, steps,
    })));
    return jsonResponse({ jobs, batchId: jobs[0]?.batchId ?? null, count: jobs.length, steps }, 201);
  }

  if (path === "/api/queue/compress" && method === "POST") {
    const body = await req.json().catch(() => ({})) as {
      file?: string;
      options?: Partial<VideoCompressionOptions>;
    };
    if (!body.file?.trim()) return jsonResponse({ error: "Selecciona un vídeo de la biblioteca." }, 400);
    const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, body.file);
    if (!inputPath) return jsonResponse({ error: "La ruta del vídeo no es válida." }, 400);
    const stat = await Deno.stat(inputPath).catch(() => null);
    if (!stat?.isFile) return jsonResponse({ error: "No se encontró el vídeo seleccionado." }, 404);
    const videoExtensions = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi"]);
    if (!videoExtensions.has(extname(inputPath).toLowerCase())) {
      return jsonResponse({ error: "El archivo seleccionado no es un vídeo compatible." }, 400);
    }
    const job = queue.enqueueCompression({
      relativePath: body.file,
      title: inputPath.split(/[\\/]/).pop(),
      options: body.options,
    });
    return jsonResponse({ job, message: "Compresión añadida a la cola compartida." }, 201);
  }

  if (path === "/api/studio/process" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { file?: string; operation?: string };
    const allowed: StudioOperation[] = [
      "extract_mp3", "to_flac", "to_m4a", "to_opus", "normalize_mp3",
      "to_mp4", "compress_mp4", "video_to_gif", "gif_to_mp4", "to_webm", "thumbnail", "to_jpg", "to_png", "to_webp",
    ];
    if (!body.file || !body.operation || !allowed.includes(body.operation as StudioOperation)) {
      return jsonResponse({ error: "Selecciona un archivo y una operación válida." }, 400);
    }
    if (body.operation === "compress_mp4") {
      const job = queue.enqueueCompression({ relativePath: body.file, options: { profile: "balanced" } });
      return jsonResponse({ job, message: "Compresión añadida a la cola compartida." }, 202);
    }
    try {
      const result = await processMediaFile(settings.downloadsDir, body.file, body.operation as StudioOperation);
      return jsonResponse(result, 201);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  if (path === "/api/studio/resolve-output" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { input?: string; output?: string; action?: string };
    if (!body.input || !body.output || !["keep", "replace", "discard"].includes(String(body.action))) {
      return jsonResponse({ error: "Indica el original, el resultado y una decisión válida." }, 400);
    }
    const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, body.input);
    const outputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, body.output);
    if (!inputPath || !outputPath || inputPath === outputPath) return jsonResponse({ error: "Las rutas de origen o resultado no son válidas." }, 400);
    const [inputStat, outputStat] = await Promise.all([Deno.stat(inputPath).catch(() => null), Deno.stat(outputPath).catch(() => null)]);
    if (!inputStat?.isFile || !outputStat?.isFile) return jsonResponse({ error: "No se encontró el original o el resultado procesado." }, 404);
    if (body.action === "keep") return jsonResponse({ ok: true, action: "keep", output: body.output });
    if (body.action === "discard") {
      await Deno.remove(outputPath);
      return jsonResponse({ ok: true, action: "discard", removed: body.output });
    }
    const backupDir = await ensureSafeDownloadDirectory(settings.downloadsDir, "Estudio/Respaldo");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const originalName = basename(inputPath);
    const backupBase = `${basename(inputPath, extname(inputPath))} - respaldo ${stamp}${extname(inputPath)}`;
    let backupPath = join(backupDir, backupBase);
    for (let n = 1; await Deno.stat(backupPath).then(() => true).catch(() => false); n++) {
      backupPath = join(backupDir, `${basename(backupBase, extname(backupBase))} (${n})${extname(backupBase)}`);
    }
    const targetBase = `${basename(inputPath, extname(inputPath))}${extname(outputPath)}`;
    let targetPath = join(dirname(inputPath), targetBase);
    for (let n = 1; targetPath !== inputPath && await Deno.stat(targetPath).then(() => true).catch(() => false); n++) {
      targetPath = join(dirname(inputPath), `${basename(targetBase, extname(targetBase))} (${n})${extname(targetBase)}`);
    }
    await Deno.rename(inputPath, backupPath);
    try {
      await Deno.rename(outputPath, targetPath);
    } catch (error) {
      await Deno.rename(backupPath, inputPath).catch(() => {});
      throw error;
    }
    return jsonResponse({ ok: true, action: "replace", output: relative(settings.downloadsDir, targetPath).replaceAll("\\", "/"), backup: relative(settings.downloadsDir, backupPath).replaceAll("\\", "/"), originalName });
  }

  if (path === "/api/files/metadata" && method === "GET") {
    const file = url.searchParams.get("file");
    if (!file) return jsonResponse({ error: "Falta parámetro file." }, 400);
    try {
      return jsonResponse(await inspectMediaMetadata(settings.downloadsDir, file));
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  if (path === "/api/files/metadata" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { files?: string[]; tags?: MediaTags };
    if (!Array.isArray(body.files) || !body.tags || typeof body.tags !== "object") {
      return jsonResponse({ error: "Indica los archivos y los metadatos que deseas aplicar." }, 400);
    }
    try {
      const results = await writeMediaMetadata(settings.downloadsDir, body.files, body.tags);
      return jsonResponse({ results }, 201);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  if (path === "/api/files/cover" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { file?: string; coverFile?: string };
    if (!body.file || !body.coverFile) return jsonResponse({ error: "Selecciona un audio y una imagen de portada." }, 400);
    const coverPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, body.coverFile);
    if (!coverPath) return jsonResponse({ error: "La ruta de la portada no es válida." }, 400);
    try {
      const result = await attachAudioCover(settings.downloadsDir, body.file, coverPath);
      return jsonResponse(result, 201);
    } catch (error) {
      return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  }

  if (path === "/api/files/zip" && method === "GET") {
    const folder = url.searchParams.get("folder");
    const fileParams = url.searchParams.getAll("file");
    let targetFiles: string[] = [];
    let archiveName = url.searchParams.get("name") || "veyra-pack";

    if (folder) {
      const folderPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, folder);
      if (!folderPath) return jsonResponse({ error: "Carpeta inválida." }, 400);
      const all = await listDownloadedFiles(settings.downloadsDir);
      const prefix = `${folder.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "")}/`;
      targetFiles = all.filter((f) => f.relativePath.startsWith(prefix)).map((f) => f.relativePath);
      archiveName = folder.split(/[\\/]/).pop() || archiveName;
    } else if (fileParams.length > 0) {
      targetFiles = fileParams;
    }
    return await buildZipResponseFromPaths(targetFiles, archiveName);
  }

  if (path === "/api/files/zip" && method === "POST") {
    const body = await req.json().catch(() => ({})) as { files?: string[]; archiveName?: string };
    if (!Array.isArray(body.files) || body.files.length === 0) {
      return jsonResponse({ error: "Selecciona al menos un archivo para empaquetar en .ZIP." }, 400);
    }
    return await createZipArchiveFileFromPaths(body.files, body.archiveName || "veyra-pack");
  }

  if (path === "/api/files/stream" && method === "GET") {
    const file = url.searchParams.get("file");
    if (!file) return jsonResponse({ error: "Falta parámetro file." }, 400);
    return await serveMediaFile(req, file, false);
  }

  if (path === "/api/files/download" && method === "GET") {
    const file = url.searchParams.get("file");
    if (!file) return jsonResponse({ error: "Falta parámetro file." }, 400);
    return await serveMediaFile(req, file, true);
  }

  if (path === "/api/files" && method === "DELETE") {
    const file = url.searchParams.get("file");
    if (!file) return jsonResponse({ error: "Falta parámetro file." }, 400);
    const fullPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, file);
    if (!fullPath) return jsonResponse({ error: "Ruta inválida." }, 400);
    try {
      await Deno.remove(fullPath);
      await removeLibraryAnnotation(DATA_DIR, file.replaceAll("\\", "/")).catch(() => {});
      return jsonResponse({ ok: true });
    } catch {
      return jsonResponse({ error: "No se pudo eliminar el archivo." }, 404);
    }
  }

  if (path === "/api/settings" && method === "GET") {
    return jsonResponse({ settings: sanitizeSettingsForClient(settings) });
  }

  if (path === "/api/settings" && method === "PUT") {
    const body = await req.json().catch(() => ({})) as Partial<AppSettings> & {
      clearTelegramToken?: boolean;
      clearGiphyApiKey?: boolean;
    };
    const allowedBrowsers = new Set(["none", "chrome", "edge", "firefox", "brave", "opera", "vivaldi", "file"]);
    const cookiesBrowser = allowedBrowsers.has(String(body.cookiesBrowser))
      ? body.cookiesBrowser!
      : settings.cookiesBrowser;
    // The video quality selector was removed: retain the legacy field for old clients,
    // but normalize every saved preference to automatic best-available selection.
    const defaultResolutionCap = "best" as const;
    const requestedTelegramProfile = String(body.telegramDefaultProfile ?? "");
    const telegramDefaultProfile = PROFILES.find((profile) => profile.id === requestedTelegramProfile)?.id
      ?? settings.telegramDefaultProfile;
    const nextToken = body.clearTelegramToken === true
      ? ""
      : boundedString(body.telegramBotToken, "", 256) || settings.telegramBotToken;
    const nextGiphyKey = body.clearGiphyApiKey === true
      ? ""
      : boundedString(body.giphyApiKey, "", 256) || settings.giphyApiKey;

    // Explicit allowlist: downloadsDir, port and legacy PIN cannot be changed through HTTP.
    settings = await saveSettings({
      ...settings,
      maxConcurrent: boundedNumber(body.maxConcurrent, settings.maxConcurrent, 1, 4),
      downloadRateLimit: boundedString(body.downloadRateLimit, settings.downloadRateLimit, 20),
      defaultResolutionCap,
      cookiesBrowser,
      cookiesFilePath: boundedString(body.cookiesFilePath, settings.cookiesFilePath, 2048),
      cookiesProfile: boundedString(body.cookiesProfile, settings.cookiesProfile, 256),
      matrixRainEnabled: boundedBoolean(body.matrixRainEnabled, settings.matrixRainEnabled),
      telegramBotEnabled: boundedBoolean(body.telegramBotEnabled, settings.telegramBotEnabled),
      telegramBotToken: nextToken,
      telegramAllowedIds: boundedString(body.telegramAllowedIds, settings.telegramAllowedIds, 500).replace(/[^0-9,;\s]/g, ""),
      telegramMode: body.telegramMode === "instant" ? "instant" : body.telegramMode === "buttons" ? "buttons" : settings.telegramMode,
      telegramDefaultProfile,
      telegramShowProgress: boundedBoolean(body.telegramShowProgress, settings.telegramShowProgress),
      telegramAllowPlaylists: boundedBoolean(body.telegramAllowPlaylists, settings.telegramAllowPlaylists),
      telegramMaxPlaylistItems: boundedNumber(body.telegramMaxPlaylistItems, settings.telegramMaxPlaylistItems, 1, 50),
      telegramKeepFiles: boundedBoolean(body.telegramKeepFiles, settings.telegramKeepFiles),
      giphyApiKey: nextGiphyKey,
      pinCode: "",
    });
    await telegramBot.configure(settings);
    queue.pump();
    return jsonResponse({
      settings: sanitizeSettingsForClient(settings),
      telegram: telegramBot.getStatus(),
      note: "La carpeta de descargas y el puerto se administran localmente desde data/settings.json y no se aceptan por HTTP.",
    });
  }

  if (path === "/api/update-ytdlp" && method === "POST") {
    const res = await updateYtDlp();
    if (res.ok) {
      const fresh = await getEngineVersions();
      engineVersions.ytDlp = fresh.ytDlp;
    }
    return jsonResponse({ ...res, ytDlpVersion: engineVersions.ytDlp });
  }

  return jsonResponse({ error: "Ruta no encontrada." }, 404);
}

function sanitizeSettingsForClient(s: AppSettings) {
  return {
    port: s.port,
    downloadsDir: s.downloadsDir,
    maxConcurrent: s.maxConcurrent,
    downloadRateLimit: s.downloadRateLimit,
    defaultProfile: s.defaultProfile,
    defaultResolutionCap: s.defaultResolutionCap,
    cookiesBrowser: s.cookiesBrowser,
    cookiesFilePath: s.cookiesFilePath,
    cookiesProfile: s.cookiesProfile,
    matrixRainEnabled: s.matrixRainEnabled,
    telegramBotEnabled: s.telegramBotEnabled,
    telegramAllowedIds: s.telegramAllowedIds,
    telegramMode: s.telegramMode,
    telegramDefaultProfile: s.telegramDefaultProfile,
    telegramShowProgress: s.telegramShowProgress,
    telegramAllowPlaylists: s.telegramAllowPlaylists,
    telegramMaxPlaylistItems: s.telegramMaxPlaylistItems,
    telegramKeepFiles: s.telegramKeepFiles,
    hasTelegramToken: Boolean(s.telegramBotToken),
    hasGiphyApiKey: Boolean(s.giphyApiKey),
    mode: "local" as const,
  };
}

async function handler(req: Request): Promise<Response> {
  const localError = validateLocalRequest(req);
  if (localError) return withSecurityHeaders(jsonResponse({ error: localError }, 403));

  const url = new URL(req.url);
  if (req.headers.get("content-length")) {
    const length = Number(req.headers.get("content-length"));
    if (Number.isFinite(length) && length > 5 * 1024 * 1024) {
      return withSecurityHeaders(jsonResponse({ error: "La petición supera el límite de 5 MB." }, 413));
    }
  }

  if (url.pathname === "/ws") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return withSecurityHeaders(new Response("Expected WebSocket", { status: 426 }));
    }
    const { socket, response } = Deno.upgradeWebSocket(req);
    let unsubscribe: (() => void) | null = null;
    socket.onopen = () => {
      unsubscribe = queue.subscribe((event) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
      });
    };
    socket.onclose = () => unsubscribe?.();
    socket.onerror = () => unsubscribe?.();
    return response;
  }

  try {
    let response: Response;
    if (url.pathname === "/api/dev/changes" && req.method === "GET") {
      response = jsonResponse({
        assets: await getDevFileSignature(PUBLIC_DIR, DEV_WATCH_FILES),
        backend: await getDevFileSignature(join(PROJECT_ROOT, "src"), DEV_BACKEND_FILES),
        watchedAssets: DEV_WATCH_FILES.length,
        watchedBackend: DEV_BACKEND_FILES.length,
      });
    }
    else if (url.pathname.startsWith("/api/")) response = await handleApi(req, url);
    else if (url.pathname === "/mini") response = await serveStatic("/mini.html");
    else response = await serveStatic(url.pathname);
    return withSecurityHeaders(response);
  } catch (error) {
    console.error("  error atendiendo solicitud local:", error instanceof Error ? error.message : error);
    return withSecurityHeaders(jsonResponse({ error: "Error interno del servidor local." }, 500));
  }
}

console.log("╔══════════════════════════════════════════════════════════╗");
console.log("║             VEYRA — YOUR MEDIA, YOUR UNIVERSE            ║");
console.log("╚══════════════════════════════════════════════════════════╝");
console.log(`  yt-dlp : ${engineVersions.ytDlp}`);
console.log(`  ffmpeg : ${engineVersions.ffmpeg}`);
console.log(`  carpeta: ${settings.downloadsDir}`);
console.log(`  acceso : http://127.0.0.1:${settings.port}`);
console.log("  modo   : local solamente (LAN desactivada)");
// Red de seguridad: un error suelto (p. ej. de Telegram) no debe tumbar todo el servidor.
globalThis.addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  console.error("  error no controlado:", e.reason instanceof Error ? e.reason.message : e.reason);
});

// No bloquear el arranque de la web si Telegram tarda en responder.
telegramBot.configure(settings).catch((err) => {
  console.error("  telegram: no se pudo configurar:", err instanceof Error ? err.message : err);
});

Deno.serve({ hostname: "127.0.0.1", port: settings.port }, handler);
