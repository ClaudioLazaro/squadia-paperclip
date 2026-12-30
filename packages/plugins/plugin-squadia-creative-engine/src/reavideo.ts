import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { CreativeError, errorMessageOf } from "./errors.js";
import { mimeForExtension, newId, nowIso } from "./paths.js";
import { runProcess, type ProcessResult } from "./process-runner.js";
import { buildCuesFromScenes, normalizeStoryboard, type StoryboardScene, type VideoStoryboard } from "./timeline.js";
import { normalizeStudioDocument, type StudioDocument, type StudioLayer, type StudioProjectKind } from "./studio.js";
import type { ArtDirectionPlan } from "./art-direction.js";
import type { BrandKit, JsonObject } from "./types.js";

export const REAVIDEO_KNOWLEDGE_SCHEMA = "squadia.video-knowledge.v1";
export const REAVIDEO_STORYBOARD_SCHEMA = "squadia.video-storyboard.v1";
export const REAVIDEO_COMPARE_SCHEMA = "squadia.video-compare.v1";

export const REAVIDEO_LABELS = [
  "live_action", "ai_video", "avatar", "cg_3d", "code_render", "screen_capture",
  "still_motion", "static_hold", "anim_2d", "stop_motion", "film_footage",
] as const;

export interface ReaVideoRuntime {
  launcherPath: string;
  pythonPath: string;
  installPath: string;
  version: string;
  modelsDir: string;
  sourceCommit: string | null;
}

export interface ReaVideoEvidenceItem {
  kind: "measured" | "observed" | "inferred";
  source: "tools" | "vlm" | "agent" | "gateway" | "user";
  text: string;
  confidence: number | null;
}

export interface ReaVideoShotKnowledge {
  id: string;
  index: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  startFrame: number | null;
  endFrame: number | null;
  transitionIn: string | null;
  transition: JsonObject | null;
  keyframes: Array<{ timeSeconds: number; frame: number | null; role: string; by: string }>;
  productionMethod: {
    label: string;
    confidence: number;
    probabilities: Record<string, number>;
    runnerUp: string | null;
    decidedBy: string;
    uncertain: boolean;
    disputed: string | null;
    evidenceType: "observed" | "inferred";
  };
  evidence: ReaVideoEvidenceItem[];
  description: string | null;
  narrative: { role: string | null; point: string | null } | null;
  camera: {
    movement: string | null;
    support: string | null;
    shotSize: string | null;
    position: string | null;
    angle: string | null;
    lens: string | null;
    note: string | null;
  };
  lighting: {
    summary: string | null;
    ratio: number | null;
    direction: string | null;
    warmth: number | null;
  };
  composition: {
    subjectShare: number | null;
    centerX: number | null;
    centerY: number | null;
    framingNotes: string | null;
  };
  visualStyle: string | null;
  overlays: Array<{ id: string; kind: string; startSeconds: number; endSeconds: number; text: string; style: JsonObject }>;
  onScreenText: string[];
  embeddedAssets: JsonObject[];
  material: JsonObject | null;
  productionTechniques: string[];
  prompts: { imagePrompt: string | null; videoPrompt: string | null; motionPrompt: string | null };
  layers: JsonObject[];
  assets: JsonObject;
  raw: JsonObject;
}

