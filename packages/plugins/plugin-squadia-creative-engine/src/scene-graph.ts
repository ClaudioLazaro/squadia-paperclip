import sharp from "sharp";
import type { ArtDirectionPlan } from "./art-direction.js";
import { CreativeError } from "./errors.js";
import { fitText, fontStack, measureText, wrapText, type MeasuredTextLine } from "./fonts.js";
import { renderSvgToPng, escapeXml, contrastRatio, normalizeHexColor } from "./svg.js";
import type { BrandFonts, BrandKit, BrandPalette, JsonObject } from "./types.js";

export type SceneNodeType = "group" | "frame" | "text" | "image" | "shape" | "vector";

export interface SceneFillSolid { type: "solid"; color: string; opacity?: number }
export interface SceneFillLinear {
  type: "linear-gradient";
  angle?: number;
  stops: Array<{ color: string; offset?: number; opacity?: number }>;
}
export interface SceneFillRadial {
  type: "radial-gradient";
  stops: Array<{ color: string; offset?: number; opacity?: number }>;
}
export type SceneFill = string | SceneFillSolid | SceneFillLinear | SceneFillRadial | { type: "none" };

export interface SceneShadow {
  x?: number;
  y?: number;
  blur?: number;
  color?: string;
  opacity?: number;
}

export interface SceneMask {
  type: "rect" | "ellipse";
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  radius?: number;
}

export interface SceneConstraints {
  horizontal?: "left" | "right" | "center" | "stretch";
  vertical?: "top" | "bottom" | "center" | "stretch";
  marginLeft?: number;
  marginRight?: number;
  marginTop?: number;
  marginBottom?: number;
}

export interface SceneLayout {
  type: "free" | "stack" | "row" | "grid";
  gap?: number;
  rowGap?: number;
  columnGap?: number;
  columns?: number;
  padding?: number | [number, number, number, number];
  alignItems?: "start" | "center" | "end" | "stretch";
  justifyContent?: "start" | "center" | "end" | "space-between";
}

export interface SceneImageSource {
  /** Creative library asset referenced directly (resolved against the company scope). */
  assetId?: string;
  artifactId?: string;
  attachmentId?: string;
  filePath?: string;
  dataBase64?: string;
  filename?: string;
}

interface SceneNodeBase {
  id: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  opacity?: number;
  z?: number;
  visible?: boolean;
  blur?: number;
  shadow?: SceneShadow;
  blendMode?: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";
  clip?: boolean;
  overflow?: "visible" | "hidden";
  mask?: SceneMask;
  constraints?: SceneConstraints;
  allowOverlap?: boolean;
  role?: "background" | "content" | "decoration" | "logo" | "cta" | "heading" | "body" | "eyebrow" | "badge" | "footer" | "panel";
  locked?: boolean;
  tags?: string[];
}

export interface SceneTextNode extends SceneNodeBase {
  type: "text";
  text: string;
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  lineHeight?: number;
  letterSpacing?: number;
  color?: string;
  align?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  maxLines?: number;
  autoFit?: boolean;
  minFontSize?: number;
  balance?: boolean;
  uppercase?: boolean;
  padding?: number;
  maxWidth?: number;
}

export interface SceneImageNode extends SceneNodeBase {
  type: "image";
  source: SceneImageSource | string;
  fit?: "cover" | "contain" | "fill";
  position?: string;
  radius?: number;
  alt?: string;
  overlay?: SceneFill;
  overlayOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
}

export interface SceneShapeNode extends SceneNodeBase {
  type: "shape";
  shape: "rect" | "ellipse" | "line" | "triangle" | "arch" | "pill";
  fill?: SceneFill;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  strokeDash?: number[];
}

export interface SceneVectorNode extends SceneNodeBase {
  type: "vector";
  path?: string;
  svg?: string;
  viewBox?: [number, number];
  fill?: SceneFill;
  stroke?: string;
  strokeWidth?: number;
  strokeDash?: number[];
}

export interface SceneGroupNode extends SceneNodeBase {
  type: "group" | "frame";
  children: SceneNode[];
  layout?: SceneLayout;
  padding?: number | [number, number, number, number];
  fill?: SceneFill;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
}

export type SceneNode = SceneTextNode | SceneImageNode | SceneShapeNode | SceneVectorNode | SceneGroupNode;

export interface SceneTheme {
  palette: BrandPalette;
  fonts: BrandFonts;
  artDirection?: Partial<ArtDirectionPlan>;
}

export interface SceneDocument {
  schema: "squadia.scene.v1";
  id?: string;
  name?: string;
  width: number;
  height: number;
  background?: SceneFill;
  backgroundImage?: SceneImageSource | string;
  backgroundImageFit?: "cover" | "contain" | "fill";
  layers: SceneNode[];
  theme?: SceneTheme;
  artDirectionId?: string;
  safeAreaPct?: number;
  metadata?: JsonObject;
}

export interface ResolvedSceneImage {
  dataUri: string;
  width: number;
  height: number;
  sha256?: string;
  source: string;
}

export type SceneAssetMap = Map<string, ResolvedSceneImage>;

export interface LayoutIssue {
  code: string;
  severity: "error" | "warning" | "info";
  nodeId?: string;
  message: string;
  details?: JsonObject;
}

export interface SceneAudit {
  ok: boolean;
  issues: LayoutIssue[];
  metrics: {
    layers: number;
    textBlocks: number;
    images: number;
    shapes: number;
    maxDepth: number;
    fontSizeMin: number | null;
    fontSizeMax: number | null;
    textOverflows: number;
    overlaps: number;
    outOfBounds: number;
  };
  boxes: Array<{
    id: string;
    type: SceneNodeType;
    role: string | null;
    x: number;
    y: number;
    width: number;
    height: number;
    fontSize?: number;
    text?: string;
    clipped?: boolean;
  }>;
  textContent: string[];
}

export interface ResolvedNodeBox {
  node: SceneNode;
  id: string;
  type: SceneNodeType;
  localX: number;
  localY: number;
  absX: number;
  absY: number;
  width: number;
  height: number;
  clipRect: { x: number; y: number; width: number; height: number } | null;
  text?: {
    lines: MeasuredTextLine[];
    fontSize: number;
    fontFamily: string;
    fontWeight: number;
    lineHeight: number;
    ascent: number;
    descent: number;
    truncated: boolean;
    color: string;
    align: "left" | "center" | "right";
    verticalAlign: "top" | "middle" | "bottom";
    letterSpacing: number;
    uppercase: boolean;
    autoFit: boolean;
    maxLines: number;
  };
  children: ResolvedNodeBox[];
  image?: { dataUri: string; fit: "cover" | "contain" | "fill"; position: string; radius: number };
}

const DEFAULT_NODE_SIZES: Record<string, [number, number]> = {
  rect: [100, 100], ellipse: [100, 100], line: [100, 2], triangle: [100, 100], arch: [100, 140], pill: [160, 48],
};

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function paddingTuple(padding: number | [number, number, number, number] | undefined): [number, number, number, number] {
  if (typeof padding === "number") {
    const v = Math.max(0, padding);
    return [v, v, v, v];
  }
  if (Array.isArray(padding) && padding.length === 4) {
    return padding.map((entry) => Math.max(0, Number.isFinite(entry) ? entry : 0)) as [number, number, number, number];
  }
  return [0, 0, 0, 0];
}

function nodeLabel(node: SceneNode): string {
  return node.name || node.id;
}

export function themeFromBrand(brand: BrandKit, artDirection?: ArtDirectionPlan | null): SceneTheme {
  if (artDirection) {
    return {
      palette: { ...artDirection.color.palette },
      fonts: { heading: artDirection.typography.headingFont, body: artDirection.typography.bodyFont },
      artDirection,
    };
  }
  return {
    palette: { ...brand.palette, gradient: brand.palette.gradient ? [...brand.palette.gradient] : undefined },
    fonts: { ...brand.fonts },
  };
}

export function resolveSceneTheme(scene: SceneDocument, fallback?: SceneTheme): SceneTheme {
  if (scene.theme?.palette && scene.theme.fonts) return scene.theme;
  if (fallback) return fallback;
  return {
    palette: {
      primary: "#5C94F2", secondary: "#59E4EA", accent: "#A36AF1", background: "#0B101C",
      surface: "#141D2D", text: "#F4F7FC", muted: "#A9B6CA",
    },
    fonts: { heading: "Inter", body: "Inter" },
  };
}

function normalizeFill(fill: unknown, fallback?: string): SceneFill | undefined {
  if (fill === undefined || fill === null) return fallback;
  if (typeof fill === "string") return fill;
  if (typeof fill === "object" && fill && !Array.isArray(fill)) {
    const record = fill as Record<string, unknown>;
    const type = String(record.type ?? "");
    if (type === "none") return { type: "none" };
    if (type === "solid" && typeof record.color === "string") {
      return { type: "solid", color: record.color, opacity: typeof record.opacity === "number" ? record.opacity : undefined };
    }
    if ((type === "linear-gradient" || type === "radial-gradient") && Array.isArray(record.stops)) {
      const stops = record.stops
        .filter((stop): stop is Record<string, unknown> => Boolean(stop && typeof stop === "object"))
        .map((stop) => ({
          color: String(stop.color ?? "#000000"),
          offset: typeof stop.offset === "number" ? stop.offset : undefined,
          opacity: typeof stop.opacity === "number" ? stop.opacity : undefined,
        }));
      if (stops.length >= 2) {
        return type === "linear-gradient"
          ? { type: "linear-gradient", angle: typeof record.angle === "number" ? record.angle : 135, stops }
          : { type: "radial-gradient", stops };
      }
    }
  }
  return fallback;
}

