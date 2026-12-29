import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ComponentManager } from "./components.js";
import { CreativeError } from "./errors.js";
import { encodeImage, normalizeImageFormat } from "./image-ops.js";
import {
  audioArgsForCodec,
  getFfmpegCapabilities,
  probeMedia,
  resolveFfmpeg,
  runFfmpeg,
  selectEncoders,
  type MediaProbe,
  type VideoCodecPreference,
} from "./media.js";
import { renderSvgToPng, sanitizeSvgMarkup } from "./svg.js";

export type ConvertTargetFormat =
  | "png" | "jpeg" | "webp" | "gif"
  | "mp3" | "wav" | "m4a" | "ogg"
  | "mp4" | "webm";

export interface ConvertFileInput {
  sourcePath: string;
  sourceFilename: string;
  sourceContentType: string;
  targetFormat: ConvertTargetFormat;
  width?: number;
  height?: number;
  fit?: "cover" | "contain" | "fill" | "inside";
  quality?: number;
  maxBytes?: number;
  crf?: number;
  videoCodec?: VideoCodecPreference;
  bitrateKbps?: number;
  audioBitrateKbps?: number;
  fps?: number;
  startSeconds?: number;
  durationSeconds?: number;
  sampleRate?: number;
  channels?: number;
  keepAudio?: boolean;
  outputFilename: string;
  workDir: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (percent: number, label?: string) => void;
}

export interface ConvertFileResult {
  outputPath: string;
  filename: string;
  format: ConvertTargetFormat;
  contentType: string;
  byteSize: number;
  beforeByteSize: number;
  probe?: MediaProbe;
  dimensions?: { width: number; height: number };
  metadata: Record<string, unknown>;
}

const IMAGE_FORMATS = new Set(["png", "jpeg", "webp", "gif"]);
const AUDIO_FORMATS = new Set(["mp3", "wav", "m4a", "ogg"]);
const VIDEO_FORMATS = new Set(["mp4", "webm"]);

export function extensionForFormat(format: ConvertTargetFormat): string {
  if (format === "jpeg") return "jpg";
  return format;
}

export function contentTypeForFormat(format: ConvertTargetFormat): string {
  switch (format) {
    case "png": return "image/png";
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "gif": return "image/gif";
    case "mp3": return "audio/mpeg";
    case "wav": return "audio/wav";
    case "m4a": return "audio/mp4";
    case "ogg": return "audio/ogg";
    case "mp4": return "video/mp4";
    case "webm": return "video/webm";
    default: return "application/octet-stream";
  }
}

function detectSourceKind(
  contentType: string,
  filename: string,
): "image" | "audio" | "video" | "unknown" {
  const ct = contentType.toLowerCase();
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("audio/")) return "audio";
  if (ct.startsWith("video/")) return "video";
  const ext = path.extname(filename).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp", ".tif", ".tiff", ".avif", ".heic"].includes(ext)) return "image";
  if ([".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac", ".opus", ".wma"].includes(ext)) return "audio";
  if ([".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v", ".3gp"].includes(ext)) return "video";
  return "unknown";
}

function validateFormat(format: string): ConvertTargetFormat {
  const normalized = format.toLowerCase() === "jpg" ? "jpeg" : format.toLowerCase();
  if (!IMAGE_FORMATS.has(normalized) && !AUDIO_FORMATS.has(normalized) && !VIDEO_FORMATS.has(normalized)) {
    throw new CreativeError(
      "unsupported_target_format",
      `Formato de destino não suportado: ${format}. Use ${[...IMAGE_FORMATS, ...AUDIO_FORMATS, ...VIDEO_FORMATS].join(", ")}.`,
    );
  }
  return normalized as ConvertTargetFormat;
}

