import assert from "node:assert/strict";
import { GIPHY_CATEGORY_QUERIES, resolveGiphyCategoryQuery } from "../src/giphyCategories.ts";
import { GIF_QUERIES } from "../src/extras.ts";

Deno.test("GIF Studio prioritizes anime and exposes anime-focused presets", () => {
  assert.equal(GIPHY_CATEGORY_QUERIES.anime, "anime");
  assert.equal(resolveGiphyCategoryQuery("anime_reactions"), "anime reaction");
  assert.equal(resolveGiphyCategoryQuery("anime_memes"), "anime meme");
  assert.equal(resolveGiphyCategoryQuery("anime_characters"), "anime character");
  assert.equal(resolveGiphyCategoryQuery("anime_scenes"), "anime scene");
});

Deno.test("GIF Studio includes gaming presets and rejects unknown categories", () => {
  assert.equal(resolveGiphyCategoryQuery("gaming"), "gaming");
  assert.equal(resolveGiphyCategoryQuery("gaming_reactions"), "gaming reaction");
  assert.equal(resolveGiphyCategoryQuery("../../settings"), undefined);
  assert.equal(resolveGiphyCategoryQuery("unknown"), undefined);
});

Deno.test("Telegram loading GIFs favor Uma Musume while keeping general anime", () => {
  const queries = GIF_QUERIES.loading;
  assert.equal(queries.length, 5);
  assert.equal(queries.filter((query) => query.toLowerCase().includes("uma musume")).length, 3);
  assert.equal(queries.filter((query) => query.toLowerCase().includes("anime")).length, 2);
});
