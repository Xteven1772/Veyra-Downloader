/** Presets usados por GIF Studio. Las búsquedas se envían al backend local como texto fijo. */
export const GIPHY_CATEGORY_QUERIES = {
  anime: "anime",
  anime_reactions: "anime reaction",
  anime_memes: "anime meme",
  anime_characters: "anime character",
  anime_scenes: "anime scene",
  gaming: "gaming",
  gaming_reactions: "gaming reaction",
} as const;

export type GiphyCategory = keyof typeof GIPHY_CATEGORY_QUERIES;

export function resolveGiphyCategoryQuery(category: string): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(GIPHY_CATEGORY_QUERIES, category)) return undefined;
  return GIPHY_CATEGORY_QUERIES[category as GiphyCategory];
}
