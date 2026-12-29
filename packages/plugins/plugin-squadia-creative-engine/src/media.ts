import { existsSync } from "node:fs";
import path from "node:path";
import { CreativeError, errorMessageOf } from "./errors.js";
import { runProcess, type ProcessResult } from "./process-runner.js";
import type { ComponentManager, ResolveBinaryResult } from "./components.js";

export interface MediaStreamInfo {
  index: number;
  codecType: "video" | "audio" | "subtitle" | "data" | "unknown";
  codecName: string;
  width: number | null;
  height: number | null;
  fps: number | null;
  sampleRate: number | null;
  channels: number | null;
  bitRate: number | null;
  durationSeconds: number | null;
  language: string | null;
}

export interface MediaProbe {
  formatName: string;
  durationSeconds: number | null;
  bitRate: number | null;
  sizeBytes: number | null;
  streams: MediaStreamInfo[];
  video: MediaStreamInfo | null;
  audio: MediaStreamInfo | null;
  probedWith: "ffprobe" | "ffmpeg";
  raw?: unknown;
}

export interface FfmpegCapabilities {
  path: string;
  version: string | null;
  encoders: Set<string>;
  filters: Set<string>;
}

const capabilityCache = new Map<string, Promise<FfmpegCapabilities>>();

export async function getFfmpegCapabilities(binaryPath: string, signal?: AbortSignal): Promise<FfmpegCapabilities> {
  const cached = capabilityCache.get(binaryPath);
  if (cached) return cached;
  const promise = (async () => {
    const [encodersResult, filtersResult, versionResult] = await Promise.all([
      runProcess(binaryPath, ["-hide_banner", "-encoders"], { timeoutMs: 15_000, signal, maxOutputBytes: 1024 * 1024 }),
      runProcess(binaryPath, ["-hide_banner", "-filters"], { timeoutMs: 15_000, signal, maxOutputBytes: 2 * 1024 * 1024 }),
      runProcess(binaryPath, ["-hide_banner", "-version"], { timeoutMs: 10_000, signal, maxOutputBytes: 16 * 1024 }),
    ]);
    const parseSet = (text: string): Set<string> => {
      const set = new Set<string>();
      for (const line of text.split(/\r?\n/)) {
        const match = /^\s*[A-Z.]{2,8}\s+([A-Za-z0-9_.,-]+)\s/.exec(line);
        if (!match) continue;
        for (const token of match[1]!.split(",")) {
          if (token) set.add(token);
        }
      }
      return set;
    };
    return {
      path: binaryPath,
      version: versionResult.stdout.split(/\r?\n/)[0]?.trim() ?? null,
      encoders: parseSet(encodersResult.stdout),
      filters: parseSet(filtersResult.stdout),
    };
  })();
  capabilityCache.set(binaryPath, promise);
  try {
    return await promise;
  } catch (err) {
    capabilityCache.delete(binaryPath);
    throw err;
  }
}

export async function resolveFfmpeg(
  components: ComponentManager,
  options: { signal?: AbortSignal; allowDownload?: boolean } = {},
): Promise<ResolveBinaryResult> {
  return components.ensureBinary("ffmpeg", {
    signal: options.signal,
    allowDownload: options.allowDownload,
    onProgress: undefined,
  });
}

export interface RunFfmpegOptions {
  cwd: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgressSeconds?: (seconds: number) => void;
  onStderr?: (chunk: string) => void;
}