export interface ReaVideoKnowledge {
  schema: typeof REAVIDEO_KNOWLEDGE_SCHEMA;
  analysisId: string | null;
  generatedAt: string;
  source: {
    filename: string;
    sha256: string;
    durationSeconds: number;
    width: number | null;
    height: number | null;
    fps: number | null;
    aspectRatio: string | null;
  };
  verdict: {
    summary: string;
    confidence: number | null;
    productionMix: JsonObject[];
    overlayKinds: string[];
    transitions: JsonObject;
    vlmNote: string | null;
  };
  shots: ReaVideoShotKnowledge[];
  narrative: {
    summary: string | null;
    hook: string | null;
    highlights: string[];
    structure: string | null;
    style: string | null;
  };
  cast: {
    characters: JsonObject[];
    scenes: JsonObject[];
    props: JsonObject[];
    style: string | null;
  };
  audio: {
    hasAudio: boolean;
    metrics: JsonObject;
    stems: JsonObject;
    soundSources: JsonObject;
    audioPlan: JsonObject;
    speech: JsonObject;
  };
  packaging: {
    counts: JsonObject;
    textCues: JsonObject[];
    stickers: JsonObject[];
    files: JsonObject;
    summary: string | null;
  };
  aspects: JsonObject;
  evidence: ReaVideoEvidenceItem[];
  inferences: Array<{ text: string; source: string; confidence: number | null }>;
  creativeGuidance: {
    pacing: { durationSeconds: number; shotCount: number; averageShotSeconds: number | null; cutsPerMinute: number | null };
    beatTemplate: JsonObject[];
    styleTokens: string[];
    cameraGrammar: string[];
    lightingGrammar: string[];
    transitionPlan: string[];
    colorGrade: string | null;
    palette: string[];
    audioPlan: JsonObject;
    productionTechniques: string[];
    originalScenePrompts: JsonObject[];
    doNotCopy: string[];
  };
  assets: JsonObject;
  limitations: string[];
  rawSummary: JsonObject;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function clamp01(value: unknown, fallback = 0.5): number {
  const n = num(value);
  return n === null ? fallback : Math.max(0, Math.min(1, n));
}

function truncate(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…` : clean;
}

function parseJsonObjectText(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  const candidates = [cleaned];
  if (first >= 0 && last > first) candidates.push(cleaned.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function mergeReaVideoEnv(runtime: ReaVideoRuntime, extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    REA_VIDEO_MODELS: runtime.modelsDir,
    REA_VIDEO_HOME: path.join(runtime.installPath, "home"),
    REA_VIDEO_THREADS: extra.REA_VIDEO_THREADS ?? "4",
    PYTHONUNBUFFERED: "1",
    PYTHONIOENCODING: "utf-8",
    ...extra,
  };
  return env;
}

export async function runReaVideoCli(
  runtime: ReaVideoRuntime,
  args: string[],
  options: {
    cwd: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    env?: Record<string, string | undefined>;
    onLine?: (line: string) => void;
    maxOutputBytes?: number;
  },
): Promise<ProcessResult> {
  const result = await runProcess(runtime.pythonPath, ["-m", "rea_video", ...args], {
    cwd: options.cwd,
    env: mergeReaVideoEnv(runtime, options.env),
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? 15 * 60_000,
    maxOutputBytes: options.maxOutputBytes ?? 1024 * 1024,
    onStderr: options.onLine ? (chunk) => chunk.split(/\r?\n/).forEach((line) => line.trim() && options.onLine!(line.trim())) : undefined,
    onStdout: options.onLine ? (chunk) => chunk.split(/\r?\n/).forEach((line) => line.trim() && options.onLine!(line.trim())) : undefined,
  });
  if (result.aborted) throw new CreativeError("job_canceled", "Análise ReaVideo cancelada");
  if (result.timedOut) throw new CreativeError("reavideo_timeout", "Análise ReaVideo excedeu o tempo limite");
  if (result.exitCode !== 0) {
    const detail = (result.stderr || result.stdout).trim().slice(-800);
    throw new CreativeError("reavideo_failed", `ReaVideo falhou (exit ${result.exitCode}): ${detail}`, { stderrTail: detail });
  }
  return result;
}

export async function readBreakdownJson(packageDir: string): Promise<JsonObject> {
  const raw = await readFile(path.join(packageDir, "breakdown.json"), "utf8").catch((err) => {
    throw new CreativeError("reavideo_breakdown_missing", `breakdown.json não encontrado na análise: ${errorMessageOf(err)}`);
  });
  try {
    return JSON.parse(raw) as JsonObject;
  } catch (err) {
    throw new CreativeError("reavideo_breakdown_invalid", `breakdown.json inválido: ${errorMessageOf(err)}`);
  }
}

function extractPalette(breakdown: JsonObject): string[] {
  const counts = new Map<string, number>();
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    const hex = value.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex)) counts.set(hex, (counts.get(hex) ?? 0) + 1);
  };
  for (const shot of asArray(breakdown.shots)) {
    const record = asRecord(shot);
    for (const event of asArray(asRecord(record.motion).events)) add(asRecord(event).colour);
    for (const layer of asArray(record.layers)) add(asRecord(layer).colour);
  }
  const packaging = asRecord(breakdown.packaging);
  for (const cue of asArray(packaging.text_cues)) {
    const style = asRecord(asRecord(cue).style);
    add(style.fill);
    add(style.stroke);
    add(style.background);
    add(style.box);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([hex]) => hex);
}

export function parseBreakdownToKnowledge(
  breakdown: JsonObject,
  options: { analysisId?: string | null; language?: string } = {},
): ReaVideoKnowledge {
  const source = asRecord(breakdown.source);
  const summary = asRecord(breakdown.summary);
  const audio = asRecord(breakdown.audio);
  const stems = asRecord(breakdown.stems);
  const packaging = asRecord(breakdown.packaging);
  const reviewStory = asRecord(breakdown.review_story);
  const reviewCast = asRecord(breakdown.review_cast);
  const wholeVideo = asRecord(breakdown.whole_video_vlm);
  const topAspects = { ...asRecord(breakdown.aspects), ...asRecord(breakdown.review_aspects) };
  const limitations: string[] = [];
  const offsets: Array<{ a: number; b: number }> = [];
  const analysis = asRecord(breakdown.analysis);
  const vlmInfo = asRecord(analysis.vlm);
  const reviewInfo = asRecord(analysis.review);
  if (!vlmInfo.used && !reviewInfo.by) {
    limitations.push("Análise determinística local (sem modelo multimodal): método de produção e semântica baseados em métricas/OCR/áudio; confirme os pontos de baixa confiança com revisão visual ou configure um provedor multimodal no Provider Gateway.");
  }
  if (vlmInfo.status === "failed" || vlmInfo.status === "not_configured") {
    limitations.push(`VLM nativo do ReaVideo não contribuiu (${text(vlmInfo.status) || "indisponível"}); o resultado usa apenas evidências determinísticas e/ou revisão do SquadIA.`);
  }

  const textCues = asArray(packaging.text_cues).map((entry) => {
    const cue = asRecord(entry);
    return {
      id: text(cue.id) || `text_${textCuesLength(entry)}`,
      kind: text(cue.kind) || "text",
      startSeconds: num(cue.t0) ?? 0,
      endSeconds: num(cue.t1) ?? 0,
      text: text(cue.text),
      confidence: num(cue.conf),
      style: asRecord(cue.style),
      bbox: asArray(cue.bbox),
      lines: asArray(cue.lines).map(String),
    };
  });
  const stickers = asArray(packaging.stickers).map((entry) => {
    const sticker = asRecord(entry);
    return {
      id: text(sticker.id) || "sticker",
      kind: text(sticker.kind) || "sticker",
      startSeconds: num(sticker.t0) ?? 0,
      endSeconds: num(sticker.t1) ?? 0,
      confidence: text(sticker.confidence) || null,
      what: text(sticker.what) || null,
      bbox: asArray(sticker.bbox),
      image: text(sticker.image) || null,
    };
  });

  const shots: ReaVideoShotKnowledge[] = asArray(breakdown.shots).map((entry, index) => {
    const rec = asRecord(entry);
    const base = asRecord(rec.base);
    const deterministic = asRecord(rec.deterministic);
    const review = asRecord(rec.review);
    const vlm = asRecord(rec.vlm);
    const features = asRecord(rec.features);
    const aspects = asRecord(rec.aspects);
    const framingMeasured = asRecord(asRecord(aspects.framing).measured);
    const cameraMeasured = asRecord(asRecord(aspects.camera).measured);
    const lightingMeasured = asRecord(asRecord(aspects.lighting).measured);
    const cameraPath = asRecord(rec.camera_path);
    const reviewNarrative = asRecord(review.narrative);
    const start = num(rec.start) ?? 0;
    const end = num(rec.end) ?? start;
    const probsRaw = asRecord(base.probs);
    const probabilities: Record<string, number> = {};
    for (const [key, value] of Object.entries(probsRaw)) probabilities[key] = clamp01(value, 0);
    const label = text(base.label) || text(base.label_zh) || "unknown";
    const ranked = Object.entries(probabilities).sort((a, b) => b[1] - a[1]);
    const runnerUp = ranked.find(([key]) => key !== label)?.[0] ?? null;
    const decidedBy = text(base.decided_by) || "deterministic";
    const measured = asArray(base.measured).map(String).filter(Boolean);
    const seen = asArray(base.seen).map(String).filter(Boolean);
    const evidenceDeterministic = asArray(deterministic.evidence).map(String).filter(Boolean);
    const reviewEvidence = asArray(asRecord(rec.review).evidence).map(String).filter(Boolean);
    const vlmEvidence = asArray(vlm.evidence).map(String).filter(Boolean);
    const evidence: ReaVideoEvidenceItem[] = [];
    for (const item of [...new Set([...measured, ...evidenceDeterministic])].slice(0, 12)) {
      evidence.push({ kind: "measured", source: "tools", text: item, confidence: null });
    }
    const modelSource = rec.review ? "agent" : rec.vlm ? "vlm" : null;
    for (const item of [...new Set([...seen, ...reviewEvidence, ...vlmEvidence])].slice(0, 10)) {
      evidence.push({ kind: "observed", source: modelSource ?? "tools", text: item, confidence: num(base.confidence) });
    }
    const reviewCamera = asRecord(review.camera);
    const firstCameraSegment = asRecord(asArray(reviewCamera.segments)[0]);
    const camera = {
      movement: text(cameraMeasured.move) || text(firstCameraSegment.move) || text(features.camera_motion) || text(features.camera) || null,
      support: text(cameraMeasured.support) || null,
      shotSize: text(framingMeasured.shot_size) || text(asRecord(review.aspects).shot_size) || null,
      position: text(framingMeasured.position) || null,
      angle: text(asRecord(review.aspects).angle) || text(asRecord(review.aspects).camera_angle) || null,
      lens: text(asRecord(review.aspects).lens) || null,
      note: text(cameraPath.path_en) || null,
    };
    const lighting = {
      summary: text(asRecord(review.aspects).lighting) || text(asRecord(review.aspects).lighting_summary) || null,
      ratio: num(lightingMeasured.ratio),
      direction: text(lightingMeasured.direction) || text(lightingMeasured.key_side) || null,
      warmth: num(lightingMeasured.warmth),
    };
    const shotsOnScreen = textCues
      .filter((cue) => cue.startSeconds < end && cue.endSeconds > start)
      .map((cue) => cue.text)
      .filter(Boolean);
    const overlays = textCues
      .filter((cue) => cue.startSeconds < end && cue.endSeconds > start)
      .map((cue) => ({ id: cue.id, kind: cue.kind, startSeconds: cue.startSeconds, endSeconds: cue.endSeconds, text: cue.text, style: cue.style }));
    const replication = asRecord(review.replication);
    const fallbackPrompts = asRecord(rec.replication);
    const keyframes = asArray(rec.keyframes).map((entry) => {
      const k = asRecord(entry);
      return { timeSeconds: num(k.t) ?? 0, frame: num(k.frame), role: text(k.role) || "keyframe", by: text(k.by) || "tool" };
    });
    const productionMethod: ReaVideoShotKnowledge["productionMethod"] = {
      label,
      confidence: num(base.confidence) ?? (ranked[0]?.[1] ?? 0),
      probabilities,
      runnerUp,
      decidedBy,
      uncertain: base.uncertain === true,
      disputed: text(base.disputed) || null,
      evidenceType: decidedBy === "deterministic" ? "inferred" : "observed",
    };
    if (productionMethod.uncertain || productionMethod.disputed) {
      limitations.push(`Cena ${index + 1}: método de produção ${productionMethod.uncertain ? "incerto" : ""}${productionMethod.uncertain && productionMethod.disputed ? " e " : ""}${productionMethod.disputed ? "com divergência entre ferramentas e modelo" : ""}; tratar como hipótese.`);
    }
    const productionTechniques: string[] = [];
    const methodText = label.replace(/_/g, " ");
    productionTechniques.push(`método provável: ${methodText} (${Math.round(productionMethod.confidence * 100)}%)`);
    if (camera.movement) productionTechniques.push(`câmera: ${camera.movement}`);
    if (camera.shotSize) productionTechniques.push(`enquadramento: ${camera.shotSize}`);
    for (const item of asArray(rec.layers)) {
      const layer = asRecord(item);
      if (text(layer.kind)) productionTechniques.push(`camada: ${text(layer.kind)}`);
    }
    return {
      id: text(rec.id) || `shot_${String(index + 1).padStart(3, "0")}`,
      index: num(rec.index) ?? index + 1,
      startSeconds: start,
      endSeconds: end,
      durationSeconds: num(rec.duration) ?? Math.max(0, end - start),
      startFrame: num(rec.start_frame),
      endFrame: num(rec.end_frame),
      transitionIn: text(rec.transition_in) || null,
      transition: rec.transition && typeof rec.transition === "object" ? asRecord(rec.transition) : null,
      keyframes,
      productionMethod,
      evidence,
      description: text(review.description) || text(vlm.description) || null,
      narrative: text(reviewNarrative.role) || text(reviewNarrative.point)
        ? { role: text(reviewNarrative.role) || null, point: text(reviewNarrative.point) || null }
        : null,
      camera,
      lighting,
      composition: {
        subjectShare: num(framingMeasured.subject_share),
        centerX: num(framingMeasured.center_x),
        centerY: num(framingMeasured.center_y),
        framingNotes: text(asRecord(review.aspects).composition) || null,
      },
      visualStyle: text(review.visual_style) || text(vlm.visual_style) || null,
      overlays,
      onScreenText: [...new Set(shotsOnScreen)].slice(0, 20),
      embeddedAssets: asArray(review.embedded_assets).map((item) => asRecord(item) as JsonObject),
      material: Object.keys(asRecord(rec.material)).length > 0 ? asRecord(rec.material) : null,
      productionTechniques: [...new Set(productionTechniques)],
      prompts: {
        imagePrompt: text(replication.image_prompt) || text(fallbackPrompts.image_prompt) || null,
        videoPrompt: text(replication.video_prompt) || text(fallbackPrompts.video_prompt) || null,
        motionPrompt: text(replication.motion_prompt) || null,
      },
      layers: asArray(rec.layers).map((item) => asRecord(item) as JsonObject),
      assets: asRecord(rec.assets),
      raw: rec as JsonObject,
    };
  });

  const productionMix = asArray(summary.production_mix).map((entry) => asRecord(entry) as JsonObject);
  const evidence: ReaVideoEvidenceItem[] = [];
  for (const shot of shots) evidence.push(...shot.evidence);
  if (audio.tempo_bpm) evidence.push({ kind: "measured", source: "tools", text: `BPM estimado: ${audio.tempo_bpm}`, confidence: null });
  if (audio.voice !== undefined) evidence.push({ kind: "measured", source: "tools", text: `Voz detectada: ${audio.voice === true ? "sim" : "não"}; música: ${audio.music === true ? "sim" : "não"}; SFX: ${num(audio.sfx) ?? 0}`, confidence: null });
  for (const cue of textCues.slice(0, 30)) {
    if (cue.text) evidence.push({ kind: "measured", source: "tools", text: `Texto em tela ${cue.startSeconds.toFixed(2)}–${cue.endSeconds.toFixed(2)}s (${cue.kind}): ${cue.text}`, confidence: cue.confidence });
  }
  const inferences: Array<{ text: string; source: string; confidence: number | null }> = shots.map((shot) => ({
    text: `Cena ${shot.index} (${shot.startSeconds.toFixed(2)}–${shot.endSeconds.toFixed(2)}s): ${shot.productionMethod.label} (${shot.productionMethod.decidedBy})`,
    source: shot.productionMethod.decidedBy === "deterministic" ? "rules/tools" : shot.productionMethod.decidedBy,
    confidence: shot.productionMethod.confidence,
  }));
  const styleFromReview = text(reviewCast.style) || text(wholeVideo.style) || text(topAspects.style) || null;
  const styleTokens = [
    ...(styleFromReview ? [styleFromReview] : []),
    ...shots.map((shot) => shot.visualStyle).filter((value): value is string => Boolean(value)),
    ...shots.flatMap((shot) => shot.productionTechniques.slice(0, 2)),
  ];
  const palette = extractPalette(breakdown);
  const durationSeconds = num(source.duration) ?? 0;
  const averageShotSeconds = shots.length > 0 ? durationSeconds / shots.length : null;
  const cutsPerMinute = averageShotSeconds && averageShotSeconds > 0 ? Math.round((60 / averageShotSeconds) * 10) / 10 : null;
  const transitionPlan = shots.slice(1).map((shot) => shot.transitionIn || "cut");
  const beatTemplate = shots.map((shot) => ({
    index: shot.index,
    startSeconds: shot.startSeconds,
    endSeconds: shot.endSeconds,
    durationSeconds: shot.durationSeconds,
    transitionIn: shot.transitionIn || "cut",
    purpose: shot.narrative?.role ?? (shot.index === 1 ? "hook" : shot.index === shots.length ? "cta" : "value"),
    camera: shot.camera.movement || shot.camera.shotSize || "static",
    framing: shot.camera.shotSize,
    lighting: shot.lighting.summary || shot.lighting.direction,
    productionMethod: shot.productionMethod.label,
    evidenceType: shot.productionMethod.evidenceType,
    confidence: shot.productionMethod.confidence,
  }));
  const cameraGrammar = [...new Set(shots.flatMap((shot) => [shot.camera.movement, shot.camera.shotSize, shot.camera.angle].filter((value): value is string => Boolean(value))))].slice(0, 12);
  const lightingGrammar = [...new Set(shots.map((shot) => shot.lighting.summary || shot.lighting.direction).filter((value): value is string => Boolean(value)))].slice(0, 8);
  const productionTechniques = [...new Set(shots.flatMap((shot) => shot.productionTechniques))].slice(0, 20);
  const originalScenePrompts = shots.map((shot) => ({
    sceneIndex: shot.index,
    durationSeconds: shot.durationSeconds,
    evidenceType: shot.productionMethod.evidenceType,
    confidence: shot.productionMethod.confidence,
    imagePrompt: shot.prompts.imagePrompt,
    videoPrompt: shot.prompts.videoPrompt,
    motionPrompt: shot.prompts.motionPrompt,
    camera: shot.camera.movement || shot.camera.shotSize,
    lighting: shot.lighting.summary || shot.lighting.direction,
    transition: shot.transitionIn || "cut",
  }));

  const allTexts = textCues.map((cue) => cue.text).filter(Boolean);
  const evidenceCount = evidence.filter((item) => item.kind !== "inferred").length;
  return {
    schema: REAVIDEO_KNOWLEDGE_SCHEMA,
    analysisId: options.analysisId ?? null,
    generatedAt: nowIso(),
    source: {
      filename: text(source.filename) || text(source.path) || "video",
      sha256: text(source.sha256),
      durationSeconds,
      width: num(source.width),
      height: num(source.height),
      fps: num(source.fps),
      aspectRatio: text(source.aspect_ratio) || null,
    },
    verdict: {
      summary: text(summary.verdict) || "Análise audiovisual",
      confidence: num(summary.confidence),
      productionMix,
      overlayKinds: asArray(summary.overlay_kinds).map(String),
      transitions: asRecord(summary.transitions),
      vlmNote: text(summary.vlm) || null,
    },
    shots,
    narrative: {
      summary: text(reviewStory.summary) || null,
      hook: text(reviewStory.hook) || null,
      highlights: asArray(reviewStory.highlights).map(String).filter(Boolean).slice(0, 6),
      structure: text(asRecord(breakdown.narrative).structure) || text(wholeVideo.story) || null,
      style: styleFromReview,
    },
    cast: {
      characters: asArray(reviewCast.characters).map((item) => asRecord(item) as JsonObject),
      scenes: asArray(reviewCast.scenes).map((item) => asRecord(item) as JsonObject),
      props: asArray(reviewCast.props).map((item) => asRecord(item) as JsonObject),
      style: styleFromReview,
    },
    audio: {
      hasAudio: audio.has_audio === true,
      metrics: {
        duration: num(audio.duration),
        rmsDbfs: num(audio.rms_dbfs),
        peakDbfs: num(audio.peak_dbfs),
        tempoBpm: num(audio.tempo_bpm),
        voice: audio.voice === true,
        music: audio.music === true,
        sfx: num(audio.sfx) ?? 0,
        beatSyncedEdit: audio.beat_synced_edit === true,
      },
      stems,
      soundSources: asRecord(breakdown.sound_sources),
      audioPlan: asRecord(breakdown.audio_plan),
      speech: asRecord(breakdown.speech),
    },
    packaging: {
      counts: asRecord(packaging.counts),
      textCues: textCues.map((cue) => ({ ...cue })),
      stickers: stickers.map((sticker) => ({ ...sticker })),
      files: asRecord(packaging.files),
      summary: text(packaging.summary_zh) || text(asArray(summary.packaging)[0]) || null,
    },
    aspects: topAspects,
    evidence,
    inferences,
    creativeGuidance: {
      pacing: {
        durationSeconds,
        shotCount: shots.length,
        averageShotSeconds: averageShotSeconds === null ? null : Math.round(averageShotSeconds * 100) / 100,
        cutsPerMinute,
      },
      beatTemplate,
      styleTokens: [...new Set(styleTokens)].slice(0, 16),
      cameraGrammar,
      lightingGrammar,
      transitionPlan,
      colorGrade: styleFromReview,
      palette,
      audioPlan: {
        hasAudio: audio.has_audio === true,
        voice: audio.voice === true,
        music: audio.music === true,
        sfx: num(audio.sfx) ?? 0,
        tempoBpm: num(audio.tempo_bpm),
        beatSyncedEdit: audio.beat_synced_edit === true,
        plan: asArray(asRecord(breakdown.audio_plan).plan).slice(0, 20),
      },
      productionTechniques,
      originalScenePrompts,
      doNotCopy: [
        "Não reutilizar footage, áudio, legendas, personagens, logotipos ou textos protegidos do vídeo de referência.",
        "Usar a referência apenas para compreender ritmo, estrutura narrativa, técnicas de câmera/iluminação/transição e escolhas de produção.",
        "Toda nova peça deve ser original, alinhada ao briefing e à identidade do cliente, com ativos autorizados.",
      ],
    },
    assets: {
      ...asRecord(breakdown.assets),
      packageFiles: Object.keys(asRecord(breakdown.assets)),
      subtitleTextCount: allTexts.length,
      evidenceCount,
    },
    limitations: [...new Set(limitations)],
    rawSummary: summary as JsonObject,
  };
}

function textCuesLength(_entry: unknown): string {
  return newId().slice(0, 6);
}

export function knowledgeSummary(knowledge: ReaVideoKnowledge): JsonObject {
  return {
    schema: knowledge.schema,
    source: knowledge.source,
    verdict: knowledge.verdict,
    shotCount: knowledge.shots.length,
    shots: knowledge.shots.map((shot) => ({
      id: shot.id,
      index: shot.index,
      startSeconds: shot.startSeconds,
      endSeconds: shot.endSeconds,
      durationSeconds: shot.durationSeconds,
      productionMethod: {
        label: shot.productionMethod.label,
        confidence: shot.productionMethod.confidence,
        evidenceType: shot.productionMethod.evidenceType,
        decidedBy: shot.productionMethod.decidedBy,
        uncertain: shot.productionMethod.uncertain,
      },
      camera: shot.camera,
      lighting: shot.lighting,
      narrative: shot.narrative,
      description: shot.description,
      keyframes: shot.keyframes.slice(0, 8),
      assets: shot.assets,
      onScreenText: shot.onScreenText,
    })),
    narrative: knowledge.narrative,
    cast: knowledge.cast,
    audio: knowledge.audio.metrics,
    stems: knowledge.audio.stems,
    packaging: { counts: knowledge.packaging.counts, cueCount: knowledge.packaging.textCues.length, summary: knowledge.packaging.summary },
    creativeGuidance: {
      pacing: knowledge.creativeGuidance.pacing,
      beatTemplate: knowledge.creativeGuidance.beatTemplate,
      styleTokens: knowledge.creativeGuidance.styleTokens,
      cameraGrammar: knowledge.creativeGuidance.cameraGrammar,
      lightingGrammar: knowledge.creativeGuidance.lightingGrammar,
      transitionPlan: knowledge.creativeGuidance.transitionPlan,
      palette: knowledge.creativeGuidance.palette,
      productionTechniques: knowledge.creativeGuidance.productionTechniques,
      audioPlan: knowledge.creativeGuidance.audioPlan,
      doNotCopy: knowledge.creativeGuidance.doNotCopy,
    },
    limitations: knowledge.limitations,
  };
}

function mapTransition(value: string | null): StoryboardScene["transition"] {
  const lower = (value ?? "").toLowerCase();
  if (/fade|dissolve|flash/.test(lower)) return "fade";
  if (/slide|wipe|pan/.test(lower)) return "slide-left";
  return "cut";
}

function mapMotion(camera: ReaVideoShotKnowledge["camera"], transition: string | null): StoryboardScene["motion"] {
  const move = `${camera.movement ?? ""} ${camera.note ?? ""}`.toLowerCase();
  if (/zoom|push|dolly|接近|推/.test(move)) return "zoom";
  if (/pan|slide|track|truck|left|right|横移|摇/.test(move)) return "slide-left";
  if (/fade|dissolve/.test((transition ?? "").toLowerCase())) return "fade";
  return "slide-up";
}

function splitCopySentences(value: string): string[] {
  return value.split(/(?<=[.!?;])\s+/).map((entry) => entry.trim()).filter(Boolean).slice(0, 6);
}

export interface OriginalStoryboardInput {
  brief: {
    objective?: string;
    product?: string;
    offer?: string;
    audience?: string;
    headline?: string;
    body?: string;
    callToAction?: string;
    mandatoryText?: string[];
  };
  brand: BrandKit;
  width?: number;
  height?: number;
  fps?: number;
  targetDurationSeconds?: number | null;
  maxScenes?: number;
  referenceAssetIds?: string[];
  referenceAnalysisId?: string | null;
}

export function buildOriginalStoryboard(knowledge: ReaVideoKnowledge, input: OriginalStoryboardInput): VideoStoryboard {
  const brand = input.brand;
  const sourceShots = knowledge.shots.length > 0 ? knowledge.shots : [];
  const maxScenes = Math.max(1, Math.min(input.maxScenes ?? 8, 8));
  const chosen = sourceShots.slice(0, maxScenes);
  const targetDuration = Math.max(1, Math.min(60, input.targetDurationSeconds ?? knowledge.source.durationSeconds ?? 5));
  const weights = chosen.length > 0 ? chosen.map((shot) => Math.max(0.25, shot.durationSeconds)) : [1];
  const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
  const minScene = Math.min(0.6, targetDuration / Math.max(1, weights.length * 2));
  let remaining = targetDuration;
  const durations = weights.map((weight, index) => {
    const isLast = index === weights.length - 1;
    if (isLast) return Math.max(0.1, Math.round(remaining * 100) / 100);
    const share = targetDuration * (weight / weightSum);
    const reserve = minScene * (weights.length - index - 1);
    const value = Math.max(minScene, Math.min(share, Math.max(minScene, remaining - reserve)));
    remaining = Math.max(0, Math.round((remaining - value) * 100) / 100);
    return Math.round(value * 100) / 100;
  });

  const headline = truncate(text(input.brief.headline) || text(input.brief.product) || brand.name || "Sua marca", 90);
  const body = truncate(text(input.brief.body) || (text(input.brief.offer) ? `Oferta especial: ${text(input.brief.offer)}` : text(input.brief.audience) ? `Feito para ${text(input.brief.audience)}.` : ""), 240);
  const cta = truncate(text(input.brief.callToAction) || "Saiba mais", 32);
  const product = truncate(text(input.brief.product) || brand.name || headline, 80);
  const bodySentences = splitCopySentences(body);
  const doNotCopy = knowledge.creativeGuidance.doNotCopy;
  const styleSuffix = knowledge.creativeGuidance.styleTokens.slice(0, 4).join(", ");
  const palette = {
    primary: brand.palette.primary,
    secondary: brand.palette.secondary,
    accent: brand.palette.accent,
    background: brand.palette.background,
  };

  const scenes: StoryboardScene[] = chosen.length > 0
    ? chosen.map((shot, index) => {
        const first = index === 0;
        const last = index === chosen.length - 1;
        const middleIndex = Math.max(0, index - 1);
        const title = first ? headline : last ? cta : truncate(bodySentences[middleIndex % Math.max(1, bodySentences.length)] || product, 70);
        const sceneBody = first ? (body || null) : last ? brand.name : bodySentences[(middleIndex + 1) % Math.max(1, bodySentences.length)] ?? null;
        const transition = index === 0 ? "cut" : mapTransition(shot.transitionIn);
        const movement = shot.camera.movement || shot.camera.shotSize || "static";
        const lighting = shot.lighting.summary || shot.lighting.direction || "natural key light";
        const techniqueNote = `Técnica de referência (${shot.productionMethod.evidenceType}, confiança ${Math.round(shot.productionMethod.confidence * 100)}%): ${shot.productionMethod.label}; câmera ${movement}; enquadramento ${shot.camera.shotSize ?? "não medido"}; iluminação ${lighting}; transição ${shot.transitionIn ?? "cut"}.`;
        const imagePrompt = [
          `Cena original para ${product}: ${title || headline}.`,
          `Briefing: ${truncate(text(input.brief.objective) || headline, 220)}.`,
          `Direção original inspirada em técnicas observadas: câmera ${movement}, enquadramento ${shot.camera.shotSize ?? "equilibrado"}, iluminação ${lighting}${styleSuffix ? `, estilo ${styleSuffix}` : ""}.`,
          "Compor material novo com ativos autorizados; não reproduzir pessoas, produtos, logotipos, textos ou imagens do vídeo de referência.",
        ].join(" ");
        return {
          id: `scene-${index + 1}`,
          title: title || `Cena ${index + 1}`,
          purpose: shot.narrative?.role ?? (first ? "hook" : last ? "cta" : "value"),
          shot: techniqueNote,
          camera: movement,
          lighting,
          subject: product,
          imagePrompt: truncate(imagePrompt, 1200),
          negativePrompt: `copiar referência, personagens da referência, logotipos de terceiros, texto da referência, marca d'água, ${doNotCopy[0] ?? ""}`.slice(0, 500),
          referenceAssetIds: input.referenceAssetIds ?? [],
          continuity: {
            sourceAnalysisId: input.referenceAnalysisId ?? knowledge.analysisId,
            referenceTechnique: shot.productionMethod.label,
            palette: [brand.palette.background, brand.palette.primary, brand.palette.accent],
            fonts: { heading: brand.fonts.heading, body: brand.fonts.body },
            seed: 1000 + index * 37,
          },
          narration: first ? (body || headline) : last ? `${cta}. ${brand.name}.` : (sceneBody || title),
          onScreen: {
            title,
            subtitle: first ? body || undefined : undefined,
            body: !first && !last ? sceneBody || undefined : undefined,
            eyebrow: first ? brand.name : undefined,
            cta: last ? cta : undefined,
          },
          durationSeconds: durations[index]!,
          transition,
          transitionSeconds: transition === "cut" ? 0 : 0.3,
          motion: mapMotion(shot.camera, shot.transitionIn),
          motionIntensity: 1,
          metadata: {
            referenceShotId: shot.id,
            referenceEvidenceType: shot.productionMethod.evidenceType,
            referenceConfidence: shot.productionMethod.confidence,
            originalProduction: true,
          },
        };
      })
    : [{
        id: "scene-1",
        title: headline,
        purpose: "hook",
        shot: "Cena original única",
        camera: "static",
        lighting: "natural key light",
        subject: product,
        imagePrompt: `Cena original para ${product}: ${headline}.`,
        negativePrompt: "copiar referência, marca d'água",
        referenceAssetIds: input.referenceAssetIds ?? [],
        narration: body || headline,
        onScreen: { title: headline, subtitle: body || undefined, eyebrow: brand.name, cta },
        durationSeconds: targetDuration,
        transition: "cut",
        transitionSeconds: 0,
        motion: "zoom",
        motionIntensity: 1,
        metadata: { originalProduction: true },
      }];

  const storyboard = normalizeStoryboard({
    schema: "squadia.storyboard.v1",
    name: truncate(text(input.brief.headline) || product || "Storyboard", 100),
    width: Math.max(64, Math.min(8192, Math.round(input.width ?? 1080))),
    height: Math.max(64, Math.min(8192, Math.round(input.height ?? 1920))),
    fps: Math.max(1, Math.min(60, Math.round(input.fps ?? 30))),
    durationSeconds: Math.round(scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) * 100) / 100,
    scenes,
    subtitles: { enabled: true, cues: [] },
    audio: { voiceVolume: 1, musicVolume: 0.2, ducking: true },
    metadata: {
      generatedBy: "creative_storyboard_extract",
      referenceAnalysisId: input.referenceAnalysisId ?? knowledge.analysisId,
      referenceSourceSha256: knowledge.source.sha256,
      originalProduction: true,
      ipPolicy: "techniques_and_structure_only_no_content_copy",
      doNotCopy,
    },
  });
  storyboard.subtitles.cues = buildCuesFromScenes(storyboard.scenes);
  return storyboard;
}

