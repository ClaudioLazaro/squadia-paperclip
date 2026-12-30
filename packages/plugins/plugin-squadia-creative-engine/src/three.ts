import { createHash } from "node:crypto";
import { CreativeError } from "./errors.js";
import { strToU8, zipSync } from "fflate";
import type { BrandKit } from "./types.js";

export const THREE_SCENE_SCHEMA = "squadia.3d.scene.v1";
export const THREE_VALIDATION_SCHEMA = "squadia.3d.validation.v1";
export const THREE_RUNTIME_GLOBAL = "SquadiaThree";
export const THREE_RUNTIME_VERSION = "0.188.0";
export const THREE_RUNTIME_FILE = "squadia-three-runtime.min.js";
export const THREE_RUNTIME_ASSET = "assets/vendor/three/squadia-three-runtime.min.js";
export const THREE_GSAP_ASSET = "assets/vendor/gsap.min.js";
export const THREE_TEMPLATES = ["logo", "product", "commercial", "packaging", "environment", "data", "abstract", "custom"] as const;
export const THREE_LIGHTING_PRESETS = ["studio", "product", "cinematic", "soft", "dramatic", "rim", "neon", "outdoor", "golden"] as const;
export const THREE_EFFECT_PRESETS = ["clean", "product", "cinematic", "film", "neon", "soft", "none"] as const;

export const THREE_INTEROP_LIMITATIONS = [
  "GLB/glTF é o formato de troca entre Blender e Three.js: geometria, UVs, texturas PBR básicas, câmeras e animações por clipes são preservadas.",
  "Perde-se na ida Blender → glTF → Three.js: modificadores procedurais, nós de shader proprietários, simulações (física/fluidos/partículas), luzes de área complexas, materiais específicos do Cycles/EEVEE e câmeras com lentes físicas avançadas.",
  "Perde-se na ida Three.js → GLB: shaders GLSL autorais, pós-processamento (bloom/DOF/vinheta/grão), environment map procedural/HDRI não embutido, animações de materiais/luzes/efeitos, partículas instanciadas via Points e overlays HTML/CSS/GSAP.",
  "GLBs comprimidos com Draco/KTX2 exigem decoders locais (WASM) e política de CSP compatível; o caminho padrão local-first usa GLB não comprimido e texturas PNG/JPEG/WebP.",
  "Fontes e overlays 2D pertencem à composição HyperFrames (HTML/CSS/GSAP); o GLB exportado contém apenas a cena 3D.",
];

export const THREE_SECURITY_LIMITS = {
  maxObjects: 240,
  maxMaterials: 120,
  maxLights: 40,
  maxEffects: 32,
  maxAnimations: 240,
  maxKeyframesPerTrack: 240,
  maxAssets: 96,
  maxOverlayElements: 24,
  maxShaderChars: 24_000,
  maxTextureSize: 8192,
  maxDurationSeconds: 120,
} as const;

export interface ThreeAssetRef {
  assetId?: string;
  path: string;
  filename?: string;
  contentType?: string;
  role?: string;
  sha256?: string;
  width?: number;
  height?: number;
}

export interface ThreeLabelSpec {
  width?: number;
  height?: number;
  background?: string;
  gradientTo?: string;
  accent?: string;
  textColor?: string;
  logoAsset?: string;
  title?: string;
  subtitle?: string;
  footer?: string;
  titleScale?: number;
  subtitleScale?: number;
  accentBand?: boolean;
  border?: boolean;
}

export interface ThreeMaterialSpec {
  id: string;
  type: string;
  color?: string;
  accent?: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  transmission?: number;
  thickness?: number;
  ior?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenColor?: string;
  iridescence?: number;
  opacity?: number;
  transparent?: boolean;
  flatShading?: boolean;
  wireframe?: boolean;
  side?: string;
  envMapIntensity?: number;
  map?: string;
  normalMap?: string;
  roughnessMap?: string;
  metalnessMap?: string;
  emissiveMap?: string;
  alphaMap?: string;
  aoMap?: string;
  mapRepeat?: [number, number];
  label?: ThreeLabelSpec;
  vertexShader?: string;
  fragmentShader?: string;
  uniforms?: Record<string, unknown>;
  toneMapped?: boolean;
}

export interface ThreeObjectSpec {
  id: string;
  name?: string;
  type: string;
  parentId?: string;
  geometry?: { type: string; params?: Record<string, unknown> };
  materialId?: string;
  materialOverride?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  visible?: boolean;
  instances?: Record<string, unknown>;
  lod?: Record<string, unknown>;
  src?: string;
  params?: Record<string, unknown>;
  color?: string;
  accent?: string;
  text?: string;
  width?: number;
  height?: number;
  opacity?: number;
  background?: string;
}

export interface ThreeLightSpec {
  id: string;
  name?: string;
  type: string;
  color?: string;
  intensity?: number;
  position?: [number, number, number];
  target?: [number, number, number];
  angle?: number;
  penumbra?: number;
  distance?: number;
  decay?: number;
  groundColor?: string;
  skyColor?: string;
  castShadow?: boolean;
  shadowMapSize?: number;
  shadowBias?: number;
  shadowFar?: number;
  shadowRadiusBounds?: number;
}

export interface ThreeEffectSpec {
  id: string;
  type: string;
  enabled?: boolean;
  strength?: number;
  radius?: number;
  threshold?: number;
  focus?: number;
  aperture?: number;
  maxBlur?: number;
  maxblur?: number;
  darkness?: number;
  smoothness?: number;
  intensity?: number;
  seed?: number;
  amount?: number;
  contrast?: number;
  saturation?: number;
  brightness?: number;
  temperature?: number;
}

export interface ThreeAnimationKeyframe {
  time: number;
  value: unknown;
  easing?: string;
  [key: string]: unknown;
}

export interface ThreeAnimationSpec {
  id: string;
  targetType: string;
  targetId: string;
  property?: string;
  duration?: number;
  keyframes: ThreeAnimationKeyframe[];
}

export interface ThreeOverlayElement {
  id: string;
  role: string;
  text: string;
  start: number;
  duration: number;
  position?: string;
}

export interface ThreeSceneEnvironment {
  type: string;
  background?: string;
  skyColor?: string;
  groundColor?: string;
  intensity?: number;
  asset?: string;
  fog?: { color?: string; near?: number; far?: number } | null;
}

export interface ThreeSceneDocument {
  schema: typeof THREE_SCENE_SCHEMA;
  name: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  seed: number;
  template: string;
  style?: string | null;
  motion?: string | null;
  palette: Record<string, string>;
  background: string;
  environment: ThreeSceneEnvironment;
  render: {
    antialias: boolean;
    toneMapping: string;
    exposure: number;
    shadows: boolean | string;
    powerPreference?: string;
    pixelRatio?: number;
  };
  materials: Record<string, ThreeMaterialSpec>;
  objects: ThreeObjectSpec[];
  lights: ThreeLightSpec[];
  camera: { fov: number; position: [number, number, number]; target: [number, number, number]; near?: number; far?: number };
  effects: ThreeEffectSpec[];
  animations: ThreeAnimationSpec[];
  overlay: ThreeOverlayElement[];
  assets: ThreeAssetRef[];
  provenance: Record<string, unknown>;
  sourceHash?: string | null;
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : fallback;
}
function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function round2(n: number): number { return Math.round(n * 100) / 100; }
function round3(n: number): number { return Math.round(n * 1000) / 1000; }
function slug(value: string, fallback = "item"): string {
  const out = String(value ?? "").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 64);
  return out || fallback;
}
function normalizeHex(value: unknown, fallback = "#0b1020"): string {
  const raw = String(value ?? "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  const named: Record<string, string> = {
    preto: "#0b0d12", black: "#0b0d12", branco: "#ffffff", white: "#ffffff",
    dourado: "#d4af37", gold: "#d4af37", champagne: "#d8c3a5", prateado: "#c0c5ce", silver: "#c0c5ce",
    grafite: "#252a34", graphite: "#252a34", cobre: "#b87333", copper: "#b87333",
    vermelho: "#e11d48", red: "#e11d48", azul: "#2563eb", blue: "#2563eb", verde: "#10b981", green: "#10b981",
    roxo: "#7c3aed", purple: "#7c3aed", rosa: "#ec4899", pink: "#ec4899", laranja: "#f97316", orange: "#f97316",
    amarelo: "#eab308", yellow: "#eab308", bege: "#e7d7c1", creme: "#f2e8da", cream: "#f2e8da",
  };
  const key = raw.toLowerCase();
  return named[key] ?? fallback;
}
function hexToRgb(hex: string): [number, number, number] {
  const c = normalizeHex(hex, "#000000");
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}
function mixHex(a: string, b: string, amount: number): string {
  const [r1, g1, b1] = hexToRgb(a); const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * amount, g1 + (g2 - g1) * amount, b1 + (b2 - b1) * amount);
}
function lightenHex(hex: string, amount: number): string { return mixHex(hex, "#ffffff", amount); }
function darkenHex(hex: string, amount: number): string { return mixHex(hex, "#000000", amount); }
function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a); const l2 = luminance(b);
  const hi = Math.max(l1, l2); const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function readableOn(background: string, candidates: string[], fallback = "#ffffff"): string {
  let best = fallback; let bestRatio = 0;
  for (const c of candidates) {
    const ratio = contrastRatio(background, normalizeHex(c, fallback));
    if (ratio > bestRatio) { best = normalizeHex(c, fallback); bestRatio = ratio; }
  }
  return bestRatio >= 3 ? best : contrastRatio(background, "#ffffff") >= contrastRatio(background, "#0b1020") ? "#ffffff" : "#0b1020";
}
function escHtml(value: string): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function escTextLines(value: string): string {
  return String(value ?? "").split(/\r?\n/).map((line) => escHtml(line)).join("<br />");
}
function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
export function hashThreeScene(doc: ThreeSceneDocument | Record<string, unknown>): string {
  const clone = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
  // Deterministic content hash: volatile timestamps and the hash itself are excluded.
  delete clone.sourceHash;
  delete clone.createdAt;
  delete clone.updatedAt;
  return createHash("sha256").update(JSON.stringify(clone)).digest("hex");
}
export function sanitizeThreeAssetPath(value: unknown, fallback = "assets/media/asset"): string {
  const raw = String(value ?? "").replace(/\\/g, "/").trim();
  if (!raw) return fallback;
  const clean = raw.replace(/^\/+/, "");
  if (!clean.startsWith("assets/") || clean.includes("..") || clean.includes("\0") || /^[a-z][a-z0-9+.-]*:/i.test(clean)) {
    throw new CreativeError("three_unsafe_asset_path", `Caminho de ativo inválido para a cena 3D: ${raw}. Use um caminho relativo começando em assets/ (sem .., sem URL remota).`);
  }
  return clean;
}
function normalizeVec3(value: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  return [round3(num(value[0], fallback[0])), round3(num(value[1], fallback[1])), round3(num(value[2], fallback[2]))];
}
const EASINGS = new Set(["linear", "easeIn", "easeOut", "easeInOut", "backOut", "sine"]);

// Deterministic generator PRNG (same algorithm as the browser runtime).
function prng(seed: number): () => number {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function resolveThreePalette(brand: BrandKit | null, overrides: Record<string, unknown> = {}): Record<string, string> {
  const base: Record<string, string> = {
    primary: "#5C94F2", secondary: "#59E4EA", accent: "#E8C477", background: "#0B101C", surface: "#141D2D", text: "#F4F7FC", muted: "#A9B6CA",
  };
  if (brand?.palette) {
    for (const key of ["primary", "secondary", "accent", "background", "surface", "text", "muted"] as const) {
      if (typeof brand.palette[key] === "string") base[key] = normalizeHex(brand.palette[key], base[key]);
    }
  }
  for (const key of ["primary", "secondary", "accent", "background", "surface", "text", "muted"]) {
    if (typeof overrides[key] === "string") base[key] = normalizeHex(overrides[key], base[key]);
  }
  if (contrastRatio(base.background, base.text) < 4.5) base.text = readableOn(base.background, [base.text, "#F4F7FC", "#0B101C"], "#ffffff");
  return base;
}

// ---------------------------------------------------------------------------
// Normalization & security
// ---------------------------------------------------------------------------

function normalizeMaterial(input: unknown, fallbackId: string): ThreeMaterialSpec {
  const m = rec(input);
  const id = slug(str(m.id, fallbackId), fallbackId);
  const type = ["physical", "standard", "basic", "shader"].includes(str(m.type).toLowerCase()) ? str(m.type).toLowerCase() : "physical";
  const out: ThreeMaterialSpec = { id, type };
  if (m.color !== undefined) out.color = normalizeHex(m.color, "#cccccc");
  if (m.accent !== undefined) out.accent = normalizeHex(m.accent, "#00cec9");
  for (const key of ["metalness", "roughness", "emissiveIntensity", "transmission", "ior", "clearcoat", "clearcoatRoughness", "sheen", "iridescence", "opacity", "envMapIntensity"]) {
    if (m[key] !== undefined) out[key as keyof ThreeMaterialSpec] = clampNum(m[key], 0, key === "ior" ? 2.333 : 400, key === "ior" ? 1.5 : key === "opacity" ? 1 : 1) as never;
  }
  if (m.emissive !== undefined) out.emissive = normalizeHex(m.emissive, "#000000");
  if (m.thickness !== undefined) out.thickness = clampNum(m.thickness, 0, 100, 0);
  if (m.sheenColor !== undefined) out.sheenColor = normalizeHex(m.sheenColor, "#ffffff");
  if (m.transparent === true) out.transparent = true;
  if (m.flatShading === true) out.flatShading = true;
  if (m.wireframe === true) out.wireframe = true;
  if (m.toneMapped === false) out.toneMapped = false;
  if (m.side !== undefined) out.side = ["front", "back", "double"].includes(str(m.side)) ? str(m.side) : "front";
  for (const mapKey of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap"] as const) {
    if (typeof m[mapKey] === "string" && m[mapKey]) out[mapKey] = sanitizeThreeAssetPath(m[mapKey]);
  }
  if (Array.isArray(m.mapRepeat) && m.mapRepeat.length >= 2) out.mapRepeat = [clampNum(m.mapRepeat[0], 0.01, 64, 1), clampNum(m.mapRepeat[1], 0.01, 64, 1)];
  if (m.label && typeof m.label === "object") {
    const l = rec(m.label);
    const label: ThreeLabelSpec = {
      width: clampNum(l.width, 64, 4096, 1024),
      height: clampNum(l.height, 64, 4096, 1024),
      background: normalizeHex(l.background, "#111827"),
      gradientTo: normalizeHex(l.gradientTo ?? l.background, "#111827"),
      accent: normalizeHex(l.accent, "#e8c477"),
      textColor: normalizeHex(l.textColor, "#ffffff"),
      title: str(l.title).slice(0, 240),
      subtitle: str(l.subtitle).slice(0, 240),
      footer: str(l.footer).slice(0, 240),
      titleScale: clampNum(l.titleScale, 0.04, 0.3, 0.115),
      subtitleScale: clampNum(l.subtitleScale, 0.02, 0.18, 0.052),
      accentBand: l.accentBand !== false,
      border: l.border !== false,
    };
    if (typeof l.logoAsset === "string" && l.logoAsset) label.logoAsset = sanitizeThreeAssetPath(l.logoAsset);
    out.label = label;
  }
  if (type === "shader") {
    out.vertexShader = str(m.vertexShader).slice(0, THREE_SECURITY_LIMITS.maxShaderChars);
    out.fragmentShader = str(m.fragmentShader).slice(0, THREE_SECURITY_LIMITS.maxShaderChars);
    if (m.uniforms && typeof m.uniforms === "object" && !Array.isArray(m.uniforms)) {
      const uniforms: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(rec(m.uniforms))) {
        if (typeof value === "number" || typeof value === "boolean") uniforms[key] = value;
        else if (typeof value === "string") uniforms[key] = normalizeHex(value, value);
        else if (Array.isArray(value) && value.length === 3) uniforms[key] = normalizeVec3(value, [0, 0, 0]);
      }
      out.uniforms = uniforms;
    }
  }
  return out;
}

function normalizeObject(input: unknown, fallbackId: string): ThreeObjectSpec {
  const o = rec(input);
  const id = slug(str(o.id || o.name, fallbackId), fallbackId);
  const allowedTypes = ["group", "model", "points", "particles", "text", "box", "roundedbox", "sphere", "cylinder", "cone", "torus", "torusknot", "plane", "circle", "ring", "capsule", "dodecahedron", "icosahedron", "octahedron", "tetrahedron", "lathe"];
  const rawType = str(o.type, "box").toLowerCase();
  const type = allowedTypes.includes(rawType) ? rawType : "box";
  const out: ThreeObjectSpec = { id, type };
  if (o.name !== undefined) out.name = str(o.name).slice(0, 120);
  if (typeof o.parentId === "string" && o.parentId) out.parentId = slug(o.parentId, o.parentId);
  if (o.geometry && typeof o.geometry === "object") {
    const g = rec(o.geometry);
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rec(g.params))) {
      if (typeof value === "number" || typeof value === "boolean") params[key] = value;
      else if (Array.isArray(value)) params[key] = value.map((v) => num(v)).slice(0, 64);
    }
    out.geometry = { type: str(g.type, type === "group" || type === "model" || type === "particles" || type === "text" ? "box" : type), params: params as never };
  } else if (type !== "group" && type !== "model" && type !== "particles" && type !== "points" && type !== "text") {
    out.geometry = { type, params: {} };
  }
  if (typeof o.materialId === "string" && o.materialId) out.materialId = slug(o.materialId, o.materialId);
  if (typeof o.material === "string" && o.material) out.materialId = slug(o.material, o.material);
  if (typeof o.materialOverride === "string" && o.materialOverride) out.materialOverride = slug(o.materialOverride, o.materialOverride);
  if (o.position !== undefined) out.position = normalizeVec3(o.position, [0, 0, 0]);
  if (o.rotation !== undefined) out.rotation = normalizeVec3(o.rotation, [0, 0, 0]);
  if (typeof o.scale === "number") out.scale = clampNum(o.scale, 0.001, 500, 1);
  else if (o.scale !== undefined) out.scale = normalizeVec3(o.scale, [1, 1, 1]);
  if (o.castShadow === false) out.castShadow = false;
  if (o.receiveShadow === false) out.receiveShadow = false;
  if (o.visible === false) out.visible = false;
  if (o.instances && typeof o.instances === "object") {
    const inst = rec(o.instances);
    const clean: Record<string, unknown> = {};
    for (const key of ["count", "radius", "spacing", "y", "height", "spread", "seed", "rotationX", "rotationY", "jitterRotation", "jitterScale"]) {
      if (inst[key] !== undefined) clean[key] = num(inst[key], 0);
    }
    if (inst.mode !== undefined) clean.mode = str(inst.mode, "ring").slice(0, 24);
    if (Array.isArray(inst.offsets)) clean.offsets = inst.offsets;
    out.instances = clean;
  }
  if (o.lod && typeof o.lod === "object") {
    const lod = rec(o.lod);
    const distances = arr(lod.distances).map((d) => clampNum(d, 0.1, 500, 12)).slice(0, 6);
    if (distances.length > 0) out.lod = { distances };
  }
  if (type === "model") {
    if (typeof o.src === "string" && o.src) out.src = sanitizeThreeAssetPath(o.src);
    else if (typeof o.path === "string" && o.path) out.src = sanitizeThreeAssetPath(o.path);
  }
  if (type === "text") {
    out.text = str(o.text ?? rec(o.params).text).slice(0, 160);
    out.width = clampNum(o.width, 0.1, 40, 2.4);
    out.height = clampNum(o.height, 0.1, 40, 1.2);
    if (o.color) out.color = normalizeHex(o.color, "#ffffff");
    if (o.accent) out.accent = normalizeHex(o.accent, "#ffffff");
    if (o.background) out.background = normalizeHex(o.background, "#00000000");
    if (o.opacity !== undefined) out.opacity = clampNum(o.opacity, 0, 1, 1);
  }
  if ((type === "particles" || type === "points") && o.params && typeof o.params === "object") {
    const p = rec(o.params);
    const clean: Record<string, unknown> = {};
    for (const key of ["count", "radius", "size", "seed", "opacity"]) if (p[key] !== undefined) clean[key] = num(p[key], 0);
    if (p.color) clean.color = normalizeHex(p.color, "#a5b4fc");
    if (p.accent) clean.accent = normalizeHex(p.accent, "#22d3ee");
    if (p.shape) clean.shape = str(p.shape, "sphere").slice(0, 24);
    if (p.blending) clean.blending = str(p.blending, "normal").slice(0, 16);
    out.params = clean;
  }
  return out;
}