export async function runFfmpeg(
  components: ComponentManager,
  args: string[],
  options: RunFfmpegOptions,
): Promise<{ result: ProcessResult; ffmpegPath: string }> {
  const binary = await resolveFfmpeg(components, { signal: options.signal });
  let stdoutBuffer = "";
  const handleStdout = (chunk: string) => {
    if (!options.onProgressSeconds) return;
    stdoutBuffer += chunk;
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      const match = /^(out_time_us|out_time_ms|out_time)=(.+)$/.exec(line.trim());
      if (!match) {
        const secMatch = /^out_time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line.trim());
        if (secMatch) {
          const secs = Number(secMatch[1]) * 3600 + Number(secMatch[2]) * 60 + Number(secMatch[3]);
          if (Number.isFinite(secs)) options.onProgressSeconds(secs);
        }
        continue;
      }
      if (match[1] === "out_time") {
        const hms = /^(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(match[2]!.trim());
        if (hms) {
          options.onProgressSeconds(Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]));
        }
      } else {
        const value = Number(match[2]);
        if (Number.isFinite(value) && value > 0) options.onProgressSeconds(value / 1_000_000);
      }
    }
  };
  const result = await runProcess(binary.path, args, {
    cwd: options.cwd,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
    maxOutputBytes: 512 * 1024,
    onStdout: options.onProgressSeconds ? handleStdout : undefined,
    onStderr: options.onStderr,
  });
  if (result.aborted) {
    throw new CreativeError("job_canceled", "Execução do FFmpeg cancelada");
  }
  if (result.timedOut) {
    throw new CreativeError("job_timeout", "FFmpeg excedeu o tempo limite");
  }
  if (result.exitCode !== 0) {
    throw new CreativeError(
      "ffmpeg_failed",
      `FFmpeg falhou (código ${result.exitCode}): ${result.stderr.trim().slice(-700)}`,
      { exitCode: result.exitCode, args: args.map((a) => (a.length > 8000 ? `${a.slice(0, 8000)}…` : a)) },
    );
  }
  return { result, ffmpegPath: binary.path };
}

function parseRate(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const [num, den] = value.split("/");
  const n = Number(num);
  const d = den === undefined ? 1 : Number(den);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  return n / d;
}

function num(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function probeMedia(
  filePath: string,
  components: ComponentManager,
  options: { signal?: AbortSignal; allowDownload?: boolean } = {},
): Promise<MediaProbe> {
  const ffmpeg = await resolveFfmpeg(components, options);
  const ffprobe = await components.resolveBinary("ffprobe");
  if (ffprobe) {
    const result = await runProcess(
      ffprobe.path,
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath],
      { timeoutMs: 30_000, signal: options.signal },
    );
    if (result.exitCode === 0) {
      try {
        const json = JSON.parse(result.stdout) as {
          format?: Record<string, unknown>;
          streams?: Array<Record<string, unknown>>;
        };
        const streams: MediaStreamInfo[] = (json.streams ?? []).map((stream, index) => {
          const codecTypeRaw = String(stream.codec_type ?? "unknown");
          const codecType = (["video", "audio", "subtitle", "data"].includes(codecTypeRaw)
            ? codecTypeRaw
            : "unknown") as MediaStreamInfo["codecType"];
          return {
            index: typeof stream.index === "number" ? stream.index : index,
            codecType,
            codecName: String(stream.codec_name ?? "unknown"),
            width: num(stream.width),
            height: num(stream.height),
            fps: parseRate(stream.avg_frame_rate) ?? parseRate(stream.r_frame_rate),
            sampleRate: num(stream.sample_rate),
            channels: num(stream.channels),
            bitRate: num(stream.bit_rate),
            durationSeconds: num(stream.duration),
            language: typeof stream.tags === "object" && stream.tags
              ? (stream.tags as Record<string, unknown>).language as string ?? null
              : null,
          };
        });
        const format = json.format ?? {};
        return {
          formatName: String(format.format_name ?? "unknown"),
          durationSeconds: num(format.duration),
          bitRate: num(format.bit_rate),
          sizeBytes: num(format.size),
          streams,
          video: streams.find((s) => s.codecType === "video") ?? null,
          audio: streams.find((s) => s.codecType === "audio") ?? null,
          probedWith: "ffprobe",
          raw: json,
        };
      } catch {
        // fall through to ffmpeg parsing
      }
    }
  }
  return probeWithFfmpeg(ffmpeg.path, filePath, options.signal);
}

