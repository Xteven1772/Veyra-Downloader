import { basename, dirname, extname, join, relative } from "node:path";
import { ensureSafeDownloadDirectory, resolveSafeExistingDownloadPath, TELEGRAM_TMP_DIR } from "./config.ts";
import { categoryForExtension } from "./storage.ts";
import {
  downloadToFile,
  extFromUrl,
  fetchBytes,
  findGalleryDl,
  formatBytes,
  GiphyClient,
  type GifMood,
  isDirectImageUrl,
  isImageHeavySite,
  isTikTokPhotoUrl,
  type MediaItem,
  mediaFromContentType,
  PHOTO_EXTS,
  probeContentType,
  type ResolvedMedia,
  resolveWithGalleryDl,
  resolveXMedia,
  TooLargeError,
} from "./extras.ts";
import type { DownloadQueue, QueueEvent } from "./queue.ts";
import type {
  AppSettings,
  DownloadOptions,
  InspectResult,
  ProfileId,
  QueueJob,
} from "./types.ts";
import {
  diagnoseYtDlpError,
  type ErrorDiagnosis,
  getEngineVersions,
  inspectUrl,
  isValidHttpUrl,
  YtDlpError,
} from "./ytdlp.ts";
import { buildZipArchive, type ZipEntryInput } from "./zip.ts";

const TELEGRAM_MAX_UPLOAD_BYTES = Math.floor(49.5 * 1024 * 1024);
/** Telegram solo acepta como "foto" archivos de hasta 10 MB; más grandes van como documento. */
const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
/** Tope de archivos que el bot procesa de una sola publicación. */
const MAX_MEDIA_ITEMS = 30;
const GALLERY_HINT =
  "🖼️ Para publicaciones de solo imágenes necesito <b>gallery-dl</b>. Usa el comando /instalar y abre el botón oficial de descarga; después reinicia Veyra.";

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Elige hasta 6 calidades bien espaciadas entre las que ofrece la fuente (la mejor y luego saltos de ~25 %). */
export function pickTiers(heights: number[]): number[] {
  const sorted = [...new Set(heights.filter((h) => h >= 144))].sort((a, b) => b - a);
  const chosen: number[] = [];
  for (const h of sorted) {
    if (chosen.length >= 6) break;
    if (chosen.length === 0 || h <= chosen[chosen.length - 1] * 0.75) chosen.push(h);
  }
  return chosen;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", m4v: "video/mp4",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac",
};

interface DeliveryResult {
  sent: number;
  photos: number;
  savedOnPc: string[];
  failed: string[];
  /** Subcarpeta donde se guardan los archivos de esta publicación (p. ej. "x.com 2131837276346810776"). */
  folder: string;
  /** Archivos que ya quedaron en el PC (respaldo o "conservar copia"). */
  savedFiles: OfferFile[];
  savedUrls: Set<string>;
}

/** Carpeta (dentro de descargas) para lo que el usuario quiera apartar como contenido +18. */
const NSFW_DIR = "NSFW";
/** Cuánto tiempo se conserva en disco un video/audio ya enviado, por si quieres guardarlo con el botón. */
const SAVE_WINDOW_MS = 10 * 60_000;
/** Cuánto tiempo siguen activos los botones de guardar/originales. */
const OFFER_TTL_MS = 30 * 60_000;

/** Ventana para guardar lo ya enviado (se puede acortar con NMS_SAVE_WINDOW_MS, útil para pruebas). */
function saveWindowMs(): number {
  try {
    const v = Number(Deno.env.get("NMS_SAVE_WINDOW_MS"));
    return v > 0 ? v : SAVE_WINDOW_MS;
  } catch {
    return SAVE_WINDOW_MS;
  }
}

type InlineKeyboard = Array<Array<{ text: string; callback_data?: string; url?: string }>>;

/** Un archivo en el disco que se puede guardar o mover desde los botones. */
interface OfferFile {
  abs: string;
  /** true = está en la carpeta temporal y se borrará si no se guarda a tiempo. */
  temp: boolean;
  jobId?: string;
  /** Ruta tal como la conoce el historial de la web (relativa a descargas). */
  jobRel?: string;
}

/** Lo que el usuario puede guardar/mover después de recibir algo. */
interface SaveOffer {
  chatId: number;
  messageId: number;
  files: OfferFile[];
  /** Enviados por URL (sin pasar por disco): para guardarlos hay que volver a bajarlos. */
  items: MediaItem[];
  /** Fotos enviadas, para el botón "sin comprimir". */
  originals: MediaItem[];
  referer?: string;
  folder: string;
  timer?: ReturnType<typeof setTimeout>;
}

const GIF_CHANCE: Record<GifMood, number> = { greet: 1, thanks: 1, bye: 1, done: 0.5, error: 0.5, loading: 1 };

// ───────── Personalidad del bot: frases con variantes para que no suene repetitivo ─────────
const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const GREET_RE = /^(hola+|holi+|hey+|buenas|buenos d[ií]as|buen d[ií]a|qu[eé] tal|ola|hello|hi)\b/i;
const THANKS_RE = /^(gracias|muchas gracias|mil gracias|grax|thx|thanks|ty)\b/i;
const BYE_RE = /^(chao|chau|adi[oó]s|bye|nos vemos|hasta luego)\b/i;

function telegramCommand(text: string): string {
  const token = text.trim().split(/\s+/, 1)[0] ?? "";
  return token.split("@")[0].toLowerCase();
}

const PROFILE_NAMES: Record<string, string> = {
  video_1080p60: "video 1080p60 🎬",
  video_720p60: "video 720p60 ⚡",
  music_mp3: "MP3 🎵",
  music_flac: "FLAC 💎",
  music_m4a: "M4A 🎧",
  music_opus: "OPUS 🔊",
};

function progressComment(pct: number): string {
  if (pct < 15) return pick(["Arrancando motores 🚀", "Calentando… 🔥", "Empezando con todo 💨"]);
  if (pct < 50) return pick(["Vamos por buen camino 💪", "Avanzando bien 😎", "Todo fluye por aquí 🌊"]);
  if (pct < 80) return pick(["Ya pasamos la mitad 😎", "Más de la mitad, tranqui 🙌", "Va volando ✨"]);
  if (pct < 97) return pick(["Casi, casi… 🤏", "Ya se huele el final 👃", "Un poquito más ⏳"]);
  return pick(["Últimos retoques ✨", "Dejándolo bonito 🎀", "Ya mismito 🏁"]);
}

function renderDiagnosis(d: Pick<ErrorDiagnosis, "summary" | "causes" | "tips">): string {
  const parts = [`<b>Motivo:</b> ${escapeHtml(d.summary)}`];
  if (d.causes.length > 0) {
    parts.push(`\n<b>Posibles causas:</b>\n${d.causes.map((c) => `• ${escapeHtml(c)}`).join("\n")}`);
  }
  if (d.tips.length > 0) {
    parts.push(`\n<b>Qué puedes probar:</b>\n${d.tips.map((t) => `• ${escapeHtml(t)}`).join("\n")}`);
  }
  return parts.join("\n");
}

function explainUploadError(msg: string): string {
  const l = msg.toLowerCase();
  if (l.includes("too large") || l.includes("too big")) return "Telegram lo rechazó por tamaño (límite de 50 MB para bots)";
  if (l.includes("too many requests") || l.includes("retry after")) return "Telegram me pidió ir más despacio (límite de envíos), reintenta en un momento";
  if (l.includes("timeout") || l.includes("aborted") || l.includes("network") || l.includes("connection") || l.includes("fetch")) {
    return "se cortó la conexión al subirlo, puede ser tu internet o que el archivo sea pesado";
  }
  if (l.includes("wrong file") || l.includes("failed to get http url") || l.includes("bad request")) return "Telegram no aceptó el archivo (formato o contenido inválido)";
  if (l.includes("forbidden") || l.includes("blocked")) return "no tengo permiso para escribirte (¿bloqueaste el bot?)";
  return msg || "error al subir";
}

export interface TelegramStatus {
  enabled: boolean;
  connected: boolean;
  username?: string;
  error?: string;
}

interface PendingSelection {
  id: string;
  chatId: number;
  messageId: number;
  userId: number;
  userName: string;
  userMessageId: number;
  url: string;
  inspected?: InspectResult;
  createdAt: number;
}

interface TrackedBatch {
  chatId: number;
  messageId: number;
  userMessageId: number;
  userName: string;
  /** true si los archivos están en la carpeta temporal y deben borrarse tras enviarse. */
  temporary: boolean;
  title: string;
  jobIds: Set<string>;
  completedFiles: string[];
  failures: Array<Pick<ErrorDiagnosis, "summary" | "causes" | "tips">>;
  deliveryMode: "individual" | "zip";
  lastEditAt: number;
  finished: boolean;
}

interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string };
    message?: {
      message_id: number;
      chat: { id: number };
      reply_markup?: { inline_keyboard: Array<Array<{ text: string; callback_data?: string }>> };
    };
    data?: string;
  };
}

export function extractFirstHttpUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;
  const candidate = match[0].replace(/[),.!?;:]+$/, "");
  return isValidHttpUrl(candidate) ? candidate : null;
}

export function parseAllowedIds(raw: string): Set<number> {
  const set = new Set<number>();
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const n = Number(trimmed);
    if (Number.isSafeInteger(n) && n > 0) set.add(n);
  }
  return set;
}

export function formatProgressBar(pct: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const filled = Math.round(clamped / 10);
  return `${"▓".repeat(filled)}${"░".repeat(10 - filled)} ${clamped}%`;
}

export class TelegramBotService {
  private queue: DownloadQueue;
  private getSettings: () => AppSettings;
  private currentToken = "";
  private abortCtrl: AbortController | null = null;
  private status: TelegramStatus = { enabled: false, connected: false };
  private pending = new Map<string, PendingSelection>();
  private trackedBatches = new Map<string, TrackedBatch>();
  private jobToBatch = new Map<string, string>();
  private unsubscribeQueue: (() => void) | null = null;
  private offset = 0;
  private gifs = new GiphyClient(() => this.getSettings().giphyApiKey);
  /** Un solo GIF de estado activo por chat; se sustituye al cambiar el diálogo. */
  private activeGifMessages = new Map<number, number>();
  /** Ofertas activas de "guardar en el PC / mover a NSFW / originales". */
  private offers = new Map<string, SaveOffer>();
  private handledCompressionEvents = new Set<string>();

  constructor(queue: DownloadQueue, getSettings: () => AppSettings) {
    this.queue = queue;
    this.getSettings = getSettings;
  }

