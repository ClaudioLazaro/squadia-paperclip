/**
 * SquadIA × HyperFrames integration (fb28).
 *
 * HyperFrames (Apache-2.0) is a programmatic HTML/CSS/JS/GSAP composition
 * engine rendered frame-by-frame by headless Chromium + FFmpeg. This module is
 * the SquadIA adapter: it generates original compositions from structured
 * briefs/scenes, enforces sandbox/security policy, materializes versioned
 * Studio project sources, normalizes HyperFrames timelines to OTIO, exports
 * editable project bundles and drives the pinned CLI/runtime. It never replaces
 * Skia/Konva/Blender/ComfyUI/ReaVideo; it acts as one engine selected by the
 * orchestrator/pipeline.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { strToU8, zipSync } from "fflate";
import { CreativeError } from "./errors.js";
import type { BrandKit, JsonObject } from "./types.js";

export const HYPERFRAMES_VERSION = "0.10.82";
export const HYPERFRAMES_REGISTRY_COMMIT = "16ada556f04b074bfe166c5b5516cbee3a7e42ef";
export const HYPERFRAMES_NODE_VERSION = "22.19.0";
export const HYPERFRAMES_CHROME_VERSION = "158.0.8127.107";
export const HYPERFRAMES_GSAP_VERSION = "3.15.0";
export const HYPERFRAMES_SUPPORTED_PLATFORMS = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64"] as const;
export const HYPERFRAMES_PLATFORM_LIMITATIONS = [
  "Windows ARM64: Chrome for Testing (chrome-headless-shell 158.0.8127.107) não publica binário win-arm64; o componente HyperFrames não é oferecido nesse alvo (use x64 ou Linux/macOS ARM64).",
];
export const HYPERFRAMES_SCHEMA = "squadia.hyperframes.v1";
export const HYPERFRAMES_TIMELINE_SCHEMA = "squadia.hyperframes-timeline.v1";

/** Curated registry items downloaded (pinned commit) during component install for offline reuse. */
export const HYPERFRAMES_CURATED_REGISTRY: Array<{ namespace: "blocks" | "components"; name: string }> = [
  { namespace: "blocks", name: "bar-chart-race" },
  { namespace: "blocks", name: "cinematic-zoom" },
  { namespace: "blocks", name: "lt-clean-bar" },
  { namespace: "blocks", name: "whip-pan" },
  { namespace: "components", name: "grain-overlay" },
];

export interface HyperframesRuntime {
  nodePath: string;
  npmPath: string;
  cliPath: string;
  sdkEntry: string;
  playerEntry: string;
  gsapPath: string;
  chromePath: string;
  registryDir: string;
  installPath: string;
  version: string;
  sourceCommit: string;
  packageVersions: Record<string, string>;
}

export interface HyperframesAssetRef {
  assetId?: string;
  /** Relative project path under assets/ (e.g. assets/media/hero.png). */
  path: string;
  filename: string;
  contentType: string;
  role?: string;
  sha256?: string;
}

export interface HyperframesDocument {
  schema: typeof HYPERFRAMES_SCHEMA;
  name: string;
  entry: "index.html";
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  files: Record<string, string>;
  assets: HyperframesAssetRef[];
  registryItems?: Array<{ name: string; type: "block" | "component" }>;
  sceneIds?: string[];
  generation?: JsonObject;
  sourceHash?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HyperframesSceneSpec {
  id?: string;
  type?: "title" | "statement" | "feature" | "product" | "metric" | "chart" | "captions" | "cta" | "outro" | "quote";
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  body?: string;
  bullets?: string[];
  cta?: string;
  footer?: string;
  captions?: string[];
  metrics?: Array<{ label: string; value: number; prefix?: string; suffix?: string; note?: string }>;
  data?: Array<{ label: string; value: number; color?: string }>;
  assetPath?: string;
  assetRole?: string;
  background?: "solid" | "gradient" | "mesh" | "image";
  accent?: string;
  duration?: number;
  transition?: "cut" | "fade" | "slide-up" | "slide-left" | "zoom" | "wipe";
  motion?: "calm" | "dynamic" | "cinematic" | "playful" | "corporate";
  align?: "left" | "center" | "right";
  html?: string;
  css?: string;
  js?: string;
}

export interface HyperframesBuildInput {
  name: string;
  brief?: Record<string, unknown>;
  brand?: BrandKit | null;
  scenes?: HyperframesSceneSpec[];
  template?: string;
  width?: number;
  height?: number;
  fps?: number;
  durationSeconds?: number;
  style?: string;
  motion?: string;
  palette?: Record<string, string>;
  fonts?: { heading?: string; body?: string };
  assets?: HyperframesAssetRef[];
  components?: string[];
  variables?: Record<string, string | number | boolean>;
  referenceAnalysisId?: string | null;
  referenceGuidance?: {
    pacing?: string | null;
    transitions?: string[];
    cameraGrammar?: string[];
    lightingGrammar?: string[];
    styleTokens?: string[];
    beatTemplate?: string[];
  } | null;
}

export interface HyperframesSecurityFinding {
  severity: "error" | "warning";
  code: string;
  file?: string;
  message: string;
}

export interface HyperframesEditOperation {
  type:
    | "set_text" | "set_style" | "set_timing" | "set_attribute" | "set_variable"
    | "set_background" | "add_scene" | "remove_scene" | "set_transition" | "replace_asset";
  target?: string;
  text?: string;
  style?: Record<string, string | null>;
  start?: number;
  duration?: number;
  trackIndex?: number;
  name?: string;
  value?: string | number | boolean | null;
  file?: string;
  scene?: HyperframesSceneSpec;
  sceneId?: string;
  transition?: string;
  assetId?: string;
  assetPath?: string;
}

// ---------------------------------------------------------------------------
// Small local helpers (kept dependency-free to avoid cycles with engine.ts)
// ---------------------------------------------------------------------------

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function num(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}
function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = num(value);
  return Math.min(max, Math.max(min, Math.round(n ?? fallback)));
}
function isoNow(): string {
  return new Date().toISOString();
}
function slug(input: string, fallback = "hyperframes"): string {
  const s = input.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return s || fallback;
}
function escHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function escAttr(value: string): string {
  return escHtml(value).replace(/'/g, "&#39;");
}
function escJs(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}
function textList(value: unknown, max = 16): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v ?? "").trim()).filter(Boolean).slice(0, max);
  if (typeof value === "string") return value.split(/\r?\n|;/).map((v) => v.trim()).filter(Boolean).slice(0, max);
  return [];
}
function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

const BUNDLED_FONTS = new Set([
  "Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Space Mono",
  "IBM Plex Mono", "JetBrains Mono", "EB Garamond", "Playfair Display", "Source Code Pro", "Noto Sans JP",
  "Roboto", "Open Sans", "Lato", "Poppins",
]);

export function mapHyperframesFont(value: unknown, fallback: "heading" | "body" = "body"): string {
  const raw = str(value).trim().replace(/^["']|["']$/g, "");
  if (!raw) return fallback === "heading" ? "Poppins" : "Inter";
  if (BUNDLED_FONTS.has(raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower.includes("serif") || lower.includes("playfair") || lower.includes("dm serif") || lower.includes("garamond")) return "Playfair Display";
  if (lower.includes("bebas") || lower.includes("condensed") || lower.includes("league") || lower.includes("oswald")) return "League Gothic";
  if (lower.includes("mono") || lower.includes("code")) return "JetBrains Mono";
  if (lower.includes("poppins") || lower.includes("geometric")) return "Poppins";
  if (lower.includes("inter") || lower.includes("sans") || lower.includes("arial") || lower.includes("helvetica")) return "Inter";
  return fallback === "heading" ? "Poppins" : "Inter";
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace("#", "");
  if (!/^[0-9a-fA-F]{3,8}$/.test(clean)) return null;
  const value = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.slice(0, 6);
  if (value.length !== 6) return null;
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}
function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.05;
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return round((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05), 2);
}
function readableOn(background: string, preferred: string[]): string {
  for (const candidate of preferred) {
    if (hexToRgb(candidate) && contrastRatio(background, candidate) >= 4.5) return candidate;
  }
  return luminance(background) > 0.45 ? "#0B101C" : "#F7F6F2";
}
function resolvePalette(paletteInput: Record<string, unknown> | undefined, brand?: BrandKit | null): Record<string, string> {
  const base = {
    primary: "#5C94F2", secondary: "#59E4EA", accent: "#A36AF1", background: "#0B101C", surface: "#141D2D",
    text: "#F4F7FC", muted: "#A9B6CA", ...(brand?.palette ? { ...brand.palette } : {}), ...(paletteInput ?? {}),
  };
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === "string" && hexToRgb(value)) result[key] = value;
  }
  result.background = result.background ?? "#0B101C";
  result.primary = result.primary ?? "#5C94F2";
  result.accent = result.accent ?? "#A36AF1";
  result.secondary = result.secondary ?? "#59E4EA";
  result.surface = result.surface ?? "#141D2D";
  result.text = readableOn(result.background, [result.text ?? "", "#F7F6F2", "#0B101C"]);
  result.muted = readableOn(result.background, [result.muted ?? "", "#B9C3D4", "#3B4758"]);
  return result;
}

// ---------------------------------------------------------------------------
// Normalization & security policy
// ---------------------------------------------------------------------------

const ALLOWED_TEXT_EXT = new Set([".html", ".htm", ".css", ".js", ".mjs", ".json", ".txt", ".md", ".svg"]);