function normalizeLight(input: unknown, fallbackId: string): ThreeLightSpec {
  const l = rec(input);
  const id = slug(str(l.id || l.name, fallbackId), fallbackId);
  const type = ["ambient", "hemisphere", "point", "spot", "directional"].includes(str(l.type).toLowerCase()) ? str(l.type).toLowerCase() : "directional";
  const out: ThreeLightSpec = { id, type };
  if (l.name !== undefined) out.name = str(l.name).slice(0, 120);
  if (l.color !== undefined) out.color = normalizeHex(l.color, "#ffffff");
  if (l.groundColor !== undefined) out.groundColor = normalizeHex(l.groundColor, "#2b1d10");
  if (l.skyColor !== undefined) out.skyColor = normalizeHex(l.skyColor, "#bfd8ff");
  if (l.intensity !== undefined) out.intensity = clampNum(l.intensity, 0, 100, 1);
  if (l.position !== undefined) out.position = normalizeVec3(l.position, [3, 4, 3]);
  if (l.target !== undefined) out.target = normalizeVec3(l.target, [0, 0.8, 0]);
  if (l.angle !== undefined) out.angle = clampNum(l.angle, 1, 89, 45);
  if (l.penumbra !== undefined) out.penumbra = clampNum(l.penumbra, 0, 1, 0.35);
  if (l.distance !== undefined) out.distance = clampNum(l.distance, 0, 500, 0);
  if (l.decay !== undefined) out.decay = clampNum(l.decay, 0, 8, 2);
  if (l.castShadow === false) out.castShadow = false;
  if (l.castShadow === true) out.castShadow = true;
  if (l.shadowMapSize !== undefined) out.shadowMapSize = clampNum(l.shadowMapSize, 256, 4096, 1024);
  if (l.shadowBias !== undefined) out.shadowBias = clampNum(l.shadowBias, -0.02, 0.02, -0.0004);
  if (l.shadowFar !== undefined) out.shadowFar = clampNum(l.shadowFar, 1, 200, 40);
  if (l.shadowRadiusBounds !== undefined) out.shadowRadiusBounds = clampNum(l.shadowRadiusBounds, 0.5, 60, 6);
  return out;
}

function normalizeEffect(input: unknown, fallbackId: string): ThreeEffectSpec | null {
  const e = rec(input);
  const rawType = str(e.type).toLowerCase();
  const typeMap: Record<string, string> = {
    bloom: "bloom", glow: "bloom", dof: "dof", bokeh: "dof", vignette: "vignette", grain: "grain", filmgrain: "grain",
    chromatic: "chromatic", chromaticaberration: "chromatic", grade: "grade", colorGrade: "grade", color: "grade",
  };
  const type = typeMap[rawType];
  if (!type) return null;
  const out: ThreeEffectSpec = { id: slug(str(e.id, fallbackId), fallbackId), type };
  if (e.enabled === false) out.enabled = false;
  const numericKeys = ["strength", "radius", "threshold", "focus", "aperture", "maxBlur", "darkness", "smoothness", "intensity", "seed", "amount", "contrast", "saturation", "brightness", "temperature"];
  for (const key of numericKeys) {
    if (e[key] !== undefined) {
      const limits: Record<string, [number, number]> = {
        strength: [0, 4], radius: [0, 2], threshold: [0, 2], focus: [0.1, 100], aperture: [0, 0.01], maxBlur: [0, 0.1], darkness: [0, 1], smoothness: [0.05, 1.5],
        intensity: [0, 1], seed: [0, 100000], amount: [0, 0.05], contrast: [0.5, 2], saturation: [0, 2], brightness: [0.4, 1.8], temperature: [-0.3, 0.3],
      };
      const [min, max] = limits[key] ?? [0, 100];
      out[key as keyof ThreeEffectSpec] = clampNum(e[key], min, max, min) as never;
    }
  }
  if (e.maxblur !== undefined && out.maxBlur === undefined) out.maxBlur = clampNum(e.maxblur, 0, 0.1, 0.012);
  return out;
}

function normalizeAnimation(input: unknown, fallbackId: string, duration: number, validTargets: { objects: Set<string>; materials: Set<string>; lights: Set<string>; effects: Set<string> }): ThreeAnimationSpec | null {
  const a = rec(input);
  const targetType = ["object", "camera", "light", "material", "effect"].includes(str(a.targetType).toLowerCase()) ? str(a.targetType).toLowerCase() : "object";
  const targetId = str(a.targetId ?? a.target).slice(0, 80);
  if (targetType !== "camera" && !targetId) return null;
  if (targetType === "object" && !validTargets.objects.has(targetId)) return null;
  if (targetType === "material" && !validTargets.materials.has(targetId)) return null;
  if (targetType === "light" && !validTargets.lights.has(targetId)) return null;
  if (targetType === "effect" && !validTargets.effects.has(targetId)) return null;
  const property = a.property !== undefined ? str(a.property).slice(0, 40) : undefined;
  const rawKeyframes = arr(a.keyframes).slice(0, THREE_SECURITY_LIMITS.maxKeyframesPerTrack);
  const keyframes: ThreeAnimationKeyframe[] = [];
  for (const entry of rawKeyframes) {
    const kf = rec(entry);
    const time = clampNum(kf.time, 0, duration, 0);
    const easing = EASINGS.has(str(kf.easing)) ? str(kf.easing) : "easeInOut";
    const clean: ThreeAnimationKeyframe = { time: round3(time), value: undefined, easing };
    let hasValue = false;
    for (const [key, value] of Object.entries(kf)) {
      if (key === "time" || key === "easing" || value === undefined || value === null) continue;
      if (typeof value === "number" || typeof value === "boolean") { clean[key] = value; hasValue = true; }
      else if (typeof value === "string") { clean[key] = key === "color" || key === "emissive" ? normalizeHex(value, "#ffffff") : value.slice(0, 60); hasValue = true; }
      else if (Array.isArray(value) && value.length === 3) { clean[key] = normalizeVec3(value, [0, 0, 0]); hasValue = true; }
    }
    if (hasValue) keyframes.push(clean);
  }
  if (keyframes.length === 0) return null;
  keyframes.sort((x, y) => x.time - y.time);
  const out: ThreeAnimationSpec = { id: slug(str(a.id, fallbackId), fallbackId), targetType, targetId, keyframes };
  if (property) out.property = property;
  if (a.duration !== undefined) out.duration = clampNum(a.duration, 0.05, duration, duration);
  return out;
}

function normalizeOverlay(input: unknown, duration: number): ThreeOverlayElement[] {
  const out: ThreeOverlayElement[] = [];
  const items = Array.isArray(input) ? input.slice(0, THREE_SECURITY_LIMITS.maxOverlayElements) : [];
  for (const entry of items) {
    const e = rec(entry);
    const text = str(e.text).trim().slice(0, 400);
    if (!text) continue;
    const role = ["eyebrow", "headline", "subtitle", "body", "cta", "legal", "metric", "brand"].includes(str(e.role).toLowerCase()) ? str(e.role).toLowerCase() : "body";
    const start = clampNum(e.start, 0, duration, 0);
    const dur = clampNum(e.duration, 0.1, Math.max(0.2, duration - start), Math.max(0.2, duration - start));
    out.push({
      id: slug(str(e.id, `ov-${out.length}`), `ov-${out.length}`),
      role, text,
      start: round2(start), duration: round2(dur),
      position: ["top-left", "top-right", "bottom-left", "bottom-right", "center"].includes(str(e.position)) ? str(e.position) : "bottom-left",
    });
  }
  return out;
}

export function normalizeThreeScene(input: unknown, defaults: { name?: string; width?: number; height?: number; fps?: number; durationSeconds?: number } = {}): ThreeSceneDocument {
  const raw = rec(input);
  const width = Math.round(clampNum(raw.width ?? defaults.width, 64, 7680, 1920));
  const height = Math.round(clampNum(raw.height ?? defaults.height, 64, 7680, 1080));
  const fps = Math.round(clampNum(raw.fps ?? defaults.fps, 1, 60, 30));
  const durationSeconds = round2(clampNum(raw.durationSeconds ?? defaults.durationSeconds, 0.5, THREE_SECURITY_LIMITS.maxDurationSeconds, 8));
  const palette = resolveThreePalette(null, rec(raw.palette));
  const materials: Record<string, ThreeMaterialSpec> = {};
  for (const [index, [id, spec]] of Object.entries(rec(raw.materials)).entries()) {
    const mat = normalizeMaterial({ ...rec(spec), id }, `material-${index}`);
    materials[mat.id] = mat;
  }
  if (!materials.default) {
    materials.default = { id: "default", type: "physical", color: palette.primary, metalness: 0.2, roughness: 0.45 };
  }
  const objects: ThreeObjectSpec[] = [];
  const seenObjectIds = new Set<string>();
  for (const [index, entry] of arr(raw.objects).slice(0, THREE_SECURITY_LIMITS.maxObjects).entries()) {
    const obj = normalizeObject(entry, `object-${index + 1}`);
    if (seenObjectIds.has(obj.id)) continue;
    seenObjectIds.add(obj.id);
    if (obj.materialId && !materials[obj.materialId]) obj.materialId = "default";
    if (obj.type !== "group" && obj.type !== "model" && obj.type !== "particles" && obj.type !== "points" && obj.type !== "text") {
      if (!materials[obj.materialId || "default"]) obj.materialId = "default";
    }
    objects.push(obj);
  }
  const lights: ThreeLightSpec[] = [];
  for (const [index, entry] of arr(raw.lights).slice(0, THREE_SECURITY_LIMITS.maxLights).entries()) {
    const light = normalizeLight(entry, `light-${index + 1}`);
    if (!lights.some((l) => l.id === light.id)) lights.push(light);
  }
  const effects: ThreeEffectSpec[] = [];
  for (const [index, entry] of arr(raw.effects).slice(0, THREE_SECURITY_LIMITS.maxEffects).entries()) {
    const effect = normalizeEffect(entry, `effect-${index + 1}`);
    if (effect && !effects.some((e) => e.id === effect.id)) effects.push(effect);
  }
  const validTargets = {
    objects: new Set(objects.map((o) => o.id)),
    materials: new Set(Object.keys(materials)),
    lights: new Set(lights.map((l) => l.id)),
    effects: new Set(effects.map((e) => e.id)),
  };
  const animations: ThreeAnimationSpec[] = [];
  for (const [index, entry] of arr(raw.animations).slice(0, THREE_SECURITY_LIMITS.maxAnimations).entries()) {
    const anim = normalizeAnimation(entry, `anim-${index + 1}`, durationSeconds, validTargets);
    if (anim && !animations.some((a) => a.id === anim.id)) animations.push(anim);
  }
  const cam = rec(raw.camera);
  const camera = {
    fov: clampNum(cam.fov, 10, 100, 38),
    position: normalizeVec3(cam.position, [4.8, 3.2, 6.8]),
    target: normalizeVec3(cam.target, [0, 1.0, 0]),
    near: clampNum(cam.near, 0.01, 20, 0.05),
    far: clampNum(cam.far, 10, 2000, 200),
  };
  const envRaw = rec(raw.environment);
  const envType = ["color", "gradient", "room", "studio", "hdri"].includes(str(envRaw.type).toLowerCase()) ? str(envRaw.type).toLowerCase() : "gradient";
  const environment: ThreeSceneEnvironment = {
    type: envType,
    background: normalizeHex(envRaw.background ?? palette.background, palette.background),
    skyColor: normalizeHex(envRaw.skyColor ?? lightenHex(palette.surface, 0.12), lightenHex(palette.surface, 0.12)),
    groundColor: normalizeHex(envRaw.groundColor ?? darkenHex(palette.background, 0.35), darkenHex(palette.background, 0.35)),
    intensity: clampNum(envRaw.intensity, 0, 5, 0.95),
  };
  if (typeof envRaw.asset === "string" && envRaw.asset) environment.asset = sanitizeThreeAssetPath(envRaw.asset);
  if (envRaw.fog && typeof envRaw.fog === "object") {
    const fog = rec(envRaw.fog);
    environment.fog = { color: normalizeHex(fog.color, environment.background), near: clampNum(fog.near, 0.1, 200, 8), far: clampNum(fog.far, 0.2, 400, 34) };
  }
  const renderRaw = rec(raw.render);
  const toneRaw = str(renderRaw.toneMapping, "aces_filmic").toLowerCase();
  const render = {
    antialias: renderRaw.antialias !== false,
    toneMapping: ["aces_filmic", "linear", "reinhard", "cineon", "agx"].includes(toneRaw) ? toneRaw : "aces_filmic",
    exposure: clampNum(renderRaw.exposure, 0.2, 3, 1.05),
    shadows: renderRaw.shadows === false || renderRaw.shadows === "off" ? false : renderRaw.shadows === "basic" || renderRaw.shadows === "vsm" ? renderRaw.shadows : true,
    powerPreference: ["high-performance", "default", "low-power"].includes(str(renderRaw.powerPreference)) ? str(renderRaw.powerPreference) : "high-performance",
    pixelRatio: 1,
  };
  const assets: ThreeAssetRef[] = [];
  const seenPaths = new Set<string>();
  for (const entry of arr(raw.assets).slice(0, THREE_SECURITY_LIMITS.maxAssets)) {
    const a = rec(entry);
    if (!a.path) continue;
    let pathValue: string;
    try { pathValue = sanitizeThreeAssetPath(a.path); } catch { continue; }
    if (seenPaths.has(pathValue)) continue;
    seenPaths.add(pathValue);
    const ref: ThreeAssetRef = { path: pathValue };
    if (typeof a.assetId === "string" && a.assetId) ref.assetId = a.assetId;
    if (typeof a.filename === "string") ref.filename = a.filename.slice(0, 200);
    if (typeof a.contentType === "string") ref.contentType = a.contentType.slice(0, 120);
    if (typeof a.role === "string") ref.role = a.role.slice(0, 40);
    if (typeof a.sha256 === "string" && /^[0-9a-f]{64}$/i.test(a.sha256)) ref.sha256 = a.sha256.toLowerCase();
    if (a.width !== undefined) ref.width = Math.round(clampNum(a.width, 1, 20000, 1));
    if (a.height !== undefined) ref.height = Math.round(clampNum(a.height, 1, 20000, 1));
    assets.push(ref);
  }
  const now = new Date().toISOString();
  const doc: ThreeSceneDocument = {
    schema: THREE_SCENE_SCHEMA,
    name: str(raw.name ?? defaults.name, "Cena 3D").slice(0, 160) || "Cena 3D",
    version: 1,
    createdAt: str(raw.createdAt, now),
    updatedAt: str(raw.updatedAt, now),
    width, height, fps, durationSeconds,
    seed: Math.round(clampNum(raw.seed, 1, 4294967295, 1337)),
    template: THREE_TEMPLATES.includes(str(raw.template) as never) ? str(raw.template) : "custom",
    style: raw.style !== undefined ? str(raw.style).slice(0, 80) : null,
    motion: raw.motion !== undefined ? str(raw.motion).slice(0, 80) : null,
    palette,
    background: normalizeHex(raw.background ?? environment.background, palette.background),
    environment,
    render,
    materials,
    objects,
    lights,
    camera,
    effects,
    animations,
    overlay: normalizeOverlay(raw.overlay, durationSeconds),
    assets,
    provenance: rec(raw.provenance) as Record<string, unknown>,
    sourceHash: typeof raw.sourceHash === "string" ? raw.sourceHash : null,
  };
  const security = scanThreeSecurity(doc);
  if (!security.ok) {
    throw new CreativeError("three_scene_unsafe", `Cena 3D rejeitada pela varredura de segurança: ${security.findings.filter((f) => f.severity === "error").map((f) => f.message).join("; ")}`, { findings: security.findings });
  }
  return doc;
}

export interface ThreeSecurityFinding {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  path?: string;
}

const SHADER_FORBIDDEN = [
  /\b(?:import|export|require|eval|Function|fetch|XMLHttpRequest|WebSocket|Worker|SharedWorker|navigator|window|document|localStorage|sessionStorage|process|__TAURI__|__TAURI_INTERNALS__|tauri|invoke)\b/i,
  /https?:\/\//i,
  /#include\s*["<]/i,
  /__proto__|prototype\s*\[/i,
];
const SHADER_ALLOWED_CHARS = /^[\x09\x0A\x0D\x20-\x7E\u00A0-\uFFFF]*$/;

export function scanThreeSecurity(input: ThreeSceneDocument | Record<string, unknown>): { ok: boolean; findings: ThreeSecurityFinding[] } {
  const findings: ThreeSecurityFinding[] = [];
  const doc = rec(input);
  for (const [id, materialRaw] of Object.entries(rec(doc.materials))) {
    const material = rec(materialRaw);
    for (const key of ["vertexShader", "fragmentShader"] as const) {
      const code = str(material[key]);
      if (!code) continue;
      if (code.length > THREE_SECURITY_LIMITS.maxShaderChars) {
        findings.push({ code: "shader_too_large", severity: "error", message: `Shader ${key} do material ${id} excede ${THREE_SECURITY_LIMITS.maxShaderChars} caracteres.`, path: `materials.${id}.${key}` });
      }
      if (!SHADER_ALLOWED_CHARS.test(code)) {
        findings.push({ code: "shader_invalid_chars", severity: "error", message: `Shader ${key} do material ${id} contém caracteres não permitidos.`, path: `materials.${id}.${key}` });
      }
      for (const pattern of SHADER_FORBIDDEN) {
        if (pattern.test(code)) {
          findings.push({ code: "unsafe_shader_code", severity: "error", message: `Shader ${key} do material ${id} contém token proibido (${pattern.source.slice(0, 48)}...). Shaders devem ser GLSL puro, sem rede, DOM, filesystem ou APIs privilegiadas.`, path: `materials.${id}.${key}` });
          break;
        }
      }
      if (key === "fragmentShader" && code && !/\bvoid\s+main\s*\(/.test(code)) {
        findings.push({ code: "shader_missing_main", severity: "warning", message: `Shader fragmentar do material ${id} não declara void main().`, path: `materials.${id}.fragmentShader` });
      }
    }
    for (const [uKey, uValue] of Object.entries(rec(material.uniforms))) {
      if (typeof uValue === "string" && /^[a-z][a-z0-9+.-]*:/i.test(uValue) && !/^#/.test(uValue) && !/^rgb/i.test(uValue)) {
        findings.push({ code: "unsafe_uniform_value", severity: "error", message: `Uniform ${uKey} do material ${id} contém valor com esquema não permitido.`, path: `materials.${id}.uniforms.${uKey}` });
      }
    }
  }
  const checkAssetPath = (pathValue: string, pathLabel: string) => {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(pathValue) || pathValue.startsWith("//")) {
      findings.push({ code: "remote_asset_url", severity: "error", message: `URL remota não é permitida em ${pathLabel}: ${pathValue}. Use ativos locais da biblioteca (assets/...).`, path: pathLabel });
    } else if (!pathValue.startsWith("assets/") || pathValue.includes("..") || pathValue.includes("\0")) {
      findings.push({ code: "unsafe_asset_path", severity: "error", message: `Caminho de ativo inválido em ${pathLabel}: ${pathValue}.`, path: pathLabel });
    }
  };
  for (const [id, materialRaw] of Object.entries(rec(doc.materials))) {
    const material = rec(materialRaw);
    for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap"]) {
      if (typeof material[key] === "string" && material[key]) checkAssetPath(str(material[key]), `materials.${id}.${key}`);
    }
    const label = rec(material.label);
    if (typeof label.logoAsset === "string" && label.logoAsset) checkAssetPath(label.logoAsset, `materials.${id}.label.logoAsset`);
  }
  for (const [index, objRaw] of arr(doc.objects).entries()) {
    const obj = rec(objRaw);
    if (typeof obj.src === "string" && obj.src) checkAssetPath(obj.src, `objects.${index}.src`);
  }
  const env = rec(doc.environment);
  if (typeof env.asset === "string" && env.asset) checkAssetPath(env.asset, "environment.asset");
  for (const [index, assetRaw] of arr(doc.assets).entries()) {
    const a = rec(assetRaw);
    if (typeof a.path === "string" && a.path) checkAssetPath(a.path, `assets.${index}.path`);
  }
  if (arr(doc.objects).length > THREE_SECURITY_LIMITS.maxObjects) findings.push({ code: "too_many_objects", severity: "error", message: `Cena excede o limite de ${THREE_SECURITY_LIMITS.maxObjects} objetos.` });
  if (arr(doc.lights).length > THREE_SECURITY_LIMITS.maxLights) findings.push({ code: "too_many_lights", severity: "error", message: `Cena excede o limite de ${THREE_SECURITY_LIMITS.maxLights} luzes.` });
  if (arr(doc.effects).length > THREE_SECURITY_LIMITS.maxEffects) findings.push({ code: "too_many_effects", severity: "error", message: `Cena excede o limite de ${THREE_SECURITY_LIMITS.maxEffects} efeitos.` });
  const render = rec(doc.render);
  if (render.externalScripts === true || render.remoteAssets === true) findings.push({ code: "external_resources_forbidden", severity: "error", message: "Recursos externos/remotos não são permitidos no runtime Three.js local." });
  return { ok: !findings.some((f) => f.severity === "error"), findings };
}

export function assertThreeSecurity(doc: ThreeSceneDocument | Record<string, unknown>): void {
  const result = scanThreeSecurity(doc);
  if (!result.ok) {
    throw new CreativeError("three_scene_unsafe", `Cena 3D bloqueada pela varredura de segurança: ${result.findings.filter((f) => f.severity === "error").map((f) => f.message).join("; ")}`, { findings: result.findings });
  }
}

// ---------------------------------------------------------------------------
// Lighting / effects presets
// ---------------------------------------------------------------------------

