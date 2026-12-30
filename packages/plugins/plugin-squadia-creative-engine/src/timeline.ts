import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ArtDirectionPlan } from "./art-direction.js";
import type { ComponentManager } from "./components.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import {
  audioArgsForCodec,
  getFfmpegCapabilities,
  probeMedia,
  resolveFfmpeg,
  runFfmpeg,
  selectEncoders,
  type VideoCodecPreference,
} from "./media.js";
import { spawnProcess } from "./process-runner.js";
import { buildStarterScene, type StarterSceneContent } from "./scene-builder.js";
import {
  prepareScene,
  renderSceneSvg,
  type ResolvedSceneImage,
  type SceneAssetMap,
  type SceneDocument,
  type SceneNode,
  type SceneTheme,
} from "./scene-graph.js";
import { formatSrt, formatVtt, normalizeCues, type SubtitleCue } from "./subtitles.js";
import { renderSvgToPng, escapeXml } from "./svg.js";
import type { BrandKit, JsonObject } from "./types.js";

export type EasingName = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "ease-out-cubic" | "ease-out-expo" | "ease-out-back";
export type TransitionType = "cut" | "fade" | "slide-left" | "wipe-left";
export type MotionType = "none" | "fade" | "slide-up" | "slide-left" | "zoom" | "pulse";

export interface SceneAnimation {
  targetId?: string;
  property: "opacity" | "x" | "y" | "scale" | "rotation" | "fontSize";
  from?: number;
  to?: number;
  startPct?: number;
  endPct?: number;
  easing?: EasingName;
}

export interface StoryboardScene {
  id: string;
  title: string;
  purpose?: string;
  shot?: string;
  camera?: string;
  lighting?: string;
  subject?: string;
  imagePrompt?: string;
  negativePrompt?: string;
  referenceAssetIds?: string[];
  continuity?: { seed?: number; palette?: string[]; fonts?: { heading?: string; body?: string }; characterRefs?: string[]; sourceAnalysisId?: string | null; referenceTechnique?: string };
  narration: string;
  onScreen: {
    title?: string;
    subtitle?: string;
    body?: string;
    eyebrow?: string;
    badge?: string;
    cta?: string;
  };
  durationSeconds: number;
  transition: TransitionType;
  transitionSeconds: number;
  motion: MotionType;
  motionIntensity?: number;
  backgroundImage?: StarterSceneContent["backgroundImage"];
  scene?: SceneDocument;
  animations?: SceneAnimation[];
  metadata?: JsonObject;
}

export interface VideoStoryboard {
  schema: "squadia.storyboard.v1";
  id?: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  scenes: StoryboardScene[];
  subtitles: { enabled: boolean; cues: SubtitleCue[] };
  audio: { voiceVolume: number; musicVolume: number; ducking?: boolean };
  artDirectionId?: string;
  metadata?: JsonObject;
}

export interface BuildStoryboardInput {
  brand: BrandKit;
  plan: ArtDirectionPlan;
  name?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationSeconds?: number;
  title?: string;
  subtitle?: string;
  cta?: string;
  eyebrow?: string;
  script?: string;
  narrationScript?: string;
  scenes?: unknown[];
  subtitles?: boolean;
  voiceVolume?: number;
  musicVolume?: number;
  artDirectionId?: string;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function applyEasing(name: EasingName | undefined, t: number): number {
  const p = clampNumber(t, 0, 1);
  switch (name) {
    case "linear": return p;
    case "ease-in": return p * p;
    case "ease-out": return 1 - (1 - p) ** 2;
    case "ease-in-out": return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    case "ease-out-expo": return p >= 1 ? 1 : 1 - 2 ** (-10 * p);
    case "ease-out-back": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
    }
    case "ease-out-cubic":
    default: return 1 - (1 - p) ** 3;
  }
}

function splitScriptIntoSentences(script: string): string[] {
  const cleaned = script.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/(?<=[.!?;:])\s+/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

function groupSentences(sentences: string[], maxScenes: number): string[][] {
  if (sentences.length <= maxScenes) return sentences.map((sentence) => [sentence]);
  const groups: string[][] = [];
  const perGroup = Math.ceil(sentences.length / maxScenes);
  for (let i = 0; i < sentences.length; i += perGroup) groups.push(sentences.slice(i, i + perGroup));
  return groups.slice(0, maxScenes);
}

function estimateDurationForNarration(text: string, wordsPerSecond = 2.6): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return clampNumber(words / wordsPerSecond, 2, 8);
}

/**
 * Builds a cinematic storyboard: beats (hook → context → solution → proof →
 * CTA), on-screen copy, narration lines synchronized by estimated duration,
 * transitions/keyframes, and subtitle cues. Persistable as structured JSON.
 */
