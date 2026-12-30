import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createCanvas,
  GlobalFonts,
  loadImage,
  Path2D,
  type Canvas,
  type Image as CanvasImage,
  type SKRSContext2D,
} from "@napi-rs/canvas";
import type { ComponentManager } from "./components.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { BUNDLED_FONTS, bundledFontDir, resolveBundledFontFamily } from "./fonts.js";
import { newId, nowIso, safeSegment } from "./paths.js";
import { spawnProcess } from "./process-runner.js";
import { getFfmpegCapabilities, selectEncoders } from "./media.js";
import { applyEasing, type EasingName, type TransitionType } from "./timeline.js";
import type { JsonObject } from "./types.js";

// ---------------------------------------------------------------------------
// Document model
// ---------------------------------------------------------------------------

export type StudioProjectKind = "image" | "banner" | "ad" | "carousel" | "video" | "story" | "thumbnail" | "landing";

export interface StudioSourceRef {
  assetId?: string;
  artifactId?: string;
  attachmentId?: string;
  filePath?: string;
  dataBase64?: string;
  dataUrl?: string;
  filename?: string;
  /** Video layers may reference a frame offset inside the source. */
  mediaType?: "image" | "video" | "audio" | "font" | "other";
}

export interface StudioKeyframe {
  property: string;
  timeMs: number;
  value: number | number[] | string;
  easing?: EasingName;
}

export interface StudioShadowEffect {
  color?: string;
  blur?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface StudioEffects {
  shadow?: StudioShadowEffect;
  blur?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  grayscale?: number;
  stroke?: { color?: string; width?: number };
}

export interface StudioMask {
  type: "none" | "rect" | "ellipse" | "path" | "image" | "alpha";
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
  path?: string;
  source?: StudioSourceRef;
  invert?: boolean;
  feather?: number;
}

export interface StudioTransition {
  type: TransitionType | "slide-right" | "slide-up" | "slide-down" | "wipe-right" | "zoom";
  durationMs: number;
  easing?: EasingName;
}

export interface StudioLayerBase {
  id: string;
  name: string;
  type: "rect" | "ellipse" | "line" | "polygon" | "star" | "text" | "image" | "video" | "vector" | "group" | "audio";
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  startMs?: number;
  endMs?: number;
  blendMode?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  points?: number[][];
  sides?: number;
  innerRadiusRatio?: number;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  align?: "left" | "center" | "right" | "justify";
  verticalAlign?: "top" | "middle" | "bottom";
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: "none" | "uppercase" | "lowercase" | "capitalize";
  maxLines?: number;
  source?: StudioSourceRef;
  fit?: "cover" | "contain" | "fill" | "none";
  crop?: { x: number; y: number; width: number; height: number };
  paths?: Array<{ d: string; fill?: string; stroke?: string; strokeWidth?: number; fillRule?: "nonzero" | "evenodd" }>;
  viewBox?: [number, number, number, number];
  children?: StudioLayer[];
  mask?: StudioMask;
  effects?: StudioEffects;
  keyframes?: StudioKeyframe[];
  transitionIn?: StudioTransition;
  transitionOut?: StudioTransition;
  zIndex?: number;
  metadata?: JsonObject;
}

export type StudioLayer = StudioLayerBase;

export interface StudioTrack {
  id: string;
  name: string;
  kind: "video" | "overlay" | "audio";
  layerIds: string[];
  muted?: boolean;
  locked?: boolean;
}

export interface StudioAudioTrack {
  id: string;
  name: string;
  source: StudioSourceRef;
  startMs?: number;
  endMs?: number;
  volume?: number;
  fadeInMs?: number;
  fadeOutMs?: number;
}

export interface StudioDocument {
  schema: "squadia.studio.v1";
  name: string;
  kind: StudioProjectKind;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  background: string;
  layers: StudioLayer[];
  tracks: StudioTrack[];
  audio: StudioAudioTrack[];
  markers: Array<{ id: string; timeMs: number; label: string }>;
  metadata: JsonObject;
}

const MAX_DIMENSION = 8192;
const MIN_DIMENSION = 16;
const MAX_LAYERS = 250;
const MAX_DURATION_MS = 30 * 60 * 1000;
const MAX_KEYFRAMES_PER_LAYER = 500;
const MAX_TEXT_CHARS = 20_000;

const HEX_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]{1,80}\)|hsla?\([^)]{1,80}\)|transparent)$/;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = asNumber(value);
  if (num === undefined) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanColor(value: unknown, fallback: string | undefined): string | undefined {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (/^(linear|radial)-gradient\(/.test(trimmed)) {
    if (trimmed.length <= 600 && !/[;\u0000-\u001f]/.test(trimmed)) return trimmed;
    return fallback;
  }
  if (HEX_COLOR.test(trimmed) || /^[a-zA-Z]{3,20}$/.test(trimmed)) return trimmed;
  return fallback;
}

function cleanId(prefix: string, value: unknown, fallback?: string): string {
  const raw = asString(value).trim();
  if (raw && /^[A-Za-z0-9_.:-]{1,100}$/.test(raw)) return raw;
  if (fallback) return fallback;
  return `${prefix}_${newId().slice(0, 8)}`;
}

function cleanTransition(raw: unknown): StudioTransition | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const allowed: StudioTransition["type"][] = [
    "cut", "fade", "slide-left", "slide-right", "slide-up", "slide-down",
    "wipe-left", "wipe-right", "zoom",
  ];
  const type = allowed.includes(record.type as StudioTransition["type"]) ? record.type as StudioTransition["type"] : "fade";
  const durationMs = clampNumber(record.durationMs, 0, 60_000, 400);
  const easing = ["linear", "ease-in", "ease-out", "ease-in-out", "ease-in-cubic", "ease-out-cubic", "ease-in-out-cubic", "back-out"].includes(String(record.easing))
    ? record.easing as EasingName
    : undefined;
  return { type, durationMs, ...(easing ? { easing } : {}) };
}

function cleanSource(raw: unknown): StudioSourceRef | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const source: StudioSourceRef = {};
  for (const key of ["assetId", "artifactId", "attachmentId", "filePath", "dataBase64", "dataUrl", "filename"] as const) {
    const value = asString(record[key]).trim();
    if (value) source[key] = key === "dataBase64" || key === "dataUrl" ? value.slice(0, 30 * 1024 * 1024) : value.slice(0, 2000);
  }
  const mediaType = ["image", "video", "audio", "font", "other"].includes(String(record.mediaType))
    ? record.mediaType as StudioSourceRef["mediaType"]
    : undefined;
  if (mediaType) source.mediaType = mediaType;
  if (Object.keys(source).length === 0) return undefined;
  return source;
}

function cleanMask(raw: unknown): StudioMask | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const types: StudioMask["type"][] = ["none", "rect", "ellipse", "path", "image", "alpha"];
  const type = types.includes(record.type as StudioMask["type"]) ? record.type as StudioMask["type"] : "none";
  if (type === "none") return { type };
  const mask: StudioMask = { type };
  if (asNumber(record.x) !== undefined) mask.x = asNumber(record.x);
  if (asNumber(record.y) !== undefined) mask.y = asNumber(record.y);
  if (asNumber(record.width) !== undefined) mask.width = Math.max(0, asNumber(record.width)!);
  if (asNumber(record.height) !== undefined) mask.height = Math.max(0, asNumber(record.height)!);
  if (asNumber(record.radius) !== undefined) mask.radius = Math.max(0, asNumber(record.radius)!);
  if (typeof record.path === "string" && record.path.length < 100_000) mask.path = record.path;
  if (record.source) mask.source = cleanSource(record.source);
  if (record.invert === true) mask.invert = true;
  if (asNumber(record.feather) !== undefined) mask.feather = Math.max(0, Math.min(200, asNumber(record.feather)!));
  return mask;
}

function cleanEffects(raw: unknown): StudioEffects | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const effects: StudioEffects = {};
  if (record.shadow && typeof record.shadow === "object") {
    const shadow = record.shadow as Record<string, unknown>;
    effects.shadow = {
      color: cleanColor(shadow.color, "rgba(0,0,0,0.45)"),
      blur: clampNumber(shadow.blur, 0, 200, 12),
      offsetX: clampNumber(shadow.offsetX, -500, 500, 0),
      offsetY: clampNumber(shadow.offsetY, -500, 500, 8),
    };
  }
  for (const key of ["blur", "brightness", "contrast", "saturation", "grayscale"] as const) {
    const num = asNumber(record[key]);
    if (num === undefined) continue;
    if (key === "blur") effects.blur = Math.max(0, Math.min(100, num));
    else if (key === "brightness" || key === "contrast") effects[key] = Math.max(0, Math.min(4, num));
    else if (key === "saturation") effects.saturation = Math.max(0, Math.min(4, num));
    else effects.grayscale = Math.max(0, Math.min(1, num));
  }
  if (record.stroke && typeof record.stroke === "object") {
    const stroke = record.stroke as Record<string, unknown>;
    effects.stroke = {
      color: cleanColor(stroke.color, "#ffffff"),
      width: clampNumber(stroke.width, 0, 100, 2),
    };
  }
  return Object.keys(effects).length > 0 ? effects : undefined;
}

function cleanKeyframes(raw: unknown): StudioKeyframe[] | undefined {
  const list = asArray(raw)
    .map((entry) => {
      const record = asRecord(entry);
      const property = asString(record.property).trim();
      const timeMs = asNumber(record.timeMs);
      if (!property || timeMs === undefined) return null;
      const valueRaw = record.value;
      let value: StudioKeyframe["value"];
      if (typeof valueRaw === "number" && Number.isFinite(valueRaw)) value = valueRaw;
      else if (typeof valueRaw === "string") value = valueRaw.slice(0, 2000);
      else if (Array.isArray(valueRaw) && valueRaw.length <= 16 && valueRaw.every((v) => typeof v === "number" && Number.isFinite(v))) value = valueRaw as number[];
      else return null;
      const easing = ["linear", "ease-in", "ease-out", "ease-in-out", "ease-in-cubic", "ease-out-cubic", "ease-in-out-cubic", "back-out"].includes(String(record.easing))
        ? record.easing as EasingName
        : undefined;
      return { property, timeMs: Math.max(0, Math.min(MAX_DURATION_MS, timeMs)), value, ...(easing ? { easing } : {}) } as StudioKeyframe;
    })
    .filter((entry): entry is StudioKeyframe => Boolean(entry))
    .slice(0, MAX_KEYFRAMES_PER_LAYER)
    .sort((a, b) => a.timeMs - b.timeMs);
  return list.length > 0 ? list : undefined;
}

