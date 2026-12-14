import { join } from "node:path";
import { resolveSafeExistingDownloadPath } from "./config.ts";

export interface LibraryAnnotation {
  tags: string[];
  collection: string;
  notes: string;
  updatedAt: number;
}

type LibraryIndex = Record<string, LibraryAnnotation>;

const INDEX_FILE = "library-index.json";
let mutationQueue: Promise<void> = Promise.resolve();

function withIndexMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutationQueue.then(operation, operation);
  mutationQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function readLibraryIndex(dataDir: string): Promise<LibraryIndex> {
  try {
    const parsed = JSON.parse(await Deno.readTextFile(join(dataDir, INDEX_FILE))) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: LibraryIndex = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const item = value as Partial<LibraryAnnotation>;
      clean[key] = {
        tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 20) : [],
        collection: typeof item.collection === "string" ? item.collection.slice(0, 60) : "",
        notes: typeof item.notes === "string" ? item.notes.slice(0, 500) : "",
        updatedAt: Number(item.updatedAt) || 0,
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export async function writeLibraryIndex(dataDir: string, index: LibraryIndex): Promise<void> {
  await Deno.mkdir(dataDir, { recursive: true });
  const path = join(dataDir, INDEX_FILE);
  const temp = `${path}.tmp`;
  await Deno.writeTextFile(temp, JSON.stringify(index, null, 2));
  try {
    await Deno.rename(temp, path);
  } catch (error) {
    // Windows may not replace an existing destination with rename(); retry after removal.
    if (!(error instanceof Deno.errors.AlreadyExists) && !(error instanceof Deno.errors.PermissionDenied)) throw error;
    await Deno.remove(path).catch(() => {});
    await Deno.rename(temp, path);
  }
  if (Deno.build.os !== "windows") await Deno.chmod(path, 0o600).catch(() => {});
}

export async function updateLibraryAnnotations(
  dataDir: string,
  downloadsDir: string,
  files: string[],
  input: { tags: string[]; collection: string; notes: string },
): Promise<number> {
  return await withIndexMutation(async () => {
    if (files.length < 1 || files.length > 100) throw new Error("Selecciona entre 1 y 100 archivos.");
    const index = await readLibraryIndex(dataDir);
    const validated: string[] = [];
    for (const file of files) {
      const safe = await resolveSafeExistingDownloadPath(downloadsDir, file);
      if (!safe) throw new Error(`Ruta no válida: ${file}`);
      const stat = await Deno.stat(safe).catch(() => null);
      if (!stat?.isFile) throw new Error(`No se encontró el archivo: ${file}`);
      validated.push(file.replaceAll("\\", "/"));
    }
    const tags = [...new Set(input.tags.map((tag) => tag.trim().slice(0, 32)).filter(Boolean))].slice(0, 20);
    const annotation: LibraryAnnotation = {
      tags,
      collection: input.collection.trim().slice(0, 60),
      notes: input.notes.trim().slice(0, 500),
      updatedAt: Date.now(),
    };
    for (const file of validated) {
      if (!annotation.tags.length && !annotation.collection && !annotation.notes) delete index[file];
      else index[file] = annotation;
    }
    await writeLibraryIndex(dataDir, index);
    return validated.length;
  });
}

export async function removeLibraryAnnotation(dataDir: string, relativePath: string): Promise<void> {
  await withIndexMutation(async () => {
    const index = await readLibraryIndex(dataDir);
    if (!(relativePath in index)) return;
    delete index[relativePath];
    await writeLibraryIndex(dataDir, index);
  });
}
