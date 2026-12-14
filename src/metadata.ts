import { basename, extname, join } from "node:path";
import { ensureSafeDownloadDirectory, resolveSafeExistingDownloadPath } from "./config.ts";
import { studioDirectoryForExtension } from "./storage.ts";

export interface MediaTags {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  date?: string;
  comment?: string;
}

export interface MetadataWriteResult {
  input: string;
  output: string;
  outputSize: number;
}

const TAG_FIELDS: Array<keyof MediaTags> = ["title", "artist", "album", "genre", "date", "comment"];
const EDITABLE_EXTENSIONS = new Set([
  ".mp3", ".flac", ".m4a", ".aac", ".opus", ".ogg", ".wav", ".mp4", ".mkv", ".mov", ".m4v",
]);
const COVER_AUDIO_EXTENSIONS = new Set([".mp3", ".m4a"]);

function safeOutputStem(filePath: string): string {
  return basename(filePath, extname(filePath))
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90) || "media";
}

function outputName(filePath: string, suffix: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${safeOutputStem(filePath)} - ${suffix} ${stamp} ${crypto.randomUUID().slice(0, 8)}${extname(filePath).toLowerCase()}`;
}

function cleanTags(tags: MediaTags): MediaTags {
  const cleaned: MediaTags = {};
  for (const field of TAG_FIELDS) {
    const value = tags[field];
    if (typeof value === "string" && value.trim()) cleaned[field] = value.trim().slice(0, 250);
  }
  if (Object.keys(cleaned).length === 0) throw new Error("Introduce al menos un campo de metadatos.");
  return cleaned;
}

async function runFfmpeg(args: string[], failureMessage: string): Promise<void> {
  let result: Deno.CommandOutput;
  try {
    result = await new Deno.Command("ffmpeg", { args, stdout: "piped", stderr: "piped" }).output();
  } catch (error) {
    throw new Error(`No se pudo ejecutar FFmpeg: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!result.success) {
    const detail = new TextDecoder().decode(result.stderr).trim().split(/\r?\n/).filter(Boolean).slice(-5).join(" ");
    throw new Error(detail || failureMessage);
  }
}

async function makeMetadataDirectory(downloadsDir: string, inputPath: string): Promise<{ path: string; relative: string }> {
  const relative = `${studioDirectoryForExtension(inputPath)}/Metadatos`;
  return { path: await ensureSafeDownloadDirectory(downloadsDir, relative), relative };
}

export async function writeMediaMetadata(
  downloadsDir: string,
  relativePaths: string[],
  tags: MediaTags,
): Promise<MetadataWriteResult[]> {
  if (!Array.isArray(relativePaths) || relativePaths.length === 0) throw new Error("Selecciona al menos un archivo.");
  if (relativePaths.length > 50) throw new Error("Puedes editar como máximo 50 archivos por lote.");
  const cleanedTags = cleanTags(tags);
  const results: MetadataWriteResult[] = [];

  for (const relativePath of [...new Set(relativePaths)]) {
    const inputPath = await resolveSafeExistingDownloadPath(downloadsDir, relativePath);
    if (!inputPath) throw new Error(`Ruta inválida: ${relativePath}`);
    const extension = extname(inputPath).toLowerCase();
    if (!EDITABLE_EXTENSIONS.has(extension)) throw new Error(`Formato no compatible con edición de metadatos: ${extension || relativePath}`);
    const stat = await Deno.stat(inputPath).catch(() => null);
    if (!stat?.isFile) throw new Error(`No se encontró el archivo: ${relativePath}`);

    const outputFolder = await makeMetadataDirectory(downloadsDir, inputPath);
    const output = outputName(inputPath, "metadatos");
    const outputPath = join(outputFolder.path, output);
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath, "-map", "0", "-map_metadata", "0", "-c", "copy"];
    for (const [key, value] of Object.entries(cleanedTags)) args.push("-metadata", `${key}=${value}`);
    if (extension === ".mp3") args.push("-id3v2_version", "3");
    args.push(outputPath);

    try {
      await runFfmpeg(args, `No se pudieron guardar los metadatos de ${relativePath}.`);
      const outputStat = await Deno.stat(outputPath).catch(() => null);
      if (!outputStat?.isFile || outputStat.size === 0) throw new Error("FFmpeg no generó un archivo de salida válido.");
      results.push({ input: relativePath, output: `${outputFolder.relative}/${output}`, outputSize: outputStat.size });
    } catch (error) {
      await Deno.remove(outputPath).catch(() => {});
      throw error;
    }
  }
  return results;
}

export async function attachAudioCover(
  downloadsDir: string,
  relativePath: string,
  coverPath: string,
): Promise<MetadataWriteResult> {
  const inputPath = await resolveSafeExistingDownloadPath(downloadsDir, relativePath);
  if (!inputPath) throw new Error("La ruta del audio no es válida.");
  const extension = extname(inputPath).toLowerCase();
  if (!COVER_AUDIO_EXTENSIONS.has(extension)) throw new Error("Adjuntar portada está disponible para MP3 y M4A.");
  const coverExtension = extname(coverPath).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(coverExtension)) {
    throw new Error("La portada debe ser JPG, PNG, WebP o BMP.");
  }
  const audioStat = await Deno.stat(inputPath).catch(() => null);
  const coverStat = await Deno.stat(coverPath).catch(() => null);
  if (!audioStat?.isFile || !coverStat?.isFile) throw new Error("No se encontró el audio o la imagen de portada.");
  if (coverStat.size > 15 * 1024 * 1024) throw new Error("La portada supera el límite de 15 MB.");

  const outputFolder = await makeMetadataDirectory(downloadsDir, inputPath);
  const output = outputName(inputPath, "con portada");
  const outputPath = join(outputFolder.path, output);
  const args = [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", inputPath, "-i", coverPath,
    "-map", "0:a", "-map", "1:v:0", "-map_metadata", "0",
    "-c:a", "copy", "-c:v", "mjpeg", "-disposition:v:0", "attached_pic",
    "-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)",
  ];
  if (extension === ".mp3") args.push("-id3v2_version", "3");
  args.push(outputPath);

  try {
    await runFfmpeg(args, "No se pudo adjuntar la portada a este archivo.");
    const outputStat = await Deno.stat(outputPath).catch(() => null);
    if (!outputStat?.isFile || outputStat.size === 0) throw new Error("FFmpeg no generó el archivo con portada.");
    return { input: relativePath, output: `${outputFolder.relative}/${output}`, outputSize: outputStat.size };
  } catch (error) {
    await Deno.remove(outputPath).catch(() => {});
    throw error;
  }
}
