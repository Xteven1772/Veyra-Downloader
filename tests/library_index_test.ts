import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { updateLibraryAnnotations, readLibraryIndex } from "../src/libraryIndex.ts";

Deno.test("library index guarda y recupera etiquetas, colección y notas", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-library-test-" });
  const data = `${root}/data`;
  const downloads = `${root}/downloads`;
  await Deno.mkdir(downloads, { recursive: true });
  await Deno.writeTextFile(`${downloads}/track.mp3`, "fixture");
  try {
    const count = await updateLibraryAnnotations(data, downloads, ["track.mp3"], {
      tags: ["anime", "ost", "anime"], collection: "Soundtracks", notes: "Tema de prueba",
    });
    assertEquals(count, 1);
    const index = await readLibraryIndex(data);
    assertEquals(index["track.mp3"].tags, ["anime", "ost"]);
    assertEquals(index["track.mp3"].collection, "Soundtracks");
    assertEquals(index["track.mp3"].notes, "Tema de prueba");
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("library index rechaza rutas fuera de Descargas", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-library-path-test-" });
  const downloads = `${root}/downloads`;
  await Deno.mkdir(downloads, { recursive: true });
  try {
    await assertRejects(() => updateLibraryAnnotations(`${root}/data`, downloads, ["../secret.txt"], {
      tags: ["x"], collection: "", notes: "",
    }));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