export function buildCameraReport(knowledge: ReaVideoKnowledge): JsonObject {
  return {
    schema: "squadia.video-camera-report.v1",
    analysisId: knowledge.analysisId,
    source: knowledge.source,
    overall: {
      style: knowledge.narrative.style || knowledge.cast.style,
      averageShotSeconds: knowledge.creativeGuidance.pacing.averageShotSeconds,
      cutsPerMinute: knowledge.creativeGuidance.pacing.cutsPerMinute,
      palette: knowledge.creativeGuidance.palette,
      lightingGrammar: knowledge.creativeGuidance.lightingGrammar,
      cameraGrammar: knowledge.creativeGuidance.cameraGrammar,
    },
    shots: knowledge.shots.map((shot) => ({
      shotId: shot.id,
      index: shot.index,
      startSeconds: shot.startSeconds,
      endSeconds: shot.endSeconds,
      framing: {
        shotSize: shot.camera.shotSize,
        position: shot.camera.position,
        subjectShare: shot.composition.subjectShare,
        centerX: shot.composition.centerX,
        centerY: shot.composition.centerY,
        evidenceType: shot.camera.shotSize ? "observed" : "inferred",
        source: shot.camera.shotSize ? "reavideo-aspects" : "unavailable",
        confidence: shot.camera.shotSize ? 0.7 : null,
      },
      camera: {
        movement: shot.camera.movement,
        support: shot.camera.support,
        angle: shot.camera.angle,
        lens: shot.camera.lens,
        note: shot.camera.note,
        evidenceType: shot.camera.movement ? "observed" : "inferred",
        source: shot.camera.movement ? "reavideo-aspects" : "unavailable",
        confidence: shot.camera.movement ? 0.65 : null,
      },
      lighting: {
        summary: shot.lighting.summary,
        ratio: shot.lighting.ratio,
        direction: shot.lighting.direction,
        warmth: shot.lighting.warmth,
        evidenceType: shot.lighting.ratio !== null || shot.lighting.direction ? "measured" : shot.lighting.summary ? "observed" : "inferred",
        source: shot.lighting.summary ? "reavideo-aspects" : "reavideo-features",
        confidence: shot.lighting.summary ? 0.7 : shot.lighting.ratio !== null ? 0.6 : null,
      },
      composition: {
        ...shot.composition,
        evidenceType: shot.composition.framingNotes ? "observed" : shot.composition.subjectShare !== null ? "measured" : "inferred",
      },
      productionMethod: shot.productionMethod,
      recommendations: [
        shot.camera.movement ? `Reproduzir movimento de câmera: ${shot.camera.movement}` : "Usar câmera estável ou movimento sutil definido pelo briefing.",
        shot.lighting.summary || shot.lighting.direction ? `Reproduzir iluminação: ${shot.lighting.summary ?? shot.lighting.direction}` : "Definir iluminação conforme direção de arte e marca do cliente.",
        shot.camera.shotSize ? `Enquadramento sugerido: ${shot.camera.shotSize}` : "Definir enquadramento conforme formato de entrega.",
      ],
      limitations: shot.camera.movement ? [] : ["Movimento de câmera não medido com confiança; revisar visualmente."],
    })),
    limitations: [
      ...knowledge.limitations,
      "Câmera/enquadramento/iluminação combinam métricas do ReaVideo e revisão semântica quando disponível; inferências são marcadas com evidência/confiança.",
    ],
  };
}

