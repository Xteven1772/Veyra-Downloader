import { assertEquals } from "jsr:@std/assert@1";
import { categoryForExtension, categoryForProfile, studioDirectoryForExtension } from "../src/storage.ts";

Deno.test("Veyra clasifica las descargas por tipo de medio", () => {
  assertEquals(categoryForProfile("music_mp3"), "Audio");
  assertEquals(categoryForProfile("video_1080p60"), "Videos");
  assertEquals(categoryForExtension("cover.webp"), "Imagenes");
  assertEquals(categoryForExtension("track.flac"), "Audio");
  assertEquals(categoryForExtension("clip.mkv"), "Videos");
});

Deno.test("Veyra coloca las salidas de edición bajo Estudio por categoría", () => {
  assertEquals(studioDirectoryForExtension("track.mp3"), "Estudio/Audio");
  assertEquals(studioDirectoryForExtension("clip.mp4"), "Estudio/Videos");
  assertEquals(studioDirectoryForExtension("cover.png"), "Estudio/Imagenes");
});