function normalizeNode(raw: unknown, index: number): SceneNode {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CreativeError("invalid_scene", `Camada ${index} inválida: esperado objeto`);
  }
  const input = raw as Record<string, unknown>;
  const type = String(input.type ?? "").toLowerCase() as SceneNodeType;
  if (!["group", "frame", "text", "image", "shape", "vector"].includes(type)) {
    throw new CreativeError("invalid_scene_node", `Camada ${index}: type inválido "${String(input.type)}". Use group, frame, text, image, shape ou vector.`);
  }
  const base: SceneNodeBase = {
    id: typeof input.id === "string" && input.id.trim() ? input.id.trim() : `node-${index + 1}`,
    name: typeof input.name === "string" ? input.name : undefined,
    x: numberOrUndefined(input.x),
    y: numberOrUndefined(input.y),
    width: numberOrUndefined(input.width),
    height: numberOrUndefined(input.height),
    rotation: numberOrUndefined(input.rotation),
    scale: numberOrUndefined(input.scale),
    scaleX: numberOrUndefined(input.scaleX),
    scaleY: numberOrUndefined(input.scaleY),
    opacity: numberOrUndefined(input.opacity),
    z: numberOrUndefined(input.z),
    visible: input.visible !== false,
    blur: numberOrUndefined(input.blur),
    shadow: normalizeShadow(input.shadow),
    blendMode: typeof input.blendMode === "string" ? input.blendMode as SceneNodeBase["blendMode"] : undefined,
    clip: input.clip === true,
    overflow: input.overflow === "hidden" ? "hidden" : input.overflow === "visible" ? "visible" : undefined,
    mask: normalizeMask(input.mask),
    constraints: normalizeConstraints(input.constraints),
    allowOverlap: input.allowOverlap === true,
    role: typeof input.role === "string" ? input.role as SceneNodeBase["role"] : undefined,
    locked: input.locked === true,
    tags: Array.isArray(input.tags) ? input.tags.map((tag) => String(tag)).slice(0, 20) : undefined,
  };
  if (type === "text") {
    const text = String(input.text ?? "");
    if (!text.trim() && input.visible !== false) {
      // Empty text is valid structurally but flagged by the layout audit.
    }
    return {
      ...base,
      type: "text",
      text,
      fontFamily: typeof input.fontFamily === "string" ? input.fontFamily : undefined,
      fontWeight: numberOrUndefined(input.fontWeight),
      fontSize: numberOrUndefined(input.fontSize),
      lineHeight: numberOrUndefined(input.lineHeight),
      letterSpacing: numberOrUndefined(input.letterSpacing),
      color: typeof input.color === "string" ? input.color : undefined,
      align: input.align === "center" || input.align === "right" ? input.align : "left",
      verticalAlign: input.verticalAlign === "middle" || input.verticalAlign === "bottom" ? input.verticalAlign : "top",
      maxLines: numberOrUndefined(input.maxLines),
      autoFit: input.autoFit === true,
      minFontSize: numberOrUndefined(input.minFontSize),
      balance: input.balance === true,
      uppercase: input.uppercase === true,
      padding: numberOrUndefined(input.padding),
      maxWidth: numberOrUndefined(input.maxWidth),
    };
  }
  if (type === "image") {
    const source = input.source;
    if (!(typeof source === "string" || (source && typeof source === "object" && !Array.isArray(source)))) {
      throw new CreativeError("invalid_scene_image", `Camada ${base.id}: image requer source (artifactId, attachmentId, filePath ou dataBase64)`);
    }
    return {
      ...base,
      type: "image",
      source: source as SceneImageNode["source"],
      fit: input.fit === "contain" || input.fit === "fill" ? input.fit : "cover",
      position: typeof input.position === "string" ? input.position : "center",
      radius: numberOrUndefined(input.radius),
      alt: typeof input.alt === "string" ? input.alt : undefined,
      overlay: normalizeFill(input.overlay),
      overlayOpacity: numberOrUndefined(input.overlayOpacity),
      stroke: typeof input.stroke === "string" ? input.stroke : undefined,
      strokeWidth: numberOrUndefined(input.strokeWidth),
    };
  }
  if (type === "shape") {
    const shape = ["rect", "ellipse", "line", "triangle", "arch", "pill"].includes(String(input.shape))
      ? String(input.shape) as SceneShapeNode["shape"]
      : "rect";
    return {
      ...base,
      type: "shape",
      shape,
      fill: normalizeFill(input.fill, "#FFFFFF"),
      stroke: typeof input.stroke === "string" ? input.stroke : undefined,
      strokeWidth: numberOrUndefined(input.strokeWidth),
      radius: numberOrUndefined(input.radius),
      strokeDash: Array.isArray(input.strokeDash) ? input.strokeDash.map(Number).filter(Number.isFinite) : undefined,
    };
  }
  if (type === "vector") {
    if (typeof input.path !== "string" && typeof input.svg !== "string") {
      throw new CreativeError("invalid_scene_vector", `Camada ${base.id}: vector requer path (SVG path) ou svg inline sanitizado`);
    }
    return {
      ...base,
      type: "vector",
      path: typeof input.path === "string" ? input.path : undefined,
      svg: typeof input.svg === "string" ? input.svg : undefined,
      viewBox: Array.isArray(input.viewBox) && input.viewBox.length === 2
        ? [Number(input.viewBox[0]) || 100, Number(input.viewBox[1]) || 100]
        : undefined,
      fill: normalizeFill(input.fill),
      stroke: typeof input.stroke === "string" ? input.stroke : undefined,
      strokeWidth: numberOrUndefined(input.strokeWidth),
      strokeDash: Array.isArray(input.strokeDash) ? input.strokeDash.map(Number).filter(Number.isFinite) : undefined,
    };
  }
  const childrenRaw = Array.isArray(input.children) ? input.children : [];
  const children = childrenRaw.map((child, childIndex) => normalizeNode(child, childIndex));
  const layout = normalizeLayout(input.layout);
  return {
    ...base,
    type,
    children,
    layout,
    padding: input.padding !== undefined ? paddingTuple(input.padding as number | [number, number, number, number]) : undefined,
    fill: normalizeFill(input.fill),
    stroke: typeof input.stroke === "string" ? input.stroke : undefined,
    strokeWidth: numberOrUndefined(input.strokeWidth),
    radius: numberOrUndefined(input.radius),
  };
}

function numberOrUndefined(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}

function normalizeShadow(value: unknown): SceneShadow | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return {
    x: numberOrUndefined(record.x),
    y: numberOrUndefined(record.y),
    blur: numberOrUndefined(record.blur),
    color: typeof record.color === "string" ? record.color : undefined,
    opacity: numberOrUndefined(record.opacity),
  };
}

function normalizeMask(value: unknown): SceneMask | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.type !== "rect" && record.type !== "ellipse") return undefined;
  return {
    type: record.type,
    x: numberOrUndefined(record.x),
    y: numberOrUndefined(record.y),
    width: numberOrUndefined(record.width),
    height: numberOrUndefined(record.height),
    radius: numberOrUndefined(record.radius),
  };
}

function normalizeConstraints(value: unknown): SceneConstraints | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const horizontal = ["left", "right", "center", "stretch"].includes(String(record.horizontal))
    ? String(record.horizontal) as SceneConstraints["horizontal"] : undefined;
  const vertical = ["top", "bottom", "center", "stretch"].includes(String(record.vertical))
    ? String(record.vertical) as SceneConstraints["vertical"] : undefined;
  return {
    horizontal,
    vertical,
    marginLeft: numberOrUndefined(record.marginLeft),
    marginRight: numberOrUndefined(record.marginRight),
    marginTop: numberOrUndefined(record.marginTop),
    marginBottom: numberOrUndefined(record.marginBottom),
  };
}

function normalizeLayout(value: unknown): SceneLayout | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const type = ["free", "stack", "row", "grid"].includes(String(record.type)) ? String(record.type) as SceneLayout["type"] : "free";
  return {
    type,
    gap: numberOrUndefined(record.gap),
    rowGap: numberOrUndefined(record.rowGap),
    columnGap: numberOrUndefined(record.columnGap),
    columns: numberOrUndefined(record.columns),
    padding: record.padding !== undefined ? paddingTuple(record.padding as number | [number, number, number, number]) : undefined,
    alignItems: ["start", "center", "end", "stretch"].includes(String(record.alignItems))
      ? String(record.alignItems) as SceneLayout["alignItems"] : undefined,
    justifyContent: ["start", "center", "end", "space-between"].includes(String(record.justifyContent))
      ? String(record.justifyContent) as SceneLayout["justifyContent"] : undefined,
  };
}

export function normalizeScene(raw: unknown, fallbackTheme?: SceneTheme): SceneDocument {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CreativeError("invalid_scene", "Cena inválida: esperado objeto com width, height e layers");
  }
  const input = raw as Record<string, unknown>;
  if (input.schema !== undefined && input.schema !== "squadia.scene.v1") {
    throw new CreativeError("invalid_scene", `Schema de cena inválido: ${String(input.schema)}. Use squadia.scene.v1`);
  }
  const width = Math.round(numberOrUndefined(input.width) ?? 1080);
  const height = Math.round(numberOrUndefined(input.height) ?? 1080);
  if (width < 64 || height < 64 || width > 8192 || height > 8192) {
    throw new CreativeError("invalid_scene_dimensions", "Dimensões da cena devem estar entre 64 e 8192 px");
  }
  const layersRaw = Array.isArray(input.layers) ? input.layers : Array.isArray(input.children) ? input.children : [];
  const layers = layersRaw.map((layer, index) => normalizeNode(layer, index));
  const ids = new Set<string>();
  const visit = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      if (ids.has(node.id)) throw new CreativeError("invalid_scene", `ID de camada duplicado: ${node.id}`);
      ids.add(node.id);
      if (node.type === "group" || node.type === "frame") visit(node.children);
    }
  };
  visit(layers);
  const background = normalizeFill(input.background, fallbackTheme?.palette.background ?? "#FFFFFF");
  const themeInput = input.theme && typeof input.theme === "object" ? input.theme as SceneTheme : undefined;
  const theme = themeInput?.palette && themeInput.fonts
    ? { palette: { ...themeInput.palette }, fonts: { ...themeInput.fonts }, artDirection: themeInput.artDirection }
    : fallbackTheme;
  return {
    schema: "squadia.scene.v1",
    id: typeof input.id === "string" ? input.id : undefined,
    name: typeof input.name === "string" ? input.name : undefined,
    width,
    height,
    background,
    backgroundImage: (input.backgroundImage && (typeof input.backgroundImage === "string" || typeof input.backgroundImage === "object"))
      ? input.backgroundImage as SceneDocument["backgroundImage"] : undefined,
    backgroundImageFit: input.backgroundImageFit === "contain" || input.backgroundImageFit === "fill" ? input.backgroundImageFit : "cover",
    layers,
    theme,
    artDirectionId: typeof input.artDirectionId === "string" ? input.artDirectionId : undefined,
    safeAreaPct: numberOrUndefined(input.safeAreaPct),
    metadata: input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata) ? input.metadata as JsonObject : undefined,
  };
}

export function sceneTextContent(scene: SceneDocument): string[] {
  const texts: string[] = [];
  const visit = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      if (!node.visible === true) continue;
      if (node.type === "text" && node.text.trim()) texts.push(node.text);
      if (node.type === "group" || node.type === "frame") visit(node.children);
    }
  };
  visit(scene.layers);
  return texts;
}

function collectImageSources(scene: SceneDocument): Array<{ key: string; source: SceneImageSource | string; node?: SceneImageNode }> {
  const list: Array<{ key: string; source: SceneImageSource | string; node?: SceneImageNode }> = [];
  if (scene.backgroundImage) list.push({ key: "__background__", source: scene.backgroundImage });
  const visit = (nodes: SceneNode[]) => {
    for (const node of nodes) {
      if (node.type === "image") list.push({ key: node.id, source: node.source, node });
      if (node.type === "group" || node.type === "frame") visit(node.children);
    }
  };
  visit(scene.layers);
  return list;
}

export type SceneImageResolver = (source: SceneImageSource | string, key: string) => Promise<{ buffer: Buffer; sha256?: string } | null>;

export async function resolveSceneAssets(scene: SceneDocument, resolver: SceneImageResolver): Promise<SceneAssetMap> {
  const assets: SceneAssetMap = new Map();
  for (const entry of collectImageSources(scene)) {
    const resolved = await resolver(entry.source, entry.key);
    if (!resolved) {
      assets.set(entry.key, { dataUri: "", width: 0, height: 0, source: "missing" });
      continue;
    }
    try {
      const meta = await sharp(resolved.buffer).metadata();
      if (!meta.width || !meta.height) throw new Error("imagem sem dimensões");
      const contentType = meta.format === "jpeg" ? "image/jpeg" : meta.format === "webp" ? "image/webp" : "image/png";
      let bytes = resolved.buffer;
      if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) {
        bytes = await sharp(resolved.buffer).png().toBuffer();
      }
      assets.set(entry.key, {
        dataUri: `data:${contentType};base64,${bytes.toString("base64")}`,
        width: meta.width,
        height: meta.height,
        sha256: resolved.sha256,
        source: typeof entry.source === "string" ? entry.source : (entry.source.artifactId ?? entry.source.filePath ?? entry.source.filename ?? entry.key),
      });
    } catch {
      assets.set(entry.key, { dataUri: "", width: 0, height: 0, source: "invalid" });
    }
  }
  return assets;
}