export function buildStoryboard(input: BuildStoryboardInput): VideoStoryboard {
  const plan = input.plan;
  const width = clampNumber(Math.round(input.width ?? 1080), 64, 4096);
  const height = clampNumber(Math.round(input.height ?? 1920), 64, 4096);
  const fps = clampNumber(Math.round(input.fps ?? 30), 8, 60);
  const name = input.name || input.title || plan.name;
  if (Array.isArray(input.scenes) && input.scenes.length > 0) {
    const scenes: StoryboardScene[] = input.scenes.slice(0, 20).map((raw, index) => {
      const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
      const onScreen = record.onScreen && typeof record.onScreen === "object" ? record.onScreen as StoryboardScene["onScreen"] : {
        title: typeof record.onScreenTitle === "string" ? record.onScreenTitle : typeof record.title === "string" ? record.title : undefined,
        subtitle: typeof record.onScreenSubtitle === "string" ? record.onScreenSubtitle : undefined,
        body: typeof record.onScreenBody === "string" ? record.onScreenBody : undefined,
        eyebrow: typeof record.onScreenEyebrow === "string" ? record.onScreenEyebrow : undefined,
        cta: typeof record.onScreenCta === "string" ? record.onScreenCta : undefined,
      };
      const narration = String(record.narration ?? record.voiceover ?? "").trim();
      const duration = clampNumber(Number(record.durationSeconds) || (narration ? estimateDurationForNarration(narration) : 3), 0.5, 30);
      return {
        id: typeof record.id === "string" ? record.id : `scene-${index + 1}`,
        title: String(record.title ?? onScreen.title ?? `Cena ${index + 1}`),
        purpose: typeof record.purpose === "string" ? record.purpose : undefined,
        shot: typeof record.shot === "string" ? record.shot : undefined,
        camera: typeof record.camera === "string" ? record.camera : undefined,
        lighting: typeof record.lighting === "string" ? record.lighting : undefined,
        subject: typeof record.subject === "string" ? record.subject : undefined,
        imagePrompt: typeof record.imagePrompt === "string" ? record.imagePrompt : undefined,
        negativePrompt: typeof record.negativePrompt === "string" ? record.negativePrompt : undefined,
        referenceAssetIds: Array.isArray(record.referenceAssetIds) ? record.referenceAssetIds.map(String).filter(Boolean) : undefined,
        continuity: record.continuity && typeof record.continuity === "object" && !Array.isArray(record.continuity)
          ? record.continuity as StoryboardScene["continuity"]
          : undefined,
        narration,
        onScreen,
        durationSeconds: Math.round(duration * 100) / 100,
        transition: ["cut", "fade", "slide-left", "wipe-left"].includes(String(record.transition)) ? record.transition as TransitionType : (index === 0 ? "cut" : "fade"),
        transitionSeconds: clampNumber(Number(record.transitionSeconds) || 0.45, 0.05, 2),
        motion: ["none", "fade", "slide-up", "slide-left", "zoom", "pulse"].includes(String(record.motion)) ? record.motion as MotionType : (index === 0 ? "slide-up" : "fade"),
        motionIntensity: typeof record.motionIntensity === "number" ? record.motionIntensity : undefined,
        backgroundImage: record.backgroundImage as StarterSceneContent["backgroundImage"],
        scene: record.scene && typeof record.scene === "object" && !Array.isArray(record.scene) ? record.scene as SceneDocument : undefined,
        animations: Array.isArray(record.animations) ? record.animations as SceneAnimation[] : undefined,
      };
    });
    const total = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
    const cues = buildCuesFromScenes(scenes);
    return {
      schema: "squadia.storyboard.v1",
      id: typeof (input.scenes[0] as Record<string, unknown> | undefined)?.storyboardId === "string" ? undefined : undefined,
      name,
      width, height, fps,
      durationSeconds: Math.round(total * 100) / 100,
      scenes,
      subtitles: { enabled: input.subtitles !== false, cues },
      audio: { voiceVolume: input.voiceVolume ?? 1, musicVolume: input.musicVolume ?? 0.22, ducking: true },
      artDirectionId: input.artDirectionId ?? plan.id,
      metadata: { generatedBy: "buildStoryboard", segment: plan.segment, conceptName: plan.conceptName },
    };
  }
  const script = (input.narrationScript ?? input.script ?? "").trim();
  const sentences = splitScriptIntoSentences(script);
  let groups = groupSentences(sentences, 5);
  const title = (input.title ?? plan.brief.headline ?? plan.conceptName).trim();
  const subtitle = (input.subtitle ?? plan.brief.offer ?? plan.brief.objective ?? "").trim();
  const cta = (input.cta ?? plan.brief.callToAction ?? "Saiba mais").trim();
  const eyebrow = (input.eyebrow ?? plan.segmentLabel).trim();
  const beats: Array<{ title: string; narration?: string; body?: string; cta?: string; eyebrow?: string; shot: string }> = [];
  if (groups.length === 0) {
    beats.push(
      { title: title || plan.conceptName, eyebrow, body: subtitle || undefined, shot: "Hook visual com a promessa principal em tipografia grande e produto/cena em destaque" },
      { title: "O problema que você reconhece", body: plan.brief.audience ? `Para ${plan.brief.audience}: o desafio do dia a dia que trava resultados.` : "O desafio real que trava resultados no dia a dia.", shot: "Cena de contexto/problema com enquadramento documental e luz natural" },
      { title: plan.brief.product || plan.brief.offer || "A solução em ação", body: subtitle || "Como funciona, em uma frase clara e concreta.", shot: "Demonstração do produto/serviço em uso com movimento de câmera lateral" },
      { title: cta, body: "Próximo passo simples e direto.", cta, shot: "Fechamento com CTA em bloco sólido de alto contraste e logo" },
    );
  } else {
    const laidOut = groups.map((group, index) => {
      const narration = group.join(" ");
      if (index === 0) return { title, narration, body: subtitle || undefined, eyebrow, shot: "Hook visual: promessa principal em tipografia grande sobre composição da direção de arte" };
      if (index === groups.length - 1 && groups.length > 2) return { title: cta, narration, body: index === 1 ? subtitle || undefined : undefined, cta, shot: "Fechamento: CTA e marca com contraste forte e transição de saída" };
      const firstSentence = group[0]!.replace(/[.!?]+$/, "");
      return { title: firstSentence.length > 70 ? `${firstSentence.slice(0, 67)}…` : firstSentence, narration, body: group.slice(1).join(" ") || undefined, shot: `Cena ${index + 1}: ilustrar "${narration.slice(0, 80)}" com enquadramento ${plan.photography.framing.split(";")[0]}` };
    });
    beats.push(...laidOut);
  }
  const transitions: TransitionType[] = ["cut", "fade", "slide-left", "wipe-left"];
  const scenes: StoryboardScene[] = beats.slice(0, 8).map((beat, index) => {
    const duration = beat.narration ? estimateDurationForNarration(beat.narration) : (index === 0 ? 2.8 : 2.6);
    const motion: MotionType = plan.motion.pacing === "energetic" ? (index % 2 === 0 ? "zoom" : "slide-up") : plan.motion.pacing === "calm" ? "fade" : (index % 2 === 0 ? "slide-up" : "fade");
    return {
      id: `scene-${index + 1}`,
      title: beat.title,
      shot: beat.shot,
      narration: beat.narration ?? "",
      onScreen: { title: beat.title, subtitle: beat.body, body: index > 0 && beat.body ? undefined : undefined, eyebrow: beat.eyebrow, cta: beat.cta },
      durationSeconds: Math.round(duration * 100) / 100,
      transition: index === 0 ? "cut" : transitions[(index % (transitions.length - 1)) + 1] ?? "fade",
      transitionSeconds: plan.motion.pacing === "energetic" ? 0.25 : 0.5,
      motion,
      motionIntensity: plan.motion.pacing === "calm" ? 0.6 : 1,
    };
  });
  const total = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  const cues = buildCuesFromScenes(scenes);
  return {
    schema: "squadia.storyboard.v1",
    name,
    width, height, fps,
    durationSeconds: Math.round(total * 100) / 100,
    scenes,
    subtitles: { enabled: input.subtitles !== false, cues },
    audio: { voiceVolume: input.voiceVolume ?? 1, musicVolume: input.musicVolume ?? 0.22, ducking: true },
    artDirectionId: input.artDirectionId ?? plan.id,
    metadata: { generatedBy: "buildStoryboard", segment: plan.segment, conceptName: plan.conceptName, beats: beats.length, scriptDriven: groups.length > 0 },
  };
}

