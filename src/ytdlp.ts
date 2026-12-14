import { join, relative } from "node:path";
import { ARCHIVE_PATH, TELEGRAM_TMP_DIR } from "./config.ts";
import { categoryForProfile } from "./storage.ts";
import type {
  FormatInfo,
  AppSettings,
  DownloadOptions,
  InspectEntry,
  InspectResult,
  QueueJob,
} from "./types.ts";

export interface ProgressSnapshot {
  status: string;
  progress: number;
  speed: string;
  eta: string;
  totalSize: string;
}

export interface EngineVersions {
  ytDlp: string;
  ffmpeg: string;
}

export function isValidHttpUrl(input: string): boolean {
  try {
    const parsed = new URL(input.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeTimeInput(val?: string): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  // Allow formats like SS, MM:SS, HH:MM:SS or inf
  if (/^(\d{1,2}:){0,2}\d{1,3}(\.\d+)?$/.test(trimmed) || trimmed.toLowerCase() === "inf") {
    return trimmed;
  }
  return undefined;
}

export function buildCookieArgs(settings: AppSettings): string[] {
  if (settings.cookiesBrowser === "file" && settings.cookiesFilePath) {
    return ["--cookies", settings.cookiesFilePath];
  }
  if (settings.cookiesBrowser && settings.cookiesBrowser !== "none" && settings.cookiesBrowser !== "file") {
    // Formato de yt-dlp: NAVEGADOR[:PERFIL]. El perfil puede ser un nombre o una ruta completa.
    const profile = settings.cookiesProfile?.trim();
    return ["--cookies-from-browser", profile ? `${settings.cookiesBrowser}:${profile}` : settings.cookiesBrowser];
  }
  return [];
}

export async function getEngineVersions(): Promise<EngineVersions> {
  const ytDlp = await runSingleLine("yt-dlp", ["--version"]);
  const ffmpegLine = await runSingleLine("ffmpeg", ["-version"]);
  const ffmpegMatch = ffmpegLine.match(/ffmpeg version\s+([^\s]+)/i);
  return {
    ytDlp: ytDlp || "No detectado",
    ffmpeg: ffmpegMatch?.[1] ?? (ffmpegLine || "No detectado"),
  };
}

async function runSingleLine(cmd: string, args: string[]): Promise<string> {
  try {
    const command = new Deno.Command(cmd, { args, stdout: "piped", stderr: "piped" });
    const out = await command.output();
    if (!out.success) return "";
    const text = new TextDecoder().decode(out.stdout).trim();
    return text.split(/\r?\n/)[0] ?? "";
  } catch {
    return "";
  }
}

export async function updateYtDlp(): Promise<{ ok: boolean; output: string }> {
  try {
    const command = new Deno.Command("yt-dlp", {
      args: ["-U"],
      stdout: "piped",
      stderr: "piped",
    });
    const out = await command.output();
    const stdout = new TextDecoder().decode(out.stdout);
    const stderr = new TextDecoder().decode(out.stderr);
    return {
      ok: out.success,
      output: [stdout, stderr].filter(Boolean).join("\n").trim(),
    };
  } catch (err) {
    return { ok: false, output: String(err) };
  }
}

export async function inspectUrl(url: string, settings: AppSettings): Promise<InspectResult> {
  if (!isValidHttpUrl(url)) {
    throw new Error("URL inválida. Usa un enlace que empiece por http:// o https://.");
  }

  const args = [
    "--dump-single-json",
    "--no-warnings",
    "--flat-playlist",
    "--playlist-end",
    "200",
    "--encoding",
    "utf-8",
    ...buildCookieArgs(settings),
    url.trim(),
  ];

  const command = new Deno.Command("yt-dlp", {
    args,
    stdout: "piped",
    stderr: "piped",
  });

  const child = command.spawn();
  const timeoutId = setTimeout(() => {
    void killProcessTree(child.pid, child);
  }, 35_000);

  const out = await child.output();
  clearTimeout(timeoutId);

  const stdout = new TextDecoder().decode(out.stdout);
  const stderr = new TextDecoder().decode(out.stderr);

  if (!out.success || !stdout.trim()) {
    throw new YtDlpError(stderr.trim() || "No se pudo analizar el enlace (el análisis tardó demasiado o no respondió).");
  }

  const raw = JSON.parse(stdout) as Record<string, unknown>;
  const rawEntries = Array.isArray(raw.entries) ? (raw.entries as Record<string, unknown>[]) : [];
  const isPlaylist = raw._type === "playlist" || rawEntries.length > 0;
  const extractor = String(raw.extractor_key ?? raw.extractor ?? "Web");
  const isMusic =
    url.includes("music.youtube.com") ||
    extractor.toLowerCase().includes("music") ||
    String(raw.webpage_url ?? "").includes("music.youtube.com");

  const entries: InspectEntry[] = rawEntries.map((item, idx) => {
    const id = String(item.id ?? idx + 1);
    let itemUrl = String(item.url ?? item.webpage_url ?? "");
    if (itemUrl && !itemUrl.startsWith("http")) {
      if (extractor.toLowerCase().includes("youtube")) {
        const prefix = isMusic ? "https://music.youtube.com/watch?v=" : "https://www.youtube.com/watch?v=";
        itemUrl = `${prefix}${itemUrl}`;
      }
    }
    if (!itemUrl && id && extractor.toLowerCase().includes("youtube")) {
      itemUrl = isMusic ? `https://music.youtube.com/watch?v=${id}` : `https://www.youtube.com/watch?v=${id}`;
    }
    return {
      index: idx + 1,
      id,
      title: String(item.title ?? `Elemento #${idx + 1}`),
      url: itemUrl || url.trim(),
      duration: typeof item.duration === "number" ? item.duration : undefined,
      uploader: typeof item.uploader === "string" ? item.uploader : typeof item.channel === "string" ? item.channel : undefined,
      thumbnail: pickThumbnail(item),
    };
  });

  const duration = typeof raw.duration === "number" ? raw.duration : undefined;
  const formatInfo = isPlaylist ? undefined : summarizeFormats(raw, duration);

  return {
    url: String(raw.webpage_url ?? url.trim()),
    isPlaylist,
    formatInfo,
    audioOnly: Boolean(formatInfo && !formatInfo.hasVideo && formatInfo.hasAudio),
    title: String(raw.title ?? (isPlaylist ? "Playlist detectada" : "Multimedia detectado")),
    uploader: String(raw.uploader ?? raw.channel ?? raw.artist ?? extractor),
    extractor,
    duration: typeof raw.duration === "number" ? raw.duration : undefined,
    thumbnail: pickThumbnail(raw) ?? entries[0]?.thumbnail,
    isMusic,
    entries,
    entryCount: typeof raw.playlist_count === "number" ? raw.playlist_count : entries.length,
  };
}

/** Resume qué calidades, audio y tamaños aproximados ofrece una fuente, a partir de su lista de formatos. */
export function summarizeFormats(raw: Record<string, unknown>, duration?: number): FormatInfo | undefined {
  const formats = Array.isArray(raw.formats) ? (raw.formats as Record<string, unknown>[]) : [];

  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);

  if (formats.length === 0) {
    // Enlace directo a un archivo: yt-dlp devuelve un solo formato sin lista (solo ext/url).
    const ext = String(raw.ext ?? "").toLowerCase();
    const h = num(raw.height);
    const audioExts = ["mp3", "m4a", "aac", "ogg", "opus", "wav", "flac"];
    const videoExts = ["mp4", "webm", "mov", "mkv", "m4v", "flv", "avi"];
    if (raw.vcodec === "none" || audioExts.includes(ext)) {
      return { heights: [], hasVideo: false, hasAudio: true, approxBytes: {} };
    }
    if (h || videoExts.includes(ext)) {
      const size = num(raw.filesize) ?? num(raw.filesize_approx);
      return { heights: h ? [h] : [], hasVideo: true, hasAudio: raw.acodec !== "none", approxBytes: h && size ? { [h]: size } : {} };
    }
    return undefined;
  }

  const sizeOf = (f: Record<string, unknown>): number | undefined => {
    const direct = num(f.filesize) ?? num(f.filesize_approx);
    if (direct) return direct;
    const tbr = num(f.tbr);
    return tbr && duration ? Math.round((tbr * 1000 / 8) * duration) : undefined;
  };

  const videos = formats.filter((f) => f.vcodec !== "none" && num(f.height));
  const audioOnlyFormats = formats.filter((f) => f.vcodec === "none" && f.acodec !== "none");
  const hasAudio = formats.some((f) => f.acodec !== "none");

  let bestAudioSize = 0;
  for (const a of audioOnlyFormats) bestAudioSize = Math.max(bestAudioSize, sizeOf(a) ?? 0);

  const approxBytes: Record<number, number> = {};
  const heights = new Set<number>();
  for (const v of videos) {
    const h = num(v.height)!;
    heights.add(h);
    const vs = sizeOf(v);
    if (!vs) continue;
    // Si el formato es solo video, se le suma el mejor audio que se unirá después.
    const total = v.acodec === "none" ? vs + bestAudioSize : vs;
    approxBytes[h] = Math.max(approxBytes[h] ?? 0, total);
  }

  return {
    heights: [...heights].sort((a, b) => b - a),
    hasVideo: heights.size > 0,
    hasAudio,
    approxBytes,
  };
}

function pickThumbnail(obj: Record<string, unknown>): string | undefined {
  if (typeof obj.thumbnail === "string" && obj.thumbnail) return obj.thumbnail;
  if (Array.isArray(obj.thumbnails) && obj.thumbnails.length > 0) {
    const last = obj.thumbnails[obj.thumbnails.length - 1] as Record<string, unknown>;
    if (typeof last?.url === "string") return last.url;
  }
  return undefined;
}

export function buildYtDlpArgs(job: QueueJob, settings: AppSettings): string[] {
  const opts: DownloadOptions = job.options;
  const isAudio = opts.profile.startsWith("music_");
  const args: string[] = [
    "--newline",
    "--no-color",
    "--encoding",
    "utf-8",
    "--windows-filenames",
    "--ignore-errors",
    "--no-overwrites",
    "--progress-template",
    "download:MATRIX|%(progress.status)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress._total_bytes_str)s|%(progress._total_bytes_estimate_str)s",
    "--print",
    "after_move:FINALFILE:%(filepath)s",
    ...buildCookieArgs(settings),
  ];

  if (settings.downloadRateLimit) {
    args.push("--limit-rate", settings.downloadRateLimit);
  }

  // Carpeta base: las descargas de Telegram usan una subcarpeta temporal que se borra tras enviarlas.
  const baseDir = opts.temporary
    ? join(settings.downloadsDir, TELEGRAM_TMP_DIR)
    : join(settings.downloadsDir, categoryForProfile(opts.profile));

  // Output template
  let outputTemplate: string;
  if (isAudio && opts.organizeByArtist) {
    outputTemplate = join(
      baseDir,
      "%(artist,uploader,channel|Desconocido)s",
      "%(album|Sencillos)s",
      "%(title)s.%(ext)s",
    );
  } else if (job.groupLabel) {
    const safeGroup = sanitizeFolderName(job.groupLabel);
    outputTemplate = join(
      baseDir,
      safeGroup,
      "%(title)s [%(id)s].%(ext)s",
    );
  } else {
    outputTemplate = join(baseDir, "%(title)s [%(id)s].%(ext)s");
  }
  args.push("-o", outputTemplate);

  if (opts.useArchive) {
    args.push("--download-archive", ARCHIVE_PATH);
  }

  if (opts.playlistItems) {
    args.push("--playlist-items", opts.playlistItems);
  } else if (!opts.allowPlaylist) {
    args.push("--no-playlist");
  }

  // Format selection
  if (isAudio) {
    args.push("-x");
    switch (opts.profile) {
      case "music_flac":
        args.push("--audio-format", "flac");
        break;
      case "music_m4a":
        args.push("--audio-format", "m4a", "--audio-quality", "0");
        break;
      case "music_opus":
        args.push("--audio-format", "opus", "--audio-quality", "0");
        break;
      case "music_mp3":
      default:
        args.push("--audio-format", "mp3", "--audio-quality", "0");
        break;
    }
  } else {
    const effectiveCap = opts.profile === "video_720p60" && opts.resolutionCap === "1080p60"
      ? "720p60"
      : opts.resolutionCap;

    if (opts.maxHeight && opts.maxHeight > 0) {
      const h = Math.round(opts.maxHeight);
      args.push(
        "-f",
        `bv*[height<=${h}]+ba/b[height<=${h}]/bv*[height<=${h}]`,
        "-S",
        `res:${h},vcodec:h264,ext:mp4:m4a`,
        "--merge-output-format",
        "mp4",
      );
    } else if (effectiveCap === "best") {
      args.push("-f", "bv*+ba/b", "--merge-output-format", "mp4");
    } else if (effectiveCap === "480p") {
      args.push(
        "-f",
        "bv*[height<=480]+ba/b[height<=480]",
        "-S",
        "res:480,vcodec:h264,ext:mp4:m4a",
        "--merge-output-format",
        "mp4",
      );
    } else if (effectiveCap === "720p60") {
      args.push(
        "-f",
        "bv*[height<=720][fps<=60]+ba/b[height<=720][fps<=60]",
        "-S",
        "res:720,fps:60,vcodec:h264,ext:mp4:m4a",
        "--merge-output-format",
        "mp4",
      );
    } else {
      // Default 1080p60 cap
      args.push(
        "-f",
        "bv*[height<=1080][fps<=60]+ba/b[height<=1080][fps<=60]",
        "-S",
        "res:1080,fps:60,vcodec:h264,ext:mp4:m4a",
        "--merge-output-format",
        "mp4",
      );
    }

    args.push("--embed-chapters");
  }

  // Metadata & Cover Art
  if (opts.embedMetadata) {
    args.push("--embed-metadata");
  }
  if (opts.embedThumbnail) {
    args.push("--embed-thumbnail");
    if (isAudio && opts.squareCover) {
      // Convertimos la miniatura a JPG para incrustarla como portada.
      // No aplicamos un filtro crop mediante --ppa: en Windows el argumento
      // se interpreta de forma distinta según la versión/build de FFmpeg y
      // puede abortar el postprocesador aunque el MP3 ya se haya generado.
      args.push("--convert-thumbnails", "jpg");
    }
  }

  // Optional Clip / SponsorBlock / Subtitles / Split Chapters
  const start = normalizeTimeInput(opts.clipStart);
  const end = normalizeTimeInput(opts.clipEnd);
  if (start || end) {
    args.push("--download-sections", `*${start ?? "0"}-${end ?? "inf"}`, "--force-keyframes-at-cuts");
  }

  if (opts.sponsorBlock) {
    args.push("--sponsorblock-remove", "sponsor,selfpromo,interaction");
  }

  if (opts.subtitles && !isAudio) {
    args.push("--write-subs", "--write-auto-subs", "--sub-langs", "es.*,en.*", "--embed-subs");
  }

  if (opts.splitChapters) {
    args.push("--split-chapters");
  }

  args.push(job.url);
  return args;
}

export function parseProgressLine(line: string): ProgressSnapshot | null {
  if (!line.startsWith("MATRIX|")) return null;
  const parts = line.split("|");
  const status = parts[1] ?? "downloading";
  const pctRaw = (parts[2] ?? "0").replace("%", "").trim();
  const pctNum = Number.parseFloat(pctRaw);
  const speed = cleanMetric(parts[3]);
  const eta = cleanMetric(parts[4]);
  const total = cleanMetric(parts[5]) !== "—" ? cleanMetric(parts[5]) : cleanMetric(parts[6]);

  return {
    status,
    progress: Number.isFinite(pctNum) ? Math.max(0, Math.min(100, pctNum)) : 0,
    speed,
    eta,
    totalSize: total,
  };
}

export function parseFinalFileLine(line: string, downloadsDir: string): string | null {
  if (!line.startsWith("FINALFILE:")) return null;
  const absPath = line.slice("FINALFILE:".length).trim();
  if (!absPath) return null;
  const rel = relative(downloadsDir, absPath);
  if (!rel || rel.startsWith("..")) return null;
  return rel.replaceAll("\\", "/");
}

export function detectPhaseFromLine(line: string): string | null {
  if (line.includes("[ExtractAudio]")) return "Extrayendo audio con FFmpeg";
  if (line.includes("[Merger]")) return "Fusionando video + audio (FFmpeg)";
  if (line.includes("[EmbedThumbnail]")) return "Incrustando carátula";
  if (line.includes("[Metadata]")) return "Incrustando metadatos";
  if (line.includes("[SplitChapters]")) return "Dividiendo capítulos";
  if (line.includes("[SponsorBlock]")) return "Aplicando SponsorBlock";
  if (line.includes("[EmbedSubtitle]")) return "Incrustando subtítulos";
  if (line.includes("[download]")) return "Descargando flujo";
  return null;
}

export function humanizeYtDlpError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("instagram") && (lower.includes("login") || lower.includes("cookies") || lower.includes("rate-limit") || lower.includes("empty media"))) {
    return "Instagram requiere inicio de sesión o limitó las peticiones. Configura tus Cookies en Ajustes (Chrome/Edge) e inténtalo de nuevo.";
  }
  if (lower.includes("facebook") && (lower.includes("login") || lower.includes("private") || lower.includes("cookies"))) {
    return "Facebook requiere cookies de sesión para este video o pertenece a un grupo privado. Activa Cookies en Ajustes.";
  }
  if ((lower.includes("twitter") || lower.includes("x.com")) && (lower.includes("nsfw") || lower.includes("login") || lower.includes("age"))) {
    return "X (Twitter) restringió este contenido (+18 o privado). Activa Cookies de tu navegador en Ajustes.";
  }
  if (lower.includes("sign in to confirm") || lower.includes("confirm you’re not a bot") || lower.includes("confirm you're not a bot")) {
    return "YouTube pidió verificación de sesión/bot. Selecciona un navegador en Cookies dentro de Ajustes y reintenta.";
  }
  if (lower.includes("private video") || lower.includes("video unavailable")) {
    return "El video es privado o ya no está disponible.";
  }
  if (lower.includes("unsupported url")) {
    return "Esta URL no es compatible con los extractores actuales de yt-dlp.";
  }
  const lines = raw.trim().split(/\r?\n/).filter((l) => l.includes("ERROR:") || l.trim().length > 0);
  return lines[lines.length - 1]?.replace(/^ERROR:\s*/i, "") || "Error desconocido durante la descarga.";
}