interface LayoutContext {
  width: number;
  height: number;
  theme: SceneTheme;
  assets: SceneAssetMap;
  issues: LayoutIssue[];
  boxes: SceneAudit["boxes"];
  textContent: string[];
  maxDepth: number;
  metrics: { layers: number; textBlocks: number; images: number; shapes: number; maxDepth: number; fontSizeMin: number | null; fontSizeMax: number | null; textOverflows: number; overlaps: number; outOfBounds: number };
}

function resolveImageForNode(node: SceneImageNode, assets: SceneAssetMap): { dataUri: string; width: number; height: number } | null {
  const asset = assets.get(node.id);
  if (!asset || !asset.dataUri) return null;
  return asset;
}

function naturalNodeSize(node: SceneNode, ctx: LayoutContext, availableWidth?: number): { width: number; height: number } {
  if (node.type === "image") {
    const asset = resolveImageForNode(node, ctx.assets);
    const intrinsicW = asset?.width ?? 1000;
    const intrinsicH = asset?.height ?? 1000;
    if (node.width !== undefined && node.height !== undefined) return { width: node.width, height: node.height };
    if (node.width !== undefined) return { width: node.width, height: Math.round(node.width * intrinsicH / Math.max(1, intrinsicW)) };
    if (node.height !== undefined) return { width: Math.round(node.height * intrinsicW / Math.max(1, intrinsicH)), height: node.height };
    return { width: intrinsicW, height: intrinsicH };
  }
  if (node.type === "shape") {
    const [dw, dh] = DEFAULT_NODE_SIZES[node.shape] ?? [100, 100];
    return { width: node.width ?? dw, height: node.height ?? dh };
  }
  if (node.type === "vector") {
    if (node.width !== undefined && node.height !== undefined) return { width: node.width, height: node.height };
    const [vw, vh] = node.viewBox ?? [100, 100];
    if (node.width !== undefined) return { width: node.width, height: Math.round(node.width * vh / Math.max(1, vw)) };
    if (node.height !== undefined) return { width: Math.round(node.height * vw / Math.max(1, vh)), height: node.height };
    return { width: vw, height: vh };
  }
  if (node.type === "text") {
    return { width: node.width ?? Math.min(availableWidth ?? node.maxWidth ?? 1000, node.maxWidth ?? 10000), height: node.height ?? 0 };
  }
  return { width: node.width ?? 0, height: node.height ?? 0 };
}

async function layoutTextNode(node: SceneTextNode, boxW: number | undefined, boxH: number | undefined, ctx: LayoutContext): Promise<{
  width: number;
  height: number;
  text: NonNullable<ResolvedNodeBox["text"]>;
}> {
  const theme = ctx.theme;
  const role = node.role ?? "body";
  const defaultFont = role === "heading" || role === "cta" || role === "badge" || role === "eyebrow" ? theme.fonts.heading : theme.fonts.body;
  const fontFamily = node.fontFamily || defaultFont;
  const defaultWeight = role === "heading" ? 700 : role === "eyebrow" || role === "badge" || role === "cta" ? 600 : 400;
  const fontWeight = node.fontWeight ?? defaultWeight;
  const color = normalizeHexColor(node.color) ?? (role === "heading" || role === "cta" ? theme.palette.text : role === "eyebrow" ? theme.palette.accent : theme.palette.text);
  const padding = Math.max(0, node.padding ?? 0);
  const maxLines = Math.max(1, Math.round(node.maxLines ?? 8));
  const text = (node.uppercase ? node.text.toUpperCase() : node.text).replace(/\s+/g, " ").trim();
  const defaultFontSize = clamp(Math.round(Math.min(ctx.width ?? 1080, ctx.height ?? 1080) * (role === "heading" ? 0.085 : role === "cta" ? 0.03 : role === "eyebrow" ? 0.022 : 0.028)), 12, 240);
  const baseSize = node.fontSize ?? defaultFontSize;
  const maxWidthProp = node.maxWidth ?? (boxW !== undefined ? Math.max(1, boxW - padding * 2) : undefined);
  const innerW = boxW !== undefined ? Math.max(1, boxW - padding * 2) : (maxWidthProp !== undefined ? Math.max(1, maxWidthProp - padding * 2) : undefined);
  const innerH = boxH !== undefined ? Math.max(1, boxH - padding * 2) : undefined;
  const styleBase = {
    fontFamily,
    fontSize: baseSize,
    fontWeight,
    lineHeight: node.lineHeight ?? (role === "heading" ? 1.08 : 1.38),
    letterSpacing: node.letterSpacing ?? (role === "eyebrow" ? baseSize * 0.08 : 0),
  };
  let measured;
  if (node.autoFit && innerW !== undefined) {
    measured = await fitText(text, styleBase, { width: innerW, height: innerH }, {
      maxLines: innerH !== undefined ? maxLines : maxLines,
      minFontSize: node.minFontSize ?? Math.max(10, Math.round(baseSize * 0.5)),
      balance: node.balance ?? role === "heading",
      lineHeight: styleBase.lineHeight,
    });
  } else {
    const wrapWidth = innerW ?? (text.length > 0 ? Math.max(1, await measureText(text, styleBase)) : 1);
    measured = await wrapText(text, styleBase, wrapWidth, { maxLines, balance: node.balance ?? role === "heading", truncate: false });
  }
  const actualFontSize = measured.fontSize;
  const lineHeight = measured.lineHeight;
  const width = boxW ?? Math.min(maxWidthProp ?? Math.ceil(measured.width + padding * 2), Math.ceil(measured.width + padding * 2));
  const height = boxH ?? Math.ceil(measured.height + padding * 2);
  return {
    width: node.width ?? width,
    height: node.height ?? height,
    text: {
      lines: measured.lines,
      fontSize: actualFontSize,
      fontFamily: measured.fontFamily,
      fontWeight,
      lineHeight,
      ascent: measured.ascent,
      descent: measured.descent,
      truncated: measured.truncated,
      color,
      align: node.align ?? "left",
      verticalAlign: node.verticalAlign ?? "top",
      letterSpacing: styleBase.letterSpacing,
      uppercase: node.uppercase === true,
      autoFit: node.autoFit === true,
      maxLines,
    },
  };
}

async function layoutChildren(
  children: SceneNode[],
  parentBox: { width: number; height: number; absX: number; absY: number },
  ctx: LayoutContext,
  clipRect: { x: number; y: number; width: number; height: number } | null,
  depth: number,
  layout?: SceneLayout,
  padded?: [number, number, number, number],
): Promise<ResolvedNodeBox[]> {
  ctx.maxDepth = Math.max(ctx.maxDepth, depth);
  const ordered = children
    .map((node, index) => ({ node, index }))
    .sort((a, b) => ((a.node.z ?? 0) - (b.node.z ?? 0)) || (a.index - b.index))
    .map((entry) => entry.node);
  const pad = padded ?? paddingTuple(layout?.padding);
  const innerW = Math.max(1, parentBox.width - pad[1] - pad[3]);
  const flowType = layout?.type ?? "free";
  const result: ResolvedNodeBox[] = [];
  if (flowType === "stack" || flowType === "row" || flowType === "grid") {
    const gap = layout?.gap ?? 0;
    const colGap = layout?.columnGap ?? gap;
    const rowGap = layout?.rowGap ?? gap;
    const align = layout?.alignItems ?? "start";
    const sizes: Array<{ node: SceneNode; width: number; height: number }> = [];
    for (const child of ordered) {
      if (child.visible === false) continue;
      let forcedW: number | undefined;
      let forcedH: number | undefined;
      if (align === "stretch") {
        if (flowType === "stack") forcedW = innerW;
        if (flowType === "row") forcedH = undefined;
      } else if (flowType === "stack" && child.type === "text" && child.width === undefined) {
        forcedW = innerW;
      }
      if (flowType === "grid" && layout?.columns && layout.columns > 1) {
        const cellW = Math.floor((innerW - colGap * (layout.columns - 1)) / layout.columns);
        forcedW = child.width !== undefined ? Math.min(child.width, cellW) : cellW;
      }
      const measured = await measureNodeSize(child, forcedW, forcedH, { width: innerW, height: parentBox.height - pad[0] - pad[2] }, ctx, depth + 1, clipRect);
      sizes.push({ node: child, width: measured.width, height: measured.height });
    }
    let cursorX = pad[3];
    let cursorY = pad[0];
    let rowHeight = 0;
    let col = 0;
    const columns = flowType === "grid" ? Math.max(1, Math.round(layout?.columns ?? 2)) : 1;
    const cellW = flowType === "grid" ? Math.floor((innerW - colGap * (columns - 1)) / columns) : innerW;
    if (flowType === "row") {
      const total = sizes.reduce((sum, s) => sum + s.width, 0) + colGap * Math.max(0, sizes.length - 1);
      if (layout?.justifyContent === "center") cursorX = pad[3] + Math.max(0, (innerW - total) / 2);
      else if (layout?.justifyContent === "end") cursorX = pad[3] + Math.max(0, innerW - total);
    }
    if (flowType === "stack") {
      const total = sizes.reduce((sum, s) => sum + s.height, 0) + rowGap * Math.max(0, sizes.length - 1);
      const availableH = parentBox.height - pad[0] - pad[2];
      if (layout?.justifyContent === "center") cursorY = pad[0] + Math.max(0, (availableH - total) / 2);
      else if (layout?.justifyContent === "end") cursorY = pad[0] + Math.max(0, availableH - total);
    }
    for (const size of sizes) {
      const { node, width, height } = size;
      let x = cursorX;
      let y = cursorY;
      if (flowType === "stack") {
        if (align === "center") x = pad[3] + (innerW - width) / 2;
        else if (align === "end") x = pad[3] + innerW - width;
        const resolved = await buildResolvedNode(node, x, y, width, height, parentBox.absX, parentBox.absY, ctx, depth, clipRect, innerW);
        // Vertically advance by the actual resolved height (auto-height text).
        cursorY = y + resolved.height + rowGap;
        result.push(resolved);
      } else if (flowType === "row") {
        if (align === "center") y = pad[0] + ((parentBox.height - pad[0] - pad[2]) - height) / 2;
        else if (align === "end") y = pad[0] + (parentBox.height - pad[0] - pad[2]) - height;
        const resolved = await buildResolvedNode(node, x, y, width, height, parentBox.absX, parentBox.absY, ctx, depth, clipRect, innerW);
        cursorX = x + resolved.width + colGap;
        result.push(resolved);
      } else {
        x = pad[3] + col * (cellW + colGap) + (align === "center" ? Math.max(0, (cellW - width) / 2) : align === "end" ? Math.max(0, cellW - width) : 0);
        const resolved = await buildResolvedNode(node, x, y, width, height, parentBox.absX, parentBox.absY, ctx, depth, clipRect, innerW);
        result.push(resolved);
        rowHeight = Math.max(rowHeight, resolved.height);
        col += 1;
        if (col >= columns) {
          col = 0;
          cursorY += rowHeight + rowGap;
          rowHeight = 0;
        }
      }
    }
    return result;
  }
  for (const node of ordered) {
    if (node.visible === false) continue;
    const x = pad[3] + (node.x ?? 0);
    const y = pad[0] + (node.y ?? 0);
    const resolved = await buildResolvedNode(node, x, y, node.width, node.height, parentBox.absX, parentBox.absY, ctx, depth, clipRect, innerW);
    result.push(resolved);
  }
  return result;
}

