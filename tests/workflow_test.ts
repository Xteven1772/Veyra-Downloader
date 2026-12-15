import assert from "node:assert/strict";
import { validateStudioWorkflow } from "../src/studio.ts";

Deno.test("workflow acepta una cadena de vídeo compatible", () => {
  assert.equal(validateStudioWorkflow(".mov", ["to_mp4", "compress_mp4"]), null);
});

Deno.test("workflow acepta audio normalizado y convertido a OPUS", () => {
  assert.equal(validateStudioWorkflow("flac", ["normalize_mp3", "to_opus"]), null);
});

Deno.test("workflow acepta miniatura JPG convertida a WebP", () => {
  assert.equal(validateStudioWorkflow("mp4", ["thumbnail", "to_webp"]), null);
});

Deno.test("workflow rechaza una operación incompatible", () => {
  const error = validateStudioWorkflow("png", ["to_mp4", "compress_mp4"]);
  assert.equal(error?.includes("paso 1"), true);
});

Deno.test("workflow exige entre dos y cuatro pasos", () => {
  assert.equal(validateStudioWorkflow("mp4", ["to_mp4"]), "Un workflow debe tener entre 2 y 4 pasos.");
});


Deno.test("workflow acepta convertir MP4 a GIF y de vuelta a MP4", () => {
  assert.equal(validateStudioWorkflow("mp4", ["video_to_gif", "gif_to_mp4"]), null);
});

Deno.test("workflow acepta extraer audio MP3 de un vídeo tras una conversión a MP4", () => {
  assert.equal(validateStudioWorkflow("mov", ["to_mp4", "extract_mp3"]), null);
});