export function buildThreeLightingPreset(presetRaw: string, palette: Record<string, string>, target: [number, number, number] = [0, 1.4, 0]): ThreeLightSpec[] {
  const preset = THREE_LIGHTING_PRESETS.includes(presetRaw as never) ? presetRaw : "studio";
  const warm = "#fff4d6";
  const cool = "#bcd7ff";
  switch (preset) {
    case "product":
      return [
        { id: "key", name: "Key softbox", type: "directional", color: warm, intensity: 1.75, position: [4.5, 7, 5], target, castShadow: true, shadowMapSize: 2048, shadowBias: -0.0004, shadowFar: 40, shadowRadiusBounds: 7 },
        { id: "fill", name: "Fill", type: "hemisphere", color: lightenHex(palette.surface, 0.2), groundColor: darkenHex(palette.background, 0.2), intensity: 0.4 },
        { id: "rim", name: "Rim", type: "spot", color: palette.secondary, intensity: 1.9, position: [-4.5, 4.2, -4.5], target, angle: 42, penumbra: 0.45 },
        { id: "accent", name: "Accent", type: "point", color: palette.accent, intensity: 0.7, position: [2.8, 1.4, 3.2], distance: 12, decay: 2 },
      ];
    case "cinematic":
      return [
        { id: "key", name: "Key cinematográfica", type: "spot", color: warm, intensity: 2.3, position: [5, 6.5, 4.5], target, angle: 34, penumbra: 0.5, castShadow: true, shadowMapSize: 2048, shadowBias: -0.0004, shadowFar: 40, shadowRadiusBounds: 7 },
        { id: "rim", name: "Rim azul", type: "spot", color: palette.secondary, intensity: 2.6, position: [-4.8, 4.6, -4.2], target, angle: 38, penumbra: 0.55 },
        { id: "fill", name: "Fill suave", type: "hemisphere", color: cool, groundColor: darkenHex(palette.background, 0.3), intensity: 0.28 },
        { id: "practical", name: "Luz prática", type: "point", color: palette.accent, intensity: 0.95, position: [-2.4, 0.7, 3.4], distance: 9, decay: 2 },
      ];
    case "dramatic":
      return [
        { id: "key", name: "Spot dramático", type: "spot", color: "#fff6e8", intensity: 2.9, position: [2.5, 7.5, 4.5], target, angle: 26, penumbra: 0.35, castShadow: true, shadowMapSize: 2048, shadowBias: -0.0005 },
        { id: "rim", name: "Contra-luz", type: "spot", color: palette.secondary, intensity: 1.5, position: [-4.5, 3.6, -4.8], target, angle: 36, penumbra: 0.6 },
        { id: "fill", name: "Ambiente mínimo", type: "hemisphere", color: lightenHex(palette.surface, 0.08), groundColor: "#05070c", intensity: 0.22 },
      ];
    case "rim":
      return [
        { id: "rim", name: "Rim forte", type: "spot", color: palette.secondary, intensity: 2.8, position: [-3.6, 4.4, -5], target, angle: 40, penumbra: 0.5 },
        { id: "key", name: "Key frontal suave", type: "directional", color: warm, intensity: 1.1, position: [4, 5, 6], target, castShadow: true, shadowMapSize: 1024 },
        { id: "fill", name: "Fill", type: "hemisphere", color: palette.surface, groundColor: palette.background, intensity: 0.35 },
      ];
    case "neon":
      return [
        { id: "key", name: "Neon primário", type: "point", color: palette.primary, intensity: 2.9, position: [3.2, 2.6, 3.4], distance: 16, decay: 2 },
        { id: "rim", name: "Neon secundário", type: "point", color: palette.secondary, intensity: 3.1, position: [-3.4, 2.9, -3.2], distance: 16, decay: 2 },
        { id: "accent", name: "Neon acento", type: "point", color: palette.accent, intensity: 1.8, position: [0.2, 0.6, 4.0], distance: 10, decay: 2 },
        { id: "fill", name: "Ambiente", type: "hemisphere", color: palette.primary, groundColor: darkenHex(palette.background, 0.4), intensity: 0.25 },
      ];
    case "outdoor":
      return [
        { id: "sun", name: "Sol", type: "directional", color: "#fff7e6", intensity: 2.2, position: [6, 10, 4], target, castShadow: true, shadowMapSize: 2048, shadowFar: 50, shadowRadiusBounds: 9 },
        { id: "sky", name: "Céu", type: "hemisphere", color: "#bcd7ff", groundColor: "#3a2a1c", intensity: 0.55 },
        { id: "bounce", name: "Rebote", type: "point", color: palette.accent, intensity: 0.8, position: [-2, 0.8, 3], distance: 8, decay: 2 },
      ];
    case "golden":
      return [
        { id: "sun", name: "Golden hour", type: "directional", color: "#ffb45e", intensity: 2.4, position: [7, 3.4, 2.2], target, castShadow: true, shadowMapSize: 2048, shadowFar: 50, shadowRadiusBounds: 9 },
        { id: "sky", name: "Céu quente", type: "hemisphere", color: "#ffd9a8", groundColor: "#2a1608", intensity: 0.5 },
        { id: "rim", name: "Rim quente", type: "spot", color: palette.secondary, intensity: 1.6, position: [-4, 4, -4], target, angle: 40, penumbra: 0.5 },
      ];
    case "soft":
      return [
        { id: "key", name: "Luz principal suave", type: "directional", color: warm, intensity: 1.25, position: [4, 7, 6], target, castShadow: true, shadowMapSize: 1024 },
        { id: "fill", name: "Fill amplo", type: "hemisphere", color: lightenHex(palette.surface, 0.35), groundColor: darkenHex(palette.background, 0.1), intensity: 0.65 },
        { id: "rim", name: "Rim discreto", type: "spot", color: palette.secondary, intensity: 0.85, position: [-4, 4.5, -4], target, angle: 48, penumbra: 0.6 },
      ];
    case "studio":
    default:
      return [
        { id: "key", name: "Key estúdio", type: "directional", color: warm, intensity: 1.7, position: [5, 7, 5], target, castShadow: true, shadowMapSize: 2048, shadowBias: -0.0004, shadowFar: 40, shadowRadiusBounds: 7 },
        { id: "fill", name: "Fill estúdio", type: "hemisphere", color: lightenHex(palette.surface, 0.2), groundColor: darkenHex(palette.background, 0.2), intensity: 0.38 },
        { id: "rim", name: "Rim estúdio", type: "spot", color: palette.secondary, intensity: 1.75, position: [-4.5, 4.4, -4.5], target, angle: 42, penumbra: 0.45 },
      ];
  }
}

export function buildThreeEffectsPreset(presetRaw: string): ThreeEffectSpec[] {
  const preset = THREE_EFFECT_PRESETS.includes(presetRaw as never) ? presetRaw : "product";
  switch (preset) {
    case "none": return [];
    case "clean":
      return [
        { id: "vignette", type: "vignette", darkness: 0.26, smoothness: 0.5 },
        { id: "grade", type: "grade", contrast: 1.04, saturation: 1.04, brightness: 1.02, temperature: 0.01 },
      ];
    case "cinematic":
      return [
        { id: "bloom", type: "bloom", strength: 0.34, radius: 0.45, threshold: 0.86 },
        { id: "dof", type: "dof", focus: 6.8, aperture: 0.00014, maxBlur: 0.009 },
        { id: "chromatic", type: "chromatic", amount: 0.0018 },
        { id: "vignette", type: "vignette", darkness: 0.52, smoothness: 0.52 },
        { id: "grain", type: "grain", intensity: 0.065, seed: 1337 },
        { id: "grade", type: "grade", contrast: 1.07, saturation: 1.08, brightness: 1.02, temperature: 0.015 },
      ];
    case "film":
      return [
        { id: "vignette", type: "vignette", darkness: 0.6, smoothness: 0.5 },
        { id: "grain", type: "grain", intensity: 0.14, seed: 4242 },
        { id: "chromatic", type: "chromatic", amount: 0.0025 },
        { id: "grade", type: "grade", contrast: 1.09, saturation: 0.92, brightness: 1.0, temperature: 0.02 },
      ];
    case "neon":
      return [
        { id: "bloom", type: "bloom", strength: 0.62, radius: 0.55, threshold: 0.72 },
        { id: "chromatic", type: "chromatic", amount: 0.003 },
        { id: "vignette", type: "vignette", darkness: 0.5, smoothness: 0.55 },
        { id: "grain", type: "grain", intensity: 0.05, seed: 9001 },
        { id: "grade", type: "grade", contrast: 1.08, saturation: 1.18, brightness: 1.02, temperature: -0.01 },
      ];
    case "soft":
      return [
        { id: "bloom", type: "bloom", strength: 0.26, radius: 0.5, threshold: 0.86 },
        { id: "vignette", type: "vignette", darkness: 0.25, smoothness: 0.55 },
        { id: "grade", type: "grade", contrast: 1.03, saturation: 1.05, brightness: 1.04, temperature: 0.02 },
      ];
    case "product":
    default:
      return [
        { id: "bloom", type: "bloom", strength: 0.32, radius: 0.42, threshold: 0.86 },
        { id: "dof", type: "dof", focus: 7.2, aperture: 0.00012, maxBlur: 0.008 },
        { id: "vignette", type: "vignette", darkness: 0.42, smoothness: 0.55 },
        { id: "grain", type: "grain", intensity: 0.04, seed: 2026 },
        { id: "grade", type: "grade", contrast: 1.05, saturation: 1.06, brightness: 1.02, temperature: 0.012 },
      ];
  }
}

// ---------------------------------------------------------------------------
// Template generator
// ---------------------------------------------------------------------------

export interface ThreeBuildInput {
  name?: string;
  prompt?: string;
  brief?: Record<string, unknown>;
  brand?: BrandKit | null;
  template?: string;
  style?: string;
  motion?: string;
  kind?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationSeconds?: number;
  seed?: number;
  palette?: Record<string, unknown>;
  assets?: ThreeAssetRef[];
  data?: unknown;
  overlay?: unknown;
  scene?: Record<string, unknown> | null;
  referenceAnalysisId?: string | null;
  referenceGuidance?: Record<string, unknown> | null;
  sceneMode?: string;
}

function pickTemplate(prompt: string, explicit?: string): string {
  const explicitNorm = str(explicit).toLowerCase();
  if (THREE_TEMPLATES.includes(explicitNorm as never) && explicitNorm !== "custom") return explicitNorm;
  const p = prompt.toLowerCase();
  if (/packaging|embalagem|mockup|caixa|pouch|sach[eê]|r[oó]tulo|label|frasco|garrafa|bottle|jar|lata|pote/.test(p)) return "packaging";
  if (/logo|logotipo|logomarca|marca|monograma|brand|s[ií]mbolo|identidade/.test(p)) return "logo";
  if (/infogr[aá]fico|infographic|gr[aá]fico|chart|dados|data ?viz|bar chart|barras|dashboard|kpi|m[eé]tricas/.test(p)) return "data";
  if (/cinem[aá]tic|commercial|comercial|filme|an[uú]ncio|ad|propaganda|trailer|campanha/.test(p)) return "commercial";
  if (/ambiente|environment|c[eê]nario|cen[aá]rio|mundo|portal|arch|arquitetura|paisagem/.test(p)) return "environment";
  if (/abstrato|abstract|part[íi]cula|particle|vfx|shader|org[aâ]nico|fluido|neon|energia/.test(p)) return "abstract";
  if (/produto|product|garrafa|frasco|cosm[eé]tico|perfume|360|turntable|showcase|vitrine/.test(p)) return "product";
  return "product";
}

function productGeometryHint(prompt: string): { kind: "bottle" | "jar" | "box" | "device" | "can" | "bottle"; labelWidth: number; labelHeight: number } {
  const p = prompt.toLowerCase();
  if (/garrafa|bottle|perfume|spray|long neck|vinho|azeite/.test(p)) return { kind: "bottle", labelWidth: 1.5, labelHeight: 1.45 };
  if (/pote|jar|creme|cream|cosm[eé]tico|manteiga/.test(p)) return { kind: "jar", labelWidth: 1.45, labelHeight: 1.05 };
  if (/lata|can|energ[eé]tico|refrigerante/.test(p)) return { kind: "can", labelWidth: 1.32, labelHeight: 1.5 };
  if (/celular|phone|device|app|eletr[oô]nico|rel[oó]gio|watch|caixa de som|speaker/.test(p)) return { kind: "device", labelWidth: 1.2, labelHeight: 1.5 };
  return { kind: "box", labelWidth: 1.28, labelHeight: 1.5 };
}

function assetRolePath(assets: ThreeAssetRef[], roles: string[]): string | null {
  for (const role of roles) {
    const found = assets.find((a) => a.role === role && a.contentType?.startsWith("image/"));
    if (found) return found.path;
  }
  const image = assets.find((a) => a.contentType?.startsWith("image/") && !a.contentType?.includes("svg"));
  return image ? image.path : null;
}

