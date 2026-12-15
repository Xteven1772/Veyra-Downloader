import { dirname, join } from "node:path";
import type { AppSettings } from "./types.ts";
import { buildCookieArgs } from "./ytdlp.ts";

// ───────────────────────────── Tipos de medios ─────────────────────────────

export type MediaKind = "image" | "video" | "audio" | "other";

export interface MediaItem {
  url: string;
  kind: MediaKind;
  /** Extensión sin punto, en minúsculas (jpg, png, mp4…). */
  ext: string;
  /** true si es un GIF animado (en X los "GIF" son mp4 sin audio). */
  gif?: boolean;
}

export interface ResolvedMedia {
  /** De dónde salió la lista: "directo", "fxtwitter" o "gallery-dl". */
  source: "directo" | "fxtwitter" | "gallery-dl";
  items: MediaItem[];
  /** Se usa como Referer al bajar los archivos (algunos CDN lo exigen). */
  referer?: string;
}

/** Imágenes que Telegram acepta como foto. */
export const PHOTO_EXTS = new Set(["jpg", "jpeg", "png", "webp"]);
const IMAGE_EXTS = new Set(["jpg", "jpeg", "jfif", "png", "webp", "gif", "bmp", "avif", "heic", "heif", "tif", "tiff", "svg", "jxl"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "mkv", "m4v", "avi", "wmv", "flv", "ts", "mts", "m2ts", "mpg", "mpeg", "mpe", "mpv", "m2v", "3gp", "3g2", "ogv", "vob", "asf", "mxf", "f4v", "divx"]);
const AUDIO_EXTS = new Set(["mp3", "m4a", "m4b", "aac", "ogg", "oga", "opus", "wav", "flac", "aiff", "aif", "wma", "amr", "ape", "wv", "tta", "ac3", "eac3", "dts", "caf", "au", "ra"]);

export function classifyExt(ext: string): MediaKind {
  const e = ext.toLowerCase();
  if (IMAGE_EXTS.has(e)) return "image";
  if (VIDEO_EXTS.has(e)) return "video";
  if (AUDIO_EXTS.has(e)) return "audio";
  return "other";
}

/** Extensión del archivo al que apunta una URL (ignora el query string). */
export function extFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname;
    const m = /\.([a-z0-9]{2,5})$/i.exec(path);
    return m ? m[1].toLowerCase() : "";
  } catch {
    return "";
  }
}