async function probeWithFfmpeg(ffmpegPath: string, filePath: string, signal?: AbortSignal): Promise<MediaProbe> {
  const result = await runProcess(ffmpegPath, ["-hide_banner", "-i", filePath], {
    timeoutMs: 30_000,
    signal,
  });
  const text = `${result.stdout}\n${result.stderr}`;
  const streams: MediaStreamInfo[] = [];
  let formatName = "unknown";
  let durationSeconds: number | null = null;
  let bitRate: number | null = null;
  const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (durationMatch) {
    durationSeconds = Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3]);
  }
  const brMatch = /bitrate:\s*(\d+)\s*kb\/s/.exec(text);
  if (brMatch) bitRate = Number(brMatch[1]) * 1000;
  const inputMatch = /Input #0,\s*([^,\s]+)/.exec(text);
  if (inputMatch) formatName = inputMatch[1]!;
  let index = 0;
  for (const line of text.split(/\r?\n/)) {
    const streamMatch = /Stream #\d+:\d+.*?:\s*(Video|Audio|Subtitle|Data):\s*([A-Za-z0-9_]+)/.exec(line);
    if (!streamMatch) continue;
    const kind = streamMatch[1]!.toLowerCase() as MediaStreamInfo["codecType"];
    const codecName = streamMatch[2]!;
    let width: number | null = null;
    let height: number | null = null;
    let fps: number | null = null;
    let sampleRate: number | null = null;
    let channels: number | null = null;
    if (kind === "video") {
      const size = /[, ](\d{2,5})x(\d{2,5})[, ]/.exec(line);
      if (size) {
        width = Number(size[1]);
        height = Number(size[2]);
      }
      const fpsMatch = /([\d.]+)\s*fps/.exec(line);
      if (fpsMatch) fps = Number(fpsMatch[1]);
    }
    if (kind === "audio") {
      const hz = /(\d{3,6})\s*Hz/.exec(line);
      if (hz) sampleRate = Number(hz[1]);
      if (/\bstereo\b/.test(line)) channels = 2;
      else if (/\bmono\b/.test(line)) channels = 1;
      else if (/\b5\.1\b/.test(line)) channels = 6;
    }
    streams.push({
      index: index++,
      codecType: kind,
      codecName,
      width,
      height,
      fps,
      sampleRate,
      channels,
      bitRate: null,
      durationSeconds,
      language: null,
    });
  }
  return {
    formatName,
    durationSeconds,
    bitRate,
    sizeBytes: null,
    streams,
    video: streams.find((s) => s.codecType === "video") ?? null,
    audio: streams.find((s) => s.codecType === "audio") ?? null,
    probedWith: "ffmpeg",
  };
}

export type VideoCodecPreference = "auto" | "h264" | "hevc" | "vp9" | "av1";

export interface SelectedEncoder {
  videoEncoder: string;
  videoCodecName: "h264" | "hevc" | "vp9" | "av1" | "mpeg4";
  audioEncoder: string;
  audioCodecName: "aac" | "mp3" | "opus" | "vorbis" | "pcm_s16le";
  hardwareAccelerated: boolean;
  qualityArgs: string[];
}

export function hardwareEncoderRuntimeAvailable(candidate: string, platform: NodeJS.Platform = process.platform): boolean {
  if (candidate === "h264_videotoolbox" || candidate === "hevc_videotoolbox") {
    return platform === "darwin";
  }
  if (candidate.includes("nvenc")) {
    if (platform === "linux") {
      return existsSync("/dev/nvidia0") || existsSync("/proc/driver/nvidia/version");
    }
    if (platform === "win32") {
      const root = process.env.SystemRoot ?? "C:\\Windows";
      return existsSync(path.join(root, "System32", "nvcuda.dll"));
    }
    return false;
  }
  if (candidate.includes("amf")) {
    if (platform === "win32") {
      const root = process.env.SystemRoot ?? "C:\\Windows";
      return existsSync(path.join(root, "System32", "amfrt64.dll"));
    }
    return false;
  }
  if (candidate.includes("qsv") || candidate.includes("vaapi")) return false;
  return true;
}