function textValue(brief: Record<string, unknown>, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const v = brief[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return fallback;
}

function paletteForLabel(palette: Record<string, string>, preferredBackground?: string): { background: string; gradientTo: string; accent: string; textColor: string } {
  const background = normalizeHex(preferredBackground ?? palette.background, palette.background);
  const gradientTo = mixHex(background, palette.surface, 0.7);
  const accent = contrastRatio(background, palette.accent) >= 2.2 ? palette.accent : readableOn(background, [palette.secondary, "#ffffff", "#0b101c"]);
  const textColor = readableOn(background, [palette.text, "#ffffff", "#0b101c"], "#ffffff");
  return { background, gradientTo, accent, textColor };
}

function makeLabelMaterial(id: string, opts: {
  logoAsset?: string | null; title: string; subtitle?: string; footer?: string;
  palette: Record<string, string>; titleScale?: number; subtitleScale?: number; width?: number; height?: number;
  roughness?: number; clearcoat?: number; background?: string;
}): ThreeMaterialSpec {
  const c = paletteForLabel(opts.palette, opts.background);
  const label: ThreeLabelSpec = {
    width: opts.width ?? 1024, height: opts.height ?? 1024,
    background: c.background, gradientTo: c.gradientTo, accent: c.accent, textColor: c.textColor,
    title: opts.title.slice(0, 80), subtitle: (opts.subtitle ?? "").slice(0, 80), footer: (opts.footer ?? "").slice(0, 80),
    titleScale: opts.titleScale ?? 0.115, subtitleScale: opts.subtitleScale ?? 0.05, accentBand: true, border: true,
  };
  if (opts.logoAsset) label.logoAsset = opts.logoAsset;
  return {
    id, type: "physical", color: "#ffffff", metalness: 0, roughness: Math.max(0.5, opts.roughness ?? 0.62), clearcoat: Math.min(0.2, opts.clearcoat ?? 0.1), clearcoatRoughness: 0.5, envMapIntensity: 0.45, label,
  };
}

function labelMaterialFor(doc: ThreeSceneDocument, id: string, opts: Parameters<typeof makeLabelMaterial>[1]): ThreeMaterialSpec {
  const mat = makeLabelMaterial(id, opts);
  doc.materials[id] = mat;
  return mat;
}

function kf(time: number, value: unknown, easing = "easeInOut"): ThreeAnimationKeyframe { return { time: round3(time), value, easing }; }

function addSpin(doc: ThreeSceneDocument, targetId: string, property: string, from: unknown, to: unknown, start: number, end: number, easing: "linear" | "easeInOut" | "easeOut" | "easeIn" | "backOut" | "sine" = "easeInOut", targetType = "object") {
  doc.animations.push({ id: `anim-${doc.animations.length + 1}`, targetType, targetId, property, keyframes: [kf(start, from, easing), kf(end, to, easing)] });
}

function addOverlayElements(doc: ThreeSceneDocument, items: Array<{ role: string; text: string; start: number; duration?: number; position?: string }>) {
  const duration = doc.durationSeconds;
  for (const item of items) {
    const text = item.text.trim();
    if (!text) continue;
    const start = Math.max(0, item.start);
    if (start >= duration - 0.25) continue;
    const dur = item.duration ?? Math.max(0.3, duration - start - 0.1);
    doc.overlay.push({
      id: `ov-${doc.overlay.length + 1}`, role: item.role, text: text.slice(0, 300), start: round2(start), duration: round2(Math.min(dur, duration - start)), position: item.position || "bottom-left",
    });
  }
}

export function buildThreeScene(input: ThreeBuildInput): ThreeSceneDocument {
  const brand = input.brand ?? null;
  const brief = rec(input.brief);
  const palette = resolveThreePalette(brand, rec(input.palette));
  const promptText = [str(input.prompt), str(brief.objective), str(brief.product), str(brief.headline), str(brief.title), str(input.style)].filter(Boolean).join(" ");
  const promptLower = promptText.toLowerCase();
  const template = pickTemplate(promptText, input.template);
  const name = (str(input.name) || str(brief.headline) || str(brief.product) || (template === "logo" ? `Logo 3D — ${brand?.name ?? "SquadIA"}` : `Cena 3D ${template}`)).slice(0, 150);
  const kindDefaults: Record<string, [number, number]> = { video: [1920, 1080], ad: [1080, 1080], story: [1080, 1920], still: [2048, 2048], square: [1080, 1080], portrait: [1080, 1920] };
  const kind = str(input.kind).toLowerCase();
  const defaults = kindDefaults[kind] ?? [1920, 1080];
  const width = Math.round(clampNum(input.width, 64, 7680, defaults[0]));
  const height = Math.round(clampNum(input.height, 64, 7680, defaults[1]));
  const fps = Math.round(clampNum(input.fps, 1, 60, 30));
  const defaultDuration = template === "commercial" ? 10 : template === "packaging" ? 7 : template === "data" ? 7 : template === "environment" ? 9 : 6;
  const durationSeconds = round2(clampNum(input.durationSeconds ?? num(brief.durationSeconds), 0.5, 60, defaultDuration));
  const seed = Math.round(clampNum(input.seed, 1, 4294967295, hashSeed(name)));
  const assets = (input.assets ?? []).slice(0, THREE_SECURITY_LIMITS.maxAssets);
  const brandName = textValue(brief, ["brandName", "brand", "company"], "") || str(brand?.name) || "SquadIA";
  const productName = textValue(brief, ["product", "productName", "offer"], template === "logo" ? brandName : brandName);
  const headline = textValue(brief, ["headline", "title"], template === "logo" ? brandName : productName);
  const subhead = textValue(brief, ["subheadline", "subtitle", "tagline", "body"], "");
  const cta = textValue(brief, ["callToAction", "cta"], "");
  const offer = textValue(brief, ["offer", "promotion"], "");
  const mandatory = textValue(brief, ["mandatoryText", "legal", "disclaimer"], "");
  const logoAsset = assetRolePath(assets, ["logo", "brand", "symbol"]);

  if (input.scene && typeof input.scene === "object") {
    return normalizeThreeScene({
      ...input.scene,
      name: str(rec(input.scene).name) || name,
      width: num(rec(input.scene).width, width), height: num(rec(input.scene).height, height),
      fps: num(rec(input.scene).fps, fps), durationSeconds: num(rec(input.scene).durationSeconds, durationSeconds),
      assets: assets.length > 0 ? assets : arr(rec(input.scene).assets),
      provenance: { ...rec(rec(input.scene).provenance), generator: "squadia-three-scene-generator", template: "custom", brief: brief as Record<string, unknown>, ...(input.referenceAnalysisId ? { referenceAnalysisId: input.referenceAnalysisId } : {}) },
    }, { name, width, height, fps, durationSeconds });
  }

  const doc: ThreeSceneDocument = {
    schema: THREE_SCENE_SCHEMA,
    name, version: 1, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    width, height, fps, durationSeconds, seed, template,
    style: input.style ?? null, motion: input.motion ?? null,
    palette, background: palette.background,
    environment: {
      type: "gradient", background: palette.background,
      skyColor: lightenHex(palette.surface, 0.16), groundColor: darkenHex(palette.background, 0.35), intensity: 0.42,
    },
    render: { antialias: true, toneMapping: "aces_filmic", exposure: 0.98, shadows: true, powerPreference: "high-performance", pixelRatio: 1 },
    materials: {
      default: { id: "default", type: "physical", color: palette.primary, metalness: 0.2, roughness: 0.45 },
      floor: { id: "floor", type: "physical", color: darkenHex(palette.surface, 0.25), metalness: 0.25, roughness: 0.38, envMapIntensity: 0.7 },
      pedestal: { id: "pedestal", type: "physical", color: darkenHex(palette.surface, 0.08), metalness: 0.35, roughness: 0.28, clearcoat: 0.4, clearcoatRoughness: 0.2 },
      gold: { id: "gold", type: "physical", color: palette.accent, metalness: 1, roughness: 0.18, clearcoat: 0.5, clearcoatRoughness: 0.12, envMapIntensity: 1.3 },
      primaryMetal: { id: "primaryMetal", type: "physical", color: mixHex(palette.primary, "#ffffff", 0.2), metalness: 0.9, roughness: 0.22, clearcoat: 0.35, envMapIntensity: 1.2 },
      glass: { id: "glass", type: "physical", color: lightenHex(palette.primary, 0.55), metalness: 0.05, roughness: 0.06, transmission: 0.82, thickness: 0.7, ior: 1.45, clearcoat: 0.6, envMapIntensity: 1.1 },
      darkGloss: { id: "darkGloss", type: "physical", color: darkenHex(palette.surface, 0.45), metalness: 0.55, roughness: 0.16, clearcoat: 0.5, envMapIntensity: 0.9 },
      emissiveAccent: { id: "emissiveAccent", type: "standard", color: palette.accent, emissive: palette.accent, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0.2 },
      // deprecated placeholder replaced below when used
      productBody: { id: "productBody", type: "physical", color: palette.primary, metalness: 0.2, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.18 },
      productAccent: { id: "productAccent", type: "physical", color: palette.accent, metalness: 0.95, roughness: 0.18, clearcoat: 0.4 },
    },
    objects: [], lights: buildThreeLightingPreset(template === "commercial" ? "cinematic" : template === "packaging" ? "product" : "studio", palette, [0, 1.4, 0]),
    camera: { fov: 35, position: [5.6, 3.4, 9.2], target: [0, 1.4, 0], near: 0.05, far: 220 },
    effects: buildThreeEffectsPreset(template === "commercial" ? "cinematic" : template === "packaging" ? "product" : template === "data" ? "clean" : template === "abstract" ? "neon" : "product"),
    animations: [], overlay: [], assets,
    provenance: {
      generator: "squadia-three-scene-generator", tool: "creative_3d_scene_create", template, brief: brief as Record<string, unknown>,
      brandName, productName, paletteSource: brand ? "brand-kit" : "defaults", seed,
      ...(input.referenceAnalysisId ? { referenceAnalysisId: input.referenceAnalysisId } : {}),
      ...(input.referenceGuidance ? { referenceGuidance: input.referenceGuidance } : {}),
    },
  };

  const labelPalette = paletteForLabel(palette);
  const labelW = 1024;
  const labelH = 1024;
  const motionKind = str(input.motion).toLowerCase();
  const slow = motionKind === "calm" || motionKind === "corporate" || motionKind === "smooth";
  const dynamic = motionKind === "dynamic" || motionKind === "playful";

  // Shared studio stage helpers.
  const addStage = (opts: { floorSize?: number; pedestalRatio?: number; halo?: boolean; backdrop?: boolean } = {}) => {
    const size = opts.floorSize ?? 16;
    doc.objects.push(
      { id: "floor", name: "Piso", type: "roundedbox", geometry: { type: "roundedbox", params: { width: size, height: 0.16, depth: size, radius: 0.08, widthSegments: 1 } }, materialId: "floor", position: [0, -0.32, 0], receiveShadow: true, castShadow: false },
      { id: "pedestal", name: "Pedestal", type: "cylinder", geometry: { type: "cylinder", params: { radiusTop: 2.15, radiusBottom: 2.28, height: 0.26, radialSegments: 96 } }, materialId: "pedestal", position: [0, -0.11, 0], scale: [opts.pedestalRatio ?? 1, 1, opts.pedestalRatio ?? 1] },
      { id: "pedestal-ring", name: "Anel do pedestal", type: "torus", geometry: { type: "torus", params: { radius: 2.19, tube: 0.032, radialSegments: 24, tubularSegments: 160 } }, materialId: "gold", position: [0, 0.03, 0], rotation: [90, 0, 0] },
    );
    if (opts.halo !== false) {
      doc.objects.push({ id: "halo", name: "Halo", type: "torus", geometry: { type: "torus", params: { radius: 3.05, tube: 0.035, radialSegments: 20, tubularSegments: 180 } }, materialId: "emissiveAccent", position: [0, 1.75, -2.35], rotation: [0, 0, 0], castShadow: false });
    }
    if (opts.backdrop !== false) {
      doc.objects.push({ id: "backdrop", name: "Fundo curvo", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 13, height: 7.4, depth: 0.4, radius: 0.3 } }, materialId: "darkGloss", position: [0, 2.6, -4.6], castShadow: false, receiveShadow: true });
    }
  };

  if (template === "logo") {
    const titleText = headline || brandName;
    const subtitleText = subhead || offer || productName;
    const footerText = mandatory || (brandName !== titleText ? brandName : "");
    doc.materials.plaqueLabel = makeLabelMaterial("plaqueLabel", {
      logoAsset, title: titleText, subtitle: subtitleText, footer: footerText, palette, titleScale: 0.118, subtitleScale: 0.05,
      width: labelW, height: 640, roughness: 0.64, clearcoat: 0.08, background: palette.background,
    });
    doc.objects.push(
      { id: "floor", name: "Piso", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 16, height: 0.16, depth: 16, radius: 0.08 } }, materialId: "floor", position: [0, -0.38, 0], receiveShadow: true, castShadow: false },
      { id: "plinth", name: "Base do logo", type: "cylinder", geometry: { type: "cylinder", params: { radiusTop: 2.2, radiusBottom: 2.45, height: 0.22, radialSegments: 96 } }, materialId: "pedestal", position: [0, -0.2, 0] },
      { id: "logo-plaque", name: "Placa do logo", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 3.1, height: 1.75, depth: 0.2, radius: 0.14 } }, materialId: "plaqueLabel", position: [0, 1.85, 0.15], rotation: [-6, 0, 0] },
      { id: "logo-ring-outer", name: "Anel externo", type: "torus", geometry: { type: "torus", params: { radius: 2.32, tube: 0.06, radialSegments: 28, tubularSegments: 200 } }, materialId: "gold", position: [0, 1.85, -0.05] },
      { id: "logo-ring-inner", name: "Anel interno", type: "torus", geometry: { type: "torus", params: { radius: 1.72, tube: 0.032, radialSegments: 24, tubularSegments: 180 } }, materialId: "primaryMetal", position: [0, 1.85, -0.02], rotation: [0, 0, 0] },
      { id: "orbit-spheres", name: "Esferas orbitais", type: "icosahedron", geometry: { type: "icosahedron", params: { radius: 0.085, detail: 1 } }, materialId: "gold", position: [0, 1.85, 0], instances: { mode: "ring", count: 14, radius: 2.9, y: 0, seed: seed + 3 } },
      { id: "dust", name: "Partículas", type: "particles", params: { count: 700, radius: 6.5, size: 0.032, color: palette.accent, accent: palette.secondary, opacity: 0.72, shape: "sphere", seed: seed + 11 } },
    );
    doc.lights = buildThreeLightingPreset("studio", palette, [0, 1.85, 0]);
    doc.camera = { fov: 34, position: [0.4, 2.6, 10.2], target: [0, 1.8, 0], near: 0.05, far: 220 };
    addSpin(doc, "logo-ring-outer", "rotation", [0, 0, 0], [0, 0, 360], 0, durationSeconds, "linear");
    addSpin(doc, "logo-ring-inner", "rotation", [0, 0, 0], [0, 0, -240], 0, durationSeconds, "linear");
    addSpin(doc, "orbit-spheres", "rotation", [0, 0, 0], [0, 360, 0], 0, durationSeconds, "linear");
    addSpin(doc, "dust", "rotation", [0, 0, 0], [0, 40, 0], 0, durationSeconds, "linear");
    doc.animations.push(
      { id: "logo-plaque-scale", targetType: "object", targetId: "logo-plaque", property: "scale", keyframes: [kf(0, [0.72, 0.72, 0.72], "backOut"), kf(Math.min(1.3, durationSeconds * 0.24), [1, 1, 1], "backOut")] },
      { id: "logo-plaque-yaw", targetType: "object", targetId: "logo-plaque", property: "rotation", keyframes: [kf(0, [-10, -26, 0], "easeOut"), kf(durationSeconds * 0.5, [-6, 0, 0], "easeInOut"), kf(durationSeconds, [-6, 14, 0], "easeInOut")] },
      { id: "camera-push", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [0.4, 2.6, 10.4], "easeOut"), kf(durationSeconds, [0, 2.2, 8.7], "easeInOut")] },
    );
    addOverlayElements(doc, [
      ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.2, durationSeconds * 0.5), duration: durationSeconds - Math.max(1.2, durationSeconds * 0.5), position: "bottom-right" as const }] : []),
    ]);
  } else if (template === "packaging") {
    const hint = productGeometryHint(promptText);
    const packagingProduct = textValue(brief, ["product", "productName", "title", "headline"], brandName);
    const packagingSub = subhead || offer || (brandName !== packagingProduct ? brandName : "Edição especial");
    const packagingFooter = mandatory || offer || brandName;
    doc.materials.packBody = { id: "packBody", type: "physical", color: palette.primary, metalness: 0.18, roughness: 0.42, clearcoat: 0.28, clearcoatRoughness: 0.35 };
    doc.materials.packCap = { id: "packCap", type: "physical", color: palette.accent, metalness: 0.9, roughness: 0.2, clearcoat: 0.45 };
    doc.materials.packLabel = makeLabelMaterial("packLabel", {
      logoAsset, title: packagingProduct, subtitle: packagingSub, footer: packagingFooter, palette,
      titleScale: 0.12, subtitleScale: 0.052, width: labelW, height: Math.round(labelW * (hint.labelHeight / hint.labelWidth)), roughness: 0.62, clearcoat: 0.1, background: palette.background,
    });
    const spin360 = /360|spin|giro|girar|turntable|rota[çc][aã]o/.test(promptLower);
    doc.objects.push({ id: "packaging-group", name: "Conjunto da embalagem", type: "group", position: [0, 1.52, 0], rotation: [0, spin360 ? 0 : -18, 0] });
    if (hint.kind === "bottle") {
      doc.objects.push(
        { id: "pack-body", name: "Corpo da garrafa", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.62, radiusBottom: 0.82, height: 2.15, radialSegments: 72 } }, materialId: "packBody", position: [0, 0, 0] },
        { id: "pack-shoulder", name: "Ombro", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.34, radiusBottom: 0.62, height: 0.5, radialSegments: 64 } }, materialId: "packBody", position: [0, 1.32, 0] },
        { id: "pack-neck", name: "Gargalo", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.3, radiusBottom: 0.34, height: 0.34, radialSegments: 48 } }, materialId: "packBody", position: [0, 1.72, 0] },
        { id: "pack-cap", name: "Tampa", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.38, radiusBottom: 0.38, height: 0.46, radialSegments: 48 } }, materialId: "packCap", position: [0, 2.12, 0] },
        { id: "pack-label", name: "Rótulo", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "packLabel", position: [0, -0.05, 0.84] },
      );
    } else if (hint.kind === "jar") {
      doc.objects.push(
        { id: "pack-body", name: "Pote", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.98, radiusBottom: 0.92, height: 1.25, radialSegments: 72 } }, materialId: "packBody", position: [0, 0, 0] },
        { id: "pack-shoulder", name: "Borda", type: "torus", parentId: "packaging-group", geometry: { type: "torus", params: { radius: 0.96, tube: 0.08, radialSegments: 20, tubularSegments: 96 } }, materialId: "packCap", position: [0, 0.62, 0], rotation: [90, 0, 0] },
        { id: "pack-cap", name: "Tampa", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 1.02, radiusBottom: 1.02, height: 0.4, radialSegments: 64 } }, materialId: "packCap", position: [0, 0.86, 0] },
        { id: "pack-label", name: "Rótulo", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "packLabel", position: [0, -0.06, 0.96] },
      );
    } else if (hint.kind === "can") {
      doc.objects.push(
        { id: "pack-body", name: "Lata", type: "cylinder", parentId: "packaging-group", geometry: { type: "cylinder", params: { radiusTop: 0.78, radiusBottom: 0.78, height: 2.0, radialSegments: 72 } }, materialId: "packBody", position: [0, 0, 0] },
        { id: "pack-cap", name: "Aro superior", type: "torus", parentId: "packaging-group", geometry: { type: "torus", params: { radius: 0.78, tube: 0.05, radialSegments: 16, tubularSegments: 96 } }, materialId: "packCap", position: [0, 1.0, 0], rotation: [90, 0, 0] },
        { id: "pack-base", name: "Aro inferior", type: "torus", parentId: "packaging-group", geometry: { type: "torus", params: { radius: 0.78, tube: 0.05, radialSegments: 16, tubularSegments: 96 } }, materialId: "packCap", position: [0, -1.0, 0], rotation: [90, 0, 0] },
        { id: "pack-label", name: "Rótulo", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "packLabel", position: [0, 0, 0.79] },
      );
    } else if (hint.kind === "device") {
      doc.objects.push(
        { id: "pack-body", name: "Dispositivo", type: "roundedbox", parentId: "packaging-group", geometry: { type: "roundedbox", params: { width: 1.52, height: 2.05, depth: 0.42, radius: 0.1 } }, materialId: "packBody", position: [0, 0, 0] },
        { id: "pack-cap", name: "Detalhe", type: "roundedbox", parentId: "packaging-group", geometry: { type: "roundedbox", params: { width: 0.42, height: 0.08, depth: 0.12, radius: 0.03 } }, materialId: "packCap", position: [0, 0.96, 0.18] },
        { id: "pack-label", name: "Rótulo", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "packLabel", position: [0, -0.04, 0.215] },
      );
    } else {
      doc.objects.push(
        { id: "pack-body", name: "Caixa", type: "roundedbox", parentId: "packaging-group", geometry: { type: "roundedbox", params: { width: 1.62, height: 2.15, depth: 0.78, radius: 0.06 } }, materialId: "packBody", position: [0, 0, 0] },
        { id: "pack-cap", name: "Selo", type: "roundedbox", parentId: "packaging-group", geometry: { type: "roundedbox", params: { width: 1.64, height: 0.12, depth: 0.8, radius: 0.04 } }, materialId: "packCap", position: [0, 1.02, 0] },
        { id: "pack-label", name: "Rótulo", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "packLabel", position: [0, -0.06, 0.4] },
        { id: "pack-side-label", name: "Rótulo lateral", type: "plane", parentId: "packaging-group", geometry: { type: "plane", params: { width: 0.66, height: hint.labelHeight * 0.82 } }, materialId: "packLabel", position: [0.815, -0.06, 0], rotation: [0, 90, 0] },
      );
    }
    addStage({ floorSize: 16 });
    doc.objects.push({ id: "dust", name: "Partículas", type: "particles", params: { count: 420, radius: 6, size: 0.03, color: palette.accent, accent: palette.secondary, opacity: 0.55, shape: "sphere", seed: seed + 17 } });
    doc.lights = buildThreeLightingPreset("product", palette, [0, 1.5, 0]);
    doc.camera = { fov: 34, position: [3.4, 2.3, 7.6], target: [0, 1.5, 0], near: 0.05, far: 200 };
    if (spin360) addSpin(doc, "packaging-group", "rotation", [0, 0, 0], [0, 360, 0], 0, durationSeconds, "linear");
    else doc.animations.push({ id: "pack-turn", targetType: "object", targetId: "packaging-group", property: "rotation", keyframes: [kf(0, [0, -22, 0], "easeInOut"), kf(durationSeconds * 0.5, [0, 0, 0], "easeInOut"), kf(durationSeconds, [0, 20, 0], "easeInOut")] });
    doc.animations.push(
      { id: "camera-pack", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [3.7, 2.3, 7.9], "easeOut"), kf(durationSeconds, [2.8, 2.0, 6.9], "easeInOut")] },
      { id: "dust-drift", targetType: "object", targetId: "dust", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 32, 0], "linear")] },
    );
    addOverlayElements(doc, [
      ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.0, durationSeconds * 0.45), position: "bottom-right" as const }] : []),
      ...(mandatory ? [{ role: "legal", text: mandatory, start: Math.max(0.8, durationSeconds * 0.2), position: "bottom-left" as const }] : []),
    ]);
  } else if (template === "commercial" || template === "product") {
    const hint = productGeometryHint(promptText);
    const productTitle = textValue(brief, ["product", "productName", "title", "headline"], brandName);
    const productSub = subhead || offer || "";
    const productFooter = mandatory || offer || "";
    doc.materials.productBody = { id: "productBody", type: "physical", color: palette.primary, metalness: 0.25, roughness: 0.22, clearcoat: 0.85, clearcoatRoughness: 0.16, envMapIntensity: 1.1 };
    doc.materials.productCap = { id: "productCap", type: "physical", color: palette.accent, metalness: 0.95, roughness: 0.16, clearcoat: 0.5, clearcoatRoughness: 0.12 };
    doc.materials.productLabel = makeLabelMaterial("productLabel", {
      logoAsset, title: productTitle, subtitle: productSub, footer: productFooter, palette, titleScale: 0.115, subtitleScale: 0.048,
      width: labelW, height: Math.round(labelW * (hint.labelHeight / hint.labelWidth)), roughness: 0.62, clearcoat: 0.1, background: palette.background,
    });
    const spin360 = /360|spin|giro|girar|turntable|rota[çc][aã]o/.test(promptLower) || template === "product";
    doc.objects.push({ id: "product-group", name: "Produto", type: "group", position: [0, 1.55, 0], rotation: [0, -14, 0] });
    if (hint.kind === "bottle" || hint.kind === "jar" || hint.kind === "can") {
      const bodyHeight = hint.kind === "jar" ? 1.25 : hint.kind === "can" ? 2.0 : 2.15;
      const bodyRadius = hint.kind === "jar" ? 0.95 : hint.kind === "can" ? 0.78 : 0.82;
      doc.objects.push(
        { id: "product-body", name: "Corpo", type: "cylinder", parentId: "product-group", geometry: { type: "cylinder", params: { radiusTop: bodyRadius, radiusBottom: bodyRadius * (hint.kind === "bottle" ? 1.06 : 1), height: bodyHeight, radialSegments: 80 } }, materialId: "productBody", position: [0, 0, 0] },
        { id: "product-cap", name: "Tampa", type: "cylinder", parentId: "product-group", geometry: { type: "cylinder", params: { radiusTop: hint.kind === "jar" ? 1.0 : 0.4, radiusBottom: hint.kind === "jar" ? 1.0 : 0.4, height: hint.kind === "jar" ? 0.34 : 0.44, radialSegments: 56 } }, materialId: "productCap", position: [0, bodyHeight / 2 + (hint.kind === "jar" ? 0.17 : 0.3), 0] },
        { id: "product-ring", name: "Anel de marca", type: "torus", parentId: "product-group", geometry: { type: "torus", params: { radius: bodyRadius + 0.015, tube: 0.035, radialSegments: 16, tubularSegments: 96 } }, materialId: "productCap", position: [0, -bodyHeight / 2 + 0.16, 0], rotation: [90, 0, 0] },
        { id: "product-label", name: "Rótulo", type: "plane", parentId: "product-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "productLabel", position: [0, -0.06, bodyRadius + 0.012] },
      );
    } else if (hint.kind === "device") {
      doc.objects.push(
        { id: "product-body", name: "Dispositivo", type: "roundedbox", parentId: "product-group", geometry: { type: "roundedbox", params: { width: 1.52, height: 2.08, depth: 0.4, radius: 0.11 } }, materialId: "productBody", position: [0, 0, 0] },
        { id: "product-cap", name: "Detalhe", type: "roundedbox", parentId: "product-group", geometry: { type: "roundedbox", params: { width: 0.48, height: 0.09, depth: 0.12, radius: 0.03 } }, materialId: "productCap", position: [0, 0.98, 0.17] },
        { id: "product-label", name: "Rótulo", type: "plane", parentId: "product-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "productLabel", position: [0, -0.05, 0.205] },
      );
    } else {
      doc.objects.push(
        { id: "product-body", name: "Caixa do produto", type: "roundedbox", parentId: "product-group", geometry: { type: "roundedbox", params: { width: 1.66, height: 2.1, depth: 0.72, radius: 0.09 } }, materialId: "productBody", position: [0, 0, 0] },
        { id: "product-cap", name: "Selo", type: "roundedbox", parentId: "product-group", geometry: { type: "roundedbox", params: { width: 1.68, height: 0.11, depth: 0.74, radius: 0.035 } }, materialId: "productCap", position: [0, 1.0, 0] },
        { id: "product-label", name: "Rótulo", type: "plane", parentId: "product-group", geometry: { type: "plane", params: { width: hint.labelWidth, height: hint.labelHeight } }, materialId: "productLabel", position: [0, -0.05, 0.372] },
      );
    }
    addStage({ floorSize: 18, backdrop: template === "commercial" });
    doc.objects.push(
      { id: "arch-left", name: "Pilar esquerdo", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 0.42, height: 5.2, depth: 0.42, radius: 0.08 } }, materialId: "darkGloss", position: [-3.9, 2.3, -2.9] },
      { id: "arch-right", name: "Pilar direito", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 0.42, height: 5.2, depth: 0.42, radius: 0.08 } }, materialId: "darkGloss", position: [3.9, 2.3, -2.9] },
      { id: "dust", name: "Partículas", type: "particles", params: { count: template === "commercial" ? 900 : 520, radius: 7, size: 0.032, color: palette.accent, accent: palette.secondary, opacity: 0.62, shape: "sphere", seed: seed + 23 } },
    );
    doc.lights = buildThreeLightingPreset(template === "commercial" ? "cinematic" : "product", palette, [0, 1.5, 0]);
    doc.effects = buildThreeEffectsPreset(template === "commercial" ? "cinematic" : "product");
    doc.camera = { fov: template === "commercial" ? 33 : 35, position: [6.8, 3.3, 9.8], target: [0, 1.55, 0], near: 0.05, far: 240 };
    if (spin360) addSpin(doc, "product-group", "rotation", [0, 0, 0], [0, 360, 0], 0, durationSeconds, "linear");
    else doc.animations.push({ id: "product-turn", targetType: "object", targetId: "product-group", property: "rotation", keyframes: [kf(0, [0, -20, 0], "easeInOut"), kf(durationSeconds * 0.5, [0, 0, 0], "easeInOut"), kf(durationSeconds, [0, 18, 0], "easeInOut")] });
    if (template === "commercial") {
      doc.animations.push(
        { id: "camera-commercial", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [7.4, 3.8, 10.4], "easeOut"), kf(durationSeconds * 0.45, [3.6, 2.4, 6.2], "easeInOut"), kf(durationSeconds, [5.2, 2.7, 7.6], "easeInOut")] },
        { id: "camera-commercial-target", targetType: "camera", targetId: "camera", property: "target", keyframes: [kf(0, [0, 1.5, 0], "easeInOut"), kf(durationSeconds * 0.45, [0, 1.55, 0], "easeInOut"), kf(durationSeconds, [0, 1.5, 0], "easeInOut")] },
        { id: "camera-commercial-fov", targetType: "camera", targetId: "camera", property: "fov", keyframes: [kf(0, 36, "easeInOut"), kf(durationSeconds * 0.45, 31, "easeInOut"), kf(durationSeconds, 34, "easeInOut")] },
        { id: "light-key-sweep", targetType: "light", targetId: "key", property: "position", keyframes: [kf(0, [5.5, 6.5, 4.8], "easeInOut"), kf(durationSeconds * 0.5, [2.5, 6.0, 5.4], "easeInOut"), kf(durationSeconds, [4.6, 5.6, 4.2], "easeInOut")] },
        { id: "dust-drift", targetType: "object", targetId: "dust", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 48, 0], "linear")] },
      );
      addOverlayElements(doc, [
        ...(textValue(brief, ["eyebrow", "kicker"], brandName) ? [{ role: "eyebrow", text: textValue(brief, ["eyebrow", "kicker"], brandName), start: 0.35, duration: Math.max(0.8, durationSeconds - 0.85), position: "top-left" as const }] : []),
        ...(headline ? [{ role: "headline", text: headline, start: 0.55, duration: Math.max(0.8, durationSeconds - 0.95), position: "bottom-left" as const }] : []),
        ...(subhead || offer ? [{ role: "subtitle", text: subhead || offer, start: 0.95, duration: Math.max(0.8, durationSeconds - 1.35), position: "bottom-left" as const }] : []),
        ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.4, durationSeconds * 0.62), position: "bottom-right" as const }] : []),
      ]);
    } else {
      doc.animations.push(
        { id: "camera-product", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [6.9, 3.3, 9.8], "easeOut"), kf(durationSeconds, [4.4, 2.5, 7.4], "easeInOut")] },
        { id: "dust-drift", targetType: "object", targetId: "dust", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 36, 0], "linear")] },
      );
      if (headline || subhead || cta) {
        addOverlayElements(doc, [
          ...(headline ? [{ role: "headline", text: headline, start: 0.45, duration: Math.max(0.8, durationSeconds - 0.7), position: "bottom-left" as const }] : []),
          ...(subhead || offer ? [{ role: "subtitle", text: subhead || offer, start: 0.85, duration: Math.max(0.8, durationSeconds - 1.0), position: "bottom-left" as const }] : []),
          ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.2, durationSeconds * 0.58), position: "bottom-right" as const }] : []),
        ]);
      }
    }
  } else if (template === "environment") {
    doc.environment.fog = { color: palette.background, near: 10, far: 36 };
    doc.environment.skyColor = lightenHex(palette.primary, 0.2);
    doc.environment.groundColor = darkenHex(palette.background, 0.4);
    doc.materials.column = { id: "column", type: "physical", color: mixHex(palette.surface, palette.background, 0.35), metalness: 0.5, roughness: 0.32, clearcoat: 0.3 };
    doc.materials.portal = { id: "portal", type: "physical", color: palette.accent, metalness: 0.9, roughness: 0.16, emissive: palette.accent, emissiveIntensity: 1.3, clearcoat: 0.4 };
    doc.materials.portalCore = {
      id: "portalCore", type: "shader", color: palette.secondary, accent: palette.accent,
      uniforms: { uColor: palette.primary, uAccent: palette.secondary },
      fragmentShader: "uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; varying vec3 vNormal; varying vec3 vPosition; void main(){ float wave = 0.5 + 0.5 * sin(vPosition.y * 3.5 + uTime * 1.4 + vNormal.x * 2.0); vec3 col = mix(uColor, uAccent, wave); float rim = pow(1.0 - abs(vNormal.z), 2.2); gl_FragColor = vec4(col * (0.55 + rim * 1.5), 1.0); }",
    };
    doc.objects.push(
      { id: "floor", name: "Piso", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 22, height: 0.2, depth: 22, radius: 0.1 } }, materialId: "floor", position: [0, -0.34, 0], receiveShadow: true, castShadow: false },
      { id: "columns", name: "Colunas", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 0.5, height: 5.6, depth: 0.5, radius: 0.09 } }, materialId: "column", position: [-5.4, 2.5, -3.2], instances: { mode: "line", count: 7, spacing: 1.8, seed: seed + 4, rotationY: 0 } },
      { id: "portal-ring", name: "Portal", type: "torus", geometry: { type: "torus", params: { radius: 2.35, tube: 0.16, radialSegments: 40, tubularSegments: 200 } }, materialId: "portal", position: [0, 2.05, -2.4] },
      { id: "portal-core", name: "Núcleo do portal", type: "sphere", geometry: { type: "sphere", params: { radius: 1.55, widthSegments: 72, heightSegments: 48 } }, materialId: "portalCore", position: [0, 2.05, -2.35] },
      { id: "plinth", name: "Altar", type: "cylinder", geometry: { type: "cylinder", params: { radiusTop: 1.5, radiusBottom: 1.72, height: 0.34, radialSegments: 80 } }, materialId: "pedestal", position: [0, -0.07, 1.6] },
      { id: "emblem", name: "Emblema", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 1.25, height: 0.55, depth: 0.14, radius: 0.08 } }, materialId: "gold", position: [0, 0.36, 1.6] },
      { id: "orb", name: "Orbe", type: "icosahedron", geometry: { type: "icosahedron", params: { radius: 0.42, detail: 2 } }, materialId: "glass", position: [0, 1.45, 1.6] },
      { id: "dust", name: "Partículas", type: "particles", params: { count: template === "environment" ? 1600 : 900, radius: 9, size: 0.045, color: palette.accent, accent: palette.secondary, opacity: 0.7, shape: "sphere", seed: seed + 31 } },
    );
    doc.lights = buildThreeLightingPreset("neon", palette, [0, 1.8, 0]);
    doc.effects = buildThreeEffectsPreset("neon");
    doc.camera = { fov: 40, position: [7.2, 3.4, 9.5], target: [0, 1.8, -0.4], near: 0.05, far: 260 };
    doc.animations.push(
      { id: "camera-env", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [7.8, 3.8, 9.8], "easeInOut"), kf(durationSeconds * 0.5, [0.6, 2.9, 9.0], "easeInOut"), kf(durationSeconds, [-6.8, 3.4, 9.4], "easeInOut")] },
      { id: "portal-spin", targetType: "object", targetId: "portal-ring", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 0, 120], "linear")] },
      { id: "orb-spin", targetType: "object", targetId: "orb", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 240, 0], "linear")] },
      { id: "orb-hover", targetType: "object", targetId: "orb", property: "position", keyframes: [kf(0, [0, 1.45, 1.6], "easeInOut"), kf(durationSeconds * 0.5, [0, 1.72, 1.6], "easeInOut"), kf(durationSeconds, [0, 1.45, 1.6], "easeInOut")] },
      { id: "dust-drift", targetType: "object", targetId: "dust", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 50, 0], "linear")] },
    );
    addOverlayElements(doc, [
      ...(headline && headline !== brandName ? [{ role: "headline", text: headline, start: 0.55, duration: Math.max(0.8, durationSeconds * 0.55), position: "bottom-left" as const }] : []),
      ...(subhead || offer ? [{ role: "subtitle", text: subhead || offer, start: 0.9, position: "bottom-left" as const }] : []),
      ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.4, durationSeconds * 0.58), position: "bottom-right" as const }] : []),
    ]);
  } else if (template === "data") {
    const sourceData = Array.isArray(input.data) ? input.data : arr(brief.data).length > 0 ? arr(brief.data) : arr(brief.metrics);
    const entries: Array<{ label: string; value: number }> = [];
    for (const entry of sourceData.slice(0, 8)) {
      const e = rec(entry);
      const label = str(e.label ?? e.name, "").slice(0, 40);
      const value = num(e.value ?? e.amount, NaN);
      if (label && Number.isFinite(value)) entries.push({ label, value: Math.max(0, value) });
    }
    if (entries.length === 0) {
      for (const [i, fallback] of [42, 68, 55, 86, 74].entries()) entries.push({ label: `Indicador ${i + 1}`, value: fallback });
    }
    const maxVal = Math.max(1, ...entries.map((e) => e.value));
    const count = entries.length;
    const barWidth = 0.62;
    const gap = 0.36;
    const totalW = count * barWidth + (count - 1) * gap;
    const startX = -totalW / 2 + barWidth / 2;
    const colorCycle = [palette.primary, palette.secondary, palette.accent, lightenHex(palette.primary, 0.25)];
    doc.materials.bar0 = { id: "bar0", type: "physical", color: colorCycle[0], metalness: 0.35, roughness: 0.25, clearcoat: 0.6, emissive: colorCycle[0], emissiveIntensity: 0.12 };
    doc.materials.bar1 = { id: "bar1", type: "physical", color: colorCycle[1], metalness: 0.35, roughness: 0.25, clearcoat: 0.6, emissive: colorCycle[1], emissiveIntensity: 0.12 };
    doc.materials.bar2 = { id: "bar2", type: "physical", color: colorCycle[2], metalness: 0.4, roughness: 0.24, clearcoat: 0.6, emissive: colorCycle[2], emissiveIntensity: 0.14 };
    doc.materials.bar3 = { id: "bar3", type: "physical", color: colorCycle[3], metalness: 0.35, roughness: 0.25, clearcoat: 0.6, emissive: colorCycle[3], emissiveIntensity: 0.12 };
    doc.objects.push(
      { id: "stage-base", name: "Base", type: "roundedbox", geometry: { type: "roundedbox", params: { width: Math.max(6, totalW + 2.4), height: 0.22, depth: 3.6, radius: 0.12 } }, materialId: "pedestal", position: [0, -0.15, 0] },
      { id: "floor", name: "Piso", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 20, height: 0.16, depth: 20, radius: 0.08 } }, materialId: "floor", position: [0, -0.36, 0], castShadow: false, receiveShadow: true },
      { id: "grid-back", name: "Painel de fundo", type: "roundedbox", geometry: { type: "roundedbox", params: { width: Math.max(7, totalW + 3), height: 4.8, depth: 0.24, radius: 0.1 } }, materialId: "darkGloss", position: [0, 2.2, -2.0], castShadow: false },
      { id: "dust", name: "Partículas", type: "particles", params: { count: 380, radius: 6.5, size: 0.03, color: palette.accent, accent: palette.secondary, opacity: 0.5, seed: seed + 43 } },
    );
    entries.forEach((entry, i) => {
      const height = round2(0.65 + (entry.value / maxVal) * 3.1);
      doc.objects.push({
        id: `bar-${i + 1}`, name: `Barra: ${entry.label}`, type: "roundedbox",
        geometry: { type: "roundedbox", params: { width: barWidth, height: 1, depth: 0.72, radius: 0.07 } },
        materialId: `bar${i % 4}`, position: [round2(startX + i * (barWidth + gap)), round2(-0.04 + height / 2), 0], scale: [1, 0.02, 1],
      });
      const start = 0.25 + i * Math.min(0.16, 0.9 / Math.max(1, count));
      doc.animations.push({ id: `bar-grow-${i + 1}`, targetType: "object", targetId: `bar-${i + 1}`, property: "scale", keyframes: [kf(start, [1, 0.02, 1], "backOut"), kf(start + 1.05, [1, height, 1], "backOut")] });
      doc.animations.push({ id: `bar-glow-${i + 1}`, targetType: "material", targetId: `bar${i % 4}`, property: "emissiveIntensity", keyframes: [kf(start, 0.08), kf(start + 0.8, 0.36), kf(durationSeconds, 0.16)] });
    });
    doc.lights = buildThreeLightingPreset("product", palette, [0, 1.5, 0]);
    doc.effects = buildThreeEffectsPreset("clean");
    doc.camera = { fov: 36, position: [1.2, 3.0, 8.6], target: [0, 1.5, 0], near: 0.05, far: 200 };
    doc.animations.push(
      { id: "camera-data", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [3.6, 3.1, 8.9], "easeOut"), kf(durationSeconds, [-2.8, 2.7, 8.3], "easeInOut")] },
      { id: "dust-drift", targetType: "object", targetId: "dust", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 28, 0], "linear")] },
    );
    const metricsText = entries.map((e) => `${e.label}: ${e.value}`).join("  ·  ");
    addOverlayElements(doc, [
      ...(headline ? [{ role: "headline", text: headline, start: 0.35, duration: Math.max(0.8, durationSeconds - 0.85), position: "top-left" as const }] : []),
      ...(subhead ? [{ role: "subtitle", text: subhead, start: 0.65, duration: Math.max(0.8, durationSeconds - 0.9), position: "bottom-left" as const }] : []),
      ...(metricsText ? [{ role: "metric", text: metricsText, start: 0.9, duration: Math.max(0.8, durationSeconds - 1.1), position: "bottom-left" as const }] : []),
      ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.2, durationSeconds * 0.55), position: "bottom-right" as const }] : []),
    ]);
  } else {
    // abstract / default
    const shaderMaterial: ThreeMaterialSpec = {
      id: "energy", type: "shader", color: palette.primary, accent: palette.secondary,
      uniforms: { uColor: palette.primary, uAccent: palette.secondary },
      fragmentShader: "uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; varying vec3 vNormal; varying vec3 vPosition; void main(){ float band = 0.5 + 0.5 * sin(vPosition.y * 2.6 + uTime * 2.2 + vNormal.x * 3.0); float glow = pow(0.5 + 0.5 * vNormal.z, 1.8); vec3 col = mix(uColor, uAccent, band); col += glow * 0.35; gl_FragColor = vec4(col, 1.0); }",
    };
    doc.materials.energy = shaderMaterial;
    doc.objects.push(
      { id: "floor", name: "Piso", type: "roundedbox", geometry: { type: "roundedbox", params: { width: 18, height: 0.16, depth: 18, radius: 0.08 } }, materialId: "floor", position: [0, -0.5, 0], castShadow: false, receiveShadow: true },
      { id: "energy-knot", name: "Nó de energia", type: "torusknot", geometry: { type: "torusknot", params: { radius: 1.75, tube: 0.46, tubularSegments: 180, radialSegments: 32, p: 2, q: 3 } }, materialId: "energy", position: [0, 1.7, 0] },
      { id: "energy-ring", name: "Anel", type: "torus", geometry: { type: "torus", params: { radius: 3.0, tube: 0.05, radialSegments: 24, tubularSegments: 200 } }, materialId: "gold", position: [0, 1.7, 0], rotation: [72, 0, 0] },
      { id: "energy-spheres", name: "Satélites", type: "sphere", geometry: { type: "sphere", params: { radius: 0.2, widthSegments: 28, heightSegments: 20 } }, materialId: "glass", position: [0, 1.7, 0], instances: { mode: "ring", count: 8, radius: 3.5, seed: seed + 5, y: 0 } },
      { id: "dust", name: "Partículas", type: "particles", params: { count: 1800, radius: 8, size: 0.05, color: palette.primary, accent: palette.secondary, opacity: 0.76, seed: seed + 57 } },
    );
    doc.lights = buildThreeLightingPreset("neon", palette, [0, 1.7, 0]);
    doc.effects = buildThreeEffectsPreset("neon");
    doc.camera = { fov: 38, position: [5.8, 3.2, 8.6], target: [0, 1.65, 0], near: 0.05, far: 220 };
    doc.animations.push(
      { id: "knot-rotate", targetType: "object", targetId: "energy-knot", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 180, 90], "linear")] },
      { id: "ring-rotate", targetType: "object", targetId: "energy-ring", property: "rotation", keyframes: [kf(0, [72, 0, 0], "linear"), kf(durationSeconds, [72, 0, 360], "linear")] },
      { id: "satellites-rotate", targetType: "object", targetId: "energy-spheres", property: "rotation", keyframes: [kf(0, [0, 0, 0], "linear"), kf(durationSeconds, [0, 360, 0], "linear")] },
      { id: "camera-orbit", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [6.4, 3.4, 8.8], "easeInOut"), kf(durationSeconds * 0.5, [0, 2.8, 9.8], "easeInOut"), kf(durationSeconds, [-6.2, 3.3, 8.6], "easeInOut")] },
    );
    addOverlayElements(doc, [
      ...(headline && headline !== brandName ? [{ role: "headline", text: headline, start: 0.45, position: "bottom-left" as const }] : []),
      ...(subhead || offer ? [{ role: "subtitle", text: subhead || offer, start: 0.8, position: "bottom-left" as const }] : []),
      ...(cta ? [{ role: "cta", text: cta, start: Math.max(1.2, durationSeconds * 0.55), position: "bottom-right" as const }] : []),
    ]);
  }

  // Merge explicit overlay from input when provided.
  if (input.overlay !== undefined && input.overlay !== null) {
    if (Array.isArray(input.overlay)) {
      doc.overlay = normalizeOverlay(input.overlay, durationSeconds);
    } else {
      const o = rec(input.overlay);
      const custom = normalizeOverlay([
        ...(str(o.eyebrow) ? [{ role: "eyebrow", text: str(o.eyebrow), start: 0.3, position: "top-left" }] : []),
        ...(str(o.headline) ? [{ role: "headline", text: str(o.headline), start: 0.5, duration: Math.max(0.8, durationSeconds * 0.6), position: "bottom-left" }] : []),
        ...(str(o.subtitle) ? [{ role: "subtitle", text: str(o.subtitle), start: 0.85, position: "bottom-left" }] : []),
        ...(str(o.cta) ? [{ role: "cta", text: str(o.cta), start: Math.max(1.2, durationSeconds * 0.6), position: "bottom-right" }] : []),
      ], durationSeconds);
      if (custom.length > 0) doc.overlay = custom;
    }
  }

  // Motion pacing adjustments (dynamic speeds camera/rotations up slightly; calm softens).
  if (dynamic || slow) {
    const factor = dynamic ? 1.18 : 0.86;
    for (const anim of doc.animations) {
      if (anim.targetType !== "camera") continue;
      for (const frame of anim.keyframes) {
        if (anim.property === "position" && Array.isArray(frame.value)) {
          const v = frame.value as number[];
          frame.value = [round3(v[0] * factor), round3(v[1] * (1 + (factor - 1) * 0.4)), round3(v[2] * factor)];
        }
      }
    }
  }

  const result = normalizeThreeScene(doc, { name, width, height, fps, durationSeconds });
  result.sourceHash = hashThreeScene(result);
  return result;
}