export function isDirectImageUrl(url: string): boolean {
  return classifyExt(extFromUrl(url)) === "image";
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** ID de un post de X/Twitter, si el enlace lo es. */
export function parseXStatus(url: string): { id: string } | null {
  const host = hostOf(url);
  if (!/(^|\.)(x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com$/.test(host)) return null;
  const m = /\/status(?:es)?\/(\d+)/.exec(url);
  return m ? { id: m[1] } : null;
}

export function isTikTokUrl(url: string): boolean {
  return /(^|\.)tiktok\.com$/.test(hostOf(url));
}

export function isTikTokPhotoUrl(url: string): boolean {
  return isTikTokUrl(url) && /\/photo\//.test(url);
}

export function isTikTokProfileUrl(url: string): boolean {
  return isTikTokUrl(url) && /\/@[a-z0-9._]+(?:\/)?(?:[?#].*)?$/i.test(url);
}

export function isInstagramPostUrl(url: string): boolean {
  return /(^|\.)instagram\.com$/.test(hostOf(url)) && /\/(p|tv|reel|reels)\//.test(url);
}

/** Sitios donde suele haber publicaciones de solo imágenes que yt-dlp no descarga. */
export function isImageHeavySite(url: string): boolean {
  return /(^|\.)(tiktok|instagram|pinterest|pixiv|reddit|tumblr|imgur|flickr|deviantart|bsky|threads)\.[a-z.]+$/.test(hostOf(url)) ||
    /(^|\.)(x|twitter)\.com$/.test(hostOf(url));
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

// ───────────────────────────── Red: sondeo y descargas ─────────────────────────────

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

/** Averigua qué es una URL sin bajarla (Content-Type y tamaño). */
export async function probeContentType(url: string, timeoutMs = 8000): Promise<{ type: string; size?: number } | null> {
  const attempt = async (init: RequestInit) => {
    const res = await fetch(url, {
      ...init,
      headers: { "user-agent": BROWSER_UA, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "follow",
    });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const len = Number(res.headers.get("content-length") ?? "");
    await res.body?.cancel().catch(() => {});
    if (!res.ok && res.status !== 206) return null;
    return { type, size: Number.isFinite(len) && len > 0 ? len : undefined };
  };
  try {
    return await attempt({ method: "HEAD" }) ?? await attempt({ method: "GET", headers: { range: "bytes=0-0" } });
  } catch {
    try {
      return await attempt({ method: "GET", headers: { range: "bytes=0-0" } });
    } catch {
      return null;
    }
  }
}

export function mediaFromContentType(type: string, url: string): MediaItem | null {
  const ext = extFromUrl(url) || (type.split("/")[1] ?? "").replace("jpeg", "jpg").replace("mpeg", "mp3");
  if (type.startsWith("image/")) return { url, kind: "image", ext: ext || "jpg" };
  if (type.startsWith("video/")) return { url, kind: "video", ext: ext || "mp4" };
  if (type.startsWith("audio/")) return { url, kind: "audio", ext: ext || "mp3" };
  // CDNs often serve legitimate media as application/octet-stream. Trust a known
  // media extension only for generic binary responses, never for HTML/text pages.
  if (["application/octet-stream", "binary/octet-stream", "application/mp4"].includes(type)) {
    const kind = classifyExt(ext);
    if (kind !== "other") return { url, kind, ext };
  }
  return null;
}

/** Descarga un archivo a memoria (sin tocar el disco). Falla si supera maxBytes. */
export async function fetchBytes(
  url: string,
  opts: { referer?: string; maxBytes: number; timeoutMs?: number },
): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await fetch(url, {
    headers: { "user-agent": BROWSER_UA, ...(opts.referer ? { referer: opts.referer } : {}) },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
    redirect: "follow",
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  const len = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(len) && len > opts.maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new TooLargeError(len);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > opts.maxBytes) throw new TooLargeError(bytes.byteLength);
  return { bytes, mime: (res.headers.get("content-type") ?? "").split(";")[0].trim() };
}

export class TooLargeError extends Error {
  size: number;
  constructor(size: number) {
    super(`El archivo pesa ${formatBytes(size)}`);
    this.name = "TooLargeError";
    this.size = size;
  }
}

/** Descarga un archivo directo al disco (se usa cuando no cabe en Telegram y hay que dejarlo en el PC). */
export async function downloadToFile(url: string, destPath: string, opts: { referer?: string; timeoutMs?: number } = {}): Promise<number> {
  const res = await fetch(url, {
    headers: { "user-agent": BROWSER_UA, ...(opts.referer ? { referer: opts.referer } : {}) },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 600_000),
    redirect: "follow",
  });
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status}`);
  }
  await Deno.mkdir(dirname(destPath), { recursive: true });
  const file = await Deno.open(destPath, { write: true, create: true, truncate: true });
  await res.body.pipeTo(file.writable);
  return (await Deno.stat(destPath)).size;
}

// ───────────────────────────── X / Twitter (FxTwitter) ─────────────────────────────

/**
 * Lista las fotos, videos y GIFs de un post de X usando la API pública de FxTwitter (sin clave).
 * Sirve para publicaciones de solo imágenes, que yt-dlp no descarga.
 */
export async function resolveXMedia(url: string): Promise<ResolvedMedia | null> {
  const status = parseXStatus(url);
  if (!status) return null;
  try {
    const res = await fetch(`https://api.fxtwitter.com/i/status/${status.id}`, {
      headers: { "user-agent": "VeyraStudio/1.0 (bot personal)" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    return parseFxTwitter(await res.json(), url);
  } catch {
    return null;
  }
}

export function parseFxTwitter(json: unknown, pageUrl: string): ResolvedMedia | null {
  const tweet = (json as { tweet?: { media?: { photos?: unknown[]; videos?: unknown[] } } })?.tweet;
  const media = tweet?.media;
  if (!media) return null;
  const items: MediaItem[] = [];
  for (const p of (media.photos ?? []) as Array<{ url?: string }>) {
    if (!p?.url) continue;
    const ext = extFromUrl(p.url) || "jpg";
    // pbs.twimg.com entrega la versión original con ?name=orig
    const full = /pbs\.twimg\.com/.test(p.url) && !p.url.includes("?") ? `${p.url}?name=orig` : p.url;
    items.push({ url: full, kind: "image", ext });
  }
  for (const v of (media.videos ?? []) as Array<{ url?: string; type?: string }>) {
    if (!v?.url) continue;
    const ext = extFromUrl(v.url);
    // Do not save streaming manifests (.m3u8/.mpd) under a fake .mp4 extension.
    // Leave those links to yt-dlp, which can select and merge their streams.
    if (["m3u8", "mpd"].includes(ext)) continue;
    items.push({ url: v.url, kind: "video", ext: ext || "mp4", gif: v.type === "gif" });
  }
  return items.length > 0 ? { source: "fxtwitter", items, referer: pageUrl } : null;
}

// ───────────────────────────── gallery-dl ─────────────────────────────

let galleryCmd: string | null | undefined;

/** Busca gallery-dl en el PATH o junto al proyecto (gallery-dl.exe, bin/gallery-dl.exe). */
export async function findGalleryDl(): Promise<string | null> {
  if (galleryCmd !== undefined) return galleryCmd;
  const candidates = ["gallery-dl", join(Deno.cwd(), "gallery-dl.exe"), join(Deno.cwd(), "bin", "gallery-dl.exe")];
  for (const cmd of candidates) {
    try {
      const out = await new Deno.Command(cmd, { args: ["--version"], stdout: "null", stderr: "null" }).output();
      if (out.success) return (galleryCmd = cmd);
    } catch {
      // probar el siguiente
    }
  }
  return (galleryCmd = null);
}

/** Olvida el resultado en caché (p. ej. si el usuario instala gallery-dl con el programa abierto). */
export function resetGalleryDlCache(): void {
  galleryCmd = undefined;
}

/** Interpreta la salida de `gallery-dl -j` (JSON array) o JSON Lines.
 * gallery-dl emite mensajes [3, URL, metadata] para cada archivo; los
 * mensajes [2, metadata] solo establecen metadatos del post y se ignoran.
 */
export function parseGalleryDlJson(stdout: string): MediaItem[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const records: unknown[] = [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      // A one-line JSONL stream is itself one [message, ...] tuple. A normal
      // JSON dump is an array containing several message tuples.
      if (typeof parsed[0] === "number") records.push(parsed);
      else records.push(...parsed);
    } else records.push(parsed);
  } catch {
    // Algunas instalaciones habilitan output.jsonl en su configuración global.
    // En ese modo cada mensaje del protocolo es un objeto/array JSON por línea.
    for (const line of trimmed.split(/\r?\n/).map((part) => part.trim()).filter(Boolean)) {
      try { records.push(JSON.parse(line) as unknown); } catch { /* ignorar líneas de log ajenas al protocolo */ }
    }
  }

  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const visit = (entry: unknown): void => {
    if (!Array.isArray(entry)) return;
    if (entry[0] === 3 && typeof entry[1] === "string") {
      const url = entry[1];
      if (!/^https?:\/\//i.test(url) || seen.has(url)) return; // ytdl:… se entrega a yt-dlp
      const meta = (entry[2] && typeof entry[2] === "object" ? entry[2] : {}) as Record<string, unknown>;
      const ext = String(meta.extension ?? extFromUrl(url) ?? "").toLowerCase().replace(/^\./, "");
      if (!ext) return;
      seen.add(url);
      items.push({ url, kind: classifyExt(ext), ext, gif: ext === "gif" });
      return;
    }
    // JSON array de mensajes o líneas JSONL que contienen un mensaje.
    for (const child of entry) if (Array.isArray(child)) visit(child);
  };
  for (const record of records) visit(record);
  return items;
}
export interface GalleryDlResult {
  media: ResolvedMedia | null;
  /** Primera línea útil del error de gallery-dl, para mostrarla si no se encontró nada. */
  error?: string;
}

export async function resolveWithGalleryDl(url: string, settings: AppSettings, maxItems = 30): Promise<GalleryDlResult> {
  const cmd = await findGalleryDl();
  if (!cmd) return { media: null, error: "gallery-dl no está instalado" };
  try {
    const out = await new Deno.Command(cmd, {
      args: ["-j", "--range", `1-${maxItems}`, ...buildCookieArgs(settings), url],
      stdout: "piped",
      stderr: "piped",
      signal: AbortSignal.timeout(45_000),
    }).output();
    const items = parseGalleryDlJson(new TextDecoder().decode(out.stdout));
    if (items.length > 0) return { media: { source: "gallery-dl", items, referer: url } };
    const err = new TextDecoder().decode(out.stderr).split("\n").map((l) => l.trim()).filter(Boolean).pop();
    return { media: null, error: err };
  } catch (err) {
    return { media: null, error: err instanceof Error ? err.message : String(err) };
  }
}

// ───────────────────────────── Giphy (GIFs gratis) ─────────────────────────────

/** Búsquedas por estado de ánimo (en inglés rinden mejor en Giphy). */
export const GIF_QUERIES = {
  greet: ["hello wave", "hey there", "hi friend"],
  thanks: ["you're welcome", "no problem", "anytime"],
  done: ["celebration", "yes success", "happy dance", "mic drop"],
  error: ["oh no", "facepalm", "confused", "sad"],
  bye: ["bye wave", "see you later"],
  loading: ["uma musume waiting", "uma musume loading", "uma musume thinking", "anime loading", "anime waiting"],
} as const;

export type GifMood = keyof typeof GIF_QUERIES;

/** Cliente mínimo de la API de Giphy. Con la clave beta gratuita hay ~100 llamadas/hora, por eso se guarda caché. */
export class GiphyClient {
  private cache = new Map<string, { at: number; urls: string[] }>();
  private calls: number[] = [];

  constructor(private getKey: () => string) {}

  get enabled(): boolean {
    return Boolean(this.getKey());
  }

  async random(mood: GifMood): Promise<string | null> {
    const key = this.getKey();
    if (!key) return null;
    const queries = GIF_QUERIES[mood];
    const q = queries[Math.floor(Math.random() * queries.length)];

    const cached = this.cache.get(q);
    if (cached && Date.now() - cached.at < 30 * 60_000 && cached.urls.length > 0) {
      return cached.urls[Math.floor(Math.random() * cached.urls.length)];
    }

    // Guardia de cuota: máximo 80 llamadas por hora.
    const hourAgo = Date.now() - 3_600_000;
    this.calls = this.calls.filter((t) => t > hourAgo);
    if (this.calls.length >= 80) return null;
    this.calls.push(Date.now());

    try {
      const api = `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=25&rating=g`;
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      const json = await res.json() as { data?: Array<{ images?: Record<string, { mp4?: string; url?: string }> }> };
      const urls = (json.data ?? [])
        .map((g) => g.images?.fixed_height?.mp4 ?? g.images?.original?.mp4 ?? g.images?.original?.url)
        .filter((u): u is string => typeof u === "string" && u.length > 0);
      this.cache.set(q, { at: Date.now(), urls });
      return urls.length > 0 ? urls[Math.floor(Math.random() * urls.length)] : null;
    } catch {
      return null;
    }
  }
}