async function convertImage(
  input: ConvertFileInput,
  target: ConvertTargetFormat,
  beforeByteSize: number,
): Promise<ConvertFileResult> {
  const raw = await readFile(input.sourcePath);
  const isSvg = input.sourceContentType.includes("svg") || input.sourceFilename.toLowerCase().endsWith(".svg") ||
    raw.subarray(0, 256).toString("utf8").trimStart().startsWith("<svg");
  let pipelineInput: Buffer;
  if (isSvg) {
    const png = renderSvgToPng(sanitizeSvgMarkup(raw.toString("utf8")), { width: input.width, height: input.height });
    pipelineInput = png;
  } else {
    pipelineInput = raw;
  }
  let pipeline = sharp(pipelineInput);
  if (input.width || input.height) {
    pipeline = pipeline.resize({
      width: input.width ? Math.max(1, Math.round(input.width)) : undefined,
      height: input.height ? Math.max(1, Math.round(input.height)) : undefined,
      fit: (input.fit ?? "inside") as never,
      withoutEnlargement: (input.fit ?? "inside") === "inside",
    });
  }
  const normalized = normalizeImageFormat(target)!;
  const intermediate = await pipeline.png().toBuffer();
  const encoded = await encodeImage(intermediate, normalized, input.quality ?? 88, input.maxBytes);
  const outputPath = path.join(input.workDir, input.outputFilename);
  await writeFile(outputPath, encoded.buffer);
  input.onProgress?.(95, "Imagem convertida");
  return {
    outputPath,
    filename: input.outputFilename,
    format: target,
    contentType: encoded.contentType,
    byteSize: encoded.byteSize,
    beforeByteSize,
    dimensions: { width: encoded.width, height: encoded.height },
    metadata: {
      kind: "image",
      ...encoded.metadata,
      compressionRatio: beforeByteSize > 0 ? Math.round((encoded.byteSize / beforeByteSize) * 1000) / 1000 : null,
    },
  };
}

async function convertAudio(
  components: ComponentManager,
  input: ConvertFileInput,
  target: ConvertTargetFormat,
  beforeByteSize: number,
): Promise<ConvertFileResult> {
  const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const selected = selectEncoders(capabilities, { format: target as "mp3" | "wav" | "m4a" | "ogg", quality: "standard" });
  const probe = await probeMedia(input.sourcePath, components, { signal: input.signal, allowDownload: false }).catch(() => null);
  let bitrateKbps = input.audioBitrateKbps ?? input.bitrateKbps;
  if (input.maxBytes && probe?.durationSeconds && probe.durationSeconds > 0 && target !== "wav") {
    const totalKbps = Math.floor((input.maxBytes * 8) / probe.durationSeconds / 1000);
    const computed = Math.max(32, Math.floor(totalKbps * 0.92));
    bitrateKbps = bitrateKbps ? Math.min(bitrateKbps, computed) : computed;
  }
  const args = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y"];
  if (input.startSeconds && input.startSeconds > 0) args.push("-ss", String(input.startSeconds));
  args.push("-i", input.sourcePath, "-vn");
  if (input.durationSeconds && input.durationSeconds > 0) args.push("-t", String(input.durationSeconds));
  if (input.sampleRate) args.push("-ar", String(Math.round(input.sampleRate)));
  if (input.channels) args.push("-ac", String(Math.round(input.channels)));
  args.push("-c:a", selected.audioEncoder);
  if (bitrateKbps && selected.audioEncoder !== "pcm_s16le") {
    args.push("-b:a", `${Math.max(32, Math.round(bitrateKbps))}k`);
  } else {
    args.push(...selected.qualityArgs);
  }
  if (target === "mp3") args.push("-id3v2_version", "3");
  const outputPath = path.join(input.workDir, input.outputFilename);
  args.push(outputPath);
  const totalDuration = input.durationSeconds ?? probe?.durationSeconds ?? null;
  await runFfmpeg(components, args, {
    cwd: input.workDir,
    signal: input.signal,
    timeoutMs: input.timeoutMs ?? 15 * 60_000,
    onProgressSeconds: (seconds) => {
      if (totalDuration) {
        input.onProgress?.(Math.min(94, 5 + (seconds / totalDuration) * 89), "Convertendo áudio");
      }
    },
  });
  const outProbe = await probeMedia(outputPath, components, { signal: input.signal, allowDownload: false });
  const size = (await stat(outputPath)).size;
  return {
    outputPath,
    filename: input.outputFilename,
    format: target,
    contentType: contentTypeForFormat(target),
    byteSize: size,
    beforeByteSize,
    probe: outProbe,
    metadata: {
      kind: "audio",
      codec: selected.audioEncoder,
      bitrateKbps: bitrateKbps ?? null,
      compressionRatio: beforeByteSize > 0 ? Math.round((size / beforeByteSize) * 1000) / 1000 : null,
    },
  };
}

