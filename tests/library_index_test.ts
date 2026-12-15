import assert from "node:assert/strict";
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
    assert.equal(count, 1);
    const index = await readLibraryIndex(data);
    assert.deepEqual(index["track.mp3"].tags, ["anime", "ost"]);
    assert.equal(index["track.mp3"].collection, "Soundtracks");
    assert.equal(index["track.mp3"].notes, "Tema de prueba");
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("library index rechaza rutas fuera de Descargas", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-library-path-test-" });
  const downloads = `${root}/downloads`;
  await Deno.mkdir(downloads, { recursive: true });
  try {
    await assert.rejects(() => updateLibraryAnnotations(`${root}/data`, downloads, ["../secret.txt"], {
      tags: ["x"], collection: "", notes: "",
    }));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