export function buildCuesFromScenes(scenes: StoryboardScene[], maxCharsPerCue = 86): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let cursor = 0;
  for (const scene of scenes) {
    const narration = scene.narration.trim();
    if (narration) {
      const pieces: string[] = [];
      let current = "";
      for (const word of narration.split(/\s+/)) {
        if ((current + " " + word).trim().length > maxCharsPerCue && current) {
          pieces.push(current.trim());
          current = word;
        } else current = `${current} ${word}`.trim();
      }
      if (current.trim()) pieces.push(current.trim());
      const totalChars = pieces.reduce((sum, piece) => sum + piece.length, 0) || 1;
      let t = cursor;
      for (const piece of pieces) {
        const share = scene.durationSeconds * (piece.length / totalChars);
        cues.push({ start: Math.round(t * 100) / 100, end: Math.round((t + share) * 100) / 100, text: piece });
        t += share;
      }
    }
    cursor += scene.durationSeconds;
  }
  return normalizeCues(cues);
}

export function normalizeStoryboard(raw: unknown): VideoStoryboard {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CreativeError("invalid_storyboard", "Storyboard inválido");
  }
  const input = raw as VideoStoryboard;
  if (input.schema !== "squadia.storyboard.v1" || !Array.isArray(input.scenes) || input.scenes.length === 0) {
    throw new CreativeError("invalid_storyboard", "Storyboard deve usar schema squadia.storyboard.v1 e conter cenas");
  }
  return input;
}

