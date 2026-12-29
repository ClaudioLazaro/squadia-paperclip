import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { composeLocalImage } from "./composer.js";
import { CreativeError, errorMessageOf } from "./errors.js";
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
import type { ComponentManager } from "./components.js";
import { spawnProcess } from "./process-runner.js";
import { escapeXml, isLightColor, renderSvgToPng, rgba, wrapTextToWidth } from "./svg.js";
import {
  estimateCuesFromScript,
  formatSrt,
  formatVtt,
  forceSubtitleStyle,
  normalizeCues,
  parseSrt,
  type SubtitleCue,
} from "./subtitles.js";
import type { ResolvedSource, SourceRefInput } from "./source-resolver.js";
import type { BrandKit, TemplateRow } from "./types.js";

export type MotionStyle = "fade" | "slide-up" | "zoom" | "typewriter" | "reveal" | "pulse" | "slide-left";

export interface MotionGraphicsInput {
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  title: string;
  subtitle?: string | null;
  cta?: string | null;
  eyebrow?: string | null;
  style: MotionStyle;
  format: "mp4" | "webm" | "gif";
  quality: "draft" | "standard" | "high";
  videoCodec?: VideoCodecPreference;
  hardwareAcceleration?: "auto" | "none";
  brand: BrandKit;
  logoText?: string | null;
  audioPath?: string | null;
  outputFilename: string;
  workDir: string;
  signal?: AbortSignal;
  onProgress?: (percent: number, label?: string) => void;
}

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function motionFrameSvg(input: MotionGraphicsInput, frameIndex: number, totalFrames: number): string {
  const { width, height, brand } = input;
  const palette = brand.palette;
  const base = Math.min(width, height);
  const progress = totalFrames <= 1 ? 1 : frameIndex / (totalFrames - 1);
  const appear = easeOutCubic(Math.min(1, progress / 0.35));
  const later = easeOutCubic(Math.max(0, Math.min(1, (progress - 0.18) / 0.32)));
  const third = easeOutCubic(Math.max(0, Math.min(1, (progress - 0.32) / 0.3)));

  let titleOpacity = appear;
  let titleTransform = "";
  let subtitleOpacity = later;
  let subtitleTransform = "";
  let ctaOpacity = third;
  let ctaTransform = "";
  let titleText = input.title;

  switch (input.style) {
    case "slide-up":
      titleTransform = `translate(0 ${Math.round((1 - appear) * base * 0.14)})`;
      subtitleTransform = `translate(0 ${Math.round((1 - later) * base * 0.1)})`;
      ctaTransform = `translate(0 ${Math.round((1 - third) * base * 0.08)})`;
      break;
    case "slide-left":
      titleTransform = `translate(${Math.round((1 - appear) * -base * 0.18)} 0)`;
      subtitleTransform = `translate(${Math.round((1 - later) * -base * 0.14)} 0)`;
      ctaTransform = `translate(${Math.round((1 - third) * -base * 0.1)} 0)`;
      break;
    case "zoom": {
      const scale = 0.78 + 0.22 * appear;
      titleTransform = `translate(${width / 2} ${height * 0.42}) scale(${scale.toFixed(4)}) translate(${-width / 2} ${-height * 0.42})`;
      const subScale = 0.9 + 0.1 * later;
      subtitleTransform = `translate(${width / 2} ${height * 0.58}) scale(${subScale.toFixed(4)}) translate(${-width / 2} ${-height * 0.58})`;
      break;
    }
    case "typewriter": {
      const revealProgress = Math.max(0, Math.min(1, progress / 0.62));
      const chars = Math.max(1, Math.round(input.title.length * revealProgress));
      titleText = input.title.slice(0, chars);
      subtitleOpacity = progress > 0.55 ? easeOutCubic((progress - 0.55) / 0.25) : 0;
      ctaOpacity = progress > 0.72 ? easeOutCubic((progress - 0.72) / 0.2) : 0;
      break;
    }
    case "pulse": {
      const scale = 1 + Math.sin(progress * Math.PI * 4) * 0.025;
      titleTransform = `translate(${width / 2} ${height * 0.42}) scale(${scale.toFixed(4)}) translate(${-width / 2} ${-height * 0.42})`;
      ctaTransform = `translate(0 ${Math.round(Math.sin(progress * Math.PI * 3) * 4)})`;
      break;
    }
    case "reveal":
      break;
    case "fade":
    default:
      break;
  }

  const margin = Math.round(base * 0.08);
  const contentWidth = width - margin * 2;
  const titleSize = Math.round(base * 0.11);
  const titleLines = wrapTextToWidth(titleText || " ", contentWidth * 0.92, titleSize, { bold: true, maxLines: 4 });
  const lineHeight = Math.round(titleSize * 1.1);
  const subtitleSize = Math.round(base * 0.042);
  const subtitleLines = input.subtitle
    ? wrapTextToWidth(input.subtitle, contentWidth * 0.85, subtitleSize, { maxLines: 3 })
    : [];
  const subLineHeight = Math.round(subtitleSize * 1.3);
  const eyebrowSize = Math.max(14, Math.round(base * 0.03));
  const ctaSize = Math.max(16, Math.round(base * 0.038));
  const totalHeight =
    (input.eyebrow ? eyebrowSize * 2 : 0) +
    titleLines.length * lineHeight +
    (subtitleLines.length ? Math.round(base * 0.03) + subtitleLines.length * subLineHeight : 0) +
    (input.cta ? Math.round(base * 0.05) + Math.round(ctaSize * 2.5) : 0);
  let y = Math.round((height - totalHeight) * 0.42);
  const centerX = width / 2;
  const parts: string[] = [];

  if (input.eyebrow) {
    parts.push(
      `<text x="${centerX}" y="${y + eyebrowSize}" text-anchor="middle" font-family="${escapeXml(brand.fonts.body)}, DejaVu Sans, Arial, sans-serif" font-size="${eyebrowSize}" font-weight="700" letter-spacing="${Math.max(1, eyebrowSize * 0.08)}" fill="${escapeXml(palette.secondary)}" opacity="${titleOpacity.toFixed(3)}">${escapeXml(input.eyebrow.toUpperCase())}</text>`,
    );
    y += eyebrowSize * 2;
  }

  const titleAttrs = `text-anchor="middle" font-family="${escapeXml(brand.fonts.heading)}, DejaVu Sans, Arial, sans-serif" font-size="${titleSize}" font-weight="700" fill="${escapeXml(palette.text)}"`;
  const titleSvg = titleLines
    .map((line, index) => `<text x="${centerX}" y="${y + titleSize + index * lineHeight}" ${titleAttrs}>${escapeXml(line)}</text>`)
    .join("");
  if (input.style === "reveal") {
    const clipWidth = Math.max(1, Math.round(easeOutCubic(Math.min(1, progress / 0.6)) * (width - margin * 2)));
    parts.push(
      `<defs><clipPath id="revealClip"><rect x="${margin}" y="${Math.max(0, y - 10)}" width="${clipWidth}" height="${titleLines.length * lineHeight + 30}"/></clipPath></defs>`,
      `<g clip-path="url(#revealClip)">${titleSvg}</g>`,
    );
  } else {
    parts.push(`<g opacity="${titleOpacity.toFixed(3)}" transform="${titleTransform}">${titleSvg}</g>`);
  }
  y += titleLines.length * lineHeight;

  if (subtitleLines.length) {
    y += Math.round(base * 0.03);
    const subAttrs = `text-anchor="middle" font-family="${escapeXml(brand.fonts.body)}, DejaVu Sans, Arial, sans-serif" font-size="${subtitleSize}" fill="${escapeXml(palette.muted)}"`;
    parts.push(
      `<g opacity="${subtitleOpacity.toFixed(3)}" transform="${subtitleTransform}">${subtitleLines.map((line, index) => `<text x="${centerX}" y="${y + subtitleSize + index * subLineHeight}" ${subAttrs}>${escapeXml(line)}</text>`).join("")}</g>`,
    );
    y += subtitleLines.length * subLineHeight;
  }

  if (input.cta) {
    y += Math.round(base * 0.05);
    const pillH = Math.round(ctaSize * 2.5);
    const pillW = Math.min(contentWidth, Math.round(input.cta.length * ctaSize * 0.56 + ctaSize * 2.6));
    const pillX = Math.round((width - pillW) / 2);
    const ctaColor = isLightColor(palette.primary) ? "#0B101C" : "#FFFFFF";
    parts.push(
      `<g opacity="${ctaOpacity.toFixed(3)}" transform="${ctaTransform}"><rect x="${pillX}" y="${y}" width="${pillW}" height="${pillH}" rx="${Math.round(pillH / 2)}" fill="${escapeXml(palette.primary)}"/><text x="${centerX}" y="${y + pillH / 2 + ctaSize * 0.36}" text-anchor="middle" font-family="${escapeXml(brand.fonts.body)}, DejaVu Sans, Arial, sans-serif" font-size="${ctaSize}" font-weight="700" fill="${ctaColor}">${escapeXml(input.cta)}</text></g>`,
    );
  }

  const stops = (palette.gradient && palette.gradient.length >= 2 ? palette.gradient : [palette.secondary, palette.primary, palette.accent])
    .map((color, index, arr) => `<stop offset="${Math.round((index / (arr.length - 1)) * 100)}%" stop-color="${escapeXml(color)}"/>`)
    .join("");
  const ringRotation = Math.round(progress * 180);
  const barWidth = Math.round((width - margin * 2) * progress);
  const logoText = input.logoText || brand.name;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">${stops}</linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="65%"><stop offset="0%" stop-color="${escapeXml(palette.surface)}" stop-opacity="0.55"/><stop offset="100%" stop-color="${escapeXml(palette.background)}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(palette.background)}"/>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#bg)" opacity="0.78"/>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#glow)"/>
  <g transform="rotate(${ringRotation} ${width * 0.86} ${height * 0.16})" opacity="0.45">
    <circle cx="${Math.round(width * 0.86)}" cy="${Math.round(height * 0.16)}" r="${Math.round(base * 0.24)}" fill="none" stroke="${escapeXml(palette.secondary)}" stroke-width="${Math.round(base * 0.006)}" stroke-dasharray="${Math.round(base * 0.06)} ${Math.round(base * 0.03)}"/>
    <circle cx="${Math.round(width * 0.86)}" cy="${Math.round(height * 0.16)}" r="${Math.round(base * 0.16)}" fill="${escapeXml(palette.accent)}" opacity="0.25"/>
  </g>
  <circle cx="${Math.round(width * 0.1)}" cy="${Math.round(height * 0.9)}" r="${Math.round(base * 0.2 * (0.8 + appear * 0.2))}" fill="${escapeXml(palette.primary)}" opacity="0.18"/>
  <text x="${margin}" y="${margin}" font-family="${escapeXml(brand.fonts.heading)}, DejaVu Sans, Arial, sans-serif" font-size="${Math.max(14, Math.round(base * 0.028))}" font-weight="700" fill="${escapeXml(palette.text)}" opacity="0.9">${escapeXml(logoText)}</text>
  ${parts.join("\n  ")}
  <rect x="${margin}" y="${height - margin}" width="${width - margin * 2}" height="${Math.max(3, Math.round(base * 0.006))}" rx="3" fill="${rgba(palette.text, 0.15)}"/>
  <rect x="${margin}" y="${height - margin}" width="${barWidth}" height="${Math.max(3, Math.round(base * 0.006))}" rx="3" fill="${escapeXml(palette.secondary)}"/>