export function buildReferenceGuidance(knowledge: ReaVideoKnowledge, briefText = ""): JsonObject {
  const shots = knowledge.creativeGuidance.beatTemplate.map((beat) => {
    const rec = asRecord(beat);
    return {
      index: Number(rec.index ?? 1),
      durationSeconds: Number(rec.durationSeconds ?? 1),
      purpose: text(rec.purpose) || "value",
      camera: text(rec.camera) || "static",
      framing: text(rec.framing) || null,
      lighting: text(rec.lighting) || null,
      transitionIn: text(rec.transitionIn) || "cut",
      productionMethod: text(rec.productionMethod) || "unknown",
      evidenceType: text(rec.evidenceType) || "inferred",
      confidence: num(rec.confidence),
    };
  });
  return {
    analysisId: knowledge.analysisId,
    sourceSha256: knowledge.source.sha256,
    sourceFilename: knowledge.source.filename,
    durationSeconds: knowledge.source.durationSeconds,
    aspectRatio: knowledge.source.aspectRatio,
    shots,
    pacing: knowledge.creativeGuidance.pacing,
    styleTokens: knowledge.creativeGuidance.styleTokens,
    cameraGrammar: knowledge.creativeGuidance.cameraGrammar,
    lightingGrammar: knowledge.creativeGuidance.lightingGrammar,
    transitionPlan: knowledge.creativeGuidance.transitionPlan,
    palette: knowledge.creativeGuidance.palette,
    audioPlan: knowledge.creativeGuidance.audioPlan,
    productionTechniques: knowledge.creativeGuidance.productionTechniques,
    narrative: knowledge.narrative,
    originalScenePrompts: knowledge.creativeGuidance.originalScenePrompts,
    doNotCopy: knowledge.creativeGuidance.doNotCopy,
    briefText: briefText.slice(0, 800),
    limitations: knowledge.limitations,
  };
}

export const VIDEO_SEMANTIC_JSON_SCHEMA: JsonObject = {
  type: "object",
  properties: {
    overview: {
      type: "object",
      properties: {
        summary: { type: "string" },
        hook: { type: "string" },
        highlights: { type: "array", items: { type: "string" } },
        visualStyle: { type: "string" },
        narrative: { type: "string" },
        tone: { type: "string" },
        productionTechniques: { type: "array", items: { type: "string" } },
        observed: { type: "array", items: { type: "string" } },
        inferred: { type: "array", items: { type: "string" } },
        limitations: { type: "array", items: { type: "string" } },
      },
      required: ["summary", "observed", "inferred", "productionTechniques"],
    },
    shots: {
      type: "array",
      items: {
        type: "object",
        properties: {
          shotId: { type: "string" },
          description: { type: "string" },
          narrative: {
            type: "object",
            properties: { role: { type: "string" }, point: { type: "string" } },
          },
          camera: {
            type: "object",
            properties: {
              framing: { type: "string" }, movement: { type: "string" },
              angle: { type: "string" }, lens: { type: "string" },
            },
          },
          lighting: { type: "string" },
          composition: { type: "string" },
          visualStyle: { type: "string" },
          transitions: { type: "string" },
          onScreen: { type: "string" },
          audio: { type: "string" },
          characters: { type: "array", items: { type: "string" } },
          products: { type: "array", items: { type: "string" } },
          scenery: { type: "array", items: { type: "string" } },
          productionTechnique: { type: "string" },
          evidenceType: { type: "string", enum: ["observed", "inferred"] },
          confidence: { type: "number" },
          evidence: { type: "array", items: { type: "string" } },
          scenePrompt: {
            type: "object",
            properties: { image: { type: "string" }, video: { type: "string" }, motion: { type: "string" } },
          },
        },
        required: ["shotId", "description", "evidenceType", "confidence"],
      },
    },
    techniques: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" }, description: { type: "string" },
          shotIds: { type: "array", items: { type: "string" } },
          confidence: { type: "number" }, evidence: { type: "string" },
        },
        required: ["name", "description"],
      },
    },
    originalScenePrompts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sceneIndex: { type: "integer" }, imagePrompt: { type: "string" },
          videoPrompt: { type: "string" }, camera: { type: "string" },
          lighting: { type: "string" }, transition: { type: "string" },
          confidence: { type: "number" },
        },
        required: ["sceneIndex", "imagePrompt"],
      },
    },
  },
  required: ["overview", "shots", "techniques", "originalScenePrompts"],
};