export function normalizeHyperframesDocument(raw: unknown, defaults: Partial<HyperframesDocument> = {}): HyperframesDocument {
  const record = rec(raw);
  const filesRaw = rec(record.files);
  const files: Record<string, string> = {};
  for (const [rawPath, content] of Object.entries(filesRaw)) {
    if (typeof content !== "string") continue;
    const normalized = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || normalized.includes("..") || normalized.split("/").some((part) => part.startsWith("."))) continue;
    const ext = path.extname(normalized).toLowerCase();
    if (!ALLOWED_TEXT_EXT.has(ext)) continue;
    if (content.length > 1_500_000) continue;
    files[normalized] = content;
  }
  if (!files["index.html"] && typeof defaults.files?.["index.html"] === "string") files["index.html"] = defaults.files["index.html"];
  const rawAssets = arr(record.assets ?? defaults.assets);
  const assets: HyperframesAssetRef[] = [];
  for (const entry of rawAssets) {
    const a = rec(entry);
    const rel = str(a.path).replace(/\\/g, "/").replace(/^\.\//, "");
    if (!rel || rel.startsWith("/") || rel.includes("..") || !rel.startsWith("assets/")) continue;
    const filename = str(a.filename) || path.basename(rel);
    assets.push({
      ...(str(a.assetId) ? { assetId: str(a.assetId) } : {}),
      path: rel,
      filename,
      contentType: str(a.contentType, "application/octet-stream"),
      ...(str(a.role) ? { role: str(a.role) } : {}),
      ...(str(a.sha256) ? { sha256: str(a.sha256) } : {}),
    });
  }
  const width = clampNum(record.width ?? defaults.width, 64, 7680, 1920);
  const height = clampNum(record.height ?? defaults.height, 64, 7680, 1080);
  const fps = clampNum(record.fps ?? defaults.fps, 1, 60, 30);
  const durationSeconds = Math.min(180, Math.max(0.5, round(num(record.durationSeconds ?? defaults.durationSeconds) ?? 6, 2)));
  const generation = rec(record.generation ?? defaults.generation);
  const sourceHash = sha256Text(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}\n${v}`).join("\n"));
  return {
    schema: HYPERFRAMES_SCHEMA,
    name: (str(record.name) || str(defaults.name) || "Projeto HyperFrames").slice(0, 160),
    entry: "index.html",
    width,
    height,
    fps,
    durationSeconds,
    files,
    assets,
    ...(Array.isArray(record.registryItems) ? { registryItems: arr(record.registryItems).map((entry) => rec(entry)).filter((entry) => str(entry.name)).map((entry) => ({ name: str(entry.name), type: (str(entry.type) === "component" ? "component" : "block") as "block" | "component" })).slice(0, 20) } : {}),
    ...(Array.isArray(record.sceneIds) ? { sceneIds: arr(record.sceneIds).map(String).filter(Boolean) } : (Array.isArray(defaults.sceneIds) ? { sceneIds: defaults.sceneIds } : {})),
    ...(Object.keys(generation).length > 0 ? { generation } : {}),
    sourceHash,
    createdAt: str(record.createdAt) || str(defaults.createdAt) || isoNow(),
    updatedAt: str(record.updatedAt) || isoNow(),
  };
}

const REMOTE_RESOURCE_PATTERNS: Array<{ code: string; label: string; re: RegExp }> = [
  { code: "remote_script", label: "Script remoto", re: /<script[^>]+\bsrc\s*=\s*["']\s*(?:https?:)?\/\//i },
  { code: "remote_stylesheet", label: "CSS/stylesheet remoto", re: /<link[^>]+\bhref\s*=\s*["']\s*(?:https?:)?\/\//i },
  { code: "remote_media", label: "Mídia remota", re: /<(?:img|video|audio|source|iframe|object|embed|track)[^>]+\b(?:src|poster)\s*=\s*["']\s*(?:https?:)?\/\//i },
  { code: "css_remote_url", label: "url() remoto em CSS", re: /url\(\s*["']?\s*(?:https?:)?\/\//i },
  { code: "css_import_remote", label: "@import remoto", re: /@import\s+(?:url\()?["']?\s*(?:https?:)?\/\//i },
  { code: "network_fetch", label: "Chamada de rede no código (fetch/XHR/WebSocket/beacon)", re: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\s*\(/ },
  { code: "node_require", label: "Acesso a APIs Node/require", re: /\b(?:require\s*\(|process\.(?:env|binding|mainModule)|child_process|node:fs|node:child_process|from\s+["']node:)/ },
  { code: "dynamic_code", label: "Execução dinâmica de código (eval/Function)", re: /\b(?:eval\s*\(|new\s+Function\s*\()/ },
  { code: "tauri_bridge", label: "Tentativa de acesso à bridge privilegiada do Tauri", re: /__(?:TAURI|TAURI_INTERNALS)__|window\.__TAURI/i },
  { code: "parent_escape", label: "Acesso a janela pai/top/opener", re: /\b(?:window\.parent|window\.top|top\.location|window\.opener|parent\.postMessage)\b/ },
  { code: "storage_access", label: "Acesso a armazenamento/cookies/credenciais do navegador", re: /\b(?:document\.cookie|localStorage|sessionStorage|indexedDB|navigator\.credentials)\b/ },
];

/** Static security gate for authored composition sources. Runs before every browser execution. */
export function scanHyperframesSecurity(doc: HyperframesDocument): { ok: boolean; findings: HyperframesSecurityFinding[] } {
  const findings: HyperframesSecurityFinding[] = [];
  for (const [rel, content] of Object.entries(doc.files)) {
    const ext = path.extname(rel).toLowerCase();
    if (ext === ".html" || ext === ".htm" || ext === ".css" || ext === ".js" || ext === ".mjs" || ext === ".svg") {
      for (const rule of REMOTE_RESOURCE_PATTERNS) {
        if (rule.re.test(content)) findings.push({ severity: "error", code: rule.code, file: rel, message: `${rule.label} bloqueado em ${rel} (render local/offline; rede restrita por padrão).` });
      }
      if (/javascript\s*:/i.test(content) && ext !== ".js" && ext !== ".mjs") {
        findings.push({ severity: "error", code: "javascript_url", file: rel, message: "URL javascript: bloqueada." });
      }
    }
    if (ext === ".html" || ext === ".htm") {
      if (/<iframe\b/i.test(content)) findings.push({ severity: "error", code: "iframe_forbidden", file: rel, message: "iframes não são permitidos na composição (não são fronteira de segurança)." });
      if (/<base\b/i.test(content)) findings.push({ severity: "error", code: "base_tag_forbidden", file: rel, message: "Tag <base> bloqueada para impedir redirecionamento de caminhos." });
    }
  }
  if (!doc.files["index.html"]) findings.push({ severity: "error", code: "missing_index", message: "Arquivo index.html ausente." });
  if (doc.assets.some((asset) => asset.assetId && !/^[0-9a-f-]{36}$/i.test(asset.assetId))) {
    findings.push({ severity: "error", code: "invalid_asset_ref", message: "Referência de ativo inválida." });
  }
  return { ok: findings.every((f) => f.severity !== "error"), findings };
}

export function assertHyperframesSecurity(doc: HyperframesDocument): void {
  const check = scanHyperframesSecurity(doc);
  if (!check.ok) {
    throw new CreativeError("hyperframes_security_blocked", `Código da composição bloqueado pelo sandbox: ${check.findings.filter((f) => f.severity === "error").map((f) => f.message).join(" ")}`, {
      findings: check.findings as unknown as JsonObject[],
    });
  }
}

/** Strip remote resources from registry item sources (they ship CDN demos upstream) so they run offline. */
export function sanitizeRegistryItemHtml(source: string, extraCss = ""): string {
  let html = source
    .replace(/<link\b[^>]*\bhref\s*=\s*["']\s*(?:https?:)?\/\/[^>]*>/gi, "")
    .replace(/<script\b[^>]*\bsrc\s*=\s*["']\s*(?:https?:)?\/\/[^>]*>\s*<\/script>/gi, "")
    .replace(/@import\s+(?:url\()?["']?\s*(?:https?:)?\/\/[^;"')]*["']?\)?\s*;?/gi, "")
    .replace(/url\(\s*["']?\s*(?:https?:)?\/\/[^)]*\)/gi, "none")
    .replace(/https?:\/\/fonts\.googleapis\.com[^"'\s)]*/gi, "")
    .replace(/https?:\/\/fonts\.gstatic\.com[^"'\s)]*/gi, "")
    .replace(/https?:\/\/cdn\.jsdelivr\.net[^"'\s)]*/gi, "")
    .replace(/\s(?:preconnect|dns-prefetch)\b/gi, "");
  if (extraCss) html += `\n<style>${extraCss}</style>`;
  return html;
}

// ---------------------------------------------------------------------------
// Composition generator (original HTML/CSS/GSAP)
// ---------------------------------------------------------------------------

interface BuildContext {
  docName: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  palette: Record<string, string>;
  headingFont: string;
  bodyFont: string;
  assets: HyperframesAssetRef[];
  motion: string;
  sceneCount: number;
}

function findAsset(ctx: BuildContext, pathOrRole?: string): HyperframesAssetRef | null {
  if (!pathOrRole) return null;
  return ctx.assets.find((a) => a.path === pathOrRole || a.filename === pathOrRole || a.role === pathOrRole) ?? null;
}

function splitWords(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function wordsMarkup(text: string, cls: string): string {
  return splitWords(text).map((word, i) => `<span class="${cls}" data-word="${i}">${escHtml(word)}</span>`).join(" ");
}

function transitionAnimations(prefix: string, transition: string, duration: number, firstScene = false): { css: string; js: string } {
  const inner = `#${prefix}-stage`;
  const t = Math.max(0.22, Math.min(0.55, duration * 0.18));
  const exitAt = Math.max(0.2, duration - t);
  const exit = `tl.to(${escJs(inner)}, { opacity: 0, duration: ${round(t, 2)}, ease: "power2.in" }, ${round(exitAt, 2)});`;
  const startOpacity = firstScene ? 1 : 0;
  switch (transition) {
    case "slide-up":
      return { css: "", js: `tl.fromTo(${escJs(inner)}, { opacity: ${startOpacity}, y: 70 }, { opacity: 1, y: 0, duration: ${round(t, 2)}, ease: "power3.out" }, 0); ${exit}` };
    case "slide-left":
      return { css: "", js: `tl.fromTo(${escJs(inner)}, { opacity: ${startOpacity}, x: 90 }, { opacity: 1, x: 0, duration: ${round(t, 2)}, ease: "power3.out" }, 0); ${exit}` };
    case "zoom":
      return { css: "", js: `tl.fromTo(${escJs(inner)}, { opacity: ${startOpacity}, scale: 1.12 }, { opacity: 1, scale: 1, duration: ${round(t, 2)}, ease: "power3.out" }, 0); ${exit}` };
    case "wipe":
      return { css: `#${prefix}-stage { clip-path: inset(0 0 0 0); }`, js: firstScene ? `tl.fromTo(${escJs(inner)}, { opacity: 1, clipPath: "inset(0 40% 0 0)" }, { opacity: 1, clipPath: "inset(0 0% 0 0)", duration: ${round(t, 2)}, ease: "power3.inOut" }, 0); ${exit}` : `tl.fromTo(${escJs(inner)}, { opacity: 1, clipPath: "inset(0 100% 0 0)" }, { opacity: 1, clipPath: "inset(0 0% 0 0)", duration: ${round(t, 2)}, ease: "power3.inOut" }, 0); ${exit}` };
    case "cut":
      return { css: "", js: "" };
    case "fade":
    default:
      return { css: "", js: firstScene ? `tl.fromTo(${escJs(inner)}, { opacity: 1, scale: 0.985 }, { opacity: 1, scale: 1, duration: ${round(t, 2)}, ease: "power2.out" }, 0); ${exit}` : `tl.fromTo(${escJs(inner)}, { opacity: 0 }, { opacity: 1, duration: ${round(t, 2)}, ease: "power2.out" }, 0); ${exit}` };
  }
}

function sceneShell(prefix: string, backgroundCss: string, innerHtml: string, css: string, js: string, width: number, height: number, sceneId: string, duration: number, transition: string, motion: string, accent: string, firstScene = false): string {
  const trans = transitionAnimations(prefix, transition, duration, firstScene);
  const motionEase = motion === "calm" || motion === "corporate" ? "power2.out" : motion === "playful" ? "back.out(1.6)" : "power4.out";
  const script = `{
  const tl = gsap.timeline({ paused: true });
  const easeOut = ${escJs(motionEase)};
  ${trans.js}
  ${js}
  tl.to({}, { duration: 0.001 }, ${round(Math.max(0.1, duration - 0.02), 2)});
  window.__timelines = window.__timelines || {};
  window.__timelines[${escJs(sceneId)}] = tl;
  tl.seek(0);
}`;
  return `<template>
<style>
:root { --scene-accent: ${accent}; }
#root {
  position: absolute; inset: 0; overflow: hidden;
  width: ${width}px; height: ${height}px;
  background: ${backgroundCss};
  -webkit-font-smoothing: antialiased;
}
#${prefix}-stage { position: absolute; inset: 0; overflow: hidden; }
.${prefix}-word { display: inline-block; will-change: transform, opacity; }
.${prefix}-clip { position: absolute; inset: 0; }
${css}
</style>
<div id="root" data-composition-id="${escAttr(sceneId)}" data-width="${width}" data-height="${height}">
  <div id="${prefix}-stage">
    ${innerHtml}
  </div>
</div>
<script>
${script}
</script>
</template>
`;
}

function sceneBackgroundStyle(ctx: BuildContext, spec: HyperframesSceneSpec): { css: string; attr: string } {
  const p = ctx.palette;
  const bg = spec.background ?? "gradient";
  const accent = spec.accent && hexToRgb(spec.accent) ? spec.accent : p.primary;
  const secondary = p.secondary;
  if (bg === "solid") return { css: p.background, attr: `data-hf-role="background" data-background="solid" style="background:${p.background}"` };
  if (bg === "image") return { css: p.background, attr: `data-hf-role="background" data-background="image"` };
  if (bg === "mesh") return {
    css: `radial-gradient(circle at 15% 20%, ${accent}55 0%, transparent 45%), radial-gradient(circle at 85% 70%, ${secondary}44 0%, transparent 50%), linear-gradient(140deg, ${p.background}, ${p.surface})`,
    attr: `data-hf-role="background" data-background="mesh"`,
  };
  return {
    css: `linear-gradient(135deg, ${p.background} 0%, ${p.surface} 55%, ${p.background} 100%)`,
    attr: `data-hf-role="background" data-background="gradient"`,
  };
}