async function measureNodeSize(
  node: SceneNode,
  forcedW: number | undefined,
  forcedH: number | undefined,
  available: { width: number; height: number },
  ctx: LayoutContext,
  depth: number,
  clipRect: { x: number; y: number; width: number; height: number } | null,
): Promise<{ width: number; height: number }> {
  if (node.type === "text") {
    const natural = naturalNodeSize(node, ctx, available.width);
    const boxW = forcedW ?? node.width;
    const boxH = forcedH ?? node.height;
    const laid = await layoutTextNode(node, boxW, boxH, ctx);
    const w = boxW ?? (node.maxWidth ? Math.min(node.maxWidth, laid.width) : laid.width);
    const h = boxH ?? laid.height;
    void natural;
    return { width: w, height: h };
  }
  if (node.type === "image") {
    const natural = naturalNodeSize(node, ctx, available.width);
    return { width: forcedW ?? natural.width, height: forcedH ?? natural.height };
  }
  if (node.type === "shape" || node.type === "vector") {
    const natural = naturalNodeSize(node, ctx, available.width);
    return { width: forcedW ?? natural.width, height: forcedH ?? natural.height };
  }
  // group/frame: compute from explicit dimensions, auto layout, or children union.
  const pad = paddingTuple(node.padding ?? node.layout?.padding);
  const layoutType = node.layout?.type ?? "free";
  if (node.width !== undefined && node.height !== undefined) {
    return { width: forcedW ?? node.width, height: forcedH ?? node.height };
  }
  if (layoutType === "stack" || layoutType === "row" || layoutType === "grid") {
    const innerLimited = forcedW !== undefined ? Math.max(1, forcedW - pad[1] - pad[3]) : (node.width !== undefined ? Math.max(1, node.width - pad[1] - pad[3]) : available.width - pad[1] - pad[3]);
    const visibleChildren = node.children.filter((child) => child.visible !== false);
    const sizes: Array<{ width: number; height: number }> = [];
    for (const child of visibleChildren) {
      const childW = layoutType === "stack" && (node.layout?.alignItems === "stretch" || (child.type === "text" && child.width === undefined)) ? innerLimited : child.width;
      sizes.push(await measureNodeSize(child, childW, undefined, { width: innerLimited, height: available.height }, ctx, depth + 1, clipRect));
    }
    if (layoutType === "row") {
      const gap = node.layout?.columnGap ?? node.layout?.gap ?? 0;
      const totalW = sizes.reduce((sum, s) => sum + s.width, 0) + gap * Math.max(0, sizes.length - 1) + pad[1] + pad[3];
      const maxH = Math.max(0, ...sizes.map((s) => s.height)) + pad[0] + pad[2];
      return { width: forcedW ?? node.width ?? totalW, height: forcedH ?? node.height ?? maxH };
    }
    if (layoutType === "grid") {
      const columns = Math.max(1, Math.round(node.layout?.columns ?? 2));
      const gap = node.layout?.columnGap ?? node.layout?.gap ?? 0;
      const rowGap = node.layout?.rowGap ?? gap;
      const cellW = Math.floor((innerLimited - gap * (columns - 1)) / columns);
      const rows = Math.ceil(sizes.length / columns);
      const maxH = Math.max(0, ...sizes.map((s, index) => s.height + Math.floor(index / columns) * rowGap));
      const totalH = sizes.reduce((sum, s, index) => {
        const row = Math.floor(index / columns);
        return row === 0 ? Math.max(sum, s.height) : sum;
      }, 0);
      const rowHeights = Array.from({ length: rows }, (_, row) => Math.max(0, ...sizes.filter((_s, index) => Math.floor(index / columns) === row).map((s) => s.height)));
      void totalH;
      return { width: forcedW ?? node.width ?? (cellW * columns + gap * (columns - 1) + pad[1] + pad[3]), height: forcedH ?? node.height ?? (rowHeights.reduce((sum, h) => sum + h, 0) + rowGap * Math.max(0, rows - 1) + pad[0] + pad[2]) };
    }
    const gap = node.layout?.gap ?? 0;
    const totalH = sizes.reduce((sum, s) => sum + s.height, 0) + gap * Math.max(0, sizes.length - 1) + pad[0] + pad[2];
    const maxW = Math.max(0, ...sizes.map((s) => s.width)) + pad[1] + pad[3];
    return { width: forcedW ?? node.width ?? maxW, height: forcedH ?? node.height ?? totalH };
  }
  if (node.width !== undefined && node.height !== undefined) return { width: forcedW ?? node.width, height: forcedH ?? node.height };
  // Free layout auto-size: union of children.
  let maxW = 0;
  let maxH = 0;
  for (const child of node.children) {
    if (child.visible === false) continue;
    const size = await measureNodeSize(child, undefined, undefined, available, ctx, depth + 1, clipRect);
    maxW = Math.max(maxW, (child.x ?? 0) + size.width);
    maxH = Math.max(maxH, (child.y ?? 0) + size.height);
  }
  return {
    width: forcedW ?? node.width ?? maxW + pad[1] + pad[3],
    height: forcedH ?? node.height ?? maxH + pad[0] + pad[2],
  };
}

async function buildResolvedNode(
  node: SceneNode,
  localX: number,
  localY: number,
  forcedW: number | undefined,
  forcedH: number | undefined,
  parentAbsX: number,
  parentAbsY: number,
  ctx: LayoutContext,
  depth: number,
  clipRect: { x: number; y: number; width: number; height: number } | null,
  availableWidth: number,
): Promise<ResolvedNodeBox> {
  const absX = parentAbsX + localX;
  const absY = parentAbsY + localY;
  if (node.type === "text") {
    const boxW = forcedW ?? node.width;
    const boxH = forcedH ?? node.height;
    const laid = await layoutTextNode(node, boxW, boxH, ctx);
    const width = boxW ?? laid.width;
    const height = boxH ?? laid.height;
    ctx.metrics.textBlocks += 1;
    ctx.metrics.fontSizeMin = ctx.metrics.fontSizeMin === null ? laid.text.fontSize : Math.min(ctx.metrics.fontSizeMin, laid.text.fontSize);
    ctx.metrics.fontSizeMax = ctx.metrics.fontSizeMax === null ? laid.text.fontSize : Math.max(ctx.metrics.fontSizeMax, laid.text.fontSize);
    ctx.textContent.push(node.text);
    const padding = Math.max(0, node.padding ?? 0);
    const innerW = Math.max(1, width - padding * 2);
    if (!node.autoFit && laid.text.lines.some((line) => line.width > innerW + 1.5)) {
      ctx.metrics.textOverflows += 1;
      ctx.issues.push({ code: "text_overflow_width", severity: "error", nodeId: node.id, message: `Texto "${nodeLabel(node)}" excede a largura da caixa (${Math.round(Math.max(...laid.text.lines.map((l) => l.width)))}px > ${Math.round(innerW)}px)`, details: { width: round(width), available: round(innerW) } });
    }
    const neededHeight = laid.text.lines.length * laid.text.lineHeight + padding * 2;
    if (boxH !== undefined && neededHeight > height + 1.5) {
      ctx.metrics.textOverflows += 1;
      ctx.issues.push({ code: "text_overflow_height", severity: "error", nodeId: node.id, message: `Texto "${nodeLabel(node)}" excede a altura da caixa (${Math.round(neededHeight)}px > ${Math.round(height)}px)`, details: { needed: round(neededHeight), height: round(height) } });
    }
    if (laid.text.truncated) {
      ctx.issues.push({ code: "text_truncated", severity: "warning", nodeId: node.id, message: `Texto "${nodeLabel(node)}" foi truncado em ${node.maxLines ?? 1} linha(s)`, details: { maxLines: node.maxLines ?? 1 } });
    }
    const box: ResolvedNodeBox = {
      node,
      id: node.id,
      type: "text",
      localX,
      localY,
      absX,
      absY,
      width,
      height,
      clipRect,
      text: laid.text,
      children: [],
    };
    recordBox(ctx, box);
    checkBoundsAndClip(ctx, box, clipRect, depth);
    return box;
  }
  if (node.type === "image") {
    const asset = resolveImageForNode(node, ctx.assets);
    const natural = naturalNodeSize(node, ctx, availableWidth);
    const width = forcedW ?? natural.width;
    const height = forcedH ?? natural.height;
    ctx.metrics.images += 1;
    if (!asset) {
      ctx.issues.push({ code: "missing_image", severity: "error", nodeId: node.id, message: `Imagem "${nodeLabel(node)}" não pôde ser resolvida`, details: { source: typeof node.source === "string" ? node.source : Object.keys(node.source) } });
    }
    const box: ResolvedNodeBox = {
      node,
      id: node.id,
      type: "image",
      localX,
      localY,
      absX,
      absY,
      width,
      height,
      clipRect,
      image: asset
        ? { dataUri: asset.dataUri, fit: node.fit ?? "cover", position: node.position ?? "center", radius: node.radius ?? 0 }
        : undefined,
      children: [],
    };
    recordBox(ctx, box);
    checkBoundsAndClip(ctx, box, clipRect, depth);
    return box;
  }
  if (node.type === "shape") {
    const natural = naturalNodeSize(node, ctx, availableWidth);
    const width = forcedW ?? natural.width;
    const height = forcedH ?? natural.height;
    ctx.metrics.shapes += 1;
    const box: ResolvedNodeBox = { node, id: node.id, type: "shape", localX, localY, absX, absY, width, height, clipRect, children: [] };
    recordBox(ctx, box);
    checkBoundsAndClip(ctx, box, clipRect, depth);
    return box;
  }
  if (node.type === "vector") {
    const natural = naturalNodeSize(node, ctx, availableWidth);
    const width = forcedW ?? natural.width;
    const height = forcedH ?? natural.height;
    ctx.metrics.shapes += 1;
    const box: ResolvedNodeBox = { node, id: node.id, type: "vector", localX, localY, absX, absY, width, height, clipRect, children: [] };
    recordBox(ctx, box);
    checkBoundsAndClip(ctx, box, clipRect, depth);
    return box;
  }
  // group / frame
  const pad = paddingTuple(node.padding ?? node.layout?.padding);
  const explicitW = forcedW ?? node.width;
  const explicitH = forcedH ?? node.height;
  const layoutType = node.layout?.type ?? "free";
  let width: number;
  let height: number;
  if (layoutType === "stack" || layoutType === "row" || layoutType === "grid") {
    const measured = await measureNodeSize(node, forcedW, forcedH, { width: availableWidth, height: 100000 }, ctx, depth, clipRect);
    width = explicitW ?? measured.width;
    height = explicitH ?? measured.height;
  } else if (explicitW !== undefined && explicitH !== undefined) {
    width = explicitW;
    height = explicitH;
  } else {
    // Free layout: compute children before knowing the auto box, then fix size.
    const measured = await measureNodeSize(node, forcedW, forcedH, { width: availableWidth, height: 100000 }, ctx, depth, clipRect);
    width = explicitW ?? measured.width;
    height = explicitH ?? measured.height;
  }
  if ((layoutType === "stack" || layoutType === "row") && explicitW === undefined) {
    // Auto-height stack groups need the flow pass to measure text wrapping, then
    // adjust height so children are not reported out of bounds.
    const innerW = Math.max(1, width - pad[1] - pad[3]);
    let total = 0;
    let maxChildW = 0;
    const gap = node.layout?.gap ?? 0;
    for (const child of node.children) {
      if (child.visible === false) continue;
      const childW = layoutType === "stack" ? (node.layout?.alignItems === "stretch" || (child.type === "text" && child.width === undefined) ? innerW : child.width) : child.width;
      const size = await measureNodeSize(child, childW, undefined, { width: innerW, height: 100000 }, ctx, depth + 1, clipRect);
      maxChildW = Math.max(maxChildW, size.width);
      total += size.height;
    }
    if (layoutType === "stack") height = explicitH ?? (total + gap * Math.max(0, node.children.filter((c) => c.visible !== false).length - 1) + pad[0] + pad[2]);
    if (layoutType === "row") width = explicitW ?? Math.max(width, maxChildW + pad[1] + pad[3]);
  }
  const ownClip = node.overflow === "hidden" || node.clip === true || node.type === "frame";
  const childClip: { x: number; y: number; width: number; height: number } = { x: absX, y: absY, width, height };
  const effectiveClip = ownClip ? childClip : clipRect;
  const children = await layoutChildren(
    node.children,
    { width, height, absX, absY },
    ctx,
    effectiveClip,
    depth + 1,
    node.layout,
    pad,
  );
  const box: ResolvedNodeBox = {
    node,
    id: node.id,
    type: node.type,
    localX,
    localY,
    absX,
    absY,
    width,
    height,
    clipRect,
    children,
  };
  recordBox(ctx, box);
  checkBoundsAndClip(ctx, box, clipRect, depth);
  return box;
}

