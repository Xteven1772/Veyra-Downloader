import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, resolveSafeDownloadPath, sanitizeRateLimit } from "../src/config.ts";
import { generateQrMatrix, renderQrSvg } from "../src/qr.ts";
import {
  extractFirstHttpUrl,
  formatProgressBar,
  parseAllowedIds,
} from "../src/telegram.ts";
import {
  buildYtDlpArgs,
  humanizeYtDlpError,
  isValidHttpUrl,
  parseFinalFileLine,
  parseProgressLine,
} from "../src/ytdlp.ts";
import { buildZipArchive, crc32 } from "../src/zip.ts";
import type { QueueJob } from "../src/types.ts";

function makeDummyJob(overrides: Partial<QueueJob> = {}): QueueJob {
  return {
    id: "job-1",
    url: "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
    title: "Test Track",
    options: {
      profile: "video_1080p60",
      resolutionCap: "1080p60",
      sponsorBlock: false,
      subtitles: false,
      splitChapters: false,
      embedMetadata: true,
      embedThumbnail: true,
      squareCover: true,
      organizeByArtist: false,
      useArchive: false,
    },
    status: "queued",
    phase: "En espera",
    progress: 0,
    speed: "—",
    eta: "—",
    totalSize: "—",
    createdAt: Date.now(),
    ...overrides,
  };
}

Deno.test("buildYtDlpArgs chooses the best format offered by each extractor automatically", () => {
  const args = buildYtDlpArgs(makeDummyJob(), DEFAULT_SETTINGS);
  const fIdx = args.indexOf("-f");
  assert.ok(fIdx !== -1);
  assert.equal(args[fIdx + 1], "bestvideo*+bestaudio/best");
  assert.ok(!args.some((arg) => /height<=|fps<=/.test(arg)));
  assert.ok(!args.includes("--merge-output-format"));
});

Deno.test("legacy 720p profile no longer imposes an artificial video quality cap", () => {
  const job = makeDummyJob({ options: { ...makeDummyJob().options, profile: "video_720p60", resolutionCap: "720p60" } });
  const args = buildYtDlpArgs(job, DEFAULT_SETTINGS);
  const fIdx = args.indexOf("-f");
  assert.equal(args[fIdx + 1], "bestvideo*+bestaudio/best");
  assert.ok(!args.some((arg) => /height<=720|fps<=60/.test(arg)));
});

Deno.test("buildYtDlpArgs builds FLAC lossless music profile with 1:1 square cover", () => {
  const job = makeDummyJob({
    options: {
      profile: "music_flac",
      resolutionCap: "1080p60",
      sponsorBlock: false,
      subtitles: false,
      splitChapters: false,
      embedMetadata: true,
      embedThumbnail: true,
      squareCover: true,
      organizeByArtist: true,
      useArchive: true,
    },
  });
  const args = buildYtDlpArgs(job, DEFAULT_SETTINGS);
  assert.ok(args.includes("-x"));
  assert.ok(args.includes("flac"));
  assert.ok(args.includes("--embed-thumbnail"));
  assert.ok(args.includes("--download-archive"));
  assert.ok(args.includes("--convert-thumbnails"));
  assert.ok(args.includes("jpg"));
  assert.ok(!args.includes("--ppa"));
});

Deno.test("parseProgressLine parses yt-dlp structured MATRIX progress", () => {
  const snap = parseProgressLine("MATRIX|downloading| 42.5%| 8.12MiB/s|00:07| 45.20MiB|NA");
  assert.ok(snap !== null);
  assert.equal(snap?.status, "downloading");
  assert.equal(snap?.progress, 42.5);
  assert.equal(snap?.speed, "8.12MiB/s");
  assert.equal(snap?.eta, "00:07");
  assert.equal(snap?.totalSize, "45.20MiB");
});

Deno.test("parseFinalFileLine keeps relative paths within downloadsDir", () => {
  const base = DEFAULT_SETTINGS.downloadsDir;
  const rel = parseFinalFileLine(`FINALFILE:${base}\\Artist\\Album\\song.mp3`, base);
  assert.equal(rel, "Artist/Album/song.mp3");
  const escaped = parseFinalFileLine("FINALFILE:C:\\Windows\\System32\\cmd.exe", base);
  assert.equal(escaped, null);
});