function buildSceneFile(
  scene: HyperframesSceneSpec,
  index: number,
  duration: number,
  total: number,
  ctx: BuildContext,
  registry: Record<string, Record<string, string>>,
): { sceneId: string; file: string; html: string } {
  const sceneId = slug(scene.id || `scene-${index + 1}`, `scene-${index + 1}`);
  const prefix = sceneId;
  const p = ctx.palette;
  const ink = readableOn(p.background, [p.text, "#F7F6F2", "#0B101C"]);
  const muted = readableOn(p.background, [p.muted, "#C8D0DD", "#4A5566"]);
  const accent = scene.accent && hexToRgb(scene.accent) ? scene.accent : (index % 2 === 0 ? p.primary : p.accent);
  const accentInk = readableOn(accent, ["#0B101C", "#FFFFFF", p.text]);
  const transition = scene.transition ?? ((ctx.motion === "calm" || ctx.motion === "corporate") ? "fade" : "slide-up");
  const align = scene.align ?? "left";
  const isPortrait = ctx.height > ctx.width;
  const baseFontSize = Math.round(Math.min(ctx.width, ctx.height) * 0.075);
  const background = sceneBackgroundStyle(ctx, scene);
  const title = str(scene.title) || str(ctx.assets.length > 0 ? "" : "") || "";
  const body = str(scene.body) || "";
  const eyebrow = str(scene.eyebrow) || "";
  const subtitle = str(scene.subtitle) || "";
  const cta = str(scene.cta) || "";
  const footer = str(scene.footer) || "";
  const bullets = textList(scene.bullets, 6);
  const sceneType = scene.type ?? "title";
  const imageAsset = findAsset(ctx, scene.assetPath) ?? (scene.assetRole ? findAsset(ctx, scene.assetRole) : null);
  const accentCss = `linear-gradient(100deg, ${p.primary}, ${p.accent})`;

  // Custom authored scene body: agents can write original HTML/CSS/JS freely.
  if (scene.html) {
    const css = str(scene.css);
    const js = str(scene.js) || `tl.fromTo("#${prefix}-stage", { opacity: 0 }, { opacity: 1, duration: 0.35, ease: "power2.out" }, 0);`;
    const inner = `<div id="${prefix}-stage" data-hf-role="scene-root">${scene.html}</div>`;
    const html = sceneShell(prefix, background.css, inner, css, js, ctx.width, ctx.height, sceneId, duration, transition, ctx.motion, accent, index === 0);
    return { sceneId, file: `compositions/${sceneId}.html`, html };
  }

  let inner = "";
  let css = "";
  let js = "";

  if (sceneType === "title") {
    const heading = title || str(rec(ctx).docName) || "Título";
    const words = splitWords(heading);
    const lines = words.length <= 3 ? [heading] : [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")].filter(Boolean);
    const fontSize = Math.round(Math.min(ctx.width * 0.095, ctx.height * (isPortrait ? 0.13 : 0.18)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-glow { position:absolute; width:${Math.round(ctx.width * 0.62)}px; height:${Math.round(ctx.width * 0.62)}px; border-radius:50%; background:radial-gradient(circle, ${accent}66, transparent 68%); right:-14%; top:-20%; filter:blur(4px); }
.${prefix}-grid { position:absolute; inset:0; background-image:linear-gradient(${ink}12 1px, transparent 1px),linear-gradient(90deg, ${ink}12 1px, transparent 1px); background-size:${Math.round(ctx.width / 12)}px ${Math.round(ctx.width / 12)}px; mask-image:linear-gradient(180deg, transparent, black 25%, black 70%, transparent); }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "13% 9%" : "12% 8%"}; display:flex; flex-direction:column; justify-content:center; gap:${Math.round(baseFontSize * 0.42)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; text-align:${align}; }
.${prefix}-eyebrow { display:inline-flex; align-items:center; gap:12px; width:fit-content; font-size:${Math.round(baseFontSize * 0.42)}px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:${accentInk === "#0B101C" ? ink : accent}; ${align === "center" ? "margin:0 auto;" : ""} }
.${prefix}-eyebrow::before { content:""; display:block; width:38px; height:3px; background:${accent}; border-radius:3px; }
.${prefix}-title { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:0.98; letter-spacing:-0.03em; text-wrap:balance; }
.${prefix}-line { display:block; overflow:visible; }
.${prefix}-sub { margin:0; max-width:${isPortrait ? "100%" : "72%"}; font-size:${Math.round(baseFontSize * 0.58)}px; line-height:1.28; color:${muted}; }
.${prefix}-rule { height:6px; width:${Math.round(ctx.width * 0.18)}px; border-radius:999px; background:${accentCss}; transform-origin:left center; ${align === "center" ? "margin:0 auto;" : ""} }
`;
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background">
  <div id="${prefix}-bg" class="${prefix}-bg"><div class="${prefix}-glow" data-layout-allow-overflow></div><div class="${prefix}-grid"></div></div>
</div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    ${eyebrow ? `<div id="${prefix}-eyebrow" class="${prefix}-eyebrow" data-hf-role="eyebrow">${escHtml(eyebrow)}</div>` : ""}
    <h1 id="${prefix}-title" class="${prefix}-title" data-hf-role="headline">${lines.map((line, li) => `<span class="${prefix}-line" data-line="${li}">${wordsMarkup(line, `${prefix}-word`)}</span>`).join("")}</h1>
    <div id="${prefix}-rule" class="${prefix}-rule"></div>
    ${subtitle || body ? `<p id="${prefix}-body" class="${prefix}-sub" data-hf-role="body">${escHtml(subtitle || body)}</p>` : ""}
  </div>
</div>`;
    js = `
${eyebrow ? `tl.fromTo("#${prefix}-eyebrow", { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.35, ease: easeOut }, 0.12);` : ""}
tl.fromTo("#${prefix}-title .${prefix}-word", { opacity: ${index === 0 ? 1 : 0}, y: ${Math.round(fontSize * 0.32)}, rotateX: 55 }, { opacity: 1, y: 0, rotateX: 0, duration: ${ctx.motion === "calm" ? 0.55 : 0.48}, stagger: ${ctx.motion === "calm" ? 0.06 : 0.065}, ease: easeOut }, ${index === 0 ? 0 : 0.18});
tl.fromTo("#${prefix}-rule", { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.5, ease: "power3.out" }, 0.42);
${subtitle || body ? `tl.fromTo("#${prefix}-body", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.42, ease: "power2.out" }, 0.5);` : ""}
`;
  } else if (sceneType === "statement" || sceneType === "quote") {
    const quote = title || body || "Uma ideia que merece ser vista.";
    const fontSize = Math.round(Math.min(ctx.width * 0.072, ctx.height * (isPortrait ? 0.1 : 0.13)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-orb { position:absolute; width:${Math.round(ctx.width * 0.52)}px; height:${Math.round(ctx.width * 0.52)}px; border-radius:50%; border:1px solid ${accent}55; left:-12%; bottom:-18%; }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "14% 9%" : "12% 12%"}; display:flex; flex-direction:column; justify-content:center; gap:${Math.round(baseFontSize * 0.45)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; text-align:${align}; }
.${prefix}-mark { font-family:'${ctx.headingFont}',sans-serif; font-size:${Math.round(fontSize * 1.9)}px; line-height:0.6; color:${accent}; height:${Math.round(fontSize * 0.8)}px; }
.${prefix}-quote { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:800; font-size:${fontSize}px; line-height:1.04; letter-spacing:-0.025em; text-wrap:balance; }
.${prefix}-body { margin:0; font-size:${Math.round(baseFontSize * 0.52)}px; line-height:1.35; color:${muted}; max-width:${isPortrait ? "100%" : "75%"}; ${align === "center" ? "margin:0 auto;" : ""} }
.${prefix}-line { height:4px; width:${Math.round(ctx.width * 0.12)}px; background:${accentCss}; border-radius:999px; transform-origin:left center; }
`;
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"><div class="${prefix}-orb" data-layout-allow-overflow></div></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    <div id="${prefix}-mark" class="${prefix}-mark" aria-hidden="true">“</div>
    <blockquote id="${prefix}-quote" class="${prefix}-quote" data-hf-role="headline">${wordsMarkup(quote, `${prefix}-word`)}</blockquote>
    <div id="${prefix}-line" class="${prefix}-line"></div>
    ${eyebrow || subtitle || body ? `<p id="${prefix}-body" class="${prefix}-body" data-hf-role="body">${escHtml(subtitle || body || eyebrow)}</p>` : ""}
  </div>
</div>`;
    js = `
tl.fromTo("#${prefix}-mark", { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.8)" }, 0.1);
tl.fromTo("#${prefix}-quote .${prefix}-word", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.42, stagger: 0.035, ease: easeOut }, 0.2);
tl.fromTo("#${prefix}-line", { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: "power2.out" }, 0.5);
${eyebrow || subtitle || body ? `tl.fromTo("#${prefix}-body", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4, ease: "power2.out" }, 0.55);` : ""}
`;
  } else if (sceneType === "metric") {
    const metrics = (scene.metrics?.length ? scene.metrics : [{ label: title || "Resultado", value: 98, suffix: "%" }]).slice(0, 4);
    const first = metrics[0]!;
    const displayValue = first.prefix ? `${first.prefix}${first.value}${first.suffix ?? ""}` : `${first.value}${first.suffix ?? ""}`;
    const fontSize = Math.round(Math.min(ctx.width * 0.16, ctx.height * (isPortrait ? 0.23 : 0.3)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-halo { position:absolute; inset:${isPortrait ? "18% 5%" : "14% 18%"}; border-radius:50%; background:radial-gradient(circle, ${accent}35 0%, transparent 65%); filter:blur(10px); }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "11% 8%" : "11% 8%"}; display:flex; flex-direction:column; justify-content:center; gap:${Math.round(baseFontSize * 0.38)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; }
.${prefix}-eyebrow { font-size:${Math.round(baseFontSize * 0.4)}px; font-weight:700; letter-spacing:0.2em; text-transform:uppercase; color:${muted}; }
.${prefix}-value { font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:0.88; letter-spacing:-0.045em; color:${ink}; font-variant-numeric:tabular-nums; }
.${prefix}-label { font-size:${Math.round(baseFontSize * 0.62)}px; line-height:1.22; color:${ink}; max-width:${isPortrait ? "100%" : "70%"}; }
.${prefix}-note { font-size:${Math.round(baseFontSize * 0.4)}px; color:${muted}; }
.${prefix}-grid { display:grid; grid-template-columns:repeat(${Math.min(3, Math.max(1, metrics.length - 1))}, minmax(0, 1fr)); gap:${Math.round(baseFontSize * 0.35)}px; margin-top:${Math.round(baseFontSize * 0.3)}px; }
.${prefix}-mini { padding:${Math.round(baseFontSize * 0.32)}px ${Math.round(baseFontSize * 0.4)}px; border-radius:18px; border:1px solid ${ink}24; background:${ink}0D; }
.${prefix}-mini b { display:block; font-family:'${ctx.headingFont}',sans-serif; font-size:${Math.round(baseFontSize * 0.82)}px; color:${ink}; }
.${prefix}-mini span { display:block; margin-top:4px; font-size:${Math.round(baseFontSize * 0.36)}px; color:${muted}; }
.${prefix}-bar { height:10px; width:100%; max-width:${Math.round(ctx.width * 0.56)}px; background:${ink}1F; border-radius:999px; overflow:hidden; }
.${prefix}-bar-fill { height:100%; width:100%; background:${accentCss}; transform-origin:left center; border-radius:999px; }
`;
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"><div class="${prefix}-halo" data-layout-allow-overflow></div></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    ${eyebrow ? `<div id="${prefix}-eyebrow" class="${prefix}-eyebrow" data-hf-role="eyebrow">${escHtml(eyebrow)}</div>` : ""}
    <div id="${prefix}-value" class="${prefix}-value" data-hf-role="metric-value" data-target="${first.value}" data-prefix="${escAttr(first.prefix ?? "")}" data-suffix="${escAttr(first.suffix ?? "")}">${escHtml(displayValue)}</div>
    <div id="${prefix}-label" class="${prefix}-label" data-hf-role="headline">${escHtml(first.label)}</div>
    ${title && title !== first.label ? `<div id="${prefix}-body" class="${prefix}-note" data-hf-role="body">${escHtml(title)}</div>` : ""}
    <div id="${prefix}-bar" class="${prefix}-bar"><div id="${prefix}-bar-fill" class="${prefix}-bar-fill"></div></div>
    ${metrics.length > 1 ? `<div class="${prefix}-grid">${metrics.slice(1).map((m, i) => `<div class="${prefix}-mini" data-mini="${i}"><b>${escHtml(`${m.prefix ?? ""}${m.value}${m.suffix ?? ""}`)}</b><span>${escHtml(m.label)}</span></div>`).join("")}</div>` : ""}
  </div>
</div>`;
    js = `
const metricValueEl = document.getElementById("${prefix}-value");
const metricTarget = Number(metricValueEl?.dataset.target || ${first.value});
const metricPrefix = metricValueEl?.dataset.prefix || "";
const metricSuffix = metricValueEl?.dataset.suffix || "";
if (metricValueEl) {
  const counter = { _v: 0 };
  Object.defineProperty(counter, "v", { get() { return this._v; }, set(v) { this._v = v; metricValueEl.textContent = metricPrefix + Math.round(v).toLocaleString("pt-BR") + metricSuffix; } });
  tl.fromTo(counter, { v: 0 }, { v: metricTarget, duration: ${Math.max(0.6, Math.min(1.4, duration * 0.55)).toFixed(2)}, ease: "power2.out" }, 0.15);
}
tl.fromTo("#${prefix}-value", { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.42, ease: easeOut }, 0.1);
tl.fromTo("#${prefix}-label", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.4, ease: "power2.out" }, 0.24);
tl.fromTo("#${prefix}-bar-fill", { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: "power3.out" }, 0.2);
${metrics.length > 1 ? `tl.fromTo("[data-mini]", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.1, ease: "power2.out" }, 0.45);` : ""}
`;
  } else if (sceneType === "chart") {
    const rows = (scene.data?.length ? scene.data : [
      { label: "Jan", value: 42 }, { label: "Fev", value: 58 }, { label: "Mar", value: 71 }, { label: "Abr", value: 96 },
    ]).slice(0, 8);
    const maxValue = Math.max(1, ...rows.map((r) => Number(r.value) || 0));
    const barColors = [p.primary, p.accent, p.secondary, p.primary, p.accent, p.secondary, p.primary, p.accent];
    const titleText = title || "Crescimento em números";
    const fontSize = Math.round(Math.min(ctx.width * 0.05, ctx.height * (isPortrait ? 0.072 : 0.085)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "9% 7%" : "8% 7%"}; display:flex; flex-direction:column; gap:${Math.round(baseFontSize * 0.32)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; }
.${prefix}-eyebrow { font-size:${Math.round(baseFontSize * 0.38)}px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:${muted}; }
.${prefix}-title { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:1.02; letter-spacing:-0.03em; }
.${prefix}-chart { flex:1; display:flex; align-items:stretch; gap:${Math.round(baseFontSize * 0.28)}px; padding-top:${Math.round(baseFontSize * 0.45)}px; min-height:0; }
.${prefix}-col { flex:1; display:flex; flex-direction:column; justify-content:flex-end; gap:10px; min-width:0; }
.${prefix}-val { flex:none; white-space:nowrap; text-align:center; font-family:'${ctx.headingFont}',sans-serif; font-weight:800; font-size:${Math.round(baseFontSize * 0.48)}px; color:${ink}; }
.${prefix}-track { position:relative; flex:1; min-height:0; border-radius:18px; background:${ink}0F; overflow:hidden; }
.${prefix}-bar { position:absolute; left:0; right:0; bottom:0; border-radius:18px; transform-origin:center bottom; }
.${prefix}-label { flex:none; text-align:center; font-size:${Math.round(baseFontSize * 0.36)}px; line-height:1.15; color:${muted}; white-space:normal; overflow-wrap:anywhere; }
`;
    const cols = rows.map((row, i) => `<div class="${prefix}-col" data-col="${i}">
      <div id="${prefix}-val-${i}" class="${prefix}-val" data-target="${row.value}">0</div>
      <div class="${prefix}-track"><div id="${prefix}-bar-${i}" class="${prefix}-bar" data-height="${round((Number(row.value) / maxValue) * 86, 1)}" style="height:${round((Number(row.value) / maxValue) * 86, 1)}%; background:linear-gradient(180deg, ${row.color ?? barColors[i % barColors.length]}, ${row.color ?? barColors[i % barColors.length]}AA);"></div></div>
      <div class="${prefix}-label">${escHtml(row.label)}</div>
    </div>`).join("");
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    ${eyebrow ? `<div id="${prefix}-eyebrow" class="${prefix}-eyebrow" data-hf-role="eyebrow">${escHtml(eyebrow)}</div>` : ""}
    <h2 id="${prefix}-title" class="${prefix}-title" data-hf-role="headline">${escHtml(titleText)}</h2>
    <div class="${prefix}-chart">${cols}</div>
  </div>
</div>`;
    js = `
${eyebrow ? `tl.fromTo("#${prefix}-eyebrow", { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.35, ease: easeOut }, 0.1);` : ""}
tl.fromTo("#${prefix}-title", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.45, ease: easeOut }, 0.16);
${rows.map((row, i) => `
tl.fromTo("#${prefix}-bar-${i}", { scaleY: 0 }, { scaleY: 1, duration: ${round(Math.min(0.9, Math.max(0.45, duration * 0.4)), 2)}, ease: "power3.out" }, ${round(0.32 + i * 0.07, 2)});
(() => {
  const el = document.getElementById("${prefix}-val-${i}");
  if (!el) return;
  const target = ${Number(row.value)};
  const counter = { _v: 0 };
  Object.defineProperty(counter, "v", { get() { return this._v; }, set(v) { this._v = v; el.textContent = Math.round(v).toLocaleString("pt-BR"); } });
  tl.fromTo(counter, { v: 0 }, { v: target, duration: ${round(Math.min(0.9, Math.max(0.45, duration * 0.4)), 2)}, ease: "power2.out" }, ${round(0.32 + i * 0.07, 2)});
})();`).join("")}
`;
  } else if (sceneType === "captions") {
    const cues = (scene.captions?.length ? scene.captions : [title || body || "Legenda animada em destaque"]).map((c) => String(c).trim()).filter(Boolean).slice(0, 6);
    const cueDuration = round(Math.max(0.3, duration / Math.max(1, cues.length)), 2);
    const fontSize = Math.round(Math.min(ctx.width * 0.07, ctx.height * (isPortrait ? 0.075 : 0.095)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-veil { position:absolute; inset:0; background:linear-gradient(180deg, transparent 35%, ${p.background}CC 100%); }
.${prefix}-shape { position:absolute; width:${Math.round(ctx.width * 0.56)}px; height:${Math.round(ctx.width * 0.56)}px; border-radius:50%; background:radial-gradient(circle, ${accent}44, transparent 68%); top:8%; right:-18%; }
.${prefix}-cue { position:absolute; inset:0; display:flex; align-items:flex-end; justify-content:center; padding:0 ${isPortrait ? "9%" : "12%"} ${isPortrait ? Math.round(ctx.height * 0.25) + "px" : Math.round(ctx.height * 0.12) + "px"}; }
.${prefix}-caption { max-width:${isPortrait ? "100%" : "82%"}; text-align:center; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:1.08; letter-spacing:-0.02em; color:#FFFFFF; text-shadow:0 4px 0 ${p.background}, 0 10px 34px ${p.background}AA; }
.${prefix}-caption .${prefix}-word { padding:0 0.08em; }
.${prefix}-accent { display:inline-block; padding:0.04em 0.2em 0.12em; border-radius:0.18em; background:${accent}; color:${accentInk}; }
`;
    const cueHtml = cues.map((cue, i) => {
      const start = round(i * cueDuration, 2);
      const dur = round(i === cues.length - 1 ? Math.max(0.2, duration - start) : cueDuration, 2);
      const words = splitWords(cue);
      const accented = words.map((w, wi) => wi === words.length - 1 ? `<span class="${prefix}-word ${prefix}-accent">${escHtml(w)}</span>` : `<span class="${prefix}-word">${escHtml(w)}</span>`).join(" ");
      return `<div id="${prefix}-cue-${i}" class="clip ${prefix}-clip ${prefix}-cue" data-start="${start}" data-duration="${dur}" data-track-index="1" data-hf-role="caption"><div id="${prefix}-caption-${i}" class="${prefix}-caption">${accented}</div></div>`;
    }).join("\n");
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"><div class="${prefix}-shape" data-layout-allow-overflow></div><div class="${prefix}-veil"></div></div></div>
${cueHtml}`;
    js = cues.map((cue, i) => {
      const start = round(i * cueDuration + 0.06, 2);
      return `tl.fromTo("#${prefix}-caption-${i} .${prefix}-word", { opacity: ${index === 0 && i === 0 ? 1 : 0}, y: 22, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.24, stagger: 0.045, ease: easeOut }, ${index === 0 && i === 0 ? 0 : start});`;
    }).join("\n");
  } else if (sceneType === "cta" || sceneType === "outro") {
    const ctaText = cta || title || "Fale com a gente";
    const heading = title && title !== ctaText ? title : body || "Pronto para o próximo passo?";
    const fontSize = Math.round(Math.min(ctx.width * 0.082, ctx.height * (isPortrait ? 0.1 : 0.13)));
    const logo = findAsset(ctx, scene.assetRole) || findAsset(ctx, "logo");
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-ring { position:absolute; width:${Math.round(ctx.width * 0.62)}px; height:${Math.round(ctx.width * 0.62)}px; border-radius:50%; border:2px solid ${accent}55; right:-16%; bottom:-26%; }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "13% 11%" : "11% 9%"}; display:flex; flex-direction:column; justify-content:center; align-items:${align === "left" ? "flex-start" : "center"}; text-align:${align === "left" ? "left" : "center"}; gap:${Math.round(baseFontSize * 0.4)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; }
.${prefix}-logo { height:${Math.round(baseFontSize * 1.35)}px; width:auto; max-width:${Math.round(ctx.width * 0.3)}px; object-fit:contain; }
.${prefix}-headline { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:1.02; letter-spacing:-0.03em; text-wrap:balance; max-width:${isPortrait ? "100%" : "78%"}; }
.${prefix}-cta { display:inline-flex; align-items:center; justify-content:center; padding:${Math.round(baseFontSize * 0.42)}px ${Math.round(baseFontSize * 0.9)}px; border-radius:999px; background:${accentCss}; color:${accentInk}; font-family:'${ctx.headingFont}',sans-serif; font-weight:800; font-size:${Math.round(baseFontSize * 0.62)}px; letter-spacing:-0.01em; box-shadow:0 18px 50px ${p.background}66; }
.${prefix}-footer { font-size:${Math.round(baseFontSize * 0.36)}px; color:${muted}; letter-spacing:0.04em; }
`;
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"><div class="${prefix}-ring" data-layout-allow-overflow></div></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    ${logo ? `<img id="${prefix}-logo" class="${prefix}-logo" src="${escAttr(logo.path)}" alt="" data-hf-role="logo" />` : ""}
    ${eyebrow ? `<div id="${prefix}-eyebrow" class="${prefix}-eyebrow" data-hf-role="eyebrow" style="max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:center;font-size:${Math.round(baseFontSize * 0.4)}px;letter-spacing:.18em;text-transform:uppercase;font-weight:700;color:${muted}">${escHtml(eyebrow)}</div>` : ""}
    <h2 id="${prefix}-headline" class="${prefix}-headline" data-hf-role="headline">${wordsMarkup(heading, `${prefix}-word`)}</h2>
    <div id="${prefix}-cta" class="${prefix}-cta" data-hf-role="cta">${escHtml(ctaText)}</div>
    ${footer ? `<div id="${prefix}-footer" class="${prefix}-footer" data-hf-role="footer">${escHtml(footer)}</div>` : ""}
  </div>
</div>`;
    js = `
tl.fromTo("#${prefix}-headline .${prefix}-word", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.04, ease: easeOut }, 0.15);
tl.fromTo("#${prefix}-cta", { opacity: 0, scale: 0.86, y: 18 }, { opacity: 1, scale: 1, y: 0, duration: 0.5, ease: "back.out(1.7)" }, 0.45);
${logo ? `tl.fromTo("#${prefix}-logo", { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.4, ease: "power2.out" }, 0.12);` : ""}
${footer ? `tl.fromTo("#${prefix}-footer", { opacity: 0 }, { opacity: 1, duration: 0.35 }, 0.7);` : ""}
`;
  } else if (sceneType === "feature" || sceneType === "product") {
    const image = imageAsset;
    const heading = title || "Produto em destaque";
    const split = ctx.width >= ctx.height;
    const fontSize = Math.round(Math.min(ctx.width * (split ? 0.06 : 0.085), ctx.height * (split ? 0.095 : 0.108)));
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-glow { position:absolute; width:${Math.round(ctx.width * 0.55)}px; height:${Math.round(ctx.width * 0.55)}px; border-radius:50%; background:radial-gradient(circle, ${accent}55, transparent 68%); ${split ? "right:-10%; top:-10%;" : "top:-8%; right:-22%;"} }
.${prefix}-wrap { position:absolute; inset:${isPortrait ? "8% 7%" : "9% 7%"}; display:flex; flex-direction:${split ? "row" : "column"}; align-items:center; gap:${Math.round(baseFontSize * 0.7)}px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; }
.${prefix}-copy { flex:1; display:flex; flex-direction:column; gap:${Math.round(baseFontSize * 0.34)}px; min-width:0; }
.${prefix}-eyebrow { font-size:${Math.round(baseFontSize * 0.38)}px; font-weight:700; letter-spacing:0.18em; text-transform:uppercase; color:${accent}; }
.${prefix}-title { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${fontSize}px; line-height:1.01; letter-spacing:-0.03em; text-wrap:balance; }
.${prefix}-body { margin:0; font-size:${Math.round(baseFontSize * 0.48)}px; line-height:1.35; color:${muted}; max-width:${split ? "96%" : "100%"}; }
.${prefix}-list { display:flex; flex-direction:column; gap:${Math.round(baseFontSize * 0.22)}px; margin:0; padding:0; list-style:none; }
.${prefix}-item { display:flex; align-items:flex-start; gap:12px; font-size:${Math.round(baseFontSize * 0.46)}px; line-height:1.28; color:${ink}; }
.${prefix}-dot { flex:none; width:12px; height:12px; margin-top:0.32em; border-radius:50%; background:${accent}; }
.${prefix}-visual { flex:${split ? "0 0 43%" : "1"}; width:${split ? "43%" : "100%"}; min-width:0; display:flex; align-items:center; justify-content:center; perspective:1400px; }
.${prefix}-card { width:100%; max-height:${isPortrait ? Math.round(ctx.height * 0.5) : Math.round(ctx.height * 0.72)}; border-radius:28px; overflow:hidden; background:${p.surface}; border:1px solid ${ink}22; box-shadow:0 30px 80px ${p.background}AA; transform-style:preserve-3d; }
.${prefix}-card img { display:block; width:100%; height:100%; max-height:${isPortrait ? Math.round(ctx.height * 0.5) : Math.round(ctx.height * 0.72)}; object-fit:contain; background:${p.surface}; }
.${prefix}-badge { position:absolute; left:${split ? "auto" : "8%"}; bottom:10%; padding:12px 20px; border-radius:999px; background:${accentCss}; color:${accentInk}; font-family:'${ctx.headingFont}',sans-serif; font-weight:800; font-size:${Math.round(baseFontSize * 0.38)}px; box-shadow:0 15px 40px ${p.background}88; }
.${prefix}-placeholder { width:100%; aspect-ratio:4/5; background:linear-gradient(150deg, ${p.surface}, ${p.background}); display:flex; align-items:center; justify-content:center; }
.${prefix}-placeholder span { font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${Math.round(baseFontSize * 1.3)}px; color:${accent}CC; letter-spacing:-0.04em; }
`;
    inner = `
<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"><div class="${prefix}-glow" data-layout-allow-overflow></div></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1">
  <div class="${prefix}-wrap">
    <div class="${prefix}-copy">
      ${eyebrow ? `<div id="${prefix}-eyebrow" class="${prefix}-eyebrow" data-hf-role="eyebrow">${escHtml(eyebrow)}</div>` : ""}
      <h2 id="${prefix}-title" class="${prefix}-title" data-hf-role="headline">${wordsMarkup(heading, `${prefix}-word`)}</h2>
      ${body || subtitle ? `<p id="${prefix}-body" class="${prefix}-body" data-hf-role="body">${escHtml(body || subtitle)}</p>` : ""}
      ${bullets.length > 0 ? `<ul class="${prefix}-list">${bullets.map((item, i) => `<li id="${prefix}-item-${i}" class="${prefix}-item" data-hf-role="bullet"><span class="${prefix}-dot"></span><span>${escHtml(item)}</span></li>`).join("")}</ul>` : ""}
    </div>
    <div class="${prefix}-visual">
      <div id="${prefix}-card" class="${prefix}-card">
        ${image ? `<img src="${escAttr(image.path)}" alt="${escAttr(heading)}" data-hf-role="media" />` : `<div class="${prefix}-placeholder"><span>${escHtml(splitWords(heading)[0] ?? "SquadIA")}</span></div>`}
      </div>
    </div>
  </div>
</div>`;
    js = `
${eyebrow ? `tl.fromTo("#${prefix}-eyebrow", { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.34, ease: easeOut }, 0.1);` : ""}
tl.fromTo("#${prefix}-title .${prefix}-word", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.42, stagger: 0.045, ease: easeOut }, 0.16);
${body || subtitle ? `tl.fromTo("#${prefix}-body", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.38, ease: "power2.out" }, 0.34);` : ""}
tl.fromTo("#${prefix}-card", { opacity: 0, y: 34, rotateY: -16, rotateX: 5 }, { opacity: 1, y: 0, rotateY: 0, rotateX: 0, duration: 0.75, ease: "power3.out" }, 0.18);
tl.to("#${prefix}-card", { rotateY: 4, y: -6, duration: ${round(Math.max(0.4, duration * 0.3), 2)}, ease: "sine.inOut" }, 0.95);
${bullets.length > 0 ? `tl.fromTo(".${prefix}-item", { opacity: 0, x: -18 }, { opacity: 1, x: 0, duration: 0.3, stagger: 0.11, ease: "power2.out" }, 0.48);` : ""}
`;
  } else {
    // generic feature-like statement fallback
    const heading = title || body || "SquadIA";
    css = `
.${prefix}-bg { position:absolute; inset:0; background:${background.css}; }
.${prefix}-wrap { position:absolute; inset:12%; display:flex; flex-direction:column; justify-content:center; gap:24px; color:${ink}; font-family:'${ctx.bodyFont}',sans-serif; }
.${prefix}-title { margin:0; font-family:'${ctx.headingFont}',sans-serif; font-weight:900; font-size:${Math.round(Math.min(ctx.width * 0.075, ctx.height * 0.12))}px; line-height:1.04; }
.${prefix}-body { margin:0; font-size:${Math.round(baseFontSize * 0.5)}px; color:${muted}; }
`;
    inner = `<div id="${prefix}-bg-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="0" data-hf-role="background"><div class="${prefix}-bg"></div></div>
<div id="${prefix}-content-clip" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="1"><div class="${prefix}-wrap"><h2 id="${prefix}-title" class="${prefix}-title" data-hf-role="headline">${escHtml(heading)}</h2>${body ? `<p id="${prefix}-body" class="${prefix}-body" data-hf-role="body">${escHtml(body)}</p>` : ""}</div></div>`;
    js = `tl.fromTo("#${prefix}-title", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.45, ease: easeOut }, 0.12);`;
  }

  // Optional curated registry component snippets injected into the scene (sanitized, offline).
  const requestedComponents = (registry["__components__"] ?? {});
  const grain = requestedComponents["grain-overlay"];
  if (grain && (ctx as unknown as { useGrain?: boolean }).useGrain !== false) {
    inner += `\n<div id="${prefix}-grain-layer" class="clip ${prefix}-clip" data-start="0" data-duration="${round(duration, 2)}" data-track-index="9" data-hf-role="overlay">${injectRegistryComponent(grain, prefix)}</div>`;
  }

  const html = sceneShell(prefix, background.css, inner, `${css}\n${background.attr ? "" : ""}`, js, ctx.width, ctx.height, sceneId, duration, transition, ctx.motion, accent, index === 0);
  return { sceneId, file: `compositions/${sceneId}.html`, html };
}

/** Insert a registry component snippet and rewrite its fixed ids/selectors to a scene-scoped namespace. */
export function injectRegistryComponent(snippet: string, prefix: string): string {
  const cleaned = sanitizeRegistryItemHtml(snippet);
  // Keep markup/CSS intact but namespace ids that are not already prefixed to avoid collisions across scenes.
  const ids = new Set<string>();
  for (const match of cleaned.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) ids.add(match[1]!);
  let out = cleaned;
  for (const id of ids) {
    if (id === "root" || id.startsWith(`${prefix}-`)) continue;
    const safe = `${prefix}-${id}`.replace(/[^a-zA-Z0-9_-]/g, "-");
    out = out.replace(new RegExp(`id\\s*=\\s*["']${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "g"), `id="${safe}"`);
    out = out.replace(new RegExp(`#${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"), `#${safe}`);
  }
  return out;
}

function defaultScenes(input: HyperframesBuildInput, ctx: BuildContext): HyperframesSceneSpec[] {
  const brief = rec(input.brief);
  const objective = str(brief.objective) || str(brief.prompt) || input.name;
  const lower = `${objective} ${input.template ?? ""} ${input.style ?? ""}`.toLowerCase();
  const headline = str(brief.headline) || input.name.slice(0, 70);
  const body = str(brief.body) || str(brief.offer) || str(brief.subtitle) || "";
  const cta = str(brief.callToAction) || str(brief.cta) || "Saiba mais";
  const product = str(brief.product) || "";
  const offer = str(brief.offer) || "";
  const bullets = textList(brief.bullets ?? brief.keywords ?? brief.mandatoryElements, 5);
  const mandatory = textList(brief.mandatoryText, 4);
  const assetImage = ctx.assets.find((a) => a.role === "product" || a.role === "product-photo" || a.role === "hero") ?? ctx.assets.find((a) => a.contentType.startsWith("image/") && a.role !== "logo");
  const logo = ctx.assets.find((a) => a.role === "logo");
  const styleText = input.style ?? input.template ?? "";
  const isData = /dados|data|chart|gr[aá]fico|dashboard|m[eé]trica|ranking|n[uú]mero/.test(lower);
  const isInstitutional = /institucional|institutional|empresa|manifesto|prop[oó]sito|marca/.test(lower);
  const isProduct = /produto|product|apresenta|pitch|demo|lan[çc]amento/.test(lower);
  const isExplainer = /explicativ|explainer|como funciona|passo a passo|tutorial/.test(lower);
  const isKinetic = /tipogr[aá]fic|kinetic|typography|frase|manifesto/.test(lower);
  const isVertical = ctx.height > ctx.width;
  const total = ctx.durationSeconds;
  const count = isData ? 3 : isInstitutional ? 4 : isProduct ? 4 : isExplainer ? 4 : isKinetic ? 3 : (isVertical ? 4 : 3);
  const sceneDur = round(total / count, 2);

  if (isData) {
    const series = arr(brief.data).length > 0 ? arr(brief.data) : arr(brief.metrics);
    const metrics = series.length > 0
      ? series.map((entry) => { const r = rec(entry); return { label: str(r.label) || "Indicador", value: num(r.value) ?? 0, suffix: str(r.suffix) || undefined, prefix: str(r.prefix) || undefined }; })
      : [
          { label: "Receita (R$ mi)", value: 42, prefix: "R$ ", suffix: " mi" },
          { label: "Crescimento anual", value: 38, suffix: "%" },
          { label: "Clientes ativos", value: 12800, suffix: "" },
        ];
    const chartData = (metrics.length >= 3 ? metrics.slice(0, 7) : metrics).map((m) => ({ label: m.label.slice(0, 18), value: Number(m.value) || 0 }));
    return [
      { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || "Dados em movimento", title: headline, subtitle: body || "Uma leitura visual dos números que importam.", duration: sceneDur, transition: "slide-up" },
      { id: "scene-2", type: "metric", eyebrow: "Destaque", title: metrics[0]?.label || "Resultado", metrics: metrics.slice(0, 3), duration: sceneDur, transition: "zoom", background: "mesh" },
      { id: "scene-3", type: "chart", eyebrow: "Série comparativa", title: str(brief.chartTitle) || "Evolução dos indicadores", data: chartData, duration: round(total - sceneDur * 2, 2), transition: "slide-up" },
    ];
  }
  if (isInstitutional) {
    return [
      { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || (str(brief.brandName) || "Institucional"), title: headline, subtitle: body || offer || "Nossa visão, nosso jeito de fazer.", duration: sceneDur, transition: "fade", background: "mesh", assetRole: logo ? "logo" : undefined },
      { id: "scene-2", type: "statement", eyebrow: "Propósito", title: str(brief.mission) || offer || "Transformar o mercado com trabalho que a gente assina.", body: body || "Uma história construída em parceria com quem confia na nossa visão.", duration: sceneDur, transition: "slide-up", background: "gradient" },
      { id: "scene-3", type: "metric", eyebrow: "Impacto", title: "Nossos números", metrics: [{ label: str(brief.metricLabel) || "Clientes atendidos", value: num(brief.metricValue) ?? 120, suffix: "+" }], duration: sceneDur, transition: "zoom", background: "mesh" },
      { id: "scene-4", type: "cta", eyebrow: "Vamos juntos", title: cta, body: str(brief.closing) || headline, cta, footer: str(brief.website) || str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(total - sceneDur * 3, 2), transition: "fade", background: "gradient", align: "center" },
    ];
  }
  if (isProduct) {
    return [
      { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || (str(brief.category) || "Novo produto"), title: headline, subtitle: body || offer, duration: sceneDur, transition: "slide-up", background: "gradient" },
      { id: "scene-2", type: "product", eyebrow: "Destaque", title: product || headline, body: body || offer, bullets: bullets.length > 0 ? bullets.slice(0, 3) : ["Design pensado para o dia a dia", "Qualidade verificada", "Pronto para usar"], assetPath: assetImage?.path, assetRole: assetImage?.role ?? "product", duration: sceneDur, transition: "zoom", background: "mesh" },
      { id: "scene-3", type: "feature", eyebrow: "Por que escolher", title: str(brief.benefitHeadline) || "Feito para durar", body: str(brief.benefitBody) || "Detalhes que fazem diferença na experiência.", bullets: bullets.length > 0 ? bullets.slice(0, 4) : ["Acabamento premium", "Resultado consistente", "Suporte dedicado"], assetPath: assetImage?.path, duration: sceneDur, transition: "slide-left", background: "gradient" },
      { id: "scene-4", type: "cta", eyebrow: str(brief.offer) || "Oferta especial", title: headline, cta, body: str(brief.ctaSupport) || "", footer: str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(total - sceneDur * 3, 2), transition: "fade", background: "mesh", align: "center" },
    ];
  }
  if (isExplainer) {
    const steps = textList(brief.steps, 4);
    const stepList = steps.length > 0 ? steps : ["Entenda o contexto", "Veja o passo a passo", "Aplique no seu dia a dia"];
    return [
      { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || "Explicativo", title: headline, subtitle: body || "Em poucos segundos você entende o essencial.", duration: sceneDur, transition: "slide-up" },
      ...stepList.slice(0, 3).map((step, i) => ({
        id: `scene-${i + 2}`,
        type: "feature" as const,
        eyebrow: `Passo ${i + 1}`,
        title: step,
        body: i === 0 ? (body || "Comece pelo ponto mais importante.") : "",
        assetPath: assetImage?.path,
        duration: sceneDur,
        transition: "slide-left" as const,
        background: i % 2 === 0 ? "gradient" as const : "mesh" as const,
      })),
      { id: "scene-5", type: "cta", eyebrow: "Próximo passo", title: headline, cta, footer: str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(Math.max(0.5, total - sceneDur * 4), 2), transition: "fade", align: "center" },
    ];
  }
  if (isKinetic) {
    return [
      { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || "Manifesto", title: headline, subtitle: "", duration: sceneDur, transition: "zoom", background: "gradient", motion: "dynamic" },
      { id: "scene-2", type: "statement", eyebrow: "A ideia", title: body || offer || "Menos ruído. Mais significado.", body: bullets[0] || "", duration: sceneDur, transition: "slide-up", background: "mesh", align: "center" },
      { id: "scene-3", type: "cta", eyebrow: "", title: headline, cta, footer: str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(total - sceneDur * 2, 2), transition: "fade", align: "center", background: "gradient" },
    ];
  }
  if (isVertical) {
    const captions = textList(brief.captions, 6);
    const captionScenes = captions.length > 0 ? captions : mandatory.length > 0 ? mandatory : [headline, body || offer || "Conteúdo que prende atenção", cta];
    return [
      { id: "scene-1", type: "captions", captions: captionScenes.slice(0, 4), duration: sceneDur, transition: "fade", background: "mesh", assetPath: assetImage?.path, align: "center" },
      { id: "scene-2", type: "captions", captions: captionScenes.slice(4, 8).length > 0 ? captionScenes.slice(4, 8) : [cta], duration: sceneDur, transition: "slide-up", background: "gradient", assetPath: assetImage?.path, align: "center" },
      { id: "scene-3", type: "cta", eyebrow: str(brief.eyebrow) || "", title: headline, cta, footer: str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(total - sceneDur * 2, 2), transition: "fade", background: "gradient", align: "center" },
    ];
  }
  return [
    { id: "scene-1", type: "title", eyebrow: str(brief.eyebrow) || (product ? "Novidade" : "Atenção para você"), title: headline, subtitle: body || offer, duration: sceneDur, transition: "slide-up", background: "gradient" },
    { id: "scene-2", type: "product", eyebrow: str(brief.offer) || "Destaque", title: product || headline, body: body, bullets: bullets.length > 0 ? bullets.slice(0, 3) : ["Benefício claro para o dia a dia", "Prova real de valor", "Chamada direta para ação"], assetPath: assetImage?.path, assetRole: assetImage?.role ?? "product", duration: sceneDur, transition: "zoom", background: "mesh" },
    { id: "scene-3", type: "cta", eyebrow: str(brief.urgency) || "", title: headline, cta, body: str(brief.ctaSupport) || "", footer: str(brief.footer) || "", assetRole: logo ? "logo" : undefined, duration: round(total - sceneDur * 2, 2), transition: "fade", background: "gradient", align: "center" },
  ];
}

/** Generate an original, offline-safe HyperFrames project from structured brief/scenes. */
export function buildHyperframesProject(input: HyperframesBuildInput, registry: Record<string, Record<string, string>> = {}): HyperframesDocument {
  const brand = input.brand ?? null;
  const assets = (input.assets ?? []).filter((asset) => asset.path.startsWith("assets/") && !asset.path.includes(".."));
  const width = clampNum(input.width, 64, 7680, 1920);
  const height = clampNum(input.height, 64, 7680, 1080);
  const fps = clampNum(input.fps, 1, 60, 30);
  const brief = rec(input.brief);
  const requestedScenes = Array.isArray(input.scenes) ? input.scenes.filter((s) => s && typeof s === "object") : [];
  const defaultDuration = num(brief.durationSeconds) ?? 8;
  const durationSeconds = Math.min(180, Math.max(0.5, round(num(input.durationSeconds) ?? (requestedScenes.reduce((sum, s) => sum + (num(s.duration) ?? 0), 0) || defaultDuration), 2)));
  const palette = resolvePalette({ ...(brand?.palette ?? {}), ...(input.palette ?? {}) }, brand);
  const headingFont = mapHyperframesFont(input.fonts?.heading ?? brand?.fonts?.heading, "heading");
  const bodyFont = mapHyperframesFont(input.fonts?.body ?? brand?.fonts?.body, "body");
  const motion = str(input.motion) || (input.referenceGuidance?.pacing?.includes("fast") ? "dynamic" : "dynamic");
  const ctx: BuildContext = {
    docName: input.name, width, height, fps, durationSeconds, palette, headingFont, bodyFont, assets, motion,
    sceneCount: requestedScenes.length || 3,
  };
  (ctx as unknown as { useGrain?: boolean }).useGrain = Boolean(input.components?.includes("grain-overlay") || input.components?.includes("grain"));
  const useGrain = Boolean(input.components?.includes("grain-overlay") || input.components?.includes("grain"));
  ctx.sceneCount = requestedScenes.length || defaultScenes(input, ctx).length;
  let sceneSpecs: HyperframesSceneSpec[] = requestedScenes.length > 0 ? requestedScenes : defaultScenes(input, ctx);
  if (sceneSpecs.length === 0) sceneSpecs = defaultScenes(input, ctx);
  if (sceneSpecs.length > 24) sceneSpecs = sceneSpecs.slice(0, 24);

  const registryForScenes: Record<string, Record<string, string>> = { ...registry };
  if (useGrain && !registryForScenes["__components__"]) registryForScenes["__components__"] = {};
  if (useGrain) registryForScenes["__components__"]!["grain-overlay"] = registry["grain-overlay"]?.html ?? registry["__components__"]?.["grain-overlay"] ?? GRAIN_OVERLAY_FALLBACK;

  const explicitDurations = sceneSpecs.map((s) => num(s.duration));
  let durations: number[];
  if (explicitDurations.every((d) => d !== undefined && d > 0)) {
    const raw = explicitDurations as number[];
    const rawTotal = raw.reduce((a, b) => a + b, 0);
    const scaleFactor = rawTotal > 0 ? durationSeconds / rawTotal : 1;
    durations = raw.map((d) => Math.max(0.4, round(d * scaleFactor, 2)));
  } else {
    const each = round(durationSeconds / sceneSpecs.length, 2);
    durations = sceneSpecs.map(() => each);
  }
  // Adjust rounding drift on last scene.
  const sum = durations.reduce((a, b) => a + b, 0);
  durations[durations.length - 1] = round(Math.max(0.4, durations[durations.length - 1]! + (durationSeconds - sum)), 2);

  const files: Record<string, string> = {};
  const sceneIds: string[] = [];
  const seen = new Set<string>();
  const mountRows: Array<{ id: string; start: number; duration: number; file: string; trackIndex: number }> = [];
  let cursor = 0;
  sceneSpecs.forEach((spec, index) => {
    let id = slug(spec.id || `scene-${index + 1}`, `scene-${index + 1}`);
    while (seen.has(id)) id = `${id}-${index + 1}`;
    seen.add(id);
    const dur = durations[index]!;
    const sceneWithId = { ...spec, id };
    const built = buildSceneFile(sceneWithId, index, dur, durationSeconds, ctx, registryForScenes);
    files[built.file] = built.html;
    sceneIds.push(built.sceneId);
    mountRows.push({ id: built.sceneId, start: round(cursor, 2), duration: dur, file: built.file, trackIndex: 0 });
    cursor += dur;
  });

  const lang = str(brief.language) || "pt-BR";
  const variables = input.variables ?? {};
  const variablesDecl = Object.entries(variables).map(([id, value]) => ({
    id, type: typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string", label: id, default: value,
  }));
  const indexHtml = `<!doctype html>
<html lang="${escAttr(lang)}"${variablesDecl.length > 0 ? ` data-composition-variables='${escAttr(JSON.stringify(variablesDecl))}'` : ""}>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, height=${height}" />
  <title>${escHtml(input.name)}</title>
  <script src="assets/vendor/gsap.min.js"></script>
  <style>
    html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: ${palette.background}; font-family: '${bodyFont}', sans-serif; }
    *, *::before, *::after { box-sizing: border-box; }
    #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
  </style>
</head>
<body>
  <div id="root" data-composition-id="main" data-start="0" data-duration="${durationSeconds}" data-width="${width}" data-height="${height}">
${mountRows.map((row, i) => `    <div id="host-${row.id}" class="clip" data-composition-id="${escAttr(row.id)}" data-composition-src="${escAttr(row.file)}" data-start="${row.start}" data-duration="${row.duration}" data-track-index="${i % 2}" data-width="${width}" data-height="${height}"></div>`).join("\n")}
  </div>
  <script>
    window.__timelines = window.__timelines || {};
    window.__timelines["main"] = gsap.timeline({ paused: true });
  </script>
</body>
</html>`;
  files["index.html"] = indexHtml;

  const reference = input.referenceGuidance ?? null;
  const generation: JsonObject = {
    template: input.template ?? null,
    style: input.style ?? null,
    motion,
    brief: brief as JsonObject,
    scenes: sceneSpecs as unknown as JsonObject[],
    sceneDurations: durations,
    components: (input.components ?? []) as unknown as JsonObject[],
    ...(input.referenceAnalysisId ? { referenceAnalysisId: input.referenceAnalysisId } : {}),
    ...(reference ? {
      referenceGuidance: {
        pacing: reference.pacing ?? null,
        transitions: reference.transitions ?? [],
        cameraGrammar: reference.cameraGrammar ?? [],
        lightingGrammar: reference.lightingGrammar ?? [],
        styleTokens: reference.styleTokens ?? [],
        beatTemplate: reference.beatTemplate ?? [],
      } as JsonObject,
    } : {}),
    originalWorkNotice: "Composição original gerada pelo SquadIA a partir do briefing/marca do cliente; referências audiovisuais orientam apenas técnicas (ritmo, câmera, luz, transições), sem cópia de conteúdo protegido.",
  };
  const doc = normalizeHyperframesDocument({
    schema: HYPERFRAMES_SCHEMA,
    name: input.name,
    entry: "index.html",
    width, height, fps, durationSeconds,
    files,
    assets,
    sceneIds,
    generation,
    createdAt: isoNow(),
    updatedAt: isoNow(),
  });
  assertHyperframesSecurity(doc);
  return doc;
}

const GRAIN_OVERLAY_FALLBACK = `<div style="position:absolute;inset:0;pointer-events:none;opacity:.12;background:radial-gradient(circle at 30% 30%, #fff3, transparent 60%), url('data:image/svg+xml,%3Csvg viewBox=%270 0 128 128%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cfilter id=%27n%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%27.8%27 numOctaves=%272%27/%3E%3C/filter%3E%3Crect width=%27100%25%27 height=%27100%25%27 filter=%27url(%23n)%27 opacity=%27.35%27/%3E%3C/svg%3E');"></div>`;

// ---------------------------------------------------------------------------
// Runtime execution (pinned CLI, isolated env, progress parsing)
// ---------------------------------------------------------------------------

export function hyperframesRuntimeEnv(runtime: HyperframesRuntime, extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const nodeDir = path.dirname(runtime.nodePath);
  const chromeDir = path.dirname(runtime.chromePath);
  return {
    PATH: `${nodeDir}${path.delimiter}${chromeDir}${path.delimiter}${process.env.PATH ?? ""}`,
    HYPERFRAMES_NO_TELEMETRY: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_SKIP_SKILLS: "1",
    HYPERFRAMES_NO_AUTO_INSTALL: "1",
    HYPERFRAMES_NO_OPTIONAL_INSTALL: "1",
    DO_NOT_TRACK: "1",
    CI: "1",
    PRODUCER_RESTRICT_PAGE_NETWORK: "1",
    HYPERFRAMES_BROWSER_PATH: runtime.chromePath,
    HYPERFRAMES_CONFIG_DIR: path.join(runtime.installPath, "config"),
    HYPERFRAMES_CACHE_DIR: path.join(runtime.installPath, "cache"),
    HYPERFRAMES_HISTORY_ROOT: path.join(runtime.installPath, "history"),
    HYPERFRAMES_GSAP_BASE_URL: "/vendor/npm",
    ...extra,
  };
}

export function parseHyperframesProgressLine(line: string): { code: string; done?: number; total?: number; pct: number } | null {
  const trimmed = line.trim();
  if (trimmed.startsWith("@hf-progress ")) {
    try {
      const d = rec(JSON.parse(trimmed.slice("@hf-progress ".length)));
      const pct = typeof d.pct === "number" ? Math.max(0, Math.min(100, Math.round(d.pct))) : null;
      if (pct !== null) return { code: str(d.code, "progress"), done: num(d.done), total: num(d.total), pct };
    } catch { /* ignore malformed progress line */ }
  }
  const percent = trimmed.match(/\b(\d{1,3})%/);
  if (percent && /(?:render|captur|encod|assembl|frame|snapshot|check)/i.test(trimmed)) {
    const pct = Math.max(0, Math.min(100, Number(percent[1])));
    return { code: "progress", pct };
  }
  return null;
}

export function parseJsonOutput<T = JsonObject>(stdout: string): T | null {
  const text = stdout.trim();
  if (!text) return null;
  try { return JSON.parse(text) as T; } catch { /* scan last object */ }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (!lines[i]!.startsWith("{")) continue;
    try { return JSON.parse(lines.slice(i).join("\n")) as T; } catch { /* keep scanning */ }
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)) as T; } catch { /* ignore */ }
  }
  return null;
}

// ---------------------------------------------------------------------------
// SDK adapter (dynamic import from installed runtime; pinned public API)
// ---------------------------------------------------------------------------

interface SdkElement {
  id: string;
  scopedId?: string;
  tag?: string;
  text?: string;
  attributes?: Record<string, string>;
  classNames?: string[];
}
interface SdkComposition {
  getElements(): SdkElement[];
  find(query: Record<string, unknown>): string[];
  setText(id: string, value: string): void;
  setStyle(id: string, styles: Record<string, string | null>): void;
  setAttribute(id: string, name: string, value: string | null): void;
  setTiming(id: string, timing: { start?: number; duration?: number; trackIndex?: number }): void;
  removeElement(id: string): void;
  addElement(parent: string | null, index: number, html: string): string;
  setVariableValue(id: string, value: string | number | boolean): void;
  serialize(): string;
  dispose(): void;
}
interface HyperframesSdkModule {
  openComposition(html: string): Promise<SdkComposition>;
}

export async function loadHyperframesSdk(runtime: HyperframesRuntime): Promise<HyperframesSdkModule> {
  try {
    const mod = await import(pathToFileURL(runtime.sdkEntry).href) as Partial<HyperframesSdkModule>;
    if (typeof mod.openComposition !== "function") throw new Error("openComposition ausente");
    return mod as HyperframesSdkModule;
  } catch (err) {
    throw new CreativeError("hyperframes_runtime_invalid", `Não foi possível carregar @hyperframes/sdk do componente instalado: ${err instanceof Error ? err.message : String(err)}. Reinstale o componente hyperframes.`);
  }
}

function resolveTarget(comp: SdkComposition, target: string): string | null {
  const t = target.trim();
  if (!t) return null;
  const elements = comp.getElements();
  const direct = elements.find((el) => el.id === t || el.scopedId === t || el.attributes?.["data-hf-id"] === t || el.attributes?.id === t);
  if (direct) return direct.id;
  if (t.startsWith("#")) {
    const selector = t.slice(1);
    const byId = elements.find((el) => el.attributes?.id === selector || el.id === selector);
    if (byId) return byId.id;
  }
  if (t.startsWith(".")) {
    const cls = t.slice(1);
    const byClass = elements.find((el) => (el.classNames ?? []).includes(cls) || (el.attributes?.class ?? "").split(/\s+/).includes(cls));
    if (byClass) return byClass.id;
  }
  const roleMatch = t.match(/^role:(.+)$/);
  if (roleMatch) {
    const role = roleMatch[1]!.toLowerCase();
    const byRole = elements.find((el) => el.attributes?.["data-hf-role"] === role);
    if (byRole) return byRole.id;
    const idSuffixes: Record<string, string[]> = {
      headline: ["-title", "-headline", "-quote"],
      body: ["-body", "-sub"],
      cta: ["-cta"],
      eyebrow: ["-eyebrow"],
      footer: ["-footer"],
      caption: ["-caption-0", "-caption"],
      metric: ["-metric-value", "-value"],
      "metric-value": ["-metric-value", "-value"],
      logo: ["-logo"],
      media: ["-card", "-media"],
      background: ["-bg", "-bg-clip", "root"],
    };
    const suffixes = idSuffixes[role] ?? [`-${role}`];
    for (const suffix of suffixes) {
      const byId = elements.find((el) => {
        const id = el.attributes?.id ?? "";
        return id === suffix || id.endsWith(suffix);
      });
      if (byId) return byId.id;
    }
    if (role === "headline") {
      const heading = elements.find((el) => ["h1", "h2", "h3", "blockquote"].includes((el.tag ?? "").toLowerCase()));
      if (heading) return heading.id;
    }
    if (role === "media") {
      const media = elements.find((el) => ["img", "video"].includes((el.tag ?? "").toLowerCase()));
      if (media) return media.id;
    }
    if (role === "caption") {
      const caption = elements.find((el) => (el.classNames ?? []).some((c) => /caption/.test(c)));
      if (caption) return caption.id;
    }
  }
  const tagMatch = t.match(/^<([a-z0-9]+)>$/i);
  if (tagMatch) {
    const byTag = elements.find((el) => (el.tag ?? "").toLowerCase() === tagMatch[1]!.toLowerCase());
    if (byTag) return byTag.id;
  }
  const attrMatch = t.match(/^\[([a-zA-Z0-9_-]+)=["']?([^\]"']+)["']?\]$/);
  if (attrMatch) {
    const byAttr = elements.find((el) => el.attributes?.[attrMatch[1]!] === attrMatch[2]);
    if (byAttr) return byAttr.id;
  }
  return null;
}

function camelToKebab(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}
function styleRecord(input: Record<string, unknown>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === null) { out[camelToKebab(key)] = null; continue; }
    if (typeof value !== "string" && typeof value !== "number") continue;
    out[camelToKebab(key)] = String(value);
  }
  return out;
}