function hashSeed(value: string): number {
  const buf = createHash("sha256").update(value).digest();
  return (buf.readUInt32BE(0) % 2_000_000_000) + 1;
}

// ---------------------------------------------------------------------------
// Structured incremental edits & natural language
// ---------------------------------------------------------------------------

export interface ThreeEditResult {
  doc: ThreeSceneDocument;
  changed: Array<{ type: string; target: string | null; summary?: string }>;
  preserved: { objects: number; materials: number; lights: number; effects: number; animations: number; overlay: number; assets: number };
  warnings: string[];
}

function mergeRecord(base: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object" && !Array.isArray(out[key])) {
      out[key] = mergeRecord(rec(out[key]), rec(value));
    } else {
      out[key] = value;
    }
  }
  return out;
}

const MATERIAL_PROP_KEYS = ["color", "metalness", "roughness", "emissive", "emissiveIntensity", "transmission", "thickness", "ior", "clearcoat", "clearcoatRoughness", "sheen", "sheenColor", "iridescence", "opacity", "transparent", "flatShading", "wireframe", "side", "envMapIntensity", "toneMapped", "map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap"];

function extractMaterialPatch(source: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const container = source.material && typeof source.material === "object" && !Array.isArray(source.material) ? rec(source.material) : source;
  for (const key of MATERIAL_PROP_KEYS) {
    if (key === "label" && container.label && typeof container.label === "object") { patch.label = rec(container.label); continue; }
    if (container[key] !== undefined) patch[key] = container[key];
  }
  if (source.label && typeof source.label === "object") patch.label = { ...rec(patch.label), ...rec(source.label) };
  if (source.props && typeof source.props === "object") return { ...patch, ...extractMaterialPatch(rec(source.props)) };
  return patch;
}