function cleanLayer(raw: unknown, depth: number, durationMs: number): StudioLayer | null {
  if (!raw || typeof raw !== "object" || depth > 4) return null;
  const record = raw as Record<string, unknown>;
  const allowedTypes: StudioLayer["type"][] = ["rect", "ellipse", "line", "polygon", "star", "text", "image", "video", "vector", "group", "audio"];
  const type = allowedTypes.includes(record.type as StudioLayer["type"]) ? record.type as StudioLayer["type"] : "rect";
  const width = clampNumber(record.width, 0, MAX_DIMENSION, type === "text" ? 600 : 200);
  const height = clampNumber(record.height, 0, MAX_DIMENSION, type === "text" ? 120 : 200);
  const startMs = clampNumber(record.startMs, 0, MAX_DURATION_MS, 0);
  const endMs = clampNumber(record.endMs, startMs, MAX_DURATION_MS, durationMs);
  const layer: StudioLayer = {
    id: cleanId("layer", record.id),
    name: asString(record.name, type).slice(0, 120) || type,
    type,
    x: clampNumber(record.x, -100_000, 100_000, 0),
    y: clampNumber(record.y, -100_000, 100_000, 0),
    width,
    height,
    rotation: clampNumber(record.rotation, -36_000, 36_000, 0),
    opacity: clampNumber(record.opacity, 0, 1, 1),
    visible: record.visible !== false,
    locked: record.locked === true,
    startMs,
    endMs,
  };
  if (asNumber(record.zIndex) !== undefined) layer.zIndex = asNumber(record.zIndex);
  if (typeof record.blendMode === "string" && record.blendMode.length < 40) layer.blendMode = record.blendMode;
  const fill = cleanColor(record.fill, undefined);
  if (fill) layer.fill = fill;
  const stroke = cleanColor(record.stroke, undefined);
  if (stroke) layer.stroke = stroke;
  if (asNumber(record.strokeWidth) !== undefined) layer.strokeWidth = clampNumber(record.strokeWidth, 0, 200, 1);
  if (asNumber(record.radius) !== undefined) layer.radius = clampNumber(record.radius, 0, 4000, 0);
  if (Array.isArray(record.points)) {
    layer.points = record.points
      .filter((p): p is number[] => Array.isArray(p) && p.length >= 2 && p.every((n) => typeof n === "number" && Number.isFinite(n)))
      .slice(0, 500)
      .map((p) => [p[0]!, p[1]!]);
  }
  if (asNumber(record.sides) !== undefined) layer.sides = clampNumber(record.sides, 3, 64, 5);
  if (asNumber(record.innerRadiusRatio) !== undefined) layer.innerRadiusRatio = clampNumber(record.innerRadiusRatio, 0.05, 0.95, 0.45);
  if (typeof record.text === "string") layer.text = record.text.slice(0, MAX_TEXT_CHARS);
  if (typeof record.fontFamily === "string") layer.fontFamily = record.fontFamily.slice(0, 120);
  if (asNumber(record.fontSize) !== undefined) layer.fontSize = clampNumber(record.fontSize, 4, 2000, 48);
  if (asNumber(record.fontWeight) !== undefined) layer.fontWeight = clampNumber(record.fontWeight, 100, 900, 400);
  const color = cleanColor(record.color, undefined);
  if (color) layer.color = color;
  if (["left", "center", "right", "justify"].includes(String(record.align))) layer.align = record.align as StudioLayer["align"];
  if (["top", "middle", "bottom"].includes(String(record.verticalAlign))) layer.verticalAlign = record.verticalAlign as StudioLayer["verticalAlign"];
  if (asNumber(record.lineHeight) !== undefined) layer.lineHeight = clampNumber(record.lineHeight, 0.5, 4, 1.2);
  if (asNumber(record.letterSpacing) !== undefined) layer.letterSpacing = clampNumber(record.letterSpacing, -50, 200, 0);
  if (["none", "uppercase", "lowercase", "capitalize"].includes(String(record.textTransform))) layer.textTransform = record.textTransform as StudioLayer["textTransform"];
  if (asNumber(record.maxLines) !== undefined) layer.maxLines = clampNumber(record.maxLines, 1, 100, 10);
  const source = cleanSource(record.source);
  if (source) {
    if (type === "video" && !source.mediaType) source.mediaType = "video";
    if (type === "image" && !source.mediaType) source.mediaType = "image";
    layer.source = source;
  }
  if (["cover", "contain", "fill", "none"].includes(String(record.fit))) layer.fit = record.fit as StudioLayer["fit"];
  if (record.crop && typeof record.crop === "object") {
    const crop = record.crop as Record<string, unknown>;
    layer.crop = {
      x: clampNumber(crop.x, 0, 1, 0),
      y: clampNumber(crop.y, 0, 1, 0),
      width: clampNumber(crop.width, 0.001, 1, 1),
      height: clampNumber(crop.height, 0.001, 1, 1),
    };
  }
  if (Array.isArray(record.paths)) {
    layer.paths = record.paths
      .map((entry) => {
        const p = asRecord(entry);
        const d = asString(p.d);
        if (!d || d.length > 200_000) return null;
        return {
          d,
          ...(cleanColor(p.fill, undefined) ? { fill: cleanColor(p.fill, undefined) } : {}),
          ...(cleanColor(p.stroke, undefined) ? { stroke: cleanColor(p.stroke, undefined) } : {}),
          ...(asNumber(p.strokeWidth) !== undefined ? { strokeWidth: clampNumber(p.strokeWidth, 0, 200, 1) } : {}),
          ...(p.fillRule === "evenodd" ? { fillRule: "evenodd" as const } : {}),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .slice(0, 100);
  }
  if (Array.isArray(record.viewBox) && record.viewBox.length === 4 && record.viewBox.every((n) => typeof n === "number" && Number.isFinite(n))) {
    layer.viewBox = record.viewBox as [number, number, number, number];
  }
  if (type === "group") {
    layer.children = asArray(record.children)
      .map((child) => cleanLayer(child, depth + 1, durationMs))
      .filter((child): child is StudioLayer => Boolean(child))
      .slice(0, 100);
  }
  const mask = cleanMask(record.mask);
  if (mask) layer.mask = mask;
  const effects = cleanEffects(record.effects);
  if (effects) layer.effects = effects;
  const keyframes = cleanKeyframes(record.keyframes);
  if (keyframes) layer.keyframes = keyframes;
  const transitionIn = cleanTransition(record.transitionIn);
  if (transitionIn) layer.transitionIn = transitionIn;
  const transitionOut = cleanTransition(record.transitionOut);
  if (transitionOut) layer.transitionOut = transitionOut;
  if (record.metadata && typeof record.metadata === "object" && !Array.isArray(record.metadata)) {
    layer.metadata = record.metadata as JsonObject;
  }
  return layer;
}

export function normalizeStudioDocument(raw: unknown, defaults: Partial<StudioDocument> = {}): StudioDocument {
  const record = asRecord(raw);
  const kindRaw = String(record.kind ?? defaults.kind ?? "image");
  const allowedKinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail", "landing"];
  const kind = allowedKinds.includes(kindRaw as StudioProjectKind) ? kindRaw as StudioProjectKind : "image";
  const width = Math.round(clampNumber(record.width ?? defaults.width, MIN_DIMENSION, MAX_DIMENSION, 1080));
  const height = Math.round(clampNumber(record.height ?? defaults.height, MIN_DIMENSION, MAX_DIMENSION, kind === "story" ? 1920 : 1080));
  const fps = clampNumber(record.fps ?? defaults.fps, 1, 60, 30);
  const durationMs = Math.round(clampNumber(record.durationMs ?? defaults.durationMs, 100, MAX_DURATION_MS, kind === "video" ? 5000 : 1000));
  const background = cleanColor(record.background ?? defaults.background, "#0B101C") ?? "#0B101C";
  const layers = asArray(record.layers ?? defaults.layers)
    .map((entry) => cleanLayer(entry, 0, durationMs))
    .filter((entry): entry is StudioLayer => Boolean(entry))
    .slice(0, MAX_LAYERS);
  const layerIds = new Set<string>();
  for (const layer of layers) {
    if (layerIds.has(layer.id)) layer.id = `${layer.id}_${newId().slice(0, 4)}`;
    layerIds.add(layer.id);
  }
  const tracks = asArray(record.tracks ?? defaults.tracks)
    .map((entry) => {
      const track = asRecord(entry);
      const ids = asArray(track.layerIds).filter((id): id is string => typeof id === "string" && layerIds.has(id));
      return {
        id: cleanId("track", track.id),
        name: asString(track.name, "Track").slice(0, 80) || "Track",
        kind: (["video", "overlay", "audio"].includes(String(track.kind)) ? track.kind : "overlay") as StudioTrack["kind"],
        layerIds: ids,
        ...(track.muted === true ? { muted: true } : {}),
        ...(track.locked === true ? { locked: true } : {}),
      };
    })
    .slice(0, 50);
  const audio = asArray(record.audio ?? defaults.audio)
    .map((entry) => {
      const item = asRecord(entry);
      const source = cleanSource(item.source);
      if (!source) return null;
      return {
        id: cleanId("audio", item.id),
        name: asString(item.name, "Audio").slice(0, 100) || "Audio",
        source,
        startMs: clampNumber(item.startMs, 0, MAX_DURATION_MS, 0),
        endMs: clampNumber(item.endMs, 0, MAX_DURATION_MS, durationMs),
        volume: clampNumber(item.volume, 0, 2, 1),
        fadeInMs: clampNumber(item.fadeInMs, 0, 60_000, 0),
        fadeOutMs: clampNumber(item.fadeOutMs, 0, 60_000, 0),
      } as StudioAudioTrack;
    })
    .filter((entry): entry is StudioAudioTrack => Boolean(entry))
    .slice(0, 20);
  const markers = asArray(record.markers ?? defaults.markers)
    .map((entry) => {
      const marker = asRecord(entry);
      const timeMs = asNumber(marker.timeMs);
      if (timeMs === undefined) return null;
      return {
        id: cleanId("marker", marker.id),
        timeMs: Math.max(0, Math.min(durationMs, timeMs)),
        label: asString(marker.label, "Marker").slice(0, 120),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    .slice(0, 200);
  const metadata = {
    ...(defaults.metadata ?? {}),
    ...(record.metadata && typeof record.metadata === "object" && !Array.isArray(record.metadata) ? record.metadata as JsonObject : {}),
  };
  return {
    schema: "squadia.studio.v1",
    name: asString(record.name ?? defaults.name, "Projeto").slice(0, 160) || "Projeto",
    kind,
    width,
    height,
    fps,
    durationMs,
    background,
    layers,
    tracks,
    audio,
    markers,
    metadata,
  };
}

export function studioProjectDefaults(kind: StudioProjectKind): Partial<StudioDocument> {
  switch (kind) {
    case "story": return { width: 1080, height: 1920, durationMs: 5000 };
    case "video": return { width: 1920, height: 1080, fps: 30, durationMs: 6000 };
    case "banner": return { width: 1200, height: 628, durationMs: 1000 };
    case "thumbnail": return { width: 1280, height: 720, durationMs: 1000 };
    case "carousel": return { width: 1080, height: 1350, durationMs: 1000 };
    case "landing": return { width: 1440, height: 900, durationMs: 1000 };
    default: return { width: 1080, height: 1080, durationMs: 1000 };
  }
}

export function findStudioLayer(doc: StudioDocument, layerId: string): StudioLayer | null {
  for (const layer of doc.layers) {
    if (layer.id === layerId) return layer;
    if (layer.children) {
      const child = findStudioLayer({ ...doc, layers: layer.children }, layerId);
      if (child) return child;
    }
  }
  return null;
}

export function studioDocumentSummary(doc: StudioDocument): JsonObject {
  const flatten = (layers: StudioLayer[]): StudioLayer[] => layers.flatMap((layer) => [layer, ...(layer.children ? flatten(layer.children) : [])]);
  const all = flatten(doc.layers);
  return {
    name: doc.name,
    kind: doc.kind,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    durationMs: doc.durationMs,
    layerCount: all.length,
    textLayers: all.filter((layer) => layer.type === "text").length,
    imageLayers: all.filter((layer) => layer.type === "image" || layer.type === "video").length,
    vectorLayers: all.filter((layer) => layer.type === "vector").length,
    keyframeCount: all.reduce((sum, layer) => sum + (layer.keyframes?.length ?? 0), 0),
    hasMask: all.some((layer) => Boolean(layer.mask && layer.mask.type !== "none")),
    hasTransitions: all.some((layer) => Boolean(layer.transitionIn || layer.transitionOut)),
    hasAudio: doc.audio.length > 0,
    texts: all.filter((layer) => layer.type === "text" && layer.text).map((layer) => layer.text!.slice(0, 200)),
  };
}

// ---------------------------------------------------------------------------
// Rendering (Skia via @napi-rs/canvas)
// ---------------------------------------------------------------------------

export type StudioAssetResolver = (
  source: StudioSourceRef,
  context: { layerId: string; timeMs: number; mediaType?: string },
) => Promise<{ bytes: Buffer; contentType?: string; sha256?: string } | null>;

export interface RenderStudioFrameOptions {
  timeMs?: number;
  resolver?: StudioAssetResolver;
  scale?: number;
  format?: "png" | "jpeg" | "webp";
  quality?: number;
  /** Override width/height (preview thumbnails). */
  width?: number;
  height?: number;
  transparent?: boolean;
  signal?: AbortSignal;
}

export interface RenderStudioFrameResult {
  buffer: Buffer;
  width: number;
  height: number;
  timeMs: number;
  contentType: string;
  layersRendered: number;
  missingAssets: string[];
  missingFonts: string[];
}

let fontsRegistered = false;
const registeredFontFamilies = new Set<string>();
const fontAvailability = new Map<string, boolean>();

export function registerStudioFonts(): { registered: string[]; failed: string[] } {
  const registered: string[] = [];
  const failed: string[] = [];
  if (fontsRegistered) {
    return { registered: [...registeredFontFamilies], failed };
  }
  let dir: string;
  try {
    dir = bundledFontDir();
  } catch (err) {
    failed.push(errorMessageOf(err));
    fontsRegistered = true;
    return { registered, failed };
  }
  for (const face of BUNDLED_FONTS) {
    try {
      const ok = GlobalFonts.registerFromPath(path.join(dir, face.file), face.family);
      if (ok) registeredFontFamilies.add(face.family);
      else failed.push(face.file);
    } catch (err) {
      failed.push(`${face.file}: ${errorMessageOf(err)}`);
    }
  }
  fontsRegistered = true;
  return { registered: [...registeredFontFamilies], failed };
}

function colorIsGradient(value: string | undefined): value is string {
  return Boolean(value && /gradient\(/.test(value));
}

function splitTopLevelCommas(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts.filter(Boolean);
}

function parseGradientStop(stop: string, index: number, count: number): { color: string; offset: number } | null {
  const trimmed = stop.trim();
  if (!trimmed) return null;
  const percentMatch = /^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/.exec(trimmed);
  if (!percentMatch) return null;
  const color = percentMatch[1]!.trim();
  if (!color) return null;
  const offset = percentMatch[2] !== undefined ? Math.max(0, Math.min(1, Number(percentMatch[2]) / 100)) : index / Math.max(1, count - 1);
  return { color, offset };
}

function makeFillStyle(ctx: SKRSContext2D, fill: string | undefined, width: number, height: number): string | ReturnType<typeof ctx.createLinearGradient> {
  if (!fill) return "transparent";
  if (!colorIsGradient(fill)) return fill;
  const match = /^(linear|radial)-gradient\((.*)\)$/.exec(fill);
  if (!match) return "transparent";
  const parts = splitTopLevelCommas(match[2]!);
  if (parts.length < 2) return "transparent";
  if (match[1] === "linear") {
    const angle = parts[0]!.match(/^(-?\d+(?:\.\d+)?)deg$/);
    const angleDeg = angle ? Number(angle[1]) : 180;
    const rad = (angleDeg - 90) * Math.PI / 180;
    const cx = width / 2;
    const cy = height / 2;
    const half = Math.max(width, height) / 2;
    const gradient = ctx.createLinearGradient(
      cx - Math.cos(rad) * half, cy - Math.sin(rad) * half,
      cx + Math.cos(rad) * half, cy + Math.sin(rad) * half,
    );
    const stops = (angle ? parts.slice(1) : parts)
      .map((stop, index, array) => parseGradientStop(stop, index, array.length))
      .filter((stop): stop is { color: string; offset: number } => Boolean(stop));
    for (const stop of stops) gradient.addColorStop(stop.offset, stop.color);
    return gradient;
  }
  const gradient = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) / 1.5);
  const stops = parts
    .map((stop, index, array) => parseGradientStop(stop, index, array.length))
    .filter((stop): stop is { color: string; offset: number } => Boolean(stop));
  for (const stop of stops) gradient.addColorStop(stop.offset, stop.color);
  return gradient;
}

function resolveFontFamily(family: string | undefined, missingFonts: string[]): string {
  const resolved = resolveBundledFontFamily(family) ?? (family ? null : "Inter") ?? "Inter";
  if (family && !resolveBundledFontFamily(family)) {
    missingFonts.push(family);
  }
  const key = resolved ?? "Inter";
  if (!registeredFontFamilies.has(key) && !fontAvailability.has(key)) {
    fontAvailability.set(key, false);
  }
  return key;
}

export function evaluateLayerProps(layer: StudioLayer, timeMs: number): Record<string, unknown> {
  const props: Record<string, unknown> = {
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
    rotation: layer.rotation ?? 0,
    opacity: layer.opacity ?? 1,
    fontSize: layer.fontSize ?? 48,
    strokeWidth: layer.strokeWidth ?? 0,
    radius: layer.radius ?? 0,
    scaleX: 1,
    scaleY: 1,
    blur: layer.effects?.blur ?? 0,
    brightness: layer.effects?.brightness ?? 1,
    contrast: layer.effects?.contrast ?? 1,
    saturation: layer.effects?.saturation ?? 1,
    grayscale: layer.effects?.grayscale ?? 0,
  };
  const keyframes = layer.keyframes;
  if (!keyframes || keyframes.length === 0) return props;
  const byProperty = new Map<string, StudioKeyframe[]>();
  for (const kf of keyframes) {
    const list = byProperty.get(kf.property) ?? [];
    list.push(kf);
    byProperty.set(kf.property, list);
  }
  for (const [property, list] of byProperty) {
    const sorted = [...list].sort((a, b) => a.timeMs - b.timeMs);
    if (timeMs <= sorted[0]!.timeMs) {
      props[property] = sorted[0]!.value;
      continue;
    }
    const last = sorted[sorted.length - 1]!;
    if (timeMs >= last.timeMs) {
      props[property] = last.value;
      continue;
    }
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const a = sorted[i]!;
      const b = sorted[i + 1]!;
      if (timeMs < a.timeMs || timeMs > b.timeMs) continue;
      const span = Math.max(1, b.timeMs - a.timeMs);
      const t = applyEasing(b.easing ?? "ease-in-out", (timeMs - a.timeMs) / span);
      if (typeof a.value === "number" && typeof b.value === "number") {
        props[property] = a.value + (b.value - a.value) * t;
      } else if (Array.isArray(a.value) && Array.isArray(b.value) && a.value.length === b.value.length) {
        props[property] = a.value.map((v, index) => v + ((b.value as number[])[index]! - v) * t);
      } else if (t < 0.5) {
        props[property] = a.value;
      } else {
        props[property] = b.value;
      }
      break;
    }
  }
  return props;
}

function transitionState(
  layer: StudioLayer,
  timeMs: number,
  type: "in" | "out",
): { alpha: number; offsetX: number; offsetY: number; scale: number; wipe: number; active: boolean } {
  const transition = type === "in" ? layer.transitionIn : layer.transitionOut;
  const identity = { alpha: 1, offsetX: 0, offsetY: 0, scale: 1, wipe: 1, active: false };
  if (!transition || transition.type === "cut" || transition.durationMs <= 0) {
    if (transition && transition.type === "cut" && type === "in" && timeMs < (layer.startMs ?? 0)) return { ...identity, alpha: 0, active: true };
    return identity;
  }
  const start = layer.startMs ?? 0;
  const end = layer.endMs ?? start + transition.durationMs;
  let progress: number;
  if (type === "in") {
    if (timeMs < start || timeMs > start + transition.durationMs) return identity;
    progress = (timeMs - start) / transition.durationMs;
  } else {
    if (timeMs < end - transition.durationMs || timeMs > end) return identity;
    progress = (end - timeMs) / transition.durationMs;
  }
  const eased = applyEasing(transition.easing ?? "ease-out", Math.max(0, Math.min(1, progress)));
  switch (transition.type) {
    case "fade": return { alpha: eased, offsetX: 0, offsetY: 0, scale: 1, wipe: 1, active: true };
    case "slide-left": return { alpha: Math.min(1, eased * 2), offsetX: -(1 - eased) * (layer.width || 100), offsetY: 0, scale: 1, wipe: 1, active: true };
    case "slide-right": return { alpha: Math.min(1, eased * 2), offsetX: (1 - eased) * (layer.width || 100), offsetY: 0, scale: 1, wipe: 1, active: true };
    case "slide-up": return { alpha: Math.min(1, eased * 2), offsetX: 0, offsetY: -(1 - eased) * (layer.height || 100), scale: 1, wipe: 1, active: true };
    case "slide-down": return { alpha: Math.min(1, eased * 2), offsetX: 0, offsetY: (1 - eased) * (layer.height || 100), scale: 1, wipe: 1, active: true };
    case "wipe-left": return { alpha: 1, offsetX: 0, offsetY: 0, scale: 1, wipe: eased, active: true };
    case "wipe-right": return { alpha: 1, offsetX: 0, offsetY: 0, scale: 1, wipe: eased, active: true };
    case "zoom": return { alpha: Math.min(1, eased * 1.5), offsetX: 0, offsetY: 0, scale: 0.7 + eased * 0.3, wipe: 1, active: true };
    default: return identity;
  }
}

function roundedRectPath(ctx: SKRSContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, width, height);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function starPoints(cx: number, cy: number, outer: number, inner: number, points: number): number[][] {
  const vertices: number[][] = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI * i) / points - Math.PI / 2;
    vertices.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return vertices;
}

function polygonPath(ctx: SKRSContext2D, points: number[][], width: number, height: number): void {
  ctx.beginPath();
  points.forEach((point, index) => {
    const px = point[0]! * (Math.abs(point[0]!) <= 1 && width > 1 ? width : 1);
    const py = point[1]! * (Math.abs(point[1]!) <= 1 && height > 1 ? height : 1);
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function applyEffectFilter(ctx: SKRSContext2D, props: Record<string, unknown>): void {
  const filters: string[] = [];
  const blur = Number(props.blur ?? 0);
  const brightness = Number(props.brightness ?? 1);
  const contrast = Number(props.contrast ?? 1);
  const saturation = Number(props.saturation ?? 1);
  const grayscale = Number(props.grayscale ?? 0);
  if (blur > 0.01) filters.push(`blur(${blur}px)`);
  if (Math.abs(brightness - 1) > 0.001) filters.push(`brightness(${brightness})`);
  if (Math.abs(contrast - 1) > 0.001) filters.push(`contrast(${contrast})`);
  if (Math.abs(saturation - 1) > 0.001) filters.push(`saturate(${saturation})`);
  if (grayscale > 0.001) filters.push(`grayscale(${grayscale})`);
  if (filters.length > 0) ctx.filter = filters.join(" ");
}

function applyShadow(ctx: SKRSContext2D, effects: StudioEffects | undefined): boolean {
  const shadow = effects?.shadow;
  if (!shadow) return false;
  ctx.shadowColor = shadow.color ?? "rgba(0,0,0,0.45)";
  ctx.shadowBlur = shadow.blur ?? 12;
  ctx.shadowOffsetX = shadow.offsetX ?? 0;
  ctx.shadowOffsetY = shadow.offsetY ?? 8;
  return true;
}

function drawImageFit(
  ctx: SKRSContext2D,
  image: { width: number; height: number },
  drawable: Canvas | CanvasImage,
  width: number,
  height: number,
  fit: StudioLayer["fit"],
  crop: StudioLayer["crop"],
): void {
  const iw = image.width;
  const ih = image.height;
  if (!iw || !ih) return;
  const sx = (crop?.x ?? 0) * iw;
  const sy = (crop?.y ?? 0) * ih;
  const sw = Math.max(1, (crop?.width ?? 1) * iw);
  const sh = Math.max(1, (crop?.height ?? 1) * ih);
  if (fit === "fill") {
    ctx.drawImage(drawable, sx, sy, sw, sh, 0, 0, width, height);
    return;
  }
  if (fit === "none") {
    ctx.drawImage(drawable, sx, sy, sw, sh, 0, 0, sw, sh);
    return;
  }
  const scale = fit === "cover" ? Math.max(width / sw, height / sh) : Math.min(width / sw, height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) / 2;
  ctx.save();
  if (fit === "cover") {
    roundedRectPath(ctx, 0, 0, width, height, 0);
    ctx.clip();
  }
  ctx.drawImage(drawable, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

interface DrawContext {
  doc: StudioDocument;
  timeMs: number;
  resolver?: StudioAssetResolver;
  images: Map<string, Canvas | CanvasImage | null>;
  missingAssets: string[];
  missingFonts: string[];
  layersRendered: number;
  signal?: AbortSignal;
}

async function loadSourceImage(source: StudioSourceRef, layerId: string, draw: DrawContext): Promise<Canvas | CanvasImage | null> {
  const key = JSON.stringify(source);
  if (draw.images.has(key)) return draw.images.get(key) ?? null;
  let value: Canvas | CanvasImage | null = null;
  try {
    let bytes: Buffer | null = null;
    if (source.dataUrl) {
      const match = /^data:[^;]+;base64,(.*)$/s.exec(source.dataUrl);
      if (match) bytes = Buffer.from(match[1]!, "base64");
    } else if (source.dataBase64) {
      bytes = Buffer.from(source.dataBase64, "base64");
    } else if (draw.resolver) {
      const resolved = await draw.resolver(source, {
        layerId,
        timeMs: draw.timeMs,
        mediaType: source.mediaType ?? "image",
      });
      bytes = resolved?.bytes ?? null;
    }
    if (bytes && bytes.length > 0) {
      const img = await loadImage(bytes);
      value = img as unknown as Canvas | CanvasImage;
    }
  } catch (err) {
    draw.missingAssets.push(`${layerId}: ${errorMessageOf(err)}`);
  }
  draw.images.set(key, value);
  return value;
}

function drawTextLayer(ctx: SKRSContext2D, layer: StudioLayer, props: Record<string, unknown>, draw: DrawContext): void {
  const rawText = layer.text ?? "";
  if (!rawText) return;
  let text = rawText;
  switch (layer.textTransform) {
    case "uppercase": text = text.toUpperCase(); break;
    case "lowercase": text = text.toLowerCase(); break;
    case "capitalize": text = text.replace(/\b\w/g, (c) => c.toUpperCase()); break;
    default: break;
  }
  const fontSize = Math.max(1, Number(props.fontSize ?? layer.fontSize ?? 48));
  const fontWeight = Math.round(layer.fontWeight ?? 400);
  const family = resolveFontFamily(layer.fontFamily, draw.missingFonts);
  const width = Number(props.width ?? layer.width);
  const height = Number(props.height ?? layer.height);
  const lineHeight = (layer.lineHeight ?? 1.2) * fontSize;
  const letterSpacing = layer.letterSpacing ?? 0;
  ctx.font = `${fontWeight} ${fontSize}px "${family}"`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = layer.align === "center" ? "center" : layer.align === "right" ? "right" : "left";

  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.trim() === "") {
      lines.push("");
      continue;
    }
    const words = paragraph.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const candidateWidth = ctx.measureText(candidate).width + Math.max(0, candidate.length - 1) * letterSpacing;
      if (current && candidateWidth > width) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  const maxLines = layer.maxLines ?? 100;
  const visibleLines = lines.slice(0, maxLines);
  const totalHeight = visibleLines.length * lineHeight;
  let startY = 0;
  if (layer.verticalAlign === "middle") startY = (height - totalHeight) / 2;
  else if (layer.verticalAlign === "bottom") startY = height - totalHeight;
  const anchorX = layer.align === "center" ? width / 2 : layer.align === "right" ? width : 0;
  const fill = cleanColor(layer.color ?? layer.fill, "#ffffff") ?? "#ffffff";

  visibleLines.forEach((line, index) => {
    const baselineY = startY + index * lineHeight + (lineHeight - fontSize) / 2 + fontSize * 0.82;
    let x = anchorX;
    const lineWidth = ctx.measureText(line).width + Math.max(0, line.length - 1) * letterSpacing;
    if (layer.align === "center") x = anchorX - lineWidth / 2 + lineWidth / 2;
    else if (layer.align === "right") x = anchorX - lineWidth;
    if (layer.align === "center") x = width / 2;
    if (layer.align === "right") x = width;
    ctx.save();
    ctx.textAlign = layer.align === "center" ? "center" : layer.align === "right" ? "right" : "left";
    if (letterSpacing === 0) {
      const gradient = makeFillStyle(ctx, fill, width, height);
      if (layer.effects?.stroke && (layer.effects.stroke.width ?? 0) > 0) {
        ctx.lineJoin = "round";
        ctx.strokeStyle = layer.effects.stroke.color ?? "#000000";
        ctx.lineWidth = layer.effects.stroke.width ?? 2;
        ctx.strokeText(line, x, baselineY);
      }
      ctx.fillStyle = gradient;
      ctx.fillText(line, x, baselineY);
    } else {
      // Manual tracking: draw glyph-by-glyph so letterSpacing is honored.
      const glyphs = [...line];
      const widths = glyphs.map((glyph) => ctx.measureText(glyph).width);
      const total = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, glyphs.length - 1) * letterSpacing;
      let cursor = layer.align === "center" ? x - total / 2 : layer.align === "right" ? x - total : x;
      ctx.textAlign = "left";
      for (let i = 0; i < glyphs.length; i += 1) {
        if (layer.effects?.stroke && (layer.effects.stroke.width ?? 0) > 0) {
          ctx.strokeStyle = layer.effects.stroke.color ?? "#000000";
          ctx.lineWidth = layer.effects.stroke.width ?? 2;
          ctx.strokeText(glyphs[i]!, cursor, baselineY);
        }
        ctx.fillStyle = fill;
        ctx.fillText(glyphs[i]!, cursor, baselineY);
        cursor += widths[i]! + letterSpacing;
      }
    }
    ctx.restore();
  });
}

async function drawLayer(
  target: SKRSContext2D,
  layer: StudioLayer,
  draw: DrawContext,
  parentOpacity = 1,
): Promise<void> {
  if (draw.signal?.aborted) throw new CreativeError("job_canceled", "Renderização cancelada");
  if (layer.visible === false) return;
  const start = layer.startMs ?? 0;
  const end = layer.endMs ?? draw.doc.durationMs;
  if (draw.timeMs < start || draw.timeMs > end) return;
  const props = evaluateLayerProps(layer, draw.timeMs);
  const opacity = Math.max(0, Math.min(1, Number(props.opacity ?? layer.opacity ?? 1))) * parentOpacity;
  if (opacity <= 0.0001) return;
  const transIn = transitionState(layer, draw.timeMs, "in");
  const transOut = transitionState(layer, draw.timeMs, "out");
  const alpha = opacity * transIn.alpha * transOut.alpha;
  if (alpha <= 0.0001) return;

  let x = Number(props.x ?? 0) + transIn.offsetX + transOut.offsetX;
  let y = Number(props.y ?? 0) + transIn.offsetY + transOut.offsetY;
  const width = Math.max(0, Number(props.width ?? layer.width));
  const height = Math.max(0, Number(props.height ?? layer.height));
  const rotation = Number(props.rotation ?? layer.rotation ?? 0);
  const scaleX = Number(props.scaleX ?? 1) * transIn.scale * transOut.scale;
  const scaleY = Number(props.scaleY ?? 1) * transIn.scale * transOut.scale;
  const wipe = Math.min(transIn.wipe, transOut.wipe);

  const needsOffscreen = Boolean(layer.mask && layer.mask.type !== "none")
    || Boolean(layer.effects && (layer.type === "group" || layer.effects.shadow || layer.effects.blur || layer.effects.brightness !== undefined || layer.effects.contrast !== undefined || layer.effects.saturation !== undefined || layer.effects.grayscale !== undefined));
  const canvas = target.canvas as Canvas;
  const docWidth = draw.doc.width;
  const docHeight = draw.doc.height;

  const renderBody = async (ctx: SKRSContext2D): Promise<void> => {
    const shadowApplied = applyShadow(ctx, layer.effects);
    applyEffectFilter(ctx, props);
    if (layer.stroke && (props.strokeWidth as number) > 0 && layer.type !== "text") {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = Number(props.strokeWidth);
      ctx.lineJoin = "round";
    }
    switch (layer.type) {
      case "rect": {
        const radius = Number(props.radius ?? layer.radius ?? 0);
        const gradient = makeFillStyle(ctx, layer.fill ?? "#5C94F2", width, height);
        if (gradient !== "transparent") {
          roundedRectPath(ctx, 0, 0, width, height, radius);
          ctx.fillStyle = gradient;
          ctx.fill();
        }
        if (layer.stroke && Number(props.strokeWidth) > 0) {
          roundedRectPath(ctx, 0, 0, width, height, radius);
          ctx.stroke();
        }
        if (layer.effects?.stroke && (layer.effects.stroke.width ?? 0) > 0) {
          roundedRectPath(ctx, 0, 0, width, height, radius);
          ctx.strokeStyle = layer.effects.stroke.color ?? "#ffffff";
          ctx.lineWidth = layer.effects.stroke.width ?? 2;
          ctx.stroke();
        }
        break;
      }
      case "ellipse": {
        ctx.beginPath();
        ctx.ellipse(width / 2, height / 2, Math.max(0, width / 2), Math.max(0, height / 2), 0, 0, Math.PI * 2);
        const gradient = makeFillStyle(ctx, layer.fill ?? "#5C94F2", width, height);
        if (gradient !== "transparent") {
          ctx.fillStyle = gradient;
          ctx.fill();
        }
        if (layer.stroke && Number(props.strokeWidth) > 0) {
          ctx.strokeStyle = layer.stroke;
          ctx.lineWidth = Number(props.strokeWidth);
          ctx.stroke();
        }
        break;
      }
      case "line": {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(width, height);
        ctx.strokeStyle = layer.stroke ?? layer.fill ?? "#ffffff";
        ctx.lineWidth = Number(props.strokeWidth ?? layer.strokeWidth ?? 2);
        ctx.lineCap = "round";
        ctx.stroke();
        break;
      }
      case "polygon":
      case "star": {
        const points = layer.type === "star"
          ? starPoints(width / 2, height / 2, Math.min(width, height) / 2, (Math.min(width, height) / 2) * (layer.innerRadiusRatio ?? 0.45), Math.round(layer.sides ?? 5))
          : (layer.points && layer.points.length >= 3 ? layer.points : [[0.5, 0], [1, 1], [0, 1]]);
        polygonPath(ctx, points, width, height);
        ctx.fillStyle = makeFillStyle(ctx, layer.fill ?? "#5C94F2", width, height);
        ctx.fill();
        if (layer.stroke && Number(props.strokeWidth) > 0) {
          ctx.strokeStyle = layer.stroke;
          ctx.lineWidth = Number(props.strokeWidth);
          ctx.stroke();
        }
        break;
      }
      case "text":
        drawTextLayer(ctx, layer, props, draw);
        break;
      case "image":
      case "video": {
        if (!layer.source) break;
        if (layer.type === "video" && layer.source.mediaType !== "video") {
          // Treat image-typed references as still frames.
        }
        const image = await loadSourceImage(layer.source, layer.id, draw);
        if (!image) {
          draw.missingAssets.push(layer.id);
          // Draw a neutral placeholder frame so QA can see the missing asset.
          ctx.save();
          ctx.fillStyle = "rgba(255,255,255,0.08)";
          ctx.fillRect(0, 0, width, height);
          ctx.strokeStyle = "rgba(255,255,255,0.35)";
          ctx.setLineDash([10, 8]);
          ctx.strokeRect(1, 1, Math.max(0, width - 2), Math.max(0, height - 2));
          ctx.restore();
          break;
        }
        const iw = (image as { width?: number }).width ?? width;
        const ih = (image as { height?: number }).height ?? height;
        const radius = Number(props.radius ?? layer.radius ?? 0);
        ctx.save();
        if (radius > 0) {
          roundedRectPath(ctx, 0, 0, width, height, radius);
          ctx.clip();
        }
        drawImageFit(ctx, { width: iw, height: ih }, image, width, height, layer.fit ?? "cover", layer.crop);
        ctx.restore();
        break;
      }
      case "vector": {
        const vb = layer.viewBox;
        ctx.save();
        if (vb) {
          const [vx, vy, vw, vh] = vb;
          ctx.scale(width / Math.max(1, vw), height / Math.max(1, vh));
          ctx.translate(-vx, -vy);
        }
        for (const p of layer.paths ?? []) {
          const path2d = new Path2D(p.d);
          const fill = p.fill ?? layer.fill;
          const stroke = p.stroke ?? layer.stroke;
          if (fill) {
            ctx.fillStyle = makeFillStyle(ctx, fill, width, height);
            ctx.fill(path2d, p.fillRule ?? "nonzero");
          }
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = p.strokeWidth ?? Number(props.strokeWidth ?? layer.strokeWidth ?? 1);
            ctx.stroke(path2d);
          }
        }
        ctx.restore();
        break;
      }
      case "group": {
        for (const child of layer.children ?? []) {
          await drawLayer(ctx, child, draw, 1);
        }
        break;
      }
      case "audio":
        break;
      default:
        break;
    }
    void shadowApplied;
  };

  const drawWithMask = async (ctx: SKRSContext2D): Promise<void> => {
    // Mask coordinates are defined in the layer's local 0..w/0..h box.
    const mask = layer.mask!;
    if (mask.type === "rect") {
      roundedRectPath(ctx, mask.x ?? 0, mask.y ?? 0, mask.width ?? width, mask.height ?? height, mask.radius ?? 0);
    } else if (mask.type === "ellipse") {
      const mx = (mask.x ?? 0) + (mask.width ?? width) / 2;
      const my = (mask.y ?? 0) + (mask.height ?? height) / 2;
      ctx.beginPath();
      ctx.ellipse(mx, my, (mask.width ?? width) / 2, (mask.height ?? height) / 2, 0, 0, Math.PI * 2);
    } else if (mask.type === "path" && mask.path) {
      const p = new Path2D(mask.path);
      if (mask.invert) {
        ctx.beginPath();
        ctx.rect(-100_000, -100_000, 200_000, 200_000);
        ctx.clip("evenodd");
      }
      ctx.clip(p);
      return;
    } else if ((mask.type === "image" || mask.type === "alpha") && mask.source) {
      const maskImage = await loadSourceImage(mask.source, layer.id, draw);
      if (maskImage) {
        const iw = (maskImage as { width?: number }).width ?? 1;
        const ih = (maskImage as { height?: number }).height ?? 1;
        ctx.save();
        ctx.globalCompositeOperation = "destination-in";
        const mw = mask.width ?? width;
        const mh = mask.height ?? height;
        ctx.drawImage(maskImage, mask.x ?? 0, mask.y ?? 0, mw, mh);
        ctx.restore();
        void iw;
        void ih;
      }
      return;
    } else {
      return;
    }
    if (mask.invert) {
      // Approximate inverted clip using evenodd path with an outer box.
      ctx.beginPath();
      ctx.rect(-100_000, -100_000, 200_000, 200_000);
      if (mask.type === "rect") roundedRectPath(ctx, mask.x ?? 0, mask.y ?? 0, mask.width ?? width, mask.height ?? height, mask.radius ?? 0);
      else {
        const mx = (mask.x ?? 0) + (mask.width ?? width) / 2;
        const my = (mask.y ?? 0) + (mask.height ?? height) / 2;
        ctx.moveTo(mx + (mask.width ?? width) / 2, my);
        ctx.ellipse(mx, my, (mask.width ?? width) / 2, (mask.height ?? height) / 2, 0, 0, Math.PI * 2);
      }
      ctx.clip("evenodd");
    } else {
      ctx.clip();
    }
  };

  if (needsOffscreen) {
    const offscreen = createCanvas(docWidth, docHeight);
    const octx = offscreen.getContext("2d");
    const drawLayerBody = async (ctx: SKRSContext2D): Promise<void> => {
      ctx.save();
      ctx.translate(x + width / 2, y + height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(scaleX, scaleY);
      ctx.translate(-width / 2, -height / 2);
      if (wipe < 1) {
        // Approximate wipe as a shrinking clip around the layer box (local 0..w coordinates).
        ctx.beginPath();
        ctx.rect(0, 0, width * wipe, height);
        ctx.clip();
      }
      if (layer.mask && layer.mask.type !== "none") await drawWithMask(ctx);
      await renderBody(ctx);
      ctx.restore();
    };
    if ((layer.mask?.type === "image" || layer.mask?.type === "alpha") && layer.mask.source) {
      // Alpha/image masks need destination-in after drawing the layer body.
      await drawLayerBody(octx);
      const maskImage = await loadSourceImage(layer.mask.source, layer.id, draw);
      if (maskImage) {
        octx.save();
        octx.globalCompositeOperation = "destination-in";
        const mx = x + width / 2;
        const my = y + height / 2;
        octx.translate(mx, my);
        octx.rotate((rotation * Math.PI) / 180);
        octx.scale(scaleX, scaleY);
        octx.translate(-width / 2, -height / 2);
        octx.drawImage(maskImage, layer.mask.x ?? 0, layer.mask.y ?? 0, layer.mask.width ?? width, layer.mask.height ?? height);
        octx.restore();
      }
    } else {
      await drawLayerBody(octx);
    }
    target.save();
    target.globalAlpha = alpha;
    if (layer.blendMode) target.globalCompositeOperation = layer.blendMode as GlobalCompositeOperation;
    target.drawImage(offscreen, 0, 0);
    target.restore();
  } else {
    target.save();
    target.globalAlpha = alpha;
    if (layer.blendMode) target.globalCompositeOperation = layer.blendMode as GlobalCompositeOperation;
    target.translate(x + width / 2, y + height / 2);
    target.rotate((rotation * Math.PI) / 180);
    target.scale(scaleX, scaleY);
    if (wipe < 1) {
      target.beginPath();
      target.rect(-width / 2, -height / 2, width * wipe, height);
      target.clip();
    }
    target.translate(-width / 2, -height / 2);
    await renderBody(target);
    target.restore();
  }
  draw.layersRendered += 1;
}

export async function renderStudioFrame(
  docInput: StudioDocument | unknown,
  options: RenderStudioFrameOptions = {},
): Promise<RenderStudioFrameResult> {
  const doc = normalizeStudioDocument(docInput);
  registerStudioFonts();
  const timeMs = Math.max(0, Math.min(doc.durationMs, options.timeMs ?? 0));
  const scale = options.scale !== undefined ? Math.max(0.05, Math.min(4, options.scale)) : 1;
  const width = Math.max(1, Math.round(options.width ?? doc.width * scale));
  const height = Math.max(1, Math.round(options.height ?? doc.height * scale));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const sx = width / doc.width;
  const sy = height / doc.height;
  ctx.save();
  ctx.scale(sx, sy);
  if (!options.transparent) {
    ctx.fillStyle = makeFillStyle(ctx, doc.background, doc.width, doc.height);
    ctx.fillRect(0, 0, doc.width, doc.height);
  }
  const draw: DrawContext = {
    doc,
    timeMs,
    resolver: options.resolver,
    images: new Map(),
    missingAssets: [],
    missingFonts: [],
    layersRendered: 0,
    signal: options.signal,
  };
  // Sort stable by zIndex, preserving array order for equal z.
  const ordered = doc.layers
    .map((layer, index) => ({ layer, index }))
    .sort((a, b) => (a.layer.zIndex ?? a.index) - (b.layer.zIndex ?? b.index));
  for (const { layer } of ordered) {
    await drawLayer(ctx, layer, draw, 1);
  }
  ctx.restore();
  const format = options.format ?? "png";
  const quality = options.quality !== undefined ? Math.max(0.1, Math.min(1, options.quality)) : 0.92;
  let buffer: Buffer;
  let contentType: string;
  if (format === "jpeg") {
    buffer = canvas.toBuffer("image/jpeg", quality);
    contentType = "image/jpeg";
  } else if (format === "webp") {
    buffer = canvas.toBuffer("image/webp", quality);
    contentType = "image/webp";
  } else {
    buffer = canvas.toBuffer("image/png");
    contentType = "image/png";
  }
  return {
    buffer,
    width,
    height,
    timeMs,
    contentType,
    layersRendered: draw.layersRendered,
    missingAssets: [...new Set(draw.missingAssets)],
    missingFonts: [...new Set(draw.missingFonts)],
  };
}

// ---------------------------------------------------------------------------
// Video export through FFmpeg (stdin image2pipe, optional audio tracks)
// ---------------------------------------------------------------------------

export interface RenderStudioVideoOptions {
  resolver?: StudioAssetResolver;
  components: ComponentManager;
  workDir: string;
  outputPath: string;
  fps?: number;
  durationMs?: number;
  format?: "mp4" | "webm" | "mov";
  crf?: number;
  preset?: string;
  signal?: AbortSignal;
  onProgress?: (progress: number, label?: string) => void | Promise<void>;
  maxFrames?: number;
}

export interface RenderStudioVideoResult {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  frames: number;
  bytes: number;
  contentType: string;
  missingAssets: string[];
  missingFonts: string[];
  audioMuxed: boolean;
  hardwareEncoder: string | null;
}

export async function renderStudioVideo(
  docInput: StudioDocument | unknown,
  options: RenderStudioVideoOptions,
): Promise<RenderStudioVideoResult> {
  const doc = normalizeStudioDocument(docInput);
  const fps = Math.max(1, Math.min(60, Math.round(options.fps ?? doc.fps ?? 30)));
  const durationMs = Math.max(100, Math.min(doc.durationMs, options.durationMs ?? doc.durationMs));
  const totalFrames = Math.max(1, Math.round((durationMs / 1000) * fps));
  if (totalFrames > (options.maxFrames ?? 3600)) {
    throw new CreativeError(
      "video_too_long",
      `Exportação de vídeo limitada a ${options.maxFrames ?? 3600} frames (${Math.round((options.maxFrames ?? 3600) / fps)}s a ${fps} fps). Reduza durationMs/fps.`,
      { totalFrames, fps, maxFrames: options.maxFrames ?? 3600 },
    );
  }
  const ffmpeg = await options.components.ensureBinary("ffmpeg", { signal: options.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path);
  const format = options.format ?? "mp4";
  const quality = options.crf !== undefined ? (options.crf <= 20 ? "high" : options.crf >= 28 ? "draft" : "standard") : "standard";
  const primaryEncoder = selectEncoders(capabilities, { format, quality, hardwareAcceleration: "auto" });
  let softwareEncoder: typeof primaryEncoder | null = null;
  try {
    softwareEncoder = selectEncoders(capabilities, { format, quality, hardwareAcceleration: "none" });
  } catch {
    softwareEncoder = null;
  }
  const encodersToTry = primaryEncoder.hardwareAccelerated && softwareEncoder && softwareEncoder.videoEncoder !== primaryEncoder.videoEncoder
    ? [primaryEncoder, softwareEncoder]
    : [primaryEncoder];
  await mkdir(path.dirname(options.outputPath), { recursive: true });
  await mkdir(options.workDir, { recursive: true });

  const resolvedAudio = await resolveAudioInputs(doc, options.resolver, options.workDir, options.signal);

  const baseArgs = [
    "-y",
    "-hide_banner",
    "-loglevel", "error",
    "-f", "image2pipe",
    "-framerate", String(fps),
    "-c:v", "png",
    "-i", "pipe:0",
  ];
  const audioFilters: string[] = [];
  for (const [index, track] of resolvedAudio.entries()) {
    const startSec = Math.max(0, (track.startMs ?? 0) / 1000);
    if (startSec > 0) baseArgs.push("-itsoffset", startSec.toFixed(3));
    baseArgs.push("-i", track.path);
    const inputIndex = index + 1;
    const chain: string[] = [];
    const volume = Math.max(0, Math.min(2, track.volume ?? 1));
    if (Math.abs(volume - 1) > 0.001) chain.push(`volume=${volume.toFixed(3)}`);
    if ((track.fadeInMs ?? 0) > 0) chain.push(`afade=t=in:st=${startSec.toFixed(3)}:d=${(track.fadeInMs! / 1000).toFixed(3)}`);
    if ((track.fadeOutMs ?? 0) > 0) {
      const trackDurationMs = Math.max(1, (track.endMs ?? doc.durationMs) - (track.startMs ?? 0));
      const fadeOutStart = startSec + Math.max(0, (trackDurationMs - track.fadeOutMs!) / 1000);
      chain.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${(track.fadeOutMs! / 1000).toFixed(3)}`);
    }
    audioFilters.push(`[${inputIndex}:a]${chain.length > 0 ? chain.join(",") : "anull"}[a${inputIndex}]`);
  }

  const buildArgs = (encoder: typeof primaryEncoder): string[] => {
    const args = [...baseArgs];
    const qualityArgs = [...encoder.qualityArgs];
    if (!qualityArgs.includes("-pix_fmt") && encoder.videoCodecName !== "mpeg4") qualityArgs.push("-pix_fmt", "yuv420p");
    args.push("-c:v", encoder.videoEncoder, ...qualityArgs);
    const audioCodec = encoder.audioEncoder || "aac";
    if (resolvedAudio.length === 1) {
      args.push("-map", "0:v:0", "-map", "1:a:0");
      const only = audioFilters[0]!;
      const filter = only.replace(/^\[1:a\]/, "").replace(/\[a1\]$/, "");
      if (filter !== "anull") args.push("-filter:a", filter);
      args.push("-c:a", audioCodec, "-b:a", "192k", "-shortest");
    } else if (resolvedAudio.length > 1) {
      const mixInputs = resolvedAudio.map((_, index) => `[a${index + 1}]`).join("");
      const filterGraph = `${audioFilters.join(";")};${mixInputs}amix=inputs=${resolvedAudio.length}:duration=longest:dropout_transition=0:normalize=0[aout]`;
      args.push("-filter_complex", filterGraph, "-map", "0:v:0", "-map", "[aout]", "-c:a", audioCodec, "-b:a", "192k", "-shortest");
    }
    if (format === "mp4" || format === "mov") args.push("-movflags", "+faststart");
    args.push(options.outputPath);
    return args;
  };

  const missingAssets = new Set<string>();
  const missingFonts = new Set<string>();
  const perLayerResolver = options.resolver
    ? async (source: StudioSourceRef, ctx: { layerId: string; timeMs: number; mediaType?: string }) => options.resolver!(source, ctx)
    : undefined;

  const attemptEncode = async (encoder: typeof primaryEncoder, reportProgress: boolean): Promise<{ ok: boolean; error?: string; exitCode?: number | null }> => {
    const handle = spawnProcess(ffmpeg.path, buildArgs(encoder), {
      cwd: options.workDir,
      timeoutMs: Math.max(30_000, totalFrames * 250),
      signal: options.signal,
      maxOutputBytes: 256 * 1024,
    });
    try {
      for (let frame = 0; frame < totalFrames; frame += 1) {
        if (options.signal?.aborted) throw new CreativeError("job_canceled", "Exportação de vídeo cancelada");
        const timeMs = (frame / fps) * 1000;
        const rendered = await renderStudioFrame(doc, {
          timeMs,
          resolver: perLayerResolver,
          format: "png",
          signal: options.signal,
        });
        for (const m of rendered.missingAssets) missingAssets.add(m);
        for (const m of rendered.missingFonts) missingFonts.add(m);
        if (handle.stdin.destroyed || !handle.stdin.writable) break;
        let writeError: Error | null = null;
        try {
          const canWrite = handle.stdin.write(rendered.buffer);
          if (!canWrite) {
            await new Promise<void>((resolve) => {
              const onDrain = () => { cleanup(); resolve(); };
              const onError = (err: Error) => { writeError = err; cleanup(); resolve(); };
              const onClose = () => { cleanup(); resolve(); };
              const cleanup = () => {
                handle.stdin.off("drain", onDrain);
                handle.stdin.off("error", onError);
                handle.child.off("close", onClose);
                handle.child.off("exit", onClose);
                handle.child.off("error", onClose);
              };
              handle.stdin.once("drain", onDrain);
              handle.stdin.once("error", onError);
              handle.child.once("close", onClose);
              handle.child.once("exit", onClose);
              handle.child.once("error", onClose);
            });
          }
        } catch (err) {
          writeError = err instanceof Error ? err : new Error(String(err));
        }
        if (writeError) break;
        if (reportProgress && frame % Math.max(1, Math.floor(totalFrames / 20)) === 0) {
          await options.onProgress?.(Math.round((frame / totalFrames) * 90), `frame ${frame + 1}/${totalFrames}`);
        }
      }
      if (!handle.stdin.destroyed && handle.stdin.writable) handle.stdin.end();
    } catch (err) {
      handle.kill();
      const failedResult = await handle.result.catch(() => null);
      if (failedResult && failedResult.exitCode !== 0) {
        return { ok: false, exitCode: failedResult.exitCode, error: (failedResult.stderr || failedResult.stdout || `ffmpeg exit ${failedResult.exitCode}`).slice(0, 400) };
      }
      throw err;
    }
    const result = await handle.result.catch((err) => ({ exitCode: -1, stderr: String(err), stdout: "" }));
    if (result.exitCode !== 0) {
      return { ok: false, exitCode: result.exitCode, error: (result.stderr || result.stdout || `ffmpeg exit ${result.exitCode}`).slice(0, 400) };
    }
    return { ok: true };
  };

  let lastFailure: { error?: string; exitCode?: number | null } = {};
  let usedEncoder: typeof primaryEncoder | null = null;
  for (const [index, candidate] of encodersToTry.entries()) {
    const outcome = await attemptEncode(candidate, index === 0);
    if (outcome.ok) {
      usedEncoder = candidate;
      break;
    }
    lastFailure = outcome;
  }
  if (!usedEncoder) {
    throw new CreativeError("video_render_failed", `FFmpeg falhou ao codificar o vídeo: ${lastFailure.error ?? "erro desconhecido"}`, {
      exitCode: lastFailure.exitCode,
      encodersTried: encodersToTry.map((entry) => entry.videoEncoder),
    });
  }
  const bytes = (await import("node:fs/promises")).stat(options.outputPath).then((s) => s.size);
  await options.onProgress?.(100, "concluído");
  return {
    outputPath: options.outputPath,
    width: doc.width,
    height: doc.height,
    fps,
    durationMs,
    frames: totalFrames,
    bytes: await bytes,
    contentType: format === "webm" ? "video/webm" : "video/mp4",
    missingAssets: [...missingAssets],
    missingFonts: [...missingFonts],
    audioMuxed: resolvedAudio.length > 0,
    hardwareEncoder: usedEncoder.hardwareAccelerated ? usedEncoder.videoEncoder : null,
  };
}

async function resolveAudioInputs(
  doc: StudioDocument,
  resolver: StudioAssetResolver | undefined,
  workDir: string,
  signal?: AbortSignal,
): Promise<Array<{ path: string; startMs: number; endMs: number; volume: number; fadeInMs: number; fadeOutMs: number }>> {
  const inputs: Array<{ path: string; startMs: number; endMs: number; volume: number; fadeInMs: number; fadeOutMs: number }> = [];
  if (!resolver || doc.audio.length === 0) return inputs;
  let index = 0;
  for (const track of doc.audio) {
    try {
      const resolved = await resolver(track.source, { layerId: track.id, timeMs: 0, mediaType: "audio" });
      if (!resolved?.bytes?.length) continue;
      const audioExt = /wav/i.test(resolved.contentType ?? "") ? ".wav" : /ogg/i.test(resolved.contentType ?? "") ? ".ogg" : /m4a|mp4/i.test(resolved.contentType ?? "") ? ".m4a" : /webm/i.test(resolved.contentType ?? "") ? ".webm" : ".mp3";
      const filePath = path.join(workDir, `audio-${index}-${safeSegment(track.name || track.id)}${audioExt}`);
      await writeFile(filePath, resolved.bytes);
      inputs.push({
        path: filePath,
        startMs: Math.max(0, track.startMs ?? 0),
        endMs: Math.max(track.startMs ?? 0, track.endMs ?? doc.durationMs),
        volume: track.volume ?? 1,
        fadeInMs: track.fadeInMs ?? 0,
        fadeOutMs: track.fadeOutMs ?? 0,
      });
      index += 1;
    } catch {
      if (signal?.aborted) throw new CreativeError("job_canceled", "Exportação cancelada");
    }
  }
  return inputs;
}

// ---------------------------------------------------------------------------
// OpenTimelineIO JSON import/export
// ---------------------------------------------------------------------------

const OTIO_FPS = 24;

function framesToMs(frames: number): number {
  return Math.round((frames / OTIO_FPS) * 1000);
}

function msToFrames(ms: number): number {
  return Math.max(0, Math.round((ms / 1000) * OTIO_FPS));
}

export function studioToOtio(docInput: StudioDocument | unknown): JsonObject {
  const doc = normalizeStudioDocument(docInput);
  const tracks: JsonObject[] = [];
  const mediaLayers = doc.layers.filter((layer) => layer.type !== "audio");
  if (mediaLayers.length > 0) {
    const videoTrack = {
      OTIO_SCHEMA: "Track.1",
      name: "V1",
      kind: "Video",
      metadata: { squadia_studio: { trackId: "V1" } },
      source_range: null,
      children: [] as JsonObject[],
    };
    let cursor = 0;
    const sorted = [...mediaLayers].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
    for (const layer of sorted) {
      const start = msToFrames(layer.startMs ?? 0);
      const end = msToFrames(layer.endMs ?? doc.durationMs);
      if (start > cursor) {
        videoTrack.children.push({
          OTIO_SCHEMA: "Gap.1",
          name: "Gap",
          source_range: { OTIO_SCHEMA: "TimeRange.1", start_time: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: start - cursor }, duration: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: start - cursor } },
          metadata: {},
          effects: [],
          markers: [],
        });
      }
      const duration = Math.max(1, end - start);
      const layerMetadata: JsonObject = {
        layerId: layer.id,
        name: layer.name,
        type: layer.type,
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        rotation: layer.rotation ?? 0,
        opacity: layer.opacity ?? 1,
        blendMode: layer.blendMode ?? null,
        fill: layer.fill ?? null,
        stroke: layer.stroke ?? null,
        strokeWidth: layer.strokeWidth ?? 0,
        text: layer.text ?? null,
        fontFamily: layer.fontFamily ?? null,
        fontSize: layer.fontSize ?? null,
        fontWeight: layer.fontWeight ?? null,
        color: layer.color ?? null,
        paths: layer.paths ?? null,
        viewBox: layer.viewBox ?? null,
        source: layer.source ?? null,
        fit: layer.fit ?? null,
        crop: layer.crop ?? null,
        mask: layer.mask ?? null,
        effects: layer.effects ?? null,
        keyframes: layer.keyframes ?? null,
        transitionIn: layer.transitionIn ?? null,
        transitionOut: layer.transitionOut ?? null,
        zIndex: layer.zIndex ?? null,
      };
      const mediaReference = layer.source
        ? {
            OTIO_SCHEMA: "ExternalReference.1",
            name: layer.source.filename ?? layer.name,
            target_url: layer.source.filePath ?? layer.source.dataUrl ?? `asset://${layer.source.assetId ?? layer.source.artifactId ?? layer.source.attachmentId ?? "inline"}`,
            available_range: null,
            metadata: { squadia_source: layer.source },
          }
        : {
            OTIO_SCHEMA: "MissingReference.1",
            name: layer.name,
            available_range: null,
            metadata: {},
          };
      const clip = {
        OTIO_SCHEMA: "Clip.1",
        name: layer.name,
        source_range: {
          OTIO_SCHEMA: "TimeRange.1",
          start_time: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: 0 },
          duration: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: duration },
        },
        media_reference: mediaReference,
        metadata: { squadia_studio: { layer: layerMetadata } },
        effects: [],
        markers: [],
      };
      videoTrack.children.push(clip);
      cursor = start + duration;
    }
    if (cursor < msToFrames(doc.durationMs)) {
      videoTrack.children.push({
        OTIO_SCHEMA: "Gap.1",
        name: "Gap",
        source_range: {
          OTIO_SCHEMA: "TimeRange.1",
          start_time: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: 0 },
          duration: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: msToFrames(doc.durationMs) - cursor },
        },
        metadata: {},
        effects: [],
        markers: [],
      });
    }
    tracks.push(videoTrack);
  }
  if (doc.audio.length > 0) {
    const audioTrack: JsonObject = {
      OTIO_SCHEMA: "Track.1",
      name: "A1",
      kind: "Audio",
      metadata: {},
      source_range: null,
      children: doc.audio.map((audio) => ({
        OTIO_SCHEMA: "Clip.1",
        name: audio.name,
        source_range: {
          OTIO_SCHEMA: "TimeRange.1",
          start_time: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: 0 },
          duration: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: Math.max(1, msToFrames((audio.endMs ?? doc.durationMs) - (audio.startMs ?? 0))) },
        },
        media_reference: {
          OTIO_SCHEMA: "ExternalReference.1",
          name: audio.name,
          target_url: audio.source.filePath ?? `asset://${audio.source.assetId ?? audio.source.artifactId ?? audio.source.attachmentId ?? "inline"}`,
          available_range: null,
          metadata: { squadia_source: audio.source },
        },
        metadata: { squadia_studio: { audio } },
        effects: [],
        markers: [],
      })),
    };
    tracks.push(audioTrack);
  }
  if (tracks.length === 0) {
    tracks.push({ OTIO_SCHEMA: "Track.1", name: "V1", kind: "Video", metadata: {}, source_range: null, children: [] });
  }
  return {
    OTIO_SCHEMA: "Timeline.1",
    name: doc.name,
    global_start_time: { OTIO_SCHEMA: "RationalTime.1", rate: OTIO_FPS, value: 0 },
    metadata: {
      squadia_studio: {
        schema: "squadia.studio.otio.v1",
        kind: doc.kind,
        width: doc.width,
        height: doc.height,
        fps: doc.fps,
        durationMs: doc.durationMs,
        background: doc.background,
        markers: doc.markers,
        metadata: doc.metadata,
      },
    },
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      name: "tracks",
      source_range: null,
      metadata: {},
      children: tracks,
    },
  };
}

