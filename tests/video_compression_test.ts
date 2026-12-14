import {
  buildCompressionPassArgs,
  buildCompressionPlan,
  buildCrfCompressionArgs,
  normalizeCompressionOptions,
  parseFfmpegProgressBlock,
} from "../src/videoCompression.ts";

Deno.test("Telegram compression plan stays below target with a conservative bitrate", () => {
  const plan = buildCompressionPlan(300, true, { profile: "telegram", targetSizeMb: 48 });
  if (!plan.twoPass) throw new Error("Telegram profile must use two-pass encoding.");
  if (plan.targetBytes !== 48_000_000) throw new Error("Expected decimal MB target.");
  if (!plan.videoBitrateKbps || plan.videoBitrateKbps < 100) throw new Error("Video bitrate must be usable.");
  if (plan.audioBitrateKbps > 128) throw new Error("Audio bitrate exceeds the Telegram profile cap.");
});

Deno.test("Telegram compression plan rejects durations that cannot fit the selected size", () => {
  let rejected = false;
  try {
    buildCompressionPlan(36_000, true, { profile: "telegram", targetSizeMb: 8 });
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("An impractical target should be rejected rather than generating an unusable file.");
});

Deno.test("Compression options clamp target size and validate profile", () => {
  const options = normalizeCompressionOptions({ profile: "telegram", targetSizeMb: 80, maxHeight: 1080 });
  if (options.targetSizeMb !== 48) throw new Error("Target size should clamp to 48 MB.");
  if (options.maxHeight !== 1080) throw new Error("Expected maxHeight to be preserved.");
  const fallback = normalizeCompressionOptions({ profile: "unknown" as never });
  if (fallback.profile !== "balanced") throw new Error("Unknown profiles should fall back to balanced.");
});

Deno.test("Two-pass encoder produces first and second pass arguments", () => {
  const plan = buildCompressionPlan(240, true, { profile: "telegram", targetSizeMb: 48 });
  const first = buildCompressionPassArgs("input.mkv", "output.mp4", "passlog", plan, 1, "NUL");
  const second = buildCompressionPassArgs("input.mkv", "output.mp4", "passlog", plan, 2, "NUL");
  if (!first.includes("1") || !first.includes("NUL") || !first.includes("-passlogfile")) {
    throw new Error("First pass arguments are incomplete.");
  }
  if (!second.includes("2") || !second.includes("output.mp4") || !second.includes("+faststart")) {
    throw new Error("Second pass arguments are incomplete.");
  }
});

Deno.test("CRF profiles use a single-pass H.264 encode", () => {
  const plan = buildCompressionPlan(180, true, { profile: "balanced" });
  const args = buildCrfCompressionArgs("input.mov", "output.mp4", plan);
  if (plan.twoPass || !args.includes("libx264") || !args.includes("-crf")) {
    throw new Error("Balanced profile should use a single-pass CRF encode.");
  }
});

Deno.test("FFmpeg progress parser reads output time, speed, size and completion", () => {
  const parsed = parseFfmpegProgressBlock("out_time_us=3000000\nspeed=1.25x\ntotal_size=123456\nprogress=continue");
  if (parsed.outTimeSeconds !== 3) throw new Error("Unexpected output time.");
  if (parsed.speed !== "1.25x") throw new Error("Unexpected speed.");
  if (parsed.totalBytes !== 123456) throw new Error("Unexpected output size.");
  if (parsed.ended) throw new Error("The block should not be marked completed.");
  const end = parseFfmpegProgressBlock("out_time_us=10000000\nprogress=end");
  if (!end.ended) throw new Error("Final progress block should be marked completed.");
});

Deno.test("Video compression applies the selected maximum height", () => {
  const plan = buildCompressionPlan(180, true, { profile: "balanced", maxHeight: 720 });
  const args = buildCrfCompressionArgs("input.mov", "output.mp4", plan);
  const filterIndex = args.indexOf("-vf");
  if (filterIndex < 0 || !args[filterIndex + 1].includes("720")) {
    throw new Error("Expected a scale filter that caps output height at 720p.");
  }
});

Deno.test("Telegram bitrate calculation reserves space for audio and container overhead", () => {
  const duration = 600;
  const plan = buildCompressionPlan(duration, true, { profile: "telegram", targetSizeMb: 24 });
  const estimatedBytes = ((plan.videoBitrateKbps! + plan.audioBitrateKbps + 16) * 1000 * duration) / 8;
  if (estimatedBytes > 24_000_000 * 0.86) {
    throw new Error("Calculated bitrate should preserve a conservative size margin.");
  }
});