async function convertVideo(
  components: ComponentManager,
  input: ConvertFileInput,
  target: ConvertTargetFormat,
  beforeByteSize: number,
): Promise<ConvertFileResult> {
  const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const probe = await probeMedia(input.sourcePath, components, { signal: input.signal, allowDownload: false }).catch(() => null);
  const outputPath = path.join(input.workDir, input.outputFilename);
  const hasAudioInput = Boolean(probe?.audio);
  const keepAudio = input.keepAudio !== false && hasAudioInput && target !== "gif";
  const startSeconds = input.startSeconds && input.startSeconds > 0 ? input.startSeconds : 0;
  const effectiveDuration = input.durationSeconds && input.durationSeconds > 0
    ? input.durationSeconds
    : probe?.durationSeconds
      ? Math.max(0.1, probe.durationSeconds - startSeconds)
      : null;

  if (target === "gif") {
    const fps = Math.max(5, Math.min(Math.round(input.fps ?? 12), 30));
    const paletteFilter = input.width
      ? `fps=${fps},scale=${Math.max(16, Math.round(input.width))}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=bayer`
      : `fps=${fps},scale=iw:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=bayer`;
    const args = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y"];
    if (startSeconds > 0) args.push("-ss", String(startSeconds));
    args.push("-i", input.sourcePath);
    if (input.durationSeconds && input.durationSeconds > 0) args.push("-t", String(input.durationSeconds));
    args.push("-filter_complex", paletteFilter, "-loop", "0", outputPath);
    await runFfmpeg(components, args, {
      cwd: input.workDir,
      signal: input.signal,
      timeoutMs: input.timeoutMs ?? 20 * 60_000,
      onProgressSeconds: (seconds) => {
        if (effectiveDuration) input.onProgress?.(Math.min(94, 5 + (seconds / effectiveDuration) * 89), "Gerando GIF");
      },
    });
    const size = (await stat(outputPath)).size;
    return {
      outputPath,
      filename: input.outputFilename,
      format: "gif",
      contentType: "image/gif",
      byteSize: size,
      beforeByteSize,
      metadata: { kind: "gif", fps, compressionRatio: beforeByteSize > 0 ? Math.round((size / beforeByteSize) * 1000) / 1000 : null },
    };
  }

  const format = target as "mp4" | "webm";
  const selected = selectEncoders(capabilities, {
    format,
    videoCodec: input.videoCodec,
    quality: "standard",
    hardwareAcceleration: "auto",
  });
  const filters: string[] = [];
  if (input.width || input.height) {
    const fit = input.fit ?? "inside";
    const w = input.width ? Math.max(2, Math.round(input.width)) : -2;
    const h = input.height ? Math.max(2, Math.round(input.height)) : -2;
    if (fit === "cover") {
      filters.push(`scale=${input.width ?? -2}:${input.height ?? -2}:force_original_aspect_ratio=increase,crop=${input.width ?? "iw"}:${input.height ?? "ih"}`);
    } else if (fit === "contain") {
      filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2:(ow-iw)/2:(oh-ih)/2:color=${(input as { background?: string }).background ?? "black"}`);
    } else {
      filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease`);
    }
  }
  if (input.fps) filters.push(`fps=${Math.max(5, Math.min(Math.round(input.fps), 60))}`);
  filters.push("format=yuv420p");

  const audioKbps = Math.max(48, Math.round(input.audioBitrateKbps ?? 128));
  let videoBitrateKbps = input.bitrateKbps;
  if (input.maxBytes && effectiveDuration && effectiveDuration > 0) {
    const totalKbps = (input.maxBytes * 8) / effectiveDuration / 1000;
    const usable = totalKbps * 0.92 - (keepAudio ? audioKbps : 0);
    const computed = Math.max(100, Math.floor(usable));
    videoBitrateKbps = videoBitrateKbps ? Math.min(videoBitrateKbps, computed) : computed;
  }

  const args = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y"];
  if (startSeconds > 0) args.push("-ss", String(startSeconds));
  args.push("-i", input.sourcePath);
  if (input.durationSeconds && input.durationSeconds > 0) args.push("-t", String(input.durationSeconds));
  args.push("-vf", filters.join(","));
  args.push("-c:v", selected.videoEncoder);
  if (videoBitrateKbps) {
    const rate = `${Math.max(64, Math.round(videoBitrateKbps))}k`;
    args.push("-b:v", rate, "-maxrate", rate, "-bufsize", `${Math.max(128, Math.round(videoBitrateKbps * 2))}k`);
  } else {
    args.push(...selected.qualityArgs);
  }
  if (!selected.qualityArgs.includes("-pix_fmt")) args.push("-pix_fmt", "yuv420p");
  if (keepAudio) {
    args.push("-c:a", selected.audioEncoder, "-b:a", `${audioKbps}k`);
  } else {
    args.push("-an");
  }
  if (format === "mp4") args.push("-movflags", "+faststart");
  args.push(outputPath);
  await runFfmpeg(components, args, {
    cwd: input.workDir,
    signal: input.signal,
    timeoutMs: input.timeoutMs ?? 30 * 60_000,
    onProgressSeconds: (seconds) => {
      if (effectiveDuration) {
        input.onProgress?.(Math.min(94, 5 + (seconds / effectiveDuration) * 89), "Convertendo vídeo");
      }
    },
  });
  const outProbe = await probeMedia(outputPath, components, { signal: input.signal, allowDownload: false });
  const size = (await stat(outputPath)).size;
  return {
    outputPath,
    filename: input.outputFilename,
    format: target,
    contentType: contentTypeForFormat(target),
    byteSize: size,
    beforeByteSize,
    probe: outProbe,
    dimensions: outProbe.video?.width && outProbe.video.height
      ? { width: outProbe.video.width, height: outProbe.video.height }
      : undefined,
    metadata: {
      kind: "video",
      videoEncoder: selected.videoEncoder,
      audioEncoder: keepAudio ? selected.audioEncoder : null,
      videoBitrateKbps: videoBitrateKbps ?? null,
      audioBitrateKbps: keepAudio ? audioKbps : null,
      compressionRatio: beforeByteSize > 0 ? Math.round((size / beforeByteSize) * 1000) / 1000 : null,
    },
  };
}

