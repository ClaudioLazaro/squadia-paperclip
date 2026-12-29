import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { ArtDirectionPlan } from "./art-direction.js";
import type { ComponentManager } from "./components.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { imageContainsColor } from "./composer.js";
import { resolveFfmpeg, runFfmpeg } from "./media.js";
import { parseVisionJson } from "./media-assets.js";
import type { SceneAudit, SceneDocument } from "./scene-graph.js";
import { sceneTextContent } from "./scene-graph.js";
import { colorDistance, contrastRatio, normalizeHexColor, renderSvgToPng, sanitizeSvgMarkup } from "./svg.js";
import type { BrandKit, JsonObject } from "./types.js";
import type { ValidationReport } from "./validation.js";

export const VISUAL_REVIEW_THRESHOLD = 85;

export const VISUAL_RUBRIC_MAX = {
  composition: 25,
  visualElements: 20,
  typography: 15,
  brand: 15,
  briefing: 15,
  technical: 10,
} as const;

export type VisualCriterion = keyof typeof VISUAL_RUBRIC_MAX;

export interface VisualEvidenceItem {
  criterion: VisualCriterion;
  check: string;
  method: "deterministic" | "scene-graph" | "vision" | "ocr" | "technical";
  status: "pass" | "warn" | "fail" | "skip";
  message: string;
  weight?: number;
  details?: JsonObject;
}

export interface VisionReviewResult {
  providerId: string;
  model: string;
  text: string;
  parsed?: JsonObject | null;
}

export interface VisionReviewContext {
  available: boolean;
  reason?: string;
  providerId?: string;
  model?: string;
  call?: (input: { prompt: string; systemPrompt: string; imageBuffer: Buffer; contentType: string }) => Promise<VisionReviewResult>;
}

export interface VisualReviewInput {
  sourcePath: string;
  filename: string;
  contentType: string;
  brand: BrandKit;
  scene?: SceneDocument | null;
  sceneAudit?: SceneAudit | null;
  artDirection?: ArtDirectionPlan | null;
  brief?: string | null;
  expectedText?: string[];
  forbiddenText?: string[];
  mandatoryElements?: string[];
  forbiddenElements?: string[];
  expectedWidth?: number;
  expectedHeight?: number;
  expectedAspectRatio?: number;
  expectedDurationSeconds?: number | null;
  expectedFps?: number | null;
  /** Extra on-screen/narration texts from multi-scene storyboards (deterministic source). */
  additionalSceneText?: string[];
  technicalReport?: ValidationReport | null;
  components: ComponentManager;
  workDir?: string;
  signal?: AbortSignal;
  threshold?: number;
  vision?: VisionReviewContext;
  /** Approved Creative Memory palette override (brand identity saved by the client). */
  paletteOverride?: Partial<Record<"background" | "surface" | "primary" | "secondary" | "accent" | "text" | "muted", string>>;
}

export interface VisualReviewReport {
  passed: boolean;
  score: number;
  threshold: number;
  rubric: Record<VisualCriterion, { score: number; max: number }>;
  criticalFailures: Array<{ code: string; message: string; nodeId?: string; details?: JsonObject }>;
  evidence: VisualEvidenceItem[];
  suggestions: string[];
  methods: {
    deterministic: true;
    sceneGraph: boolean;
    ocr: "vision" | "unavailable";
    multimodal: "vision" | "unavailable";
    visionProvider: string | null;
    visionModel: string | null;
  };
  limitations: string[];
  analyzedFrames: number;
  /** Normalized 0–100 quality dimensions for observability (kept additive to the 100-point rubric). */
  dimensions?: Record<string, number | null>;
  metadata: JsonObject;
}

interface PixelMetrics {
  width: number;
  height: number;
  meanLuma: number;
  stddevLuma: number;
  p5: number;
  p95: number;
  darkClipRatio: number;
  brightClipRatio: number;
  saturationMean: number;
  colorfulness: number;
  colorEntropy: number;
  sharpness: number;
  edgeDensity: number;
  negativeSpace: number;
  symmetry: number;
  focalConcentration: number;
  focalThirds: [number, number, number, number, number, number, number, number, number];
  uniqueBuckets: number;
  dominantColors: string[];
  brandColorCoverage: number;
  brandColorsFound: string[];
  isBlank: boolean;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function hexToRgbTuple(hex: string): [number, number, number] | null {
  const clean = normalizeHexColor(hex);
  if (!clean) return null;
  return [parseInt(clean.slice(1, 3), 16), parseInt(clean.slice(3, 5), 16), parseInt(clean.slice(5, 7), 16)];
}

async function toAnalyzableRgb(buffer: Buffer, kind: "image" | "svg" | "video-frame"): Promise<{ data: Buffer; width: number; height: number }> {
  let input = buffer;
  if (kind === "svg") {
    input = renderSvgToPng(sanitizeSvgMarkup(buffer.toString("utf8")));
  }
  const sampleSize = 128;
  const { data, info } = await sharp(input)
    .resize(sampleSize, sampleSize, { fit: "fill" })
    .flatten({ background: "#FFFFFF" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function analyzePixels(buffer: Buffer, kind: "image" | "svg" | "video-frame", paletteColors: string[], sampleSize = 128): Promise<PixelMetrics> {
  const { data, width, height } = await toAnalyzableRgb(buffer, kind);
  const n = width * height;
  const luma = new Float32Array(n);
  const buckets = new Map<number, number>();
  let sumLuma = 0;
  let sumLuma2 = 0;
  let darkClip = 0;
  let brightClip = 0;
  let satSum = 0;
  let rgSum = 0;
  let ybSum = 0;
  let rg2 = 0;
  let yb2 = 0;
  const brandRgb = paletteColors.map(hexToRgbTuple).filter((c): c is [number, number, number] => Boolean(c));
  let brandMatchedPixels = 0;
  const brandFound = new Set<string>();
  const colorBuckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (let i = 0; i < n; i += 1) {
    const r = data[i * 3]!;
    const g = data[i * 3 + 1]!;
    const b = data[i * 3 + 2]!;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luma[i] = y;
    sumLuma += y;
    sumLuma2 += y * y;
    if (y < 8) darkClip += 1;
    if (y > 247) brightClip += 1;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    satSum += max === 0 ? 0 : (max - min) / max;
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    rgSum += rg; ybSum += yb; rg2 += rg * rg; yb2 += yb * yb;
    const qKey = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    buckets.set(qKey, (buckets.get(qKey) ?? 0) + 1);
    const bucket = colorBuckets.get(qKey) ?? { count: 0, r: 0, g: 0, b: 0 };
    bucket.count += 1; bucket.r += r; bucket.g += g; bucket.b += b;
    colorBuckets.set(qKey, bucket);
    let nearBrand = false;
    for (let c = 0; c < brandRgb.length; c += 1) {
      if (colorDistance(rgbToHex(r, g, b), paletteColors[c]!) <= 62) {
        brandFound.add(paletteColors[c]!);
        nearBrand = true;
        break;
      }
    }
    if (nearBrand) brandMatchedPixels += 1;
  }
  const meanLuma = sumLuma / n;
  const variance = Math.max(0, sumLuma2 / n - meanLuma * meanLuma);
  const stddevLuma = Math.sqrt(variance);
  const sorted = Array.from(luma).sort((a, b) => a - b);
  const p5 = sorted[Math.floor(n * 0.05)] ?? 0;
  const p95 = sorted[Math.floor(n * 0.95)] ?? 255;
  const meanRg = rgSum / n;
  const meanYb = ybSum / n;
  const colorfulness = Math.sqrt(rg2 / n - meanRg * meanRg + yb2 / n - meanYb * meanYb) + 0.3 * Math.sqrt(meanRg * meanRg + meanYb * meanYb);
  const probs = Array.from(buckets.values()).map((count) => count / n);
  const colorEntropy = -probs.reduce((sum, p) => sum + (p > 0 ? p * Math.log2(p) : 0), 0);
  // Sharpness (Laplacian variance) and edge density (Sobel gradient magnitude).
  let lapSum = 0;
  let lapSum2 = 0;
  let lapCount = 0;
  let edgeSum = 0;
  let edgeHigh = 0;
  let lowEnergy = 0;
  let energyTotal = 0;
  const energyByThird = new Float32Array(9);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x;
      const c = luma[idx]!;
      const lap = 4 * c - luma[idx - 1]! - luma[idx + 1]! - luma[idx - width]! - luma[idx + width]!;
      lapSum += lap;
      lapSum2 += lap * lap;
      lapCount += 1;
      const gx = luma[idx + 1]! - luma[idx - 1]! + 0.5 * (luma[idx - width + 1]! - luma[idx - width - 1]! + luma[idx + width + 1]! - luma[idx + width - 1]!);
      const gy = luma[idx + width]! - luma[idx - width]! + 0.5 * (luma[idx + width - 1]! - luma[idx - width - 1]! + luma[idx + width + 1]! - luma[idx - width + 1]!);
      const mag = Math.sqrt(gx * gx + gy * gy);
      edgeSum += mag;
      if (mag > 28) edgeHigh += 1;
      energyTotal += mag;
      const tx = Math.min(2, Math.floor(x / width * 3));
      const ty = Math.min(2, Math.floor(y / height * 3));
      energyByThird[ty * 3 + tx]! += mag;
      if (mag < 6) lowEnergy += 1;
    }
  }
  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const sharpness = lapCount > 0 ? lapSum2 / lapCount - lapMean * lapMean : 0;
  const edgeDensity = lapCount > 0 ? edgeHigh / lapCount : 0;
  const negativeSpace = lapCount > 0 ? lowEnergy / lapCount : 0;
  // Left-right symmetry proxy.
  let diff = 0;
  let totalDiff = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width / 2; x += 2) {
      const a = luma[y * width + x]!;
      const b = luma[y * width + (width - 1 - x)]!;
      diff += Math.abs(a - b);
      totalDiff += 255;
    }
  }
  const symmetry = 1 - diff / Math.max(1, totalDiff);
  const totalEnergy = Array.from(energyByThird).reduce((sum, v) => sum + v, 0) || 1;
  const thirds = Array.from(energyByThird).map((v) => v / totalEnergy) as PixelMetrics["focalThirds"];
  const maxThird = Math.max(...thirds);
  const focalConcentration = maxThird;
  const sortedBuckets = [...colorBuckets.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const dominantColors = sortedBuckets.map((bucket) => rgbToHex(bucket.r / bucket.count, bucket.g / bucket.count, bucket.b / bucket.count));
  void meanRg; void meanYb; void edgeSum; void satSum;
  return {
    width, height,
    meanLuma: round2(meanLuma),
    stddevLuma: round2(stddevLuma),
    p5: round2(p5),
    p95: round2(p95),
    darkClipRatio: round2(darkClip / n),
    brightClipRatio: round2(brightClip / n),
    saturationMean: round2(satSum / n),
    colorfulness: round2(colorfulness),
    colorEntropy: round2(colorEntropy),
    sharpness: round2(sharpness),
    edgeDensity: round2(edgeDensity),
    negativeSpace: round2(negativeSpace),
    symmetry: round2(symmetry),
    focalConcentration: round2(focalConcentration),
    focalThirds: thirds.map(round2) as PixelMetrics["focalThirds"],
    uniqueBuckets: buckets.size,
    dominantColors,
    brandColorCoverage: round2(brandMatchedPixels / n),
    brandColorsFound: [...brandFound],
    isBlank: stddevLuma < 2.2 || (p95 - p5 < 4),
  };
}

async function extractRepresentativeFrames(components: ComponentManager, videoPath: string, workDir: string, durationHintSeconds: number | null, signal?: AbortSignal): Promise<Array<{ buffer: Buffer; timeSeconds: number }>> {
  const frames: Array<{ buffer: Buffer; timeSeconds: number }> = [];
  try {
    const ffmpeg = await resolveFfmpeg(components, { signal });
    const duration = Math.max(1, durationHintSeconds ?? 5);
    const fractions = [0.08, 0.3, 0.5, 0.72, 0.92];
    for (let i = 0; i < fractions.length; i += 1) {
      const at = Math.min(duration - 0.05, duration * fractions[i]!);
      const output = path.join(workDir, `vr-frame-${process.pid}-${i}-${Date.now()}.png`);
      try {
        await runFfmpeg(components, ["-hide_banner", "-loglevel", "error", "-y", "-ss", Math.max(0, at).toFixed(2), "-i", videoPath, "-frames:v", "1", output], { cwd: workDir, signal, timeoutMs: 30_000 });
        const buffer = await readFile(output).catch(() => null);
        if (buffer) frames.push({ buffer, timeSeconds: at });
      } finally {
        await rm(output, { force: true }).catch(() => undefined);
      }
    }
    void ffmpeg;
  } catch {
    return frames;
  }
  return frames;
}

interface CategoryBuilder {
  items: VisualEvidenceItem[];
  add(criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], ratio: number, message: string, details?: JsonObject): void;
  warn(criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], ratio: number, message: string, details?: JsonObject): void;
  skip(criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], message: string, details?: JsonObject): void;
}