Deno.test("resolveSafeDownloadPath blocks path traversal", () => {
  const base = DEFAULT_SETTINGS.downloadsDir;
  assert.ok(resolveSafeDownloadPath(base, "track.mp3") !== null);
  assert.equal(resolveSafeDownloadPath(base, "../../secrets.txt"), null);
});

Deno.test("humanizeYtDlpError translates social network errors to Spanish", () => {
  const msg = humanizeYtDlpError("ERROR: [Instagram] Login required to view this reel");
  assert.ok(msg.toLowerCase().includes("cookies"));
  assert.ok(isValidHttpUrl("https://x.com/user/status/123"));
  assert.ok(!isValidHttpUrl("file:///C:/test.mp4"));
});

Deno.test("buildZipArchive produces valid PKZIP headers and CRC32", () => {
  const sampleA = new TextEncoder().encode("hola neon matrix");
  const sampleB = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const zip = buildZipArchive([
    { name: "Álbum/01 - Canción.mp3", data: sampleA },
    { name: "video_1080p.mp4", data: sampleB },
  ]);

  const view = new DataView(zip.buffer);
  // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // EOCD signature PK\x05\x06 at tail
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 2);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

Deno.test("renderQrSvg generates valid QR matrix with finder patterns", () => {
  const url = "http://192.168.1.50:8765";
  const { size, modules } = generateQrMatrix(url);
  assert.ok(size >= 21);
  // Top-left finder corners must be dark
  assert.equal(modules[0], 1);
  assert.equal(modules[6], 1);
  assert.equal(modules[6 * size], 1);
  assert.equal(modules[3 * size + 3], 1);

  const svg = renderQrSvg(url);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes("</svg>"));
});

Deno.test("Telegram helpers extract URLs, parse allowed IDs, and format progress bar", () => {
  assert.equal(
    extractFirstHttpUrl("Mira esta canción: https://music.youtube.com/watch?v=abc123!"),
    "https://music.youtube.com/watch?v=abc123",
  );
  assert.equal(extractFirstHttpUrl("hola sin enlace"), null);

  const ids = parseAllowedIds("12345, 67890; invalid -5");
  assert.equal(ids.has(12345), true);
  assert.equal(ids.has(67890), true);
  assert.equal(ids.has(-5), false);
  assert.equal(ids.size, 2);

  assert.equal(formatProgressBar(50), "▓▓▓▓▓░░░░░ 50%");
});

Deno.test("sanitizeRateLimit accepts yt-dlp limits and rejects command fragments", () => {
  assert.equal(sanitizeRateLimit("800k"), "800K");
  assert.equal(sanitizeRateLimit("2M"), "2M");
  assert.equal(sanitizeRateLimit(""), "");
  assert.equal(sanitizeRateLimit("2M --exec whoami"), "");
});

Deno.test("buildYtDlpArgs adds the configured global speed limit", () => {
  const args = buildYtDlpArgs(makeDummyJob(), { ...DEFAULT_SETTINGS, downloadRateLimit: "2M" });
  const idx = args.indexOf("--limit-rate");
  assert.ok(idx >= 0);
  assert.equal(args[idx + 1], "2M");
});

Deno.test("buildYtDlpArgs organiza descargas permanentes en Audio y Videos", () => {
  const videoArgs = buildYtDlpArgs(makeDummyJob(), { ...DEFAULT_SETTINGS, downloadsDir: "C:/Veyra/downloads" });
  const videoOutput = videoArgs[videoArgs.indexOf("-o") + 1];
  assert.ok(videoOutput.includes("Videos"));
  const audioJob = makeDummyJob({ options: {
    profile: "music_mp3", resolutionCap: "1080p60", sponsorBlock: false, subtitles: false,
    splitChapters: false, embedMetadata: true, embedThumbnail: true, squareCover: true,
    organizeByArtist: false, useArchive: false,
  } });
  const audioArgs = buildYtDlpArgs(audioJob, { ...DEFAULT_SETTINGS, downloadsDir: "C:/Veyra/downloads" });
  const audioOutput = audioArgs[audioArgs.indexOf("-o") + 1];
  assert.ok(audioOutput.includes("Audio"));
});