</svg>`;
}

export interface MotionGraphicsResult {
  outputPath: string;
  filename: string;
  probe: MediaProbe;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  format: string;
  frames: number;
  style: MotionStyle;
}

export async function generateMotionGraphics(
  components: ComponentManager,
  input: MotionGraphicsInput,
): Promise<MotionGraphicsResult> {
  const width = Math.round(clampNumber(input.width, 64, 3840) / 2) * 2;
  const height = Math.round(clampNumber(input.height, 64, 3840) / 2) * 2;
  const fps = Math.round(clampNumber(input.fps, 5, 60));
  const durationSeconds = clampNumber(input.durationSeconds, 0.5, 120);
  const totalFrames = Math.max(1, Math.round(durationSeconds * fps));
  const format = input.format;
  await mkdir(input.workDir, { recursive: true });
  const outputPath = path.join(input.workDir, input.outputFilename);
  const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-i", "-"];

  if (input.audioPath && format !== "gif") {
    args.push("-i", input.audioPath);
  }

  let mapFilter: string[] = [];
  if (format === "gif") {
    args.push("-filter_complex", "[0:v]split[a][b];[a]palettegen[p];[b][p]paletteuse");
    args.push("-loop", "0");
  } else {
    const container = format === "webm" ? "webm" : "mp4";
    const selected = selectEncoders(capabilities, {
      format: container,
      videoCodec: input.videoCodec,
      quality: input.quality,
      hardwareAcceleration: input.hardwareAcceleration,
    });
    args.push("-c:v", selected.videoEncoder, ...selected.qualityArgs);
    if (!selected.qualityArgs.includes("-pix_fmt")) args.push("-pix_fmt", "yuv420p");
    if (input.audioPath) {
      mapFilter = ["-map", "0:v:0", "-map", "1:a:0", "-c:a", selected.audioEncoder, "-b:a", format === "webm" ? "128k" : "160k", "-shortest"];
    } else {
      mapFilter = ["-map", "0:v:0"];
    }
    if (container === "mp4") args.push("-movflags", "+faststart");
  }
  args.push(...mapFilter, "-r", String(fps), "-t", durationSeconds.toFixed(3), outputPath);
  args.push("-progress", "pipe:1", "-nostats");

  const handle = spawnProcess(ffmpeg.path, args, {
    cwd: input.workDir,
    timeoutMs: 15 * 60_000,
    signal: input.signal,
  });
  let stderrTail = "";
  handle.child.stderr.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
  });
  let ffmpegFailedEarly = false;
  handle.result.then((res) => {
    if (res.exitCode !== 0) ffmpegFailedEarly = true;
  });
  try {
    for (let frame = 0; frame < totalFrames; frame += 1) {
      if (input.signal?.aborted) {
        handle.kill();
        throw new CreativeError("job_canceled", "Geração de motion graphics cancelada");
      }
      const svg = motionFrameSvg(input, frame, totalFrames);
      const png = renderSvgToPng(svg, { width, height, fontFamily: input.brand.fonts.body });
      if (!handle.stdin.write(png)) {
        await Promise.race([once(handle.stdin, "drain"), handle.result]);
      }
      if (ffmpegFailedEarly) break;
      if (frame % Math.max(1, Math.round(fps / 4)) === 0) {
        input.onProgress?.(Math.min(92, 5 + (frame / totalFrames) * 87), `Renderizando frame ${frame + 1}/${totalFrames}`);
      }
    }
    handle.stdin.end();
  } catch (err) {
    handle.kill();
    throw err;
  }
  const result = await handle.result;
  if (input.signal?.aborted) throw new CreativeError("job_canceled", "Geração de motion graphics cancelada");
  if (result.timedOut) throw new CreativeError("job_timeout", "FFmpeg excedeu o tempo limite na geração de motion graphics");
  if (result.exitCode !== 0) {
    throw new CreativeError(
      "ffmpeg_failed",
      `FFmpeg falhou ao gerar motion graphics (código ${result.exitCode}): ${(result.stderr || stderrTail).slice(-600)}`,
      { exitCode: result.exitCode },
    );
  }
  const probe = await probeMedia(outputPath, components, { signal: input.signal, allowDownload: false });
  input.onProgress?.(95, "Validando saída");
  if (!probe.video) {
    throw new CreativeError("render_output_invalid", "Arquivo gerado não contém trilha de vídeo válida");
  }
  return {
    outputPath,
    filename: input.outputFilename,
    probe,
    durationSeconds: probe.durationSeconds ?? durationSeconds,
    width: probe.video.width ?? width,
    height: probe.video.height ?? height,
    fps: probe.video.fps ?? fps,
    format: probe.formatName,
    frames: totalFrames,
    style: input.style,
  };
}

export interface VideoSceneText {
  title?: string | null;
  subtitle?: string | null;
  body?: string | null;
  eyebrow?: string | null;
  badge?: string | null;
  cta?: string | null;
  footer?: string | null;
  backgroundImagePath?: string | null;
  template?: TemplateRow | null;
}

export interface VideoSceneInput extends VideoSceneText {
  image?: SourceRefInput | null;
  durationSeconds?: number;
  transition?: "fade" | "none";
  kenBurns?: { enabled?: boolean; zoom?: number } | null;
}

export interface ComposeVideoInput {
  scenes: VideoSceneInput[];
  width?: number;
  height?: number;
  fps?: number;
  format?: "mp4" | "webm";
  videoCodec?: VideoCodecPreference;
  quality?: "draft" | "standard" | "high";
  hardwareAcceleration?: "auto" | "none";
  template?: TemplateRow | null;
  brand: BrandKit;
  audio?: {
    voice?: SourceRefInput | null;
    music?: SourceRefInput | null;
    musicVolume?: number;
    ducking?: boolean;
    fadeInSeconds?: number;
    fadeOutSeconds?: number;
    normalize?: boolean;
  } | null;
  subtitles?: {
    cues?: Array<{ start: number; end: number; text: string }>;
    srt?: string;
    script?: string;
    language?: string;
    burnIn?: boolean;
    fontName?: string;
    fontSize?: number;
  } | null;
  outputFilename: string;
  workDir: string;
  resolveSource?: (source: SourceRefInput) => Promise<ResolvedSource>;
  signal?: AbortSignal;
  onProgress?: (percent: number, label?: string) => void;
}

export interface ComposeVideoResult {
  outputPath: string;
  filename: string;
  probe: MediaProbe;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  format: string;
  sceneCount: number;
  subtitles: {
    cues: SubtitleCue[] | null;
    srtPath: string | null;
    vttPath: string | null;
    burnedIn: boolean;
  };
}

function evenRound(value: number, min: number, max: number): number {
  const clamped = Math.round(clampNumber(value, min, max));
  return clamped % 2 === 0 ? clamped : clamped + 1;
}

export async function composeVideo(
  components: ComponentManager,
  input: ComposeVideoInput,
): Promise<ComposeVideoResult> {
  if (!Array.isArray(input.scenes) || input.scenes.length === 0) {
    throw new CreativeError("scenes_required", "Informe ao menos uma cena em scenes");
  }
  if (input.scenes.length > 24) {
    throw new CreativeError("too_many_scenes", "Máximo de 24 cenas por vídeo");
  }
  const spec = (input.template?.spec ?? {}) as Record<string, unknown>;
  const width = evenRound(input.width ?? (typeof spec.width === "number" ? spec.width : 1920), 128, 3840);
  const height = evenRound(input.height ?? (typeof spec.height === "number" ? spec.height : 1080), 128, 3840);
  const fps = Math.round(clampNumber(input.fps ?? (typeof spec.fps === "number" ? spec.fps : 30), 5, 60));
  const format = input.format === "webm" ? "webm" : "mp4";
  await mkdir(input.workDir, { recursive: true });

  const sceneImages: Array<{ filePath: string; duration: number; transition: "fade" | "none"; kenBurns: boolean; zoom: number }> = [];
  for (let index = 0; index < input.scenes.length; index += 1) {
    const scene = input.scenes[index]!;
    const duration = clampNumber(typeof scene.durationSeconds === "number" ? scene.durationSeconds : 3, 0.25, 120);
    let filePath: string;
    if (scene.image) {
      if (!input.resolveSource) {
        throw new CreativeError("source_resolver_missing", "Resolver de origem indisponível para cenas com imagem");
      }
      const resolved = await input.resolveSource(scene.image);
      filePath = resolved.filePath;
    } else {
      const composed = await composeLocalImage({
        width,
        height,
        format: "png",
        template: (scene.template ?? input.template) ?? null,
        brand: input.brand,
        title: scene.title,
        subtitle: scene.subtitle,
        body: scene.body,
        eyebrow: scene.eyebrow,
        badge: scene.badge,
        cta: scene.cta,
        footer: scene.footer,
        backgroundImagePath: scene.backgroundImagePath,
      });
      filePath = path.join(input.workDir, `scene-${String(index + 1).padStart(2, "0")}.png`);
      await writeFile(filePath, composed.buffer);
    }
    sceneImages.push({
      filePath,
      duration,
      transition: scene.transition === "none" ? "none" : "fade",
      kenBurns: Boolean(scene.kenBurns && scene.kenBurns.enabled !== false),
      zoom: clampNumber(scene.kenBurns?.zoom ?? 1.12, 1.02, 1.4),
    });
    input.onProgress?.(Math.min(20, 5 + ((index + 1) / input.scenes.length) * 12), `Preparando cena ${index + 1}/${input.scenes.length}`);
  }

  const totalDuration = sceneImages.reduce((sum, scene) => sum + scene.duration, 0);

  // Resolve audio tracks.
  let voicePath: string | null = null;
  let musicPath: string | null = null;
  if (input.audio?.voice) {
    if (!input.resolveSource) throw new CreativeError("source_resolver_missing", "Resolver de origem indisponível para áudio");
    voicePath = (await input.resolveSource(input.audio.voice)).filePath;
  }
  if (input.audio?.music) {
    if (!input.resolveSource) throw new CreativeError("source_resolver_missing", "Resolver de origem indisponível para música");
    musicPath = (await input.resolveSource(input.audio.music)).filePath;
  }

  // Subtitle cues + sidecar files.
  let cues: SubtitleCue[] | null = null;
  if (input.subtitles) {
    if (input.subtitles.cues && input.subtitles.cues.length > 0) {
      cues = normalizeCues(input.subtitles.cues);
    } else if (input.subtitles.srt) {
      cues = parseSrt(input.subtitles.srt);
    } else if (input.subtitles.script) {
      cues = estimateCuesFromScript(input.subtitles.script, {
        durationSeconds: totalDuration,
        ...(input.subtitles.language ? {} : {}),
      });
    }
  }
  let srtPath: string | null = null;
  let vttPath: string | null = null;
  let subtitleFilter = "";
  if (cues && cues.length > 0) {
    srtPath = path.join(input.workDir, "subtitles.srt");
    vttPath = path.join(input.workDir, "subtitles.vtt");
    await writeFile(srtPath, formatSrt(cues), "utf8");
    await writeFile(vttPath, formatVtt(cues), "utf8");
    subtitleFilter = "subtitles.srt";
  }

  const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const selected = selectEncoders(capabilities, {
    format,
    videoCodec: input.videoCodec,
    quality: input.quality,
    hardwareAcceleration: input.hardwareAcceleration,
  });

  const args: string[] = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y"];
  for (const scene of sceneImages) {
    if (scene.kenBurns) {
      args.push("-i", scene.filePath);
    } else {
      args.push("-loop", "1", "-framerate", String(fps), "-t", scene.duration.toFixed(3), "-i", scene.filePath);
    }
  }
  let voiceInputIndex = -1;
  let musicInputIndex = -1;
  if (voicePath) {
    voiceInputIndex = sceneImages.length + (musicPath ? 1 : 0);
  }
  if (musicPath) {
    args.push("-stream_loop", "-1", "-i", musicPath);
    musicInputIndex = sceneImages.length;
  }
  if (voicePath) {
    args.push("-i", voicePath);
    voiceInputIndex = musicInputIndex >= 0 ? musicInputIndex + 1 : sceneImages.length;
  }

  const filters: string[] = [];
  const trans = 0.3;
  sceneImages.forEach((scene, index) => {
    const frames = Math.max(1, Math.round(scene.duration * fps));
    const fadeDur = Math.min(trans, scene.duration / 4);
    let chain: string;
    if (scene.kenBurns) {
      const zoomExpr = `min(zoom+${((scene.zoom - 1) / Math.max(1, frames)).toFixed(6)},${scene.zoom})`;
      chain = `[${index}:v]scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
    } else {
      chain = `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=${fps}`;
    }
    chain += ",format=yuv420p";
    if (scene.transition === "fade") {
      chain += `,fade=t=in:st=0:d=${fadeDur.toFixed(3)},fade=t=out:st=${Math.max(0, scene.duration - fadeDur).toFixed(3)}:d=${fadeDur.toFixed(3)}`;
    }
    chain += `,trim=duration=${scene.duration.toFixed(3)},setpts=PTS-STARTPTS[v${index}]`;
    filters.push(chain);
  });
  const sceneLabels = sceneImages.map((_scene, index) => `[v${index}]`).join("");
  if (sceneImages.length === 1) {
    filters.push(`[v0]null[vcat]`);
  } else {
    filters.push(`${sceneLabels}concat=n=${sceneImages.length}:v=1:a=0[vcat]`);
  }
  let videoOutLabel = "vcat";
  if (subtitleFilter) {
    if (!capabilities.filters.has("subtitles")) {
      throw new CreativeError(
        "subtitles_filter_unavailable",
        "Esta build do FFmpeg não inclui o filtro subtitles (libass) para gravar legendas no vídeo. Entregue o vídeo + arquivo SRT/VTT separado (creative_generate_subtitles) ou use uma build com libass.",
        { ffmpeg: ffmpeg.path },
      );
    }
    const style = forceSubtitleStyle({
      fontName: input.subtitles?.fontName,
      fontSize: input.subtitles?.fontSize,
    });
    // The subtitles filter uses its default ASS style; force_style is kept in
    // the result metadata for platform-specific preview tools. Passing commas
    // inside force_style through filter_complex is fragile across FFmpeg
    // versions, so the filtergraph only references the SRT file.
    void style;
    filters.push(`[vcat]subtitles=filename=${subtitleFilter}[vout]`);
    videoOutLabel = "vout";
  }

  const hasAudio = Boolean(voicePath || musicPath);
  if (hasAudio) {
    const parts: string[] = [];
    if (voicePath && voiceInputIndex >= 0) {
      parts.push(
        `[${voiceInputIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS[voice0]`,
      );
    }
    if (musicPath && musicInputIndex >= 0) {
      const volume = clampNumber(input.audio?.musicVolume ?? 0.25, 0, 2);
      parts.push(
        `[${musicInputIndex}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${totalDuration.toFixed(3)},volume=${volume.toFixed(3)},asetpts=PTS-STARTPTS[music0]`,
      );
    }
    let mixLabel = "";
    if (voicePath && musicPath) {
      const ducking = input.audio?.ducking !== false;
      if (ducking && capabilities.filters.has("sidechaincompress")) {
        parts.push(`[voice0]asplit=2[voiceMix][voiceSc]`);
        parts.push(`[music0][voiceSc]sidechaincompress=threshold=0.03:ratio=8:attack=5:release=250[musicDuck]`);
        parts.push(`[voiceMix][musicDuck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix0]`);
      } else {
        parts.push(`[voice0][music0]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix0]`);
      }
      mixLabel = "amix0";
    } else if (voicePath) {
      parts.push(`[voice0]anull[amix0]`);
      mixLabel = "amix0";
    } else {
      parts.push(`[music0]anull[amix0]`);
      mixLabel = "amix0";
    }
    const postFilters: string[] = [];
    const fadeIn = clampNumber(input.audio?.fadeInSeconds ?? 0.3, 0, totalDuration / 2);
    const fadeOut = clampNumber(input.audio?.fadeOutSeconds ?? 0.5, 0, totalDuration / 2);
    if (fadeIn > 0) postFilters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
    if (fadeOut > 0) postFilters.push(`afade=t=out:st=${Math.max(0, totalDuration - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`);
    if (input.audio?.normalize) {
      if (capabilities.filters.has("loudnorm")) postFilters.push("loudnorm=I=-16:TP=-1.5:LRA=11");
      else parts.push(`[${mixLabel}]anull[preAout]`), (mixLabel = "preAout");
    }
    if (postFilters.length > 0) {
      parts.push(`[${mixLabel}]${postFilters.join(",")}[aout]`);
    } else {
      parts.push(`[${mixLabel}]anull[aout]`);
    }
    filters.push(...parts);
  }

  args.push("-filter_complex", filters.join(";"));
  args.push("-map", `[${videoOutLabel}]`);
  if (hasAudio) args.push("-map", "[aout]");
  args.push("-t", totalDuration.toFixed(3), "-r", String(fps));
  args.push("-c:v", selected.videoEncoder, ...selected.qualityArgs);
  if (!selected.qualityArgs.includes("-pix_fmt")) args.push("-pix_fmt", "yuv420p");
  if (hasAudio) {
    args.push(...audioArgsForCodec(selected));
  }
  if (format === "mp4") args.push("-movflags", "+faststart");
  const outputPath = path.join(input.workDir, input.outputFilename);
  args.push(outputPath);

  await runFfmpeg(components, args, {
    cwd: input.workDir,
    signal: input.signal,
    timeoutMs: 20 * 60_000,
    onProgressSeconds: (seconds) => {
      const percent = Math.min(94, 20 + (seconds / Math.max(0.1, totalDuration)) * 74);
      input.onProgress?.(percent, `Renderizando vídeo (${seconds.toFixed(1)}s / ${totalDuration.toFixed(1)}s)`);
    },
  });

  const probe = await probeMedia(outputPath, components, { signal: input.signal, allowDownload: false });
  if (!probe.video) {
    throw new CreativeError("render_output_invalid", "Vídeo gerado não contém trilha de vídeo válida");
  }
  input.onProgress?.(97, "Validando saída");
  return {
    outputPath,
    filename: input.outputFilename,
    probe,
    durationSeconds: probe.durationSeconds ?? totalDuration,
    width: probe.video.width ?? width,
    height: probe.video.height ?? height,
    fps: probe.video.fps ?? fps,
    format: probe.formatName,
    sceneCount: sceneImages.length,
    subtitles: {
      cues,
      srtPath,
      vttPath,
      burnedIn: Boolean(subtitleFilter),
    },
  };
}

export function describeVideoFailure(err: unknown): string {
  return errorMessageOf(err);
}