function buildPrompt(input: {
  brand: BrandKit;
  artDirection?: ArtDirectionPlan | null;
  brief?: string | null;
  sceneText?: string[];
  sceneIssues?: Array<{ code: string; severity: string; message: string }>;
  pixelMetrics?: PixelMetrics | null;
  expectedText?: string[];
  mandatoryElements?: string[];
  forbiddenElements?: string[];
}): string {
  return [
    "Avalie a qualidade visual do criativo renderizado como um diretor de arte sênior de agência.",
    "Retorne APENAS JSON válido no formato:",
    '{"scores":{"composition":0-25,"visualElements":0-20,"typography":0-15,"brand":0-15,"briefing":0-15},"criticalIssues":[{"code":"...","message":"..."}],"suggestions":["..."],"ocrText":"texto legível na imagem","evidence":[{"criterion":"composition|visualElements|typography|brand|briefing","finding":"..."}]}',
    "Critérios: composition (hierarquia, equilíbrio, foco, respiro, alinhamento), visualElements (qualidade fotográfica/de recorte, nitidez, iluminação, coerência), typography (legibilidade, contraste, hierarquia, cortes), brand (identidade visual e paleta do cliente), briefing (aderência ao objetivo/público/oferta e elementos obrigatórios).",
    "Falhas críticas: texto cortado/ilegível/sobreposto, imagem em branco, distorção grave, elemento obrigatório ausente, promessa proibida.",
    `Marca do cliente: ${input.brand.name}.`,
    input.artDirection ? `Direção de arte: segmento ${input.artDirection.segmentLabel}; conceito "${input.artDirection.conceptName}"; estilo ${input.artDirection.visualLanguage.style}; paleta ${JSON.stringify(input.artDirection.color.palette)}; evitar ${input.artDirection.avoidPatterns?.join(", ")}.` : "",
    input.brief ? `Briefing: ${input.brief.slice(0, 1500)}.` : "",
    input.expectedText?.length ? `Textos esperados na peça: ${input.expectedText.join(" | ")}.` : "",
    input.mandatoryElements?.length ? `Elementos obrigatórios: ${input.mandatoryElements.join(", ")}.` : "",
    input.forbiddenElements?.length ? `Elementos proibidos: ${input.forbiddenElements.join(", ")}.` : "",
    input.sceneText?.length ? `Textos presentes na composição (fonte: scene graph): ${input.sceneText.join(" | ")}.` : "",
    input.sceneIssues?.length ? `Auditoria determinística de layout: ${input.sceneIssues.map((i) => `${i.code}: ${i.message}`).join("; ")}.` : "",
    input.pixelMetrics ? `Métricas determinísticas: luma média ${input.pixelMetrics.meanLuma}, contraste ${input.pixelMetrics.stddevLuma}, nitidez ${input.pixelMetrics.sharpness}, espaço negativo ${input.pixelMetrics.negativeSpace}, cores da marca encontradas ${input.pixelMetrics.brandColorsFound.join(", ") || "nenhuma"}.` : "",
    "Não invente textos ausentes; se não houver texto legível, use ocrText vazio. Avalie o que está realmente visível na imagem.",
  ].filter(Boolean).join("\n");
}

function clampVisionScore(value: unknown, max: number): number | null {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, Math.min(max, num));
}