export function buildSemanticPrompt(input: {
  knowledge: ReaVideoKnowledge;
  imageLabels: Array<{ slot: number; kind: string; label: string; shotId?: string | null }>;
  language: string;
  question?: string;
}): { systemPrompt: string; prompt: string } {
  const k = input.knowledge;
  const shotsSummary = k.shots.map((shot) => ({
    shotId: shot.id,
    index: shot.index,
    startSeconds: shot.startSeconds,
    endSeconds: shot.endSeconds,
    durationSeconds: shot.durationSeconds,
    toolMethod: shot.productionMethod.label,
    toolConfidence: shot.productionMethod.confidence,
    toolEvidence: shot.evidence.filter((item) => item.kind === "measured").slice(0, 4).map((item) => item.text),
    textOnScreen: shot.onScreenText.slice(0, 6),
    cameraMeasured: shot.camera,
    lightingMeasured: shot.lighting,
  }));
  const systemPrompt = [
    "Você é um analista audiovisual sênior e diretor de produção do SquadIA.",
    "Analise os quadros/imagens fornecidos junto com as medições locais do ReaVideo.",
    "Diferencie rigorosamente EVIDÊNCIA OBSERVADA (visível/medida) de INFERÊNCIA (hipótese) e registre confidence 0..1 em cada conclusão.",
    "Nunca invente detalhes não observáveis. Se algo não estiver claro, diga no campo limitations.",
    "Respeite direitos autorais: descreva técnicas e estrutura; não copie personagens, marcas, textos ou obras protegidas. Prompts pedidos devem ser para uma produção ORIGINAL.",
    "Responda SOMENTE JSON válido, em português quando o idioma pedido for pt, ou inglês quando en.",
  ].join(" ");
  const prompt = [
    `Idioma da resposta: ${input.language}.`,
    "Analise o vídeo de referência usando as imagens numeradas e as medições locais abaixo.",
    "",
    "IMAGENS:",
    ...input.imageLabels.map((img) => `Imagem [${img.slot}] (${img.kind})${img.shotId ? ` — câmera ${img.shotId}` : ""}: ${img.label}`),
    "",
    "MEDIÇÕES LOCAIS (ReaVideo determinístico):",
    JSON.stringify({
      verdict: k.verdict,
      durationSeconds: k.source.durationSeconds,
      width: k.source.width,
      height: k.source.height,
      fps: k.source.fps,
      audio: k.audio.metrics,
      packaging: { cueCount: k.packaging.textCues.length, cues: k.packaging.textCues.slice(0, 12).map((cue) => ({ t0: cue.startSeconds, t1: cue.endSeconds, kind: cue.kind, text: cue.text })) },
      shots: shotsSummary,
    }).slice(0, 10000),
    input.question ? `\nPERGUNTA ADICIONAL DO USUÁRIO: ${input.question}` : "",
    "",
    "Responda SOMENTE com um objeto JSON válido, preenchido com o que você realmente observa nas imagens — nunca copie estas instruções, nomes de campos como texto ou valores vazios genéricos.",
    "Estrutura do JSON:",
    "- overview: { summary (1-2 frases sobre o vídeo real), hook (como prende atenção), highlights[] (técnica + momento + por quê), visualStyle, narrative, tone, productionTechniques[], observed[] (fatos visíveis), inferred[] (hipóteses), limitations[] (o que não deu para verificar) }.",
    "- shots: array com um item por cena: { shotId (use o id da medição, ex. shot_001), description (o que aparece, enquadramento, movimento, luz, cor, composição), narrative: { role (hook|context|evidence|turning_point|conclusion|cta|emotion), point }, camera: { framing, movement, angle, lens }, lighting, composition, visualStyle, transitions, onScreen, audio, characters[], products[], scenery[], productionTechnique, evidenceType (obrigatório: observed ou inferred), confidence (0..1), evidence[] (indícios concretos), scenePrompt: { image (prompt ORIGINAL para cena nova inspirada na técnica, sem copiar conteúdo protegido), video, motion } }.",
    "- techniques: array de { name, description, shotIds[], confidence (0..1), evidence }.",
    "- originalScenePrompts: array de { sceneIndex (1..N), imagePrompt, videoPrompt, camera, lighting, transition, confidence (0..1) } — prompts ORIGINAIS, não descrições copiadas.",
    "Regras: valores desconhecidos = null; não invente detalhes não visíveis; se a imagem mostrar apenas um quadro, diga isso em limitations.",
  ].join("\n");
  return { systemPrompt, prompt };
}

export function normalizeSemanticAnalysis(raw: Record<string, unknown>, knowledge: ReaVideoKnowledge): JsonObject {
  const overview = asRecord(raw.overview);
  const observations: Array<{ text: string; evidenceType: "observed" | "inferred"; source: string; confidence: number }> = [];
  const addList = (value: unknown, evidenceType: "observed" | "inferred", confidence: number) => {
    for (const item of asArray(value)) {
      const textValue = text(item);
      if (textValue) observations.push({ text: truncate(textValue, 500), evidenceType, source: "gateway", confidence });
    }
  };
  addList(overview.observed, "observed", 0.8);
  addList(overview.inferred, "inferred", 0.6);
  const shots = asArray(raw.shots).map((entry, index) => {
    const rec = asRecord(entry);
    const rawShotId = text(rec.shotId) || text(rec.id) || `shot_${String(index + 1).padStart(3, "0")}`;
    const matched = knowledge.shots.find((shot) => shot.id === rawShotId)
      ?? knowledge.shots.find((shot) => shot.index === Number(rawShotId.replace(/\D+/g, "")))
      ?? knowledge.shots[index];
    const evidenceType = rec.evidenceType === "observed" ? "observed" : "inferred";
    const confidence = clamp01(rec.confidence, evidenceType === "observed" ? 0.75 : 0.55);
    const labelProbsRaw = asRecord(rec.label_probs);
    const labelProbs: Record<string, number> = {};
    for (const label of REAVIDEO_LABELS) {
      const value = num(labelProbsRaw[label]);
      if (value !== null && value >= 0) labelProbs[label] = value;
    }
    const labelSum = Object.values(labelProbs).reduce((sum, value) => sum + value, 0);
    let normalizedProbs: Record<string, number> | null = null;
    if (labelSum > 0 && Object.keys(labelProbs).length >= 2) {
      normalizedProbs = {};
      for (const label of REAVIDEO_LABELS) normalizedProbs[label] = Math.round(((labelProbs[label] ?? 0) / labelSum) * 10000) / 10000;
    }
    const narrative = asRecord(rec.narrative);
    const camera = asRecord(rec.camera);
    const scenePrompt = asRecord(rec.scenePrompt);
    return {
      shotId: matched?.id ?? rawShotId,
      index: matched?.index ?? index + 1,
      description: truncate(text(rec.description), 900),
      narrative: { role: text(narrative.role) || null, point: text(narrative.point) || null },
      camera: { framing: text(camera.framing) || null, movement: text(camera.movement) || null, angle: text(camera.angle) || null, lens: text(camera.lens) || null },
      lighting: truncate(text(rec.lighting), 300) || null,
      composition: truncate(text(rec.composition), 300) || null,
      visualStyle: truncate(text(rec.visualStyle), 300) || null,
      transitions: truncate(text(rec.transitions), 200) || null,
      onScreen: truncate(text(rec.onScreen), 400) || null,
      audio: truncate(text(rec.audio), 300) || null,
      characters: asArray(rec.characters).map(String).slice(0, 8),
      products: asArray(rec.products).map(String).slice(0, 8),
      scenery: asArray(rec.scenery).map(String).slice(0, 8),
      productionTechnique: truncate(text(rec.productionTechnique), 200) || null,
      evidenceType,
      confidence,
      evidence: asArray(rec.evidence).map((item) => truncate(text(item), 400)).filter(Boolean).slice(0, 6),
      labelProbs: normalizedProbs,
      scenePrompt: {
        imagePrompt: truncate(text(scenePrompt.image), 1200) || null,
        videoPrompt: truncate(text(scenePrompt.video), 1200) || null,
        motionPrompt: truncate(text(scenePrompt.motion), 600) || null,
      },
    };
  });
  const cast = asRecord(raw.cast);
  const techniques = asArray(raw.techniques).map((entry) => {
    const rec = asRecord(entry);
    if (!text(rec.name) && !text(rec.description)) return null;
    return {
      name: truncate(text(rec.name), 120),
      description: truncate(text(rec.description), 500),
      shotIds: asArray(rec.shotIds).map(String).slice(0, 12),
      evidenceType: "inferred" as const,
      source: "gateway",
      confidence: clamp01(rec.confidence, 0.6),
      evidence: truncate(text(rec.evidence), 300) || null,
    };
  }).filter((item): item is NonNullable<typeof item> => Boolean(item));
  const originalScenePrompts = asArray(raw.originalScenePrompts).map((entry) => {
    const rec = asRecord(entry);
    return {
      sceneIndex: num(rec.sceneIndex) ?? 1,
      imagePrompt: truncate(text(rec.imagePrompt), 1200) || null,
      videoPrompt: truncate(text(rec.videoPrompt), 1200) || null,
      camera: truncate(text(rec.camera), 160) || null,
      lighting: truncate(text(rec.lighting), 160) || null,
      transition: truncate(text(rec.transition), 80) || null,
      evidenceType: "inferred" as const,
      source: "gateway",
      confidence: clamp01(rec.confidence, 0.55),
    };
  });
  return {
    schema: "squadia.video-semantic.v1",
    status: "available",
    method: "provider-gateway",
    overview: {
      summary: truncate(text(overview.summary), 700) || null,
      hook: truncate(text(overview.hook), 400) || null,
      highlights: asArray(overview.highlights).map((item) => truncate(text(item), 300)).filter(Boolean).slice(0, 6),
      visualStyle: truncate(text(overview.visualStyle), 400) || null,
      narrative: truncate(text(overview.narrative), 500) || null,
      tone: truncate(text(overview.tone), 200) || null,
      productionTechniques: asArray(overview.productionTechniques).map((item) => truncate(text(item), 200)).filter(Boolean).slice(0, 16),
      observed: asArray(overview.observed).map((item) => truncate(text(item), 500)).filter(Boolean).slice(0, 12),
      inferred: asArray(overview.inferred).map((item) => truncate(text(item), 500)).filter(Boolean).slice(0, 12),
      limitations: asArray(overview.limitations).map((item) => truncate(text(item), 300)).filter(Boolean).slice(0, 8),
    },
    shots,
    cast: {
      style: truncate(text(cast.style), 400) || null,
      characters: asArray(cast.characters).map((item) => asRecord(item) as JsonObject).slice(0, 12),
      scenes: asArray(cast.scenes).map((item) => asRecord(item) as JsonObject).slice(0, 12),
      props: asArray(cast.props).map((item) => asRecord(item) as JsonObject).slice(0, 16),
    },
    techniques,
    originalScenePrompts,
    observations,
  };
}

