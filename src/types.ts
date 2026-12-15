export type ProfileId =
  | "video_1080p60"
  | "video_720p60"
  | "music_mp3"
  | "music_flac"
  | "music_m4a"
  | "music_opus";

export type ResolutionCap = "1080p60" | "720p60" | "480p" | "best";

export type VideoCompressionProfile = "quality" | "balanced" | "small" | "telegram";

export interface VideoCompressionOptions {
  profile: VideoCompressionProfile;
  /** Decimal MB; relevant to the Telegram profile. */
  targetSizeMb?: number;
  maxHeight?: 360 | 480 | 720 | 1080 | 1440 | 2160;
}

export type JobStatus =
  | "queued"
  | "analyzing"
  | "downloading"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type CookiesBrowser =
  | "none"
  | "chrome"
  | "edge"
  | "firefox"
  | "brave"
  | "opera"
  | "vivaldi"
  | "file";

export interface ProfileMeta {
  id: ProfileId;
  label: string;
  shortLabel: string;
  kind: "video" | "audio";
  badge: string;
  description: string;
}

export interface DownloadOptions {
  profile: ProfileId;
  resolutionCap: ResolutionCap;
  clipStart?: string;
  clipEnd?: string;
  sponsorBlock: boolean;
  subtitles: boolean;
  splitChapters: boolean;
  embedMetadata: boolean;
  embedThumbnail: boolean;
  squareCover: boolean;
  organizeByArtist: boolean;
  useArchive: boolean;
  playlistItems?: string;
  allowPlaylist?: boolean;
  deliveryMode?: "individual" | "zip";
  /** Altura máxima de video (px). Tiene prioridad sobre resolutionCap. */
  maxHeight?: number;
  /** Descarga temporal (Telegram): va a una carpeta de trabajo y se borra tras enviarse. */
  temporary?: boolean;
}

export interface InspectEntry {
  index: number;
  id: string;
  title: string;
  url: string;
  duration?: number;
  uploader?: string;
  thumbnail?: string;
  mediaKind?: "video" | "audio" | "image" | "other";
  extension?: string;
}

/** Resumen de los formatos que ofrece una fuente (calidades disponibles, audio, tamaños). */
export interface FormatInfo {
  /** Alturas de video disponibles, de mayor a menor. */
  heights: number[];
  hasVideo: boolean;
  hasAudio: boolean;
  /** Tamaño aproximado (bytes) por altura, cuando el sitio lo informa. */
  approxBytes: Record<number, number>;
}

export interface InspectResult {
  url: string;
  isPlaylist: boolean;
  title: string;
  uploader: string;
  extractor: string;
  duration?: number;
  thumbnail?: string;
  isMusic: boolean;
  entries: InspectEntry[];
  entryCount: number;
  formatInfo?: FormatInfo;
  /** true si la fuente solo tiene pista de audio (música, podcast, slideshow de TikTok…). */
  audioOnly?: boolean;
  /** Extractor used to download this post. */
  downloadEngine?: "yt-dlp" | "gallery-dl" | "direct-media";
  /** Informational warning when a platform exposes only part of a publication. */
  compatibilityWarning?: string;
}

export interface QueueJob {
  id: string;
  /** Missing on old history entries; defaults to a normal yt-dlp download. */
  taskType?: "download" | "gallery_download" | "direct_media_download" | "video_compression" | "studio_operation" | "workflow";
  downloadEngine?: "yt-dlp" | "gallery-dl" | "direct-media";
  extension?: string;
  mediaKind?: "video" | "audio" | "image" | "other";
  referer?: string;
  studioOperation?: "extract_mp3" | "to_flac" | "to_m4a" | "to_opus" | "normalize_mp3" | "to_mp4" | "compress_mp4" | "video_to_gif" | "gif_to_mp4" | "to_webm" | "thumbnail" | "to_jpg" | "to_png" | "to_webp";
  workflowName?: string;
  workflowSteps?: Array<"extract_mp3" | "to_flac" | "to_m4a" | "to_opus" | "normalize_mp3" | "to_mp4" | "compress_mp4" | "video_to_gif" | "gif_to_mp4" | "to_webm" | "thumbnail" | "to_jpg" | "to_png" | "to_webp">;
  batchId?: string;
  batchIndex?: number;
  batchTotal?: number;
  sourceFile?: string;
  compressionOptions?: VideoCompressionOptions;
  /** Telegram chat to notify when a requested compression finishes. */
  telegramChatId?: number;
  /** Progress message to replace/delete when a Telegram-requested compression finishes. */
  telegramStatusMessageId?: number;
  url: string;
  title: string;
  thumbnail?: string;
  extractor?: string;
  groupLabel?: string;
  options: DownloadOptions;
  status: JobStatus;
  phase: string;
  progress: number;
  speed: string;
  eta: string;
  totalSize: string;
  outputFile?: string;
  outputFiles?: string[];
  error?: string;
  errorCauses?: string[];
  errorTips?: string[];
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface AppSettings {
  port: number;
  downloadsDir: string;
  maxConcurrent: number;
  /** Límite global opcional para yt-dlp (ej. 2M, 800K). Vacío = sin límite. */
  downloadRateLimit: string;
  defaultProfile: ProfileId;
  defaultResolutionCap: ResolutionCap;
  cookiesBrowser: CookiesBrowser;
  cookiesFilePath: string;
  /** Perfil del navegador (nombre o ruta) desde el que leer las cookies. Vacío = perfil por defecto. */
  cookiesProfile: string;
  /** Legacy setting kept only to migrate older config files; local mode never uses PIN auth. */
  pinCode: string;
  matrixRainEnabled: boolean;
  telegramBotEnabled: boolean;
  telegramBotToken: string;
  telegramAllowedIds: string;
  telegramMode: "buttons" | "instant";
  telegramDefaultProfile: ProfileId;
  telegramShowProgress: boolean;
  telegramAllowPlaylists: boolean;
  telegramMaxPlaylistItems: number;
  /** Si es true, lo enviado por Telegram también se conserva en el PC. Por defecto se borra tras enviarse. */
  telegramKeepFiles: boolean;
  /** Clave gratuita de Giphy (opcional) para que el bot use GIFs al conversar. */
  giphyApiKey: string;
}

export interface MediaFileInfo {
  name: string;
  relativePath: string;
  size: number;
  ext: string;
  kind: "audio" | "video" | "image" | "other";
  modifiedAt: number;
  tags?: string[];
  collection?: string;
  notes?: string;
}