export interface ErrorDiagnosis {
  /** Motivo principal, en una frase. */
  summary: string;
  /** Posibles causas (máx. 4). */
  causes: string[];
  /** Cosas que el usuario puede probar (máx. 3). */
  tips: string[];
  /** true si reintentar con el mismo enlace no tiene sentido (privado, no soportado, DRM…). */
  fatal: boolean;
}

interface DiagnosisRule {
  match: (l: string) => boolean;
  cause: string;
  tip: string;
  fatal?: boolean;
}

const has = (l: string, ...words: string[]) => words.some((w) => l.includes(w));

const DIAGNOSIS_RULES: DiagnosisRule[] = [
  {
    match: (l) => has(l, "private video", "video unavailable", "this video is not available", "has been removed", "been terminated", "no longer available", "this tweet is unavailable", "content isn't available", "content is not available"),
    cause: "El contenido es privado, fue eliminado o la cuenta que lo subió ya no existe.",
    tip: "Abre el enlace en tu navegador para confirmar que todavía se ve.",
    fatal: true,
  },
  {
    match: (l) => has(l, "members-only", "members only", "join this channel", "available to this channel's members"),
    cause: "Es contenido exclusivo para miembros de pago del canal.",
    tip: "Activa Cookies en Ajustes usando un navegador donde tu cuenta sea miembro.",
  },
  {
    match: (l) => has(l, "nsfw", "sensitive") && has(l, "twitter", "x.com"),
    cause: "X marcó la publicación como «contenido sensible» (a veces pasa incluso con tus propios videos de prueba) y no deja verla sin una sesión iniciada.",
    tip: "Activa Cookies en Ajustes con una cuenta que tenga permitido ver contenido sensible (en X: Configuración → Privacidad y seguridad → Contenido que ves → «Mostrar contenido multimedia que pueda contener material sensible») y con la fecha de nacimiento completa en el perfil.",
  },
  {
    match: (l) => has(l, "confirm your age", "age-restricted", "age restricted", "inappropriate for some users"),
    cause: "Tiene restricción de edad (+18) y exige una sesión iniciada.",
    tip: "Activa Cookies en Ajustes con un navegador donde tengas la sesión iniciada y la edad verificada.",
  },
  {
    match: (l) => has(l, "not available in your country", "blocked it in your country", "geo restrict", "geo-restrict", "geoblock", "not made this video available in your country"),
    cause: "Está bloqueado en tu país o región.",
    tip: "Prueba con una VPN de otro país y reintenta.",
    fatal: true,
  },
  {
    match: (l) => has(l, "live event will begin", "premieres in", "this live event", "is not yet available", "will begin in"),
    cause: "Es una transmisión en vivo o un estreno que todavía no está disponible.",
    tip: "Espera a que termine el directo o empiece el estreno y vuelve a enviarlo.",
  },
  {
    match: (l) => has(l, "sign in to confirm", "not a bot") && !l.includes("confirm your age"),
    cause: "YouTube sospechó de tráfico automatizado y pidió verificación (suele pasar por IP compartida, VPN o muchas descargas seguidas).",
    tip: "Elige un navegador en Cookies dentro de Ajustes, o apaga la VPN y reintenta.",
  },
  {
    match: (l) => has(l, "login required", "log in", "requires authentication", "--cookies", "only available for registered users"),
    cause: "El sitio exige iniciar sesión para ver este contenido (o limitó las peticiones sin sesión).",
    tip: "Configura Cookies en Ajustes (tu navegador o un archivo cookies.txt) y reintenta.",
  },
  {
    match: (l) => has(l, "could not copy", "cookie database", "failed to decrypt", "could not find") && has(l, "cookie"),
    cause: "No se pudieron leer las cookies del navegador (el navegador abierto bloquea su base de datos o están cifradas).",
    tip: "Usa Firefox en Cookies o un archivo cookies.txt exportado (Chrome, Edge y Brave suelen bloquear la lectura directa en Windows).",
  },
  {
    match: (l) => has(l, "http error 429", "too many requests", "rate-limit", "rate limit"),
    cause: "El sitio te limitó por hacer demasiadas peticiones en poco tiempo.",
    tip: "Espera unos 10–30 minutos antes de reintentar o usa Cookies de sesión.",
  },
  {
    match: (l) => has(l, "http error 403", "forbidden"),
    cause: "El servidor rechazó la petición (IP bloqueada, cookies caducadas o yt-dlp desactualizado).",
    tip: "Actualiza yt-dlp desde Ajustes y prueba sin VPN.",
  },
  {
    match: (l) => has(l, "http error 404", "404: not found", "page not found"),
    cause: "El enlace está roto o el contenido fue borrado.",
    tip: "Copia el enlace de nuevo desde la app o el navegador.",
    fatal: true,
  },
  {
    match: (l) => has(l, "drm protected", "drm-protected", "has drm", "widevine", "protected content"),
    cause: "El contenido está protegido con DRM y no se puede descargar.",
    tip: "No hay forma de bajarlo con yt-dlp.",
    fatal: true,
  },
  {
    match: (l) => has(l, "unsupported url"),
    cause: "El enlace no apunta directamente a un video/audio o el sitio no está soportado por yt-dlp.",
    tip: "Pega el enlace directo de la publicación o del video, no el de la página principal.",
    fatal: true,
  },
  {
    match: (l) => has(l, "no video could be found") && has(l, "twitter", "x.com"),
    cause: "X no le entregó el video a yt-dlp. Lo más común es que no detecte tu sesión (cookie auth_token) y el post esté oculto como contenido sensible.",
    tip: "Inicia sesión en x.com en Firefox (ventana normal, no privada), reinicia Firefox y reintenta. Si en la consola aparece «Downloading guest token», yt-dlp no ve tu sesión.",
  },
  {
    match: (l) => has(l, "no video could be found") && has(l, "twitter", "x.com"),
    cause: "También puede ser que el post realmente no tenga video (solo imagen, GIF o un enlace).",
    tip: "Abre el enlace en el navegador y confirma que sí tiene un video.",
  },
  {
    match: (l) => (has(l, "no video formats", "there is no video in this post", "no media found", "no video in this") || has(l, "no video could be found")) && !has(l, "twitter", "x.com"),
    cause: "La publicación no contiene video (solo texto, imagen o un enlace externo).",
    tip: "Verifica que el enlace sea de una publicación con video.",
  },
  {
    match: (l) => has(l, "requested format is not available", "requested format not available"),
    cause: "La calidad o el formato pedido no existe para este contenido.",
    tip: "Prueba otro formato (por ejemplo 720p o MP3) o actualiza yt-dlp.",
  },
  {
    match: (l) => has(l, "unable to extract", "nsig extraction", "sig function", "please report this issue"),
    cause: "El sitio cambió su forma de entregar el video y tu versión de yt-dlp ya no lo entiende.",
    tip: "Actualiza yt-dlp desde Ajustes (botón «↻ actualizar yt-dlp») y reintenta.",
  },
  {
    match: (l) => has(l, "ffmpeg", "ffprobe") && has(l, "not found", "not installed", "no such file", "unable to find", "program not found"),
    cause: "No se encuentra FFmpeg en tu PC (hace falta para unir video+audio o convertir a MP3/FLAC).",
    tip: "Instala FFmpeg y asegúrate de que esté en el PATH de Windows.",
  },
  {
    match: (l) => has(l, "no space left", "errno 28", "not enough space", "disk full"),
    cause: "No queda espacio en el disco donde se guardan las descargas.",
    tip: "Libera espacio o cambia la carpeta de descargas en Ajustes.",
  },
  {
    match: (l) => has(l, "permission denied", "errno 13", "access is denied"),
    cause: "No hay permisos para escribir en la carpeta de descargas (o el archivo está abierto en otro programa).",
    tip: "Cambia la carpeta de descargas en Ajustes o cierra lo que esté usando el archivo.",
  },
  {
    match: (l) => has(l, "file name too long", "errno 36", "filename too long"),
    cause: "El título del video genera un nombre de archivo demasiado largo para Windows.",
    tip: "Mueve la carpeta de descargas a una ruta más corta (por ejemplo C:\\descargas).",
  },
  {
    match: (l) => has(l, "timed out", "timeout", "tardó demasiado", "connection reset", "connection aborted", "getaddrinfo", "name or service not known", "temporary failure in name resolution", "network is unreachable", "unable to download webpage", "ssl:", "ssl error", "certificate verify", "remote end closed"),
    cause: "Problema de conexión: internet inestable, DNS, firewall/antivirus o VPN, o el sitio tardó en responder.",
    tip: "Revisa tu internet, desactiva VPN/proxy un momento y reintenta.",
  },
  {
    match: (l) => has(l, "program not found", "notfound", "no such file or directory") && has(l, "yt-dlp"),
    cause: "yt-dlp no está instalado o Windows no lo encuentra en el PATH.",
    tip: "Instala yt-dlp y reinicia el programa para que lo detecte.",
  },
];