export async function renderStoryboardFrames(input: {
  storyboard: VideoStoryboard;
  plan: ArtDirectionPlan;
  brand: BrandKit;
  workDir: string;
  components: ComponentManager;
  outputPath: string;
  format?: "mp4" | "webm";
  quality?: "draft" | "standard" | "high";
  videoCodec?: VideoCodecPreference;
  hardwareAcceleration?: "auto" | "none";
  narrationPath?: string | null;
  musicPath?: string | null;
  testFrameBudget?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number, label?: string) => void;
  resolveImage?: (source: unknown, key: string) => Promise<{ buffer: Buffer; sha256?: string } | null>;
  logoImage?: import("./scene-graph.js").SceneImageSource | string | null;
  productImage?: import("./scene-graph.js").SceneImageSource | string | null;
}): Promise<{
  outputPath: string;
  durationSeconds: number;
  framesRendered: number;
  width: number;
  height: number;
  fps: number;
  format: "mp4" | "webm";
  codec: { videoEncoder: string; audioEncoder: string; hardwareAccelerated: boolean };
  srt: string;
  vtt: string;
  sceneSnapshots: Array<{ sceneId: string; durationSeconds: number; text: string }>;
}> {
  const { storyboard, plan, brand, components, workDir, outputPath } = input;
  const fps = storyboard.fps;
  const width = storyboard.width;
  const height = storyboard.height;
  const format = input.format ?? "mp4";
  const quality = input.quality ?? "standard";
  const totalDuration = storyboard.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  if (totalDuration <= 0) throw new CreativeError("invalid_storyboard", "Storyboard sem duração");
  const theme: SceneTheme = {
    palette: { ...plan.color.palette },
    fonts: { heading: plan.typography.headingFont, body: plan.typography.bodyFont },
    artDirection: plan,
  };
  await mkdir(workDir, { recursive: true });
  const ffmpeg = await resolveFfmpeg(components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const selected = selectEncoders(capabilities, {
    format,
    videoCodec: input.videoCodec ?? "auto",
    quality,
    hardwareAcceleration: input.hardwareAcceleration ?? "auto",
  });
  const subtitleCues = storyboard.subtitles?.enabled === false ? [] : (storyboard.subtitles?.cues?.length ? storyboard.subtitles.cues : buildCuesFromScenes(storyboard.scenes));
  const srt = formatSrt(subtitleCues);
  const vtt = formatVtt(subtitleCues);
  const srtPath = path.join(workDir, "timeline-subtitles.srt");
  await writeFile(srtPath, srt, "utf8");

  // Prepare scene documents for each storyboard scene and pre-resolve assets once.
  const sceneDocs: SceneDocument[] = [];
  const assetMaps: SceneAssetMap[] = [];
  const sceneTexts: string[] = [];
  for (let index = 0; index < storyboard.scenes.length; index += 1) {
    const scene = storyboard.scenes[index]!;
    let doc: SceneDocument;
    if (scene.scene) {
      doc = { ...scene.scene, width: scene.scene.width || width, height: scene.scene.height || height, theme: scene.scene.theme ?? theme } as SceneDocument;
    } else {
      const scenePlan = input.productImage
        ? { ...plan, composition: { ...plan.composition, layoutStyle: "editorial-left" as const } }
        : plan;
      const built = await buildStarterScene({
        plan: scenePlan, brand, width, height, name: scene.title,
        content: {
          title: scene.onScreen.title ?? scene.title,
          subtitle: scene.onScreen.subtitle,
          body: scene.onScreen.body,
          eyebrow: scene.onScreen.eyebrow,
          badge: scene.onScreen.badge,
          cta: scene.onScreen.cta,
          backgroundImage: scene.backgroundImage,
          ...(input.productImage ? { productImage: input.productImage } : {}),
          ...(input.logoImage ? { logoImage: input.logoImage } : {}),
        },
      });
      doc = built.scene;
      doc.artDirectionId = plan.id;
    }
    const assets = new Map<string, ResolvedSceneImage>();
    if (input.resolveImage) {
      const { normalizeScene, resolveSceneAssets } = await import("./scene-graph.js");
      const normalized = normalizeScene(doc, theme);
      const resolved = await resolveSceneAssets(normalized, input.resolveImage as never);
      for (const [key, value] of resolved) assets.set(key, value);
    }
    sceneDocs.push(doc);
    assetMaps.push(assets);
    sceneTexts.push(scene.onScreen.title ?? scene.title);
  }

  const transitions = new Set(["fade", "slide-left", "wipe-left"]);
  const outputArgs: string[] = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y", "-f", "image2pipe", "-vcodec", "png", "-framerate", String(fps), "-i", "-"];
  let musicIdx = -1;
  let voiceIdx = -1;
  let nextInput = 1;
  if (input.musicPath) {
    outputArgs.push("-stream_loop", "-1", "-i", input.musicPath);
    musicIdx = nextInput; nextInput += 1;
  }
  if (input.narrationPath) {
    outputArgs.push("-i", input.narrationPath);
    voiceIdx = nextInput; nextInput += 1;
  }
  const videoFilters: string[] = [];
  const subtitlesEnabled = subtitleCues.length > 0 && capabilities.filters.has("subtitles");
  const escapedSrt = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
  if (subtitlesEnabled) videoFilters.push(`subtitles=filename=${escapedSrt}`);
  const audioVolumes = storyboard.audio ?? { voiceVolume: 1, musicVolume: 0.22 };
  const audioParts: string[] = [];
  let audioLabel: string | null = null;
  if (voiceIdx >= 0 || musicIdx >= 0) {
    if (voiceIdx >= 0 && musicIdx >= 0) {
      audioParts.push(`[${musicIdx}:a]volume=${clampNumber(audioVolumes.musicVolume ?? 0.22, 0, 1).toFixed(2)}[m]`);
      audioParts.push(`[${voiceIdx}:a]volume=${clampNumber(audioVolumes.voiceVolume ?? 1, 0, 2).toFixed(2)}[v]`);
      audioParts.push(`[v][m]amix=inputs=2:duration=longest:dropout_transition=0,alimiter=limit=0.95[aout]`);
      audioLabel = "aout";
    } else if (voiceIdx >= 0) {
      audioParts.push(`[${voiceIdx}:a]volume=${clampNumber(audioVolumes.voiceVolume ?? 1, 0, 2).toFixed(2)},apad[aout]`);
      audioLabel = "aout";
    } else {
      audioParts.push(`[${musicIdx}:a]volume=${clampNumber(audioVolumes.musicVolume ?? 0.22, 0, 1).toFixed(2)}[aout]`);
      audioLabel = "aout";
    }
  }
  const commandFilters = [...audioParts];
  if (videoFilters.length > 0) {
    commandFilters.push(`[0:v]${videoFilters.join(",")}[vout]`);
  } else {
    commandFilters.push(`[0:v]null[vout]`);
  }
  outputArgs.push("-filter_complex", commandFilters.join(";"), "-map", "[vout]");
  if (audioLabel) {
    outputArgs.push("-map", `[${audioLabel}]`, ...audioArgsForCodec(selected));
  }
  outputArgs.push("-c:v", selected.videoEncoder, ...selected.qualityArgs);
  if (!selected.qualityArgs.includes("-pix_fmt")) outputArgs.push("-pix_fmt", "yuv420p");
  if (format === "mp4") outputArgs.push("-movflags", "+faststart");
  outputArgs.push("-r", String(fps), "-t", totalDuration.toFixed(3), outputPath);

  const handle = spawnProcess(ffmpeg.path, outputArgs, { cwd: workDir, timeoutMs: 20 * 60_000, signal: input.signal });
  let stderrTail = "";
  handle.child.stderr.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString("utf8")).slice(-3000);
  });
  handle.child.stdout.on("data", () => { /* progress parser not needed */ });
  const stdin = handle.child.stdin;
  if (!stdin) throw new CreativeError("ffmpeg_pipe_unavailable", "FFmpeg não aceitou pipe de entrada");
  const writeFrame = async (frame: Buffer): Promise<void> => {
    if (handle.child.exitCode !== null) return;
    if (!stdin.write(frame)) await once(stdin, "drain").catch(() => undefined);
  };

  let framesRendered = 0;
  let previousFinalFrame: Buffer | null = null;
  const totalFrames = Math.max(1, Math.round(totalDuration * fps));
  const frameBudget = input.testFrameBudget ?? Number.POSITIVE_INFINITY;
  try {
    for (let sceneIndex = 0; sceneIndex < storyboard.scenes.length; sceneIndex += 1) {
      const scene = storyboard.scenes[sceneIndex]!;
      const doc = sceneDocs[sceneIndex]!;
      const assets = assetMaps[sceneIndex]!;
      const sceneFrames = Math.max(1, Math.round(scene.durationSeconds * fps));
      const transitionSeconds = sceneIndex > 0 && transitions.has(scene.transition) ? Math.min(scene.transitionSeconds, scene.durationSeconds * 0.5) : 0;
      const transitionFrames = Math.round(transitionSeconds * fps);
      const prevFrame = previousFinalFrame;
      let lastRendered: Buffer | null = null;
      for (let f = 0; f < sceneFrames; f += 1) {
        if (framesRendered >= frameBudget) break;
        if (input.signal?.aborted) throw new CreativeError("job_canceled", "Renderização do vídeo cancelada");
        const progress = sceneFrames <= 1 ? 1 : f / (sceneFrames - 1);
        const animated = applySceneAnimations(doc, progress, scene.motion, scene.motionIntensity ?? 1, scene.animations ?? []);
        const prep = await prepareScene(animated, { theme, assets });
        const svg = renderSceneSvg(prep);
        let frame = renderSvgToPng(svg, { width, height, fontFamily: theme.fonts.heading });
        if (transitionFrames > 0 && f < transitionFrames && prevFrame) {
          const transitionProgress = (f + 1) / (transitionFrames + 1);
          frame = await blendTransition(prevFrame, frame, transitionProgress, scene.transition, width, height);
        }
        // Ensure consistent raw size expected by the encoder.
        const meta = await sharp(frame).metadata();
        if (meta.width !== width || meta.height !== height) {
          frame = await sharp(frame).resize(width, height, { fit: "fill" }).png().toBuffer();
        }
        await writeFrame(frame);
        framesRendered += 1;
        lastRendered = frame;
        if (framesRendered % Math.max(1, Math.floor(fps / 2)) === 0 || f === sceneFrames - 1) {
          input.onProgress?.(Math.min(92, (framesRendered / totalFrames) * 90), `Renderizando cena ${sceneIndex + 1}/${storyboard.scenes.length} (${framesRendered}/${totalFrames} frames)`);
        }
      }
      if (lastRendered) previousFinalFrame = lastRendered;
      if (framesRendered >= frameBudget) break;
    }
    stdin.end();
    const result = await handle.result;
    if (result.exitCode !== 0) {
      throw new CreativeError("video_render_failed", `FFmpeg falhou ao montar o vídeo (exit ${result.exitCode}): ${stderrTail.slice(-800)}`);
    }
    const probe = await probeMedia(outputPath, components, { signal: input.signal, allowDownload: false }).catch(() => null);
    input.onProgress?.(96, "Validando vídeo renderizado");
    return {
      outputPath,
      durationSeconds: probe?.durationSeconds ?? totalDuration,
      framesRendered,
      width,
      height,
      fps,
      format,
      codec: { videoEncoder: selected.videoEncoder, audioEncoder: selected.audioEncoder, hardwareAccelerated: selected.hardwareAccelerated },
      srt,
      vtt,
      sceneSnapshots: storyboard.scenes.map((scene, index) => ({ sceneId: scene.id, durationSeconds: scene.durationSeconds, text: sceneTexts[index] ?? scene.title })),
    };
  } catch (err) {
    if (!stdin.destroyed) stdin.destroy();
    handle.child.kill("SIGKILL");
    throw err instanceof CreativeError ? err : new CreativeError("video_render_failed", `Falha ao renderizar timeline: ${errorMessageOf(err)}`);
  }
}