export async function convertFile(
  components: ComponentManager,
  input: ConvertFileInput,
): Promise<ConvertFileResult> {
  const info = await stat(input.sourcePath).catch(() => null);
  if (!info || !info.isFile() || info.size <= 0) {
    throw new CreativeError("file_not_found", `Arquivo de origem não encontrado ou vazio: ${input.sourcePath}`);
  }
  const target = validateFormat(input.targetFormat);
  const sourceKind = detectSourceKind(input.sourceContentType, input.sourceFilename);
  input.onProgress?.(3, "Analisando arquivo");
  if (target === "mp4" || target === "webm" || target === "gif") {
    if (sourceKind !== "video" && !(sourceKind === "image" && target === "gif")) {
      if (sourceKind === "image" && target === "gif") {
        return convertImage(input, "gif", info.size);
      }
      throw new CreativeError("unsupported_conversion", `Não é possível converter ${sourceKind} para ${target}`, {
        sourceKind,
        target,
      });
    }
    return convertVideo(components, input, target, info.size);
  }
  if (IMAGE_FORMATS.has(target)) {
    if (sourceKind === "image") return convertImage(input, target, info.size);
    if (sourceKind === "video") {
      const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
      void ffmpeg;
      const framePath = path.join(input.workDir, `frame-${Date.now()}.png`);
      const args = ["-hide_banner", "-loglevel", "error", "-y"];
      if (input.startSeconds && input.startSeconds > 0) args.push("-ss", String(input.startSeconds));
      args.push("-i", input.sourcePath, "-frames:v", "1");
      const scaleFilters: string[] = [];
      if (input.width || input.height) {
        scaleFilters.push(`scale=${input.width ?? -2}:${input.height ?? -2}:force_original_aspect_ratio=decrease`);
      }
      if (scaleFilters.length) args.push("-vf", scaleFilters.join(","));
      args.push(framePath);
      await runFfmpeg(components, args, { cwd: input.workDir, signal: input.signal, timeoutMs: 60_000 });
      const frameInput: ConvertFileInput = {
        ...input,
        sourcePath: framePath,
        sourceFilename: `${path.basename(input.outputFilename, path.extname(input.outputFilename))}.png`,
        sourceContentType: "image/png",
        width: undefined,
        height: undefined,
      };
      return convertImage(frameInput, target, info.size);
    }
    throw new CreativeError("unsupported_conversion", `Não é possível converter ${sourceKind} para ${target}`, { sourceKind, target });
  }
  if (AUDIO_FORMATS.has(target)) {
    if (sourceKind === "audio" || sourceKind === "video") return convertAudio(components, input, target, info.size);
    throw new CreativeError("unsupported_conversion", `Não é possível converter ${sourceKind} para ${target}`, { sourceKind, target });
  }
  throw new CreativeError("unsupported_conversion", `Conversão não suportada para ${target}`);
}