export function studioFromOtio(otioInput: unknown, overrides: Partial<StudioDocument> = {}): StudioDocument {
  const otio = asRecord(otioInput);
  if (otio.OTIO_SCHEMA !== "Timeline.1") {
    throw new CreativeError("invalid_otio", "Documento OTIO inválido: esperado OTIO_SCHEMA=\"Timeline.1\".", { schema: otio.OTIO_SCHEMA ?? null });
  }
  const meta = asRecord(otio.metadata);
  const squadiaMeta = asRecord(meta.squadia_studio);
  const stack = asRecord(otio.tracks);
  const trackList = asArray(stack.children);
  const layers: StudioLayer[] = [];
  const audio: StudioAudioTrack[] = [];
  const markers = Array.isArray(squadiaMeta.markers) ? squadiaMeta.markers : [];
  let maxEndMs = 0;
  let timelineCursorMs = 0;
  let audioTrackIndex = 0;
  trackList.forEach((rawTrack, trackIndex) => {
    const track = asRecord(rawTrack);
    const kind = asString(track.kind, "Video");
    const children = asArray(track.children);
    let cursor = 0;
    for (const rawItem of children) {
      const item = asRecord(rawItem);
      const schema = asString(item.OTIO_SCHEMA);
      const range = asRecord(item.source_range);
      const durationFrames = asNumber(asRecord(range.duration).value) ?? 0;
      const durationMs = framesToMs(durationFrames);
      if (schema.startsWith("Gap.")) {
        cursor += durationMs;
        continue;
      }
      if (!schema.startsWith("Clip.") && !schema.startsWith("Transition.")) continue;
      const itemMeta = asRecord(asRecord(item.metadata).squadia_studio);
      if (kind === "Audio") {
        const audioMeta = asRecord(itemMeta.audio);
        const mediaRef = asRecord(item.media_reference);
        const refMeta = asRecord(mediaRef.metadata);
        const source = cleanSource(audioMeta.source ?? refMeta.squadia_source) ?? sourceFromTargetUrl(asString(mediaRef.target_url));
        if (source) {
          audio.push({
            id: cleanId("audio", audioMeta.id),
            name: asString(item.name ?? audioMeta.name, `Audio ${audioTrackIndex + 1}`),
            source,
            startMs: cursor,
            endMs: cursor + Math.max(1, durationMs),
            volume: clampNumber(audioMeta.volume, 0, 2, 1),
            fadeInMs: clampNumber(audioMeta.fadeInMs, 0, 60_000, 0),
            fadeOutMs: clampNumber(audioMeta.fadeOutMs, 0, 60_000, 0),
          });
        }
        cursor += durationMs;
        continue;
      }
      const layerMeta = asRecord(itemMeta.layer);
      const mediaRef = asRecord(item.media_reference);
      const refMeta = asRecord(mediaRef.metadata);
      const source = cleanSource(layerMeta.source ?? refMeta.squadia_source) ?? sourceFromTargetUrl(asString(mediaRef.target_url));
      const isTextClip = !layerMeta.type && asString(mediaRef.OTIO_SCHEMA).includes("Missing") && Boolean(item.name);
      const layerRaw: Record<string, unknown> = {
        ...layerMeta,
        id: layerMeta.layerId ?? layerMeta.id ?? `otio_${trackIndex}_${layers.length}`,
        name: layerMeta.name ?? item.name ?? `Clip ${layers.length + 1}`,
        type: layerMeta.type ?? (isTextClip ? "text" : source ? "image" : "rect"),
        startMs: cursor,
        endMs: cursor + Math.max(1, durationMs),
        ...(source ? { source } : {}),
        ...(isTextClip ? { text: String(item.name), fill: "rgba(0,0,0,0)", color: "#ffffff", fontSize: 64 } : {}),
      };
      // Convert OTIO transitions (incoming/outgoing) into layer transitions.
      const effects = asArray(item.effects).map((entry) => asRecord(entry));
      for (const effect of effects) {
        if (asString(effect.OTIO_SCHEMA).startsWith("Transition.")) {
          const transitionType = asString(effect.transition_type, "SMPTE_Dissolve") === "SMPTE_Dissolve" ? "fade" : "fade";
          const transitionDuration = framesToMs(asNumber(asRecord(effect.in_offset).value) ?? asNumber(asRecord(effect.out_offset).value) ?? 10);
          layerRaw.transitionIn = layerRaw.transitionIn ?? { type: transitionType, durationMs: transitionDuration };
        }
      }
      const cleaned = cleanLayer(layerRaw, 0, 60 * 60 * 1000);
      if (cleaned) {
        layers.push(cleaned);
        maxEndMs = Math.max(maxEndMs, cleaned.endMs ?? 0);
        timelineCursorMs = Math.max(timelineCursorMs, cursor + durationMs);
        cursor += durationMs;
      }
    }
  });
  const width = Math.round(clampNumber(squadiaMeta.width ?? overrides.width, MIN_DIMENSION, MAX_DIMENSION, 1920));
  const height = Math.round(clampNumber(squadiaMeta.height ?? overrides.height, MIN_DIMENSION, MAX_DIMENSION, 1080));
  const fps = clampNumber(squadiaMeta.fps ?? overrides.fps, 1, 60, 30);
  const durationMs = Math.max(
    100,
    Math.min(MAX_DURATION_MS, Math.round(asNumber(squadiaMeta.durationMs ?? overrides.durationMs) ?? Math.max(1000, maxEndMs, timelineCursorMs))),
  );
  return normalizeStudioDocument({
    schema: "squadia.studio.v1",
    name: asString(otio.name ?? squadiaMeta.name ?? overrides.name, "OTIO Import"),
    kind: squadiaMeta.kind ?? overrides.kind ?? "video",
    width,
    height,
    fps,
    durationMs,
    background: squadiaMeta.background ?? overrides.background ?? "#000000",
    layers,
    audio,
    markers,
    metadata: { ...(overrides.metadata ?? {}), ...(asRecord(otio.metadata) as JsonObject), otioImportedAt: nowIso() },
  }, {
    kind: asString(squadiaMeta.kind, "video") as StudioProjectKind,
    width,
    height,
    fps,
    durationMs,
  });
}

