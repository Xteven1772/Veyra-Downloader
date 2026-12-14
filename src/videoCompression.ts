/** Utilities for the local Video Compression Engine. Pure helpers are unit tested. */
export type VideoCompressionProfile = "quality" | "balanced" | "small" | "telegram";

export interface VideoCompressionOptions {
  profile: VideoCompressionProfile;
  /** Decimal megabytes (1 MB = 1,000,000 bytes). Used by the Telegram target profile. */
  targetSizeMb?: number;
  maxHeight?: 360 | 480 | 720 | 1080 | 1440 | 2160;
}

export interface CompressionPlan {
  profile: VideoCompressionProfile;
  twoPass: boolean;
  crf?: number;
  preset: string;
  audioBitrateKbps: number;
  videoBitrateKbps?: number;
  targetBytes?: number;
  maxHeight?: number;
}

const PROFILE_DEFAULTS: Record<Exclude<VideoCompressionProfile, "telegram">, Omit<CompressionPlan, "profile" | "twoPass" | "targetBytes" | "maxHeight">> = {
  quality: { crf: 22, preset: "slow", audioBitrateKbps: 192 },
  balanced: { crf: 26, preset: "medium", audioBitrateKbps: 160 },
  small: { crf: 30, preset: "veryfast", audioBitrateKbps: 128 },
};

export function normalizeCompressionOptions(input: Partial<VideoCompressionOptions> = {}): VideoCompressionOptions {
  const allowedProfiles: VideoCompressionProfile[] = ["quality", "balanced", "small", "telegram"];
  const profile = allowedProfiles.includes(input.profile as VideoCompressionProfile)
    ? input.profile as VideoCompressionProfile
    : "balanced";
  const allowedHeights = [360, 480, 720, 1080, 1440, 2160] as const;
  const maxHeight = allowedHeights.includes(input.maxHeight as typeof allowedHeights[number])
    ? input.maxHeight as typeof allowedHeights[number]
    : undefined;
  const targetSizeMb = Number.isFinite(input.targetSizeMb)
    ? Math.max(8, Math.min(48, Math.round(input.targetSizeMb!)))
    : 48;
  return { profile, targetSizeMb, ...(maxHeight ? { maxHeight } : {}) };
}

/** Calculates conservative average bitrates for a two-pass target-size encode. */
export function buildCompressionPlan(
  durationSeconds: number,
  hasAudio: boolean,
  input: Partial<VideoCompressionOptions> = {},
): CompressionPlan {
  const options = normalizeCompressionOptions(input);
  if (options.profile !== "telegram") {
    return {
      profile: options.profile,
      twoPass: false,
      ...PROFILE_DEFAULTS[options.profile],
      ...(options.maxHeight ? { maxHeight: options.maxHeight } : {}),
    };
  }

  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("No se pudo determinar la duración del vídeo para calcular el tamaño objetivo.");
  }

  const targetBytes = (options.targetSizeMb ?? 48) * 1_000_000;
  // Reserve 15% for muxing variance, bitrate spikes and container overhead.
  const conservativeTotalKbps = Math.floor((targetBytes * 8 * 0.85) / durationSeconds / 1000);
  const audioBitrateKbps = hasAudio ? Math.min(128, Math.max(64, Math.floor(conservativeTotalKbps * 0.12))) : 0;
  const videoBitrateKbps = conservativeTotalKbps - audioBitrateKbps - 16;
  if (videoBitrateKbps < 100) {
    throw new Error("El vídeo es demasiado largo para el tamaño elegido. Aumenta el límite o divide el vídeo en partes.");
  }

  return {
    profile: "telegram",
    twoPass: true,
    preset: "veryfast",
    audioBitrateKbps,
    videoBitrateKbps,
    targetBytes,
    ...(options.maxHeight ? { maxHeight: options.maxHeight } : {}),
  };
}

export function buildCompressionPassArgs(
  inputPath: string,
  outputPath: string,
  passLogPath: string,
  plan: CompressionPlan,
  pass: 1 | 2,
  nullOutput: string,
): string[] {
  const args = ["-hide_banner", "-y", "-loglevel", "error", "-i", inputPath, "-map", "0:v:0"];
  if (plan.maxHeight) {
    args.push("-vf", `scale=-2:min(ih\\,${plan.maxHeight})`);
  }
  args.push(
    "-c:v", "libx264",
    "-preset", plan.preset,
    "-b:v", `${plan.videoBitrateKbps}k`,
    "-pass", String(pass),
    "-passlogfile", passLogPath,
    "-progress", "pipe:1",
    "-nostats",
  );
  if (pass === 1) {
    args.push("-an", "-sn", "-dn", "-f", "null", nullOutput);
  } else {
    args.push("-map", "0:a?", "-map_metadata", "0", "-sn", "-dn");
    if (plan.audioBitrateKbps > 0) {
      args.push("-c:a", "aac", "-b:a", `${plan.audioBitrateKbps}k`);
    } else {
      args.push("-an");
    }
    args.push("-pix_fmt", "yuv420p", "-movflags", "+faststart", outputPath);
  }
  return args;
}

export function buildCrfCompressionArgs(
  inputPath: string,
  outputPath: string,
  plan: CompressionPlan,
): string[] {
  const args = [
    "-hide_banner", "-y", "-loglevel", "error", "-i", inputPath,
    "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0", "-sn", "-dn",
  ];
  if (plan.maxHeight) args.push("-vf", `scale=-2:min(ih\\,${plan.maxHeight})`);
  args.push(
    "-c:v", "libx264", "-preset", plan.preset, "-crf", String(plan.crf),
    "-c:a", "aac", "-b:a", `${plan.audioBitrateKbps}k`,
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats", outputPath,
  );
  return args;
}

export function parseFfmpegProgressBlock(block: string): { outTimeSeconds?: number; speed?: string; totalBytes?: number; ended: boolean } {
  const values = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx > 0) values.set(line.slice(0, idx), line.slice(idx + 1).trim());
  }
  const microsRaw = values.get("out_time_us") ?? values.get("out_time_ms");
  const micros = microsRaw ? Number(microsRaw) : NaN;
  const size = Number(values.get("total_size"));
  return {
    ...(Number.isFinite(micros) && micros >= 0 ? { outTimeSeconds: micros / 1_000_000 } : {}),
    ...(values.get("speed") ? { speed: values.get("speed") } : {}),
    ...(Number.isFinite(size) && size >= 0 ? { totalBytes: size } : {}),
    ended: values.get("progress") === "end",
  };
}