function cloneScene(scene: SceneDocument): SceneDocument {
  return JSON.parse(JSON.stringify(scene)) as SceneDocument;
}

function walkNodes(nodes: SceneNode[], fn: (node: SceneNode, parent: SceneNode | null, index: number) => void, parent: SceneNode | null = null): void {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    fn(node, parent, index);
    if (node.type === "group" || node.type === "frame") walkNodes(node.children, fn, node);
  }
}

export function applySceneAnimations(scene: SceneDocument, progress: number, motion: MotionType, intensity: number, animations: SceneAnimation[]): SceneDocument {
  if (motion === "none" && animations.length === 0) return scene;
  const animated = cloneScene(scene);
  const enter = applyEasing("ease-out-cubic", clampNumber(progress / 0.28, 0, 1));
  const exitStart = 0.86;
  const exit = progress > exitStart ? applyEasing("ease-in-out", (progress - exitStart) / (1 - exitStart)) : 0;
  const motionAmount = clampNumber(intensity, 0, 2);
  walkNodes(animated.layers, (node) => {
    if (node.role === "background" || node.role === "decoration" || node.role === "panel") return;
    if (motion === "fade") {
      node.opacity = (node.opacity ?? 1) * enter * (1 - exit * 0.65);
    } else if (motion === "slide-up") {
      node.y = (node.y ?? 0) + (1 - enter) * animated.height * 0.07 * motionAmount;
      node.opacity = (node.opacity ?? 1) * Math.max(0.15, enter) * (1 - exit * 0.5);
    } else if (motion === "slide-left") {
      node.x = (node.x ?? 0) - (1 - enter) * animated.width * 0.07 * motionAmount;
      node.opacity = (node.opacity ?? 1) * Math.max(0.15, enter) * (1 - exit * 0.5);
    } else if (motion === "zoom") {
      const scale = 0.93 + 0.07 * enter;
      node.scale = (node.scale ?? 1) * scale;
      node.opacity = (node.opacity ?? 1) * Math.max(0.1, enter);
    } else if (motion === "pulse") {
      const scale = 1 + Math.sin(progress * Math.PI * 4) * 0.015 * motionAmount;
      node.scale = (node.scale ?? 1) * scale;
    }
  });
  for (const animation of animations) {
    const start = clampNumber(animation.startPct ?? 0, 0, 100) / 100;
    const end = clampNumber(animation.endPct ?? 100, 0, 100) / 100;
    const local = end > start ? clampNumber((progress - start) / (end - start), 0, 1) : progress >= start ? 1 : 0;
    const eased = applyEasing(animation.easing ?? "ease-out-cubic", local);
    walkNodes(animated.layers, (node) => {
      if (animation.targetId && node.id !== animation.targetId) return;
      const current = animation.property === "scale"
        ? (node.scale ?? 1)
        : animation.property === "opacity"
          ? (node.opacity ?? 1)
          : animation.property === "fontSize" && node.type === "text"
            ? (node.fontSize ?? 24)
            : (node as unknown as Record<string, number>)[animation.property] ?? 0;
      const from = animation.from ?? (animation.property === "opacity" || animation.property === "scale" ? current : current);
      const to = animation.to ?? current;
      const value = from + (to - from) * eased;
      if (animation.property === "fontSize" && node.type === "text") node.fontSize = Math.max(8, value);
      else (node as unknown as Record<string, number>)[animation.property] = value;
    });
  }
  return animated;
}