function uniqueId(base: string, existing: Set<string>): string {
  if (!existing.has(base)) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base}-${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

export function applyThreeEdits(input: ThreeSceneDocument | Record<string, unknown>, operationsRaw: unknown[]): ThreeEditResult {
  let doc = normalizeThreeScene(JSON.parse(JSON.stringify(input)) as Record<string, unknown>);
  const warnings: string[] = [];
  const changed: Array<{ type: string; target: string | null; summary?: string }> = [];
  const ops = arr(operationsRaw).map((entry) => rec(entry));
  const before = { objects: doc.objects.length, materials: Object.keys(doc.materials).length, lights: doc.lights.length, effects: doc.effects.length, animations: doc.animations.length, overlay: doc.overlay.length, assets: doc.assets.length };
  const touched = { objects: new Set<string>(), materials: new Set<string>(), lights: new Set<string>(), effects: new Set<string>(), animations: new Set<string>(), overlay: false, assets: false };

  for (const op of ops) {
    const rawType = str(op.type).toLowerCase();
    const typeAliases: Record<string, string> = {
      apply_material: "set_material", material: "set_material", set_lighting: "apply_lighting_preset", lighting_preset: "apply_lighting_preset",
      effects: "set_effects", apply_effects: "apply_effects_preset", camera_animate: "animate_camera", set_camera_animation: "animate_camera",
      set_background: "set_environment", update_camera: "set_camera", duration: "set_duration", set_overlay_text: "set_overlay",
    };
    const type = typeAliases[rawType] || rawType;
    const target = str(op.target ?? op.id ?? op.objectId ?? op.materialId ?? op.lightId ?? op.effectId ?? op.animationId ?? op.assetId) || null;

    if (type === "add_object") {
      const rawObj = rec(op.object ?? op);
      delete rawObj.type_op;
      const existingIds = new Set(doc.objects.map((o) => o.id));
      const baseId = slug(str(rawObj.id || rawObj.name || `object-${doc.objects.length + 1}`), `object-${doc.objects.length + 1}`);
      const id = uniqueId(baseId, existingIds);
      const obj = normalizeObject({ ...rawObj, id, type: rawObj.type && rawObj.type !== "add_object" ? rawObj.type : (str(op.objectType) || rawObj.type || "box") }, id);
      if (obj.materialId && !doc.materials[obj.materialId]) obj.materialId = "default";
      doc.objects.push(obj);
      touched.objects.add(obj.id);
      changed.push({ type, target: obj.id, summary: `Objeto ${obj.type} adicionado` });
    } else if (type === "remove_object") {
      const id = slug(str(op.id ?? op.target ?? op.objectId), "");
      if (!id) { warnings.push("remove_object sem objectId."); continue; }
      const exists = doc.objects.some((o) => o.id === id);
      if (!exists) { warnings.push(`Objeto ${id} não encontrado.`); continue; }
      const removeSet = new Set<string>([id]);
      // Remove descendants recursively.
      let grew = true;
      while (grew) {
        grew = false;
        for (const o of doc.objects) if (o.parentId && removeSet.has(o.parentId) && !removeSet.has(o.id)) { removeSet.add(o.id); grew = true; }
      }
      doc.objects = doc.objects.filter((o) => !removeSet.has(o.id));
      doc.animations = doc.animations.filter((a) => !(a.targetType === "object" && removeSet.has(a.targetId)));
      for (const rid of removeSet) touched.objects.add(rid);
      changed.push({ type, target: id, summary: `Objeto removido (${removeSet.size} nó(s))` });
    } else if (type === "update_object") {
      const id = slug(str(op.objectId ?? op.target ?? op.id), "");
      const index = doc.objects.findIndex((o) => o.id === id);
      if (index < 0) { warnings.push(`Objeto ${id || "(vazio)"} não encontrado para update_object.`); continue; }
      const patch = rec(op.patch ?? op.object ?? op);
      const merged = mergeRecord(doc.objects[index] as unknown as Record<string, unknown>, patch);
      merged.id = doc.objects[index]!.id;
      if (patch.geometry && typeof patch.geometry === "object") merged.geometry = mergeRecord(rec(doc.objects[index]!.geometry), rec(patch.geometry));
      const next = normalizeObject(merged, doc.objects[index]!.id);
      if (next.materialId && !doc.materials[next.materialId]) next.materialId = doc.objects[index]!.materialId || "default";
      doc.objects[index] = next;
      touched.objects.add(next.id);
      changed.push({ type, target: next.id, summary: "Objeto atualizado" });
    } else if (type === "add_material") {
      const rawMat = rec(op.material ?? op);
      const existingIds = new Set(Object.keys(doc.materials));
      const baseId = slug(str(rawMat.id || op.materialId || `material-${existingIds.size + 1}`), `material-${existingIds.size + 1}`);
      const id = uniqueId(baseId, existingIds);
      doc.materials[id] = normalizeMaterial({ ...rawMat, id }, id);
      touched.materials.add(id);
      changed.push({ type, target: id, summary: "Material adicionado" });
    } else if (type === "remove_material") {
      const id = slug(str(op.materialId ?? op.target ?? op.id), "");
      if (!id || !doc.materials[id]) { warnings.push(`Material ${id || "(vazio)"} não encontrado.`); continue; }
      if (id === "default") { warnings.push("Material default não pode ser removido."); continue; }
      const users = doc.objects.filter((o) => o.materialId === id);
      if (users.length > 0) { warnings.push(`Material ${id} está em uso por ${users.length} objeto(s); remova/atualize os objetos antes.`); continue; }
      delete doc.materials[id];
      doc.animations = doc.animations.filter((a) => !(a.targetType === "material" && a.targetId === id));
      touched.materials.add(id);
      changed.push({ type, target: id, summary: "Material removido" });
    } else if (type === "set_material") {
      const opts = rec(op);
      const explicitMatId = slug(str(op.materialId ?? (op.material && rec(op.material).id) ?? ""), "");
      const objectId = slug(str(op.objectId ?? (op.material ? "" : op.target ?? "")), "");
      let matId = explicitMatId;
      let objectTargeted = false;
      if (!matId && objectId) {
        const obj = doc.objects.find((o) => o.id === objectId);
        if (!obj || !obj.materialId) { warnings.push(`Objeto ${objectId} não encontrado ou sem material.`); continue; }
        const shared = doc.objects.filter((o) => o.materialId === obj.materialId).length > 1;
        if (shared) {
          const newId = uniqueId(`${obj.materialId}-${objectId}`, new Set(Object.keys(doc.materials)));
          doc.materials[newId] = { ...doc.materials[obj.materialId]!, id: newId };
          obj.materialId = newId;
          matId = newId;
        } else {
          matId = obj.materialId;
        }
        objectTargeted = true;
      }
      if (!matId) {
        const raw = rec(op.material ?? op);
        const existingIds = new Set(Object.keys(doc.materials));
        matId = uniqueId(slug(str(raw.id ?? `material-${existingIds.size + 1}`), `material-${existingIds.size + 1}`), existingIds);
        doc.materials[matId] = normalizeMaterial({ ...raw, id: matId }, matId);
        changed.push({ type: "add_material+set_material", target: matId, summary: "Novo material criado e aplicado" });
        if (objectId) {
          const obj = doc.objects.find((o) => o.id === objectId);
          if (obj) { obj.materialId = matId; touched.objects.add(obj.id); }
        }
        touched.materials.add(matId);
        continue;
      }
      const existingMat = doc.materials[matId];
      if (!existingMat) { warnings.push(`Material ${matId} não encontrado.`); continue; }
      const patch = extractMaterialPatch(op);
      if (Object.keys(patch).length === 0) { warnings.push("set_material sem propriedades reconhecidas."); continue; }
      const merged = mergeRecord(existingMat as unknown as Record<string, unknown>, patch) as Record<string, unknown>;
      if (patch.label) merged.label = { ...rec(existingMat.label), ...rec(patch.label) };
      merged.id = matId;
      doc.materials[matId] = normalizeMaterial(merged, matId);
      touched.materials.add(matId);
      changed.push({ type, target: matId, summary: objectTargeted ? "Material do objeto atualizado (clone incremental)" : `Material atualizado: ${Object.keys(patch).join(", ").slice(0, 120)}` });
    } else if (type === "set_environment") {
      const rawPatch = rec(op.environment ?? op);
      const patch: Record<string, unknown> = { ...rawPatch };
      for (const key of ["background", "skyColor", "groundColor", "intensity", "asset", "fog"]) {
        if (op[key] !== undefined && patch[key] === undefined) patch[key] = op[key];
      }
      if (op.envType !== undefined && patch.type === undefined) patch.type = op.envType;
      if (op.preset) {
        const preset = str(op.preset).toLowerCase();
        const pal = doc.palette;
        if (preset === "studio") Object.assign(patch, { type: "gradient", background: pal.background, skyColor: lightenHex(pal.surface, 0.16), groundColor: darkenHex(pal.background, 0.35), intensity: 0.95 });
        else if (preset === "dark" || preset === "escuro") Object.assign(patch, { type: "color", background: darkenHex(pal.background, 0.25), intensity: 0.8 });
        else if (preset === "light" || preset === "claro") Object.assign(patch, { type: "gradient", background: "#f5f7fb", skyColor: "#ffffff", groundColor: "#cfd8e6", intensity: 1.1 });
        else if (preset === "neon") Object.assign(patch, { type: "gradient", background: darkenHex(pal.background, 0.2), skyColor: pal.primary, groundColor: darkenHex(pal.background, 0.5), intensity: 1.05 });
        else if (preset === "gradient" || preset === "gradiente") Object.assign(patch, { type: "gradient", background: pal.background, skyColor: lightenHex(pal.surface, 0.16), groundColor: darkenHex(pal.background, 0.35) });
        else if (["color", "room", "hdri"].includes(preset)) Object.assign(patch, { type: preset });
      }
      if (Object.keys(patch).length === 0) { warnings.push("set_environment sem propriedades."); continue; }
      const nextEnv = mergeRecord(doc.environment as unknown as Record<string, unknown>, patch);
      doc.environment = normalizeThreeScene({ ...doc, environment: nextEnv, assets: patch.asset ? [...doc.assets, { path: patch.asset, assetId: op.assetId, contentType: op.contentType, role: "hdri", filename: op.filename }] : doc.assets }).environment;
      if (patch.background) doc.background = normalizeHex(patch.background, doc.background);
      if (patch.asset) touched.assets = true;
      changed.push({ type, target: "environment", summary: `Ambiente atualizado: ${doc.environment.type}` });
    } else if (type === "apply_lighting_preset") {
      const preset = str(op.preset ?? op.lighting ?? op.value, "studio");
      if (!THREE_LIGHTING_PRESETS.includes(preset as never)) { warnings.push(`Preset de iluminação desconhecido: ${preset}. Use ${THREE_LIGHTING_PRESETS.join(", ")}.`); continue; }
      doc.lights = buildThreeLightingPreset(preset, doc.palette, doc.camera.target);
      doc.animations = doc.animations.filter((a) => a.targetType !== "light");
      touched.lights = new Set(doc.lights.map((l) => l.id));
      changed.push({ type, target: "lights", summary: `Iluminação: preset ${preset}` });
    } else if (type === "set_lights") {
      const rawLights = arr(op.lights);
      if (rawLights.length === 0) { warnings.push("set_lights sem lista de luzes."); continue; }
      doc.lights = rawLights.slice(0, THREE_SECURITY_LIMITS.maxLights).map((l, i) => normalizeLight(l, `light-${i + 1}`));
      doc.animations = doc.animations.filter((a) => a.targetType !== "light");
      touched.lights = new Set(doc.lights.map((l) => l.id));
      changed.push({ type, target: "lights", summary: `${doc.lights.length} luz(es) definidas` });
    } else if (type === "add_light") {
      const ids = new Set(doc.lights.map((l) => l.id));
      const raw = rec(op.light ?? op);
      const id = uniqueId(slug(str(raw.id || `light-${doc.lights.length + 1}`), `light-${doc.lights.length + 1}`), ids);
      const light = normalizeLight({ ...raw, id }, id);
      doc.lights.push(light);
      touched.lights.add(id);
      changed.push({ type, target: id, summary: "Luz adicionada" });
    } else if (type === "update_light" || type === "set_light") {
      const id = slug(str(op.lightId ?? op.target ?? op.id), "");
      const index = doc.lights.findIndex((l) => l.id === id);
      if (index < 0) { warnings.push(`Luz ${id || "(vazio)"} não encontrada.`); continue; }
      const raw = rec(op.light ?? op.patch ?? op);
      const merged = mergeRecord(doc.lights[index] as unknown as Record<string, unknown>, raw);
      merged.id = doc.lights[index]!.id;
      doc.lights[index] = normalizeLight(merged, doc.lights[index]!.id);
      touched.lights.add(doc.lights[index]!.id);
      changed.push({ type, target: doc.lights[index]!.id, summary: "Luz atualizada" });
    } else if (type === "remove_light") {
      const id = slug(str(op.lightId ?? op.target ?? op.id), "");
      const beforeLen = doc.lights.length;
      doc.lights = doc.lights.filter((l) => l.id !== id);
      if (doc.lights.length === beforeLen) { warnings.push(`Luz ${id} não encontrada.`); continue; }
      doc.animations = doc.animations.filter((a) => !(a.targetType === "light" && a.targetId === id));
      changed.push({ type, target: id, summary: "Luz removida" });
    } else if (type === "set_effects") {
      const rawEffects = arr(op.effects);
      doc.effects = rawEffects.slice(0, THREE_SECURITY_LIMITS.maxEffects).map((e, i) => normalizeEffect(e, `effect-${i + 1}`)).filter((e): e is ThreeEffectSpec => Boolean(e));
      doc.animations = doc.animations.filter((a) => a.targetType !== "effect");
      touched.effects = new Set(doc.effects.map((e) => e.id));
      changed.push({ type, target: "effects", summary: `${doc.effects.length} efeito(s) definidos` });
    } else if (type === "apply_effects_preset") {
      const preset = str(op.preset ?? op.effectsPreset ?? op.value, "product");
      if (!THREE_EFFECT_PRESETS.includes(preset as never)) { warnings.push(`Preset de efeitos desconhecido: ${preset}. Use ${THREE_EFFECT_PRESETS.join(", ")}.`); continue; }
      doc.effects = buildThreeEffectsPreset(preset);
      doc.animations = doc.animations.filter((a) => a.targetType !== "effect");
      touched.effects = new Set(doc.effects.map((e) => e.id));
      changed.push({ type, target: "effects", summary: `Efeitos: preset ${preset}` });
    } else if (type === "add_effect" || type === "update_effect") {
      const raw = rec(op.effect ?? op);
      const baseId = slug(str(raw.id || op.effectId || `effect-${doc.effects.length + 1}`), `effect-${doc.effects.length + 1}`);
      const effect = normalizeEffect({ ...raw, id: baseId }, baseId);
      if (!effect) { warnings.push("add_effect com tipo inválido."); continue; }
      const index = doc.effects.findIndex((e) => e.id === effect.id);
      if (index >= 0) doc.effects[index] = effect; else doc.effects.push(effect);
      touched.effects.add(effect.id);
      changed.push({ type, target: effect.id, summary: "Efeito atualizado" });
    } else if (type === "remove_effect") {
      const id = slug(str(op.effectId ?? op.target ?? op.id), "");
      const beforeLen = doc.effects.length;
      doc.effects = doc.effects.filter((e) => e.id !== id);
      if (doc.effects.length === beforeLen) { warnings.push(`Efeito ${id} não encontrado.`); continue; }
      doc.animations = doc.animations.filter((a) => !(a.targetType === "effect" && a.targetId === id));
      changed.push({ type, target: id, summary: "Efeito removido" });
    } else if (type === "set_camera") {
      const raw = rec(op.camera ?? op);
      const mergedCam = mergeRecord(doc.camera as unknown as Record<string, unknown>, raw);
      const cam = normalizeThreeScene({ ...doc, camera: mergedCam }).camera;
      doc.camera = cam;
      if (op.keepAnimation !== true) doc.animations = doc.animations.filter((a) => !(a.targetType === "camera" && (a.property === "position" || a.property === "target" || a.property === "fov")));
      changed.push({ type, target: "camera", summary: "Câmera atualizada" });
    } else if (type === "animate_camera") {
      const from = op.from !== undefined ? normalizeVec3(op.from, doc.camera.position) : doc.camera.position;
      const to = op.to !== undefined ? normalizeVec3(op.to, from) : from;
      const targetBase = doc.camera.target;
      const fromTarget = op.fromTarget !== undefined ? normalizeVec3(op.fromTarget, targetBase) : targetBase;
      const toTarget = op.toTarget !== undefined ? normalizeVec3(op.toTarget, fromTarget) : fromTarget;
      const dur = clampNum(op.duration ?? op.durationSeconds, 0.2, doc.durationSeconds, doc.durationSeconds);
      const easing = EASINGS.has(str(op.easing)) ? str(op.easing) : "easeInOut";
      doc.camera = { ...doc.camera, position: [...from] as [number, number, number], target: [...fromTarget] as [number, number, number] };
      doc.animations = doc.animations.filter((a) => !(a.targetType === "camera" && ["position", "target", "fov"].includes(a.property || "")));
      doc.animations.push({ id: "camera-position", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, from, easing), kf(dur, to, easing)] });
      doc.animations.push({ id: "camera-target", targetType: "camera", targetId: "camera", property: "target", keyframes: [kf(0, fromTarget, easing), kf(dur, toTarget, easing)] });
      if (op.fov !== undefined || op.fromFov !== undefined) {
        const f0 = clampNum(op.fromFov ?? doc.camera.fov, 10, 100, doc.camera.fov);
        const f1 = clampNum(op.fov, 10, 100, f0);
        doc.animations.push({ id: "camera-fov", targetType: "camera", targetId: "camera", property: "fov", keyframes: [kf(0, f0, easing), kf(dur, f1, easing)] });
      }
      changed.push({ type, target: "camera", summary: `Câmera animada: ${JSON.stringify(from)} → ${JSON.stringify(to)} em ${dur}s` });
    } else if (type === "add_animation" || type === "set_animation" || type === "update_animation") {
      const raw = rec(op.animation ?? op);
      const valid = {
        objects: new Set(doc.objects.map((o) => o.id)), materials: new Set(Object.keys(doc.materials)),
        lights: new Set(doc.lights.map((l) => l.id)), effects: new Set(doc.effects.map((e) => e.id)),
      };
      const anim = normalizeAnimation(raw, `anim-${doc.animations.length + 1}`, doc.durationSeconds, valid);
      if (!anim) { warnings.push("Animação inválida ou alvo inexistente."); continue; }
      const index = doc.animations.findIndex((a) => a.id === anim.id);
      if (index >= 0) doc.animations[index] = anim; else doc.animations.push(anim);
      touched.animations.add(anim.id);
      changed.push({ type, target: anim.id, summary: `Animação ${anim.targetType}:${anim.targetId}${anim.property ? `.${anim.property}` : ""}` });
    } else if (type === "remove_animation") {
      const id = slug(str(op.animationId ?? op.target ?? op.id), "");
      const beforeLen = doc.animations.length;
      doc.animations = doc.animations.filter((a) => a.id !== id);
      if (doc.animations.length === beforeLen) { warnings.push(`Animação ${id} não encontrada.`); continue; }
      changed.push({ type, target: id, summary: "Animação removida" });
    } else if (type === "set_duration") {
      const dur = clampNum(op.durationSeconds ?? op.duration ?? op.value, 0.5, THREE_SECURITY_LIMITS.maxDurationSeconds, doc.durationSeconds);
      doc.durationSeconds = round2(dur);
      doc.animations = doc.animations.map((a) => ({ ...a, keyframes: a.keyframes.map((frame) => ({ ...frame, time: Math.min(frame.time, doc.durationSeconds) })) }));
      doc.overlay = doc.overlay.map((el) => ({ ...el, start: Math.min(el.start, Math.max(0, doc.durationSeconds - 0.3)), duration: Math.min(el.duration, Math.max(0.2, doc.durationSeconds - Math.min(el.start, doc.durationSeconds - 0.3))) }));
      changed.push({ type, target: "duration", summary: `Duração: ${doc.durationSeconds}s` });
    } else if (type === "set_render") {
      const mergedRender = mergeRecord(doc.render as unknown as Record<string, unknown>, rec(op.render ?? op));
      doc.render = normalizeThreeScene({ ...doc, render: mergedRender }).render;
      changed.push({ type, target: "render", summary: "Configuração de render atualizada" });
    } else if (type === "set_overlay") {
      if (Array.isArray(op.overlay)) {
        doc.overlay = normalizeOverlay(op.overlay, doc.durationSeconds);
        touched.overlay = true;
        changed.push({ type, target: "overlay", summary: "Overlay HTML/CSS substituído" });
      } else if (op.overlay && typeof op.overlay === "object") {
        const patch = rec(op.overlay);
        if (patch.role && patch.text !== undefined) {
          const role = str(patch.role).toLowerCase();
          const existing = doc.overlay.find((el) => el.role === role);
          if (existing) {
            existing.text = str(patch.text).slice(0, 300);
            if (patch.start !== undefined) existing.start = clampNum(patch.start, 0, doc.durationSeconds, existing.start);
            if (patch.duration !== undefined) existing.duration = clampNum(patch.duration, 0.1, doc.durationSeconds, existing.duration);
            if (patch.position) existing.position = str(patch.position);
          } else {
            const el = normalizeOverlay([{ ...patch, id: `ov-${doc.overlay.length + 1}`, start: patch.start ?? 0.4, duration: patch.duration ?? Math.max(0.5, doc.durationSeconds - 0.6) }], doc.durationSeconds)[0];
            if (el) doc.overlay.push(el);
          }
          touched.overlay = true;
          changed.push({ type, target: `overlay:${role}`, summary: "Texto do overlay atualizado" });
        } else {
          doc.overlay = normalizeOverlay(patch.elements ?? patch.items ?? arr(patch), doc.durationSeconds);
          touched.overlay = true;
          changed.push({ type, target: "overlay", summary: "Overlay atualizado" });
        }
      } else {
        warnings.push("set_overlay sem dados.");
      }
    } else if (type === "enable_overlay") {
      doc.overlay = normalizeOverlay(arr(op.overlay ?? op.elements), doc.durationSeconds);
      touched.overlay = true;
      changed.push({ type, target: "overlay", summary: "Overlay atualizado" });
    } else if (type === "remove_overlay") {
      doc.overlay = [];
      touched.overlay = true;
      changed.push({ type, target: "overlay", summary: "Overlay removido" });
    } else if (type === "add_asset") {
      const raw = rec(op.asset ?? op);
      if (!raw.path) { warnings.push("add_asset sem path."); continue; }
      const nextAssets = [...doc.assets.filter((a) => a.path !== sanitizeThreeAssetPath(raw.path)), {
        path: sanitizeThreeAssetPath(raw.path), ...(raw.assetId ? { assetId: str(raw.assetId) } : {}),
        ...(raw.filename ? { filename: str(raw.filename) } : {}), ...(raw.contentType ? { contentType: str(raw.contentType) } : {}),
        ...(raw.role ? { role: str(raw.role) } : {}), ...(raw.sha256 ? { sha256: str(raw.sha256) } : {}),
      }];
      doc.assets = normalizeThreeScene({ ...doc, assets: nextAssets }).assets;
      touched.assets = true;
      changed.push({ type, target: str(raw.path), summary: "Ativo adicionado à cena" });
    } else if (type === "replace_asset") {
      const raw = rec(op.asset ?? op);
      if (!raw.path) { warnings.push("replace_asset sem path."); continue; }
      const nextAssets = [...doc.assets.filter((a) => a.path !== sanitizeThreeAssetPath(raw.path)), {
        path: sanitizeThreeAssetPath(raw.path), ...(raw.assetId ? { assetId: str(raw.assetId) } : {}),
        ...(raw.filename ? { filename: str(raw.filename) } : {}), ...(raw.contentType ? { contentType: str(raw.contentType) } : {}),
        ...(raw.role ? { role: str(raw.role) } : {}), ...(raw.sha256 ? { sha256: str(raw.sha256) } : {}),
      }];
      doc.assets = normalizeThreeScene({ ...doc, assets: nextAssets }).assets;
      touched.assets = true;
      changed.push({ type, target: str(raw.path), summary: "Ativo atualizado na cena" });
    } else {
      warnings.push(`Operação desconhecida ignorada: ${rawType || "(vazia)"}`);
    }
  }

  doc = normalizeThreeScene(doc);
  doc.updatedAt = new Date().toISOString();
  // Update sourceHash only via provenance hash computed later by engine; keep old cleared.
  doc.sourceHash = null;
  const preserved = {
    objects: doc.objects.length - touched.objects.size,
    materials: Math.max(0, Object.keys(doc.materials).length - touched.materials.size),
    lights: doc.lights.length - touched.lights.size,
    effects: doc.effects.length - touched.effects.size,
    animations: doc.animations.length - touched.animations.size,
    overlay: touched.overlay ? 0 : doc.overlay.length,
    assets: touched.assets ? 0 : doc.assets.length,
  };
  void before;
  return { doc, changed, preserved, warnings };
}

