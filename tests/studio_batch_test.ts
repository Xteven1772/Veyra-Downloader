import assert from "node:assert/strict";
import { createStudioOperationPlan, getStudioOutputExtension, isStudioOperation } from "../src/studio.ts";

Deno.test("Studio accepts only known operations", () => {
  assert.equal(isStudioOperation("to_flac"), true);
  assert.equal(isStudioOperation("compress_mp4"), true);
  assert.equal(isStudioOperation("delete_everything"), false);
  assert.equal(isStudioOperation(null), false);
});

Deno.test("Studio operation plan uses safe output and machine-readable FFmpeg progress", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-studio-batch-" });
  try {
    await Deno.mkdir(`${root}/input`, { recursive: true });
    await Deno.writeFile(`${root}/input/sample.wav`, new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]));
    const plan = await createStudioOperationPlan(root, "input/sample.wav", "to_flac");
    assert.equal(plan.operation, "to_flac");
    assert.ok(plan.output.startsWith("Estudio/Audio/"));
    assert.ok(plan.args.includes("-progress"));
    assert.ok(plan.args.includes("pipe:1"));
    assert.ok(plan.args.includes("-nostats"));
    assert.ok(plan.args.includes(plan.outputPath));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("Studio operation plan rejects paths outside the downloads directory", async () => {
  const root = await Deno.makeTempDir({ prefix: "neon-studio-safe-" });
  try {
    await assert.rejects(
      createStudioOperationPlan(root, "../../outside.wav", "to_flac"),
      /ruta|válida/i,
    );
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});


Deno.test("Studio exposes correlated video/GIF/audio conversion operations", () => {
  assert.equal(isStudioOperation("video_to_gif"), true);
  assert.equal(isStudioOperation("gif_to_mp4"), true);
  assert.equal(isStudioOperation("extract_mp3"), true);
  assert.equal(isStudioOperation("to_webm"), true);
  assert.equal(getStudioOutputExtension("video_to_gif"), "gif");
  assert.equal(getStudioOutputExtension("gif_to_mp4"), "mp4");
  assert.equal(getStudioOutputExtension("extract_mp3"), "mp3");
});

Deno.test("MP4 to GIF plan uses palettegen and GIF looping", async () => {
  const root = await Deno.makeTempDir({ prefix: "veyra-video-gif-" });
  try {
    await Deno.writeFile(`${root}/sample.mp4`, new Uint8Array([0, 0, 0, 0]));
    const plan = await createStudioOperationPlan(root, "sample.mp4", "video_to_gif");
    assert.ok(plan.args.includes("-filter_complex"));
    assert.ok(plan.args.some((arg) => arg.includes("palettegen") && arg.includes("paletteuse")));
    assert.ok(plan.args.includes("-loop"));
    assert.ok(plan.args.includes("0"));
    assert.equal(plan.output.toLowerCase().endsWith(".gif"), true);
  } finally { await Deno.remove(root, { recursive: true }); }
});

Deno.test("GIF to MP4 plan creates H.264 video without audio", async () => {
  const root = await Deno.makeTempDir({ prefix: "veyra-gif-video-" });
  try {
    await Deno.writeFile(`${root}/sample.gif`, new Uint8Array([0x47, 0x49, 0x46, 0x38]));
    const plan = await createStudioOperationPlan(root, "sample.gif", "gif_to_mp4");
    assert.ok(plan.args.includes("-ignore_loop"));
    assert.ok(plan.args.includes("libx264"));
    assert.ok(plan.args.includes("-an"));
    assert.equal(plan.output.toLowerCase().endsWith(".mp4"), true);
  } finally { await Deno.remove(root, { recursive: true }); }
});

Deno.test("MP4 to MP3 plan extracts audio instead of transcoding the video track", async () => {
  const root = await Deno.makeTempDir({ prefix: "veyra-video-mp3-" });
  try {
    await Deno.writeFile(`${root}/sample.mp4`, new Uint8Array([0, 0, 0, 0]));
    const plan = await createStudioOperationPlan(root, "sample.mp4", "extract_mp3");
    assert.ok(plan.args.includes("-vn"));
    assert.ok(plan.args.includes("libmp3lame"));
    assert.equal(plan.output.toLowerCase().endsWith(".mp3"), true);
  } finally { await Deno.remove(root, { recursive: true }); }
});