/** Parse simple natural-language edit instructions into structured ops (PT/EN). */
export function parseHyperframesInstruction(instruction: string, doc: HyperframesDocument): HyperframesEditOperation[] {
  const text = instruction.trim();
  const ops: HyperframesEditOperation[] = [];
  if (!text) return ops;
  const lower = text.toLowerCase();
  const quoted = [...text.matchAll(/["“”'‘’]([^"“”'‘’]{1,240})["“”'‘’]/g)].map((m) => m[1]!.trim()).filter(Boolean);

  // Background color: "fundo #0b1220" / "background to #112233"
  const bg = text.match(/(?:fundo|background)[^#]*(#[0-9a-fA-F]{3,8})/i);
  if (bg) ops.push({ type: "set_background", value: bg[1]! });

  // Color: "cor do título para #..." / "deixe o título vermelho"? handle hex + accent
  const colorTarget = /(?:cor|color)\s+(?:do|da|de|the)?\s*(t[ií]tulo|headline|cta|bot[aã]o|texto|body|fundo|accent|destaque)/i.exec(text);
  const colorHex = text.match(/#[0-9a-fA-F]{3,8}/);
  if (colorTarget && colorHex && !bg) {
    const roleMap: Record<string, string> = { "título": "headline", titulo: "headline", headline: "headline", cta: "cta", botão: "cta", botao: "cta", texto: "body", body: "body", accent: "accent", destaque: "accent" };
    const key = colorTarget[1]!.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const role = roleMap[key] ?? "headline";
    ops.push({ type: "set_style", target: `role:${role}`, style: { color: colorHex[0] } });
  } else if (/(?:destaque|accent|cor de destaque)/i.test(lower)) {
    const hex = text.match(/#[0-9a-fA-F]{3,8}/);
    if (hex) ops.push({ type: "set_style", target: "role:accent", style: { backgroundColor: hex[0] } });
  }

  // Headline / title text
  if (/(?:t[ií]tulo|headline|manchete)/i.test(text)) {
    const targetQuote = quoted[0];
    const after = text.match(/(?:para|to|como)\s+(?:["“”'‘’])?([^"“”'‘’]{2,200})["“”'‘’]?$/i);
    const newText = targetQuote ?? (after ? after[1]!.trim() : "");
    if (newText) ops.push({ type: "set_text", target: "role:headline", text: newText });
  } else if (quoted.length >= 2) {
    // "troque X por Y": replace existing text matching X with Y
    const replace = text.match(/(?:troque|substitua|mude|altere|replace|change)\s+["“”'‘’]?(.+?)["“”'‘’]?\s+(?:para|por|to|with)\s+["“”'‘’]?(.+?)["“”'‘’]?$/i);
    if (replace) {
      ops.push({ type: "set_text", target: replace[1]!.trim(), text: replace[2]!.trim() });
      return ops;
    }
    ops.push({ type: "set_text", target: "role:headline", text: quoted[0]! });
  }

  // Body subtitle / CTA
  if (/(?:subt[ií]tulo|subtitle|texto de apoio|corpo|body)/i.test(text)) {
    const match = text.match(/(?:para|to)\s+["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i);
    const val = match?.[1]?.trim() || quoted[0];
    if (val) ops.push({ type: "set_text", target: "role:body", text: val });
  }
  if (/(?:cta|chamada|bot[aã]o|call to action)/i.test(text)) {
    const match = text.match(/(?:para|to)\s+["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i);
    const val = match?.[1]?.trim() || quoted[0];
    if (val) ops.push({ type: "set_text", target: "role:cta", text: val });
  }

  // Timing: "duração ... 3s" / "start ... 1.5s"
  const durMatch = text.match(/(?:dura[çc][ãa]o|duration)[^0-9]*([0-9]+(?:[.,][0-9]+)?)\s*s/i);
  if (durMatch) {
    const sceneMatch = text.match(/cena\s*(\d+)/i);
    const sceneIndex = sceneMatch ? Number(sceneMatch[1]) - 1 : 0;
    const scene = doc.files[`compositions/${(doc.sceneIds ?? [])[sceneIndex] ?? ""}.html`];
    if (scene) {
      const ids = [...scene.matchAll(/\bid="([^"]+-content-clip)"/g)].map((m) => m[1]);
      if (ids[0]) ops.push({ type: "set_timing", target: ids[0], duration: Number(durMatch[1]!.replace(",", ".")) });
    }
  }

  // Transition: "transição ... fade/slide/zoom/cut" -> record as metadata edit via set_variable? Use set_transition scene op.
  const trans = text.match(/transi[çc][ãa]o[^a-z0-9]*(fade|slide-up|slide-left|zoom|wipe|cut|deslizar|zoom|fade)/i);
  if (trans) {
    const raw = trans[1]!.toLowerCase();
    const map: Record<string, string> = { deslizar: "slide-up" };
    const transition = map[raw] ?? raw;
    const sceneMatch = text.match(/cena\s*(\d+)/i);
    const sceneIndex = sceneMatch ? Number(sceneMatch[1]) - 1 : 0;
    const sceneId = (doc.sceneIds ?? [])[sceneIndex];
    if (sceneId) ops.push({ type: "set_transition", sceneId, transition });
  }

  // Add scene: "adicione uma cena ..."
  if (/(?:adicione|adicionar|add|inclua)\s+(?:uma\s+)?cena/i.test(text)) {
    const titleMatch = text.match(/cena[^"“”'‘’]*["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i);
    ops.push({
      type: "add_scene",
      scene: {
        type: /cta|chamada/i.test(text) ? "cta" : /gr[aá]fico|chart|dados/i.test(text) ? "chart" : "title",
        title: titleMatch?.[1] || quoted[0] || "Nova cena",
        body: quoted[1] || "",
        cta: /cta|chamada/i.test(text) ? (quoted[2] || quoted[0] || "Saiba mais") : undefined,
        duration: Math.max(1, Number(durMatch?.[1]?.replace(",", ".") ?? 2.5)),
      },
    });
  }
  return ops;
}

/** Apply structured edits using @hyperframes/sdk on authored HTML files; preserves untouched elements/files. */
export async function applyHyperframesEdits(
  docInput: HyperframesDocument,
  operations: HyperframesEditOperation[],
  runtime: HyperframesRuntime,
): Promise<{ document: HyperframesDocument; changed: string[]; preserved: string[]; warnings: string[] }> {
  let doc = normalizeHyperframesDocument(docInput);
  const sdk = await loadHyperframesSdk(runtime);
  const changed: string[] = [];
  const warnings: string[] = [];
  const files = { ...doc.files };
  const assetRefs = [...doc.assets];
  const generation = rec(doc.generation);
  let sceneSpecs = arr(generation.scenes).map((s) => ({ ...rec(s) })) as HyperframesSceneSpec[];
  let sceneIds = [...(doc.sceneIds ?? [])];
  const edge = doc.assets.find((a) => a.role === "logo") ?? doc.assets.find((a) => a.contentType.startsWith("image/"));
  const contextForAdd = (): BuildContext => ({
    docName: doc.name,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    durationSeconds: doc.durationSeconds,
    palette: resolvePalette({}, null),
    headingFont: "Poppins",
    bodyFont: "Inter",
    assets: assetRefs,
    motion: str(generation.motion) || "dynamic",
    sceneCount: sceneIds.length + 1,
  });
  const contextForAdd2 = contextForAdd();
  void edge;
  const htmlFiles = Object.keys(files).filter((name) => name.endsWith(".html"));
  const openCache = new Map<string, SdkComposition>();
  const getComp = async (file: string): Promise<SdkComposition | null> => {
    if (openCache.has(file)) return openCache.get(file)!;
    if (typeof files[file] !== "string") return null;
    const comp = await sdk.openComposition(files[file]!);
    openCache.set(file, comp);
    return comp;
  };
  const findFileForTarget = async (target: string, preferred?: string): Promise<{ file: string; comp: SdkComposition; elementId: string } | null> => {
    const candidates = preferred ? [preferred, ...htmlFiles.filter((f) => f !== preferred)] : htmlFiles;
    for (const file of candidates) {
      const comp = await getComp(file);
      if (!comp) continue;
      const id = resolveTarget(comp, target);
      if (id) return { file, comp, elementId: id };
    }
    return null;
  };
  const allElementTexts = async (): Promise<Array<{ file: string; comp: SdkComposition; el: SdkElement }>> => {
    const out: Array<{ file: string; comp: SdkComposition; el: SdkElement }> = [];
    for (const file of htmlFiles) {
      const comp = await getComp(file);
      if (!comp) continue;
      for (const el of comp.getElements()) out.push({ file, comp, el });
    }
    return out;
  };

  for (const op of operations) {
    try {
      if (op.type === "set_text") {
        const target = op.target || "role:headline";
        const newText = str(op.text);
        if (!newText) continue;
        if (target.startsWith("role:")) {
          let any = false;
          for (const file of htmlFiles) {
            const comp = await getComp(file);
            if (!comp) continue;
            const id = resolveTarget(comp, target);
            if (id) { comp.setText(id, newText); any = true; }
          }
          if (any) { changed.push(target); continue; }
        }
        const found = await findFileForTarget(target);
        if (found) {
          found.comp.setText(found.elementId, newText);
          changed.push(target);
          continue;
        }
        // Fallback: match existing text content (inverse edit "troque X por Y")
        const all = await allElementTexts();
        const match = all.find((entry) => (entry.el.attributes?.["data-hf-role"] && entry.el.text?.trim()) && entry.el.text?.trim().toLowerCase() === target.toLowerCase())
          ?? all.find((entry) => entry.el.classNames?.includes("clip") && entry.el.text?.trim().toLowerCase().includes(target.toLowerCase()) && entry.el.tag !== "div");
        if (match) {
          match.comp.setText(match.el.id, newText);
          changed.push(match.el.attributes?.id ?? match.el.id);
        } else {
          warnings.push(`Elemento de texto "${target}" não encontrado; instrução ignorada.`);
        }
      } else if (op.type === "set_style") {
        const target = op.target || "role:headline";
        const styles = styleRecord(rec(op.style));
        if (Object.keys(styles).length === 0) continue;
        if (target === "role:accent") {
          let any = false;
          for (const file of htmlFiles) {
            const comp = await getComp(file);
            if (!comp) continue;
            const elements = comp.getElements();
            for (const el of elements) {
              const cls = (el.classNames ?? []).join(" ");
              const id = el.attributes?.id ?? "";
              if (/accent|rule|bar-fill|badge|cta/.test(cls) || /accent|rule|bar-fill|badge|cta/.test(id)) {
                comp.setStyle(el.id, styles);
                any = true;
              }
            }
          }
          if (any) changed.push("accent");
          continue;
        }
        if (target.startsWith("role:")) {
          let anyStyle = false;
          for (const file of htmlFiles) {
            const comp = await getComp(file);
            if (!comp) continue;
            const id = resolveTarget(comp, target);
            if (id) { comp.setStyle(id, styles); anyStyle = true; }
          }
          if (anyStyle) { changed.push(target); continue; }
        }
        const found = await findFileForTarget(target);
        if (found) {
          found.comp.setStyle(found.elementId, styles);
          changed.push(target);
        } else {
          warnings.push(`Elemento "${target}" não encontrado para estilo.`);
        }
      } else if (op.type === "set_background") {
        const color = str(op.value ?? op.text);
        if (!hexToRgb(color)) { warnings.push("Cor de fundo inválida; use hexadecimal (#RRGGBB)."); continue; }
        for (const file of htmlFiles) {
          const comp = await getComp(file);
          if (!comp) continue;
          const roots = comp.getElements().filter((el) => el.attributes?.["data-hf-role"] === "background" || el.attributes?.id === "root" || (el.classNames ?? []).some((c) => /-(bg|background)$/.test(c)));
          for (const el of roots) comp.setStyle(el.id, { backgroundColor: color, backgroundImage: "none" });
        }
        // Rewrite the root CSS ground so preview/index matches.
        if (typeof files["index.html"] === "string") {
          files["index.html"] = files["index.html"]!.replace(/background:\s*#[0-9a-fA-F]{3,8}/g, `background: ${color}`);
        }
        changed.push("background");
      } else if (op.type === "set_timing") {
        const target = op.target || "role:headline";
        const found = await findFileForTarget(target, op.file);
        if (!found) { warnings.push(`Elemento "${target}" não encontrado para timing.`); continue; }
        found.comp.setTiming(found.elementId, {
          ...(op.start !== undefined ? { start: Math.max(0, Number(op.start)) } : {}),
          ...(op.duration !== undefined ? { duration: Math.max(0.05, Number(op.duration)) } : {}),
          ...(op.trackIndex !== undefined ? { trackIndex: Math.max(0, Math.round(Number(op.trackIndex))) } : {}),
        });
        changed.push(`${target}:timing`);
      } else if (op.type === "set_attribute") {
        const target = op.target || "";
        const found = await findFileForTarget(target, op.file);
        if (!found || !op.name) { warnings.push(`Atributo não aplicado (${target}).`); continue; }
        found.comp.setAttribute(found.elementId, op.name, op.value === null || op.value === undefined ? null : String(op.value));
        changed.push(`${target}:attr:${op.name}`);
      } else if (op.type === "set_variable") {
        const comp = await getComp("index.html");
        if (!comp || !op.name) continue;
        comp.setVariableValue(op.name, op.value as string | number | boolean);
        changed.push(`variable:${op.name}`);
      } else if (op.type === "replace_asset") {
        let asset = op.assetId ? assetRefs.find((a) => a.assetId === op.assetId) : assetRefs.find((a) => a.path === op.assetPath || a.filename === op.assetPath);
        if (!asset && op.assetId) {
          const relPath = `assets/media/${slug(op.assetPath || op.assetId).slice(0, 48)}.bin`;
          asset = { assetId: op.assetId, path: relPath, filename: path.basename(relPath), contentType: "application/octet-stream" };
          assetRefs.push(asset);
        }
        if (!asset) { warnings.push("Ativo não encontrado para substituição."); continue; }
        const target = op.target || "role:media";
        const found = await findFileForTarget(target);
        if (found) {
          found.comp.setAttribute(found.elementId, "src", asset.path);
          changed.push(`asset:${asset.path}`);
        } else {
          warnings.push(`Elemento de mídia "${target}" não encontrado.`);
        }
      } else if (op.type === "set_transition") {
        const sceneId = op.sceneId || sceneIds[0];
        if (!sceneId) continue;
        const specIndex = sceneIds.indexOf(sceneId);
        const spec = specIndex >= 0 ? sceneSpecs[specIndex] : undefined;
        if (spec) {
          await Promise.all([...openCache.values()].map((c) => { try { c.dispose(); } catch { /* ignore */ } }));
          openCache.clear();
          sceneSpecs = sceneSpecs.map((s, i) => i === specIndex ? { ...s, transition: (op.transition as HyperframesSceneSpec["transition"]) ?? "fade" } : s);
          const nextGen: JsonObject = { ...generation, scenes: sceneSpecs as unknown as JsonObject[] };
          const registry: Record<string, Record<string, string>> = {};
          if (typeof files["compositions/_registry-grain.html"] === "string") registry["grain-overlay"] = { html: files["compositions/_registry-grain.html"] };
          const rebuilt = buildHyperframesProject({
            name: doc.name,
            brief: rec(generation.brief),
            scenes: sceneSpecs,
            style: str(generation.style) || undefined,
            template: str(generation.template) || undefined,
            motion: str(generation.motion) || "dynamic",
            width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: doc.durationSeconds,
            assets: assetRefs,
            palette: resolvePalette({}, null),
            referenceAnalysisId: str(generation.referenceAnalysisId) || null,
          }, registry);
          // Preserve manual SDK edits in untouched scene files.
          for (const [file, content] of Object.entries(rebuilt.files)) {
            if (file === "index.html" || file === `compositions/${sceneId}.html`) files[file] = content;
          }
          files["index.html"] = rebuilt.files["index.html"]!;
          // Keep sceneSpecs sync with rebuilt scene ids.
          const nextIds = (rebuilt.sceneIds ?? sceneIds).slice();
          if (nextIds[specIndex] === sceneId) sceneIds = nextIds;
          void nextGen;
          changed.push(`transition:${sceneId}`);
        }
      } else if (op.type === "add_scene") {
        const sceneSpec = op.scene ?? { type: "title", title: op.name || "Nova cena", duration: 2.5 };
        if (sceneIds.length >= 24) { warnings.push("Limite de 24 cenas atingido."); continue; }
        await Promise.all([...openCache.values()].map((c) => { try { c.dispose(); } catch { /* ignore */ } }));
        openCache.clear();
        const baseDuration = num(sceneSpec.duration) ?? 2.5;
        const nextDuration = round(doc.durationSeconds + baseDuration, 2);
        const newSpecs = [...sceneSpecs, { ...sceneSpec, id: sceneSpec.id || `scene-${sceneIds.length + 1}`, duration: baseDuration }];
        const rebuilt = buildHyperframesProject({
          name: doc.name,
          brief: rec(generation.brief),
          scenes: newSpecs,
          style: str(generation.style) || undefined,
          template: str(generation.template) || undefined,
          motion: str(generation.motion) || "dynamic",
          width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: nextDuration,
          assets: assetRefs,
          palette: resolvePalette({}, null),
          referenceAnalysisId: str(generation.referenceAnalysisId) || null,
        });
        for (const [file, content] of Object.entries(rebuilt.files)) {
          if (file === "index.html" || !files[file]) files[file] = content;
        }
        files["index.html"] = rebuilt.files["index.html"]!;
        sceneSpecs = newSpecs;
        sceneIds = rebuilt.sceneIds ?? sceneIds;
        doc = { ...doc, durationSeconds: nextDuration };
        changed.push("scene:add");
      } else if (op.type === "remove_scene") {
        const sceneId = op.sceneId || sceneIds[sceneIds.length - 1];
        if (!sceneId || sceneIds.length <= 1) { warnings.push("É necessário manter ao menos uma cena."); continue; }
        await Promise.all([...openCache.values()].map((c) => { try { c.dispose(); } catch { /* ignore */ } }));
        openCache.clear();
        const index = sceneIds.indexOf(sceneId);
        if (index < 0) { warnings.push(`Cena ${sceneId} não encontrada.`); continue; }
        const nextSpecs = sceneSpecs.filter((_, i) => i !== index);
        const removeDur = num(sceneSpecs[index]?.duration) ?? 0;
        const nextDur = Math.max(0.5, round(doc.durationSeconds - removeDur, 2));
        const rebuilt = buildHyperframesProject({
          name: doc.name, brief: rec(generation.brief), scenes: nextSpecs,
          style: str(generation.style) || undefined, template: str(generation.template) || undefined,
          motion: str(generation.motion) || "dynamic", width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: nextDur,
          assets: assetRefs, palette: resolvePalette({}, null), referenceAnalysisId: str(generation.referenceAnalysisId) || null,
        });
        delete files[`compositions/${sceneId}.html`];
        for (const [file, content] of Object.entries(rebuilt.files)) {
          if (file === "index.html" || !files[file]) files[file] = content;
        }
        files["index.html"] = rebuilt.files["index.html"]!;
        sceneSpecs = nextSpecs;
        sceneIds = rebuilt.sceneIds ?? [];
        doc = { ...doc, durationSeconds: nextDur };
        changed.push(`scene:remove:${sceneId}`);
      }
    } catch (err) {
      warnings.push(`Operação ${op.type} falhou: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  for (const [file, comp] of openCache.entries()) {
    try {
      files[file] = comp.serialize();
    } finally {
      try { comp.dispose(); } catch { /* ignore */ }
    }
  }

  const nextGen: JsonObject = { ...generation, scenes: sceneSpecs as unknown as JsonObject[], sceneDurations: sceneSpecs.map((s) => num(s.duration) ?? round(doc.durationSeconds / Math.max(1, sceneSpecs.length), 2)) as unknown as JsonObject };
  const nextDoc = normalizeHyperframesDocument({
    ...doc,
    files,
    assets: assetRefs,
    sceneIds,
    generation: nextGen,
    updatedAt: isoNow(),
  }, doc);
  assertHyperframesSecurity(nextDoc);
  const beforeElements = new Set(Object.entries(doc.files).flatMap(([file, content]) => [...content.matchAll(/\bid="([^"]+)"/g)].map((m) => `${file}#${m[1]}`)));
  const afterElements = new Set(Object.entries(nextDoc.files).flatMap(([file, content]) => [...content.matchAll(/\bid="([^"]+)"/g)].map((m) => `${file}#${m[1]}`)));
  const preserved = [...beforeElements].filter((id) => afterElements.has(id) && !changed.some((c) => id.includes(c))).slice(0, 80);
  return { document: nextDoc, changed: [...new Set(changed)], preserved, warnings };
}

// ---------------------------------------------------------------------------
// Timeline normalization, OTIO interop and project export
// ---------------------------------------------------------------------------

export interface HyperframesTimelineClip {
  id: string;
  label: string | null;
  kind: string;
  trackKind: string;
  trackIndex: number | null;
  start: number;
  duration: number;
  end: number;
  absStart: number;
  absEnd: number;
  file: string | null;
  src: string | null;
  playbackRate: number | null;
  role: string | null;
  children?: Array<{ kind: string; index: number }>;
}

export interface HyperframesTimeline {
  schema: typeof HYPERFRAMES_TIMELINE_SCHEMA;
  projectId?: string | null;
  name?: string | null;
  duration: number;
  fps: number;
  width: number;
  height: number;
  source: "hyperframes timeline --json";
  sourceOfTruth: "HyperFrames HTML/CSS/JS (documento squadia.hyperframes.v1)";
  tracks: Array<{ kind: string; clips: HyperframesTimelineClip[] }>;
  clips: HyperframesTimelineClip[];
  notes: string[];
}

export function normalizeHyperframesTimeline(raw: unknown, meta: { projectId?: string | null; name?: string | null; fps?: number; width?: number; height?: number } = {}): HyperframesTimeline {
  const root = rec(raw);
  const timeline = rec(root.timeline ?? root);
  const duration = round(num(timeline.duration) ?? 0, 3);
  const tracksRaw = arr(timeline.tracks);
  const tracks: HyperframesTimeline["tracks"] = [];
  const clips: HyperframesTimelineClip[] = [];
  for (const trackEntry of tracksRaw) {
    const track = rec(trackEntry);
    const trackKind = str(track.kind, "graphics");
    const rows = arr(track.rows);
    const trackClips: HyperframesTimelineClip[] = [];
    for (const rowEntry of rows) {
      const row = rec(rowEntry);
      const start = round(num(row.start) ?? num(row.absStart) ?? 0, 3);
      const dur = round(num(row.duration) ?? Math.max(0, (num(row.end) ?? num(row.absEnd) ?? start) - start), 3);
      const clip: HyperframesTimelineClip = {
        id: str(row.id) || `clip-${clips.length + 1}`,
        label: row.label === null || row.label === undefined ? null : String(row.label),
        kind: str(row.kind, "div"),
        trackKind: str(row.trackKind, trackKind),
        trackIndex: num(row.trackIndex) ?? null,
        start,
        duration: dur,
        end: round(start + dur, 3),
        absStart: round(num(row.absStart) ?? start, 3),
        absEnd: round(num(row.absEnd) ?? start + dur, 3),
        file: row.file === null || row.file === undefined ? null : String(row.file),
        src: row.src === null || row.src === undefined ? null : String(row.src),
        playbackRate: num(row.playbackRate) ?? null,
        role: row.role === null || row.role === undefined ? null : String(row.role),
        ...(Array.isArray(row.children) ? { children: row.children.map((c) => rec(c)).map((c) => ({ kind: str(c.kind), index: Math.round(num(c.index) ?? 0) })) } : {}),
      };
      trackClips.push(clip);
      clips.push(clip);
    }
    trackClips.sort((a, b) => a.absStart - b.absStart);
    tracks.push({ kind: trackKind, clips: trackClips });
  }
  clips.sort((a, b) => a.absStart - b.absStart || a.trackKind.localeCompare(b.trackKind));
  return {
    schema: HYPERFRAMES_TIMELINE_SCHEMA,
    projectId: meta.projectId ?? null,
    name: meta.name ?? null,
    duration: duration || round(Math.max(0, ...clips.map((c) => c.absEnd)), 3),
    fps: meta.fps ?? 30,
    width: meta.width ?? 1920,
    height: meta.height ?? 1080,
    source: "hyperframes timeline --json",
    sourceOfTruth: "HyperFrames HTML/CSS/JS (documento squadia.hyperframes.v1)",
    tracks,
    clips,
    notes: [
      "Timeline derivada do HTML/GSAP do HyperFrames; o arquivo-fonte (HTML/CSS/JS) é a única fonte de verdade.",
      "Edições de tempo/texto/estilo são aplicadas ao HTML via @hyperframes/sdk e versionadas no Creative Studio.",
      "OTIO representa janelas de clipes; tweens GSAP internos, subcomposições aninhadas e efeitos não são convertidos em keyframes OTIO.",
    ],
  };
}

export function hyperframesTimelineToOtio(timeline: HyperframesTimeline, doc?: HyperframesDocument | null): JsonObject {
  const fps = Math.max(1, timeline.fps || 30);
  const frames = (seconds: number) => Math.max(0, Math.round(seconds * fps));
  const rt = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate: fps, value });
  const range = (start: number, dur: number) => ({ OTIO_SCHEMA: "TimeRange.1", start_time: rt(start), duration: rt(dur) });
  const byKind = new Map<string, HyperframesTimelineClip[]>();
  for (const clip of timeline.clips) {
    const kind = clip.trackKind === "audio" || clip.kind === "audio" ? "Audio" : "Video";
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind)!.push(clip);
  }
  const otioTracks: JsonObject[] = [];
  let trackNo = 1;
  for (const kind of ["Video", "Audio"] as const) {
    const list = byKind.get(kind) ?? [];
    if (list.length === 0) continue;
    const children: JsonObject[] = [];
    let cursor = 0;
    for (const clip of [...list].sort((a, b) => a.absStart - b.absStart)) {
      const start = frames(clip.absStart);
      const dur = Math.max(1, frames(clip.duration));
      if (start > cursor) {
        children.push({ OTIO_SCHEMA: "Gap.1", name: "Gap", source_range: range(0, start - cursor), metadata: {}, effects: [], markers: [] });
      }
      children.push({
        OTIO_SCHEMA: "Clip.1",
        name: clip.label || clip.id,
        source_range: range(0, dur),
        media_reference: {
          OTIO_SCHEMA: "ExternalReference.1",
          name: clip.src || clip.file || clip.id,
          target_url: clip.src || `hyperframes://${clip.file ?? "index.html"}#${clip.id}`,
          available_range: null,
          metadata: { squadia_hyperframes: { id: clip.id, kind: clip.kind, file: clip.file, src: clip.src, trackIndex: clip.trackIndex, startSeconds: clip.absStart, durationSeconds: clip.duration, playbackRate: clip.playbackRate, role: clip.role } },
        },
        metadata: {
          squadia_hyperframes: {
            id: clip.id, kind: clip.kind, trackKind: clip.trackKind, startSeconds: clip.absStart, durationSeconds: clip.duration,
            file: clip.file, src: clip.src, role: clip.role,
            note: "Janela de clipe derivada do HyperFrames; animações GSAP permanecem no HTML-fonte.",
          },
        },
        effects: [],
        markers: [],
      });
      cursor = start + dur;
    }
    const total = frames(timeline.duration);
    if (cursor < total) children.push({ OTIO_SCHEMA: "Gap.1", name: "Gap", source_range: range(0, total - cursor), metadata: {}, effects: [], markers: [] });
    otioTracks.push({
      OTIO_SCHEMA: "Track.1",
      name: kind === "Audio" ? `A${trackNo}` : `V${trackNo}`,
      kind,
      source_range: null,
      metadata: { squadia_hyperframes: { derivedFrom: "HyperFrames timeline", sourceOfTruth: "HTML/CSS/JS" } },
      children,
    });
    trackNo += 1;
  }
  if (otioTracks.length === 0) {
    otioTracks.push({ OTIO_SCHEMA: "Track.1", name: "V1", kind: "Video", source_range: null, metadata: {}, children: [], effects: [], markers: [] });
  }
  return {
    OTIO_SCHEMA: "Timeline.1",
    name: timeline.name || doc?.name || "HyperFrames Timeline",
    global_start_time: { OTIO_SCHEMA: "RationalTime.1", rate: fps, value: 0 },
    metadata: {
      squadia_hyperframes: {
        schema: HYPERFRAMES_TIMELINE_SCHEMA,
        projectId: timeline.projectId ?? null,
        width: timeline.width,
        height: timeline.height,
        fps,
        durationSeconds: timeline.duration,
        source: "hyperframes timeline --json (derived)",
        sourceOfTruth: "HyperFrames HTML/CSS/JS",
        sourceHash: doc?.sourceHash ?? null,
        limitations: [
          "OTIO exporta janelas de clipes e metadados, não os tweens GSAP internos.",
          "Subcomposições aninhadas são listadas como clipes do host; deeper children=unread.",
          "Importar um OTIO de volta não reconstitui HTML/GSAP; edite pelo HyperFrames/Studio.",
        ],
      },
    },
    tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", source_range: null, metadata: {}, children: otioTracks, effects: [], markers: [] },
  };
}

/** Build a self-contained editable ZIP export (HTML/CSS/JS/assets/gsap/config/readme). */
export async function exportHyperframesProjectBundle(
  doc: HyperframesDocument,
  runtime: HyperframesRuntime,
  options: { projectId?: string | null; title?: string | null; assetBytes?: Map<string, Buffer | Uint8Array> } = {},
): Promise<{ bytes: Uint8Array; filename: string; sha256: string; includedAssets: string[]; warnings: string[] }> {
  const normalized = normalizeHyperframesDocument(doc);
  assertHyperframesSecurity(normalized);
  const bundle: Record<string, Uint8Array> = {};
  const warnings: string[] = [];
  const rootName = slug(options.title || normalized.name || "hyperframes", "hyperframes");
  for (const [rel, content] of Object.entries(normalized.files)) {
    bundle[`${rootName}/source/${rel}`] = strToU8(content);
  }
  let gsapBytes: Buffer | null = null;
  try { gsapBytes = await readFile(runtime.gsapPath); } catch { /* missing gsap */ }
  if (gsapBytes) {
    bundle[`${rootName}/source/assets/vendor/gsap.min.js`] = gsapBytes;
  } else {
    warnings.push("gsap.min.js não foi encontrado no runtime para incluir no ZIP.");
  }
  const includedAssets: string[] = [];
  for (const asset of normalized.assets) {
    const bytes = options.assetBytes?.get(asset.assetId ?? asset.path) ?? options.assetBytes?.get(asset.path);
    if (bytes) {
      bundle[`${rootName}/source/${asset.path}`] = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      includedAssets.push(asset.path);
    } else {
      warnings.push(`Ativo ${asset.path} (${asset.assetId ?? "sem id"}) não materializado no ZIP.`);
    }
  }
  bundle[`${rootName}/hyperframes.json`] = strToU8(JSON.stringify({
    $schema: "https://hyperframes.heygen.com/schema/hyperframes.json",
    registry: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry",
    paths: { blocks: "compositions", components: "compositions/components", assets: "assets" },
    media: { autoProxy: false },
    authoringSkill: "hyperframes",
  }, null, 2));
  bundle[`${rootName}/meta.json`] = strToU8(JSON.stringify({
    id: options.projectId ?? null, name: normalized.name, width: normalized.width, height: normalized.height,
    fps: normalized.fps, durationSeconds: normalized.durationSeconds, exportedAt: isoNow(),
    generator: `SquadIA Creative Engine × HyperFrames ${HYPERFRAMES_VERSION}`,
  }, null, 2));
  bundle[`${rootName}/README.md`] = strToU8(`# ${normalized.name}\n\nProjeto editável HyperFrames exportado pelo SquadIA Creative Engine.\n\n- Fonte: \`source/index.html\` (HTML/CSS/JS + GSAP local em \`source/assets/vendor/gsap.min.js\`).\n- Resolução: ${normalized.width}×${normalized.height} @ ${normalized.fps} fps · ${normalized.durationSeconds}s.\n- Render local: \`npx hyperframes render source --format mp4\` (requer Node >= 22.19, Chrome/Chromium e FFmpeg).\n- Fonte de verdade da timeline: HTML/CSS/JS do HyperFrames; OTIO é uma representação derivada das janelas de clipes.\n- GSAP: ver \`THIRD_PARTY_NOTICES.md\` (GSAP Standard "no charge" license).\n`);
  bundle[`${rootName}/THIRD_PARTY_NOTICES.md`] = strToU8(`# Third-party notices\n\n- HyperFrames ${HYPERFRAMES_VERSION} — Apache-2.0 (https://github.com/heygen-com/hyperframes).\n- GSAP ${HYPERFRAMES_GSAP_VERSION} — Standard "no charge" license (https://gsap.com/standard-license).\n- Fontes embutidas do HyperFrames (Inter, Poppins, Playfair Display, League Gothic, etc.) — SIL Open Font License 1.1 quando aplicável.\n- Ativos do cliente mantêm as licenças/proveniência registradas na biblioteca do SquadIA.\n`);
  const zipped = zipSync(bundle, { level: 6 });
  const filename = `${rootName}-hyperframes-editable.zip`;
  const sha256 = createHash("sha256").update(Buffer.from(zipped)).digest("hex");
  return { bytes: zipped, filename, sha256, includedAssets, warnings };
}

/** Materialize a document to a real project directory (source files + runtime libs + scoped assets). */
export async function materializeHyperframesProject(
  docInput: HyperframesDocument,
  runtime: HyperframesRuntime,
  targetDir: string,
  input: { assetFiles?: Map<string, { filePath?: string; bytes?: Buffer }> } = {},
): Promise<{ dir: string; files: string[]; assets: string[]; warnings: string[] }> {
  const doc = normalizeHyperframesDocument(docInput);
  assertHyperframesSecurity(doc);
  await mkdir(targetDir, { recursive: true });
  const files: string[] = [];
  for (const [rel, content] of Object.entries(doc.files)) {
    const target = path.resolve(targetDir, rel);
    if (!target.startsWith(path.resolve(targetDir) + path.sep)) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    files.push(rel);
  }
  const vendorDir = path.join(targetDir, "assets", "vendor");
  await mkdir(vendorDir, { recursive: true });
  let missingGsap = false;
  try {
    await writeFile(path.join(vendorDir, "gsap.min.js"), await readFile(runtime.gsapPath));
    files.push("assets/vendor/gsap.min.js");
  } catch {
    missingGsap = true;
  }
  const assets: string[] = [];
  const warnings: string[] = [];
  if (missingGsap) warnings.push("gsap.min.js ausente no runtime HyperFrames; composições que usam GSAP podem falhar.");
  for (const asset of doc.assets) {
    const source = asset.assetId ? input.assetFiles?.get(asset.assetId) : input.assetFiles?.get(asset.path);
    const bytes = source?.bytes ?? (source?.filePath ? await readFile(source.filePath).catch(() => null) : null);
    if (!bytes) {
      warnings.push(`Ativo ${asset.path} não encontrado na biblioteca (${asset.assetId ?? "sem id"}).`);
      continue;
    }
    const target = path.resolve(targetDir, asset.path);
    if (!target.startsWith(path.resolve(targetDir) + path.sep)) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, bytes);
    assets.push(asset.path);
  }
  return { dir: targetDir, files, assets, warnings };
}

/** Extract the materialized project's index HTML for preview embedding (with optional base injection). */
export function hyperframesPreviewEmbed(input: { projectId: string; version?: number; width: number; height: number }): string {
  return `<hyperframes-player src="/api/squadia/creative/hyperframes/projects/${encodeURIComponent(input.projectId)}/view/index.html?companyId={companyId}" width="${input.width}" height="${input.height}" controls></hyperframes-player>`;
}