export function semanticToReviewAnswers(semantic: JsonObject, knowledge: ReaVideoKnowledge): JsonObject | null {
  const shots = asArray(semantic.shots).map((entry) => {
    const rec = asRecord(entry);
    const matched = knowledge.shots.find((shot) => shot.id === text(rec.shotId)) ?? knowledge.shots.find((shot) => shot.index === num(rec.index));
    if (!matched) return null;
    const probs = rec.labelProbs && typeof rec.labelProbs === "object" ? asRecord(rec.labelProbs) : null;
    const hasProbs = Boolean(probs && Object.values(probs).some((value) => Number(value) > 0));
    if (!hasProbs && !text(rec.description)) return null;
    const scenePrompt = asRecord(rec.scenePrompt);
    const camera = asRecord(rec.camera);
    const cameraAnswer: Record<string, unknown> = {};
    if (hasProbs && camera.movement) {
      cameraAnswer.one_take = false;
      cameraAnswer.segments = [{ start: matched.startSeconds, end: matched.endSeconds, move: camera.movement }];
      cameraAnswer.path_en = [camera.movement, camera.framing].filter(Boolean).join("; ");
    }
    return {
      id: matched.id,
      time: `${matched.startSeconds.toFixed(2)}-${matched.endSeconds.toFixed(2)}`,
      label_probs: hasProbs ? probs : {},
      image_source: "unknown",
      evidence: asArray(rec.evidence).map(String).slice(0, 8),
      description: text(rec.description),
      narrative: { role: text(asRecord(rec.narrative).role), point: text(asRecord(rec.narrative).point) },
      embedded_assets: [],
      ai_edits: [],
      same_clip_as: null,
      ...(cameraAnswer.segments ? { camera: cameraAnswer } : {}),
      replication: {
        image_prompt: text(scenePrompt.imagePrompt),
        video_prompt: text(scenePrompt.videoPrompt),
        video_prompt_en: text(scenePrompt.videoPrompt),
        motion_prompt: text(scenePrompt.motionPrompt),
        motion_prompt_en: text(scenePrompt.motionPrompt),
      },
    };
  }).filter(Boolean);
  const overview = asRecord(semantic.overview);
  const cast = asRecord(semantic.cast);
  const story = {
    summary: text(overview.summary),
    hook: text(overview.hook),
    highlights: asArray(overview.highlights).map(String).filter(Boolean),
  };
  const hasStory = Boolean(story.summary || story.hook || story.highlights.length > 0);
  const hasCast = asArray(cast.characters).length + asArray(cast.scenes).length + asArray(cast.props).length > 0 || Boolean(text(cast.style));
  if ((!shots || shots.length === 0) && !hasStory && !hasCast) return null;
  return {
    by: "squadia-gateway",
    shots: shots ?? [],
    ...(hasStory ? { story } : {}),
    ...(hasCast ? { cast: { style: text(cast.style), characters: asArray(cast.characters), scenes: asArray(cast.scenes), props: asArray(cast.props) } } : {}),
  };
}

export function compareKnowledge(reference: ReaVideoKnowledge, target: ReaVideoKnowledge): JsonObject {
  const refMix = reference.creativeGuidance.productionTechniques;
  const targetMix = target.creativeGuidance.productionTechniques;
  const aspectSimilarity = () => {
    const refAspect = reference.source.width && reference.source.height ? reference.source.width / reference.source.height : null;
    const targetAspect = target.source.width && target.source.height ? target.source.width / target.source.height : null;
    if (!refAspect || !targetAspect) return 0.5;
    return clamp01(1 - Math.abs(refAspect - targetAspect) / Math.max(refAspect, targetAspect));
  };
  const durationSimilarity = () => {
    const refDuration = reference.source.durationSeconds || 1;
    const targetDuration = target.source.durationSeconds || 1;
    return clamp01(1 - Math.abs(refDuration - targetDuration) / Math.max(refDuration, targetDuration));
  };
  const rhythmProfile = (knowledge: ReaVideoKnowledge): number[] => {
    const shots = knowledge.shots;
    const total = knowledge.source.durationSeconds || shots.reduce((sum, shot) => sum + shot.durationSeconds, 0) || 1;
    const bins = new Array(10).fill(0);
    for (const shot of shots) {
      const start = Math.max(0, Math.min(0.999, shot.startSeconds / total));
      const end = Math.max(start, Math.min(1, shot.endSeconds / total));
      const first = Math.floor(start * 10);
      const last = Math.max(first, Math.ceil(end * 10) - 1);
      for (let bin = first; bin <= Math.min(9, last); bin += 1) bins[bin] += 1 / (last - first + 1);
    }
    return bins;
  };
  const rhythmSimilarity = () => {
    const a = rhythmProfile(reference);
    const b = rhythmProfile(target);
    const dot = a.reduce((sum, value, index) => sum + value * b[index]!, 0);
    const magA = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
    const magB = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
    return magA > 0 && magB > 0 ? clamp01(dot / (magA * magB)) : 0.5;
  };
  const shotCountSimilarity = () => {
    const a = reference.shots.length;
    const b = target.shots.length;
    if (a === 0 && b === 0) return 1;
    if (a === 0 || b === 0) return 0;
    return clamp01(Math.min(a, b) / Math.max(a, b));
  };
  const transitionSimilarity = () => {
    const listA = reference.creativeGuidance.transitionPlan;
    const listB = target.creativeGuidance.transitionPlan;
    if (listA.length === 0 && listB.length === 0) return 1;
    if (listA.length === 0 || listB.length === 0) return 0;
    const setA = new Set(listA);
    const setB = new Set(listB);
    const intersection = [...setA].filter((item) => setB.has(item)).length;
    return clamp01(intersection / new Set([...setA, ...setB]).size);
  };
  const cameraSimilarity = () => {
    const tokens = (knowledge: ReaVideoKnowledge) => new Set(knowledge.creativeGuidance.cameraGrammar.map((item) => item.toLowerCase()));
    const a = tokens(reference);
    const b = tokens(target);
    if (a.size === 0 || b.size === 0) return 0.5;
    const intersection = [...a].filter((item) => b.has(item)).length;
    return clamp01(intersection / new Set([...a, ...b]).size);
  };
  const methodSimilarity = () => {
    const counts = (knowledge: ReaVideoKnowledge) => {
      const map = new Map<string, number>();
      for (const shot of knowledge.shots) map.set(shot.productionMethod.label, (map.get(shot.productionMethod.label) ?? 0) + shot.durationSeconds);
      const total = [...map.values()].reduce((sum, value) => sum + value, 0) || 1;
      return new Map([...map.entries()].map(([key, value]) => [key, value / total]));
    };
    const a = counts(reference);
    const b = counts(target);
    const keys = new Set([...a.keys(), ...b.keys()]);
    let dot = 0;
    for (const key of keys) dot += (a.get(key) ?? 0) * (b.get(key) ?? 0);
    return clamp01(dot);
  };
  const audioSimilarity = () => {
    const a = reference.audio.metrics;
    const b = target.audio.metrics;
    const presence = [a.voice === b.voice, a.music === b.music, a.beatSyncedEdit === b.beatSyncedEdit].filter(Boolean).length / 3;
    const bpmA = num(a.tempoBpm);
    const bpmB = num(b.tempoBpm);
    const bpm = bpmA && bpmB ? clamp01(1 - Math.abs(bpmA - bpmB) / Math.max(bpmA, bpmB)) : 0.5;
    return clamp01(presence * 0.6 + bpm * 0.4);
  };
  const overlaySimilarity = () => {
    const densityA = reference.packaging.textCues.length / Math.max(1, reference.source.durationSeconds);
    const densityB = target.packaging.textCues.length / Math.max(1, target.source.durationSeconds);
    if (densityA === 0 && densityB === 0) return 1;
    if (densityA === 0 || densityB === 0) return 0.25;
    return clamp01(1 - Math.abs(densityA - densityB) / Math.max(densityA, densityB));
  };
  const styleSimilarity = () => {
    const a = new Set(reference.creativeGuidance.styleTokens.map((item) => item.toLowerCase()));
    const b = new Set(target.creativeGuidance.styleTokens.map((item) => item.toLowerCase()));
    if (a.size === 0 || b.size === 0) return 0.5;
    const intersection = [...a].filter((item) => b.has(item)).length;
    return clamp01(intersection / new Set([...a, ...b]).size);
  };
  const paletteSimilarity = () => {
    const a = reference.creativeGuidance.palette;
    const b = target.creativeGuidance.palette;
    if (a.length === 0 || b.length === 0) return 0.5;
    const matched = a.filter((color) => b.includes(color)).length;
    return clamp01(matched / Math.max(a.length, b.length));
  };
  const dims = {
    aspectRatio: aspectSimilarity(),
    duration: durationSimilarity(),
    rhythm: rhythmSimilarity(),
    shotCount: shotCountSimilarity(),
    transitions: transitionSimilarity(),
    camera: cameraSimilarity(),
    productionMethod: methodSimilarity(),
    audio: audioSimilarity(),
    overlays: overlaySimilarity(),
    style: styleSimilarity(),
    palette: paletteSimilarity(),
  };
  const weights: Record<keyof typeof dims, number> = {
    aspectRatio: 0.08, duration: 0.08, rhythm: 0.16, shotCount: 0.12, transitions: 0.08,
    camera: 0.12, productionMethod: 0.08, audio: 0.1, overlays: 0.06, style: 0.07, palette: 0.05,
  };
  let score = 0;
  for (const key of Object.keys(dims) as Array<keyof typeof dims>) score += dims[key] * weights[key];
  const percent = Math.round(score * 100);
  const suggestions: string[] = [];
  if (dims.rhythm < 0.7) suggestions.push("Ajustar o ritmo de cortes/duração das cenas para se aproximar da curva temporal da referência.");
  if (dims.shotCount < 0.7) suggestions.push("Rever a quantidade de cenas: a referência usa uma segmentação diferente.");
  if (dims.camera < 0.7) suggestions.push("Aproximar a gramática de câmera (movimento/enquadramento) das técnicas observadas na referência.");
  if (dims.transitions < 0.7) suggestions.push("Alinhar o plano de transições (cut/fade/slide) ao ritmo da referência.");
  if (dims.audio < 0.7) suggestions.push("Revisar presença/estrutura de voz, música e sincronização de edição em relação à referência.");
  if (dims.overlays < 0.7) suggestions.push("Revisar densidade/timing de legendas e elementos gráficos.");
  if (dims.aspectRatio < 0.9) suggestions.push("Ajustar proporção/Formato do vídeo ao da referência ou ao canal de entrega.");
  if (dims.style < 0.6 || dims.palette < 0.6) suggestions.push("Revisar direção de arte: a identidade do cliente deve ser preservada, mas técnicas/estilo podem ser aproximados sem copiar conteúdo protegido.");
  return {
    schema: REAVIDEO_COMPARE_SCHEMA,
    generatedAt: nowIso(),
    reference: {
      analysisId: reference.analysisId,
      filename: reference.source.filename,
      sha256: reference.source.sha256,
      durationSeconds: reference.source.durationSeconds,
      shotCount: reference.shots.length,
      verdict: reference.verdict.summary,
      evidenceTypes: reference.inferences.map((item) => item.source),
    },
    target: {
      analysisId: target.analysisId,
      filename: target.source.filename,
      sha256: target.source.sha256,
      durationSeconds: target.source.durationSeconds,
      shotCount: target.shots.length,
      verdict: target.verdict.summary,
    },
    score: percent,
    dimensions: Object.fromEntries(Object.entries(dims).map(([key, value]) => [key, Math.round(value * 1000) / 10])),
    observations: [
      { dimension: "rhythm", reference: reference.creativeGuidance.pacing, target: target.creativeGuidance.pacing, evidenceType: "measured" },
      { dimension: "camera", reference: reference.creativeGuidance.cameraGrammar, target: target.creativeGuidance.cameraGrammar, evidenceType: "observed_or_inferred" },
      { dimension: "productionMethod", reference: refMix.slice(0, 4), target: targetMix.slice(0, 4), evidenceType: "inferred" },
    ],
    suggestions: suggestions.slice(0, 10),
    ipNotice: "Comparação estrutural/técnica; não reutilize footage, áudio, textos, personagens ou marcas da referência.",
    limitations: [
      ...new Set([...reference.limitations.slice(0, 2), ...target.limitations.slice(0, 2)]),
      "Métricas comparam estrutura/ritmo/técnica; semântica criativa exige revisão humana ou multimodal (quando aplicada).",
    ],
  };
}