async function blendTransition(previous: Buffer, current: Buffer, progress: number, type: TransitionType, width: number, height: number): Promise<Buffer> {
  const p = clampNumber(progress, 0, 1);
  const prevUri = `data:image/png;base64,${previous.toString("base64")}`;
  const currUri = `data:image/png;base64,${current.toString("base64")}`;
  let svg: string;
  if (type === "slide-left") {
    const offset = Math.round(p * width);
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#000"/><image href="${prevUri}" x="${-offset}" y="0" width="${width}" height="${height}"/><image href="${currUri}" x="${width - offset}" y="0" width="${width}" height="${height}"/></svg>`;
  } else if (type === "wipe-left") {
    const reveal = Math.round(p * width);
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image href="${prevUri}" x="0" y="0" width="${width}" height="${height}"/><defs><clipPath id="wipe"><rect x="0" y="0" width="${reveal}" height="${height}"/></clipPath></defs><g clip-path="url(#wipe)"><image href="${currUri}" x="0" y="0" width="${width}" height="${height}"/></g></svg>`;
  } else {
    // fade: previous fades out over current
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image href="${currUri}" x="0" y="0" width="${width}" height="${height}"/><image href="${prevUri}" x="0" y="0" width="${width}" height="${height}" opacity="${(1 - p).toFixed(3)}"/></svg>`;
  }
  return renderSvgToPng(svg, { width, height });
}