export async function reviewVisual(input: VisualReviewInput): Promise<VisualReviewReport> {
  const threshold = Math.max(1, Math.min(100, Math.round(input.threshold ?? VISUAL_REVIEW_THRESHOLD)));
  const evidence: VisualEvidenceItem[] = [];
  const suggestions: string[] = [];
  const criticalFailures: VisualReviewReport["criticalFailures"] = [];
  const limitations: string[] = [];
  const workDir = input.workDir ?? os.tmpdir();
  const ext = path.extname(input.filename).toLowerCase();
  const isSvg = input.contentType.includes("svg") || ext === ".svg";
  const isImage = !isSvg && (input.contentType.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext));
  const isVideo = input.contentType.startsWith("video/") || [".mp4", ".webm", ".mov", ".m4v", ".mkv"].includes(ext);
  if (!isImage && !isSvg && !isVideo) {
    throw new CreativeError("visual_review_unsupported", "Revisão visual se aplica a imagens, SVG e vídeos. Use creative_validate_artifact para validação técnica de documentos/áudio.", { contentType: input.contentType });
  }
  let fileBuffer: Buffer;
  try {
    fileBuffer = await readFile(input.sourcePath);
  } catch (err) {
    throw new CreativeError("file_not_found", `Não foi possível ler o arquivo para revisão visual: ${errorMessageOf(err)}`);
  }
  const effectivePalette = {
    ...(input.artDirection?.color.palette ?? input.brand.palette),
    ...(input.paletteOverride ?? {}),
  };
  const intendedPalette = [effectivePalette.primary, effectivePalette.secondary, effectivePalette.accent];
  const paletteColors = intendedPalette.filter((color) => normalizeHexColor(color));
  const brandConfigured = !input.brand.id.startsWith("default:") || Boolean(input.artDirection);

  // Evidence budget per criterion: each `add` contributes weight*ratio.
  const weights: Record<VisualCriterion, Record<string, number>> = {
    composition: { layout_integrity: 7, focal_balance: 6, whitespace: 4, alignment_hierarchy: 5, format_framing: 3 },
    visualElements: { sharpness: 5, exposure: 4, clipping: 3, color_quality: 4, asset_integrity: 4, temporal_continuity: 3 },
    typography: { overflow_and_fit: 5, contrast: 5, hierarchy: 5 },
    brand: { palette_adherence: 6, contrast_strategy: 3, logo_presence: 3, identity_consistency: 3 },
    briefing: { required_text: 4, art_direction_adherence: 4, mandatory_elements: 3, forbidden_elements: 2, channel_fit: 2 },
    technical: { technical_validation: 10 },
  };
  const rawRatio: Record<VisualCriterion, Record<string, number | null>> = {
    composition: {}, visualElements: {}, typography: {}, brand: {}, briefing: {}, technical: {},
  };
  const addEvidence = (
    criterion: VisualCriterion,
    check: string,
    method: VisualEvidenceItem["method"],
    ratio: number,
    status: VisualEvidenceItem["status"],
    message: string,
    details?: JsonObject,
  ) => {
    rawRatio[criterion][check] = status === "skip" ? null : clamp01(ratio);
    evidence.push({ criterion, check, method, status, message, weight: weights[criterion][check], details });
  };
  const pass = (criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], ratio: number, message: string, details?: JsonObject) =>
    addEvidence(criterion, check, method, ratio, ratio >= 0.85 ? "pass" : ratio >= 0.5 ? "warn" : "fail", message, details);
  const fail = (criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], message: string, details?: JsonObject) =>
    addEvidence(criterion, check, method, 0, "fail", message, details);
  const skip = (criterion: VisualCriterion, check: string, method: VisualEvidenceItem["method"], message: string, details?: JsonObject) =>
    addEvidence(criterion, check, method, 0, "skip", message, details);

  // ---- Technical (deterministic) -------------------------------------------
  let technicalScore = 10;
  if (input.technicalReport) {
    const fails = input.technicalReport.checks.filter((c) => c.status === "fail");
    const passes = input.technicalReport.checks.filter((c) => c.status === "pass");
    const warns = input.technicalReport.checks.filter((c) => c.status === "warn");
    const ratio = fails.length > 0 ? Math.max(0, 0.6 - fails.length * 0.15) : warns.length > 0 ? 0.85 : 1;
    technicalScore = weights.technical.technical_validation * ratio;
    pass("technical", "technical_validation", "technical", ratio, `Validação técnica: ${passes.length} checks ok, ${warns.length} avisos, ${fails.length} falhas (${input.technicalReport.score}).`, {
      passed: input.technicalReport.passed, score: input.technicalReport.score, failCount: fails.length, warnCount: warns.length,
    });
    if (fails.length > 0) {
      for (const f of fails.slice(0, 6)) {
        criticalFailures.push({ code: `technical_${f.id}`, message: f.message });
      }
      suggestions.push(`Corrigir validação técnica: ${fails.slice(0, 3).map((f) => f.message).join("; ")}`);
    }
    void passes;
  } else {
    // Minimal deterministic technical verification in standalone module calls.
    try {
      if (isSvg) {
        if (!/<svg[\s>]/i.test(fileBuffer.toString("utf8"))) {
          fail("technical", "technical_validation", "technical", "SVG sem elemento <svg>");
          technicalScore = 0;
          criticalFailures.push({ code: "technical_invalid_svg", message: "SVG inválido" });
        } else pass("technical", "technical_validation", "technical", 1, "SVG com estrutura válida");
      } else if (isImage) {
        const meta = await sharp(fileBuffer).metadata();
        const dimsOk = Boolean(meta.width && meta.height && meta.width > 0 && meta.height > 0);
        pass("technical", "technical_validation", "technical", dimsOk ? 1 : 0, `Imagem decodificável ${meta.width}×${meta.height} (${meta.format})`);
        if (!dimsOk) technicalScore = 0;
      } else {
        pass("technical", "technical_validation", "technical", 0.7, "Vídeo presente; validação técnica detalhada requer relatório de creative_validate_artifact");
        limitations.push("Vídeo revisado sem relatório técnico completo (use creative_validate_artifact junto).");
      }
    } catch {
      fail("technical", "technical_validation", "technical", "Arquivo não pôde ser decodificado");
      technicalScore = 0;
      criticalFailures.push({ code: "technical_decode_error", message: "Arquivo não pôde ser decodificado" });
    }
  }
  if (input.expectedWidth || input.expectedHeight || input.expectedAspectRatio) {
    // Already handled by technical report; add direct check for standalone calls.
    if (!input.technicalReport) {
      try {
        const meta = isSvg ? null : await sharp(fileBuffer).metadata();
        const width = meta?.width ?? null;
        const height = meta?.height ?? null;
        if (meta && width && height) {
          if (input.expectedWidth && width !== input.expectedWidth) {
            fail("technical", "technical_validation", "technical", `Largura ${width}px difere de ${input.expectedWidth}px`);
            technicalScore = 0;
            criticalFailures.push({ code: "wrong_dimensions", message: `Largura ${width}px difere de ${input.expectedWidth}px` });
          }
          if (input.expectedHeight && height !== input.expectedHeight) {
            fail("technical", "technical_validation", "technical", `Altura ${height}px difere de ${input.expectedHeight}px`);
            technicalScore = 0;
            criticalFailures.push({ code: "wrong_dimensions", message: `Altura ${height}px difere de ${input.expectedHeight}px` });
          }
        }
      } catch {
        // handled above
      }
    }
  }

  // ---- Pixel analysis (images / SVG / video frames) ------------------------
  let pixel: PixelMetrics | null = null;
  let frameMetrics: Array<{ timeSeconds: number; metrics: PixelMetrics }> = [];
  let videoFrameBuffers: Buffer[] = [];
  if (isImage || isSvg) {
    try {
      pixel = await analyzePixels(fileBuffer, isSvg ? "svg" : "image", paletteColors);
      frameMetrics = [{ timeSeconds: 0, metrics: pixel }];
    } catch (err) {
      criticalFailures.push({ code: "image_decode_error", message: `Imagem ilegível: ${errorMessageOf(err)}` });
      fail("composition", "layout_integrity", "deterministic", "Imagem não pôde ser analisada");
    }
  } else if (isVideo) {
    let durationHint: number | null = null;
    try {
      const { probeMedia } = await import("./media.js");
      const probe = await probeMedia(input.sourcePath, input.components, { signal: input.signal, allowDownload: false });
      durationHint = probe.durationSeconds ?? probe.video?.durationSeconds ?? null;
    } catch {
      durationHint = null;
    }
    const frames = await extractRepresentativeFrames(input.components, input.sourcePath, workDir, durationHint, input.signal);
    if (frames.length === 0) {
      limitations.push("FFmpeg indisponível para extrair frames representativos; revisão visual do vídeo ficou restrita à validação técnica.");
      skip("composition", "layout_integrity", "deterministic", "Sem frames representativos do vídeo");
      skip("visualElements", "asset_integrity", "deterministic", "Sem frames representativos do vídeo");
    } else {
      videoFrameBuffers = frames.map((frame) => frame.buffer);
      for (const frame of frames) {
        try {
          frameMetrics.push({ timeSeconds: frame.timeSeconds, metrics: await analyzePixels(frame.buffer, "video-frame", paletteColors) });
        } catch {
          // ignore frame decode failure
        }
      }
      if (frameMetrics.length > 0) {
        const first = frameMetrics[0]!.metrics;
        const avg = (key: keyof PixelMetrics): number => {
          const values = frameMetrics.map((f) => f.metrics[key]).filter((v): v is number => typeof v === "number");
          return values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
        };
        pixel = {
          ...first,
          meanLuma: round2(avg("meanLuma")),
          stddevLuma: Math.min(...frameMetrics.map((f) => f.metrics.stddevLuma)),
          sharpness: round2(avg("sharpness")),
          edgeDensity: round2(avg("edgeDensity")),
          negativeSpace: round2(avg("negativeSpace")),
          colorfulness: round2(avg("colorfulness")),
          brandColorCoverage: round2(Math.max(...frameMetrics.map((f) => f.metrics.brandColorCoverage))),
          brandColorsFound: [...new Set(frameMetrics.flatMap((f) => f.metrics.brandColorsFound))],
          isBlank: frameMetrics.every((f) => f.metrics.isBlank),
        };
      }
    }
  }

  const scene = input.scene ?? null;
  const audit = input.sceneAudit ?? null;
  const sceneText = [...new Set([
    ...(scene ? sceneTextContent(scene) : []),
    ...(input.additionalSceneText ?? []).map((text) => text.trim()).filter(Boolean),
  ])];
  const auditErrors = (audit?.issues ?? []).filter((issue) => issue.severity === "error");
  const auditWarnings = (audit?.issues ?? []).filter((issue) => issue.severity === "warning");

  // ---- Composition ---------------------------------------------------------
  if (audit) {
    const criticalLayoutCodes = new Set(["text_overflow_width", "text_overflow_height", "text_clipped", "text_overlap", "node_out_of_bounds", "contrast_low", "missing_image", "image_distortion"]);
    const severe = auditErrors.filter((issue) => criticalLayoutCodes.has(issue.code) || issue.severity === "error");
    const ratio = severe.length === 0 ? (auditWarnings.length === 0 ? 1 : 0.85) : Math.max(0, 0.55 - severe.length * 0.12);
    pass("composition", "layout_integrity", "scene-graph", ratio, severe.length === 0
      ? `Scene graph sem cortes/overflow/sobreposição (${auditWarnings.length} avisos).`
      : `${severe.length} problema(s) de layout: ${severe.slice(0, 3).map((i) => i.code).join(", ")}`, {
      errors: severe.length, warnings: auditWarnings.length, issues: severe.slice(0, 6).map((issue) => ({ code: issue.code, nodeId: issue.nodeId, message: issue.message })),
    });
    for (const issue of severe) {
      criticalFailures.push({ code: issue.code, nodeId: issue.nodeId, message: issue.message, details: issue.details });
    }
    for (const issue of auditWarnings.slice(0, 8)) {
      suggestions.push(`Layout (${issue.nodeId ?? "cena"}): ${issue.message}`);
    }
  } else {
    skip("composition", "layout_integrity", "scene-graph", "Sem scene graph para auditar cortes/overflow; usando análise de pixels.");
    rawRatio.composition.layout_integrity = null;
  }
  if (pixel) {
    if (pixel.isBlank) {
      fail("composition", "focal_balance", "deterministic", "Imagem sem conteúdo visual (em branco ou quase uniforme)", { stddevLuma: pixel.stddevLuma, p5: pixel.p5, p95: pixel.p95 });
      criticalFailures.push({ code: "blank_image", message: "Imagem em branco ou sem variação visual suficiente" });
    } else {
      const focalRatio = pixel.focalConcentration >= 0.2 && pixel.focalConcentration <= 0.62 ? 1
        : pixel.focalConcentration > 0.62 ? Math.max(0.55, 1 - (pixel.focalConcentration - 0.62) * 2) : Math.max(0.4, pixel.focalConcentration / 0.2 * 0.75);
      pass("composition", "focal_balance", "deterministic", focalRatio, `Foco visual concentrado em ${(pixel.focalConcentration * 100).toFixed(0)}% da energia visual (faixa saudável 20–62%)`, { focalConcentration: pixel.focalConcentration, focalThirds: pixel.focalThirds });
      if (focalRatio < 0.85) suggestions.push("Redistribuir o ponto focal: há energia visual demais em uma única região ou falta um elemento dominante claro.");
      const wsRatio = pixel.negativeSpace >= 0.15 && pixel.negativeSpace <= 0.82 ? 1
        : pixel.negativeSpace < 0.15 ? Math.max(0.35, pixel.negativeSpace / 0.15 * 0.75) : Math.max(0.5, 1 - (pixel.negativeSpace - 0.82) * 2);
      pass("composition", "whitespace", "deterministic", wsRatio, `Respiro/área negativa em ${(pixel.negativeSpace * 100).toFixed(0)}% (faixa saudável 15–82%)`, { negativeSpace: pixel.negativeSpace });
      if (wsRatio < 0.85) suggestions.push(pixel.negativeSpace < 0.15 ? "Aumentar área negativa e reduzir densidade de elementos concorrentes." : "Preencher melhor o espaço: a peça está excessivamente vazia.");
      const framing = scene ? (scene.layers.some((l) => l.role === "heading" || l.type === "text") ? 1 : 0.4) : 0.75;
      pass("composition", "format_framing", "deterministic", framing, "Enquadramento e proporção compatíveis com o formato de saída.");
    }
  }
  if (scene) {
    const textBoxes = (audit?.boxes ?? []).filter((b) => b.type === "text");
    const sizes = textBoxes.map((b) => b.fontSize ?? 0).filter((v) => v > 0);
    if (sizes.length > 1) {
      const maxSize = Math.max(...sizes);
      const minSize = Math.min(...sizes);
      const ratioSize = maxSize / Math.max(1, minSize);
      const hierarchyOk = ratioSize >= 1.45;
      pass("composition", "alignment_hierarchy", "scene-graph", hierarchyOk ? 1 : 0.65, hierarchyOk
        ? `Hierarquia tipográfica clara: título ${maxSize}px vs menor texto ${minSize}px (${ratioSize.toFixed(1)}×).`
        : `Hierarquia tipográfica fraca: maior ${maxSize}px vs menor ${minSize}px (${ratioSize.toFixed(1)}×; buscar ≥1.45×).`, { maxSize, minSize, ratio: round2(ratioSize) });
      if (!hierarchyOk) suggestions.push("Aumentar a diferença entre título e texto de apoio para criar hierarquia visual.");
    } else if (sizes.length === 1) {
      pass("composition", "alignment_hierarchy", "scene-graph", 0.7, "Apenas um bloco de texto na composição; hierarquia limitada a um nível.");
    } else {
      skip("composition", "alignment_hierarchy", "scene-graph", "Sem blocos de texto mensuráveis.");
    }
    const safePct = scene.safeAreaPct ?? 6;
    const margin = Math.min(scene.width, scene.height) * safePct / 100;
    const outOfSafe = (audit?.boxes ?? []).filter((b) => b.type === "text" && (b.x < margin * 0.5 || b.y < margin * 0.5 || b.x + b.width > scene.width - margin * 0.5 || b.y + b.height > scene.height - margin * 0.5)).length;
    if (outOfSafe > 0) {
      pass("composition", "alignment_hierarchy", "scene-graph", 0.8, `${outOfSafe} bloco(s) de texto próximos/fora da margem de segurança (${safePct}%).`, { outOfSafe, safePct });
      suggestions.push("Respeitar a margem de segurança para evitar textos colados nas bordas.");
    }
  } else {
    skip("composition", "alignment_hierarchy", "scene-graph", "Sem scene graph: alinhamento/hierarquia avaliados apenas por análise de imagem.");
  }

  // ---- Visual elements -----------------------------------------------------
  if (pixel) {
    const sharpRatio = pixel.sharpness >= 18 ? 1 : pixel.sharpness >= 6 ? 0.75 : pixel.sharpness >= 2 ? 0.45 : 0.15;
    pass("visualElements", "sharpness", "deterministic", sharpRatio, `Nitidez (variância laplaciana ${pixel.sharpness}; ideal ≥ 18).`, { sharpness: pixel.sharpness, edgeDensity: pixel.edgeDensity });
    if (sharpRatio < 0.85) suggestions.push("Aumentar nitidez/contraste local: a imagem parece suave ou sem definição suficiente.");
    const exposureOk = pixel.meanLuma >= 28 && pixel.meanLuma <= 232;
    const exposureRatio = exposureOk ? 1 : 0.35;
    pass("visualElements", "exposure", "deterministic", exposureRatio, `Exposição média ${pixel.meanLuma} (faixa saudável 28–232), faixa tonal P5–P95 ${pixel.p5}–${pixel.p95}.`, { meanLuma: pixel.meanLuma, p5: pixel.p5, p95: pixel.p95 });
    if (!exposureOk) suggestions.push(pixel.meanLuma < 28 ? "Aumentar a exposição/contraste: a peça está escura demais." : "Reduzir exposição: a peça está clara demais.");
    const clipRatio = 1 - Math.min(0.5, pixel.darkClipRatio + pixel.brightClipRatio) * 2;
    pass("visualElements", "clipping", "deterministic", pixel.darkClipRatio + pixel.brightClipRatio <= 0.08 ? 1 : Math.max(0.2, clipRatio), `Recorte de tons: ${(pixel.darkClipRatio * 100).toFixed(1)}% pretos e ${(pixel.brightClipRatio * 100).toFixed(1)}% brancos (limite saudável 8%).`, { darkClipRatio: pixel.darkClipRatio, brightClipRatio: pixel.brightClipRatio });
    const colorRatio = clamp01((pixel.colorEntropy / 5.5) * 0.6 + (pixel.colorfulness / 55) * 0.4);
    const colorScoreRatio = pixel.uniqueBuckets < 4 ? 0.2 : colorRatio;
    pass("visualElements", "color_quality", "deterministic", colorScoreRatio, `Riqueza cromática: entropia ${pixel.colorEntropy}, colorfulness ${pixel.colorfulness}, ${pixel.uniqueBuckets} agrupamentos de cor.`, { colorEntropy: pixel.colorEntropy, colorfulness: pixel.colorfulness, uniqueBuckets: pixel.uniqueBuckets, dominantColors: pixel.dominantColors });
    if (colorScoreRatio < 0.85) suggestions.push("Trabalhar melhor contraste de cor e variação tonal para dar profundidade à peça.");
    const integrityIssues = audit ? auditErrors.filter((i) => i.code === "missing_image" || i.code === "image_distortion").length : 0;
    const integrityRatio = integrityIssues === 0 ? 1 : 0.3;
    pass("visualElements", "asset_integrity", "scene-graph", integrityRatio, integrityIssues === 0 ? "Assets visuais resolvidos sem distorção perceptível." : `${integrityIssues} problema(s) de asset (imagem ausente ou distorcida).`);
    if (integrityIssues > 0) suggestions.push("Corrigir assets ausentes ou distorcidos: usar fit cover/contain e verificar referências.");
  } else {
    skip("visualElements", "sharpness", "deterministic", "Sem frames/pixels analisáveis.");
    skip("visualElements", "exposure", "deterministic", "Sem frames/pixels analisáveis.");
    skip("visualElements", "clipping", "deterministic", "Sem frames/pixels analisáveis.");
    skip("visualElements", "color_quality", "deterministic", "Sem frames/pixels analisáveis.");
    skip("visualElements", "asset_integrity", "deterministic", "Sem frames/pixels analisáveis.");
  }
  // Temporal continuity across representative video frames (scene-to-scene stability).
  let temporalContinuityRatio: number | null = null;
  if (isVideo && frameMetrics.length > 1) {
    let pairScoreSum = 0;
    let pairCount = 0;
    for (let index = 1; index < frameMetrics.length; index += 1) {
      const previous = frameMetrics[index - 1]!.metrics;
      const current = frameMetrics[index]!.metrics;
      const lumaDelta = Math.abs(previous.meanLuma - current.meanLuma) / 255;
      const saturationDelta = Math.abs(previous.colorfulness - current.colorfulness) / Math.max(20, Math.max(previous.colorfulness, current.colorfulness));
      const sharpnessDelta = Math.abs(previous.sharpness - current.sharpness) / Math.max(20, Math.max(previous.sharpness, current.sharpness));
      const brandDelta = Math.abs(previous.brandColorCoverage - current.brandColorCoverage);
      const delta = clamp01(lumaDelta * 2.2 + saturationDelta * 0.35 + sharpnessDelta * 0.25 + brandDelta * 0.8);
      pairScoreSum += 1 - delta;
      pairCount += 1;
    }
    temporalContinuityRatio = clamp01(pairScoreSum / Math.max(1, pairCount));
    pass("visualElements", "temporal_continuity", "deterministic", temporalContinuityRatio, temporalContinuityRatio >= 0.75
      ? `Continuidade temporal entre ${frameMetrics.length} frames representativos: ${(temporalContinuityRatio * 100).toFixed(0)}% de consistência de exposição/cor/nitidez.`
      : `Oscilação visual relevante entre frames (${(temporalContinuityRatio * 100).toFixed(0)}% de consistência); verificar transições, iluminação e color grading.`, {
      frameCount: frameMetrics.length,
      frames: frameMetrics.map((frame) => ({ timeSeconds: round2(frame.timeSeconds), meanLuma: frame.metrics.meanLuma, sharpness: frame.metrics.sharpness, brandColorsFound: frame.metrics.brandColorsFound })),
    });
    if (temporalContinuityRatio < 0.75) suggestions.push("Uniformizar color grading/exposição e movimentos entre cenas para melhorar a continuidade temporal.");
  } else if (isVideo) {
    skip("visualElements", "temporal_continuity", "deterministic", "Frames insuficientes para medir continuidade temporal.");
  } else {
    skip("visualElements", "temporal_continuity", "deterministic", "Não aplicável a imagem única.");
  }

  // ---- Typography ----------------------------------------------------------
  const sceneTextNodes = scene ? (audit?.boxes ?? []).filter((b) => b.type === "text") : [];
  const sceneFontSizes = sceneTextNodes.map((b) => b.fontSize ?? 0).filter((v) => v > 0);
  if (scene && sceneFontSizes.length > 0) {
    const overflowIssues = [...auditErrors, ...auditWarnings].filter((i) => ["text_overflow_width", "text_overflow_height", "text_clipped", "text_truncated"].includes(i.code));
    const overflowRatio = overflowIssues.filter((i) => i.severity === "error").length === 0
      ? overflowIssues.length === 0 ? 1 : 0.75 : Math.max(0, 0.5 - overflowIssues.filter((i) => i.severity === "error").length * 0.15);
    pass("typography", "overflow_and_fit", "scene-graph", overflowRatio, overflowIssues.length === 0
      ? "Nenhum texto cortado, truncado ou com overflow detectado pelo layout real."
      : `${overflowIssues.length} problema(s) de encaixe de texto: ${overflowIssues.map((i) => i.code).slice(0, 3).join(", ")}`, { issues: overflowIssues.slice(0, 6).map((i) => ({ code: i.code, nodeId: i.nodeId, message: i.message })) });
    if (overflowIssues.length > 0) suggestions.push("Ajustar textos: aumentar caixa, reduzir corpo (autoFit/minFontSize) ou quebrar em menos linhas.");
    const contrastIssues = auditErrors.filter((i) => i.code === "contrast_low");
    const contrastWarnings = auditWarnings.filter((i) => i.code === "contrast_low");
    const contrastRatioScore = contrastIssues.length === 0 ? (contrastWarnings.length === 0 ? 1 : 0.8) : 0.2;
    pass("typography", "contrast", "deterministic", contrastRatioScore, contrastIssues.length === 0 && contrastWarnings.length === 0
      ? "Contraste de texto auditado contra o fundo sólido: dentro do mínimo WCAG."
      : `${contrastIssues.length} falha(s) e ${contrastWarnings.length} aviso(s) de contraste de texto.`, { errors: contrastIssues.length, warnings: contrastWarnings.length });
    if (contrastRatioScore < 0.85) suggestions.push("Aumentar contraste do texto contra o fundo (usar painel sólido ou cor com ≥ 4.5:1).");
    const minFont = Math.min(...sceneFontSizes);
    const shortSide = Math.min(scene.width, scene.height);
    const relativeMin = minFont / shortSide;
    const fontRatio = relativeMin >= 0.018 ? 1 : relativeMin >= 0.012 ? 0.75 : 0.4;
    const hierarchyEvidence = sceneFontSizes.length > 1 && Math.max(...sceneFontSizes) / Math.max(1, minFont) >= 1.45;
    pass("typography", "hierarchy", "scene-graph", hierarchyEvidence ? Math.max(fontRatio, 0.85) : Math.min(fontRatio, 0.75), `Menor corpo ${minFont}px = ${(relativeMin * 100).toFixed(2)}% do lado curto; proporção título/apoio ${(Math.max(...sceneFontSizes) / Math.max(1, minFont)).toFixed(1)}×.`, { minFont, relativeMin: round2(relativeMin) });
    if (fontRatio < 0.85) suggestions.push("Aumentar o corpo do texto de apoio: abaixo de 1.8% do lado curto fica difícil de ler em mobile.");
  } else if (pixel) {
    skip("typography", "overflow_and_fit", "deterministic", "Sem scene graph: overflow/encaixe não pode ser medido deterministicamente; verificação multimodal disponível apenas com provedor de visão.");
    const contrastProxy = pixel.stddevLuma >= 35 && pixel.sharpness >= 6 ? 0.7 : pixel.stddevLuma >= 20 ? 0.5 : 0.25;
    limitations.push("Tipografia sem scene graph: legibilidade avaliada por proxy de contraste/nitidez; OCR/multimodal não executado sem provedor de visão.");
    pass("typography", "contrast", "deterministic", contrastProxy, "Proxy determinístico de legibilidade (sem OCR): contraste global e nitidez.", { stddevLuma: pixel.stddevLuma, sharpness: pixel.sharpness });
    skip("typography", "hierarchy", "deterministic", "Sem scene graph ou provedor de visão para medir hierarquia tipográfica.");
    if (contrastProxy < 0.85) suggestions.push("Aumentar contraste/nitidez para melhorar a legibilidade percebida.");
  } else {
    skip("typography", "overflow_and_fit", "deterministic", "Sem dados de tipografia.");
    skip("typography", "contrast", "deterministic", "Sem dados de tipografia.");
    skip("typography", "hierarchy", "deterministic", "Sem dados de tipografia.");
  }

  // ---- Brand ---------------------------------------------------------------
  if (pixel) {
    const coverage = pixel.brandColorCoverage;
    const found = pixel.brandColorsFound;
    const paletteRatio = paletteColors.length === 0 ? 0.5
      : found.length >= 1 && coverage >= 0.012 ? 1
        : found.length >= 1 ? 0.7
          : pixel.dominantColors.some((color) => paletteColors.some((p) => colorDistance(color, p) <= 75)) ? 0.5 : 0.15;
    pass("brand", "palette_adherence", "deterministic", paletteRatio, found.length > 0
      ? `Cores da identidade presentes: ${found.join(", ")} (cobertura ${(coverage * 100).toFixed(1)}% dos pixels).`
      : "Nenhuma cor da paleta de identidade foi detectada na imagem.", { palette: paletteColors, found, coverage, dominantColors: pixel.dominantColors, derivedFromSegment: Boolean(input.artDirection && !input.artDirection.color.derivedFromBrand) });
    if (found.length === 0) suggestions.push("Aplicar a paleta de identidade do cliente (e do plano de direção de arte) em áreas visíveis da composição.");
    const palette = effectivePalette;
    const textBgContrast = contrastRatio(palette.text, palette.background);
    pass("brand", "contrast_strategy", "deterministic", textBgContrast >= 4.5 ? 1 : textBgContrast >= 3 ? 0.7 : 0.35, `Contraste da paleta texto/fundo ${textBgContrast.toFixed(2)}:1.`, { contrast: round2(textBgContrast) });
    const hasLogoLayer = audit?.boxes.some((b) => b.role === "logo") ?? false;
    const expectsLogo = input.brand.logos.length > 0 || Boolean(audit?.boxes.length);
    if (!scene) skip("brand", "logo_presence", "deterministic", "Sem scene graph: presença/legibilidade do logo depende de revisão multimodal ou conferência humana.");
    else if (hasLogoLayer || input.brand.logos.length === 0) pass("brand", "logo_presence", "scene-graph", 1, hasLogoLayer ? "Logo presente como camada dedicada." : "Sem logo cadastrado no brand kit; identidade avaliada por paleta e tipografia.");
    else { pass("brand", "logo_presence", "scene-graph", 0.35, "Brand kit possui logo, mas a cena não inclui camada de logo."); suggestions.push("Incluir o logo oficial do cliente na cena (camada role=logo)."); }
    const fontPlan = input.artDirection?.typography;
    const fontsUsed = new Set(sceneTextNodes.map((b) => (b.text ? (scene?.theme?.fonts.heading ?? "") : "")));
    void fontsUsed;
    const themed = Boolean(scene?.theme?.palette && scene?.theme?.fonts);
    pass("brand", "identity_consistency", "scene-graph", themed ? 1 : 0.6, themed ? "Cena carrega tema persistido (paleta + fontes) alinhado ao brand kit/plano de direção de arte." : "Cena sem tema persistido; aplicando brand kit atual.");
    void expectsLogo; void fontPlan;
  } else {
    for (const check of ["palette_adherence", "contrast_strategy", "logo_presence", "identity_consistency"]) skip("brand", check, "deterministic", "Sem pixels/frames para checar marca.");
  }

  // ---- Briefing ------------------------------------------------------------
  const expectedText = (input.expectedText ?? []).map((t) => t.trim()).filter(Boolean);
  const forbiddenText = (input.forbiddenText ?? []).map((t) => t.trim()).filter(Boolean);
  const briefText = `${input.brief ?? ""} ${input.artDirection?.brief?.objective ?? ""} ${input.artDirection?.brief?.offer ?? ""} ${input.artDirection?.brief?.product ?? ""}`.trim();
  const keywordCandidates = input.artDirection?.brief?.keywords ?? [];
  const sceneTextJoined = sceneText.join(" ").toLowerCase();
  if (expectedText.length > 0) {
    if (sceneText.length > 0) {
      const missing = expectedText.filter((text) => !sceneTextJoined.includes(text.toLowerCase()));
      const ratio = (expectedText.length - missing.length) / expectedText.length;
      pass("briefing", "required_text", "scene-graph", ratio, missing.length === 0 ? "Todos os textos obrigatórios estão presentes na composição." : `Textos obrigatórios ausentes: ${missing.join(" | ")}`, { expected: expectedText, missing });
      if (missing.length > 0) {
        for (const text of missing) criticalFailures.push({ code: "required_text_missing", message: `Texto obrigatório ausente: "${text}"` });
        suggestions.push(`Incluir o texto obrigatório: ${missing.join("; ")}.`);
      }
    } else {
      skip("briefing", "required_text", "deterministic", "Sem scene graph/OCR disponível para conferir textos obrigatórios.");
    }
  } else {
    skip("briefing", "required_text", "deterministic", "Nenhum texto obrigatório informado.");
  }
  if (input.artDirection) {
    const derived = input.artDirection.color.derivedFromBrand;
    const planApplied = Boolean(scene?.artDirectionId === input.artDirection.id || scene?.metadata?.conceptName === input.artDirection.conceptName || scene?.metadata?.segment === input.artDirection.segment);
    const ratio = planApplied ? 1 : scene?.artDirectionId ? 0.5 : 0.4;
    pass("briefing", "art_direction_adherence", "scene-graph", ratio, planApplied
      ? `Cena alinhada ao plano de direção de arte (${input.artDirection.segmentLabel}, conceito "${input.artDirection.conceptName}").`
      : "Cena não referencia explicitamente o plano de direção de arte informado.", { artDirectionId: input.artDirection.id ?? null, sceneArtDirectionId: scene?.artDirectionId ?? null, segment: input.artDirection.segment, paletteDerivedFromBrand: derived });
    if (!planApplied) suggestions.push("Vincular a cena ao artDirectionId e usar tipografia/paleta/composição previstas no plano.");
  } else {
    skip("briefing", "art_direction_adherence", "scene-graph", "Nenhum plano de direção de arte foi associado à revisão.");
  }
  const mandatory = (input.mandatoryElements ?? input.artDirection?.brief?.mandatoryElements ?? []).filter(Boolean);
  if (mandatory.length > 0) {
    const haystack = `${sceneTextJoined} ${(scene?.layers ?? []).map((l) => l.role ?? l.type).join(" ")}`.toLowerCase();
    const missing = mandatory.filter((el) => !haystack.includes(el.toLowerCase()));
    const ratio = (mandatory.length - missing.length) / mandatory.length;
    pass("briefing", "mandatory_elements", "scene-graph", ratio, missing.length === 0 ? "Elementos obrigatórios identificados no scene graph." : `Elementos obrigatórios não identificados no scene graph: ${missing.join(", ")}`, { mandatory, missing });
    if (missing.length > 0) {
      suggestions.push(`Revisar elementos obrigatórios: ${missing.join(", ")}.`);
      for (const el of missing) criticalFailures.push({ code: "mandatory_element_missing", message: `Elemento obrigatório ausente/não identificado: ${el}` });
    }
  } else skip("briefing", "mandatory_elements", "scene-graph", "Nenhum elemento obrigatório informado.");
  const forbidden = [...forbiddenText, ...(input.forbiddenElements ?? input.artDirection?.brief?.forbiddenElements ?? [])].filter(Boolean);
  if (forbidden.length > 0) {
    const hits = forbidden.filter((text) => sceneTextJoined.includes(text.toLowerCase()));
    const ratio = hits.length === 0 ? 1 : 0;
    pass("briefing", "forbidden_elements", "scene-graph", ratio, hits.length === 0 ? "Nenhum elemento/texto proibido encontrado." : `Elementos proibidos encontrados: ${hits.join(", ")}`, { forbidden, hits });
    for (const hit of hits) {
      criticalFailures.push({ code: "forbidden_element_present", message: `Elemento/texto proibido presente: "${hit}"` });
      suggestions.push(`Remover termo/elemento proibido: "${hit}".`);
    }
  } else skip("briefing", "forbidden_elements", "scene-graph", "Nenhum elemento proibido informado.");
  if (scene) {
    const targetAspect = input.expectedAspectRatio ?? (scene.width && scene.height ? scene.width / scene.height : null);
    const currentAspect = scene.width / Math.max(1, scene.height);
    const ok = targetAspect === null || Math.abs(currentAspect - targetAspect) <= Math.max(0.02, targetAspect * 0.02);
    const dimsOk = (!input.expectedWidth || scene.width === input.expectedWidth) && (!input.expectedHeight || scene.height === input.expectedHeight);
    const formatOk = ok && dimsOk && Boolean(scene.metadata?.segment || scene.artDirectionId || input.brand.id.startsWith("default:") === false) || (ok && dimsOk);
    pass("briefing", "channel_fit", "scene-graph", formatOk ? 1 : 0.4, formatOk ? `Formato ${scene.width}×${scene.height} compatível com o canal esperado.` : `Formato ${scene.width}×${scene.height} diverge do esperado (${input.expectedWidth ?? "?"}×${input.expectedHeight ?? "?"}).`);
    if (!formatOk) {
      criticalFailures.push({ code: "channel_format_mismatch", message: "Formato final diverge do canal/tamanho solicitado" });
      suggestions.push("Readaptar a cena ao formato do canal com creative_scene_adapt.");
    }
  } else skip("briefing", "channel_fit", "scene-graph", "Sem scene graph: proporção do canal avaliada pela validação técnica.");
  if (briefText && keywordCandidates.length > 0 && sceneText.length > 0) {
    const hits = keywordCandidates.filter((kw) => sceneTextJoined.includes(kw.toLowerCase()));
    if (hits.length === 0) suggestions.push(`Reforçar palavras-chave do briefing na copy: ${keywordCandidates.slice(0, 4).join(", ")}.`);
  }

  // ---- Multimodal vision review (only when configured) ---------------------
  let visionResult: VisionReviewResult | null = null;
  let visionScores: Partial<Record<VisualCriterion, number>> = {};
  let ocrText: string | null = null;
  const multimodalAvailable = Boolean(input.vision?.available && input.vision.call);
  if (multimodalAvailable && input.vision?.call && (isImage || isSvg || isVideo)) {
    try {
      let reviewBuffer = fileBuffer;
      let reviewContentType = input.contentType || "image/png";
      if (isSvg) {
        reviewBuffer = renderSvgToPng(sanitizeSvgMarkup(fileBuffer.toString("utf8")));
        reviewContentType = "image/png";
      } else if (isVideo && videoFrameBuffers.length > 1) {
        // Contact sheet of representative frames so multimodal review sees scene continuity.
        const cols = Math.min(3, videoFrameBuffers.length);
        const rows = Math.ceil(videoFrameBuffers.length / cols);
        const tileWidth = 480;
        const tileHeight = 270;
        const tiles = await Promise.all(videoFrameBuffers.slice(0, 9).map((buffer) =>
          sharp(buffer).resize(tileWidth, tileHeight, { fit: "cover" }).png().toBuffer()));
        reviewBuffer = await sharp({
          create: { width: cols * tileWidth, height: rows * tileHeight, channels: 3, background: "#000000" },
        }).composite(tiles.map((tile, index) => ({
          input: tile,
          left: (index % cols) * tileWidth,
          top: Math.floor(index / cols) * tileHeight,
        }))).jpeg({ quality: 86 }).toBuffer();
        reviewContentType = "image/jpeg";
      } else {
        // Normalize large images to JPEG <= 1280px for provider vision input.
        const meta = await sharp(fileBuffer).metadata();
        if (meta.width && (meta.width > 1280 || meta.height! > 1280)) {
          reviewBuffer = await sharp(fileBuffer).resize({ width: 1280, height: 1280, fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
          reviewContentType = "image/jpeg";
        } else if (!["image/jpeg", "image/png", "image/webp"].includes(reviewContentType)) {
          reviewBuffer = await sharp(fileBuffer).jpeg({ quality: 88 }).toBuffer();
          reviewContentType = "image/jpeg";
        }
      }
      let prompt = buildPrompt({
        brand: input.brand,
        artDirection: input.artDirection,
        brief: input.brief ?? null,
        sceneText,
        sceneIssues: (audit?.issues ?? []).slice(0, 12).map((i) => ({ code: i.code, severity: i.severity, message: i.message })),
        pixelMetrics: pixel,
        expectedText,
        mandatoryElements: mandatory,
        forbiddenElements: forbidden,
      });
      if (isVideo) {
        prompt += `\nA imagem enviada é um contact sheet com ${Math.max(1, Math.min(9, videoFrameBuffers.length || frameMetrics.length))} frames representativos do vídeo. Avalie também continuidade temporal, coerência entre cenas, color grading e consistência audiovisual.`;
      }
      visionResult = await input.vision.call({
        prompt,
        systemPrompt: "Você é um diretor de arte sênior e revisor de qualidade publicitária. Avalie apenas o que está visível e responda somente JSON válido.",
        imageBuffer: reviewBuffer,
        contentType: reviewContentType,
      });
      const parsed = visionResult.parsed ?? parseVisionJson(visionResult.text);
      if (parsed) {
        const scores = parsed.scores;
        if (scores && typeof scores === "object" && !Array.isArray(scores)) {
          const record = scores as Record<string, unknown>;
          for (const criterion of ["composition", "visualElements", "typography", "brand", "briefing"] as const) {
            const value = clampVisionScore(record[criterion], VISUAL_RUBRIC_MAX[criterion]);
            if (value !== null) visionScores[criterion] = value;
          }
        }
        if (typeof parsed.ocrText === "string") ocrText = parsed.ocrText;
        if (Array.isArray(parsed.suggestions)) {
          for (const item of parsed.suggestions) {
            if (typeof item === "string" && item.trim()) suggestions.push(`Revisão multimodal: ${item.trim()}`);
          }
        }
        if (Array.isArray(parsed.criticalIssues)) {
          for (const issue of parsed.criticalIssues) {
            if (issue && typeof issue === "object") {
              const record = issue as Record<string, unknown>;
              const message = String(record.message ?? record.code ?? "").trim();
              if (message) criticalFailures.push({ code: `vision_${String(record.code ?? "critical_issue").replace(/[^a-z0-9_]/gi, "_").toLowerCase()}`, message });
            } else if (typeof issue === "string" && issue.trim()) {
              criticalFailures.push({ code: "vision_critical_issue", message: issue.trim() });
            }
          }
        }
        if (Array.isArray(parsed.evidence)) {
          for (const entry of parsed.evidence.slice(0, 12)) {
            if (!entry || typeof entry !== "object") continue;
            const record = entry as Record<string, unknown>;
            const criterion = String(record.criterion ?? "") as VisualCriterion;
            if (!(criterion in VISUAL_RUBRIC_MAX) || criterion === "technical") continue;
            const finding = String(record.finding ?? record.message ?? "").trim();
            if (finding) evidence.push({ criterion, check: "vision_finding", method: "vision", status: "pass", message: finding, details: { provider: visionResult.providerId, model: visionResult.model } });
          }
        }
        // OCR-based verification of expected/forbidden text when available.
        if (ocrText !== null) {
          const ocrLower = ocrText.toLowerCase();
          if (expectedText.length > 0) {
            const missing = expectedText.filter((text) => !ocrLower.includes(text.toLowerCase()) && !sceneTextJoined.includes(text.toLowerCase()));
            if (missing.length > 0) {
              for (const text of missing) {
                if (!criticalFailures.some((f) => f.code === "required_text_missing" && f.message.includes(text))) {
                  criticalFailures.push({ code: "required_text_missing", message: `Texto obrigatório não encontrado na imagem (OCR/multimodal): "${text}"` });
                }
              }
              suggestions.push(`Verificar texto ausente na imagem: ${missing.join("; ")}.`);
            }
            pass("briefing", "required_text", "ocr", missing.length === 0 ? 1 : 0, missing.length === 0 ? "OCR/multimodal confirmou os textos obrigatórios." : `OCR/multimodal não encontrou: ${missing.join(" | ")}`, { ocrText: ocrText.slice(0, 600), missing });
          }
          if (forbidden.length > 0) {
            const hits = forbidden.filter((text) => ocrLower.includes(text.toLowerCase()));
            if (hits.length > 0) {
              for (const hit of hits) criticalFailures.push({ code: "forbidden_element_present", message: `Texto proibido detectado na imagem (OCR): "${hit}"` });
            }
            pass("briefing", "forbidden_elements", "ocr", hits.length === 0 ? 1 : 0, hits.length === 0 ? "OCR não encontrou textos proibidos." : `OCR encontrou texto proibido: ${hits.join(", ")}`, { ocrText: ocrText.slice(0, 600) });
          }
        }
      } else {
        limitations.push("Provedor de visão respondeu sem JSON válido; apenas os scores determinísticos foram usados.");
      }
      evidence.push({ criterion: "composition", check: "multimodal_review", method: "vision", status: visionResult ? "pass" : "skip", message: `Revisão multimodal executada com ${visionResult.providerId} (${visionResult.model}).`, details: { provider: visionResult?.providerId ?? null, model: visionResult?.model ?? null, ocrAvailable: ocrText !== null } });
    } catch (err) {
      limitations.push(`Revisão multimodal indisponível nesta execução (${errorMessageOf(err)}); nenhuma alegação de revisão por IA foi feita.`);
    }
  } else {
    limitations.push(input.vision?.reason ?? "Nenhum provedor de visão multimodal configurado; revisão feita apenas com verificações determinísticas e scene graph (sem OCR).");
  }

  // ---- Aggregate rubric ----------------------------------------------------
  const briefHasEvidence = Boolean(briefText || input.artDirection || expectedText.length > 0 || mandatory.length > 0 || forbidden.length > 0);
  const computeDeterministic = (criterion: VisualCriterion): number => {
    const w = weights[criterion];
    let total = 0;
    let weightSum = 0;
    for (const [check, weight] of Object.entries(w)) {
      const ratio = rawRatio[criterion][check];
      if (ratio === null || ratio === undefined) continue;
      total += ratio * weight;
      weightSum += weight;
    }
    if (weightSum === 0) {
      // Untestable categories receive a conservative neutral baseline (not full credit).
      return VISUAL_RUBRIC_MAX[criterion] * 0.55;
    }
    let scaled = total / Math.max(1e-9, weightSum);
    // Checks that do not apply (e.g. no mandatory elements requested) are
    // redistributed across applicable checks instead of penalizing the piece.
    // Categories lacking their key evidence are capped so they cannot look fully
    // verified without evidence.
    if (criterion === "typography" && !(scene && sceneFontSizes.length > 0) && !visionResult) {
      scaled = Math.min(scaled, 0.65);
    }
    if (criterion === "briefing" && !briefHasEvidence) {
      scaled = Math.min(scaled, 0.55);
    }
    return Math.round(VISUAL_RUBRIC_MAX[criterion] * clamp01(scaled) * 10) / 10;
  };
  const rubric = {} as VisualReviewReport["rubric"];
  for (const criterion of Object.keys(VISUAL_RUBRIC_MAX) as VisualCriterion[]) {
    if (criterion === "technical") {
      rubric.technical = { score: Math.round(Math.min(VISUAL_RUBRIC_MAX.technical, technicalScore) * 10) / 10, max: VISUAL_RUBRIC_MAX.technical };
      continue;
    }
    const deterministic = computeDeterministic(criterion);
    const visionValue = visionScores[criterion];
    let finalScore = deterministic;
    if (visionValue !== undefined) {
      finalScore = Math.round((deterministic * 0.5 + visionValue * 0.5) * 10) / 10;
      evidence.push({ criterion, check: "vision_score", method: "vision", status: "pass", message: `Nota multimodal: ${visionValue}/${VISUAL_RUBRIC_MAX[criterion]} (determinístico ${deterministic}).`, details: { vision: visionValue, deterministic } });
    }
    rubric[criterion] = { score: Math.max(0, Math.min(VISUAL_RUBRIC_MAX[criterion], finalScore)), max: VISUAL_RUBRIC_MAX[criterion] };
  }
  const score = Math.round((Object.values(rubric).reduce((sum, entry) => sum + entry.score, 0)) * 10) / 10;
  const dedupCritical = [...new Map(criticalFailures.map((failure) => [`${failure.code}:${failure.nodeId ?? ""}:${failure.message}`, failure])).values()];
  const passed = score >= threshold && dedupCritical.length === 0;
  if (dedupCritical.length > 0) {
    for (const critical of dedupCritical) {
      if (!suggestions.some((s) => s.includes(critical.message))) suggestions.push(`Resolver falha crítica (${critical.code}): ${critical.message}`);
    }
  }
  if (score < threshold) suggestions.push(`Pontuação ${score}/${threshold} mínima: iterar composição, renderizar novamente e reavaliar.`);
  const uniqueSuggestions = [...new Set(suggestions)].slice(0, 16);
  // Normalized 0–100 dimensions for cross-team observability (additive to 100-point rubric).
  const pct = (criterion: VisualCriterion) => Math.round((rubric[criterion].score / VISUAL_RUBRIC_MAX[criterion]) * 1000) / 10;
  const auditFontSizes = (audit?.boxes ?? []).filter((box) => box.type === "text").map((box) => box.fontSize ?? 0).filter((size) => size > 0);
  const hierarchyRatio = auditFontSizes.length > 1 ? Math.max(...auditFontSizes) / Math.max(1, Math.min(...auditFontSizes)) : null;
  const dimensions: Record<string, number | null> = {
    aesthetics: Math.round((pct("composition") * 0.4 + pct("visualElements") * 0.35 + pct("typography") * 0.25) * 10) / 10,
    composition: pct("composition"),
    hierarchy: hierarchyRatio !== null ? Math.min(100, Math.round((hierarchyRatio / 1.45) * 1000) / 10) : pct("typography"),
    legibility: Math.round((pct("typography") * 0.6 + pct("brand") * 0.2 + pct("composition") * 0.2) * 10) / 10,
    briefFidelity: pct("briefing"),
    brandFidelity: pct("brand"),
    realism: pixel && !isSvg
      ? Math.round(clamp01(
          clamp01(pixel.sharpness / 24) * 0.35
          + (pixel.meanLuma >= 28 && pixel.meanLuma <= 232 ? 1 : 0.4) * 0.25
          + (pixel.darkClipRatio + pixel.brightClipRatio <= 0.08 ? 1 : clamp01(1 - ((pixel.darkClipRatio + pixel.brightClipRatio) - 0.08) * 3)) * 0.2
          + clamp01(pixel.edgeDensity / 0.18) * 0.2,
        ) * 1000) / 10
      : null,
    generationArtifacts: pixel && !isSvg
      ? Math.round(clamp01(
          (pixel.darkClipRatio + pixel.brightClipRatio <= 0.08 ? 1 : clamp01(1 - ((pixel.darkClipRatio + pixel.brightClipRatio) - 0.08) * 3)) * 0.5
          + (pixel.uniqueBuckets < 4 ? 0.3 : 1) * 0.25
          + (pixel.edgeDensity > 0.72 ? 0.5 : 1) * 0.25,
        ) * 1000) / 10
      : null,
    visualConsistency: Math.round((pct("brand") * 0.5 + pct("visualElements") * 0.3 + pct("composition") * 0.2) * 10) / 10,
    temporalContinuity: temporalContinuityRatio !== null ? Math.round(temporalContinuityRatio * 1000) / 10 : null,
    technicalAudiovisual: pct("technical"),
  };
  return {
    passed,
    score,
    threshold,
    rubric,
    criticalFailures: dedupCritical,
    evidence,
    suggestions: uniqueSuggestions,
    methods: {
      deterministic: true,
      sceneGraph: Boolean(scene && audit),
      ocr: visionResult && ocrText !== null ? "vision" : "unavailable",
      multimodal: visionResult ? "vision" : "unavailable",
      visionProvider: visionResult?.providerId ?? null,
      visionModel: visionResult?.model ?? null,
    },
    limitations,
    analyzedFrames: frameMetrics.length,
    dimensions,
    metadata: {
      kind: isImage ? "image" : isSvg ? "svg" : "video",
      evaluated: {
        brandConfigured,
        hasScene: Boolean(scene),
        hasAudit: Boolean(audit),
        hasArtDirection: Boolean(input.artDirection),
        hasBrief: Boolean(briefText),
        expectedTextCount: expectedText.length,
        analyzedFrames: frameMetrics.length,
      },
      pixelMetrics: pixel,
      dimensions,
      temporalContinuity: temporalContinuityRatio !== null ? round2(temporalContinuityRatio) : null,
      analyzedFrameBuffers: videoFrameBuffers.length,
      frameMetrics: frameMetrics.length > 1 ? frameMetrics.map((f) => ({ timeSeconds: round2(f.timeSeconds), meanLuma: f.metrics.meanLuma, sharpness: f.metrics.sharpness, brandColorsFound: f.metrics.brandColorsFound })) : undefined,
      sceneAuditSummary: audit ? { ok: audit.ok, errors: auditErrors.length, warnings: auditWarnings.length, metrics: audit.metrics } : null,
      ocrText: ocrText ? ocrText.slice(0, 2000) : null,
      visionRaw: visionResult?.text ? visionResult.text.slice(0, 4000) : null,
    } as JsonObject,
  };
}

export function visualReviewSummary(report: VisualReviewReport): JsonObject {
  return {
    passed: report.passed,
    score: report.score,
    threshold: report.threshold,
    rubric: report.rubric,
    dimensions: report.dimensions ?? null,
    criticalFailures: report.criticalFailures,
    methods: report.methods,
    suggestions: report.suggestions.slice(0, 6),
  } as unknown as JsonObject;
}

export function visualReviewRubricDescription(): Array<{ criterion: VisualCriterion; max: number; description: string }> {
  return [
    { criterion: "composition", max: 25, description: "Composição, hierarquia, equilíbrio, foco e respiro" },
    { criterion: "visualElements", max: 20, description: "Qualidade dos elementos visuais, nitidez, exposição e cor" },
    { criterion: "typography", max: 15, description: "Tipografia, encaixe, contraste e legibilidade" },
    { criterion: "brand", max: 15, description: "Consistência de marca: paleta, contraste, logo e tema" },
    { criterion: "briefing", max: 15, description: "Aderência ao briefing, textos/elementos obrigatórios e canal" },
    { criterion: "technical", max: 10, description: "Conformidade técnica do arquivo renderizado" },
  ];
}