const COLOR_WORDS: Record<string, string> = {
  dourado: "#d4af37", gold: "#d4af37", dourada: "#d4af37", prateado: "#c0c5ce", prateada: "#c0c5ce", silver: "#c0c5ce", cromado: "#d7dde5", cromada: "#d7dde5",
  preto: "#0b0d12", black: "#0b0d12", branco: "#ffffff", white: "#ffffff", champagne: "#d8c3a5",
  grafite: "#252a34", graphite: "#252a34", cobre: "#b87333", copper: "#b87333",
  vermelho: "#e11d48", red: "#e11d48", azul: "#2563eb", blue: "#2563eb", verde: "#10b981", green: "#10b981",
  roxo: "#7c3aed", purple: "#7c3aed", rosa: "#ec4899", pink: "#ec4899", laranja: "#f97316", orange: "#f97316",
  amarelo: "#eab308", yellow: "#eab308", creme: "#f2e8da", cream: "#f2e8da", bege: "#e7d7c1",
};

export function parseThreeInstruction(instructionRaw: string, docInput: ThreeSceneDocument | Record<string, unknown>): Record<string, unknown>[] {
  const instruction = str(instructionRaw).trim();
  if (!instruction) return [];
  const doc = normalizeThreeScene(JSON.parse(JSON.stringify(docInput)) as Record<string, unknown>);
  const lower = instruction.toLowerCase();
  const ops: Record<string, unknown>[] = [];

  const findObjectTarget = (): ThreeObjectSpec | null => {
    for (const obj of doc.objects) {
      if (lower.includes(obj.id.toLowerCase())) return obj;
      if (obj.name && lower.includes(obj.name.toLowerCase())) return obj;
    }
    const main = doc.objects.find((o) => o.type === "group" && /product|packaging|logo/.test(o.id));
    if (main) return main;
    const firstMesh = doc.objects.find((o) => o.type !== "group" && o.type !== "particles" && o.type !== "points" && o.id !== "floor");
    return firstMesh ?? null;
  };
  const findMaterialTarget = (): string | null => {
    const keys = Object.keys(doc.materials).filter((k) => k !== "default");
    for (const id of keys) if (lower.includes(id.toLowerCase())) return id;
    const mainObj = doc.objects.find((o) => (o.type === "group" || /product|pack|logo/.test(o.id)) && doc.objects.some((c) => c.parentId === o.id));
    if (mainObj) {
      const child = doc.objects.find((c) => c.parentId === mainObj.id && c.materialId && !/label/i.test(c.materialId));
      if (child?.materialId && doc.materials[child.materialId]) return child.materialId;
    }
    for (const preferred of ["productBody", "packBody", "energy", "plaque-label", "plaque", "gold"]) if (doc.materials[preferred]) return preferred;
    return keys[0] ?? null;
  };

  // Duration.
  const durationMatch = lower.match(/(?:dura[çc][ãa]o|duration|tempo|total)\D{0,12}(\d+(?:[.,]\d+)?)\s*(?:s|seg|sec|segundos?)/);
  if (durationMatch) ops.push({ type: "set_duration", durationSeconds: Number(durationMatch[1]!.replace(",", ".")) });

  // Environment / background.
  const bgHex = instruction.match(/(?:fundo|background|ambiente|cor de fundo)\D{0,24}(#[0-9a-fA-F]{3,6})/);
  if (bgHex) {
    ops.push({ type: "set_environment", environment: { type: "gradient", background: bgHex[1], skyColor: mixHex(normalizeHex(bgHex[1]), "#ffffff", 0.16), groundColor: darkenHex(normalizeHex(bgHex[1]), 0.35) } });
  } else if (/fundo\s+(claro|branco)|background\s+(light|white)/.test(lower)) {
    ops.push({ type: "set_environment", preset: "light" });
  } else if (/fundo\s+(escuro|preto|dark)|background\s+(dark|black)/.test(lower)) {
    ops.push({ type: "set_environment", preset: "dark" });
  } else if (/fundo\s+neon|ambiente\s+neon|background\s+neon/.test(lower)) {
    ops.push({ type: "set_environment", preset: "neon" });
  } else if (/fundo\s+(est[uú]dio|gradiente)|ambiente\s+(est[uú]dio|gradiente)|background\s+(studio|gradient)/.test(lower)) {
    ops.push({ type: "set_environment", preset: "studio" });
  }

  // Lighting preset.
  const lightMatch = lower.match(/(?:ilumina[çc][ãa]o|luz|luzes|lighting|light)\D{0,24}?(est[uú]dio|studio|cinematogr[aá]fic[ao]|cinematic|produto|product|suave|soft|dram[aá]tic[ao]|dramatic|rim|contraluz|neon|outdoor|externa|golden|dourada|hora dourada)/);
  if (lightMatch) {
    const raw = lightMatch[1]!;
    const preset = /cinemat/.test(raw) ? "cinematic" : /dram/.test(raw) ? "dramatic" : /rim|contra/.test(raw) ? "rim" : /neon/.test(raw) ? "neon" : /outdoor|externa/.test(raw) ? "outdoor" : /golden|dourada/.test(raw) ? "golden" : /suave|soft/.test(raw) ? "soft" : /produto|product/.test(raw) ? "product" : "studio";
    ops.push({ type: "apply_lighting_preset", preset });
  }

  // Effects preset.
  const fxMatch = lower.match(/(?:efeitos?|effects?|visual)\D{0,20}?(limpo|clean|cinematogr[aá]fic[ao]|cinematic|produto|product|filme|film|neon|suave|soft|nenhum|none)/);
  if (fxMatch) {
    const raw = fxMatch[1]!;
    const preset = /cinemat/.test(raw) ? "cinematic" : /filme|film/.test(raw) ? "film" : /neon/.test(raw) ? "neon" : /suave|soft/.test(raw) ? "soft" : /nenhum|none/.test(raw) ? "none" : /limpo|clean/.test(raw) ? "clean" : "product";
    ops.push({ type: "apply_effects_preset", preset });
  }
  if (/\b(sem|remova|remover|desligue|desligar)\s+(o\s+)?(bloom|glow|brilho)\b/.test(lower)) {
    const effects = doc.effects.filter((e) => e.type !== "bloom").map((e) => ({ ...e }));
    ops.push({ type: "set_effects", effects });
  }

  // Material color/properties.
  let namedColor: string | null = null;
  for (const [word, hex] of Object.entries(COLOR_WORDS)) {
    const re = new RegExp(`\\b${word}\\b`, "i");
    if (re.test(instruction)) { namedColor = hex; break; }
  }
  const hexMatch = instruction.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/);
  const hexIsBackground = Boolean(hexMatch && bgHex && hexMatch[0].toLowerCase() === bgHex[1]!.toLowerCase());
  const materialHex = hexMatch && !hexIsBackground ? hexMatch[0] : null;
  const color = materialHex ? normalizeHex(materialHex) : namedColor;
  const wantsMaterial = /material|cor\b|color|metal|met[aá]lic|dourad|pratead|dourada|gold|brilh|polido|fosco|matte|roughness|rugosidade|metalness|emissiv|glow|transl[uú]cid|vidro|clearcoat|verniz/.test(lower);
  if (wantsMaterial && (color || /met[aá]lic|metal|brilh|polido|fosco|matte|roughness|rugosidade|metalness|emissiv|glow|transl[uú]cid|vidro|clearcoat|verniz|material/.test(lower))) {
    const patch: Record<string, unknown> = {};
    if (color) patch.color = color;
    if (/dourad|gold|metal|met[aá]lic|pratead|cromad/.test(lower)) { patch.metalness = 0.95; if (patch.roughness === undefined) patch.roughness = 0.18; }
    const metalMatch = lower.match(/metalness\D{0,8}(\d+(?:[.,]\d+)?)/); if (metalMatch) patch.metalness = clampNum(Number(metalMatch[1]!.replace(",", ".")), 0, 1, 0.5);
    if (/fosco|matte|rugos/.test(lower) && !/pouca rugos|baixa rugos/.test(lower)) patch.roughness = 0.82;
    if (/brilhante|polido|glossy|espelhado|gloss/.test(lower)) patch.roughness = 0.12;
    const roughMatch = lower.match(/(?:roughness|rugosidade)\D{0,8}(\d+(?:[.,]\d+)?)/); if (roughMatch) patch.roughness = clampNum(Number(roughMatch[1]!.replace(",", ".")), 0, 1, 0.4);
    if (/emissiv|brilho pr[oó]prio|glow/.test(lower)) { patch.emissive = color || doc.palette.accent; patch.emissiveIntensity = 1.6; }
    if (/transl[uú]cid|vidro|glass/.test(lower)) { patch.transmission = 0.8; patch.roughness = 0.08; patch.thickness = 0.6; }
    if (/clearcoat|verniz|lacad/.test(lower)) patch.clearcoat = 0.85;
    if (Object.keys(patch).length > 0) {
      const matId = findMaterialTarget();
      const keywordRules: Array<{ re: RegExp; words: string[] }> = [
        { re: /tampa|\bcap\b|\blid\b|topo/, words: ["cap", "lid", "tampa"] },
        { re: /r[oó]tulo|\blabel\b|etiqueta/, words: ["label", "rotulo"] },
        { re: /corpo|\bbody\b|caixa|\bbox\b/, words: ["body", "caixa"] },
        { re: /anel|\bring\b|\baro\b/, words: ["ring", "anel"] },
        { re: /orbe|\borb\b|esfera|\bsphere\b/, words: ["orb", "sphere"] },
        { re: /pedestal|\bplinth\b|base/, words: ["pedestal", "plinth", "base"] },
      ];
      let keywordObj: ThreeObjectSpec | null = null;
      for (const rule of keywordRules) {
        if (!rule.re.test(lower)) continue;
        keywordObj = doc.objects.find((o) => {
          if (o.type === "group" || !o.materialId) return false;
          const id = o.id.toLowerCase();
          const name = (o.name || "").toLowerCase();
          const mat = (o.materialId || "").toLowerCase();
          return rule.words.some((w) => id.includes(w) || name.includes(w) || mat.includes(w));
        }) ?? null;
        if (keywordObj) break;
      }
      const explicitObj = keywordObj ?? doc.objects.find((o) => o.type !== "group" && lower.includes(o.id.toLowerCase()) && o.materialId);
      if (explicitObj?.materialId) ops.push({ type: "set_material", objectId: explicitObj.id, material: patch });
      else if (matId) ops.push({ type: "set_material", materialId: matId, material: patch });
    }
  }

  // Overlay/title text.
  const titleMatch = instruction.match(/(?:t[ií]tulo|headline|texto|chamada)\D{0,16}(?:"([^"]+)"|'([^']+)'|“([^”]+)”|para\s+([^\n,;]+))/i);
  if (titleMatch) {
    const text = (titleMatch[1] || titleMatch[2] || titleMatch[3] || titleMatch[4] || "").trim();
    if (text) ops.push({ type: "set_overlay", overlay: { role: "headline", text } });
  }

  // Rotation / spin.
  if (/gire|girar|rotacione|rotacionar|spin|rota[çc][ãa]o|360/.test(lower)) {
    const degreesMatch = lower.match(/(\d{2,3})\s*(?:°|graus|deg)/);
    const degrees = degreesMatch ? Number(degreesMatch[1]) : 360;
    if (/c[aâ]mera|camera|órbita|orbita|orbit/.test(lower)) {
      const radius = Math.max(4, Math.hypot(doc.camera.position[0] - doc.camera.target[0], doc.camera.position[2] - doc.camera.target[2]));
      const y = doc.camera.position[1];
      const target = doc.camera.target;
      ops.push({ type: "animate_camera", from: [round2(target[0] + radius), y, target[2]], to: [round2(target[0] - radius), y, target[2]], fromTarget: target, toTarget: target, duration: doc.durationSeconds, easing: "easeInOut" });
    } else {
      const obj = findObjectTarget();
      if (obj) {
        const baseRot = obj.rotation ?? [0, 0, 0];
        const axis = /eixo\s*x|em\s*x/.test(lower) ? 0 : /eixo\s*z|em\s*z/.test(lower) ? 2 : 1;
        const to = [...baseRot] as [number, number, number];
        to[axis] = round2(baseRot[axis]! + degrees);
        ops.push({ type: "set_animation", animation: { id: `spin-${obj.id}`, targetType: "object", targetId: obj.id, property: "rotation", keyframes: [{ time: 0, value: baseRot, easing: "linear" }, { time: doc.durationSeconds, value: to, easing: "linear" }] } });
      }
    }
  }

  // Camera move.
  if (/c[aâ]mera|camera/.test(lower) && /(aprox|close|zoom in|dolly in|cheg)/.test(lower)) {
    const from = doc.camera.position; const target = doc.camera.target;
    const to: [number, number, number] = [round2(target[0] + (from[0] - target[0]) * 0.68), round2(target[1] + (from[1] - target[1]) * 0.82), round2(target[2] + (from[2] - target[2]) * 0.68)];
    ops.push({ type: "animate_camera", from, to, fromTarget: target, toTarget: target, duration: doc.durationSeconds, easing: "easeOut" });
  } else if (/c[aâ]mera|camera/.test(lower) && /(afast|wide|zoom out|abrir)/.test(lower)) {
    const from = doc.camera.position; const target = doc.camera.target;
    const to: [number, number, number] = [round2(target[0] + (from[0] - target[0]) * 1.35), round2(target[1] + (from[1] - target[1]) * 1.18), round2(target[2] + (from[2] - target[2]) * 1.35)];
    ops.push({ type: "animate_camera", from, to, fromTarget: target, toTarget: target, duration: doc.durationSeconds, easing: "easeInOut" });
  }

  // Scale object.
  const scaleMatch = lower.match(/(?:aumente|aumentar|maior|amplie|escal[ea]|scale)\D{0,10}(\d+(?:[.,]\d+)?)/);
  if (scaleMatch) {
    const factor = clampNum(Number(scaleMatch[1]!.replace(",", ".")), 0.05, 20, 1.2);
    const obj = findObjectTarget();
    if (obj) ops.push({ type: "update_object", objectId: obj.id, patch: { scale: factor } });
  }

  // Add simple primitive object.
  const addMatch = instruction.match(/(?:adicione|adicionar|inclua|add|insira)\s+(?:uma|um|the|a)?\s*(esfera|sphere|torus|toro|cilindro|cylinder|cubo|cube|caixa|box|cone|anel|ring)\b(.*)/i);
  if (addMatch) {
    const typeWord = addMatch[1]!.toLowerCase();
    const rest = addMatch[2] ?? "";
    const type = /esfera|sphere/.test(typeWord) ? "sphere" : /torus|toro/.test(typeWord) ? "torus" : /cilindro|cylinder/.test(typeWord) ? "cylinder" : /cone/.test(typeWord) ? "cone" : /anel|ring/.test(typeWord) ? "torus" : "roundedbox";
    const objColor = rest.match(/#[0-9a-fA-F]{3,6}/)?.[0] ?? Object.entries(COLOR_WORDS).find(([w]) => rest.toLowerCase().includes(w))?.[1] ?? doc.palette.accent;
    const radius = Number(rest.match(/(?:raio|radius)\D{0,6}(\d+(?:[.,]\d+)?)/i)?.[1]?.replace(",", ".") ?? 0.4);
    const matId = `material-add-${Object.keys(doc.materials).length + 1}`;
    const id = `object-add-${doc.objects.length + 1}`;
    ops.push({ type: "add_material", material: { id: matId, type: "physical", color: objColor, metalness: 0.6, roughness: 0.25 } });
    const geometry = type === "sphere" ? { type: "sphere", params: { radius } } : type === "torus" ? { type: "torus", params: { radius: Math.max(0.5, radius), tube: 0.12 } } : type === "cylinder" ? { type: "cylinder", params: { radius, height: Math.max(1, radius * 2) } } : type === "cone" ? { type: "cone", params: { radius, height: Math.max(1, radius * 2) } } : { type: "roundedbox", params: { width: Math.max(0.5, radius * 2), height: Math.max(0.5, radius * 2), depth: Math.max(0.5, radius * 2), radius: 0.06 } };
    ops.push({ type: "add_object", object: { id, name: "Objeto adicionado", type, geometry, materialId: matId, position: [1.6, 0.9, 1.2] } });
  }

  return ops;
}

// ---------------------------------------------------------------------------
// GLB / glTF model import metadata & validation
// ---------------------------------------------------------------------------

export interface ThreeModelMetadata {
  container: "glb" | "gltf";
  version: string;
  byteLength: number;
  generator: string | null;
  scenes: number;
  nodes: number;
  meshes: number;
  materials: number;
  textures: number;
  images: number;
  animations: number;
  skins: number;
  cameras: number;
  extensionsUsed: string[];
  extensionsRequired: string[];
  compressed: { draco: boolean; ktx2: boolean; meshopt: boolean };
  warnings: string[];
}

export function parseThreeModelMetadata(bytes: Uint8Array, filename = "model.glb"): ThreeModelMetadata {
  const warnings: string[] = [];
  if (bytes.length < 12) throw new CreativeError("three_model_invalid", `Arquivo de modelo ${filename} é pequeno demais para ser glTF/GLB.`);
  if (bytes.length > 200 * 1024 * 1024) throw new CreativeError("three_model_too_large", `Modelo ${filename} excede 200 MB.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let json: Record<string, unknown>;
  let container: "glb" | "gltf";
  let version = "2.0";
  const magic = view.getUint32(0, true);
  if (magic === 0x46546C67) {
    container = "glb";
    const glbVersion = view.getUint32(4, true);
    if (glbVersion !== 2) throw new CreativeError("three_model_invalid", `GLB ${filename} usa versão ${glbVersion}; apenas glTF 2.0 é suportado.`);
    const total = view.getUint32(8, true);
    if (total > bytes.length + 8) throw new CreativeError("three_model_invalid", `GLB ${filename} está truncado (cabeçalho declara ${total} bytes, arquivo tem ${bytes.length}).`);
    let offset = 12;
    let parsed: Record<string, unknown> | null = null;
    while (offset + 8 <= bytes.length) {
      const chunkLength = view.getUint32(offset, true);
      const chunkType = view.getUint32(offset + 4, true);
      offset += 8;
      if (chunkLength < 0 || offset + chunkLength > bytes.length) throw new CreativeError("three_model_invalid", `GLB ${filename}: chunk excede o arquivo.`);
      if (chunkType === 0x4E4F534A) {
        const text = new TextDecoder().decode(bytes.subarray(offset, offset + chunkLength)).replace(/\0+$/g, "");
        try { parsed = rec(JSON.parse(text)); } catch { throw new CreativeError("three_model_invalid", `GLB ${filename}: JSON do glTF inválido.`); }
        break;
      }
      offset += chunkLength;
    }
    if (!parsed) throw new CreativeError("three_model_invalid", `GLB ${filename}: chunk JSON ausente.`);
    json = parsed;
  } else {
    container = "gltf";
    const text = new TextDecoder().decode(bytes).trim();
    let parsed: Record<string, unknown>;
    try { parsed = rec(JSON.parse(text)); } catch { throw new CreativeError("three_model_invalid", `Arquivo ${filename} não é GLB nem glTF JSON válido.`); }
    if (parsed.asset && rec(parsed.asset).version) version = str(rec(parsed.asset).version, "2.0");
    if (!/^2\./.test(version)) throw new CreativeError("three_model_invalid", `glTF ${filename} versão ${version} não suportada; use glTF 2.0.`);
    json = parsed;
  }
  const asset = rec(json.asset);
  const extensionsUsed = arr(json.extensionsUsed).map((v) => str(v)).filter(Boolean);
  const extensionsRequired = arr(json.extensionsRequired).map((v) => str(v)).filter(Boolean);
  const draco = extensionsUsed.some((e) => /KHR_draco_mesh_compression/i.test(e));
  const ktx2 = extensionsUsed.some((e) => /KHR_texture_basisu/i.test(e));
  const meshopt = extensionsUsed.some((e) => /EXT_meshopt_compression/i.test(e));
  if (draco) warnings.push("GLB usa compressão Draco (KHR_draco_mesh_compression): requer decoder Draco local/WASM; em preview com CSP estrita pode ser necessário usar GLB sem compressão.");
  if (ktx2) warnings.push("GLB usa texturas KTX2/Basis: requer transcoder KTX2 local/WASM; prefira PNG/JPEG/WebP para preview offline.");
  if (meshopt) warnings.push("GLB usa EXT_meshopt_compression: não suportado pelo runtime local padrão; reexporte sem meshopt.");
  // External resources are forbidden (local-first, CSP-safe): only GLB binary chunks or data: URIs.
  for (const [index, buffer] of arr(json.buffers).entries()) {
    const uri = str(rec(buffer).uri);
    if (uri && !uri.startsWith("data:")) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) || uri.startsWith("//")) throw new CreativeError("three_model_remote_asset", `glTF ${filename} referencia buffer remoto (${uri}). Apenas buffers embutidos/data URI são permitidos.`);
      throw new CreativeError("three_model_external_buffers", `glTF ${filename} referencia buffer externo (${uri}). Importe um .glb ou um .gltf com buffers embutidos em data URI.`);
    }
    void index;
  }
  for (const [index, image] of arr(json.images).entries()) {
    const uri = str(rec(image).uri);
    if (uri && !uri.startsWith("data:")) {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) || uri.startsWith("//")) throw new CreativeError("three_model_remote_asset", `glTF ${filename} referencia imagem remota (${uri}). Apenas imagens embutidas são permitidas.`);
      throw new CreativeError("three_model_external_images", `glTF ${filename} referencia imagem externa (${uri}). Use .glb ou .gltf com imagens embutidas em data URI.`);
    }
    void index;
  }
  const count = (key: string) => arr(json[key]).length;
  return {
    container, version: str(asset.version, "2.0"), byteLength: bytes.length, generator: str(asset.generator) || null,
    scenes: count("scenes"), nodes: count("nodes"), meshes: count("meshes"), materials: count("materials"),
    textures: count("textures"), images: count("images"), animations: count("animations"), skins: count("skins"), cameras: count("cameras"),
    extensionsUsed, extensionsRequired, compressed: { draco, ktx2, meshopt }, warnings,
  };
}

// ---------------------------------------------------------------------------
// Composition HTML (HyperFrames contract + deterministic Three sync)
// ---------------------------------------------------------------------------

export interface ThreeAssetsDataMap {
  [path: string]: { base64: string; contentType: string };
}

function buildOverlayCss(doc: ThreeSceneDocument): string {
  const p = doc.palette;
  const ink = readableOn(p.background, [p.text, "#ffffff", "#0b101c"], "#ffffff");
  const accent = contrastRatio(p.background, p.accent) >= 2.0 ? p.accent : readableOn(p.background, [p.secondary, "#ffffff", "#0b101c"], "#ffffff");
  const short = Math.min(doc.width, doc.height);
  const base = Math.max(18, Math.round(short * 0.035));
  const ctaText = readableOn(p.primary, ["#ffffff", "#0b101c"]);
  return `
#three-overlay { position: absolute; inset: 0; pointer-events: none; font-family: 'Poppins', 'Inter', system-ui, sans-serif; color: ${ink}; }
.sq-scrim { position: absolute; inset: 0; background:
  linear-gradient(180deg, ${p.background}cc 0%, ${p.background}22 18%, transparent 38%, ${p.background}33 62%, ${p.background}e6 100%),
  radial-gradient(circle at 50% 46%, transparent 35%, ${p.background}66 100%); }
.sq-group { position: absolute; display: flex; flex-direction: column; gap: ${Math.round(base * 0.32)}px; max-width: ${Math.round(doc.width * (doc.height > doc.width ? 0.86 : 0.58))}px; }
.sq-group-bottom-left { left: ${Math.round(doc.width * 0.065)}px; bottom: ${Math.round(doc.height * 0.085)}px; align-items: flex-start; text-align: left; }
.sq-group-top-left { left: ${Math.round(doc.width * 0.065)}px; top: ${Math.round(doc.height * 0.075)}px; align-items: flex-start; text-align: left; }
.sq-group-bottom-right { right: ${Math.round(doc.width * 0.065)}px; bottom: ${Math.round(doc.height * 0.085)}px; align-items: flex-end; text-align: right; }
.sq-group-top-right { right: ${Math.round(doc.width * 0.065)}px; top: ${Math.round(doc.height * 0.075)}px; align-items: flex-end; text-align: right; }
.sq-group-center { left: 50%; top: 50%; transform: translate(-50%, -50%); align-items: center; text-align: center; max-width: ${Math.round(doc.width * 0.78)}px; }
.sq-ov { position: relative; display: flex; flex-direction: column; gap: ${Math.round(base * 0.2)}px; max-width: 100%; }
.sq-role-eyebrow { font-size: ${Math.round(base * 0.66)}px; font-weight: 700; letter-spacing: 0.18em; text-transform: uppercase; color: ${accent}; }
.sq-role-headline { font-size: ${Math.round(short * (doc.height > doc.width ? 0.105 : 0.08))}px; font-weight: 800; line-height: 1.02; letter-spacing: -0.025em; text-shadow: 0 6px 32px ${p.background}cc; text-wrap: balance; }
.sq-role-subtitle, .sq-role-body { font-size: ${Math.round(base * 0.86)}px; line-height: 1.3; font-weight: 500; color: ${ink}d9; max-width: ${Math.round(doc.width * 0.5)}px; text-shadow: 0 4px 22px ${p.background}cc; }
.sq-role-cta { display: inline-flex; align-items: center; gap: ${Math.round(base * 0.35)}px; padding: ${Math.round(base * 0.42)}px ${Math.round(base * 0.86)}px; border-radius: 999px; background: ${p.primary}; color: ${ctaText}; font-size: ${Math.round(base * 0.82)}px; font-weight: 700; letter-spacing: 0.01em; box-shadow: 0 12px 42px ${p.background}80; }
.sq-role-legal { font-size: ${Math.round(base * 0.5)}px; font-weight: 500; line-height: 1.35; color: ${ink}aa; max-width: ${Math.round(doc.width * 0.55)}px; }
.sq-role-metric { font-size: ${Math.round(base * 0.74)}px; font-weight: 600; line-height: 1.4; color: ${ink}; padding: ${Math.round(base * 0.46)}px ${Math.round(base * 0.72)}px; border-radius: ${Math.round(base * 0.4)}px; background: ${p.background}b8; border: 1px solid ${accent}55; }
.sq-role-brand { font-family: 'Poppins', 'Inter', system-ui, sans-serif; font-size: ${Math.round(base * 0.85)}px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: ${ink}; }
`;
}

function buildOverlayHtml(doc: ThreeSceneDocument): { html: string; tweens: string[] } {
  const groups: Array<{ position: string; items: string[] }> = [];
  const groupIndex = new Map<string, number>();
  const tweens: string[] = [];
  doc.overlay.forEach((el, index) => {
    const position = ["top-left", "top-right", "bottom-left", "bottom-right", "center"].includes(el.position || "") ? (el.position || "bottom-left") : "bottom-left";
    const id = `sq-ov-${index + 1}`;
    const item = `<div id="${id}" class="sq-ov sq-role-${escHtml(el.role)}" data-squadia-overlay="${escHtml(el.role)}">${escTextLines(el.text)}</div>`;
    let gi = groupIndex.get(position);
    if (gi === undefined) {
      gi = groups.length;
      groupIndex.set(position, gi);
      groups.push({ position, items: [] });
    }
    groups[gi]!.items.push(item);
    const start = round2(Math.max(0, el.start));
    const end = round2(Math.min(doc.durationSeconds, el.start + el.duration));
    const fadeIn = Math.min(0.55, Math.max(0.18, el.duration * 0.25));
    tweens.push(`tl.fromTo("#${id}", { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: ${fadeIn}, ease: "power3.out" }, ${start});`);
    if (end < doc.durationSeconds - 0.15) {
      const outAt = Math.max(start + fadeIn + 0.05, end - 0.3);
      tweens.push(`tl.to("#${id}", { opacity: 0, duration: 0.3, ease: "power2.in" }, ${round2(outAt)});`);
    }
  });
  const html = groups.map((group) => `      <div class="sq-group sq-group-${group.position}">\n        ${group.items.join("\n        ")}\n      </div>`).join("\n");
  return { html, tweens };
}

export function injectThreePreviewAssets(templateHtml: string, assetsData: ThreeAssetsDataMap): string {
  const safe = JSON.stringify(assetsData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return templateHtml.replace("/*__SQUADIA_THREE_ASSETS_JSON__*/{}", safe);
}

export function buildThreeCompositionHtml(docInput: ThreeSceneDocument | Record<string, unknown>, assetsData: ThreeAssetsDataMap, options: {
  fontCss?: string; runtimeHref?: string; gsapHref?: string; width?: number; height?: number; fps?: number; compositionId?: string; includeOverlay?: boolean; assetsPlaceholder?: boolean;
} = {}): string {
  const doc = normalizeThreeScene(docInput);
  assertThreeSecurity(doc);
  const width = Math.round(clampNum(options.width ?? doc.width, 64, 7680, doc.width));
  const height = Math.round(clampNum(options.height ?? doc.height, 64, 7680, doc.height));
  const fps = Math.round(clampNum(options.fps ?? doc.fps, 1, 60, doc.fps));
  const compositionId = options.compositionId || "main";
  const duration = doc.durationSeconds;
  const palette = doc.palette;
  const runtimeHref = options.runtimeHref || THREE_RUNTIME_ASSET;
  const gsapHref = options.gsapHref || THREE_GSAP_ASSET;
  const overlay = options.includeOverlay === false ? { html: "", tweens: [] } : buildOverlayHtml(doc);
  const fontCss = options.fontCss ?? "";
  const css = `
${fontCss}
html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: ${palette.background}; font-family: 'Poppins', 'Inter', system-ui, sans-serif; }
*, *::before, *::after { box-sizing: border-box; }
#root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: ${palette.background}; }
#three-stage { position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, ${lightenHex(palette.surface, 0.08)} 0%, ${palette.background} 74%); }
#three-canvas { display: block; width: ${width}px; height: ${height}px; }
${buildOverlayCss(doc)}
`;
  const sceneJson = (() => {
    const clone = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
    clone.width = width; clone.height = height;
    clone.assets = [];
    return clone;
  })();
  const tweenScript = overlay.tweens.join("\n  ");
  return `<!doctype html>
<html lang="pt-BR" data-squadia-three="1">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, height=${height}" />
  <title>${escHtml(doc.name)} — Three.js × HyperFrames</title>
  <script src="${escHtml(gsapHref)}"></script>
  <script src="${escHtml(runtimeHref)}"></script>
  <style>${css}</style>
</head>
<body>
  <div id="root" data-composition-id="${escHtml(compositionId)}" data-start="0" data-duration="${duration}" data-width="${width}" data-height="${height}">
    <div id="three-stage" class="clip" data-start="0" data-duration="${duration}" data-track-index="0" data-squadia-three-stage="1">
      <canvas id="three-canvas" width="${width}" height="${height}" data-squadia-three-canvas="1"></canvas>
    </div>
    <div id="three-overlay" class="clip" data-start="0" data-duration="${duration}" data-track-index="1" data-squadia-overlay-layer="1">
      <div class="sq-scrim"></div>
      ${overlay.html}
    </div>
  </div>
  <script>
(function () {
  var sceneDoc = ${safeJsonForScript(sceneJson)};
  var assetsData = ${options.assetsPlaceholder ? "/*__SQUADIA_THREE_ASSETS_JSON__*/{}" : safeJsonForScript(assetsData)};
  var durationSeconds = ${duration};
  var controller = null;
  window.__timelines = window.__timelines || {};
  var tl = gsap.timeline({ paused: true });
  tl.to({}, { duration: durationSeconds }, 0);
  ${tweenScript}
  var lastRenderedTime = -1;
  function syncCanvas(force) {
    if (!controller || !controller.ready) return;
    try {
      var t = tl.time();
      if (typeof t !== "number" || !isFinite(t)) t = 0;
      t = Math.max(0, Math.min(durationSeconds, t));
      if (!force && Math.abs(t - lastRenderedTime) < 0.00001) return;
      lastRenderedTime = t;
      controller.seek(t);
    } catch (err) {
      window.__squadia_three_error = String(err && err.message || err);
    }
  }
  var _time = tl.time.bind(tl);
  tl.time = function (t, suppressEvents) { if (t === undefined) return _time(); var r = _time(t, suppressEvents); syncCanvas(); return r; };
  var _seek = tl.seek.bind(tl);
  tl.seek = function (t, suppressEvents) { if (t === undefined) return _seek(); var r = _seek(t, suppressEvents); syncCanvas(); return r; };
  var _progress = tl.progress.bind(tl);
  tl.progress = function (p, suppressEvents) { if (p === undefined) return _progress(); var r = _progress(p, suppressEvents); syncCanvas(); return r; };
  tl.eventCallback("onUpdate", function () { syncCanvas(); });
  window.__timelines["${escHtml(compositionId)}"] = tl;
  _seek(0);
  async function boot() {
    try {
      try {
        if (document.fonts && document.fonts.load) {
          await Promise.all([document.fonts.load('700 48px "Poppins"'), document.fonts.load('400 32px "Poppins"'), document.fonts.load('600 32px "Poppins"')]);
        }
      } catch (fontErr) { /* fontes de sistema como fallback */ }
      var canvas = document.getElementById("three-canvas");
      controller = await SquadiaThree.mountComposition({ canvas: canvas, sceneDoc: sceneDoc, assets: assetsData, width: ${width}, height: ${height} });
      window.__squadia_three_controller = controller;
      window.__squadia_three_warnings = controller.warnings.slice();
      syncCanvas(true);
      window.__squadia_three_stats = controller.getStats();
      window.__squadia_three_ready = true;
      document.documentElement.setAttribute("data-squadia-three-ready", "1");
    } catch (err) {
      window.__squadia_three_error = String(err && err.message || err);
      document.documentElement.setAttribute("data-squadia-three-error", window.__squadia_three_error);
    }
  }
  boot();
})();
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Summaries & editable project bundle
// ---------------------------------------------------------------------------

export function summarizeThreeScene(input: ThreeSceneDocument | Record<string, unknown>): Record<string, unknown> {
  const doc = normalizeThreeScene(input);
  const security = scanThreeSecurity(doc);
  const assetPaths = new Set(doc.assets.map((a) => a.path));
  const missingAssetRefs: string[] = [];
  for (const obj of doc.objects) if (obj.type === "model" && obj.src && !assetPaths.has(obj.src)) missingAssetRefs.push(obj.src);
  for (const [id, mat] of Object.entries(doc.materials)) {
    for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap"] as const) {
      const p = mat[key]; if (typeof p === "string" && p && !assetPaths.has(p)) missingAssetRefs.push(`${id}.${key}:${p}`);
    }
    if (mat.label?.logoAsset && !assetPaths.has(mat.label.logoAsset)) missingAssetRefs.push(`${id}.label.logoAsset:${mat.label.logoAsset}`);
  }
  if (doc.environment.asset && !assetPaths.has(doc.environment.asset)) missingAssetRefs.push(`environment.asset:${doc.environment.asset}`);
  return {
    schema: THREE_SCENE_SCHEMA, name: doc.name, template: doc.template, version: doc.version,
    width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: doc.durationSeconds, seed: doc.seed,
    palette: doc.palette, background: doc.background,
    counts: {
      objects: doc.objects.length, materials: Object.keys(doc.materials).length, lights: doc.lights.length,
      effects: doc.effects.length, animations: doc.animations.length, overlay: doc.overlay.length, assets: doc.assets.length,
      models: doc.objects.filter((o) => o.type === "model").length,
      particles: doc.objects.filter((o) => o.type === "particles" || o.type === "points").length,
      customShaders: Object.values(doc.materials).filter((m) => m.type === "shader").length,
      instanced: doc.objects.filter((o) => o.instances).length,
    },
    effects: doc.effects.map((e) => ({ id: e.id, type: e.type })),
    lights: doc.lights.map((l) => ({ id: l.id, type: l.type, intensity: l.intensity ?? null })),
    camera: doc.camera,
    assets: doc.assets,
    missingAssetRefs,
    overview: doc.objects.slice(0, 40).map((o) => ({ id: o.id, type: o.type, materialId: o.materialId ?? null, parentId: o.parentId ?? null })),
    security, provenance: doc.provenance, sourceHash: doc.sourceHash ?? hashThreeScene(doc),
  };
}

export function exportThreeSceneJson(doc: ThreeSceneDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function exportThreeEditableBundle(input: {
  doc: ThreeSceneDocument; html: string; assets?: Array<{ path: string; bytes: Uint8Array; contentType?: string }>;
  projectId?: string | null; title?: string | null; runtimeBytes?: Uint8Array | null; gsapBytes?: Uint8Array | null;
  readmeExtra?: string;
}): { bytes: Uint8Array; filename: string; sha256: string; includedAssets: string[]; warnings: string[] } {
  const doc = normalizeThreeScene(input.doc);
  const bundle: Record<string, Uint8Array> = {};
  const rawRoot = String(input.title || doc.name || "three-scene").replace(/\.[A-Za-z0-9]{1,6}$/, "");
  const rootName = slug(rawRoot, "three-scene");
  const warnings: string[] = [];
  bundle[`${rootName}/scene3d.json`] = strToU8(exportThreeSceneJson(doc));
  bundle[`${rootName}/source/index.html`] = strToU8(input.html);
  bundle[`${rootName}/source/assets/vendor/three/${THREE_RUNTIME_FILE}`] = input.runtimeBytes ?? strToU8("/* SquadiaThree runtime não fornecido */\n");
  if (!input.runtimeBytes) warnings.push("Runtime Three.js (SquadiaThree) não foi incluído no ZIP.");
  if (input.gsapBytes) bundle[`${rootName}/source/assets/vendor/gsap.min.js`] = input.gsapBytes;
  else warnings.push("gsap.min.js não incluído no ZIP (necessário para reproduzir a timeline fora do SquadIA).");
  const includedAssets: string[] = [];
  for (const asset of input.assets ?? []) {
    let rel: string;
    try { rel = sanitizeThreeAssetPath(asset.path); } catch { warnings.push(`Ativo com caminho inválido ignorado: ${asset.path}`); continue; }
    bundle[`${rootName}/source/${rel}`] = asset.bytes;
    includedAssets.push(rel);
  }
  for (const ref of doc.assets) {
    if (ref.assetId && !includedAssets.includes(ref.path) && !(input.assets ?? []).some((a) => a.path === ref.path)) {
      warnings.push(`Ativo ${ref.path} (${ref.assetId}) referenciado mas não incluído (bytes ausentes).`);
    }
  }
  bundle[`${rootName}/meta.json`] = strToU8(JSON.stringify({
    id: input.projectId ?? null, name: doc.name, schema: THREE_SCENE_SCHEMA, width: doc.width, height: doc.height,
    fps: doc.fps, durationSeconds: doc.durationSeconds, exportedAt: new Date().toISOString(),
    generator: `SquadIA Creative Engine × Three.js r${THREE_RUNTIME_VERSION.split(".")[1] ?? THREE_RUNTIME_VERSION} × HyperFrames`,
    sourceOfTruth: "scene3d.json + index.html (HTML/CSS/GSAP + canvas Three.js)",
  }, null, 2));
  bundle[`${rootName}/README.md`] = strToU8(`# ${doc.name}

Projeto 3D editável exportado pelo SquadIA Creative Engine.

- Fonte de verdade: \`scene3d.json\` (esquema ${THREE_SCENE_SCHEMA}) e \`source/index.html\` (composição HyperFrames com canvas Three.js, overlay HTML/CSS e timeline GSAP pausada).
- Runtime local: \`source/assets/vendor/three/${THREE_RUNTIME_FILE}\` (Three.js ${THREE_RUNTIME_VERSION}, MIT) e \`source/assets/vendor/gsap.min.js\` (GSAP Standard no-charge).
- Dimensões: ${doc.width}×${doc.height} @ ${doc.fps} fps · ${doc.durationSeconds}s · seed ${doc.seed}.
- Render local fora do SquadIA: \`npx hyperframes render source --format mp4\` (requer Node >= 22.19, Chrome/Chromium e FFmpeg) ou abra \`source/index.html\` em um navegador compatível com WebGL2 para inspeção/edição.
- O HTML é autocontido (ativos embutidos em base64/data URI e sem rede); o runtime Three.js não usa CDN.
- Limitações de interoperabilidade Blender ⇄ glTF/GLB ⇄ Three.js ⇄ HyperFrames: ver \`THIRD_PARTY_NOTICES.md\` e a documentação do SquadIA.
${input.readmeExtra ? `\n${input.readmeExtra}\n` : ""}`);
  bundle[`${rootName}/THIRD_PARTY_NOTICES.md`] = strToU8(`# Third-party notices

- Three.js ${THREE_RUNTIME_VERSION} — MIT License (https://github.com/mrdoob/three.js). Inclui addons oficiais (GLTFLoader, GLTFExporter, DRACOLoader, KTX2Loader, HDRLoader/RGBELoader, EffectComposer, UnrealBloomPass, BokehPass, ShaderPass, OutputPass, OrbitControls, RoomEnvironment, RoundedBoxGeometry).
- GSAP 3.15 — Standard "no charge" license (https://gsap.com/standard-license).
- Fontes Poppins/Inter — SIL Open Font License 1.1.
- Ativos do cliente mantêm as licenças/proveniência registradas na biblioteca do SquadIA.

## Limitações de interoperabilidade

${THREE_INTEROP_LIMITATIONS.map((line) => `- ${line}`).join("\n")}
`);
  const zipped = zipSync(bundle, { level: 6 });
  const filename = `${rootName}-three-editable.zip`;
  const sha256 = createHash("sha256").update(Buffer.from(zipped)).digest("hex");
  return { bytes: zipped, filename, sha256, includedAssets, warnings };
}