function recordBox(ctx: LayoutContext, box: ResolvedNodeBox): void {
  ctx.metrics.layers += 1;
  ctx.boxes.push({
    id: box.id,
    type: box.type,
    role: box.node.role ?? null,
    x: round(box.absX),
    y: round(box.absY),
    width: round(box.width),
    height: round(box.height),
    ...(box.text ? { fontSize: round(box.text.fontSize), text: box.text.lines.map((line) => line.text).join(" ") } : {}),
  });
}

function nodeBounds(box: ResolvedNodeBox): { x: number; y: number; width: number; height: number } {
  const rotation = (box.node.rotation ?? 0) * Math.PI / 180;
  const scaleX = box.node.scaleX ?? box.node.scale ?? 1;
  const scaleY = box.node.scaleY ?? box.node.scale ?? 1;
  if (!rotation && scaleX === 1 && scaleY === 1) {
    return { x: box.absX, y: box.absY, width: box.width, height: box.height };
  }
  const cx = box.absX + box.width / 2;
  const cy = box.absY + box.height / 2;
  const corners = [
    [-box.width / 2 * scaleX, -box.height / 2 * scaleY],
    [box.width / 2 * scaleX, -box.height / 2 * scaleY],
    [box.width / 2 * scaleX, box.height / 2 * scaleY],
    [-box.width / 2 * scaleX, box.height / 2 * scaleY],
  ].map(([dx, dy]) => ({ x: cx + dx * Math.cos(rotation) - dy * Math.sin(rotation), y: cy + dx * Math.sin(rotation) + dy * Math.cos(rotation) }));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

function checkBoundsAndClip(ctx: LayoutContext, box: ResolvedNodeBox, clipRect: { x: number; y: number; width: number; height: number } | null, depth: number): void {
  if (box.node.visible === false) return;
  const bounds = nodeBounds(box);
  const canvasW = ctx.width ?? 1080;
  const canvasH = ctx.height ?? 1080;
  const tolerance = 1;
  const outsideCanvas = bounds.x < -tolerance || bounds.y < -tolerance || bounds.x + bounds.width > canvasW + tolerance || bounds.y + bounds.height > canvasH + tolerance;
  if (outsideCanvas && box.node.role !== "background" && !box.node.allowOverlap) {
    ctx.metrics.outOfBounds += 1;
    ctx.issues.push({
      code: "node_out_of_bounds",
      severity: "error",
      nodeId: box.id,
      message: `Camada "${nodeLabel(box.node)}" ultrapassa os limites da arte (${round(bounds.x)}, ${round(bounds.y)}, ${round(bounds.width)}×${round(bounds.height)})`,
      details: { bounds, canvas: { width: canvasW, height: canvasH } },
    });
  }
  if (clipRect && box.node.role !== "background") {
    const clipped = bounds.x < clipRect.x - tolerance || bounds.y < clipRect.y - tolerance
      || bounds.x + bounds.width > clipRect.x + clipRect.width + tolerance
      || bounds.y + bounds.height > clipRect.y + clipRect.height + tolerance;
    if (clipped && !box.node.allowOverlap) {
      ctx.issues.push({
        code: "text_clipped",
        severity: box.type === "text" ? "error" : "warning",
        nodeId: box.id,
        message: `Camada "${nodeLabel(box.node)}" é cortada pelo contêiner (clip)`,
        details: { bounds, clipRect },
      });
    }
  }
  void depth;
}

function solidFillColor(fill: SceneFill | undefined): string | null {
  if (!fill) return null;
  if (typeof fill === "string") return normalizeHexColor(fill);
  if (fill.type === "solid") return normalizeHexColor(fill.color);
  return null;
}

function fillBackdropResult(fill: SceneFill | undefined, fallback: string | null): string | null {
  if (fill === undefined) return fallback;
  if (typeof fill === "string") return normalizeHexColor(fill);
  if (fill.type === "solid") return normalizeHexColor(fill.color);
  if (fill.type === "none") return fallback;
  return null; // gradient/photo: contrast cannot be determined from a single color
}

function resolveBackdropForText(box: ResolvedNodeBox, flat: ResolvedNodeBox[], scene: SceneDocument, theme: SceneTheme): string | null {
  let backdrop: string | null = scene.backgroundImage
    ? null
    : (typeof scene.background === "string" && normalizeHexColor(scene.background)) || normalizeHexColor(theme.palette.background);
  const canvasArea = scene.width * scene.height;
  const cx = box.absX + Math.min(box.width / 2, 4);
  const cy = box.absY + Math.min(box.height / 2, 4);
  for (const candidate of flat) {
    if (candidate.id === box.id) break;
    if (candidate.width <= 0 || candidate.height <= 0) continue;
    if (cx < candidate.absX || cy < candidate.absY || cx > candidate.absX + candidate.width || cy > candidate.absY + candidate.height) continue;
    const node = candidate.node;
    if (node.visible === false) continue;
    if (candidate.type === "image") {
      backdrop = null;
      continue;
    }
    if (candidate.type === "frame" || candidate.type === "group") {
      const frame = node as SceneGroupNode;
      if (frame.fill !== undefined && frame.fill !== null) {
        // Any filled container that geometrically contains the text (buttons,
        // cards, panels) is the relevant backdrop for contrast.
        backdrop = fillBackdropResult(frame.fill, backdrop);
      }
    } else if (candidate.type === "shape") {
      const shapeNode = node as SceneShapeNode;
      const areaRatio = (candidate.width * candidate.height) / Math.max(1, canvasArea);
      if (node.role === "decoration" && areaRatio < 1) continue;
      if ((node.role === "panel" || areaRatio >= 0.08) && (node.opacity ?? 1) >= 0.75) {
        backdrop = fillBackdropResult(shapeNode.fill, backdrop);
      }
    }
  }
  return backdrop;
}

function findOverlaps(boxes: Array<{ node: SceneNode; box: ResolvedNodeBox; bounds: { x: number; y: number; width: number; height: number } }>, ctx: LayoutContext): void {
  const candidates = boxes.filter((entry) => {
    if (entry.node.visible === false) return false;
    if (entry.node.role === "background" || entry.node.role === "decoration" || entry.node.role === "panel") return false;
    if (entry.node.allowOverlap) return false;
    return entry.box.type === "text" || entry.box.type === "shape" || entry.box.type === "image";
  });
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i]!;
      const b = candidates[j]!;
      if (a.box.type !== "text" && b.box.type !== "text") continue;
      if (a.box.type === "image" && a.node.role === "background") continue;
      if (b.box.type === "image" && b.node.role === "background") continue;
      // Only flag when both are text, or when text overlaps a non-panel shape/image without allowOverlap.
      if (a.box.type === "shape" && (a.node.role === "panel" || a.node.role === "decoration")) continue;
      if (b.box.type === "shape" && (b.node.role === "panel" || b.node.role === "decoration")) continue;
      if (a.box.type === "image" || b.box.type === "image") {
        // Text over an image is usually an intended overlay; only flag if neither is tagged.
        const textNode = a.box.type === "text" ? a : b;
        const imageNode = a.box.type === "image" ? a : b;
        if (imageNode.node.role === "background" || textNode.node.allowOverlap) continue;
        // Flag only when the text node is fully swallowed or covers significant area without allowOverlap.
      }
      const x1 = Math.max(a.bounds.x, b.bounds.x);
      const y1 = Math.max(a.bounds.y, b.bounds.y);
      const x2 = Math.min(a.bounds.x + a.bounds.width, b.bounds.x + b.bounds.width);
      const y2 = Math.min(a.bounds.y + a.bounds.height, b.bounds.y + b.bounds.height);
      if (x2 <= x1 || y2 <= y1) continue;
      const overlapArea = (x2 - x1) * (y2 - y1);
      const minArea = Math.min(a.bounds.width * a.bounds.height, b.bounds.width * b.bounds.height);
      if (minArea <= 0) continue;
      if (overlapArea / minArea < 0.18) continue;
      ctx.metrics.overlaps += 1;
      ctx.issues.push({
        code: "text_overlap",
        severity: "error",
        nodeId: a.box.type === "text" ? a.box.id : b.box.id,
        message: `Sobreposição indevida entre "${nodeLabel(a.node)}" e "${nodeLabel(b.node)}"`,
        details: { first: a.box.id, second: b.box.id, overlapRatio: round(overlapArea / minArea) },
      });
    }
  }
}

function flattenResolved(box: ResolvedNodeBox): ResolvedNodeBox[] {
  const result: ResolvedNodeBox[] = [box];
  for (const child of box.children) result.push(...flattenResolved(child));
  return result;
}

export interface ScenePreparation {
  scene: SceneDocument;
  theme: SceneTheme;
  assets: SceneAssetMap;
  roots: ResolvedNodeBox[];
  audit: SceneAudit;
}