function sourceFromTargetUrl(url: string): StudioSourceRef | undefined {
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const assetMatch = /^asset:\/\/(.*)$/.exec(trimmed);
  if (assetMatch) {
    const id = assetMatch[1]!;
    return { assetId: id, mediaType: "image" };
  }
  if (/^data:/.test(trimmed)) return { dataUrl: trimmed, mediaType: "image" };
  if (/^https?:\/\//i.test(trimmed)) return undefined; // remote URLs are never fetched implicitly
  if (/^[a-zA-Z]:[\\/]|^\//.test(trimmed)) return { filePath: trimmed, mediaType: "image" };
  return undefined;
}

// ---------------------------------------------------------------------------
// Studio layer editing helpers (used by structured agent tools)
// ---------------------------------------------------------------------------

export type StudioLayerAction = "add" | "update" | "remove" | "duplicate" | "reorder";

export interface StudioLayerEditResult {
  document: StudioDocument;
  layer: StudioLayer | null;
  layerId: string | null;
}

export function editStudioLayers(
  docInput: StudioDocument | unknown,
  action: StudioLayerAction,
  payload: Record<string, unknown>,
): StudioLayerEditResult {
  const doc = normalizeStudioDocument(docInput);
  const layerId = asString(payload.layerId ?? payload.id).trim();
  if (action === "add") {
    if (doc.layers.length >= MAX_LAYERS) {
      throw new CreativeError("studio_layer_limit", `Limite de ${MAX_LAYERS} camadas por projeto atingido.`);
    }
    const raw = asRecord(payload.layer ?? payload);
    if (payload.parentId) {
      const parent = findStudioLayer(doc, String(payload.parentId));
      if (!parent) throw new CreativeError("studio_layer_not_found", `Camada pai não encontrada: ${String(payload.parentId)}`);
      if (parent.type !== "group") throw new CreativeError("studio_invalid_parent", "parentId precisa apontar para uma camada do tipo group.");
      const child = cleanLayer({ ...raw, id: raw.id ?? undefined }, 1, doc.durationMs);
      if (!child) throw new CreativeError("studio_invalid_layer", "Definição de camada inválida.");
      parent.children = [...(parent.children ?? []), child];
      return { document: doc, layer: child, layerId: child.id };
    }
    const child = cleanLayer({ ...raw, id: raw.id ?? undefined }, 0, doc.durationMs);
    if (!child) throw new CreativeError("studio_invalid_layer", "Definição de camada inválida.");
    if (doc.layers.some((layer) => layer.id === child.id)) child.id = cleanId("layer", undefined);
    doc.layers.push(child);
    return { document: doc, layer: child, layerId: child.id };
  }
  if (!layerId) throw new CreativeError("studio_layer_required", "Informe layerId.");
  if (action === "remove") {
    const before = doc.layers.length;
    const removeFrom = (layers: StudioLayer[]): boolean => {
      const index = layers.findIndex((layer) => layer.id === layerId);
      if (index >= 0) {
        layers.splice(index, 1);
        return true;
      }
      for (const layer of layers) {
        if (layer.children && removeFrom(layer.children)) return true;
      }
      return false;
    };
    if (!removeFrom(doc.layers)) throw new CreativeError("studio_layer_not_found", `Camada não encontrada: ${layerId}`);
    doc.tracks = doc.tracks.map((track) => ({ ...track, layerIds: track.layerIds.filter((id) => id !== layerId) }));
    void before;
    return { document: doc, layer: null, layerId };
  }
  if (action === "duplicate") {
    const source = findStudioLayer(doc, layerId);
    if (!source) throw new CreativeError("studio_layer_not_found", `Camada não encontrada: ${layerId}`);
    const clone = cleanLayer({
      ...JSON.parse(JSON.stringify(source)),
      id: undefined,
      name: `${source.name} cópia`,
      x: source.x + 24,
      y: source.y + 24,
    }, 0, doc.durationMs);
    if (!clone) throw new CreativeError("studio_invalid_layer", "Não foi possível duplicar a camada.");
    doc.layers.push(clone);
    return { document: doc, layer: clone, layerId: clone.id };
  }
  if (action === "reorder") {
    const index = doc.layers.findIndex((layer) => layer.id === layerId);
    if (index < 0) throw new CreativeError("studio_layer_not_found", `Camada não encontrada: ${layerId}`);
    const [layer] = doc.layers.splice(index, 1);
    const targetIndexRaw = asNumber(payload.index ?? payload.toIndex);
    const targetIndex = targetIndexRaw !== undefined
      ? Math.max(0, Math.min(doc.layers.length, Math.round(targetIndexRaw)))
      : doc.layers.length;
    doc.layers.splice(targetIndex, 0, layer!);
    doc.layers.forEach((entry, i) => { entry.zIndex = i; });
    return { document: doc, layer: layer!, layerId };
  }
  // update: shallow merge + optional replaceLayer / keyframe operations
  const target = findStudioLayer(doc, layerId);
  if (!target) throw new CreativeError("studio_layer_not_found", `Camada não encontrada: ${layerId}`);
  const patch = asRecord(payload.patch ?? payload.layer ?? payload);
  const nextRaw: Record<string, unknown> = { ...target, ...patch, id: target.id };
  if (patch.keyframe) {
    const kf = asRecord(patch.keyframe);
    const list = [...(target.keyframes ?? []), kf];
    nextRaw.keyframes = list;
  }
  if (payload.removeKeyframe) {
    const index = asNumber(payload.removeKeyframe);
    if (index !== undefined) nextRaw.keyframes = (target.keyframes ?? []).filter((_, i) => i !== Math.round(index));
  }
  if (patch.source && typeof patch.source === "object") {
    nextRaw.source = { ...(target.source ?? {}), ...(patch.source as Record<string, unknown>) };
  }
  if (patch.effects && typeof patch.effects === "object") {
    nextRaw.effects = { ...(target.effects ?? {}), ...(patch.effects as Record<string, unknown>) };
  }
  if (patch.mask && typeof patch.mask === "object") {
    nextRaw.mask = { ...(target.mask ?? {}), ...(patch.mask as Record<string, unknown>) };
  }
  const cleaned = cleanLayer(nextRaw, 0, doc.durationMs);
  if (!cleaned) throw new CreativeError("studio_invalid_layer", "Patch resultou em camada inválida.");
  const replaceIn = (layers: StudioLayer[]): boolean => {
    const index = layers.findIndex((layer) => layer.id === layerId);
    if (index >= 0) {
      layers[index] = cleaned;
      return true;
    }
    for (const layer of layers) {
      if (layer.children && replaceIn(layer.children)) return true;
    }
    return false;
  };
  replaceIn(doc.layers);
  return { document: doc, layer: cleaned, layerId };
}

export function defaultStudioTemplate(kind: StudioProjectKind, brand?: { name?: string; palette?: Record<string, string>; fonts?: { heading?: string; body?: string } }): StudioDocument {
  const defaults = studioProjectDefaults(kind);
  const width = defaults.width ?? 1080;
  const height = defaults.height ?? 1080;
  const primary = brand?.palette?.primary ?? "#5C94F2";
  const background = brand?.palette?.background ?? "#0B101C";
  const text = brand?.palette?.text ?? "#F4F7FC";
  const accent = brand?.palette?.accent ?? "#A36AF1";
  const heading = brand?.fonts?.heading ?? "Poppins";
  const doc: StudioDocument = normalizeStudioDocument({
    name: "Novo projeto",
    kind,
    width,
    height,
    fps: defaults.fps ?? 30,
    durationMs: defaults.durationMs ?? 1000,
    background,
    layers: [
      {
        id: "bg",
        name: "Fundo",
        type: "rect",
        x: 0,
        y: 0,
        width,
        height,
        fill: `linear-gradient(160deg, ${background} 0%, ${primary}33 100%)`,
      },
      {
        id: "headline",
        name: "Título",
        type: "text",
        x: width * 0.08,
        y: height * 0.34,
        width: width * 0.84,
        height: height * 0.24,
        text: brand?.name ? `${brand.name}` : "Seu título aqui",
        fontFamily: heading,
        fontSize: Math.round(width * 0.09),
        fontWeight: 700,
        color: text,
        align: "left",
        verticalAlign: "middle",
      },
      {
        id: "accent",
        name: "Destaque",
        type: "rect",
        x: width * 0.08,
        y: height * 0.62,
        width: width * 0.2,
        height: Math.max(8, Math.round(height * 0.012)),
        radius: 4,
        fill: accent,
      },
    ],
    metadata: { template: true },
  }, defaults);
  return doc;
}