  async configure(settings: AppSettings): Promise<void> {
    const token = settings.telegramBotEnabled ? settings.telegramBotToken.trim() : "";
    if (token === this.currentToken && (token === "" || this.abortCtrl !== null)) {
      return;
    }

    this.stop();
    this.currentToken = token;

    if (!token) {
      this.status = { enabled: false, connected: false };
      return;
    }

    this.status = { enabled: true, connected: false };
    this.abortCtrl = new AbortController();
    this.unsubscribeQueue = this.queue.subscribe((ev) => this.onQueueEvent(ev));

    try {
      // Si el bot tiene un webhook activo, getUpdates falla con "409 Conflict".
      // Lo quitamos para poder usar long-polling.
      await this.callApi("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
      const me = await this.callApi<{ username?: string }>("getMe", {});
      this.status = { enabled: true, connected: true, username: me.username };
      await this.callApi("setMyCommands", {
        commands: [
          { command: "start", description: "Ver ayuda y comandos de Veyra" },
          { command: "cola", description: "Consultar descargas activas" },
          { command: "estado", description: "Comprobar herramientas instaladas" },
          { command: "instalar", description: "Instalar o localizar gallery-dl" },
          { command: "comprimir", description: "Comprimir un vídeo de tu biblioteca local" },
          { command: "id", description: "Mostrar tu ID de Telegram" },
        ],
      }).catch((error) => console.warn("  telegram: no pude actualizar el menú de comandos:", error instanceof Error ? error.message : error));
      console.log(`  telegram: @${me.username ?? "bot"} conectado`);
      void this.pollLoop(this.abortCtrl.signal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.status = { enabled: true, connected: false, error: msg };
      console.error(`  telegram: error al iniciar (${msg})`);
      void this.pollLoop(this.abortCtrl.signal);
    }
  }

  stop(): void {
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    this.unsubscribeQueue?.();
    this.unsubscribeQueue = null;
    this.currentToken = "";
    this.status = { enabled: false, connected: false };
  }

  getStatus(): TelegramStatus {
    return { ...this.status };
  }

  /** Sends a GIPHY-hosted animation to the Telegram IDs explicitly allowed in settings. */
  async sendGifToAllowedUsers(rawUrl: string): Promise<{ sent: number; failed: number }> {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || !/(^|\.)giphy\.com$/i.test(url.hostname)) {
      throw new Error("Solo se permiten enlaces HTTPS alojados en dominios de GIPHY.");
    }
    if (!this.currentToken) throw new Error("El bot de Telegram no está configurado o conectado.");
    const ids = parseAllowedIds(this.getSettings().telegramAllowedIds);
    if (ids.size === 0) throw new Error("Configura al menos un ID de Telegram permitido en Ajustes.");
    let sent = 0;
    let failed = 0;
    for (const chatId of ids) {
      try {
        await this.callApi("sendAnimation", { chat_id: chatId, animation: url.toString() }, undefined, 30_000);
        sent++;
      } catch {
        failed++;
      }
    }
    if (sent === 0) throw new Error("Telegram no aceptó el GIF en ninguno de los chats permitidos.");
    return { sent, failed };
  }

  private async pollLoop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const updates = await this.callApi<TgUpdate[]>(
          "getUpdates",
          {
            offset: this.offset,
            timeout: 25,
            allowed_updates: ["message", "callback_query"],
          },
          signal,
          45_000,
        );

        if (!this.status.connected) {
          const me = await this.callApi<{ username?: string }>("getMe", {}, signal).catch(() => null);
          this.status = { enabled: true, connected: true, username: me?.username ?? this.status.username };
        }

        for (const u of updates) {
          this.offset = Math.max(this.offset, u.update_id + 1);
          void this.handleUpdate(u);
        }

        // Purge stale pending selections older than 20 mins
        const cutoff = Date.now() - 20 * 60_000;
        for (const [k, v] of this.pending.entries()) {
          if (v.createdAt < cutoff) this.pending.delete(k);
        }
      } catch (err) {
        if (signal.aborted) break;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg !== this.status.error) {
          console.error(`  telegram: error en polling (${msg})`);
          if (/conflict/i.test(msg)) {
            console.error(
              "  telegram: otra instancia está usando este bot (otra ventana de Deno, el .exe compilado u otro servidor). Ciérralas y deja solo una.",
            );
          } else if (/unauthorized/i.test(msg)) {
            console.error("  telegram: el token es inválido o fue revocado. Genera uno nuevo con @BotFather.");
          }
        }
        this.status = {
          enabled: true,
          connected: false,
          username: this.status.username,
          error: msg,
        };
        await sleep(/unauthorized/i.test(msg) ? 30_000 : 3000, signal);
      }
    }
  }

  private async handleUpdate(u: TgUpdate): Promise<void> {
    try {
      await this.handleUpdateInner(u);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  telegram: error procesando actualización (${msg})`);
      const userId = u.message?.from?.id ?? u.callback_query?.from.id;
      const chatId = u.message?.chat.id ?? u.callback_query?.message?.chat.id;
      const allowed = parseAllowedIds(this.getSettings().telegramAllowedIds);
      if (chatId && userId && allowed.has(userId)) {
        const lower = msg.toLowerCase();
        const friendly = lower.includes("filter not found") || lower.includes("error opening output files")
          ? "FFmpeg no pudo procesar el archivo o su miniatura. La extracción puede haberse iniciado, pero el procesamiento final falló. Revisa Diagnóstico en Veyra y vuelve a intentarlo."
          : lower.includes("429") || lower.includes("too many requests")
          ? "La plataforma limitó temporalmente las solicitudes. Espera un momento y vuelve a intentarlo."
          : lower.includes("private") || lower.includes("unavailable")
          ? "El contenido es privado, fue eliminado o ya no está disponible."
          : lower.includes("cookies") || lower.includes("login") || lower.includes("sign in")
          ? "La plataforma necesita una sesión iniciada. Configura las cookies del navegador en Ajustes de Veyra."
          : "No pude completar esta acción. Revisa el estado de Veyra desde la web y vuelve a intentarlo.";
        await this.sendMessage(chatId, `⚠️ ${friendly}`).catch(() => {});
      }
    }
  }

  private async handleUpdateInner(u: TgUpdate): Promise<void> {
    const settings = this.getSettings();
    const allowed = parseAllowedIds(settings.telegramAllowedIds);

    if (u.message) {
      const msg = u.message;
      const userId = msg.from?.id;
      const chatId = msg.chat.id;
      const text = (msg.text ?? "").trim();
      const name = msg.from?.first_name?.trim() || "crack";
      const nameH = escapeHtml(name);
      if (!userId || !text) return;

      if (text === "/id") {
        await this.sendMessage(
          chatId,
          `🆔 ¡Claro, ${nameH}! Tu ID numérico de Telegram es: <code>${userId}</code>\n\nPégalo en <b>Ajustes → IDs autorizados</b> de Veyra Studio y quedamos listos.`,
          "HTML",
        );
        return;
      }

      if (allowed.size === 0) {
        await this.sendMessage(
          chatId,
          `🔒 ¡Hola, ${nameH}! Todavía no tengo dueño configurado.\nTu ID es: <code>${userId}</code>\nAgrégalo en Ajustes de la web local y empezamos a descargar 😉`,
          "HTML",
        );
        return;
      }

      if (!allowed.has(userId)) {
        return; // Silently ignore unauthorized users
      }

      const command = telegramCommand(text);
      if (command === "/instalar" || command === "/install") {
        const [versions, galleryDl] = await Promise.all([getEngineVersions(), findGalleryDl()]);
        const status = galleryDl
          ? "✅ <b>gallery-dl ya está instalado.</b> Puedes utilizar enlaces de publicaciones con imágenes."
          : "⚠️ <b>gallery-dl todavía no está instalado.</b> Descárgalo y coloca <code>gallery-dl.exe</code> junto a Veyra o en una carpeta incluida en PATH. Después reinicia Veyra.";
        const keyboard: InlineKeyboard = [
          [{ text: "⬇️ Descargar gallery-dl para Windows", url: "https://github.com/mikf/gallery-dl/releases/latest" }],
          [{ text: "📖 Guía de instalación", url: "https://github.com/mikf/gallery-dl#installation" }],
        ];
        await this.sendMessage(
          chatId,
          [
            "🧰 <b>Instalación de herramientas de Veyra</b>",
            "",
            status,
            "",
            `yt-dlp: ${escapeHtml(versions.ytDlp)} · FFmpeg: ${escapeHtml(versions.ffmpeg)}`,
            "",
            "El botón abre la fuente oficial. No descargues ejecutables desde páginas de terceros.",
          ].join("\n"),
          "HTML",
          keyboard,
        );
        return;
      }

      if (command === "/comprimir" || command === "/compress") {
        let relativePath = text.replace(/^\/comprimir(?:@[^\s]+)?/i, "").replace(/^\/compress(?:@[^\s]+)?/i, "").trim();
        if (relativePath.startsWith('"') && relativePath.endsWith('"')) relativePath = relativePath.slice(1, -1).trim();
        if (!relativePath) {
          await this.sendMessage(
            chatId,
            [
              "🎬 <b>Compresión de vídeo</b>",
              "",
              "Envía la ruta relativa del vídeo dentro de tu biblioteca de Veyra:",
              "<code>/comprimir Videos/clip.mp4</code>",
              "",
              "Usaré el perfil Telegram con objetivo máximo de 48 MB. El archivo original se conserva y el resultado se guarda en <code>Estudio/Videos/</code>.",
            ].join("\n"),
            "HTML",
          );
          return;
        }
        const inputPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relativePath);
        const stat = inputPath ? await Deno.stat(inputPath).catch(() => null) : null;
        const videoExtensions = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi"]);
        if (!inputPath || !stat?.isFile || !videoExtensions.has(extname(inputPath).toLowerCase())) {
          await this.sendMessage(chatId, "⚠️ No encontré un vídeo compatible en esa ruta. Comprueba el nombre dentro de tu biblioteca local.");
          return;
        }
        const status = await this.sendMessage(
          chatId,
          `⏳ Añadiendo <b>${escapeHtml(basename(inputPath))}</b> a la cola de compresión. Te enviaré el vídeo en este mismo chat cuando termine.`,
          "HTML",
        );
        await this.maybeGif(chatId, "loading");
        try {
          this.queue.enqueueCompression({
            relativePath,
            title: basename(inputPath),
            options: { profile: "telegram", targetSizeMb: 48 },
            telegramChatId: chatId,
            telegramStatusMessageId: status.message_id,
          });
        } catch (error) {
          await this.editMessage(
            chatId,
            status.message_id,
            `⚠️ No pude añadir la compresión a la cola: ${escapeHtml(error instanceof Error ? error.message : String(error))}`,
            "HTML",
          ).catch(() => {});
        }
        return;
      }

      if (command === "/start" || command === "/help") {
        await this.sendMessage(
          chatId,
          [
            `🟣 <b>¡Hola, ${nameH}!</b> Soy Veyra, tu asistente multimedia.`,
            "",
            "Envíame un enlace y te preparo las opciones disponibles.",
            "",
            "🎬 <b>Vídeo:</b> elige la calidad disponible.",
            "🎵 <b>Audio:</b> MP3, FLAC, M4A u OPUS.",
            "🖼️ <b>Imágenes:</b> detecto publicaciones compatibles y te envío sus archivos.",
            "📦 <b>Playlists:</b> puedes recibir archivos individuales o un ZIP.",
            "",
            "Los archivos enviados incluyen opciones para guardarlos en tu biblioteca local o moverlos a NSFW. Los archivos que superen el límite de Telegram estarán disponibles en Veyra Studio.",
            "",
            "<b>Comandos</b>\n/cola · /estado · /instalar · /comprimir · /id",
          ].join("\n"),
          "HTML",
        );
        await this.maybeGif(chatId, "greet");
        return;
      }

      if (GREET_RE.test(text) && !extractFirstHttpUrl(text)) {
        await this.sendMessage(
          chatId,
          pick([
            `¡Hey, ${nameH}! 😄 ¿Qué vamos a descargar hoy? Pásame un enlace.`,
            `¡Hola, ${nameH}! 💜 Aquí estoy. Mándame un enlace y lo preparo.`,
            `¡Buenas, ${nameH}! 🙌 ¿Música, video o las dos cosas? Pégame el enlace.`,
          ]),
          "HTML",
        );
        await this.maybeGif(chatId, "greet");
        return;
      }

      if (THANKS_RE.test(text)) {
        await this.sendMessage(
          chatId,
          pick([
            `¡De nada, ${nameH}! 💜 Para eso estoy.`,
            `¡Un placer! 😎 Si tienes otro enlace, aquí sigo.`,
            `¡A ti por usarme, ${nameH}! ✨`,
          ]),
          "HTML",
        );
        void this.react(chatId, msg.message_id, "❤");
        await this.maybeGif(chatId, "thanks");
        return;
      }

      if (BYE_RE.test(text)) {
        await this.sendMessage(chatId, pick([`¡Chao, ${nameH}! 👋 Aquí me quedo por si necesitas algo.`, `¡Nos vemos! 🌙 Cuando quieras me escribes.`]));
        await this.maybeGif(chatId, "bye");
        return;
      }

      if (command === "/estado") {
        const [versions, galleryDl] = await Promise.all([getEngineVersions(), findGalleryDl()]);
        const mark = (ok: boolean) => (ok ? "✅" : "❌");
        await this.sendMessage(
          chatId,
          [
            "🔧 <b>Así estoy por dentro:</b>",
            `${mark(!versions.ytDlp.startsWith("No"))} yt-dlp: ${escapeHtml(versions.ytDlp)}`,
            `${mark(!versions.ffmpeg.startsWith("No"))} FFmpeg: ${escapeHtml(versions.ffmpeg)}`,
            `${mark(Boolean(galleryDl))} gallery-dl (imágenes de TikTok, Instagram…): ${galleryDl ? "listo" : "no instalado"}`,
            `${mark(this.gifs.enabled)} GIFs (Giphy): ${this.gifs.enabled ? "activados" : "sin clave"}`,
            `🧹 Copia local de lo enviado: ${settings.telegramKeepFiles ? "se conserva" : "se borra tras enviarlo"}`,
          ].join("\n"),
          "HTML",
        );
        return;
      }

      if (command === "/cola") {
        const active = this.queue.getJobs().filter((j) =>
          j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing"
        );
        if (active.length === 0) {
          await this.sendMessage(chatId, pick(["😌 Todo tranquilo por aquí, no hay descargas activas.", "✅ La cola está vacía. ¿Te animas con otro enlace?"]));
        } else {
          const lines = active.slice(0, 8).map((j) => `• ${escapeHtml(j.title)} — ${formatProgressBar(j.progress)}`);
          await this.sendMessage(chatId, `🍳 Esto es lo que estoy cocinando ahora (${active.length}):\n${lines.join("\n")}`, "HTML");
        }
        return;
      }

      const url = extractFirstHttpUrl(text);
      if (!url) {
        await this.sendMessage(chatId, pick([
            `Mmm, no veo ningún enlace ahí 🤔 Pégame uno que empiece por http:// o https://, ${name}.`,
            "Eso no parece un enlace 😅 Mándame uno con http:// o https:// y me pongo manos a la obra.",
          ]));
        return;
      }

      await this.promptUrlSelection(chatId, userId, name, url, msg.message_id);
      return;
    }

    if (u.callback_query) {
      const cb = u.callback_query;
      const userId = cb.from.id;
      if (allowed.size === 0 || !allowed.has(userId)) {
        await this.answerCallback(cb.id, "Este bot no es para ti 🙅");
        return;
      }
      await this.handleCallback(cb);
    }
  }

  private async promptUrlSelection(
    chatId: number,
    userId: number,
    userName: string,
    url: string,
    userMessageId: number,
  ): Promise<void> {
    void this.react(chatId, userMessageId, "👀");
    void this.sendChatAction(chatId, "typing");
    const statusMsg = await this.sendMessage(
      chatId,
      pick([
        `🔎 Dame un segundo, ${userName}, estoy mirando qué hay detrás de ese enlace…`,
        "👀 Okey, déjame echarle un ojo a eso…",
        "🕵️ Investigando el enlace, ya vuelvo…",
      ]),
    );
    await this.maybeGif(chatId, "loading");
    const settings = this.getSettings();

    // 1) Imágenes sueltas y publicaciones de fotos (TikTok /photo/): no pasan por yt-dlp.
    if (isDirectImageUrl(url) || isTikTokPhotoUrl(url)) {
      const found = await this.findImages(url);
      if (found.media) {
        await this.deliverMedia(chatId, statusMsg.message_id, userMessageId, userName, found.media);
        return;
      }
      if (found.hint) {
        await this.editMessage(chatId, statusMsg.message_id, `😕 ${escapeHtml(userName)}, no pude sacar las imágenes de ese enlace.\n\n${found.hint}`, "HTML");
        return;
      }
    }

    // 2) Análisis con yt-dlp (video y audio).
    let inspected: InspectResult | undefined;
    let inspectDiagnosis: ErrorDiagnosis | undefined;
    try {
      inspected = await inspectUrl(url, settings);
    } catch (err) {
      inspectDiagnosis = err instanceof YtDlpError ? err.diagnosis : diagnoseYtDlpError(err instanceof Error ? err.message : String(err));
    }

    // 3) Si yt-dlp no encontró video, o solo encontró el audio de un slideshow de TikTok, probar con imágenes.
    let galleryHint: string | undefined;
    const tiktokSlideshow = Boolean(inspected?.audioOnly && /tiktok/i.test(inspected.extractor));
    if (!inspected || tiktokSlideshow) {
      await this.editMessage(chatId, statusMsg.message_id, "🖼️ Voy a revisar si ahí hay imágenes…").catch(() => {});
      await this.maybeGif(chatId, "loading");
      const found = await this.findImages(url);
      if (found.media) {
        await this.deliverMedia(chatId, statusMsg.message_id, userMessageId, userName, found.media);
        return;
      }
      galleryHint = found.hint;
    }

    if (!inspected && inspectDiagnosis) {
      void this.react(chatId, userMessageId, "🤔");
      if (inspectDiagnosis.fatal || galleryHint) {
        await this.editMessage(
          chatId,
          statusMsg.message_id,
          `😕 Uy, ${escapeHtml(userName)}, con este enlace no puedo hacer nada.\n\n${renderDiagnosis(inspectDiagnosis)}${galleryHint ? `\n\n${galleryHint}` : ""}`,
          "HTML",
        );
        return;
      }
      // Si no es definitivo, se intenta la descarga directa igualmente (común en redes sociales).
    }

    const token = crypto.randomUUID().slice(0, 8);
    this.pending.set(token, {
      id: token,
      chatId,
      messageId: statusMsg.message_id,
      userId,
      userName,
      userMessageId,
      url: inspected?.url ?? url,
      inspected,
      createdAt: Date.now(),
    });

    const title = inspected?.title ?? url;
    const isPlaylist = Boolean(inspected?.isPlaylist && inspected.entries.length > 0);

    if (isPlaylist && !settings.telegramAllowPlaylists) {
      this.pending.delete(token);
      await this.editMessage(
        chatId,
        statusMsg.message_id,
        "📜 Uy, esto es una playlist y tengo las playlists desactivadas en tus ajustes. Envíala desde Veyra Studio o activa 'Permitir playlists' en el panel de Telegram y me la vuelves a mandar 😉",
      );
      return;
    }

    if (settings.telegramMode === "instant") {
      await this.startTelegramDownload(this.pending.get(token)!, this.autoChoice(inspected, settings.telegramDefaultProfile), isPlaylist ? "zip" : "individual");
      this.pending.delete(token);
      return;
    }

    const { keyboard, kindLine, hasOversize } = this.buildChoice(token, inspected, isPlaylist);
    const ask = isPlaylist
      ? pick([
        `Uy, ¡esto es una playlist de ${inspected?.entries.length} pistas! 😮 ¿Cómo las quieres, ${userName}?`,
        `¡Qué playlist! 🎶 ¿Las quiero sueltas o en un ZIP, ${userName}?`,
      ])
      : inspected?.audioOnly
      ? pick([`Esto es puro audio 🎧 ¿En qué formato lo quieres, ${userName}?`, `Solo trae audio 🎶 ¿Cómo te lo preparo, ${userName}?`])
      : pick([
        `¡Lo encontré! 🎉 Estas son las calidades que hay, ${userName}:`,
        `Listo, ya lo tengo ubicado 😎 Elige cómo lo quieres, ${userName}:`,
        `¡Bien! Esto sí se puede descargar 🙌 ¿Qué prefieres, ${userName}?`,
      ]);
    const legend = hasOversize ? "\n\n<i>⚠️ = pesa más de 50 MB: no cabe en Telegram, así que se guardaría en tu PC (lo bajas desde Veyra Studio).</i>" : "";
    const note = tiktokSlideshow && galleryHint ? `\n\n${galleryHint}` : "";

    await this.editMessage(
      chatId,
      statusMsg.message_id,
      `🟣 <b>${escapeHtml(title)}</b>\n<i>${escapeHtml(kindLine)}</i>\n\n${escapeHtml(ask)}${legend}${note}`,
      "HTML",
      keyboard,
    );
    await this.clearActiveGif(chatId);
  }

  /** Botones según lo que se detectó: calidades reales para video, formatos para audio. */
  private buildChoice(
    token: string,
    inspected: InspectResult | undefined,
    isPlaylist: boolean,
  ): { keyboard: Array<Array<{ text: string; callback_data: string }>>; kindLine: string; hasOversize: boolean } {
    const audioRow = [
      { text: "🎵 MP3 · universal", callback_data: `dl:${token}:music_mp3:ind` },
      { text: "💎 FLAC · sin pérdida", callback_data: `dl:${token}:music_flac:ind` },
      { text: "🎧 M4A · AAC", callback_data: `dl:${token}:music_m4a:ind` },
      { text: "🔊 OPUS · ligero", callback_data: `dl:${token}:music_opus:ind` },
    ];
    const cancel = [{ text: "✕ Cancelar", callback_data: `cancel:${token}` }];
    const fi = inspected?.formatInfo;
    const dur = formatDuration(inspected?.duration);
    const source = inspected?.isMusic ? "YouTube Music" : inspected?.extractor ?? "Enlace detectado";
    const keyboard: Array<Array<{ text: string; callback_data: string }>> = [];
    let kindLine = source;
    let hasOversize = false;

    if (isPlaylist) {
      kindLine = `${source} • ${inspected?.entries.length} pistas`;
      keyboard.push([
        { text: "🎬 1080p60", callback_data: `dl:${token}:video_1080p60:ind` },
        { text: "⚡ 720p60", callback_data: `dl:${token}:video_720p60:ind` },
      ]);
      keyboard.push(audioRow);
      keyboard.push([
        { text: "📦 Lista MP3 (.ZIP)", callback_data: `dl:${token}:music_mp3:zip` },
        { text: "📦 Lista FLAC (.ZIP)", callback_data: `dl:${token}:music_flac:zip` },
      ]);
    } else if (inspected?.audioOnly) {
      kindLine = `🎧 Solo audio${dur ? ` • ${dur}` : ""} • ${source}`;
      keyboard.push(audioRow);
    } else if (fi?.hasVideo) {
      const tiers = pickTiers(fi.heights);
      kindLine = `🎬 Video${dur ? ` • ${dur}` : ""} • hasta ${fi.heights[0]}p • ${source}`;
      const buttons = tiers.map((h) => {
        const bytes = fi.approxBytes[h];
        const big = Boolean(bytes && bytes > TELEGRAM_MAX_UPLOAD_BYTES);
        if (big) hasOversize = true;
        const icon = h >= 1080 ? "🎬" : h >= 720 ? "⚡" : "📱";
        return { text: `${icon} ${h}p${bytes ? ` · ~${formatBytes(bytes)}` : ""}${big ? " ⚠️" : ""}`, callback_data: `dl:${token}:v${h}:ind` };
      });
      if (buttons.length === 0) {
        // Archivo directo sin calidades que elegir: se baja tal cual.
        kindLine = `🎬 Video${dur ? ` • ${dur}` : ""} • ${source}`;
        buttons.push({ text: "🎬 Descargar original", callback_data: `dl:${token}:v0:ind` });
      }
      for (let i = 0; i < buttons.length; i += 2) keyboard.push(buttons.slice(i, i + 2));
      if (fi.hasAudio) keyboard.push(audioRow);
    } else {
      // Sin información de formatos: opciones generales.
      keyboard.push([
        { text: "🎬 1080p60", callback_data: `dl:${token}:video_1080p60:ind` },
        { text: "⚡ 720p60", callback_data: `dl:${token}:video_720p60:ind` },
      ]);
      keyboard.push(audioRow);
    }
    keyboard.push(cancel);
    return { keyboard, kindLine, hasOversize };
  }

  /** Para el modo automático: elige formato según lo que realmente tiene la fuente. */
  private autoChoice(inspected: InspectResult | undefined, defaultProfile: ProfileId): string {
    const fi = inspected?.formatInfo;
    if (!fi || inspected?.isPlaylist) return defaultProfile;
    if (inspected?.audioOnly && defaultProfile.startsWith("video_")) return "music_mp3";
    if (defaultProfile.startsWith("music_")) return fi.hasAudio ? defaultProfile : `v${fi.heights[0] ?? 720}`;
    if (fi.heights.length > 0) {
      const cap = defaultProfile === "video_720p60" ? 720 : 1080;
      const best = fi.heights.find((h) => h <= cap) ?? fi.heights[fi.heights.length - 1];
      return `v${best}`;
    }
    return defaultProfile;
  }

  /** Busca imágenes (y otros archivos) en un enlace: directo → X (FxTwitter) → gallery-dl → tipo de contenido. */
  private async findImages(url: string): Promise<{ media?: ResolvedMedia; hint?: string }> {
    if (isDirectImageUrl(url)) {
      return { media: { source: "directo", items: [{ url, kind: "image", ext: extFromUrl(url) || "jpg" }] } };
    }
    const fromX = await resolveXMedia(url);
    if (fromX) return { media: fromX };

    let hint: string | undefined;
    if (await findGalleryDl()) {
      const r = await resolveWithGalleryDl(url, this.getSettings(), MAX_MEDIA_ITEMS);
      if (r.media) return { media: r.media };
    } else if (isImageHeavySite(url)) {
      hint = GALLERY_HINT;
    }

    const probe = await probeContentType(url);
    const item = probe ? mediaFromContentType(probe.type, url) : null;
    if (item) return { media: { source: "directo", items: [item] } };
    return { hint };
  }

  // ───────── Entrega directa (imágenes, y video/audio cuando no pasan por yt-dlp) ─────────

  private async deliverMedia(
    chatId: number,
    statusMessageId: number,
    userMessageId: number,
    userName: string,
    media: ResolvedMedia,
  ): Promise<void> {
    const settings = this.getSettings();
    const keep = settings.telegramKeepFiles;
    const nameH = escapeHtml(userName);
    const images = media.items.filter((i) => i.kind === "image").slice(0, MAX_MEDIA_ITEMS);
    const videos = media.items.filter((i) => i.kind === "video").slice(0, MAX_MEDIA_ITEMS);
    const audios = media.items.filter((i) => i.kind === "audio").slice(0, MAX_MEDIA_ITEMS);
    const parts: string[] = [];
    if (images.length) parts.push(`${images.length} imagen${images.length > 1 ? "es" : ""}`);
    if (videos.length) parts.push(`${videos.length} video${videos.length > 1 ? "s" : ""}`);
    if (audios.length) parts.push(`${audios.length} audio${audios.length > 1 ? "s" : ""}`);
    if (parts.length === 0) {
      await this.editMessage(chatId, statusMessageId, `🤔 ${nameH}, encontré archivos pero ninguno es imagen, video ni audio que pueda enviar.`, "HTML");
      return;
    }

    await this.editMessage(
      chatId,
      statusMessageId,
      `✨ ¡Encontré ${parts.join(", ")}, ${nameH}! Te ${parts.length > 1 || images.length + videos.length + audios.length > 1 ? "los" : "lo"} mando directo 📤`,
      "HTML",
    ).catch(() => {});
    void this.sendChatAction(chatId, images.length ? "upload_photo" : videos.length ? "upload_video" : "upload_voice");

    const res: DeliveryResult = {
      sent: 0,
      photos: 0,
      savedOnPc: [],
      failed: [],
      folder: this.postFolder(media),
      savedFiles: [],
      savedUrls: new Set(),
    };
    let inlineMediaOffer: { token: string; keyboard: InlineKeyboard; hint: string } | null = null;
    let sentInlineImage = false;
    let imagesHandled = false;
    let sentInlineVideo = false;
    let removeStatusAfterVideo = false;

    // Para publicaciones solo con imágenes, los controles quedan en la última imagen.
    // Telegram no admite reply_markup en sendMediaGroup, así que el resto se envía antes.
    if (images.length > 0 && videos.length === 0 && audios.length === 0 && !settings.telegramKeepFiles) {
      inlineMediaOffer = this.registerOffer(chatId, statusMessageId, {
        items: images,
        originals: images.filter((item) => PHOTO_EXTS.has(item.ext) && !item.gif),
        referer: media.referer,
        folder: res.folder,
      });
      if (inlineMediaOffer) {
        if (images.length > 1) await this.sendImageItems(chatId, images.slice(0, -1), media, res);
        const lastImage = images[images.length - 1];
        const imageSend = await this.sendSingleImageWithActions(
          chatId,
          lastImage,
          media,
          `✨ ¡Encontré ${images.length} imagen${images.length === 1 ? "" : "es"}, ${nameH}! Aquí las tienes.\n\n${inlineMediaOffer.hint}`,
          inlineMediaOffer.keyboard,
        );
        sentInlineImage = imageSend.sent;
        imagesHandled = true;
        if (sentInlineImage) {
          const storedOffer = this.offers.get(inlineMediaOffer.token);
          if (storedOffer && imageSend.messageId) storedOffer.messageId = imageSend.messageId;
          res.sent++;
          if (PHOTO_EXTS.has(lastImage.ext) && !lastImage.gif) res.photos++;
        } else {
          this.discardOffer(inlineMediaOffer.token);
          inlineMediaOffer = null;
          await this.sendImageItems(chatId, [lastImage], media, res);
        }
      }
    }

    // Los vídeos también llevan caption y botones en el propio mensaje multimedia.
    // Se envía el último vídeo al final para que funcione como mensaje principal de la publicación.
    if (videos.length > 0) {
      if (images.length > 0) await this.sendImageItems(chatId, images, media, res);
      for (const audio of audios) await this.sendItem(chatId, audio, media, res);
      for (const video of videos.slice(0, -1)) await this.sendItem(chatId, video, media, res);
      const lastVideo = videos[videos.length - 1];
      const offeredItems = [...images, ...videos, ...audios].filter((item) => !res.savedUrls.has(item.url));
      const caption = "🎬 ¡Listo! Aquí tienes tu vídeo.";
      const videoSend = await this.sendSingleVideoWithActions(
        chatId,
        statusMessageId,
        lastVideo,
        media,
        res,
        caption,
        offeredItems,
        images.filter((item) => PHOTO_EXTS.has(item.ext) && !item.gif),
      );
      sentInlineVideo = videoSend.sent;
      inlineMediaOffer = videoSend.offer ?? null;
      if (sentInlineVideo && res.failed.length === 0 && res.savedOnPc.length === 0) {
        // El propio vídeo ya contiene el texto y los controles: quitamos el mensaje temporal de estado.
        removeStatusAfterVideo = true;
      }
    } else {
      if (images.length && !imagesHandled) await this.sendImageItems(chatId, images, media, res);
      for (const audio of audios) await this.sendItem(chatId, audio, media, res);
    }

    const lines: string[] = [];
    if (res.sent > 0) {
      lines.push(
        `✅ Envié ${res.sent} archivo${res.sent > 1 ? "s" : ""}.`,
      );
    }
    if (res.savedOnPc.length > 0) {
      lines.push(
        `📦 Ojo 👀 ${res.savedOnPc.length > 1 ? "estos pesan" : "este pesa"} más de 50 MB y Telegram no me deja enviarlos:\n${res.savedOnPc.map((x) => `• ${escapeHtml(x)}`).join("\n")}\n\nLos guardé en tu PC (carpeta <b>${escapeHtml(res.folder)}</b>) y los bajas desde Veyra Studio.`,
      );
    }
    if (res.failed.length > 0) {
      lines.push(`⚠️ No pude enviar:\n${res.failed.slice(0, 6).map((x) => `• ${escapeHtml(x)}`).join("\n")}`);
    }
    if (lines.length === 0) lines.push(`😕 ${nameH}, no logré enviar nada de ese enlace.`);

    // Botones: originales sin comprimir + guardar en descargas / en NSFW.
    const sentItems = [...images, ...videos, ...audios].filter((i) => !res.savedUrls.has(i.url));
    const offer = inlineMediaOffer ?? (!sentInlineImage && !sentInlineVideo && (res.sent > 0 || res.savedFiles.length > 0)
      ? this.registerOffer(chatId, statusMessageId, {
        files: res.savedFiles,
        items: keep ? [] : sentItems,
        originals: res.photos > 0 ? images.filter((i) => PHOTO_EXTS.has(i.ext) && !i.gif) : [],
        referer: media.referer,
        folder: res.folder,
      })
      : null);
    if (offer && !inlineMediaOffer) lines.push(offer.hint);

    if (removeStatusAfterVideo) {
      await this.callApi("deleteMessage", { chat_id: chatId, message_id: statusMessageId }).catch(() => {});
    } else {
      await this.editMessage(
        chatId,
        statusMessageId,
        lines.join("\n\n"),
        "HTML",
        inlineMediaOffer ? undefined : offer?.keyboard,
      ).catch(() => {});
    }
    const ok = res.sent > 0;
    void this.react(chatId, userMessageId, ok ? "🎉" : "😢");
    // Evita enviar una reacción GIF aparte cuando el vídeo ya contiene caption y botones.
    if (!sentInlineVideo || !ok) await this.maybeGif(chatId, ok ? "done" : "error");
    else await this.clearActiveGif(chatId);
  }

  /** Sends a single image with its own caption and save buttons. Telegram does not support reply_markup on media groups. */
  private async sendSingleImageWithActions(
    chatId: number,
    item: MediaItem,
    media: ResolvedMedia,
    caption: string,
    keyboard: InlineKeyboard,
  ): Promise<{ sent: boolean; messageId?: number }> {
    const animated = Boolean(item.gif || item.ext.toLowerCase() === "gif");
    const method = animated ? "sendAnimation" : "sendPhoto";
    const field = animated ? "animation" : "photo";
    const replyMarkup = { inline_keyboard: keyboard };
    try {
      const result = await this.callApi<{ message_id: number }>(method, {
        chat_id: chatId,
        [field]: item.url,
        caption: caption.slice(0, 1024),
        parse_mode: "HTML",
        reply_markup: replyMarkup,
      }, undefined, 60_000);
      return { sent: true, messageId: result.message_id };
    } catch {
      try {
        const data = await fetchBytes(item.url, { referer: media.referer, maxBytes: TELEGRAM_MAX_UPLOAD_BYTES });
        const filename = this.itemName(item, 1);
        const mime = MIME_BY_EXT[item.ext] ?? data.mime ?? "application/octet-stream";
        const canSendAsPhoto = !animated && PHOTO_EXTS.has(item.ext) && data.bytes.byteLength <= PHOTO_MAX_BYTES;
        const uploadMethod = animated ? "sendAnimation" : canSendAsPhoto ? "sendPhoto" : "sendDocument";
        const uploadField = animated ? "animation" : canSendAsPhoto ? "photo" : "document";
        const result = await this.uploadBytes(chatId, uploadMethod, uploadField, filename, data.bytes, mime, {
          caption: caption.slice(0, 1024),
          parse_mode: "HTML",
          reply_markup: JSON.stringify(replyMarkup),
        });
        return { sent: true, messageId: result.message_id };
      } catch (error) {
        console.error(`  telegram: no pude enviar imagen con botones (${error instanceof Error ? error.message : error})`);
        return { sent: false };
      }
    }
  }

  /** Envía el último vídeo con caption y controles en un único mensaje de Telegram. */
  private async sendSingleVideoWithActions(
    chatId: number,
    statusMessageId: number,
    item: MediaItem,
    media: ResolvedMedia,
    res: DeliveryResult,
    caption: string,
    offerItems: MediaItem[],
    originals: MediaItem[],
  ): Promise<{ sent: boolean; messageId?: number; offer?: { token: string; keyboard: InlineKeyboard; hint: string } }> {
    const name = this.itemName(item, res.sent + res.failed.length + res.savedOnPc.length + 1);
    let data: { bytes: Uint8Array; mime: string };
    try {
      data = await fetchBytes(item.url, { referer: media.referer, maxBytes: TELEGRAM_MAX_UPLOAD_BYTES });
    } catch (error) {
      if (error instanceof TooLargeError) await this.saveToPc(item, media, name, res);
      else res.failed.push(`${name} — ${explainUploadError(error instanceof Error ? error.message : "")}`);
      return { sent: false };
    }

    const keep = this.getSettings().telegramKeepFiles;
    let savedLocalCopy = false;
    if (keep) {
      const abs = await this.saveBytesToPc(name, data.bytes, res.folder).catch(() => null);
      if (abs) {
        res.savedFiles.push({ abs, temp: false });
        res.savedUrls.add(item.url);
        savedLocalCopy = true;
      } else {
        res.failed.push(`${name} — se envió a Telegram, pero no pude guardar la copia local.`);
      }
    }

    const offer = this.registerOffer(chatId, statusMessageId, {
      files: res.savedFiles,
      items: keep ? [] : offerItems.filter((entry) => !res.savedUrls.has(entry.url)),
      originals: res.photos > 0 ? originals : [],
      referer: media.referer,
      folder: res.folder,
    });
    const fullCaption = `${caption}${savedLocalCopy ? "\n\n📁 También guardé una copia en tu PC." : ""}${offer ? `\n\n${offer.hint}` : ""}`.slice(0, 1024);
    const animated = Boolean(item.gif);
    const streamable = /\.(mp4|m4v)$/i.test(item.ext);
    const method = animated ? "sendAnimation" : streamable ? "sendVideo" : "sendDocument";
    const field = animated ? "animation" : streamable ? "video" : "document";
    const mime = MIME_BY_EXT[item.ext] ?? data.mime ?? (streamable ? "video/mp4" : "application/octet-stream");
    const extra: Record<string, string> = {
      caption: fullCaption,
      parse_mode: "HTML",
      ...(offer ? { reply_markup: JSON.stringify({ inline_keyboard: offer.keyboard }) } : {}),
      ...(streamable && !animated ? { supports_streaming: "true" } : {}),
    };
    try {
      const result = await this.uploadBytes(chatId, method, field, name, data.bytes, mime, extra);
      if (offer && result.message_id) {
        const storedOffer = this.offers.get(offer.token);
        if (storedOffer) storedOffer.messageId = result.message_id;
      }
      res.sent++;
      return { sent: true, messageId: result.message_id, offer: offer ?? undefined };
    } catch (error) {
      if (offer) this.discardOffer(offer.token);
      res.failed.push(`${name} — ${explainUploadError(error instanceof Error ? error.message : "")}`);
      return { sent: false };
    }
  }

  /** Imágenes: las fotos van en álbumes de hasta 10 directamente por URL (Telegram las baja solo). Si eso falla, se baja a memoria. */
  private async sendImageItems(chatId: number, items: MediaItem[], media: ResolvedMedia, res: DeliveryResult): Promise<void> {
    const keep = this.getSettings().telegramKeepFiles;
    const photos = items.filter((i) => PHOTO_EXTS.has(i.ext) && !i.gif);
    const rest = items.filter((i) => !photos.includes(i));

    for (let i = 0; i < photos.length; i += 10) {
      const chunk = photos.slice(i, i + 10);
      let done = false;
      if (!keep) {
        try {
          if (chunk.length === 1) {
            await this.callApi("sendPhoto", { chat_id: chatId, photo: chunk[0].url }, undefined, 60_000);
          } else {
            await this.callApi(
              "sendMediaGroup",
              { chat_id: chatId, media: chunk.map((c) => ({ type: "photo", media: c.url })) },
              undefined,
              60_000,
            );
          }
          res.sent += chunk.length;
          res.photos += chunk.length;
          done = true;
        } catch {
          // Telegram no pudo bajarlas por URL (límite de 5 MB, enlaces firmados…): se bajan aquí y se suben.
        }
      }
      if (!done) for (const item of chunk) await this.sendItem(chatId, item, media, res);
    }
    for (const item of rest) await this.sendItem(chatId, item, media, res);
  }

  /** Baja un archivo a memoria y lo sube a Telegram. Si pesa demasiado, lo guarda en el PC como último recurso. */
  private async sendItem(
    chatId: number,
    item: MediaItem,
    media: ResolvedMedia,
    res: DeliveryResult,
    opts: { asDocument?: boolean } = {},
  ): Promise<void> {
    const name = this.itemName(item, res.sent + res.failed.length + res.savedOnPc.length + 1);
    let data: { bytes: Uint8Array; mime: string };
    try {
      data = await fetchBytes(item.url, { referer: media.referer, maxBytes: TELEGRAM_MAX_UPLOAD_BYTES });
    } catch (err) {
      if (err instanceof TooLargeError) {
        await this.saveToPc(item, media, name, res);
      } else {
        res.failed.push(`${name} — ${explainUploadError(err instanceof Error ? err.message : "")}`);
      }
      return;
    }

    if (this.getSettings().telegramKeepFiles) {
      const abs = await this.saveBytesToPc(name, data.bytes, res.folder).catch(() => null);
      if (abs) {
        res.savedFiles.push({ abs, temp: false });
        res.savedUrls.add(item.url);
      }
    }

    const mime = MIME_BY_EXT[item.ext] ?? (data.mime || "application/octet-stream");
    try {
      if (opts.asDocument) {
        await this.uploadBytes(chatId, "sendDocument", "document", name, data.bytes, mime);
      } else if (item.kind === "image" && item.gif) {
        await this.uploadBytes(chatId, "sendAnimation", "animation", name, data.bytes, mime);
      } else if (item.kind === "image" && PHOTO_EXTS.has(item.ext) && data.bytes.byteLength <= PHOTO_MAX_BYTES) {
        try {
          await this.uploadBytes(chatId, "sendPhoto", "photo", name, data.bytes, mime);
          res.photos++;
        } catch {
          // Dimensiones raras que Telegram no acepta como foto: va como archivo.
          await this.uploadBytes(chatId, "sendDocument", "document", name, data.bytes, mime);
        }
      } else if (item.kind === "video" && item.gif) {
        await this.uploadBytes(chatId, "sendAnimation", "animation", name, data.bytes, mime);
      } else if (item.kind === "video") {
        await this.uploadBytes(chatId, "sendVideo", "video", name, data.bytes, mime, { supports_streaming: "true" });
      } else if (item.kind === "audio") {
        await this.uploadBytes(chatId, "sendAudio", "audio", name, data.bytes, mime, { title: name.replace(/\.[^.]+$/, "") });
      } else {
        await this.uploadBytes(chatId, "sendDocument", "document", name, data.bytes, mime);
      }
      res.sent++;
    } catch (err) {
      res.failed.push(`${name} — ${explainUploadError(err instanceof Error ? err.message : "")}`);
    }
  }

  private itemName(item: MediaItem, index: number): string {
    let base = "";
    try {
      base = decodeURIComponent(basename(new URL(item.url).pathname));
    } catch {
      base = "";
    }
    base = base.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_");
    if (!base || !/\.[a-z0-9]{2,5}$/i.test(base)) base = `archivo-${index}.${item.ext || "bin"}`;
    return base.slice(-90);
  }

  private async saveBytesToPc(name: string, bytes: Uint8Array, folder: string): Promise<string> {
    const base = this.getSettings().downloadsDir;
    const dir = folder ? await ensureSafeDownloadDirectory(base, folder) : base;
    const dest = await this.uniquePath(join(dir, name));
    await Deno.writeFile(dest, bytes, { createNew: true });
    return dest;
  }

  /** Respaldo: no cabe en Telegram, así que se guarda en el PC (visible y descargable desde la web). */
  private async saveToPc(item: MediaItem, media: ResolvedMedia, name: string, res: DeliveryResult): Promise<void> {
    try {
      const base = this.getSettings().downloadsDir;
      const category = item.kind === "audio" ? "Audio" : item.kind === "image" ? "Imagenes" : item.kind === "video" ? "Videos" : "Otros";
      const dir = await ensureSafeDownloadDirectory(base, `${category}/${res.folder}`);
      const dest = await this.uniquePath(join(dir, name));
      const size = await downloadToFile(item.url, dest, { referer: media.referer });
      res.savedOnPc.push(`${name} (${formatBytes(size)})`);
      res.savedFiles.push({ abs: dest, temp: false });
      res.savedUrls.add(item.url);
    } catch (err) {
      res.failed.push(`${name} — no pude guardarlo (${err instanceof Error ? err.message : "error"})`);
    }
  }

  /** Nombre de la subcarpeta para una publicación: "<sitio> <id>" (p. ej. "x.com 2131837276346810776"). */
  private postFolder(media: ResolvedMedia): string {
    const src = media.referer ?? media.items[0]?.url ?? "";
    let host = "web";
    try {
      host = new URL(src).hostname.replace(/^www\./, "") || "web";
    } catch { /* sin URL válida */ }
    const id = /(\d{8,})/.exec(src)?.[1] ?? new Date().toTimeString().slice(0, 8).replaceAll(":", "");
    return `${host} ${id}`.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").slice(0, 60);
  }

  private async uniquePath(path: string): Promise<string> {
    const ext = extname(path);
    const stem = path.slice(0, path.length - ext.length);
    let candidate = path;
    for (let n = 1; n < 100; n++) {
      if (!(await Deno.stat(candidate).catch(() => null))) return candidate;
      candidate = `${stem} (${n})${ext}`;
    }
    return candidate;
  }

  // ───────── Extras de interacción gratuitos ─────────

  /** Reacciona con un emoji al mensaje del usuario (gratis y sin claves). */
  private async react(chatId: number, messageId: number, emoji: string): Promise<void> {
    if (!messageId) return;
    await this.callApi("setMessageReaction", {
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: "emoji", emoji }],
    }).catch(() => {});
  }

  /** Retira el GIF de estado anterior para que el chat nunca acumule animaciones. */
  private async clearActiveGif(chatId: number): Promise<void> {
    const messageId = this.activeGifMessages.get(chatId);
    if (!messageId) return;
    this.activeGifMessages.delete(chatId);
    await this.callApi("deleteMessage", { chat_id: chatId, message_id: messageId }).catch(() => {});
  }

  /** Sustituye el GIF anterior por uno nuevo asociado al diálogo/estado actual. */
  private async maybeGif(chatId: number, mood: GifMood): Promise<void> {
    await this.clearActiveGif(chatId);
    if (!this.gifs.enabled || Math.random() > GIF_CHANCE[mood]) return;
    const url = await this.gifs.random(mood);
    if (!url) return;
    const sent = await this.callApi<{ message_id: number }>(
      "sendAnimation",
      { chat_id: chatId, animation: url },
      undefined,
      30_000,
    ).catch(() => null);
    if (sent?.message_id) this.activeGifMessages.set(chatId, sent.message_id);
  }

  private async handleCallback(cb: NonNullable<TgUpdate["callback_query"]>): Promise<void> {
    const data = cb.data ?? "";
    const parts = data.split(":");
    const action = parts[0];
    const token = parts[1];
    const selection = token ? this.pending.get(token) : undefined;

    if (action === "cancel") {
      if (token) this.pending.delete(token);
      await this.answerCallback(cb.id, "Cancelado");
      if (cb.message) {
        await this.editMessage(
          cb.message.chat.id,
          cb.message.message_id,
          pick(["Vale, lo dejamos así 🙌 Cuando quieras me mandas otro enlace.", "Sin problema, cancelado 👌 Aquí sigo por si cambias de idea."]),
        );
      }
      return;
    }

    if (action === "im") {
      const offer = token ? this.offers.get(token) : undefined;
      if (!offer || offer.originals.length === 0 || !cb.message) {
        await this.answerCallback(cb.id, "Esa selección ya caducó ⌛ Reenvíame el enlace.");
        return;
      }
      await this.answerCallback(cb.id, "Va, te las mando como archivo 📎");
      const chatId = cb.message.chat.id;
      await this.dropButtons(cb.message, (d) => d === `im:${token}`);
      void this.sendChatAction(chatId, "upload_document");
      const res: DeliveryResult = {
        sent: 0, photos: 0, savedOnPc: [], failed: [], folder: offer.folder, savedFiles: [], savedUrls: new Set(),
      };
      for (const item of offer.originals) {
        await this.sendItem(chatId, item, { source: "directo", items: [], referer: offer.referer }, res, { asDocument: true });
      }
      offer.originals = [];
      const lines = [`📎 Listo, te mandé ${res.sent} archivo${res.sent === 1 ? "" : "s"} sin comprimir.`];
      if (res.savedOnPc.length > 0) lines.push(`📦 ${res.savedOnPc.length} pesaban más de 50 MB y quedaron en tu PC (carpeta ${res.folder}).`);
      if (res.failed.length > 0) lines.push(`⚠️ No pude enviar: ${res.failed.slice(0, 4).join("; ")}`);
      await this.sendMessage(chatId, lines.join("\n"));
      return;
    }

    if (action === "sv") {
      const offer = token ? this.offers.get(token) : undefined;
      if (!offer || !cb.message) {
        await this.answerCallback(cb.id, "Ya no lo tengo ⌛ Pasó el tiempo para guardarlo. Reenvíame el enlace si lo quieres.");
        return;
      }
      await this.handleSave(cb, token, offer, parts[2] === "x");
      return;
    }

    if (action !== "dl" || !selection) {
      await this.answerCallback(cb.id, "Esa selección ya caducó ⌛ Reenvíame el enlace.");
      return;
    }

    const choice = parts[2] ?? "";
    const deliveryMode = parts[3] === "zip" ? "zip" : "individual";
    this.pending.delete(token);

    const label = choice === "v0" ? "video original 🎬" : /^v\d+$/.test(choice) ? `video ${choice.slice(1)}p 🎬` : PROFILE_NAMES[choice] ?? "";
    await this.answerCallback(
      cb.id,
      pick([`¡Va! ${label} en camino`, `Perfecto, ${label || "listo"} 👌`, "¡Manos a la obra! 💪"]),
    );
    await this.startTelegramDownload(selection, choice, deliveryMode);
  }

  private async startTelegramDownload(
    selection: PendingSelection,
    choice: string,
    deliveryMode: "individual" | "zip",
  ): Promise<void> {
    const settings = this.getSettings();
    const heightMatch = /^v(\d+)$/.exec(choice);
    const maxHeight = heightMatch ? Number(heightMatch[1]) : undefined;
    const profile: ProfileId = heightMatch ? "video_1080p60" : (choice as ProfileId);
    const isMusicProfile = profile.startsWith("music_");
    const temporary = !settings.telegramKeepFiles;
    const opts: DownloadOptions = {
      profile,
      resolutionCap: profile === "video_720p60" ? "720p60" : settings.defaultResolutionCap,
      maxHeight,
      temporary,
      sponsorBlock: false,
      subtitles: false,
      splitChapters: false,
      embedMetadata: true,
      embedThumbnail: true,
      squareCover: true,
      organizeByArtist: isMusicProfile && Boolean(selection.inspected?.isMusic),
      useArchive: false,
      deliveryMode,
    };

    const inspected = selection.inspected;
    let items: Array<{ url: string; title: string; thumbnail?: string; extractor?: string; groupLabel?: string }>;

    if (inspected?.isPlaylist && inspected.entries.length > 0) {
      const cap = Math.max(1, Math.min(50, settings.telegramMaxPlaylistItems || 15));
      items = inspected.entries.slice(0, cap).map((e) => ({
        url: e.url,
        title: e.title,
        thumbnail: e.thumbnail || inspected.thumbnail,
        extractor: inspected.extractor,
        groupLabel: inspected.title,
      }));
    } else {
      items = [{
        url: selection.url,
        title: inspected?.title ?? selection.url,
        thumbnail: inspected?.thumbnail,
        extractor: inspected?.extractor,
      }];
    }

    const jobs = this.queue.enqueue(items.map((it) => ({ ...it, options: opts })));
    const batchId = crypto.randomUUID();
    const batch: TrackedBatch = {
      chatId: selection.chatId,
      messageId: selection.messageId,
      userMessageId: selection.userMessageId,
      userName: selection.userName,
      temporary,
      title: inspected?.title ?? selection.url,
      jobIds: new Set(jobs.map((j) => j.id)),
      completedFiles: [],
      failures: [],
      deliveryMode,
      lastEditAt: 0,
      finished: false,
    };
    this.trackedBatches.set(batchId, batch);
    for (const j of jobs) this.jobToBatch.set(j.id, batchId);

    await this.editMessage(
      selection.chatId,
      selection.messageId,
      `⏳ ¡Listo! Ya lo puse en la cola:\n<b>${escapeHtml(batch.title)}</b>\nElementos: ${jobs.length}\n\nTe voy contando cómo va 😉`,
      "HTML",
    );
    await this.maybeGif(selection.chatId, "loading");
  }

  private onQueueEvent(event: QueueEvent): void {
    if (event.type !== "job_update") return;
    const job = event.job;
    if (job.taskType === "video_compression" && job.telegramChatId && ["completed", "failed", "cancelled"].includes(job.status)) {
      if (!this.handledCompressionEvents.has(job.id)) {
        this.handledCompressionEvents.add(job.id);
        while (this.handledCompressionEvents.size > 200) {
          const oldest = this.handledCompressionEvents.values().next().value;
          if (oldest) this.handledCompressionEvents.delete(oldest);
          else break;
        }
        void this.notifyCompressionResult(job).catch((error) => {
          console.error(`  telegram: no se pudo entregar compresión (${error instanceof Error ? error.message : error})`);
        });
      }
      return;
    }
    const batchId = this.jobToBatch.get(job.id);
    if (!batchId) return;
    const batch = this.trackedBatches.get(batchId);
    if (!batch || batch.finished) return;

    this.handleTrackedJobUpdate(batchId, batch, job).catch((err) => {
      console.error(`  telegram: error actualizando lote (${err instanceof Error ? err.message : err})`);
    });
  }

  private async notifyCompressionResult(job: QueueJob): Promise<void> {
    const chatId = job.telegramChatId;
    if (!chatId) return;
    const updateStatus = async (text: string, parseMode?: "HTML") => {
      if (job.telegramStatusMessageId) {
        await this.editMessage(chatId, job.telegramStatusMessageId, text, parseMode).catch(() => {});
      } else {
        await this.sendMessage(chatId, text, parseMode);
      }
    };

    if (job.status === "failed") {
      await updateStatus(`😕 No pude comprimir el vídeo.\n\n${escapeHtml(job.error || job.phase || "Error desconocido")}`, "HTML");
      return;
    }
    if (job.status === "cancelled") {
      await updateStatus("⊘ La compresión del vídeo fue cancelada.");
      return;
    }
    if (!job.outputFile) {
      await updateStatus("⚠️ La compresión terminó, pero no encontré el archivo de salida en la biblioteca.");
      return;
    }
    const fullPath = await resolveSafeExistingDownloadPath(this.getSettings().downloadsDir, job.outputFile);
    const stat = fullPath ? await Deno.stat(fullPath).catch(() => null) : null;
    if (!fullPath || !stat?.isFile) {
      await updateStatus("⚠️ La compresión terminó, pero el archivo ya no está disponible.");
      return;
    }
    const telegramTargetBytes = 48_000_000;
    if (stat.size > telegramTargetBytes) {
      await updateStatus(
        `✅ La compresión terminó, pero el archivo pesa ${escapeHtml(formatBytes(stat.size))} y supera el objetivo de 48 MB.\nQuedó guardado en tu PC: <code>${escapeHtml(job.outputFile)}</code>.`,
        "HTML",
      );
      return;
    }
    await this.sendChatAction(chatId, "upload_video");
    const outputOffer = this.registerOffer(chatId, job.telegramStatusMessageId ?? 0, {
      files: [{ abs: fullPath, temp: false, jobId: job.id, jobRel: job.outputFile }],
      folder: "",
    });
    try {
      const bytes = await Deno.readFile(fullPath);
      const caption = `🎬 ¡Listo! Vídeo comprimido.${outputOffer ? `\n\n${outputOffer.hint}` : ""}`;
      const result = await this.uploadBytes(chatId, "sendVideo", "video", basename(job.outputFile), bytes, "video/mp4", {
        supports_streaming: "true",
        caption: caption.slice(0, 1024),
        parse_mode: "HTML",
        ...(outputOffer ? { reply_markup: JSON.stringify({ inline_keyboard: outputOffer.keyboard }) } : {}),
      });
      if (outputOffer && result.message_id) {
        const storedOffer = this.offers.get(outputOffer.token);
        if (storedOffer) storedOffer.messageId = result.message_id;
      }
      if (job.telegramStatusMessageId) {
        await this.callApi("deleteMessage", { chat_id: chatId, message_id: job.telegramStatusMessageId }).catch(() => {});
      }
    } catch (error) {
      if (outputOffer) this.discardOffer(outputOffer.token);
      await updateStatus(
        `⚠️ La compresión terminó, pero Telegram no aceptó el envío: ${escapeHtml(error instanceof Error ? error.message : String(error))}.\nEl archivo quedó guardado en tu PC: <code>${escapeHtml(job.outputFile)}</code>.`,
        "HTML",
      );
    }
  }

  private async handleTrackedJobUpdate(batchId: string, batch: TrackedBatch, job: QueueJob): Promise<void> {
    if (job.status === "completed") {
      if (job.outputFile && !batch.completedFiles.includes(job.outputFile)) {
        batch.completedFiles.push(job.outputFile);
      }
    } else if (job.status === "failed") {
      batch.failures.push({
        summary: job.error || job.phase || "No se pudo completar la descarga.",
        causes: job.errorCauses ?? [],
        tips: job.errorTips ?? [],
      });
    } else if (job.status === "cancelled") {
      batch.failures.push({ summary: "La descarga fue cancelada.", causes: [], tips: [] });
    }

    const allJobs = this.queue.getJobs().filter((j) => batch.jobIds.has(j.id));
    const pendingCount = allJobs.filter((j) =>
      j.status === "queued" || j.status === "analyzing" || j.status === "downloading" || j.status === "processing"
    ).length;

    if (pendingCount > 0) {
      if (!this.getSettings().telegramShowProgress) return;
      const now = Date.now();
      if (now - batch.lastEditAt < 2500) return;
      batch.lastEditAt = now;

      const avg = allJobs.reduce((acc, j) => acc + (j.status === "completed" ? 100 : j.progress), 0) /
        Math.max(1, allJobs.length);
      const activeOne = allJobs.find((j) => j.status === "downloading" || j.status === "processing") ?? job;
      await this.editMessage(
        batch.chatId,
        batch.messageId,
        `⚡ <b>${escapeHtml(batch.title)}</b>\n${formatProgressBar(avg)}\n${escapeHtml(activeOne.phase)} • ${escapeHtml(activeOne.speed)}\n\n<i>${progressComment(avg)}</i>`,
        "HTML",
      ).catch(() => {});
      return;
    }

    // Batch completely finished
    batch.finished = true;
    for (const id of batch.jobIds) this.jobToBatch.delete(id);
    this.trackedBatches.delete(batchId);

    const settings = this.getSettings();
    const jobByFile = new Map<string, string>();
    for (const j of allJobs) if (j.outputFile) jobByFile.set(j.outputFile, j.id);
    if (batch.completedFiles.length === 0) {
      const failure = batch.failures[0] ?? { summary: "No se pudo completar la descarga.", causes: [], tips: [] };
      const more = batch.failures.length > 1 ? `\n\n<i>(${batch.failures.length} elementos fallaron; te muestro el primer error)</i>` : "";
      await this.editMessage(
        batch.chatId,
        batch.messageId,
        `😕 Uy, ${escapeHtml(batch.userName)}, no pude descargar <b>${escapeHtml(batch.title)}</b>.\n\n${renderDiagnosis(failure)}${more}`,
        "HTML",
      ).catch(() => {});
      void this.react(batch.chatId, batch.userMessageId, "😢");
      await this.maybeGif(batch.chatId, "error");
      return;
    }

    if (batch.deliveryMode === "zip" && batch.completedFiles.length > 1) {
      await this.editMessage(batch.chatId, batch.messageId, "📦 Ya tengo todas las pistas, las estoy metiendo en un ZIP…").catch(() => {});
      await this.maybeGif(batch.chatId, "loading");
      const ok = await this.sendBatchAsZip(batch, settings, jobByFile);
      void this.react(batch.chatId, batch.userMessageId, ok ? "🎉" : "😢");
      await this.maybeGif(batch.chatId, ok ? "done" : "error");
      return;
    }

    await this.editMessage(
      batch.chatId,
      batch.messageId,
      `📤 Descarga completa. Enviando ${batch.completedFiles.length} archivo(s)…`,
      "HTML",
    ).catch(() => {});
    await this.maybeGif(batch.chatId, "loading");

    void this.sendChatAction(batch.chatId, "upload_document");
    let sentCount = 0;
    let inlineVideoSent = false;
    let inlineVideoOffer: { token: string; keyboard: InlineKeyboard; hint: string } | null = null;
    const oversized: string[] = [];
    const uploadFailed: string[] = [];
    const offerFiles: OfferFile[] = [];

    // Busca el último vídeo que quepa en Telegram: texto y botones irán en ese mismo mensaje.
    let lastVideoRelPath = "";
    for (const relPath of batch.completedFiles) {
      if (!/\.(mp4|webm|mkv|mov|m4v|avi)$/i.test(relPath)) continue;
      const absPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relPath);
      const stat = absPath ? await Deno.stat(absPath).catch(() => null) : null;
      if (absPath && stat?.isFile && stat.size <= TELEGRAM_MAX_UPLOAD_BYTES) lastVideoRelPath = relPath;
    }
    const deliveryOrder = lastVideoRelPath
      ? [...batch.completedFiles.filter((path) => path !== lastVideoRelPath), lastVideoRelPath]
      : batch.completedFiles;

    for (const relPath of deliveryOrder) {
      const absPath = await resolveSafeExistingDownloadPath(settings.downloadsDir, relPath);
      if (!absPath) continue;
      const stat = await Deno.stat(absPath).catch(() => null);
      if (!stat?.isFile) continue;
      const jobId = jobByFile.get(relPath);

      if (stat.size > TELEGRAM_MAX_UPLOAD_BYTES) {
        // No cabe en Telegram: se conserva en el PC (fuera de la carpeta temporal) para bajarlo desde la web.
        const kept = await this.keepFile(settings, relPath, absPath, jobId, batch.temporary);
        if (kept) offerFiles.push(kept);
        oversized.push(`${basename(relPath)} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`);
        continue;
      }

      if (relPath === lastVideoRelPath) {
        const lastFileOffer: OfferFile = { abs: absPath, temp: batch.temporary, jobId, jobRel: relPath };
        const caption = "🎬 ¡Listo! Aquí tienes tu vídeo.";
        try {
          const result = await this.uploadVideoWithCaptionAndOffer(
            batch.chatId,
            batch.messageId,
            absPath,
            relPath,
            caption,
            [...offerFiles, lastFileOffer],
          );
          inlineVideoSent = true;
          inlineVideoOffer = result.offer ?? null;
          offerFiles.push(lastFileOffer);
          sentCount++;
        } catch (err) {
          const kept = await this.keepFile(settings, relPath, absPath, jobId, batch.temporary);
          if (kept) offerFiles.push(kept);
          uploadFailed.push(`${basename(relPath)} — ${explainUploadError(err instanceof Error ? err.message : "")}`);
        }
        continue;
      }

      try {
        await this.uploadMediaFile(batch.chatId, absPath, relPath);
        sentCount++;
        // Enviado: si era temporal, queda unos minutos por si quieres guardarlo con el botón.
        offerFiles.push({ abs: absPath, temp: batch.temporary, jobId, jobRel: relPath });
      } catch (err) {
        const kept = await this.keepFile(settings, relPath, absPath, jobId, batch.temporary);
        if (kept) offerFiles.push(kept);
        uploadFailed.push(`${basename(relPath)} — ${explainUploadError(err instanceof Error ? err.message : "")}`);
      }
    }

    const lines: string[] = [];
    if (sentCount > 0) {
      lines.push(
        `✅ Envié ${sentCount} archivo(s).`,
      );
    }
    if (oversized.length > 0) {
      lines.push(
        `📦 Ojo 👀 ${oversized.length > 1 ? "estos pesan" : "este pesa"} más de 50 MB y Telegram no me deja enviarlos:\n${oversized.map((x) => `• ${escapeHtml(x)}`).join("\n")}\n\nNo pasa nada, ya quedaron guardados en tu PC. Los ves o los bajas desde la interfaz local de <b>Veyra Studio</b>.`,
      );
    }
    if (uploadFailed.length > 0) {
      lines.push(
        `⚠️ No pude subir ${uploadFailed.length > 1 ? "estos archivos" : "este archivo"} a Telegram:\n${uploadFailed.map((x) => `• ${escapeHtml(x)}`).join("\n")}\n\nSí se descargó y está guardado en tu PC.`,
      );
    }
    if (batch.failures.length > 0) {
      const first = batch.failures[0];
      lines.push(`⚠️ ${batch.failures.length} elemento(s) no se pudieron descargar.\n\n${renderDiagnosis(first)}`);
    }
    const offer = inlineVideoOffer ?? (!inlineVideoSent
      ? this.registerOffer(batch.chatId, batch.messageId, { files: offerFiles, folder: "" })
      : null);
    if (offer && !inlineVideoOffer) lines.push(offer.hint);
    if (inlineVideoSent && oversized.length === 0 && uploadFailed.length === 0 && batch.failures.length === 0) {
      // La confirmación y las acciones están en el vídeo; elimina el mensaje temporal de progreso.
      await this.callApi("deleteMessage", { chat_id: batch.chatId, message_id: batch.messageId }).catch(() => {});
    } else {
      await this.editMessage(
        batch.chatId,
        batch.messageId,
        lines.join("\n\n") || "✅ Completado.",
        "HTML",
        inlineVideoOffer ? undefined : offer?.keyboard,
      ).catch(() => {});
    }
    void this.react(batch.chatId, batch.userMessageId, sentCount > 0 ? "🎉" : "😢");
    // Si el último mensaje ya es un vídeo con su texto integrado, no se envía otra reacción multimedia.
    if (!inlineVideoSent || sentCount === 0) await this.maybeGif(batch.chatId, sentCount > 0 ? "done" : "error");
    else await this.clearActiveGif(batch.chatId);
  }

  private async sendBatchAsZip(
    batch: TrackedBatch,
    settings: AppSettings,
    jobByFile: Map<string, string>,
  ): Promise<boolean> {
    const entries: ZipEntryInput[] = [];
    let totalEstimated = 0;

    /** Edita el mensaje final y ofrece los botones de guardar/mover. */
    const finish = async (text: string, files: OfferFile[]) => {
      const offer = this.registerOffer(batch.chatId, batch.messageId, { files, folder: "" });
      await this.editMessage(
        batch.chatId,
        batch.messageId,
        offer ? `${text}\n\n${offer.hint}` : text,
        "HTML",
        offer?.keyboard,
      ).catch(() => {});
    };
    /** Si no se pudo enviar, los archivos se conservan en el PC (fuera de la carpeta temporal). */
    const keepAll = async (): Promise<OfferFile[]> => {
      const out: OfferFile[] = [];
      for (const rel of batch.completedFiles) {
        const abs = await resolveSafeExistingDownloadPath(settings.downloadsDir, rel);
        if (!abs) continue;
        const kept = await this.keepFile(settings, rel, abs, jobByFile.get(rel), batch.temporary);
        if (kept) out.push(kept);
      }
      return out;
    };

    for (const rel of batch.completedFiles) {
      const full = await resolveSafeExistingDownloadPath(settings.downloadsDir, rel);
      if (!full) continue;
      const stat = await Deno.stat(full).catch(() => null);
      if (!stat?.isFile) continue;
      totalEstimated += stat.size;
      if (totalEstimated > TELEGRAM_MAX_UPLOAD_BYTES) {
        await finish(
          `📦 Uf, la playlist pesa más de 50 MB y no cabe en Telegram 😅\nPero tranqui: las ${batch.completedFiles.length} pistas ya están guardadas en tu PC y puedes bajarlas en <b>.ZIP</b> desde Veyra Studio.`,
          await keepAll(),
        );
        return false;
      }
      const data = await Deno.readFile(full);
      entries.push({ name: basename(rel), data, mtime: stat.mtime ?? new Date() });
    }

    const zipBytes = buildZipArchive(entries);
    if (zipBytes.byteLength > TELEGRAM_MAX_UPLOAD_BYTES) {
      await finish(
        `📦 El ZIP quedó en ${(zipBytes.byteLength / (1024 * 1024)).toFixed(1)} MB y Telegram no admite tanto 😅\nDescárgalo desde Veyra Studio local, ahí sí cabe.`,
        await keepAll(),
      );
      return false;
    }

    const zipName = `${batch.title.replace(/[<>:"/\\|?*]+/g, "_").slice(0, 50) || "playlist"}.zip`;
    try {
      await this.uploadBytes(batch.chatId, "sendDocument", "document", zipName, zipBytes, "application/zip");
    } catch (err) {
      await finish(
        `⚠️ No pude subir el ZIP (${escapeHtml(explainUploadError(err instanceof Error ? err.message : ""))}). Las pistas quedaron guardadas en tu PC.`,
        await keepAll(),
      );
      return false;
    }

    const files: OfferFile[] = [];
    for (const rel of batch.completedFiles) {
      const abs = await resolveSafeExistingDownloadPath(settings.downloadsDir, rel);
      if (abs) files.push({ abs, temp: batch.temporary, jobId: jobByFile.get(rel), jobRel: rel });
    }
    await finish(
      `🎁 ¡Aquí tienes tu ZIP con ${entries.length} archivos, ${escapeHtml(batch.userName)}! Que lo disfrutes 🎶${batch.temporary ? "\nNo lo dejé guardado en tu PC 🧹" : ""}`,
      files,
    );
    return true;
  }

  /** Crea los botones de guardar/mover para lo que se acaba de enviar. Devuelve null si no hay nada que ofrecer. */
  private registerOffer(
    chatId: number,
    messageId: number,
    partial: { files?: OfferFile[]; items?: MediaItem[]; originals?: MediaItem[]; referer?: string; folder: string },
  ): { token: string; keyboard: InlineKeyboard; hint: string } | null {
    const offer: SaveOffer = {
      chatId,
      messageId,
      files: partial.files ?? [],
      items: partial.items ?? [],
      originals: partial.originals ?? [],
      referer: partial.referer,
      folder: partial.folder,
    };
    const token = crypto.randomUUID().slice(0, 8);
    const built = this.buildOfferUi(token, offer);
    if (!built) return null;
    const hasTemp = offer.files.some((f) => f.temp);
    offer.timer = setTimeout(() => void this.expireOffer(token), hasTemp ? saveWindowMs() : OFFER_TTL_MS);
    this.offers.set(token, offer);
    return { token, ...built };
  }

  private discardOffer(token: string): void {
    const offer = this.offers.get(token);
    if (offer?.timer) clearTimeout(offer.timer);
    this.offers.delete(token);
  }

  private buildOfferUi(token: string, offer: SaveOffer): { keyboard: InlineKeyboard; hint: string } | null {
    const needsSave = offer.items.length > 0 || offer.files.some((f) => f.temp);
    const canMove = offer.files.length > 0;
    const keyboard: InlineKeyboard = [];
    if (offer.originals.length > 0) {
      keyboard.push([{ text: "📎 Mandarlas como archivo (sin comprimir)", callback_data: `im:${token}` }]);
    }
    let hint = "";
    if (needsSave) {
      keyboard.push([
        { text: "💾 Guardar en descargas", callback_data: `sv:${token}:n` },
        { text: `🔞 Guardar en ${NSFW_DIR}`, callback_data: `sv:${token}:x` },
      ]);
      hint = offer.files.some((f) => f.temp)
        ? "💾 Si lo quieres en tu PC, elige dónde en los próximos 10 minutos 👇 (si no, no queda nada)."
        : "💾 ¿Lo guardo en tu PC? Elige dónde 👇";
    } else if (canMove) {
      keyboard.push([{ text: `🔞 Mover a ${NSFW_DIR}`, callback_data: `sv:${token}:x` }]);
      hint = `📁 Ya está guardado en tu PC. Si quieres, lo muevo a la carpeta ${NSFW_DIR} 👇`;
    }
    return keyboard.length > 0 ? { keyboard, hint } : null;
  }

  /** Pasó el tiempo: se borra lo que seguía en la carpeta temporal y se quitan los botones. */
  private async expireOffer(token: string): Promise<void> {
    const offer = this.offers.get(token);
    if (!offer) return;
    this.offers.delete(token);
    const settings = this.getSettings();
    const released: string[] = [];
    for (const f of offer.files) {
      if (!f.temp) continue;
      await this.removeTempFile(settings, f.abs);
      if (f.jobId) released.push(f.jobId);
    }
    if (released.length > 0) this.queue.releaseOutputs(released, "Enviado por Telegram (sin copia local)");
    await this.callApi("editMessageReplyMarkup", {
      chat_id: offer.chatId,
      message_id: offer.messageId,
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {});
  }

  /** Quita de un mensaje los botones que cumplan la condición (deja los demás). */
  private async dropButtons(
    msg: { message_id: number; chat: { id: number }; reply_markup?: { inline_keyboard: Array<Array<{ text: string; callback_data?: string }>> } },
    shouldDrop: (data: string) => boolean,
  ): Promise<void> {
    const rows = (msg.reply_markup?.inline_keyboard ?? [])
      .map((row) => row.filter((b) => !shouldDrop(b.callback_data ?? "")))
      .filter((row) => row.length > 0);
    await this.callApi("editMessageReplyMarkup", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      reply_markup: { inline_keyboard: rows },
    }).catch(() => {});
  }

  /** Botón "guardar en descargas" / "guardar en NSFW" (o "mover a NSFW"). */
  private async handleSave(
    cb: NonNullable<TgUpdate["callback_query"]>,
    token: string,
    offer: SaveOffer,
    toNsfw: boolean,
  ): Promise<void> {
    const msg = cb.message!;
    await this.answerCallback(cb.id, toNsfw ? `Guardando en ${NSFW_DIR} 🔞` : "Guardando en tu PC 💾");
    await this.dropButtons(msg, (d) => d.startsWith(`sv:${token}`));
    void this.sendChatAction(msg.chat.id, "typing");

    const settings = this.getSettings();
    const destRoot = toNsfw ? NSFW_DIR : "";
    const saved: string[] = [];
    let failed = 0;

    for (const f of offer.files) {
      const rel = await this.moveOfferFile(settings, f, destRoot);
      if (rel) saved.push(rel);
      else failed++;
    }
    let n = 0;
    for (const item of offer.items) {
      const name = this.itemName(item, ++n);
      try {
        const category = item.kind === "audio" ? "Audio" : item.kind === "image" ? "Imagenes" : item.kind === "video" ? "Videos" : "Otros";
        const saveFolder = [destRoot || category, offer.folder].filter(Boolean).join("/");
        const safeSaveDir = await ensureSafeDownloadDirectory(settings.downloadsDir, saveFolder);
        const dest = await this.uniquePath(join(safeSaveDir, name));
        await downloadToFile(item.url, dest, { referer: offer.referer });
        saved.push(relative(settings.downloadsDir, dest).replaceAll("\\", "/"));
      } catch {
        failed++;
      }
    }
    offer.items = [];

    // Si ya no queda nada por hacer con la oferta (sin botón de originales), se descarta.
    if (offer.timer) clearTimeout(offer.timer);
    if (offer.originals.length > 0) offer.timer = setTimeout(() => void this.expireOffer(token), OFFER_TTL_MS);
    else this.offers.delete(token);

    const where = toNsfw ? `la carpeta <b>${NSFW_DIR}</b>` : "tu carpeta de descargas";
    const name = cb.from.first_name ? `, ${escapeHtml(cb.from.first_name)}` : "";
    const preview = saved.slice(0, 3).map((r) => `• ${escapeHtml(r)}`).join("\n");
    await this.sendMessage(
      msg.chat.id,
      saved.length > 0
        ? `💾 ¡Listo${name}! Guardé ${saved.length} archivo${saved.length === 1 ? "" : "s"} en ${where}.\n${preview}${saved.length > 3 ? `\n…y ${saved.length - 3} más` : ""}${failed > 0 ? `\n\n⚠️ ${failed} no se pudieron guardar.` : ""}\n\nLos ves y los bajas desde Veyra Studio.`
        : `😕 No pude guardar nada${failed > 0 ? ` (${failed} fallaron)` : ""}. Puede que el archivo ya no exista.`,
      "HTML",
    );
  }

  /** Mueve un archivo a descargas (destRoot "") o a la carpeta NSFW, y actualiza el historial de la web. */
  private async moveOfferFile(settings: AppSettings, file: OfferFile, destRoot: string): Promise<string | null> {
    const base = settings.downloadsDir;
    const suppliedRel = relative(base, file.abs).replaceAll("\\", "/");
    const source = await resolveSafeExistingDownloadPath(base, suppliedRel);
    if (!source) return null;
    let rel = suppliedRel;
    if (rel.startsWith(`${TELEGRAM_TMP_DIR}/`)) rel = rel.slice(TELEGRAM_TMP_DIR.length + 1);
    if (destRoot && rel.startsWith(`${destRoot}/`)) return rel;
    const knownRoot = /^(Audio|Videos|Imagenes|Otros|NSFW)\//.test(rel);
    const category = categoryForExtension(rel);
    const categorized = destRoot || knownRoot ? rel : `${category}/${rel}`;
    const newRel = destRoot ? `${destRoot}/${rel}` : categorized;
    const targetFolderRel = dirname(newRel).replaceAll("\\", "/");
    const targetDir = targetFolderRel === "." ? base : await ensureSafeDownloadDirectory(base, targetFolderRel);
    const wanted = join(targetDir, basename(newRel));
    if (wanted === source) {
      file.abs = source;
      file.temp = false;
      return rel;
    }
    try {
      const target = await this.uniquePath(wanted);
      await Deno.rename(source, target);
      const finalRel = relative(base, target).replaceAll("\\", "/");
      if (file.jobId) this.queue.relocateOutput(file.jobId, file.jobRel ?? suppliedRel, finalRel);
      file.abs = target;
      file.temp = false;
      file.jobRel = finalRel;
      return finalRel;
    } catch (err) {
      console.error(`  telegram: no pude mover ${basename(file.abs)} (${err instanceof Error ? err.message : err})`);
      return null;
    }
  }

  /** Borra un archivo de la carpeta temporal y las carpetas que queden vacías. */
  private async removeTempFile(settings: AppSettings, abs: string): Promise<void> {
    const suppliedRel = relative(settings.downloadsDir, abs).replaceAll("\\", "/");
    const safeAbs = await resolveSafeExistingDownloadPath(settings.downloadsDir, suppliedRel);
    if (!safeAbs) return;
    await Deno.remove(safeAbs).catch(() => {});
    const root = join(settings.downloadsDir, TELEGRAM_TMP_DIR);
    let dir = dirname(safeAbs);
    for (let i = 0; i < 4 && dir.startsWith(root) && dir !== root; i++) {
      try {
        await Deno.remove(dir); // solo se borra si está vacía
      } catch {
        break;
      }
      dir = dirname(dir);
    }
  }

  /** Conserva un archivo en el PC: si estaba en la carpeta temporal, lo saca a la biblioteca normal. */
  private async keepFile(
    settings: AppSettings,
    relPath: string,
    absPath: string,
    jobId: string | undefined,
    wasTemporary: boolean,
  ): Promise<OfferFile | null> {
    const source = await resolveSafeExistingDownloadPath(settings.downloadsDir, relPath);
    if (!source) return null;
    if (!wasTemporary) return { abs: source, temp: false, jobId, jobRel: relPath };
    const parts = relPath.split(/[\\/]/);
    if (parts[0] !== TELEGRAM_TMP_DIR) return { abs: source, temp: false, jobId, jobRel: relPath };
    const newRel = parts.slice(1).join("/");
    const targetFolderRel = dirname(newRel).replaceAll("\\", "/");
    const targetDir = targetFolderRel === "." ? settings.downloadsDir : await ensureSafeDownloadDirectory(settings.downloadsDir, targetFolderRel);
    const newAbs = await this.uniquePath(join(targetDir, basename(newRel)));
    try {
      await Deno.rename(source, newAbs);
      const finalRel = relative(settings.downloadsDir, newAbs).replaceAll("\\", "/");
      if (jobId) this.queue.relocateOutput(jobId, relPath, finalRel);
      return { abs: newAbs, temp: false, jobId, jobRel: finalRel };
    } catch (err) {
      console.error(`  telegram: no pude mover ${basename(relPath)} fuera de la carpeta temporal (${err instanceof Error ? err.message : err})`);
      return { abs: source, temp: false, jobId, jobRel: relPath };
    }
  }

  private async uploadVideoWithCaptionAndOffer(
    chatId: number,
    statusMessageId: number,
    absPath: string,
    relPath: string,
    caption: string,
    files: OfferFile[],
  ): Promise<{ offer?: { token: string; keyboard: InlineKeyboard; hint: string }; messageId?: number }> {
    const offer = this.registerOffer(chatId, statusMessageId, { files, folder: "" });
    try {
      const bytes = await Deno.readFile(absPath);
      const fullCaption = `${caption}${offer ? `\n\n${offer.hint}` : ""}`.slice(0, 1024);
      const streamable = /\.(mp4|m4v)$/i.test(relPath);
      const method = streamable ? "sendVideo" : "sendDocument";
      const field = streamable ? "video" : "document";
      const mime = streamable ? "video/mp4" : (MIME_BY_EXT[extname(relPath).toLowerCase().replace(/^\./, "")] ?? "application/octet-stream");
      const result = await this.uploadBytes(chatId, method, field, basename(relPath), bytes, mime, {
        ...(streamable ? { supports_streaming: "true" } : {}),
        caption: fullCaption,
        parse_mode: "HTML",
        ...(offer ? { reply_markup: JSON.stringify({ inline_keyboard: offer.keyboard }) } : {}),
      });
      if (offer && result.message_id) {
        const storedOffer = this.offers.get(offer.token);
        if (storedOffer) storedOffer.messageId = result.message_id;
      }
      return { offer: offer ?? undefined, messageId: result.message_id };
    } catch (error) {
      if (offer) this.discardOffer(offer.token);
      throw error;
    }
  }

  private async uploadMediaFile(chatId: number, absPath: string, relPath: string): Promise<void> {
    const data = await Deno.readFile(absPath);
    const name = basename(relPath);
    const ext = extname(name).toLowerCase();
    const isAudio = [".mp3", ".flac", ".m4a", ".aac", ".opus", ".ogg", ".wav"].includes(ext);
    const isVideo = [".mp4", ".m4v", ".webm", ".mkv", ".mov", ".avi"].includes(ext);

    if (isAudio) {
      await this.uploadBytes(chatId, "sendAudio", "audio", name, data, "audio/mpeg", {
        title: name.replace(/\.[^.]+$/, ""),
      });
    } else if (isVideo) {
      const streamable = /\.(mp4|m4v)$/i.test(name);
      await this.uploadBytes(
        chatId,
        streamable ? "sendVideo" : "sendDocument",
        streamable ? "video" : "document",
        name,
        data,
        MIME_BY_EXT[ext.replace(/^\./, "")] ?? (streamable ? "video/mp4" : "application/octet-stream"),
        streamable ? { supports_streaming: "true" } : {},
      );
    } else {
      await this.uploadBytes(chatId, "sendDocument", "document", name, data, "application/octet-stream");
    }
  }

  private async uploadBytes(
    chatId: number,
    method: string,
    field: string,
    filename: string,
    bytes: Uint8Array,
    mime: string,
    extraFields: Record<string, string> = {},
  ): Promise<{ message_id?: number }> {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    for (const [k, v] of Object.entries(extraFields)) {
      form.append(k, v);
    }
    const blob = new Blob([new Uint8Array(bytes).buffer], { type: mime });
    form.append(field, blob, filename);

    const res = await fetch(`https://api.telegram.org/bot${this.currentToken}/${method}`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(180_000),
    });
    const json = await res.json().catch(() => ({})) as { ok?: boolean; description?: string; result?: { message_id?: number } };
    if (!res.ok || !json.ok) {
      throw new Error(json.description || `Error HTTP ${res.status}`);
    }
    return json.result ?? {};
  }

  private async sendMessage(
    chatId: number,
    text: string,
    parseMode?: "HTML",
    inlineKeyboard?: InlineKeyboard,
  ): Promise<{ message_id: number }> {
    return await this.callApi<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text,
      ...(parseMode ? { parse_mode: parseMode } : {}),
      disable_web_page_preview: true,
      ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
    });
  }

  private async editMessage(
    chatId: number,
    messageId: number,
    text: string,
    parseMode?: "HTML",
    inlineKeyboard?: InlineKeyboard,
  ): Promise<void> {
    try {
      await this.callApi("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
        disable_web_page_preview: true,
        ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
      });
    } catch (err) {
      if (err instanceof Error && /message is not modified/i.test(err.message)) return;
      throw err;
    }
  }

  private async sendChatAction(chatId: number, action: string): Promise<void> {
    await this.callApi("sendChatAction", { chat_id: chatId, action }).catch(() => {});
  }

  private async answerCallback(callbackId: string, text: string): Promise<void> {
    await this.callApi("answerCallbackQuery", {
      callback_query_id: callbackId,
      text,
    }).catch(() => {});
  }

  private async callApi<T>(
    method: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs = 20_000,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const res = await fetch(`https://api.telegram.org/bot${this.currentToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = await res.json().catch(() => ({})) as { ok?: boolean; result?: T; description?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.description || `Telegram API HTTP ${res.status}`);
    }
    return data.result as T;
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(id);
      resolve();
    }, { once: true });
  });
}