export async function prepareScene(sceneInput: unknown, options: {
  theme?: SceneTheme;
  assets?: SceneAssetMap;
  resolveImage?: SceneImageResolver;
} = {}): Promise<ScenePreparation> {
  const scene = normalizeScene(sceneInput, options.theme);
  const theme = resolveSceneTheme(scene, options.theme);
  let assets = options.assets ?? new Map<string, ResolvedSceneImage>();
  if (options.resolveImage && !options.assets) {
    assets = await resolveSceneAssets(scene, options.resolveImage);
  } else if (options.resolveImage) {
    const resolved = await resolveSceneAssets(scene, options.resolveImage);
    for (const [key, value] of resolved) assets.set(key, value);
  } else if (!options.assets) {
    // Inline assets (data URIs / dataBase64) are resolved without a filesystem resolver.
    for (const entry of collectImageSources(scene)) {
      const raw = typeof entry.source === "string"
        ? entry.source
        : entry.source.dataBase64
          ? (entry.source.dataBase64.startsWith("data:") ? entry.source.dataBase64 : `data:image/png;base64,${entry.source.dataBase64}`)
          : null;
      if (!raw) continue;
      const match = /^data:([^;]+);base64,(.*)$/s.exec(raw.trim());
      if (!match) continue;
      try {
        const buffer = Buffer.from(match[2]!, "base64");
        const meta = await sharp(buffer).metadata();
        if (!meta.width || !meta.height) continue;
        const contentType = meta.format === "jpeg" ? "image/jpeg" : meta.format === "webp" ? "image/webp" : "image/png";
        assets.set(entry.key, { dataUri: `data:${contentType};base64,${buffer.toString("base64")}`, width: meta.width, height: meta.height, source: "inline" });
      } catch {
        assets.set(entry.key, { dataUri: "", width: 0, height: 0, source: "invalid" });
      }
    }
  }
  const issues: LayoutIssue[] = [];
  const boxes: SceneAudit["boxes"] = [];
  const textContent: string[] = [];
  const ctx: LayoutContext = {
    theme,
    assets,
    issues,
    boxes,
    textContent,
    maxDepth: 0,
    metrics: { layers: 0, textBlocks: 0, images: 0, shapes: 0, fontSizeMin: null, fontSizeMax: null, textOverflows: 0, overlaps: 0, outOfBounds: 0, maxDepth: 0 },
    width: scene.width,
    height: scene.height,
  };
  const sortedLayers = scene.layers
    .map((node, index) => ({ node, index }))
    .sort((a, b) => ((a.node.z ?? 0) - (b.node.z ?? 0)) || (a.index - b.index))
    .map((entry) => entry.node);
  const roots: ResolvedNodeBox[] = [];
  for (const layer of sortedLayers) {
    if (layer.visible === false) continue;
    const resolved = await buildResolvedNode(layer, layer.x ?? 0, layer.y ?? 0, layer.width, layer.height, 0, 0, ctx, 1, null, scene.width);
    roots.push(resolved);
  }
  // Background image/node is resolved before overlap checks.
  const flat = roots.flatMap(flattenResolved);
  const overlapEntries = flat.map((box) => ({ node: box.node, box, bounds: nodeBounds(box) }));
  findOverlaps(overlapEntries, ctx);
  for (const box of flat) {
    if (box.type !== "text" || !box.text || box.text.lines.length === 0) continue;
    const backdrop = resolveBackdropForText(box, flat, scene, theme);
    if (!backdrop) continue;
    const ratio = contrastRatio(box.text.color, backdrop);
    if (ratio < 2.5) {
      ctx.issues.push({ code: "contrast_low", severity: "error", nodeId: box.id, message: `Contraste insuficiente do texto "${nodeLabel(box.node)}" (${ratio.toFixed(2)}:1)`, details: { foreground: box.text.color, background: backdrop, ratio: round(ratio) } });
    } else if (ratio < 4.5 && box.text.fontSize < 28) {
      ctx.issues.push({ code: "contrast_low", severity: "warning", nodeId: box.id, message: `Contraste abaixo de 4.5:1 em texto pequeno "${nodeLabel(box.node)}" (${ratio.toFixed(2)}:1)`, details: { foreground: box.text.color, background: backdrop, ratio: round(ratio) } });
    }
  }
  for (const node of scene.layers) {
    if (node.type === "text" && !node.text.trim() && node.visible !== false) {
      issues.push({ code: "empty_text", severity: "warning", nodeId: node.id, message: `Texto vazio na camada "${nodeLabel(node)}"` });
    }
  }
  // Image aspect ratio distortion check when fit=fill and both dimensions specified.
  for (const box of flat) {
    if (box.type !== "image" || !box.image) continue;
    const node = box.node as SceneImageNode;
    if (node.fit === "fill") {
      const asset = assets.get(node.id);
      if (asset && asset.width > 0 && asset.height > 0) {
        const expected = asset.width / asset.height;
        const actual = box.width / Math.max(1, box.height);
        if (Math.abs(actual - expected) / expected > 0.08) {
          issues.push({ code: "image_distortion", severity: "warning", nodeId: node.id, message: `Imagem "${nodeLabel(node)}" terá distorção de proporção (${(actual / expected).toFixed(2)}×)` });
        }
      }
    }
    if (box.image && !box.image.dataUri && !issues.some((issue) => issue.nodeId === box.id && issue.code === "missing_image")) {
      issues.push({ code: "missing_image", severity: "error", nodeId: box.id, message: `Imagem "${nodeLabel(box.node)}" sem conteúdo resolvido` });
    }
  }
  const critical = issues.filter((issue) => issue.severity === "error");
  const audit: SceneAudit = {
    ok: critical.length === 0,
    issues,
    metrics: ctx.metrics,
    boxes,
    textContent,
  };
  return { scene, theme, assets, roots, audit };
}

// ---------------------------------------------------------------------------
// SVG rendering
// ---------------------------------------------------------------------------

interface RenderDefs {
  defs: string[];
  counter: number;
  fontStackFor: (family: string | undefined, role?: string) => string;
}

function fillToSvg(fill: SceneFill | undefined, defs: RenderDefs, fallback = "none"): { value: string; opacity: number } {
  if (!fill) return { value: fallback, opacity: 1 };
  if (typeof fill === "string") return { value: fill, opacity: 1 };
  if (fill.type === "none") return { value: "none", opacity: 1 };
  if (fill.type === "solid") return { value: fill.color, opacity: fill.opacity ?? 1 };
  defs.counter += 1;
  const id = `grad-${defs.counter}`;
  if (fill.type === "linear-gradient") {
    const angle = ((fill.angle ?? 135) - 90) * Math.PI / 180;
    const x1 = 50 - Math.cos(angle) * 50;
    const y1 = 50 - Math.sin(angle) * 50;
    const x2 = 50 + Math.cos(angle) * 50;
    const y2 = 50 + Math.sin(angle) * 50;
    const stops = fill.stops.map((stop, index) => `<stop offset="${stop.offset !== undefined ? stop.offset : Math.round(index / Math.max(1, fill.stops.length - 1) * 100)}%" stop-color="${escapeXml(stop.color)}"${stop.opacity !== undefined ? ` stop-opacity="${stop.opacity}"` : ""}/>`).join("");
    defs.defs.push(`<linearGradient id="${id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stops}</linearGradient>`);
  } else {
    const stops = fill.stops.map((stop, index) => `<stop offset="${stop.offset !== undefined ? stop.offset : Math.round(index / Math.max(1, fill.stops.length - 1) * 100)}%" stop-color="${escapeXml(stop.color)}"${stop.opacity !== undefined ? ` stop-opacity="${stop.opacity}"` : ""}/>`).join("");
    defs.defs.push(`<radialGradient id="${id}" cx="50%" cy="45%" r="70%">${stops}</radialGradient>`);
  }
  return { value: `url(#${id})`, opacity: 1 };
}

function shadowFilter(shadow: SceneShadow, defs: RenderDefs): string | null {
  const blur = Math.max(0, shadow.blur ?? 12);
  if (blur === 0 && !shadow.x && !shadow.y) return null;
  defs.counter += 1;
  const id = `shadow-${defs.counter}`;
  const color = shadow.color ?? "#000000";
  const opacity = clamp(shadow.opacity ?? 0.25, 0, 1);
  const dx = shadow.x ?? 0;
  const dy = shadow.y ?? 8;
  defs.defs.push(`<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${round(blur / 2)}"/><feOffset dx="${dx}" dy="${dy}" result="offsetblur"/><feComponentTransfer><feFuncA type="linear" slope="${opacity}"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`);
  return `url(#${id})`;
}

function blurFilter(blur: number, defs: RenderDefs): string | null {
  if (!Number.isFinite(blur) || blur <= 0) return null;
  defs.counter += 1;
  const id = `blur-${defs.counter}`;
  defs.defs.push(`<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${round(blur)}"/></filter>`);
  return `url(#${id})`;
}

function clampFilterRadius(value: number, width: number, height: number): number {
  return clamp(value, 0, Math.min(width, height) / 2);
}

function shapePath(node: SceneShapeNode, width: number, height: number): string | null {
  const radius = clampFilterRadius(node.radius ?? 0, width, height);
  switch (node.shape) {
    case "rect":
      return shapeRectPath(0, 0, width, height, radius);
    case "pill":
      return shapeRectPath(0, 0, width, height, height / 2);
    case "ellipse":
      return `<ellipse cx="${width / 2}" cy="${height / 2}" rx="${width / 2}" ry="${height / 2}"`;
    case "line":
      return "__line__";
    case "triangle":
      return `<path d="M ${width / 2} 0 L ${width} ${height} L 0 ${height} Z"`;
    case "arch": {
      const r = Math.min(width / 2, height);
      return `<path d="M 0 ${height} L 0 ${r} A ${width / 2} ${r} 0 0 1 ${width} ${r} L ${width} ${height} Z"`;
    }
    default:
      return shapeRectPath(0, 0, width, height, radius);
  }
}

function shapeRectPath(x: number, y: number, w: number, h: number, r: number): string {
  if (r <= 0.01) return `<rect x="${x}" y="${y}" width="${w}" height="${h}"`;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${round(r)}" ry="${round(r)}"`;
}

function renderTextNodeSvg(box: ResolvedNodeBox, defs: RenderDefs): string {
  const node = box.node as SceneTextNode;
  const text = box.text!;
  const padding = Math.max(0, node.padding ?? 0);
  const innerW = Math.max(1, box.width - padding * 2);
  const totalTextHeight = text.lines.length * text.lineHeight;
  let startY = padding;
  if (text.verticalAlign === "middle") startY = padding + Math.max(0, (box.height - padding * 2 - totalTextHeight) / 2);
  else if (text.verticalAlign === "bottom") startY = Math.max(padding, box.height - padding - totalTextHeight);
  const x = text.align === "center" ? padding + innerW / 2 : text.align === "right" ? padding + innerW : padding;
  const anchor = text.align === "center" ? "middle" : text.align === "right" ? "end" : "start";
  const family = escapeXml(defs.fontStackFor(text.fontFamily, node.role));
  const lines = text.lines.map((line, index) => {
    const baseline = startY + text.ascent + index * text.lineHeight;
    return `<text x="${round(x)}" y="${round(baseline)}" text-anchor="${anchor}" font-family="${family}" font-size="${round(text.fontSize)}" font-weight="${text.fontWeight}"${text.letterSpacing ? ` letter-spacing="${round(text.letterSpacing)}"` : ""} fill="${escapeXml(text.color)}" xml:space="preserve">${escapeXml(line.text)}</text>`;
  }).join("");
  return lines;
}

function renderShapeSvg(box: ResolvedNodeBox, defs: RenderDefs, filterAttr: string, opacityAttr: string): string {
  const node = box.node as SceneShapeNode;
  const fill = fillToSvg(node.fill, defs, "none");
  const shadow = node.shadow ? shadowFilter(node.shadow, defs) : null;
  const blur = node.blur ? blurFilter(node.blur, defs) : null;
  const stroke = node.stroke ? ` stroke="${escapeXml(node.stroke)}" stroke-width="${node.strokeWidth ?? 1}"` : "";
  const dash = node.strokeDash && node.strokeDash.length > 0 ? ` stroke-dasharray="${node.strokeDash.join(" ")}"` : "";
  const fillOpacity = fill.opacity !== 1 ? ` fill-opacity="${fill.opacity}"` : "";
  const filter = shadow ?? blur ?? filterAttr;
  const filterValue = filter ? ` filter="${filter}"` : "";
  if (node.shape === "line") {
    return `<line x1="0" y1="${box.height / 2}" x2="${box.width}" y2="${box.height / 2}" stroke="${escapeXml(typeof node.fill === "string" ? node.fill : node.stroke ?? "#FFFFFF")}" stroke-width="${node.strokeWidth ?? 2}"${dash}${filterValue}${opacityAttr}/>`;
  }
  const shape = shapePath(node, box.width, box.height);
  if (shape === "__line__") return "";
  return `${shape} fill="${escapeXml(fill.value)}"${fillOpacity}${stroke}${dash}${filterValue}${opacityAttr}/>`;
}