export async function extractVideoMdSections(packageDir: string, sections?: string[]): Promise<JsonObject> {
  const wanted = new Set((sections ?? []).map((entry) => entry.trim().toLowerCase()).filter(Boolean));
  const files: Array<{ key: string; rel: string; label: string }> = [
    { key: "video", rel: "VIDEO.md", label: "Card, veredito, visão geral e mapa (leitura inicial)" },
    { key: "timeline", rel: "video/timeline.md", label: "Timeline: uma linha por cena" },
    { key: "content", rel: "video/content.md", label: "Conteúdo, narrativa e falas" },
    { key: "cast", rel: "video/cast.md", label: "Elenco, cenários e objetos" },
    { key: "sound", rel: "video/sound.md", label: "Som: voz, música, efeitos, BPM" },
    { key: "rhythm", rel: "video/rhythm.md", label: "Ritmo, cortes, transições e keyframes" },
    { key: "packaging", rel: "video/packaging.md", label: "Legendas, textos estilizados, stickers, PiP" },
    { key: "remake", rel: "video/remake.md", label: "Plano de remake/recriação" },
    { key: "moments", rel: "video/moments.md", label: "Momentos especiais" },
    { key: "look", rel: "video/look.md", label: "Fotografia, câmera, iluminação e edição" },
  ];
  const selected = wanted.size === 0 ? files.slice(0, 3) : files.filter((file) => wanted.has(file.key) || wanted.has(file.rel.toLowerCase()));
  const outputs: JsonObject[] = [];
  let totalChars = 0;
  const ensureInside = (rel: string) => {
    const resolved = path.resolve(packageDir, rel);
    if (!resolved.startsWith(path.resolve(packageDir) + path.sep)) throw new CreativeError("invalid_path", "Caminho de seção inválido");
    return resolved;
  };
  for (const file of selected) {
    if (totalChars > 48_000) break;
    const content = await readFile(ensureInside(file.rel), "utf8").catch(() => null);
    if (!content) continue;
    const slice = content.slice(0, Math.max(1000, 32_000 - totalChars));
    outputs.push({ section: file.key, path: file.rel, label: file.label, approxTokens: Math.round(slice.length / 4), content: slice, truncated: slice.length < content.length });
    totalChars += slice.length;
  }
  if (wanted.has("shots")) {
    for (let index = 1; index <= 24 && totalChars < 48_000; index += 1) {
      const rel = `video/shots/${String(index).padStart(2, "0")}.md`;
      const content = await readFile(ensureInside(rel), "utf8").catch(() => null);
      if (!content) continue;
      const slice = content.slice(0, Math.max(1000, 24_000 - totalChars));
      outputs.push({ section: `shot-${index}`, path: rel, label: `Detalhe da cena ${index}`, approxTokens: Math.round(slice.length / 4), content: slice, truncated: slice.length < content.length });
      totalChars += slice.length;
    }
  }
  return {
    packageDir,
    availableSections: files.map((file) => file.key),
    selected: outputs.map((entry) => ({ section: entry.section, path: entry.path, approxTokens: entry.approxTokens, truncated: entry.truncated })),
    approxTokens: Math.round(totalChars / 4),
    sections: outputs,
  };
}

export function buildStudioDocumentFromStoryboard(
  storyboard: VideoStoryboard,
  brand: BrandKit,
  options: { name?: string; referenceAnalysisId?: string | null } = {},
): StudioDocument {
  const width = storyboard.width;
  const height = storyboard.height;
  const margin = Math.round(Math.min(width, height) * 0.07);
  const layers: StudioLayer[] = [
    { id: "background", name: "Fundo", type: "rect", x: 0, y: 0, width, height, fill: brand.palette.background || "#0B101C" },
  ];
  let cursorMs = 0;
  for (const [index, scene] of storyboard.scenes.entries()) {
    const startMs = Math.round(cursorMs);
    const endMs = Math.min(Math.round(storyboard.durationSeconds * 1000), Math.round(cursorMs + scene.durationSeconds * 1000));
    cursorMs = endMs;
    const title = scene.onScreen.title || scene.title || `Cena ${index + 1}`;
    const body = scene.onScreen.body || scene.onScreen.subtitle || scene.narration || "";
    layers.push({
      id: `scene-${index + 1}-title`,
      name: `Cena ${index + 1} — título`,
      type: "text",
      x: margin,
      y: Math.round(height * 0.32),
      width: width - margin * 2,
      height: Math.round(height * 0.18),
      text: title,
      fontFamily: brand.fonts.heading || "Poppins",
      fontSize: Math.max(28, Math.round(Math.min(width, height) * 0.07)),
      fontWeight: 700,
      color: brand.palette.text || "#F7FAFF",
      align: "left",
      verticalAlign: "top",
      maxLines: 4,
      startMs,
      endMs,
    });
    if (body) {
      layers.push({
        id: `scene-${index + 1}-body`,
        name: `Cena ${index + 1} — texto`,
        type: "text",
        x: margin,
        y: Math.round(height * 0.48),
        width: width - margin * 2,
        height: Math.round(height * 0.22),
        text: body,
        fontFamily: brand.fonts.body || "Inter",
        fontSize: Math.max(18, Math.round(Math.min(width, height) * 0.032)),
        fontWeight: 400,
        color: brand.palette.text || "#F7FAFF",
        align: "left",
        verticalAlign: "top",
        maxLines: 5,
        startMs,
        endMs,
      });
    }
    if (scene.onScreen.cta) {
      layers.push({
        id: `scene-${index + 1}-cta`,
        name: `Cena ${index + 1} — CTA`,
        type: "text",
        x: margin,
        y: Math.round(height * 0.72),
        width: Math.round((width - margin * 2) * 0.7),
        height: Math.round(Math.min(width, height) * 0.08),
        text: scene.onScreen.cta,
        fontFamily: brand.fonts.heading || "Poppins",
        fontSize: Math.max(20, Math.round(Math.min(width, height) * 0.035)),
        fontWeight: 700,
        color: brand.palette.accent || "#F5B84B",
        align: "left",
        verticalAlign: "middle",
        maxLines: 1,
        startMs,
        endMs,
      });
    }
  }
  return normalizeStudioDocument({
    schema: "squadia.studio.v1",
    name: truncate(options.name || storyboard.name || "Storyboard audiovisual", 140),
    kind: "video" as StudioProjectKind,
    width,
    height,
    fps: storyboard.fps,
    durationMs: Math.round(storyboard.durationSeconds * 1000),
    background: brand.palette.background || "#0B101C",
    layers,
    tracks: [],
    audio: [],
    markers: storyboard.scenes.reduce<Array<Record<string, unknown>>>((acc, scene, index) => {
      const previous = acc[index - 1];
      const startMs = previous ? Number(previous.timeMs ?? 0) + Number(previous.durationMs ?? 0) : 0;
      acc.push({ id: scene.id, name: scene.title, timeMs: startMs, durationMs: Math.round(scene.durationSeconds * 1000) });
      return acc;
    }, []).map((marker) => ({ ...marker, timeMs: Number(marker.timeMs), name: String(marker.name) })) as never[],
    metadata: {
      generatedBy: "creative_storyboard_extract",
      storyboard,
      referenceAnalysisId: options.referenceAnalysisId ?? null,
      originalProduction: true,
    },
  });
}

export async function imageFilesFromPackage(
  packageDir: string,
  knowledge: ReaVideoKnowledge,
  options: { maxImages?: number } = {},
): Promise<Array<{ slot: number; label: string; kind: string; shotId: string | null; filePath: string; bytes: Buffer; contentType: string }>> {
  const maxImages = Math.max(1, Math.min(6, options.maxImages ?? 4));
  const candidates: Array<{ rel: string; label: string; kind: string; shotId: string | null }> = [];
  if (await stat(path.join(packageDir, "storyboard.jpg")).then((info) => info.isFile()).catch(() => false)) {
    candidates.push({ rel: "storyboard.jpg", label: "Visão geral do vídeo (storyboard com todas as cenas)", kind: "storyboard", shotId: null });
  }
  const orderedShots = [...knowledge.shots].sort((a, b) => {
    const aLow = a.productionMethod.uncertain || a.productionMethod.confidence < 0.65 ? 0 : 1;
    const bLow = b.productionMethod.uncertain || b.productionMethod.confidence < 0.65 ? 0 : 1;
    return aLow - bLow || a.index - b.index;
  });
  for (const shot of orderedShots) {
    const assets = shot.assets;
    const rel = text(assets.sheet) || text(assets.first_frame) || text(assets.last_frame);
    if (!rel) continue;
    candidates.push({ rel, label: `Câmera ${shot.index} (${shot.startSeconds.toFixed(2)}–${shot.endSeconds.toFixed(2)}s): ${shot.description || shot.productionMethod.label}`, kind: "shot_keyframes", shotId: shot.id });
    if (candidates.length >= maxImages) break;
  }
  const results: Array<{ slot: number; label: string; kind: string; shotId: string | null; filePath: string; bytes: Buffer; contentType: string }> = [];
  for (const candidate of candidates) {
    if (results.length >= maxImages) break;
    const filePath = path.resolve(packageDir, candidate.rel);
    if (!filePath.startsWith(path.resolve(packageDir) + path.sep)) continue;
    const bytes = await readFile(filePath).catch(() => null);
    if (!bytes?.length) continue;
    results.push({
      slot: results.length + 1,
      label: candidate.label,
      kind: candidate.kind,
      shotId: candidate.shotId,
      filePath,
      bytes,
      contentType: mimeForExtension(filePath) || "image/jpeg",
    });
  }
  return results;
}