export function selectEncoders(
  capabilities: FfmpegCapabilities,
  options: {
    format: "mp4" | "webm" | "mov" | "mp3" | "wav" | "ogg" | "m4a";
    videoCodec?: VideoCodecPreference;
    quality?: "draft" | "standard" | "high";
    hardwareAcceleration?: "auto" | "none";
    platform?: NodeJS.Platform;
  },
): SelectedEncoder {
  const quality = options.quality ?? "standard";
  const enc = capabilities.encoders;
  const has = (name: string) => enc.has(name);
  const platform = options.platform ?? process.platform;
  const container = options.format;
  const preferHw = (options.hardwareAcceleration ?? "auto") !== "none";
  const h264Hw = platform === "darwin"
    ? ["h264_videotoolbox"]
    : platform === "linux"
      ? ["h264_nvenc"]
      : platform === "win32"
        ? ["h264_nvenc", "h264_amf"]
        : [];

  if (container === "mp3" || container === "wav" || container === "ogg" || container === "m4a") {
    const audioOnly = container === "wav"
      ? { audioEncoder: "pcm_s16le", audioCodecName: "pcm_s16le" as const }
      : container === "mp3"
        ? has("libmp3lame")
          ? { audioEncoder: "libmp3lame", audioCodecName: "mp3" as const }
          : null
        : container === "ogg"
          ? has("libopus")
            ? { audioEncoder: "libopus", audioCodecName: "opus" as const }
            : has("libvorbis")
              ? { audioEncoder: "libvorbis", audioCodecName: "vorbis" as const }
              : null
          : has("aac")
            ? { audioEncoder: "aac", audioCodecName: "aac" as const }
            : null;
    if (!audioOnly) throw new CreativeError("audio_encoder_unavailable", `Nenhum encoder de áudio disponível para ${container}`);
    const audioQualityArgs = container === "mp3"
      ? ["-b:a", quality === "high" ? "256k" : quality === "draft" ? "128k" : "192k"]
      : container === "ogg"
        ? ["-b:a", quality === "high" ? "192k" : "128k"]
        : container === "m4a"
          ? ["-b:a", quality === "high" ? "256k" : "160k"]
          : [];
    return {
      videoEncoder: "",
      videoCodecName: "mpeg4",
      ...audioOnly,
      hardwareAccelerated: false,
      qualityArgs: audioQualityArgs,
    };
  }

  if (container === "webm") {
    const desired = options.videoCodec && options.videoCodec !== "auto" ? options.videoCodec : "vp9";
    let videoEncoder = "";
    let videoCodecName: SelectedEncoder["videoCodecName"] = "vp9";
    if (desired === "vp9" && (has("libvpx-vp9") || has("libvpx"))) {
      videoEncoder = has("libvpx-vp9") ? "libvpx-vp9" : "libvpx";
      videoCodecName = "vp9";
    } else if (desired === "av1" && (has("libsvtav1") || has("libaom-av1") || has("librav1e"))) {
      videoEncoder = has("libsvtav1") ? "libsvtav1" : has("libaom-av1") ? "libaom-av1" : "librav1e";
      videoCodecName = "av1";
    } else {
      throw new CreativeError("video_encoder_unavailable", `Encoder para ${desired} em WebM não está disponível nesta build do FFmpeg`, {
        available: ["libvpx-vp9", "libvpx", "libsvtav1"],
      });
    }
    const audioEncoder = has("libopus") ? "libopus" : has("libvorbis") ? "libvorbis" : "";
    if (!audioEncoder) throw new CreativeError("audio_encoder_unavailable", "Encoder de áudio para WebM indisponível");
    const qualityArgs = videoEncoder === "libvpx-vp9"
      ? ["-b:v", "0", "-crf", quality === "high" ? "28" : quality === "draft" ? "42" : "34", "-deadline", quality === "draft" ? "realtime" : "good", "-cpu-used", quality === "high" ? "1" : "3", "-row-mt", "1"]
      : videoEncoder === "libsvtav1"
        ? ["-crf", quality === "high" ? "28" : quality === "draft" ? "42" : "35", "-preset", quality === "high" ? "6" : "10"]
        : ["-b:v", "2M"];
    return {
      videoEncoder,
      videoCodecName,
      audioEncoder,
      audioCodecName: audioEncoder === "libopus" ? "opus" : "vorbis",
      hardwareAccelerated: false,
      qualityArgs,
    };
  }

  // mp4 / mov
  const desired = options.videoCodec && options.videoCodec !== "auto" ? options.videoCodec : "h264";
  if (desired === "vp9" || desired === "av1") {
    // Still encode H.264 in MP4 for compatibility; VP9/AV1 belong in WebM.
    throw new CreativeError("video_codec_container_mismatch", `${desired} não é suportado em ${container}; use format=webm`);
  }
  if (desired === "hevc") {
    const hevcHw = platform === "darwin" ? ["hevc_videotoolbox"] : ["hevc_nvenc"];
    if (preferHw) {
      for (const candidate of hevcHw) {
        if (has(candidate) && hardwareEncoderRuntimeAvailable(candidate, platform)) {
          return {
            videoEncoder: candidate,
            videoCodecName: "hevc",
            audioEncoder: has("aac") ? "aac" : "libmp3lame",
            audioCodecName: has("aac") ? "aac" : "mp3",
            hardwareAccelerated: true,
            qualityArgs: ["-b:v", quality === "high" ? "8M" : quality === "draft" ? "2M" : "4M"],
          };
        }
      }
    }
    if (has("libx265")) {
      return {
        videoEncoder: "libx265",
        videoCodecName: "hevc",
        audioEncoder: has("aac") ? "aac" : "libmp3lame",
        audioCodecName: has("aac") ? "aac" : "mp3",
        hardwareAccelerated: false,
        qualityArgs: ["-preset", quality === "draft" ? "veryfast" : "medium", "-crf", quality === "high" ? "20" : quality === "draft" ? "30" : "25", "-tag:v", "hvc1"],
      };
    }
    // Fall back to h264 when HEVC is not available.
  }

  if (preferHw) {
    for (const candidate of h264Hw) {
      if (has(candidate) && hardwareEncoderRuntimeAvailable(candidate, platform)) {
        const args = candidate === "h264_videotoolbox"
          ? ["-b:v", quality === "high" ? "10M" : quality === "draft" ? "2M" : "5M", "-allow_sw", "1"]
          : candidate === "h264_amf"
            ? ["-quality", quality === "draft" ? "speed" : "balanced", "-rc", "cqp", "-qp_i", quality === "high" ? "20" : "26", "-qp_p", quality === "high" ? "20" : "26"]
            : ["-preset", quality === "high" ? "p5" : quality === "draft" ? "p1" : "p4", "-cq", quality === "high" ? "20" : quality === "draft" ? "30" : "24"];
        return {
          videoEncoder: candidate,
          videoCodecName: "h264",
          audioEncoder: has("aac") ? "aac" : "libmp3lame",
          audioCodecName: has("aac") ? "aac" : "mp3",
          hardwareAccelerated: true,
          qualityArgs: args,
        };
      }
    }
  }
  const audioEncoder = has("aac") ? "aac" : has("libmp3lame") ? "libmp3lame" : "";
  if (!audioEncoder) throw new CreativeError("audio_encoder_unavailable", "Nenhum encoder de áudio disponível para MP4");
  if (has("libx264")) {
    return {
      videoEncoder: "libx264",
      videoCodecName: "h264",
      audioEncoder,
      audioCodecName: has("aac") ? "aac" : "mp3",
      hardwareAccelerated: false,
      qualityArgs: [
        "-preset",
        quality === "draft" ? "veryfast" : quality === "high" ? "slow" : "medium",
        "-crf",
        quality === "high" ? "18" : quality === "draft" ? "28" : "22",
        "-profile:v",
        "high",
        "-pix_fmt",
        "yuv420p",
      ],
    };
  }
  if (has("libopenh264")) {
    return {
      videoEncoder: "libopenh264",
      videoCodecName: "h264",
      audioEncoder,
      audioCodecName: has("aac") ? "aac" : "mp3",
      hardwareAccelerated: false,
      qualityArgs: ["-b:v", quality === "high" ? "8M" : quality === "draft" ? "2M" : "4M", "-pix_fmt", "yuv420p"],
    };
  }
  if (has("mpeg4")) {
    return {
      videoEncoder: "mpeg4",
      videoCodecName: "mpeg4",
      audioEncoder,
      audioCodecName: has("aac") ? "aac" : "mp3",
      hardwareAccelerated: false,
      qualityArgs: ["-q:v", quality === "high" ? "2" : quality === "draft" ? "7" : "4"],
    };
  }
  throw new CreativeError(
    "video_encoder_unavailable",
    "Nenhum encoder de vídeo MP4 disponível (libx264, libopenh264, mpeg4). Instale o componente ffmpeg LGPL.",
    { available: [...capabilities.encoders].filter((name) => /264|265|mpeg4|vp9|av1|openh264/.test(name)).slice(0, 20) },
  );
}

export function audioArgsForCodec(codec: SelectedEncoder): string[] {
  switch (codec.audioEncoder) {
    case "aac": return ["-c:a", "aac", "-b:a", "160k"];
    case "libopus": return ["-c:a", "libopus", "-b:a", "128k"];
    case "libvorbis": return ["-c:a", "libvorbis", "-q:a", "5"];
    case "libmp3lame": return ["-c:a", "libmp3lame", "-b:a", "192k"];
    case "pcm_s16le": return ["-c:a", "pcm_s16le"];
    default: return [];
  }
}

export function describeMediaError(err: unknown): string {
  return errorMessageOf(err);
}