function renderNodeSvg(box: ResolvedNodeBox, defs: RenderDefs, parentClip: string | null): string {
  const node = box.node;
  if (node.visible === false) return "";
  const transforms: string[] = [`translate(${round(box.localX)} ${round(box.localY)})`];
  const rotation = node.rotation ?? 0;
  const scaleX = node.scaleX ?? node.scale ?? 1;
  const scaleY = node.scaleY ?? node.scale ?? 1;
  if (rotation !== 0 || scaleX !== 1 || scaleY !== 1) {
    const cx = box.width / 2;
    const cy = box.height / 2;
    transforms.push(`translate(${round(cx)} ${round(cy)})`);
    if (rotation !== 0) transforms.push(`rotate(${round(rotation)})`);
    if (scaleX !== 1 || scaleY !== 1) transforms.push(`scale(${round(scaleX)} ${round(scaleY)})`);
    transforms.push(`translate(${round(-cx)} ${round(-cy)})`);
  }
  const opacity = clamp(node.opacity ?? 1, 0, 1);
  const opacityAttr = opacity !== 1 ? ` opacity="${round(opacity)}"` : "";
  const blendAttr = node.blendMode && node.blendMode !== "normal" ? ` style="mix-blend-mode:${node.blendMode}"` : "";
  let clipAttr = "";
  if (node.mask) {
    defs.counter += 1;
    const id = `mask-${defs.counter}`;
    const mx = node.mask.x ?? 0;
    const my = node.mask.y ?? 0;
    const mw = node.mask.width ?? box.width;
    const mh = node.mask.height ?? box.height;
    if (node.mask.type === "ellipse") {
      defs.defs.push(`<clipPath id="${id}"><ellipse cx="${round(mx + mw / 2)}" cy="${round(my + mh / 2)}" rx="${round(mw / 2)}" ry="${round(mh / 2)}"/></clipPath>`);
    } else {
      const r = clampFilterRadius(node.mask.radius ?? 0, mw, mh);
      defs.defs.push(`<clipPath id="${id}"><rect x="${round(mx)}" y="${round(my)}" width="${round(mw)}" height="${round(mh)}" rx="${round(r)}"/></clipPath>`);
    }
    clipAttr = ` clip-path="url(#${id})"`;
  }
  const outerClip = parentClip ? ` clip-path="url(#${parentClip})"` : "";
  const shadow = node.shadow ? shadowFilter(node.shadow, defs) : null;
  const blur = node.blur ? blurFilter(node.blur, defs) : null;
  const filterAttr = shadow ?? blur ?? "";
  let inner = "";
  if (box.type === "text") {
    inner = renderTextNodeSvg(box, defs);
  } else if (box.type === "shape") {
    inner = renderShapeSvg(box, defs, filterAttr, "");
  } else if (box.type === "vector") {
    const vector = node as SceneVectorNode;
    const fill = fillToSvg(vector.fill, defs, "none");
    const stroke = vector.stroke ? ` stroke="${escapeXml(vector.stroke)}" stroke-width="${vector.strokeWidth ?? 1}"` : "";
    const dash = vector.strokeDash && vector.strokeDash.length > 0 ? ` stroke-dasharray="${vector.strokeDash.join(" ")}"` : "";
    if (vector.path) {
      const [vw, vh] = vector.viewBox ?? [100, 100];
      inner = `<path d="${escapeXml(vector.path)}" transform="scale(${round(box.width / Math.max(1, vw))} ${round(box.height / Math.max(1, vh))})" fill="${escapeXml(fill.value)}"${fill.opacity !== 1 ? ` fill-opacity="${fill.opacity}"` : ""}${stroke}${dash}${filterAttr ? ` filter="${filterAttr}"` : ""}/>`;
    } else if (vector.svg) {
      // Inline SVG is sanitized and placed via nested <svg>.
      const svg = sanitizeInlineSvg(vector.svg);
      inner = `<svg x="0" y="0" width="${box.width}" height="${box.height}" viewBox="0 0 ${box.width} ${box.height}">${svg}</svg>`;
    }
  } else if (box.type === "image") {
    const imageNode = node as SceneImageNode;
    if (box.image) {
      const preserve = box.image.fit === "contain" ? "xMidYMid meet" : box.image.fit === "fill" ? "none" : "xMidYMid slice";
      let imgClip = "";
      if (box.image.radius > 0) {
        defs.counter += 1;
        const id = `imgclip-${defs.counter}`;
        defs.defs.push(`<clipPath id="${id}"><rect x="0" y="0" width="${box.width}" height="${box.height}" rx="${round(box.image.radius)}" ry="${round(box.image.radius)}"/></clipPath>`);
        imgClip = ` clip-path="url(#${id})"`;
      }
      const overlay = imageNode.overlay ? fillToSvg(imageNode.overlay, defs) : null;
      inner = `<g${imgClip}><image href="${box.image.dataUri}" x="0" y="0" width="${box.width}" height="${box.height}" preserveAspectRatio="${preserve}"${filterAttr ? ` filter="${filterAttr}"` : ""}/>${overlay ? `<rect x="0" y="0" width="${box.width}" height="${box.height}" fill="${escapeXml(overlay.value)}" opacity="${imageNode.overlayOpacity ?? overlay.opacity ?? 1}"/>` : ""}</g>${imageNode.stroke ? `<rect x="0.5" y="0.5" width="${box.width - 1}" height="${box.height - 1}" rx="${box.image.radius}" fill="none" stroke="${escapeXml(imageNode.stroke)}" stroke-width="${imageNode.strokeWidth ?? 1}"/>` : ""}`;
    }
  } else if (box.type === "group" || box.type === "frame") {
    const frame = node as SceneGroupNode;
    const parts: string[] = [];
    if (box.type === "frame" || frame.fill) {
      const fill = fillToSvg(frame.fill, defs, "none");
      const radius = clampFilterRadius(frame.radius ?? 0, box.width, box.height);
      const stroke = frame.stroke ? ` stroke="${escapeXml(frame.stroke)}" stroke-width="${frame.strokeWidth ?? 1}"` : "";
      if (fill.value !== "none" || stroke) {
        const rectTag = shapeRectPath(0, 0, box.width, box.height, radius);
        parts.push(`${rectTag} fill="${escapeXml(fill.value)}"${fill.opacity !== 1 ? ` fill-opacity="${fill.opacity}"` : ""}${stroke}${filterAttr ? ` filter="${filterAttr}"` : ""}/>`);
      }
    }
    let childClip: string | null = null;
    if (node.overflow === "hidden" || node.clip === true || box.type === "frame") {
      defs.counter += 1;
      childClip = `frameclip-${defs.counter}`;
      const radius = clampFilterRadius((node as SceneGroupNode).radius ?? 0, box.width, box.height);
      defs.defs.push(`<clipPath id="${childClip}">${shapeRectPath(0, 0, box.width, box.height, radius)}/></clipPath>`);
    }
    for (const child of box.children) {
      parts.push(renderNodeSvg(child, defs, childClip));
    }
    inner = parts.join("");
  }
  return `<g transform="${transforms.join(" ")}"${opacityAttr}${clipAttr}${blendAttr}${outerClip}>${inner}</g>`;
}

function sanitizeInlineSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href)\s*=\s*("(?:https?:|\/\/)[^"]*"|'(?:https?:|\/\/)[^']*')/gi, "");
}

