import { extname } from "node:path";

const AUDIO = new Set([".mp3", ".flac", ".m4a", ".m4b", ".aac", ".opus", ".ogg", ".oga", ".wav", ".aiff", ".aif", ".wma", ".amr", ".ape", ".wv", ".tta", ".ac3", ".eac3", ".dts", ".caf", ".au", ".ra"]);
const VIDEO = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v", ".avi", ".wmv", ".flv", ".ts", ".mts", ".m2ts", ".mpg", ".mpeg", ".mpe", ".mpv", ".m2v", ".3gp", ".3g2", ".ogv", ".vob", ".asf", ".mxf", ".f4v", ".divx"]);
const IMAGE = new Set([".jpg", ".jpeg", ".jfif", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".heic", ".heif", ".avif", ".jxl", ".svg"]);

export type StorageCategory = "Audio" | "Videos" | "Imagenes" | "Otros";

export function categoryForExtension(filePath: string): StorageCategory {
  const ext = extname(filePath).toLowerCase();
  if (AUDIO.has(ext)) return "Audio";
  if (VIDEO.has(ext)) return "Videos";
  if (IMAGE.has(ext)) return "Imagenes";
  return "Otros";
}

export function categoryForProfile(profile: string): StorageCategory {
  return profile.startsWith("music_") ? "Audio" : "Videos";
}

export function studioDirectoryForExtension(filePath: string): string {
  const category = categoryForExtension(filePath);
  return `Estudio/${category === "Otros" ? "Archivos" : category}`;
}
