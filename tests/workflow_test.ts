import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { validateStudioWorkflow } from "../src/studio.ts";

Deno.test("workflow acepta una cadena de vídeo compatible", () => {
  assertEquals(validateStudioWorkflow(".mov", ["to_mp4", "compress_mp4"]), null);
});

Deno.test("workflow acepta audio normalizado y convertido a OPUS", () => {
  assertEquals(validateStudioWorkflow("flac", ["normalize_mp3", "to_opus"]), null);
});

Deno.test("workflow acepta miniatura JPG convertida a WebP", () => {
  assertEquals(validateStudioWorkflow("mp4", ["thumbnail", "to_webp"]), null);
});

Deno.test("workflow rechaza una operación incompatible", () => {
  const error = validateStudioWorkflow("png", ["to_mp4", "compress_mp4"]);
  assertEquals(error?.includes("paso 1"), true);
});

Deno.test("workflow exige entre dos y cuatro pasos", () => {
  assertEquals(validateStudioWorkflow("mp4", ["to_mp4"]), "Un workflow debe tener entre 2 y 4 pasos.");
});