export function renderSceneSvg(prep: ScenePreparation): string {
  const { scene, theme, assets, roots } = prep;
  const defs: RenderDefs = {
    defs: [],
    counter: 0,
    fontStackFor: (family, role) => {
      const fallback = role === "heading" || role === "cta" || role === "badge" || role === "eyebrow" ? theme.fonts.heading : theme.fonts.body;
      return fontStack(family || fallback);
    },
  };
  const background = fillToSvg(scene.background, defs, theme.palette.background);
  const bgParts: string[] = [];
  if (background.value !== "none") {
    bgParts.push(`<rect x="0" y="0" width="${scene.width}" height="${scene.height}" fill="${escapeXml(background.value)}"${background.opacity !== 1 ? ` fill-opacity="${background.opacity}"` : ""}/>`);
  }
  if (scene.backgroundImage) {
    const asset = assets.get("__background__");
    if (asset?.dataUri) {
      const preserve = scene.backgroundImageFit === "contain" ? "xMidYMid meet" : scene.backgroundImageFit === "fill" ? "none" : "xMidYMid slice";
      bgParts.push(`<image href="${asset.dataUri}" x="0" y="0" width="${scene.width}" height="${scene.height}" preserveAspectRatio="${preserve}"/>`);
    }
  }
  const nodes = roots.map((box) => renderNodeSvg(box, defs, null)).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">
  <defs>
    ${defs.defs.join("\n    ")}
  </defs>
  ${bgParts.join("\n  ")}
  ${nodes}
</svg>`;
}

export async function renderSceneToImage(prep: ScenePreparation, format: "png" | "jpeg" | "webp" | "svg", quality = 90): Promise<{
  buffer: Buffer;
  format: string;
  contentType: string;
  width: number;
  height: number;
  svg?: string;
}> {
  const svg = renderSceneSvg(prep);
  if (format === "svg") {
    return { buffer: Buffer.from(svg, "utf8"), format: "svg", contentType: "image/svg+xml", width: prep.scene.width, height: prep.scene.height, svg };
  }
  const png = renderSvgToPng(svg, { width: prep.scene.width, height: prep.scene.height, fontFamily: prep.theme.fonts.heading });
  if (format === "png") return { buffer: png, format: "png", contentType: "image/png", width: prep.scene.width, height: prep.scene.height, svg };
  if (format === "jpeg") {
    const buffer = await sharp(png).jpeg({ quality: clamp(Math.round(quality), 30, 100), mozjpeg: true }).toBuffer();
    return { buffer, format: "jpeg", contentType: "image/jpeg", width: prep.scene.width, height: prep.scene.height, svg };
  }
  const buffer = await sharp(png).webp({ quality: clamp(Math.round(quality), 30, 100) }).toBuffer();
  return { buffer, format: "webp", contentType: "image/webp", width: prep.scene.width, height: prep.scene.height, svg };
}

// ---------------------------------------------------------------------------
// Smart format adaptation
// ---------------------------------------------------------------------------

export const SCENE_ASPECT_PRESETS: Record<string, { width: number; height: number; label: string }> = {
  "1:1": { width: 1080, height: 1080, label: "Feed quadrado" },
  "4:5": { width: 1080, height: 1350, label: "Feed vertical" },
  "9:16": { width: 1080, height: 1920, label: "Story / Reels" },
  "16:9": { width: 1920, height: 1080, label: "Horizontal / YouTube" },
  "1.91:1": { width: 1200, height: 628, label: "Banner / link" },
  "3:4": { width: 1200, height: 1600, label: "Retrato editorial" },
};

function inferHorizontal(node: SceneNode, parentW: number): NonNullable<SceneConstraints["horizontal"]> {
  if (node.constraints?.horizontal) return node.constraints.horizontal;
  const x = node.x ?? 0;
  const w = node.width ?? 0;
  if (w > 0 && Math.abs(x) < 2 && Math.abs((x + w) - parentW) < 2) return "stretch";
  if (w > 0 && Math.abs((x + w / 2) - parentW / 2) < parentW * 0.04) return "center";
  if (w > 0 && Math.abs((x + w) - parentW) < parentW * 0.04) return "right";
  return "left";
}

function inferVertical(node: SceneNode, parentH: number): NonNullable<SceneConstraints["vertical"]> {
  if (node.constraints?.vertical) return node.constraints.vertical;
  const y = node.y ?? 0;
  const h = node.height ?? 0;
  if (h > 0 && Math.abs(y) < 2 && Math.abs((y + h) - parentH) < 2) return "stretch";
  if (h > 0 && Math.abs((y + h / 2) - parentH / 2) < parentH * 0.04) return "center";
  if (h > 0 && Math.abs((y + h) - parentH) < parentH * 0.04) return "bottom";
  return "top";
}

export function adaptSceneToFormat(sceneInput: SceneDocument, target: { width?: number; height?: number; aspect?: string }, options: { theme?: SceneTheme } = {}): {
  scene: SceneDocument;
  adaptation: { from: { width: number; height: number }; to: { width: number; height: number }; scale: { x: number; y: number; typography: number }; notes: string[] };
} {
  const scene = normalizeScene(sceneInput, options.theme);
  const preset = target.aspect ? SCENE_ASPECT_PRESETS[target.aspect] : undefined;
  const targetW = Math.round(target.width ?? preset?.width ?? scene.width);
  const targetH = Math.round(target.height ?? preset?.height ?? Math.round(targetW / (scene.width / scene.height)));
  if (targetW < 64 || targetH < 64 || targetW > 8192 || targetH > 8192) {
    throw new CreativeError("invalid_scene_dimensions", "Dimensões de destino inválidas (64–8192 px)");
  }
  const sx = targetW / scene.width;
  const sy = targetH / scene.height;
  const typographyScale = clamp(Math.round((Math.sqrt(sx * sy) * 0.6 + Math.min(sx, sy) * 0.4) * 100) / 100, 0.62, 1.32);
  const notes: string[] = [];
  const adaptNodes = (nodes: SceneNode[], oldW: number, oldH: number, newW: number, newH: number, depth: number): SceneNode[] => {
    const localSx = newW / oldW;
    const localSy = newH / oldH;
    const localType = clamp(Math.sqrt(localSx * localSy) * 0.6 + Math.min(localSx, localSy) * 0.4, 0.62, 1.32);
    return nodes.map((node) => {
      const cloned = JSON.parse(JSON.stringify(node)) as SceneNode;
      if (cloned.type === "group" || cloned.type === "frame") {
        const layoutType = cloned.layout?.type ?? "free";
        const oldGroupW = cloned.width ?? oldW;
        const oldGroupH = cloned.height ?? oldH;
        const horizontal = inferHorizontal(cloned, oldW);
        const vertical = inferVertical(cloned, oldH);
        let newGroupW = cloned.width !== undefined ? Math.round(cloned.width * localSx) : normalizedDimension(oldGroupW, localSx, newW);
        let newGroupH = cloned.height !== undefined ? Math.round(cloned.height * localSy) : undefined;
        if (horizontal === "stretch") newGroupW = Math.max(1, Math.round(newW - ((cloned.x ?? 0) * localSx)));
        if (cloned.width === undefined && layoutType === "stack") newGroupW = newW;
        const newX = horizontal === "center" ? Math.round((newW - newGroupW) / 2)
          : horizontal === "right" ? Math.round(newW - newGroupW - (cloned.constraints?.marginRight ?? 0))
            : Math.round((cloned.x ?? 0) * localSx);
        const newY = vertical === "center" && newGroupH !== undefined ? Math.round((newH - newGroupH) / 2)
          : vertical === "bottom" && newGroupH !== undefined ? Math.round(newH - newGroupH - (cloned.constraints?.marginBottom ?? 0))
            : Math.round((cloned.y ?? 0) * localSy);
        cloned.x = newX;
        cloned.y = newY;
        if (cloned.width !== undefined || layoutType === "stack") cloned.width = newGroupW;
        if (cloned.height !== undefined) {
          // Stack groups without their own fill can grow/shrink to fit reflowed
          // text instead of clipping children when the target canvas is shorter.
          cloned.height = cloned.type === "group" && layoutType === "stack"
            ? undefined
            : Math.round(cloned.height * localSy);
        }
        const childOldW = oldGroupW;
        const childOldH = oldGroupH;
        const childNewW = cloned.width ?? newGroupW;
        const childNewH = cloned.height ?? oldGroupH * localSy;
        cloned.children = adaptNodes(cloned.children, childOldW, childOldH, childNewW, childNewH, depth + 1);
        if (cloned.padding !== undefined) {
          if (typeof cloned.padding === "number") cloned.padding = Math.round(cloned.padding * localType);
          else cloned.padding = cloned.padding.map((v) => Math.round(v * localType)) as [number, number, number, number];
        }
        return cloned;
      }
      const horizontal = inferHorizontal(cloned, oldW);
      const vertical = inferVertical(cloned, oldH);
      const oldWNode = cloned.width ?? 0;
      const oldHNode = cloned.height ?? 0;
      if (cloned.type === "text") {
        if (cloned.width !== undefined) cloned.width = horizontal === "stretch" ? Math.max(1, Math.round(newW - ((cloned.x ?? 0) * localSx))) : Math.round(cloned.width * localSx);
        if (cloned.height !== undefined) cloned.height = Math.round(cloned.height * localSy);
        if (cloned.fontSize !== undefined) cloned.fontSize = Math.max(cloned.minFontSize ?? 10, Math.round(cloned.fontSize * localType * 10) / 10);
        else cloned.fontSize = undefined; // resolve from role on layout using new canvas size; scene theme preserved
        if (cloned.letterSpacing !== undefined) cloned.letterSpacing = Math.round(cloned.letterSpacing * localType * 100) / 100;
        if (cloned.padding !== undefined) cloned.padding = Math.round(cloned.padding * localType);
        if (cloned.autoFit === undefined) cloned.autoFit = true;
        cloned.maxLines = Math.max(1, (cloned.maxLines ?? 4) + (newH / newW > oldH / oldW ? 1 : 0));
      } else if (cloned.type === "image" || cloned.type === "shape" || cloned.type === "vector") {
        if (cloned.width !== undefined) {
          cloned.width = horizontal === "stretch"
            ? Math.max(1, Math.round(newW - (cloned.constraints?.marginLeft ?? 0) * localSx - (cloned.constraints?.marginRight ?? 0) * localSx))
            : Math.round(cloned.width * localSx);
        }
        if (cloned.height !== undefined) {
          cloned.height = vertical === "stretch"
            ? Math.max(1, Math.round(newH - (cloned.constraints?.marginTop ?? 0) * localSy - (cloned.constraints?.marginBottom ?? 0) * localSy))
            : Math.round(cloned.height * localSy);
        }
        if (cloned.rotation !== undefined) cloned.rotation = cloned.rotation;
        if (cloned.type === "shape" && cloned.shape === "line" && cloned.width !== undefined) cloned.width = Math.max(1, Math.round(cloned.width * localSx));
      }
      const newWNode = cloned.width ?? oldWNode * localSx;
      const newHNode = cloned.height ?? oldHNode * localSy;
      if (horizontal === "center") cloned.x = Math.round((newW - newWNode) / 2);
      else if (horizontal === "right") cloned.x = Math.round(newW - newWNode - (cloned.constraints?.marginRight ?? 0));
      else cloned.x = Math.round((cloned.x ?? 0) * localSx);
      if (vertical === "center" && (cloned.height !== undefined || oldHNode > 0)) cloned.y = Math.round((newH - newHNode) / 2);
      else if (vertical === "bottom" && (cloned.height !== undefined || oldHNode > 0)) cloned.y = Math.round(newH - newHNode - (cloned.constraints?.marginBottom ?? 0));
      else cloned.y = Math.round((cloned.y ?? 0) * localSy);
      if (cloned.type === "image" && cloned.radius !== undefined) cloned.radius = Math.round(cloned.radius * Math.min(localSx, localSy));
      if (cloned.type === "shape" && cloned.radius !== undefined) cloned.radius = Math.round(cloned.radius * Math.min(localSx, localSy));
      const clonedRecord = cloned as unknown as Record<string, unknown>;
      if (typeof clonedRecord.strokeWidth === "number") clonedRecord.strokeWidth = Math.max(1, Math.round(clonedRecord.strokeWidth * localType));
      if (cloned.shadow) cloned.shadow = { ...cloned.shadow, x: (cloned.shadow.x ?? 0) * localType, y: (cloned.shadow.y ?? 0) * localType, blur: (cloned.shadow.blur ?? 0) * localType };
      if (cloned.blur !== undefined) cloned.blur = cloned.blur * localType;
      return cloned;
    });
  };
  const oldW = scene.width;
  const oldH = scene.height;
  const layers = adaptNodes(scene.layers, oldW, oldH, targetW, targetH, 0);
  notes.push(`Formato ${oldW}×${oldH} → ${targetW}×${targetH}; tipografia escalada ${typographyScale}× e caixas reflowadas com autoFit.`);
  if (targetW < oldW || targetH < oldH) notes.push("Dimensão reduzida: textos usam autoFit para evitar overflow.");
  const adapted: SceneDocument = {
    ...scene,
    width: targetW,
    height: targetH,
    layers,
    metadata: { ...(scene.metadata ?? {}), adaptedFrom: { width: oldW, height: oldH }, adaptation: { scaleX: round(sx), scaleY: round(sy), typography: typographyScale } },
  };
  // Preserve background geometry; explicit background is already full-canvas.
  return {
    scene: adapted,
    adaptation: { from: { width: oldW, height: oldH }, to: { width: targetW, height: targetH }, scale: { x: round(sx), y: round(sy), typography: typographyScale }, notes },
  };
}

function normalizedDimension(value: number, scale: number, max: number): number {
  return Math.max(1, Math.min(max, Math.round(value * scale)));
}

export async function measureSceneText(text: string, style: { fontFamily?: string; fontSize: number; fontWeight?: number; lineHeight?: number; letterSpacing?: number }, maxWidth: number, options?: { maxLines?: number; balance?: boolean }): Promise<{ width: number; height: number; lines: MeasuredTextLine[]; fontSize: number }> {
  const measured = await wrapText(text, style, maxWidth, { maxLines: options?.maxLines, balance: options?.balance ?? false });
  return { width: measured.width, height: measured.height, lines: measured.lines, fontSize: measured.fontSize };
}

export async function prepareAndRenderScene(sceneInput: unknown, options: {
  format?: "png" | "jpeg" | "webp" | "svg";
  quality?: number;
  theme?: SceneTheme;
  resolveImage?: SceneImageResolver;
  assets?: SceneAssetMap;
} = {}): Promise<{ prep: ScenePreparation; image: Awaited<ReturnType<typeof renderSceneToImage>>; svg: string }> {
  const prep = await prepareScene(sceneInput, { theme: options.theme, resolveImage: options.resolveImage, assets: options.assets });
  const format = options.format ?? "png";
  const image = await renderSceneToImage(prep, format, options.quality ?? 90);
  return { prep, image, svg: renderSceneSvg(prep) };
}

export function auditSceneToJson(audit: SceneAudit): JsonObject {
  return audit as unknown as JsonObject;
}