export function mergeSemanticIntoKnowledge(knowledge: ReaVideoKnowledge, semantic: JsonObject): ReaVideoKnowledge {
  const overview = asRecord(semantic.overview);
  const cast = asRecord(semantic.cast);
  const summaryText = text(overview.summary);
  const hook = text(overview.hook);
  const highlights = asArray(overview.highlights).map((item) => truncate(text(item), 300)).filter(Boolean).slice(0, 6);
  const visualStyle = text(overview.visualStyle);
  const narrativeText = text(overview.narrative);
  const shotUpdates = new Map<string, Record<string, unknown>>();
  for (const entry of asArray(semantic.shots)) {
    const rec = asRecord(entry);
    const shotId = text(rec.shotId);
    if (shotId) shotUpdates.set(shotId, rec);
  }
  const updatedShots = knowledge.shots.map((shot) => {
    const update = shotUpdates.get(shot.id);
    if (!update) return shot;
    const evidenceType = update.evidenceType === "observed" ? "observed" as const : "inferred" as const;
    const confidence = clamp01(update.confidence, evidenceType === "observed" ? 0.75 : 0.55);
    const cameraUpdate = asRecord(update.camera);
    const narrativeUpdate = asRecord(update.narrative);
    const scenePrompt = asRecord(update.scenePrompt);
    const newEvidence: ReaVideoEvidenceItem[] = asArray(update.evidence).map((item) => ({
      kind: evidenceType,
      source: "gateway" as const,
      text: truncate(text(item), 400),
      confidence,
    })).filter((item) => Boolean(item.text));
    return {
      ...shot,
      description: text(update.description) || shot.description,
      narrative: text(narrativeUpdate.role) || text(narrativeUpdate.point)
        ? { role: text(narrativeUpdate.role) || shot.narrative?.role || null, point: text(narrativeUpdate.point) || shot.narrative?.point || null }
        : shot.narrative,
      camera: {
        ...shot.camera,
        movement: shot.camera.movement || text(cameraUpdate.movement) || null,
        shotSize: shot.camera.shotSize || text(cameraUpdate.framing) || null,
        angle: shot.camera.angle || text(cameraUpdate.angle) || null,
        lens: shot.camera.lens || text(cameraUpdate.lens) || null,
      },
      lighting: {
        ...shot.lighting,
        summary: shot.lighting.summary || text(update.lighting) || null,
      },
      composition: {
        ...shot.composition,
        framingNotes: shot.composition.framingNotes || text(update.composition) || null,
      },
      visualStyle: text(update.visualStyle) || shot.visualStyle,
      productionTechniques: [...new Set([
        ...shot.productionTechniques,
        ...(text(update.productionTechnique) ? [text(update.productionTechnique)] : []),
        ...(evidenceType === "observed" ? ["revisão multimodal (observado)"] : ["revisão multimodal (inferido)"]),
      ])].slice(0, 12),
      prompts: {
        imagePrompt: shot.prompts.imagePrompt || text(scenePrompt.imagePrompt) || null,
        videoPrompt: shot.prompts.videoPrompt || text(scenePrompt.videoPrompt) || null,
        motionPrompt: shot.prompts.motionPrompt || text(scenePrompt.motionPrompt) || null,
      },
      productionMethod: {
        ...shot.productionMethod,
        evidence: undefined,
      } as unknown as ReaVideoShotKnowledge["productionMethod"],
      evidence: [...shot.evidence, ...newEvidence].slice(0, 24),
    };
  });
  for (const shot of updatedShots) {
    if (shot.productionMethod && "evidence" in (shot.productionMethod as unknown as Record<string, unknown>)) {
      delete (shot.productionMethod as unknown as Record<string, unknown>).evidence;
    }
  }
  const semanticTechniques = asArray(semantic.techniques).map((entry) => asRecord(entry)).map((rec) => ({
    text: [text(rec.name), text(rec.description)].filter(Boolean).join(": ") || "técnica inferida",
    source: "gateway",
    confidence: clamp01(rec.confidence, 0.6),
  }));
  const overviewTechniques = asArray(overview.productionTechniques).map((item) => truncate(text(item), 200)).filter(Boolean);
  const semanticPromptList = asArray(semantic.originalScenePrompts).map((entry) => asRecord(entry) as JsonObject);
  const scenePromptList = updatedShots.map((shot) => ({
    sceneIndex: shot.index,
    durationSeconds: shot.durationSeconds,
    evidenceType: "inferred",
    source: "gateway",
    imagePrompt: shot.prompts.imagePrompt,
    videoPrompt: shot.prompts.videoPrompt,
    motionPrompt: shot.prompts.motionPrompt,
    camera: shot.camera.movement || shot.camera.shotSize,
    lighting: shot.lighting.summary || shot.lighting.direction,
    transition: shot.transitionIn || "cut",
  }));
  const observed = asArray(overview.observed).map((item) => ({ kind: "observed" as const, source: "gateway" as const, text: truncate(text(item), 500), confidence: 0.8 })).filter((item) => Boolean(item.text));
  const inferred = asArray(overview.inferred).map((item) => ({ kind: "inferred" as const, source: "gateway" as const, text: truncate(text(item), 500), confidence: 0.6 })).filter((item) => Boolean(item.text));
  const semanticLimitations = asArray(overview.limitations).map((item) => `Multimodal: ${truncate(text(item), 300)}`).filter(Boolean);
  return {
    ...knowledge,
    shots: updatedShots,
    narrative: {
      ...knowledge.narrative,
      summary: summaryText || knowledge.narrative.summary,
      hook: hook || knowledge.narrative.hook,
      highlights: highlights.length > 0 ? highlights : knowledge.narrative.highlights,
      structure: narrativeText || knowledge.narrative.structure,
      style: visualStyle || knowledge.narrative.style,
    },
    cast: {
      characters: asArray(cast.characters).length > 0 ? asArray(cast.characters).map((item) => asRecord(item) as JsonObject) : knowledge.cast.characters,
      scenes: asArray(cast.scenes).length > 0 ? asArray(cast.scenes).map((item) => asRecord(item) as JsonObject) : knowledge.cast.scenes,
      props: asArray(cast.props).length > 0 ? asArray(cast.props).map((item) => asRecord(item) as JsonObject) : knowledge.cast.props,
      style: text(cast.style) || knowledge.cast.style,
    },
    evidence: [...knowledge.evidence, ...observed].slice(0, 200),
    inferences: [
      ...knowledge.inferences,
      ...inferred.map((item) => ({ text: item.text, source: item.source, confidence: item.confidence })),
      ...semanticTechniques.map((item) => ({ text: item.text, source: item.source, confidence: item.confidence })),
    ].slice(0, 160),
    creativeGuidance: {
      ...knowledge.creativeGuidance,
      styleTokens: [...new Set([...(visualStyle ? [visualStyle] : []), ...knowledge.creativeGuidance.styleTokens])].slice(0, 18),
      productionTechniques: [...new Set([...overviewTechniques, ...semanticTechniques.map((item) => item.text), ...knowledge.creativeGuidance.productionTechniques])].slice(0, 28),
      originalScenePrompts: semanticPromptList.length > 0
        ? semanticPromptList.map((entry, index) => ({ ...entry, sceneIndex: num(entry.sceneIndex) ?? index + 1, source: "gateway" }))
        : scenePromptList.length > 0 ? scenePromptList : knowledge.creativeGuidance.originalScenePrompts,
      audioPlan: {
        ...knowledge.creativeGuidance.audioPlan,
        semanticNotes: asArray(semantic.shots).map((entry) => text(asRecord(entry).audio)).filter(Boolean).slice(0, 8),
      },
    },
    limitations: [...new Set([...knowledge.limitations.filter((item) => !item.startsWith("Análise determinística local")), ...semanticLimitations])],
  };
}

export function renderAnalysisMarkdown(knowledge: ReaVideoKnowledge, semantic: JsonObject, meta: { analysisId: string; packageDir: string; videoMdPath?: string }): string {
  const lines: string[] = [];
  const semanticOverview = asRecord(semantic.overview);
  lines.push(`# Análise audiovisual SquadIA × ReaVideo`);
  lines.push("");
  lines.push(`- **Análise:** ${meta.analysisId}`);
  lines.push(`- **Vídeo:** ${knowledge.source.filename} (${knowledge.source.width ?? "?"}×${knowledge.source.height ?? "?"}, ${knowledge.source.durationSeconds.toFixed(2)}s, ${knowledge.source.fps ?? "?"} fps)`);
  lines.push(`- **SHA-256:** ${knowledge.source.sha256 || "n/d"}`);
  lines.push(`- **Veredito (inferido):** ${knowledge.verdict.summary} (confiança ${knowledge.verdict.confidence === null ? "n/d" : `${Math.round(knowledge.verdict.confidence * 100)}%`})`);
  lines.push(`- **Cenas:** ${knowledge.shots.length} · **Keyframes registrados:** ${knowledge.packaging.textCues.length} textos em tela`);
  lines.push(`- **Pacote VIDEO.md:** ${meta.videoMdPath ?? "VIDEO.md na pasta da análise"}`);
  lines.push("");
  lines.push("## Resumo e narrativa");
  lines.push(semanticOverview.summary ? String(semanticOverview.summary) : knowledge.narrative.summary || "Sem resumo semântico (análise determinística local).");
  if (semanticOverview.hook) lines.push(`- **Hook:** ${String(semanticOverview.hook)}`);
  if (knowledge.narrative.highlights.length > 0) lines.push(`- **Destaques:** ${knowledge.narrative.highlights.join(" · ")}`);
  lines.push(`- **Estilo visual:** ${text(semanticOverview.visualStyle) || knowledge.narrative.style || "n/d"}`);
  lines.push("");
  lines.push("## Evidências observadas vs inferências");
  lines.push("| Origem | Tipo | Confiança | Conteúdo |");
  lines.push("|---|---|---|---|");
  for (const item of knowledge.evidence.slice(0, 24)) {
    lines.push(`| ${item.source} | ${item.kind} | ${item.confidence === null ? "—" : item.confidence.toFixed(2)} | ${String(item.text).replace(/\|/g, "/").slice(0, 220)} |`);
  }
  for (const item of knowledge.inferences.slice(0, 16)) {
    lines.push(`| ${item.source} | inferência | ${item.confidence === null ? "—" : item.confidence.toFixed(2)} | ${String(item.text).replace(/\|/g, "/").slice(0, 220)} |`);
  }
  lines.push("");
  lines.push("## Cenas");
  for (const shot of knowledge.shots) {
    lines.push(`### Cena ${shot.index} (${shot.startSeconds.toFixed(2)}–${shot.endSeconds.toFixed(2)}s)`);
    lines.push(`- Método provável: **${shot.productionMethod.label}** (${Math.round(shot.productionMethod.confidence * 100)}%, ${shot.productionMethod.evidenceType}; decidido por ${shot.productionMethod.decidedBy})`);
    if (shot.description) lines.push(`- Descrição observada/inferida: ${shot.description}`);
    lines.push(`- Câmera: ${shot.camera.movement ?? "n/d"} · Enquadramento: ${shot.camera.shotSize ?? "n/d"} · Iluminação: ${shot.lighting.summary ?? shot.lighting.direction ?? "n/d"}`);
    if (shot.onScreenText.length > 0) lines.push(`- Textos em tela observados: ${shot.onScreenText.slice(0, 6).join(" / ")}`);
    if (shot.productionTechniques.length > 0) lines.push(`- Técnicas: ${shot.productionTechniques.join("; ")}`);
    if (shot.prompts.imagePrompt || shot.prompts.videoPrompt) lines.push(`- Prompt original sugerido: ${shot.prompts.imagePrompt ?? shot.prompts.videoPrompt}`);
  }
  lines.push("");
  lines.push("## Áudio");
  lines.push(`- Voz: ${knowledge.audio.metrics.voice === true ? "detectada" : "não detectada"} · Música: ${knowledge.audio.metrics.music === true ? "detectada" : "não detectada"} · SFX: ${knowledge.audio.metrics.sfx ?? 0} · BPM: ${knowledge.audio.metrics.tempoBpm ?? "n/d"}`);
  if (text(knowledge.audio.stems.model)) lines.push(`- Modelo de separação: ${knowledge.audio.stems.model} · Stems: original/vocals/music/effects`);
  lines.push("");
  lines.push("## Técnicas e plano original");
  for (const technique of knowledge.creativeGuidance.productionTechniques.slice(0, 16)) lines.push(`- ${technique}`);
  lines.push("");
  lines.push("### Prompts estruturados por cena (produção original)");
  for (const entry of knowledge.creativeGuidance.originalScenePrompts) {
    const rec = asRecord(entry);
    lines.push(`- Cena ${String(rec.sceneIndex ?? "?")}: ${text(rec.imagePrompt) || text(rec.videoPrompt) || "n/d"} (confiança ${String(rec.confidence ?? "n/d")})`);
  }
  lines.push("");
  lines.push("## Propriedade intelectual");
  for (const rule of knowledge.creativeGuidance.doNotCopy) lines.push(`- ${rule}`);
  lines.push("");
  lines.push("## Limitações");
  for (const limitation of knowledge.limitations) lines.push(`- ${limitation}`);
  lines.push("");
  return lines.join("\n");
}