export function diagnoseYtDlpError(raw: string): ErrorDiagnosis {
  const lower = raw.toLowerCase();
  const summary = humanizeYtDlpError(raw);
  const matched = DIAGNOSIS_RULES.filter((r) => r.match(lower));
  const causes: string[] = [];
  const tips: string[] = [];
  for (const r of matched) {
    if (!causes.includes(r.cause)) causes.push(r.cause);
    if (!tips.includes(r.tip)) tips.push(r.tip);
  }
  if (causes.length === 0) {
    causes.push(
      "El sitio pudo cambiar cómo entrega el video y tu yt-dlp aún no lo soporta.",
      "Falla temporal del sitio o de tu conexión.",
    );
    tips.push("Actualiza yt-dlp desde Ajustes y reintenta en unos minutos.");
  }
  return {
    summary,
    causes: causes.slice(0, 4),
    tips: tips.slice(0, 3),
    fatal: matched.length > 0 && matched.every((r) => r.fatal),
  };
}

/** Error de yt-dlp que conserva el diagnóstico completo. */
export class YtDlpError extends Error {
  diagnosis: ErrorDiagnosis;
  constructor(raw: string) {
    const diagnosis = diagnoseYtDlpError(raw);
    super(diagnosis.summary);
    this.name = "YtDlpError";
    this.diagnosis = diagnosis;
  }
}

export async function killProcessTree(pid: number, child?: Deno.ChildProcess): Promise<void> {
  if (Deno.build.os === "windows") {
    try {
      const killer = new Deno.Command("taskkill", {
        args: ["/PID", String(pid), "/T", "/F"],
        stdout: "null",
        stderr: "null",
      });
      await killer.output();
      return;
    } catch {
      // Fallback below
    }
  }
  try {
    child?.kill("SIGTERM");
  } catch {
    // Process already exited
  }
}

function cleanMetric(v?: string): string {
  const s = (v ?? "").trim();
  if (!s || s === "NA" || s === "Unknown" || s === "None") return "—";
  return s;
}

function sanitizeFolderName(name: string): string {
  return name.replace(/[<>:"/\\|?*]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "Playlist";
}