export function storyboardSummary(storyboard: VideoStoryboard): JsonObject {
  return {
    schema: storyboard.schema,
    name: storyboard.name,
    width: storyboard.width,
    height: storyboard.height,
    fps: storyboard.fps,
    durationSeconds: storyboard.durationSeconds,
    sceneCount: storyboard.scenes.length,
    scenes: storyboard.scenes.map((scene) => ({
      id: scene.id,
      title: scene.title,
      narration: scene.narration,
      durationSeconds: scene.durationSeconds,
      transition: scene.transition,
      motion: scene.motion,
      shot: scene.shot ?? null,
    })),
    subtitles: { enabled: storyboard.subtitles.enabled, cueCount: storyboard.subtitles.cues.length },
    audio: storyboard.audio,
    artDirectionId: storyboard.artDirectionId ?? null,
  };
}

/**
 * Assembles per-scene generative video clips into a final MP4 with xfade
 * transitions (when available), narration/music mixing and subtitle burn-in.
 */
export async function assembleVideoClips(input: {
  clips: Array<{ sceneId: string; filePath: string; durationSeconds: number; transition?: string; transitionSeconds?: number }>;
  storyboard?: VideoStoryboard | null;
  width: number;
  height: number;
  fps: number;
  components: ComponentManager;
  outputPath: string;
  workDir: string;
  narrationPath?: string | null;
  musicPath?: string | null;
  subtitlesEnabled?: boolean;
  signal?: AbortSignal;
  onProgress?: (percent: number, label?: string) => void;
}): Promise<{
  outputPath: string;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  format: "mp4";
  codec: { videoEncoder: string; audioEncoder: string; hardwareAccelerated: boolean };
  srt: string;
  vtt: string;
  sceneSnapshots: Array<{ sceneId: string; durationSeconds: number; text: string }>;
}> {
  if (!input.clips.length) throw new CreativeError("clips_required", "Nenhum clipe generativo informado para montagem.");
  const width = Math.max(16, Math.round(input.width));
  const height = Math.max(16, Math.round(input.height));
  const fps = Math.max(1, Math.min(60, Math.round(input.fps)));
  const workDir = input.workDir;
  await mkdir(workDir, { recursive: true });
  const ffmpeg = await resolveFfmpeg(input.components, { signal: input.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, input.signal);
  const selected = selectEncoders(capabilities, { format: "mp4", videoCodec: "auto", quality: "standard", hardwareAcceleration: "auto" });
  const storyboard = input.storyboard ?? null;
  const cues = storyboard?.subtitles?.enabled === false ? [] : (storyboard?.subtitles?.cues?.length ? storyboard.subtitles.cues : []);
  const srt = formatSrt(cues);
  const vtt = formatVtt(cues);
  const srtPath = path.join(workDir, "clips-subtitles.srt");
  if (cues.length > 0) await writeFile(srtPath, srt, "utf8");

  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y"];
  for (const clip of input.clips) args.push("-i", clip.filePath);
  const nextInput = input.clips.length;
  let narrationIdx = -1;
  let musicIdx = -1;
  let cursorInput = nextInput;
  if (input.musicPath) { args.push("-stream_loop", "-1", "-i", input.musicPath); musicIdx = cursorInput; cursorInput += 1; }
  if (input.narrationPath) { args.push("-i", input.narrationPath); narrationIdx = cursorInput; cursorInput += 1; }

  const filterParts: string[] = [];
  const durations = input.clips.map((clip, index) => {
    const scene = storyboard?.scenes.find((entry) => entry.id === clip.sceneId) ?? storyboard?.scenes[index];
    return Math.max(0.25, Number(clip.durationSeconds || scene?.durationSeconds || 3));
  });
  const canFade = capabilities.filters.has("fade");
  const transitionFor = (index: number): { transition: string; seconds: number } => {
    const clip = input.clips[index]!;
    const scene = storyboard?.scenes.find((entry) => entry.id === clip.sceneId) ?? storyboard?.scenes[index];
    const transition = scene?.transition && ["cut", "fade", "slide-left", "wipe-left"].includes(scene.transition)
      ? scene.transition
      : (clip.transition && ["cut", "fade", "slide-left", "wipe-left"].includes(clip.transition) ? clip.transition : (index === 0 ? "cut" : "fade"));
    const seconds = Math.min(Number(scene?.transitionSeconds ?? clip.transitionSeconds ?? 0.35), durations[index]! * 0.3);
    return { transition, seconds };
  };
  for (let index = 0; index < input.clips.length; index += 1) {
    const duration = durations[index]!;
    const filters = [
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
      `fps=${fps}`,
      "format=yuv420p",
      `trim=duration=${duration.toFixed(3)}`,
      "setpts=PTS-STARTPTS",
      "setsar=1",
    ];
    if (canFade) {
      const incoming = index > 0 ? transitionFor(index) : null;
      const outgoing = index < input.clips.length - 1 ? transitionFor(index + 1) : null;
      if (incoming && incoming.transition !== "cut" && incoming.seconds > 0) {
        filters.push(`fade=t=in:st=0:d=${incoming.seconds.toFixed(3)}`);
      }
      if (outgoing && outgoing.transition !== "cut" && outgoing.seconds > 0) {
        filters.push(`fade=t=out:st=${Math.max(0, duration - outgoing.seconds).toFixed(3)}:d=${outgoing.seconds.toFixed(3)}`);
      }
    }
    filterParts.push(`[${index}:v]${filters.join(",")}[v${index}]`);
  }
  let videoLabel = "v0";
  let totalDuration = durations[0]!;
  if (input.clips.length > 1) {
    // Concatenate normalized clips with fade transitions at boundaries; duration stays equal to the sum of scenes.
    const concatInputs = input.clips.map((_, index) => `[v${index}]`).join("");
    filterParts.push(`${concatInputs}concat=n=${input.clips.length}:v=1:a=0[vconcat]`);
    videoLabel = "vconcat";
    totalDuration = durations.reduce((sum, value) => sum + value, 0);
  }
  const videoFilters: string[] = [];
  const subtitlesEnabled = cues.length > 0 && capabilities.filters.has("subtitles") && input.subtitlesEnabled !== false;
  if (subtitlesEnabled) {
    const escapedSrt = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
    videoFilters.push(`subtitles=filename=${escapedSrt}`);
  }
  filterParts.push(`[${videoLabel}]${videoFilters.length > 0 ? videoFilters.join(",") : "null"}[vout]`);
  let audioLabel: string | null = null;
  if (narrationIdx >= 0 || musicIdx >= 0) {
    if (narrationIdx >= 0 && musicIdx >= 0) {
      filterParts.push(`[${musicIdx}:a]volume=0.2[m]`);
      filterParts.push(`[${narrationIdx}:a]volume=1[v]`);
      filterParts.push(`[v][m]amix=inputs=2:duration=longest:dropout_transition=0,alimiter=limit=0.95[aout]`);
    } else if (narrationIdx >= 0) {
      filterParts.push(`[${narrationIdx}:a]volume=1,apad[aout]`);
    } else {
      filterParts.push(`[${musicIdx}:a]volume=0.2[aout]`);
    }
    audioLabel = "aout";
  }
  args.push("-filter_complex", filterParts.join(";"), "-map", "[vout]");
  if (audioLabel) args.push("-map", `[${audioLabel}]`, ...audioArgsForCodec(selected));
  args.push("-c:v", selected.videoEncoder, ...selected.qualityArgs);
  if (!selected.qualityArgs.includes("-pix_fmt")) args.push("-pix_fmt", "yuv420p");
  args.push("-movflags", "+faststart", "-r", String(fps), "-t", totalDuration.toFixed(3), input.outputPath);
  input.onProgress?.(20, "Montando clipes generativos com transições e áudio");
  const result = await runFfmpeg(input.components, args, {
    cwd: workDir,
    signal: input.signal,
    timeoutMs: 20 * 60_000,
    onProgressSeconds: (seconds) => {
      if (totalDuration > 0) input.onProgress?.(Math.min(94, 20 + (seconds / totalDuration) * 74), "Montando vídeo generativo");
    },
  });
  if (result.result.exitCode !== 0) {
    throw new CreativeError("video_render_failed", `FFmpeg falhou ao montar clipes generativos: ${(result.result.stderr || result.result.stdout).slice(-600)}`);
  }
  const probe = await probeMedia(input.outputPath, input.components, { signal: input.signal, allowDownload: false }).catch(() => null);
  return {
    outputPath: input.outputPath,
    durationSeconds: probe?.durationSeconds ?? totalDuration,
    width,
    height,
    fps,
    format: "mp4",
    codec: { videoEncoder: selected.videoEncoder, audioEncoder: selected.audioEncoder, hardwareAccelerated: selected.hardwareAccelerated },
    srt,
    vtt,
    sceneSnapshots: input.clips.map((clip, index) => {
      const scene = storyboard?.scenes.find((entry) => entry.id === clip.sceneId) ?? storyboard?.scenes[index];
      return { sceneId: clip.sceneId, durationSeconds: durations[index]!, text: scene?.onScreen.title ?? scene?.title ?? clip.sceneId };
    }),
  };
}

export function storyboardFromSceneRow(scene: Record<string, unknown>): VideoStoryboard {
  const payload = scene.scene && typeof scene.scene === "object" ? scene.scene as Record<string, unknown> : scene;
  const storyboard = payload.storyboard && typeof payload.storyboard === "object" ? payload.storyboard : payload;
  return normalizeStoryboard({ ...(storyboard as Record<string, unknown>), schema: (storyboard as Record<string, unknown>).schema ?? "squadia.storyboard.v1" });
}

export { escapeXml };
