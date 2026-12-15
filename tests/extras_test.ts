import assert from "node:assert/strict";
import {
  isImageHeavySite,
  isInstagramPostUrl,
  isTikTokPhotoUrl,
  isTikTokProfileUrl,
  isTikTokUrl,
  mediaFromContentType,
  parseFxTwitter,
  parseGalleryDlJson,
} from "../src/extras.ts";

Deno.test("platform URL classifiers recognize TikTok videos, photo posts, and profiles", () => {
  assert.equal(isTikTokUrl("https://www.tiktok.com/@creator/video/123"), true);
  assert.equal(isTikTokPhotoUrl("https://www.tiktok.com/@creator/photo/123"), true);
  assert.equal(isTikTokProfileUrl("https://www.tiktok.com/@creator"), true);
});

Deno.test("Instagram classifier accepts posts, TV posts, and reels", () => {
  assert.equal(isInstagramPostUrl("https://www.instagram.com/p/ABC/"), true);
  assert.equal(isInstagramPostUrl("https://www.instagram.com/tv/ABC/"), true);
  assert.equal(isInstagramPostUrl("https://www.instagram.com/reel/ABC/"), true);
  assert.equal(isInstagramPostUrl("https://www.instagram.com/reels/ABC/"), true);
});

Deno.test("image-heavy site classifier identifies carousel platforms", () => {
  assert.equal(isImageHeavySite("https://www.tiktok.com/@creator/photo/123"), true);
  assert.equal(isImageHeavySite("https://www.instagram.com/p/ABC/"), true);
  assert.equal(isImageHeavySite("https://x.com/user/status/123"), true);
  assert.equal(isImageHeavySite("https://example.com/file.mp4"), false);
});

Deno.test("gallery-dl JSON array parser extracts only URL messages and de-duplicates", () => {
  const payload = JSON.stringify([
    [2, null, { title: "gallery metadata" }],
    [3, "https://cdn.example/image.jpg", { extension: "jpg" }],
    [3, "https://cdn.example/video.mp4", { extension: "mp4" }],
    [3, "https://cdn.example/image.jpg", { extension: "jpg" }],
  ]);
  const items = parseGalleryDlJson(payload);
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, "image");
  assert.equal(items[1].kind, "video");
});

Deno.test("gallery-dl JSONL parser supports global jsonl output configuration", () => {
  const lines = [
    JSON.stringify([2, null, { title: "post" }]),
    JSON.stringify([3, "https://cdn.example/slide.webp", { extension: "webp" }]),
    JSON.stringify([3, "https://cdn.example/sound.mp3", { extension: "mp3" }]),
  ].join("\n");
  const items = parseGalleryDlJson(lines);
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, "image");
  assert.equal(items[1].kind, "audio");
});

Deno.test("generic binary CDN responses are classified only with a known media extension", () => {
  assert.equal(mediaFromContentType("application/octet-stream", "https://cdn.example/file.mp4")?.kind, "video");
  assert.equal(mediaFromContentType("application/octet-stream", "https://cdn.example/file.jpg")?.kind, "image");
  assert.equal(mediaFromContentType("text/html", "https://cdn.example/file.mp4"), null);
});

Deno.test("FxTwitter parser separates photo, video and mp4-backed GIF assets", () => {
  const result = parseFxTwitter({ tweet: { media: {
    photos: [{ url: "https://pbs.twimg.com/media/photo.jpg" }],
    videos: [{ url: "https://video.twimg.com/clip.mp4", type: "gif" }],
  } } }, "https://x.com/user/status/123");
  assert.equal(result?.items.length, 2);
  assert.equal(result?.items[0].kind, "image");
  assert.equal(result?.items[1].gif, true);
});


Deno.test("gallery-dl JSONL parser also accepts a single message line", () => {
  const line = JSON.stringify([3, "https://cdn.example/one.jpg", { extension: "jpg" }]);
  const items = parseGalleryDlJson(line);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "image");
});


Deno.test("FxTwitter leaves HLS/DASH manifests to yt-dlp instead of saving them as MP4", () => {
  const hls = parseFxTwitter({ tweet: { media: { videos: [{ url: "https://video.twimg.com/playlist/master.m3u8", type: "video" }] } } }, "https://x.com/user/status/124");
  const dash = parseFxTwitter({ tweet: { media: { videos: [{ url: "https://video.twimg.com/manifest.mpd", type: "video" }] } } }, "https://x.com/user/status/125");
  assert.equal(hls, null);
  assert.equal(dash, null);
});
