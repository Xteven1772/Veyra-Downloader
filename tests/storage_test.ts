import assert from "node:assert/strict";
import { categoryForExtension, categoryForProfile, studioDirectoryForExtension } from "../src/storage.ts";

Deno.test("Veyra clasifica las descargas por tipo de medio", () => {
  assert.equal(categoryForProfile("music_mp3"), "Audio");
  assert.equal(categoryForProfile("video_1080p60"), "Videos");
  assert.equal(categoryForExtension("cover.webp"), "Imagenes");
  assert.equal(categoryForExtension("track.flac"), "Audio");
  assert.equal(categoryForExtension("clip.mkv"), "Videos");
});

Deno.test("Veyra coloca las salidas de edición bajo Estudio por categoría", () => {
  assert.equal(studioDirectoryForExtension("track.mp3"), "Estudio/Audio");
  assert.equal(studioDirectoryForExtension("clip.mp4"), "Estudio/Videos");
  assert.equal(studioDirectoryForExtension("cover.png"), "Estudio/Imagenes");
});
