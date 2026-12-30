import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { ArtDirectionPlan } from "./art-direction.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { resolveBundledFontFamily } from "./fonts.js";
import { buildReferenceGuidance, type ReaVideoKnowledge } from "./reavideo.js";
import type { ReferenceVideoGuidance } from "./orchestrator.js";
import {
  applyIncrementalEdits,
  planIncrementalEdits,
  type CreativeEditOperation,
  type EditLineage,
  type IncrementalEditPlan,
} from "./incremental-edit.js";
import {
  orchestrateCreativePlan,
  orchestrationPlanSummary,
  scenesToStoryboard,
  type CreativeOrchestrationPlan,
} from "./orchestrator.js";
import { newId, nowIso } from "./paths.js";
import { buildCuesFromScenes, normalizeStoryboard, storyboardSummary, type StoryboardScene, type VideoStoryboard } from "./timeline.js";
import type { SceneDocument, SceneNode, SceneFill } from "./scene-graph.js";
import {
  normalizeStudioDocument,
  renderStudioFrame,
  studioDocumentSummary,
  type StudioAssetResolver,
  type StudioDocument,
  type StudioLayer,
  type StudioProjectKind,
  type StudioSourceRef,
} from "./studio.js";
import type {
  BrandKit,
  CreativeAssetRow,
  CreativeDb,
  JobRow,
  JsonObject,
  ProductionRunRow,
  ProductionStepRow,
  RuntimeConfig,
} from "./types.js";
import { VISUAL_REVIEW_THRESHOLD } from "./visual-review.js";

export const PIPELINE_STAGES = [
  "briefing",
  "art_direction",
  "reference_selection",
  "orchestration",
  "asset_generation",
  "composition",
  "rendering",
  "visual_review",
  "refinement",
  "delivery",
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface ProductionBrief {
  objective: string;
  product?: string;
  offer?: string;
  audience?: string;
  channel?: string;
  format?: string;
  segment?: string;
  tone?: string;
  mood?: string;
  language?: string;
  headline?: string;
  body?: string;
  callToAction?: string;
  keywords?: string[];
  mandatoryElements?: string[];
  forbiddenElements?: string[];
  mandatoryText?: string[];
  forbiddenText?: string[];
  references?: string[];
  requiresPhotorealism?: boolean;
  negativePrompt?: string;
  script?: string;
  narrationScript?: string;
}

export interface ProductionSpec {
  kind?: StudioProjectKind;
  width?: number;
  height?: number;
  fps?: number;
  durationMs?: number;
  threshold?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  maxCostCents?: number;
  quality?: "draft" | "standard" | "high" | "premium";
  videoMode?: "auto" | "generative" | "programmatic" | "hybrid";
  renderEngine?: "auto" | "studio" | "hyperframes";
  requireGenerative?: boolean;
  editOfRunId?: string | null;
  editInstruction?: string | null;
  editOperations?: CreativeEditOperation[];
  referenceAssetIds?: string[];
  memoryIds?: string[];
  clientId?: string | null;
  campaignId?: string | null;
  providerId?: string | null;
  allowLocalFallback?: boolean;
  authorizeSpend?: boolean;
  requireVisionReview?: boolean;
  model?: string | null;
  referenceAnalysisId?: string | null;
}

export interface PipelineReviewOutcome {
  passed: boolean;
  score: number;
  threshold: number;
  criticalFailures: Array<{ code?: string; message: string }>;
  suggestions: string[];
  rubric?: JsonObject;
  dimensions?: JsonObject;
  methods?: JsonObject;
  visualReviewId?: string | null;
  limitations?: string[];
}

export interface PipelineGeneratedAsset {
  assetId?: string;
  filePath?: string;
  filename: string;
  contentType: string;
  providerId?: string | null;
  provenance?: JsonObject;
  width?: number | null;
  height?: number | null;
  operation?: string;
  sceneId?: string;
  durationSeconds?: number;
  metadata?: JsonObject;
}

export interface PipelineReference {
  id: string;
  kind: string;
  name: string;
  role:
    | "product-photo"
    | "logo"
    | "style"
    | "character"
    | "moodboard"
    | "mask"
    | "template"
    | "scenery"
    | "photo-style"
    | "packaging"
    | "scene-continuity"
    | "campaign"
    | "other";
  assetId?: string;
  filePath?: string;
  approved: boolean;
  memoryId?: string;
  memoryKind?: string;
  promptTokens?: string[];
  referenceAssetIds?: string[];
  contentType?: string;
  memoryContent?: JsonObject;
}

export interface ProductionPipelineRuntime {
  companyId: string;
  jobId: string | null;
  runId: string;
  issueId: string | null;
  workDir: string;
  config: RuntimeConfig;
  brand: BrandKit;
  signal?: AbortSignal;
  log?: (level: "info" | "warn" | "error", message: string, data?: JsonObject) => Promise<void> | void;
  progress?: (percent: number, label?: string) => Promise<void> | void;
  resolveArtDirection(input: { brief: ProductionBrief; segment?: string; format?: string }): Promise<{ plan: ArtDirectionPlan; rowId: string | null; summary: JsonObject }>;
  selectReferences(input: { brief: ProductionBrief; plan: ArtDirectionPlan; limit?: number }): Promise<PipelineReference[]>;
  generateVisual(input: {
    brief: ProductionBrief;
    plan: ArtDirectionPlan;
    references: PipelineReference[];
    attempt: number;
    feedback: PipelineFeedback | null;
    providerId: string | null;
    spec: ProductionSpec;
    operation?: string;
    target?: "background" | "hero" | "scene" | "product" | "edit";
    scene?: {
      id: string;
      title: string;
      imagePrompt?: string;
      negativePrompt?: string;
      narration?: string;
      shot?: string;
      camera?: string;
      lighting?: string;
      referenceAssetIds?: string[];
    };
    orchestrationPlan?: JsonObject | null;
    baseAsset?: PipelineGeneratedAsset | null;
  }): Promise<PipelineGeneratedAsset[]>;
  /** Optional generative video clip per scene (text_to_video/image_to_video). */
  generateSceneClip?(input: {
    brief: ProductionBrief;
    plan: ArtDirectionPlan;
    spec: ProductionSpec;
    scene: {
      id: string;
      title: string;
      imagePrompt?: string;
      negativePrompt?: string;
      narration?: string;
      shot?: string;
      camera?: string;
      lighting?: string;
      durationSeconds: number;
      referenceAssetIds?: string[];
    };
    sceneIndex: number;
    totalScenes: number;
    references: PipelineReference[];
    attempt: number;
    feedback: PipelineFeedback | null;
    providerId: string | null;
    operation: string;
    keyframeAsset?: PipelineGeneratedAsset | null;
    orchestrationPlan?: JsonObject | null;
  }): Promise<PipelineGeneratedAsset | null>;
  /** Optional narration synthesis (Piper local or external TTS). */
  generateNarration?(input: {
    text: string;
    language?: string | null;
    attempt: number;
    spec: ProductionSpec;
  }): Promise<{ filePath: string; filename: string; contentType: string; providerId: string; voiceId?: string | null; durationSeconds?: number | null; limitations?: string[] } | null>;
  /** Optional procedural/original music bed generation. */
  generateMusicBed?(input: {
    durationSeconds: number;
    mood?: string;
    attempt: number;
    spec: ProductionSpec;
  }): Promise<{ filePath: string; filename: string; contentType: string; providerId: string; durationSeconds?: number | null; license?: JsonObject } | null>;
  /** Optional incremental edit plan resolution (LLM-assisted when available). */
  resolveEditPlan?(input: {
    instruction: string;
    document: StudioDocument;
    brief: ProductionBrief;
    references: PipelineReference[];
    lineage: { baseProjectId: string | null; baseRunId: string | null; baseArtifactId: string | null; baseVersion: number | null; baseDocumentSha256?: string | null };
  }): Promise<import("./incremental-edit.js").IncrementalEditPlan>;
  /** Optional creative orchestration planning (LLM-assisted when available). */
  buildOrchestrationPlan?(input: {
    brief: ProductionBrief;
    spec: ProductionSpec;
    plan: ArtDirectionPlan;
    references: PipelineReference[];
    referenceVideo?: ReferenceVideoGuidance | null;
  }): Promise<import("./orchestrator.js").CreativeOrchestrationPlan>;
  persistStudioProject(input: {
    document: StudioDocument;
    attempt: number;
    kind: StudioProjectKind;
    name: string;
    clientId: string | null;
    campaignId: string | null;
    previousProjectId: string | null;
    thumbnailArtifactId?: string | null;
  }): Promise<{ projectId: string; version: number }>;
  review(input: {
    filePath: string;
    filename: string;
    contentType: string;
    document: StudioDocument;
    plan: ArtDirectionPlan;
    brief: ProductionBrief;
    attempt: number;
    threshold: number;
    expectedText: string[];
    forbiddenText: string[];
    mandatoryElements: string[];
    forbiddenElements: string[];
    videoMode?: string | null;
    requireMultimodal?: boolean;
    storyboard?: JsonObject | null;
    additionalSceneText?: string[];
    expectedDurationSeconds?: number | null;
    expectedFps?: number | null;
    orchestrationPlanId?: string | null;
    paletteOverride?: Partial<Record<"background" | "surface" | "primary" | "secondary" | "accent" | "text" | "muted", string>> | null;
  }): Promise<PipelineReviewOutcome>;
  deliver(input: {
    filePath: string;
    filename: string;
    contentType: string;
    document: StudioDocument;
    plan: ArtDirectionPlan;
    brief: ProductionBrief;
    review: PipelineReviewOutcome;
    attempt: number;
    projectId: string | null;
    videoMode?: string | null;
    storyboard?: JsonObject | null;
    orchestrationPlan?: JsonObject | null;
    editPlan?: JsonObject | null;
    lineage?: JsonObject | null;
    memory?: JsonObject | null;
    sidecars?: Array<{ filePath: string; filename: string; contentType: string; role: string; metadata?: JsonObject }>;
    metadata?: JsonObject;
  }): Promise<{
    artifactId: string;
    filename: string;
    attachmentId?: string | null;
    workProductId?: string | null;
    sidecars?: Array<{ role: string; artifactId: string; filename: string }>;
  }>;
  resolveStudioSource: StudioAssetResolver;
  /** Optional real video renderer (Skia frames + FFmpeg or storyboard/generative clips). */
  renderVideo?(input: {
    document: StudioDocument;
    workDir: string;
    attempt: number;
    mode?: "generative" | "programmatic" | "hybrid";
    renderEngine?: "studio" | "hyperframes";
    storyboard?: import("./timeline.js").VideoStoryboard | null;
    clips?: Array<{ sceneId: string; filePath: string; durationSeconds: number; transition?: string; transitionSeconds?: number; width?: number; height?: number; fps?: number }>;
    narrationPath?: string | null;
    musicPath?: string | null;
    plan?: ArtDirectionPlan | null;
    brand?: BrandKit | null;
    logoImage?: { assetId?: string; filePath?: string; filename?: string } | null;
    productImage?: { assetId?: string; filePath?: string; filename?: string } | null;
    fullDocument?: StudioDocument | null;
    subtitlesEnabled?: boolean;
  }): Promise<{
    outputPath: string;
    filename: string;
    contentType: string;
    width: number;
    height: number;
    fps: number;
    durationMs: number;
    frames: number;
    missingAssets: string[];
    mode?: string;
    engine?: string;
    hyperframesProjectId?: string | null;
    previewConsistency?: JsonObject | null;
    srt?: string;
    vtt?: string;
    codec?: JsonObject;
    audioTracks?: JsonObject;
    subtitles?: JsonObject;
    sceneSnapshots?: JsonObject[];
    limitations?: string[];
  }>;
  remainingCostCents(run: ProductionRunRow): Promise<number>;
  usedCostCents(): Promise<number>;
}

export interface PipelineFeedback {
  attempt: number;
  score: number;
  passed: boolean;
  criticalFailures: Array<{ code?: string; message: string }>;
  suggestions: string[];
}

export interface ProductionPipelineResult {
  run: ProductionRunRow;
  steps: ProductionStepRow[];
  delivered: JsonObject | null;
  studioProjectId: string | null;
  visualReviews: JsonObject[];
  summary: JsonObject;
}

interface StageRecordInput {
  stage: PipelineStage | string;
  attempt: number;
  status: ProductionStepRow["status"];
  score?: number | null;
  details?: JsonObject;
  startedAt?: string;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((entry) => String(entry ?? "").trim()).filter(Boolean) : [];
}

function cleanObjectiveCommand(objective: string): string {
  let cleaned = objective.trim()
    .replace(/^(por favor[, ]*)?(quero|preciso|gostaria de|me ajude a|pode|pode criar|vamos)\s+/i, "")
    .replace(/^(crie|criar|cria|faça|fazer|faz|gere|gerar|gera|produza|produzir|produz|monte|montar|monta|desenhe|desenhar)\s+/i, "")
    .replace(/^(um|uma|o|a|os|as)?\s*(anúncio|anuncio|post|postagem|story|stories|banner|carrossel|vídeo|video|reels|reel|peça|peca|arte|criativo|imagem|card)\s+(para|de|sobre|com|do|da|no|na)?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) cleaned = objective.trim();
  return cleaned;
}

function deriveLayHeadline(objective: string, product?: string): string {
  if (product && product.trim()) return product.trim().slice(0, 80);
  const cleaned = cleanObjectiveCommand(objective);
  const firstSentence = cleaned.split(/[.!?;\n]/)[0]?.trim() || cleaned;
  const firstClause = firstSentence.split(/[,:]/)[0]?.trim() || firstSentence;
  const source = firstClause.length >= 10 ? firstClause : firstSentence;
  const words = source.split(/\s+/).slice(0, 8).join(" ");
  const headline = words.length > 58 ? `${words.slice(0, 55).trimEnd()}…` : words;
  return headline.charAt(0).toUpperCase() + headline.slice(1);
}

function deriveLayCta(text: string): string {
  const lower = text.toLowerCase();
  if (/agend|consulta|avalia[çc][ãa]o|reserv|marcar|sess[ãa]o|terapia|dentista|cl[íi]nica|est[ée]tica/.test(lower)) return "Agende agora";
  if (/whats|or[çc]amento|fale conosco|falar com a gente|fale com a gente|falar comigo|contato|atendimento/.test(lower)) return "Fale conosco";
  if (/inscrev|curso|matr[íi]cula|workshop|evento|ingresso|webinar/.test(lower)) return "Inscreva-se";
  if (/baixe|download|ebook|guia gratuito|material gratuito/.test(lower)) return "Baixar agora";
  if (/compr|loja|pedido|desconto|promo|oferta|frete|produto|bolsa|roupa|cal[çc]ado|t[êe]nis|kit|cole[çc][ãa]o/.test(lower)) return "Comprar agora";
  return "Saiba mais";
}

export function normalizeProductionBrief(raw: unknown): ProductionBrief {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const objective = asString(record.objective).slice(0, 4000) || asString(record.product).slice(0, 4000) || "Criar material de marketing";
  const product = asString(record.product).slice(0, 500) || undefined;
  const offer = asString(record.offer).slice(0, 500) || undefined;
  const audience = asString(record.audience).slice(0, 500) || undefined;
  const explicitHeadline = asString(record.headline).slice(0, 240) || undefined;
  const explicitBody = asString(record.body).slice(0, 1200) || undefined;
  const explicitCta = asString(record.callToAction).slice(0, 120) || undefined;
  const derivedHeadline = explicitHeadline ?? deriveLayHeadline(objective, product);
  const derivedCta = explicitCta ?? deriveLayCta(`${objective} ${offer ?? ""} ${product ?? ""} ${asString(record.keywords)}`);
  const derivedBody = explicitBody
    ?? (offer ? `Oferta especial: ${offer}` : audience ? `Feito para ${audience}.` : undefined);
  const brief: ProductionBrief = {
    objective,
    product,
    offer,
    audience,
    channel: asString(record.channel).slice(0, 120) || undefined,
    format: asString(record.format).slice(0, 120) || undefined,
    segment: asString(record.segment).slice(0, 120) || undefined,
    tone: asString(record.tone).slice(0, 200) || undefined,
    mood: asString(record.mood).slice(0, 200) || undefined,
    language: asString(record.language).slice(0, 20) || undefined,
    headline: derivedHeadline || undefined,
    body: derivedBody,
    callToAction: derivedCta || undefined,
    keywords: asStringArray(record.keywords).slice(0, 30),
    mandatoryElements: asStringArray(record.mandatoryElements).slice(0, 30),
    forbiddenElements: asStringArray(record.forbiddenElements).slice(0, 30),
    mandatoryText: asStringArray(record.mandatoryText).slice(0, 30),
    forbiddenText: asStringArray(record.forbiddenText).slice(0, 30),
    references: asStringArray(record.references).slice(0, 30),
    requiresPhotorealism: record.requiresPhotorealism === true,
    negativePrompt: asString(record.negativePrompt).slice(0, 1000) || undefined,
    script: asString(record.script).slice(0, 6000) || undefined,
    narrationScript: asString(record.narrationScript).slice(0, 6000) || undefined,
  };
  return brief;
}

export function normalizeProductionSpec(raw: unknown): ProductionSpec {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const kinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
  const kind = kinds.includes(record.kind as StudioProjectKind) ? record.kind as StudioProjectKind : "image";
  const number = (value: unknown): number | undefined => {
    const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    return Number.isFinite(num) ? num : undefined;
  };
  const qualityRaw = asString(record.quality);
  const quality = (["draft", "standard", "high", "premium"] as const).includes(qualityRaw as never)
    ? qualityRaw as ProductionSpec["quality"]
    : undefined;
  const videoModeRaw = asString(record.videoMode);
  const videoMode = (["auto", "generative", "programmatic", "hybrid"] as const).includes(videoModeRaw as never)
    ? videoModeRaw as ProductionSpec["videoMode"]
    : undefined;
  const renderEngineRaw = asString(record.renderEngine);
  const renderEngine = (["auto", "studio", "hyperframes"] as const).includes(renderEngineRaw as never)
    ? renderEngineRaw as ProductionSpec["renderEngine"]
    : undefined;
  const requireVisionReview = record.requireVisionReview === true || quality === "premium";
  return {
    kind,
    width: number(record.width),
    height: number(record.height),
    fps: number(record.fps) !== undefined ? Math.max(1, Math.min(60, Math.round(number(record.fps)!))) : undefined,
    durationMs: number(record.durationMs) !== undefined ? Math.max(200, Math.min(60_000, Math.round(number(record.durationMs)!))) : undefined,
    threshold: Math.max(VISUAL_REVIEW_THRESHOLD, Math.min(98, Math.round(number(record.threshold) ?? (quality === "draft" ? 85 : quality === "premium" ? 91 : quality === "high" ? 90 : 88)))),
    maxAttempts: Math.max(1, Math.min(5, Math.round(number(record.maxAttempts) ?? (quality === "draft" ? 1 : quality === "premium" ? 3 : 2)))),
    timeoutMs: Math.max(10_000, Math.min(30 * 60_000, Math.round(number(record.timeoutMs) ?? 10 * 60_000))),
    maxCostCents: number(record.maxCostCents) !== undefined ? Math.max(0, Math.round(number(record.maxCostCents)!)) : undefined,
    quality,
    videoMode,
    renderEngine,
    requireGenerative: record.requireGenerative === true,
    editOfRunId: asString(record.editOfRunId) || undefined,
    editInstruction: asString(record.editInstruction).slice(0, 2000) || undefined,
    editOperations: Array.isArray(record.editOperations)
      ? record.editOperations.slice(0, 30).filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry)).map((entry) => {
          const op = entry as Record<string, unknown>;
          const clean: CreativeEditOperation = { type: asString(op.type) as CreativeEditOperation["type"] };
          if (typeof op.target === "string") clean.target = op.target.slice(0, 200);
          if (typeof op.layerId === "string") clean.layerId = op.layerId.slice(0, 200);
          if (typeof op.text === "string") clean.text = op.text.slice(0, 1200);
          if (op.value !== undefined) clean.value = op.value;
          if (typeof op.assetId === "string") clean.assetId = op.assetId.slice(0, 200);
          if (typeof op.filePath === "string") clean.filePath = op.filePath.slice(0, 500);
          if (typeof op.sceneId === "string") clean.sceneId = op.sceneId.slice(0, 120);
          if (op.format && typeof op.format === "object" && !Array.isArray(op.format)) {
            const format = op.format as Record<string, unknown>;
            const width = Number(format.width);
            const height = Number(format.height);
            if (Number.isFinite(width) && Number.isFinite(height) && width >= 16 && height >= 16) {
              clean.format = { width: Math.round(width), height: Math.round(height), ...(typeof format.kind === "string" ? { kind: format.kind as StudioProjectKind } : {}) };
            }
          }
          if (op.layer && typeof op.layer === "object" && !Array.isArray(op.layer)) clean.layer = op.layer as Partial<StudioLayer>;
          if (op.patch && typeof op.patch === "object" && !Array.isArray(op.patch)) clean.patch = op.patch as JsonObject;
          return clean;
        })
      : undefined,
    referenceAssetIds: asStringArray(record.referenceAssetIds).slice(0, 30),
    memoryIds: asStringArray(record.memoryIds).slice(0, 30),
    clientId: asString(record.clientId) || undefined,
    campaignId: asString(record.campaignId) || undefined,
    providerId: asString(record.providerId) || undefined,
    allowLocalFallback: record.allowLocalFallback !== false,
    authorizeSpend: record.authorizeSpend === true,
    requireVisionReview,
    model: asString(record.model) || undefined,
    referenceAnalysisId: asString(record.referenceAnalysisId) || undefined,
  };
}

export function buildExpectedText(brief: ProductionBrief): string[] {
  const texts = new Set<string>();
  for (const value of [brief.headline, brief.offer, brief.callToAction, ...(brief.mandatoryText ?? [])]) {
    if (value && value.trim()) texts.add(value.trim());
  }
  return [...texts];
}

export function selectReferenceRole(kind: string): PipelineReference["role"] {
  switch (kind) {
    case "product-photo": return "product-photo";
    case "logo": return "logo";
    case "style":
    case "composition-reference": return "style";
    case "character": return "character";
    case "moodboard": return "moodboard";
    case "mask": return "mask";
    case "template": return "template";
    default: return "other";
  }
}

export function rankReferenceAssets(assets: CreativeAssetRow[], brief: ProductionBrief): CreativeAssetRow[] {
  const keywords = new Set([...(brief.keywords ?? []), ...(brief.references ?? []), brief.product ?? "", brief.segment ?? ""].map((k) => k.toLowerCase()).filter(Boolean));
  const score = (asset: CreativeAssetRow): number => {
    let value = asset.approved ? 100 : 0;
    if (asset.status === "approved") value += 20;
    if (asset.status === "archived") value -= 200;
    if (asset.kind === "product-photo") value += 40;
    if (asset.kind === "logo" || asset.kind === "brand-kit") value += 30;
    if (asset.kind === "style" || asset.kind === "moodboard" || asset.kind === "composition-reference") value += 20;
    if (asset.kind === "character") value += 10;
    const haystack = `${asset.name} ${asset.description ?? ""} ${asset.tags.join(" ")}`.toLowerCase();
    for (const keyword of keywords) {
      if (keyword && haystack.includes(keyword)) value += 15;
    }
    if (asset.campaignId && brief.format && haystack.includes(brief.format.toLowerCase())) value += 5;
    return value;
  };
  return [...assets]
    .filter((asset) => asset.status !== "archived")
    .sort((a, b) => score(b) - score(a) || b.updatedAt.localeCompare(a.updatedAt));
}

function studioLayerRole(layer: StudioLayer): "background" | "content" | "decoration" | "logo" | "cta" | "heading" | "body" | "eyebrow" | "badge" | "footer" | "panel" {
  const id = layer.id;
  if (id.includes("background") || id === "hero-visual") return id === "hero-visual" ? "background" : "background";
  if (id.includes("scrim") || id.includes("orb") || id.includes("stripe") || id.includes("accent")) return "decoration";
  if (id.includes("logo") || id.includes("wordmark")) return "logo";
  if (id === "headline") return "heading";
  if (id === "body") return "body";
  if (id.includes("cta-pill") || id.includes("product-card") || id.includes("offer-badge")) return "panel";
  if (id.includes("cta-text")) return "cta";
  if (id.includes("offer-badge-text")) return "badge";
  if (id.includes("product-photo") || id.includes("hero-visual")) return "content";
  return layer.type === "text" ? "body" : "content";
}

function simpleSceneStroke(stroke: string | undefined): string | undefined {
  if (!stroke) return undefined;
  if (/^#([0-9a-f]{6})([0-9a-f]{2})?$/i.test(stroke)) return stroke.slice(0, 7);
  if (/^(black|white|red|green|blue|gray|grey|transparent)$/i.test(stroke)) return stroke;
  return undefined;
}

function simpleSceneFill(fill: string | undefined, role: ReturnType<typeof studioLayerRole>): SceneFill | undefined {
  if (!fill) return undefined;
  if (/gradient\(/.test(fill)) {
    // Gradients are preserved in the Skia render; for scene-graph audits only
    // solid fills are used as contrast backdrops.
    return undefined;
  }
  if (/^#([0-9a-f]{6})([0-9a-f]{2})?$/i.test(fill)) return { type: "solid", color: fill.slice(0, 7) };
  if (/^rgba?\(/.test(fill)) return undefined;
  if (role === "panel" && /^#/.test(fill)) return { type: "solid", color: fill.slice(0, 7) };
  return undefined;
}

/**
 * Converts a Studio document into a squadia.scene.v1 document so the existing
 * scene-graph auditor can verify text fitting, hierarchy, contrast, overlaps
 * and format adherence against the same layout that Skia renders.
 */
export async function studioDocumentToSceneDocument(
  document: StudioDocument,
  plan: ArtDirectionPlan,
  brand: BrandKit,
  resolveImageSource?: (source: StudioSourceRef) => Promise<string | null>,
): Promise<SceneDocument> {
  const layers: SceneNode[] = [];
  let index = 0;
  for (const layer of document.layers) {
    if (layer.visible === false || layer.type === "audio") continue;
    const role = studioLayerRole(layer);
    const id = `studio_${layer.id}_${index++}`;
    const base = {
      id,
      name: layer.name,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      opacity: layer.opacity,
      role,
      allowOverlap: layer.type === "text" && (layer.id === "headline" || layer.id === "body" || layer.id === "cta-text"),
    };
    if (layer.type === "text") {
      layers.push({
        ...base,
        type: "text",
        text: layer.text ?? "",
        fontFamily: layer.fontFamily,
        fontWeight: layer.fontWeight,
        fontSize: layer.fontSize,
        lineHeight: layer.lineHeight,
        color: layer.color ?? "#FFFFFF",
        align: layer.align === "center" || layer.align === "right" ? layer.align : "left",
        verticalAlign: layer.verticalAlign,
        maxLines: layer.maxLines,
        autoFit: true,
        minFontSize: Math.max(12, Math.round((layer.fontSize ?? 32) * 0.55)),
        role: role === "panel" ? "body" : role,
      });
      continue;
    }
    if (layer.type === "image" || layer.type === "video") {
      let source: string | null = null;
      if (layer.source && resolveImageSource) {
        source = await resolveImageSource(layer.source).catch(() => null);
      }
      if (!source) continue;
      layers.push({
        ...base,
        type: "image",
        source,
        fit: layer.fit === "contain" || layer.fit === "fill" ? layer.fit : "cover",
        radius: layer.radius,
        role: role === "panel" ? "content" : role,
      });
      continue;
    }
    if (layer.type === "vector") {
      const path = layer.paths?.[0]?.d;
      if (!path) continue;
      const color = layer.paths?.[0]?.fill ?? layer.fill;
      layers.push({
        ...base,
        type: "vector",
        path,
        viewBox: layer.viewBox ? [layer.viewBox[2], layer.viewBox[3]] : [layer.width, layer.height],
        fill: simpleSceneFill(color, role),
        stroke: simpleSceneStroke(layer.paths?.[0]?.stroke ?? layer.stroke),
        strokeWidth: layer.paths?.[0]?.strokeWidth ?? layer.strokeWidth,
      });
      continue;
    }
    // rect, ellipse, line, polygon, star, group → shape approximations for audit.
    const shape = layer.type === "ellipse" ? "ellipse" : layer.type === "line" ? "line" : "rect";
    layers.push({
      ...base,
      type: "shape",
      shape,
      fill: simpleSceneFill(layer.fill, role)
        ?? (role === "background" ? { type: "solid" as const, color: (plan.color?.palette ?? brand.palette).background } : role === "decoration" ? { type: "solid" as const, color: (plan.color?.palette ?? brand.palette).primary } : undefined),
      stroke: simpleSceneStroke(layer.stroke),
      strokeWidth: layer.strokeWidth,
      radius: layer.type === "rect" ? layer.radius : undefined,
    });
  }
  const palette = plan.color?.palette ?? brand.palette;
  return {
    schema: "squadia.scene.v1",
    name: document.name,
    width: document.width,
    height: document.height,
    background: palette.background,
    layers,
    theme: {
      palette,
      fonts: { heading: plan.typography?.headingFont ?? brand.fonts.heading, body: plan.typography?.bodyFont ?? brand.fonts.body },
      artDirection: plan,
    },
    artDirectionId: plan.id,
    safeAreaPct: 4,
    metadata: {
      conceptName: plan.conceptName,
      segment: plan.segment,
      studioProject: true,
      ...(document.metadata ?? {}),
    },
  };
}

export function studioSourceForAsset(asset: PipelineReference): { assetId?: string; filePath?: string } | null {
  if (asset.assetId) return { assetId: asset.assetId };
  if (asset.filePath) return { filePath: asset.filePath };
  return null;
}

function contrastLuminance(hex: string): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return 0.5;
  const value = match[1]!;
  const channel = (offset: number) => {
    const c = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function pickReadableText(background: string, preferred: string, fallbackLight = "#F7FAFF", fallbackDark = "#0B101C"): string {
  const bg = contrastLuminance(background);
  const pref = contrastLuminance(preferred);
  const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  if (contrast(bg, pref) >= 4.5) return preferred;
  const light = contrast(bg, contrastLuminance(fallbackLight));
  const dark = contrast(bg, contrastLuminance(fallbackDark));
  return light >= dark ? fallbackLight : fallbackDark;
}

function estimateWrappedLines(text: string, width: number, fontSize: number): number {
  const charFactor = 0.7;
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  let lines = 1;
  let current = 0;
  const space = fontSize * 0.32;
  for (const word of words) {
    let wordWidth = word.length * fontSize * charFactor;
    if (current === 0) {
      if (wordWidth <= width) current = wordWidth;
      else {
        while (wordWidth > width) {
          wordWidth -= width;
          lines += 1;
        }
        current = wordWidth;
      }
    } else if (current + space + wordWidth <= width) {
      current += space + wordWidth;
    } else {
      lines += 1;
      if (wordWidth <= width) current = wordWidth;
      else {
        while (wordWidth > width) {
          wordWidth -= width;
          lines += 1;
        }
        current = wordWidth;
      }
    }
  }
  return lines;
}

function fitHeadline(text: string, baseWidth: number, maxChars: number): { fontSize: number; lines: number } {
  const length = Math.max(1, text.length);
  let fontSize = Math.round(baseWidth / 15);
  if (length > 24) fontSize = Math.round(fontSize * 0.82);
  if (length > 42) fontSize = Math.round(fontSize * 0.74);
  if (length > 64) fontSize = Math.round(fontSize * 0.64);
  const approxCharsPerLine = Math.max(8, Math.floor((baseWidth * 0.82) / (fontSize * 0.55)));
  const lines = Math.min(4, Math.ceil(length / approxCharsPerLine));
  const maxByHeight = Math.floor((baseWidth * maxChars) / Math.max(1, lines));
  fontSize = Math.max(28, Math.min(fontSize, maxByHeight));
  return { fontSize, lines };
}

function truncateCopy(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export interface ComposePipelineInput {
  brief: ProductionBrief;
  plan: ArtDirectionPlan;
  brand: BrandKit;
  width: number;
  height: number;
  fps?: number;
  kind: StudioProjectKind;
  generatedAsset: PipelineGeneratedAsset | null;
  references: PipelineReference[];
  attempt: number;
  feedback: PipelineFeedback | null;
  durationMs?: number;
}

/**
 * Deterministic composition stage. Text, logo and product references are
 * placed as editable vector/text/image layers (never baked by a generative
 * model) so lettering, packaging and brand marks keep exact fidelity.
 */
/** Applies brand/palette/typography overrides saved in Creative Memory to local composition. */
export function memoryStyleGuidance(references: PipelineReference[]): {
  palette: Partial<Record<"background" | "surface" | "primary" | "secondary" | "accent" | "text" | "muted", string>>;
  headingFont: string | null;
  bodyFont: string | null;
  brandName: string | null;
} {
  const palette: Partial<Record<"background" | "surface" | "primary" | "secondary" | "accent" | "text" | "muted", string>> = {};
  let headingFont: string | null = null;
  let bodyFont: string | null = null;
  let brandName: string | null = null;
  const hex = /^#[0-9a-fA-F]{3,8}$/;
  const isBrandKind = (kind?: string) => ["brand-identity", "palette", "typography", "logo", "campaign"].includes(kind ?? "");
  for (const ref of references) {
    if (!ref.memoryId || !ref.memoryContent || !isBrandKind(ref.memoryKind)) continue;
    const content = ref.memoryContent;
    const rawPalette = content.palette;
    if (!Object.keys(palette).length) {
      if (Array.isArray(rawPalette)) {
        const colors = rawPalette.filter((entry): entry is string => typeof entry === "string" && hex.test(entry.trim())).map((entry) => entry.trim());
        if (colors.length >= 2) {
          palette.background = colors[0];
          palette.surface = colors[1];
          palette.primary = colors[2] ?? colors[1];
          palette.secondary = colors[1];
          palette.accent = colors[2] ?? colors[1];
          palette.text = colors[3] ?? colors[colors.length - 1];
        }
      } else if (rawPalette && typeof rawPalette === "object" && !Array.isArray(rawPalette)) {
        const record = rawPalette as JsonObject;
        for (const key of ["background", "surface", "primary", "secondary", "accent", "text", "muted"] as const) {
          const value = record[key];
          if (typeof value === "string" && hex.test(value.trim())) palette[key] = value.trim();
        }
      }
    }
    const typography = content.typography;
    const pickFont = (value: unknown): string | null => (typeof value === "string" && value.trim() ? resolveBundledFontFamily(value.trim()) : null);
    if (typography && typeof typography === "object" && !Array.isArray(typography)) {
      const record = typography as JsonObject;
      headingFont ??= pickFont(record.display) ?? pickFont(record.heading);
      bodyFont ??= pickFont(record.body) ?? pickFont(record.text);
    } else if (typeof typography === "string") {
      headingFont ??= pickFont(typography);
    }
    if (!brandName && typeof content.brandName === "string" && content.brandName.trim()) brandName = content.brandName.trim().slice(0, 120);
  }
  return { palette, headingFont, bodyFont, brandName };
}

/** Applies approved Creative Memory identity (palette, typography, brand name) to an art direction plan. */
export function applyMemoryStyleToPlan(plan: ArtDirectionPlan, references: PipelineReference[]): ArtDirectionPlan {
  const memoryStyle = memoryStyleGuidance(references);
  if (Object.keys(memoryStyle.palette).length === 0 && !memoryStyle.headingFont && !memoryStyle.bodyFont) return plan;
  const mergedPalette = { ...plan.color.palette, ...memoryStyle.palette };
  const backgroundLum = contrastLuminance(mergedPalette.background || "#0B101C");
  return {
    ...plan,
    color: {
      ...plan.color,
      palette: mergedPalette,
      mode: memoryStyle.palette.background ? (backgroundLum < 0.42 ? "dark" : "light") : plan.color.mode,
    },
    typography: {
      ...plan.typography,
      ...(memoryStyle.headingFont ? { headingFont: memoryStyle.headingFont } : {}),
      ...(memoryStyle.bodyFont ? { bodyFont: memoryStyle.bodyFont } : {}),
    },
  };
}

/** Applies approved Creative Memory identity to the brand kit used by video/storyboard rendering. */
export function applyMemoryStyleToBrand(brand: BrandKit, references: PipelineReference[]): BrandKit {
  const memoryStyle = memoryStyleGuidance(references);
  return {
    ...brand,
    ...(memoryStyle.brandName ? { name: memoryStyle.brandName } : {}),
    palette: { ...brand.palette, ...memoryStyle.palette },
    fonts: {
      ...brand.fonts,
      ...(memoryStyle.headingFont ? { heading: memoryStyle.headingFont } : {}),
      ...(memoryStyle.bodyFont ? { body: memoryStyle.bodyFont } : {}),
    },
  };
}

export function composePipelineDocument(input: ComposePipelineInput): StudioDocument {
  const { brief, brand, width, height } = input;
  const memoryStyle = memoryStyleGuidance(input.references);
  const palette = { ...(input.plan.color?.palette ?? brand.palette), ...memoryStyle.palette };
  const bg = palette.background || "#0B101C";
  const surface = palette.surface || "#141D2D";
  const primary = palette.primary || "#5C94F2";
  const accent = palette.accent || "#F5B84B";
  const headingFont = memoryStyle.headingFont || input.plan.typography?.headingFont || brand.fonts.heading || "Poppins";
  const bodyFont = memoryStyle.bodyFont || input.plan.typography?.bodyFont || brand.fonts.body || "Inter";
  const refined = Boolean(input.feedback && !input.feedback.passed);
  const forbiddenTerms = (brief.forbiddenText ?? []).filter(Boolean);
  const stripForbidden = (value: string): string => {
    let output = value;
    for (const term of forbiddenTerms) {
      if (!term) continue;
      output = output.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "").replace(/\s{2,}/g, " ").trim();
    }
    return output;
  };
  const portrait = height > width;
  const margin = Math.round(Math.min(width, height) * (portrait ? 0.075 : 0.065));
  const textColor = pickReadableText(bg, palette.text || "#F4F7FC");
  const mutedColor = pickReadableText(bg, palette.muted || "#A9B6CA");
  const headlineRaw = stripForbidden(truncateCopy(brief.headline || brief.product || brand.name || "Sua marca", refined && input.feedback?.criticalFailures.some((f) => /texto|tipograf|legib|overflow/i.test(f.message)) ? 68 : 110));
  const bodyRaw = stripForbidden(brief.body
    ? truncateCopy(brief.body, refined ? 150 : 220)
    : brief.offer
      ? truncateCopy(`Oferta especial: ${brief.offer}`, 140)
      : brief.audience
        ? truncateCopy(`Feito para ${brief.audience}.`, 120)
        : "");
  const ctaText = stripForbidden(truncateCopy(brief.callToAction || "Saiba mais", 30));
  const productPanel = !input.generatedAsset && input.references.some((ref) => ref.role === "product-photo");
  const productRef = input.references.find((ref) => ref.role === "product-photo" && (ref.assetId || ref.filePath)) ?? null;
  const productPanelW = Math.round(width * (portrait ? 0.78 : 0.46));
  const productPanelH = Math.round(height * (portrait ? 0.42 : 0.58));
  const productPanelX = portrait ? Math.round((width - productPanelW) / 2) : width - productPanelW - margin;
  const productPanelY = portrait ? Math.round(height * 0.46) : Math.round(height * 0.2);
  const logoRef = input.references.find((ref) => ref.role === "logo" && (ref.assetId || ref.filePath))
    ?? (brand.logos.find((logo) => logo.role === "primary" || logo.role === "symbol") ?? brand.logos[0] ?? null);
  const logoSource = logoRef && "filePath" in logoRef && (logoRef as { filePath?: string }).filePath
    ? { filePath: (logoRef as { filePath: string }).filePath }
    : logoRef && "assetId" in logoRef && (logoRef as { assetId?: string }).assetId
      ? { assetId: (logoRef as { assetId: string }).assetId }
      : null;

  const layers: StudioLayer[] = [];
  layers.push({
    id: "background",
    name: "Fundo",
    type: "rect",
    x: 0,
    y: 0,
    width,
    height,
    fill: `linear-gradient(155deg, ${bg} 0%, ${surface} 58%, ${primary}22 100%)`,
  });

  // Image/visual area.
  const hasGenerated = Boolean(input.generatedAsset && (input.generatedAsset.assetId || input.generatedAsset.filePath));
  const visualHeight = hasGenerated ? Math.round(height * (portrait ? 0.58 : 0.62)) : 0;
  if (hasGenerated && input.generatedAsset) {
    const source = input.generatedAsset.assetId
      ? { assetId: input.generatedAsset.assetId, mediaType: "image" as const }
      : { filePath: input.generatedAsset.filePath!, mediaType: "image" as const };
    layers.push({
      id: "hero-visual",
      name: "Visual principal",
      type: "image",
      x: 0,
      y: 0,
      width,
      height: visualHeight,
      source,
      fit: "cover",
      effects: { contrast: 1.04, saturation: 1.03 },
      metadata: { provenance: input.generatedAsset.provenance ?? {}, exactFidelity: false },
    });
    layers.push({
      id: "visual-scrim",
      name: "Sobreposição de legibilidade",
      type: "rect",
      x: 0,
      y: Math.round(visualHeight * 0.42),
      width,
      height: Math.round(visualHeight * 0.58),
      fill: "linear-gradient(180deg, rgba(4,8,18,0) 0%, rgba(4,8,18,0.72) 62%, rgba(4,8,18,0.92) 100%)",
    });
    if (productRef) {
      // Preserve the real product/package photo deterministically over the AI scene.
      const cardW = Math.round(width * (portrait ? 0.4 : 0.26));
      const cardH = Math.round(cardW * 0.9);
      const cardX = width - margin - cardW;
      const cardY = Math.max(margin + Math.round(height * 0.09), Math.round(visualHeight * 0.08));
      layers.push({
        id: "product-card-overlay",
        name: "Produto original sobre cena gerada (fidelidade)",
        type: "rect",
        x: cardX - 10,
        y: cardY - 10,
        width: cardW + 20,
        height: cardH + 20,
        radius: 24,
        fill: `${surface}E6`,
        effects: { shadow: { color: "rgba(0,0,0,0.45)", blur: 32, offsetX: 0, offsetY: 14 } },
      });
      layers.push({
        id: "product-photo-overlay",
        name: "Foto original do produto (fidelidade)",
        type: "image",
        x: cardX,
        y: cardY,
        width: cardW,
        height: cardH,
        radius: 16,
        source: studioSourceForAsset(productRef)!,
        fit: "contain",
        metadata: { exactFidelity: true, assetId: productRef.assetId ?? null, referenceName: productRef.name },
      });
    }
  } else if (productPanel && productRef) {
    layers.push({
      id: "product-card",
      name: "Card do produto",
      type: "rect",
      x: productPanelX - 18,
      y: productPanelY - 18,
      width: productPanelW + 36,
      height: productPanelH + 36,
      radius: 32,
      fill: surface,
      stroke: `${primary}55`,
      strokeWidth: 2,
      effects: { shadow: { color: "rgba(0,0,0,0.45)", blur: 40, offsetX: 0, offsetY: 18 } },
    });
    layers.push({
      id: "product-photo",
      name: "Foto original do produto (fidelidade)",
      type: "image",
      x: productPanelX,
      y: productPanelY,
      width: productPanelW,
      height: productPanelH,
      radius: 22,
      source: studioSourceForAsset(productRef)!,
      fit: "contain",
      metadata: { exactFidelity: true, assetId: productRef.assetId ?? null, referenceName: productRef.name },
    });
  } else {
    // Typographic composition with geometric accents.
    const orbSize = Math.round(width * 0.46);
    layers.push({
      id: "accent-orb",
      name: "Forma decorativa",
      type: "ellipse",
      x: width - orbSize,
      y: 0,
      width: orbSize,
      height: orbSize,
      fill: `radial-gradient(${primary}55 0%, ${primary}00 70%)`,
      opacity: 0.9,
    });
    layers.push({
      id: "accent-stripe",
      name: "Faixa de acento",
      type: "rect",
      x: margin,
      y: margin + 8,
      width: Math.round(width * 0.16),
      height: Math.max(8, Math.round(height * 0.012)),
      radius: 6,
      fill: accent,
    });
  }

  // Logo or brand wordmark (top-left, deterministic).
  const logoHeight = Math.max(44, Math.round(height * 0.06));
  if (logoSource) {
    layers.push({
      id: "brand-logo",
      name: "Logo da marca",
      type: "image",
      x: margin,
      y: margin,
      width: Math.round(logoHeight * 3.4),
      height: logoHeight,
      source: logoSource,
      fit: "contain",
      metadata: { exactFidelity: true },
    });
  } else {
    layers.push({
      id: "brand-wordmark",
      name: "Marca",
      type: "text",
      x: margin,
      y: margin,
      width: Math.round(width * 0.5),
      height: logoHeight,
      text: brand.name || "SquadIA",
      fontFamily: headingFont,
      fontSize: Math.max(26, Math.round(logoHeight * 0.62)),
      fontWeight: 700,
      color: textColor,
      align: "left",
      verticalAlign: "middle",
    });
  }

  // Text block.
  const visualBottom = hasGenerated ? visualHeight : 0;
  const textAreaTop = hasGenerated ? Math.round(visualBottom * 0.52) : margin + logoHeight + Math.round(height * (portrait ? 0.1 : 0.12));
  const textAreaLeft = margin;
  // Keep a real gap between copy and the product panel so text never overlaps the product photo.
  const productTextWidth = Math.max(160, productPanelX - 18 - Math.round(margin * 0.6) - margin);
  const textAreaWidth = hasGenerated
    ? width - margin * 2
    : productPanel
      ? (portrait ? width - margin * 2 : productTextWidth)
      : Math.round(width * 0.84);
  const headlineBox = fitHeadline(headlineRaw, Math.min(textAreaWidth, width), portrait ? 0.2 : 0.26);
  if (!hasGenerated && productPanel && !portrait) {
    // Narrow product column: keep display hierarchy (headline larger than body) and at most 2 lines.
    const narrowMin = Math.max(26, Math.round(textAreaWidth / 14));
    let chosen = narrowMin;
    for (let candidate = Math.min(46, Math.round(textAreaWidth / 8)); candidate >= narrowMin; candidate -= 1) {
      if (estimateWrappedLines(headlineRaw, textAreaWidth, candidate) <= 2) {
        chosen = candidate;
        break;
      }
    }
    headlineBox.fontSize = chosen;
    headlineBox.lines = Math.max(1, Math.min(4, estimateWrappedLines(headlineRaw, textAreaWidth, chosen)));
  }
  const headlineY = hasGenerated
    ? Math.min(Math.round(height * 0.64), Math.max(textAreaTop, height - margin - Math.round(fitHeadline(headlineRaw, Math.min(textAreaWidth, width), portrait ? 0.2 : 0.26).fontSize * 1.46) - Math.round(height * 0.22)))
    : textAreaTop;
  const maxHeadlineFont = Math.max(12, Math.floor((height - margin - headlineY) / Math.max(1, headlineBox.lines * 1.16 + 0.3)));
  const headlineFontSize = Math.min(headlineBox.fontSize * (refined ? 1.06 : 1), maxHeadlineFont);
  const headlineHeight = Math.round(headlineFontSize * 1.16 * headlineBox.lines + headlineFontSize * 0.3);
  const headlineColor = hasGenerated ? "#FFFFFF" : textColor;
  layers.push({
    id: "headline",
    name: "Título",
    type: "text",
    x: textAreaLeft,
    y: headlineY,
    width: textAreaWidth,
    height: headlineHeight,
    text: input.plan.typography?.headingCase === "uppercase" ? headlineRaw.toUpperCase() : headlineRaw,
    fontFamily: headingFont,
    fontSize: Math.round(headlineFontSize),
    fontWeight: Math.max(600, input.plan.typography?.headingWeight ?? 700),
    color: headlineColor,
    align: input.plan.composition?.alignment === "center" && !hasGenerated && !productPanel ? "center" : "left",
    verticalAlign: "top",
    lineHeight: 1.12,
    maxLines: 4,
    effects: hasGenerated
      ? { shadow: { color: "rgba(0,0,0,0.55)", blur: 18, offsetX: 0, offsetY: 6 } }
      : undefined,
  });

  const ctaFontSize = Math.max(16, Math.round(Math.min(width, height) * 0.032));
  const ctaHeight = Math.max(26, Math.round(ctaFontSize * 2.2));
  const layoutGap = Math.round(height * 0.018);
  const ctaReserve = ctaHeight + layoutGap;
  let cursorY = headlineY + headlineHeight + layoutGap;
  let renderedBodyText = bodyRaw;
  if (bodyRaw) {
    const narrowProductColumn = !hasGenerated && productPanel && !portrait;
    const baseBodySize = Math.round(Math.min(width, height) * 0.031);
    const bodySize = Math.max(14, Math.round(baseBodySize * (narrowProductColumn ? 0.85 : 1)) + (refined ? (narrowProductColumn ? 1 : 2) : 0));
    const availableForBody = height - margin - ctaReserve - cursorY;
    const estimatedLines = Math.min(4, Math.ceil(bodyRaw.length / Math.max(18, Math.floor(textAreaWidth / (bodySize * 0.52)))));
    if (availableForBody >= bodySize * 1.36 + 8) {
      const bodyLines = Math.max(1, Math.min(estimatedLines, Math.floor((availableForBody - 8) / (bodySize * 1.36))));
      const bodyHeight = Math.round(bodySize * 1.36 * bodyLines + 8);
      layers.push({
        id: "body",
        name: "Texto de apoio",
        type: "text",
        x: textAreaLeft,
        y: cursorY,
        width: textAreaWidth,
        height: bodyHeight,
        text: bodyRaw,
        fontFamily: bodyFont,
        fontSize: bodySize,
        fontWeight: 400,
        color: hasGenerated ? "#E9EEF8" : mutedColor,
        align: input.plan.composition?.alignment === "center" && !hasGenerated && !productPanel ? "center" : "left",
        verticalAlign: "top",
        lineHeight: 1.32,
        maxLines: bodyLines,
        effects: hasGenerated ? { shadow: { color: "rgba(0,0,0,0.5)", blur: 10, offsetX: 0, offsetY: 3 } } : undefined,
      });
      cursorY += bodyHeight + Math.round(height * 0.024);
    } else {
      // Not enough vertical room (small formats): omit supporting copy instead of overflowing.
      renderedBodyText = "";
    }
  }
  if (cursorY + ctaHeight > height - margin) {
    cursorY = Math.max(headlineY + headlineHeight + Math.round(layoutGap / 2), height - margin - ctaHeight);
  }

  // CTA pill.
  const ctaWidth = Math.min(
    textAreaWidth,
    Math.max(Math.round(ctaHeight * 4.6), Math.round(ctaText.length * ctaFontSize * 0.58 + ctaFontSize * 2.2)),
  );
  const ctaFill = pickReadableText(primary, accent) === accent ? accent : primary;
  const ctaTextColor = pickReadableText(ctaFill, "#071021");
  layers.push({
    id: "cta-pill",
    name: "Botão CTA",
    type: "rect",
    x: textAreaLeft,
    y: cursorY,
    width: ctaWidth,
    height: ctaHeight,
    radius: Math.round(ctaHeight / 2),
    fill: ctaFill,
    effects: { shadow: { color: "rgba(0,0,0,0.35)", blur: 20, offsetX: 0, offsetY: 10 } },
  });
  layers.push({
    id: "cta-text",
    name: "Texto do CTA",
    type: "text",
    x: textAreaLeft,
    y: cursorY,
    width: ctaWidth,
    height: ctaHeight,
    text: ctaText,
    fontFamily: headingFont,
    fontSize: ctaFontSize,
    fontWeight: 700,
    color: ctaTextColor,
    align: "center",
    verticalAlign: "middle",
    maxLines: 1,
  });

  // Mandatory texts / refinement feedback: deterministic editable text layers.
  const missingFromFeedback = (input.feedback?.criticalFailures ?? [])
    .map((failure) => /Texto obrigatório ausente:\s*"([^"]+)"/i.exec(failure.message)?.[1])
    .filter((value): value is string => Boolean(value));
  const composedCopyLower = `${headlineRaw} ${renderedBodyText} ${ctaText} ${brief.offer ?? ""}`.toLowerCase();
  const extraTexts = [...new Set([...(brief.mandatoryText ?? []), ...missingFromFeedback].map((text) => text.trim()).filter((text) => text && !composedCopyLower.includes(text.toLowerCase())))].slice(0, 4);
  let footerY = cursorY + ctaHeight + Math.round(height * 0.028);
  const footerFont = Math.max(14, Math.round(Math.min(width, height) * 0.024));
  for (const [index, text] of extraTexts.entries()) {
    const lines = Math.max(1, Math.min(2, Math.ceil(text.length / Math.max(20, Math.floor(textAreaWidth / (footerFont * 0.52))))));
    const boxHeight = Math.round(lines * footerFont * 1.32 + 8);
    if (footerY + boxHeight > height - margin * 0.8) break;
    layers.push({
      id: `mandatory-text-${index + 1}`,
      name: `Texto obrigatório ${index + 1}`,
      type: "text",
      x: textAreaLeft,
      y: footerY,
      width: textAreaWidth,
      height: boxHeight,
      text,
      fontFamily: bodyFont,
      fontSize: footerFont,
      fontWeight: 600,
      color: hasGenerated ? "#E9EEF8" : textColor,
      align: "left",
      verticalAlign: "top",
      lineHeight: 1.28,
      maxLines: 2,
    });
    footerY += boxHeight + Math.round(height * 0.012);
  }

  // Refinement pass: add controlled visual richness and contrast without
  // compromising legibility or exact-fidelity elements.
  if (refined) {
    const ringSize = Math.round(Math.min(width, height) * 0.22);
    layers.splice(1, 0, {
      id: "refinement-accent-ring",
      name: "Acento de refinamento",
      type: "ellipse",
      x: width - margin - ringSize,
      y: height - margin - ringSize,
      width: ringSize,
      height: ringSize,
      fill: "transparent",
      stroke: accent,
      strokeWidth: Math.max(4, Math.round(Math.min(width, height) * 0.006)),
      opacity: 0.9,
    });
    if (!hasGenerated) {
      layers.splice(2, 0, {
        id: "refinement-glow",
        name: "Brilho de refinamento",
        type: "ellipse",
        x: Math.round(width * 0.58),
        y: Math.round(height * 0.08),
        width: Math.round(width * 0.3),
        height: Math.round(width * 0.3),
        fill: `radial-gradient(${primary}44 0%, ${primary}00 70%)`,
        opacity: 0.85,
      });
    }
  }

  // Offer badge (top-right) when provided.
  if (brief.offer && brief.offer.trim()) {
    const badgeText = stripForbidden(truncateCopy(brief.offer, 40));
    const badgeFont = Math.max(20, Math.round(Math.min(width, height) * 0.025));
    const badgeWidth = Math.min(Math.round(width * 0.46), Math.round(badgeText.length * badgeFont * 0.58 + badgeFont * 2));
    const badgeHeight = Math.round(badgeFont * 2.1);
    layers.push({
      id: "offer-badge",
      name: "Selo de oferta",
      type: "rect",
      x: width - margin - badgeWidth,
      y: margin,
      width: badgeWidth,
      height: badgeHeight,
      radius: Math.round(badgeHeight / 2),
      fill: `${surface}E6`,
      stroke: accent,
      strokeWidth: 2,
    });
    layers.push({
      id: "offer-badge-text",
      name: "Texto do selo",
      type: "text",
      x: width - margin - badgeWidth,
      y: margin,
      width: badgeWidth,
      height: badgeHeight,
      text: badgeText,
      fontFamily: bodyFont,
      fontSize: badgeFont,
      fontWeight: 700,
      color: pickReadableText(surface, textColor),
      align: "center",
      verticalAlign: "middle",
      maxLines: 1,
    });
  }

  const kind = input.kind;
  const durationMs = input.durationMs ?? (kind === "video" ? 5000 : 1000);
  if (kind === "video") {
    // Programmatic motion for AI-created videos: subtle push-in on imagery and
    // choreographed entrance for text/CTA; all deterministic and editable.
    for (const layer of layers) {
      if (!layer.transitionIn) {
        if (layer.id === "headline") layer.transitionIn = { type: "slide-up", durationMs: 500, easing: "ease-out" };
        else if (layer.id === "body") layer.transitionIn = { type: "fade", durationMs: 550, easing: "ease-out" };
        else if (layer.id === "cta-pill" || layer.id === "cta-text") layer.transitionIn = { type: "zoom", durationMs: 450, easing: "ease-out" };
        else if (layer.id === "brand-logo" || layer.id === "brand-wordmark") layer.transitionIn = { type: "fade", durationMs: 400, easing: "ease-out" };
      }
      if (layer.id === "hero-visual" || layer.id === "product-photo" || layer.id === "product-photo-overlay") {
        layer.keyframes = [
          ...(layer.keyframes ?? []),
          { property: "scaleX", timeMs: 0, value: layer.id === "hero-visual" ? 1 : 1, easing: "ease-in-out" },
          { property: "scaleX", timeMs: durationMs, value: layer.id === "hero-visual" ? 1.06 : 1.02, easing: "ease-in-out" },
          { property: "scaleY", timeMs: 0, value: 1, easing: "ease-in-out" },
          { property: "scaleY", timeMs: durationMs, value: layer.id === "hero-visual" ? 1.06 : 1.02, easing: "ease-in-out" },
        ];
      } else if (layer.id === "accent-orb" || layer.id === "refinement-glow") {
        layer.keyframes = [
          ...(layer.keyframes ?? []),
          { property: "rotation", timeMs: 0, value: 0, easing: "linear" },
          { property: "rotation", timeMs: durationMs, value: 25, easing: "linear" },
        ];
      }
    }
  }
  const doc = normalizeStudioDocument({
    name: `${brand.name || "SquadIA"} — ${brief.product || brief.headline || kind}`,
    kind,
    width,
    height,
    fps: input.fps ?? 30,
    durationMs,
    background: bg,
    layers,
    metadata: {
      pipeline: {
        objective: brief.objective,
        product: brief.product ?? null,
        generatedVisual: hasGenerated,
        productPhotoPreserved: Boolean(productPanel),
        references: input.references.map((ref) => ({ id: ref.id, name: ref.name, role: ref.role, approved: ref.approved })),
        attempt: input.attempt,
        refined,
        exactFidelityElements: ["typography", "logo", "cta", "product-photo"],
      },
    },
  });
  return doc;
}

/** Applies text/format edit operations to storyboard scenes, preserving untouched scenes. */
function applyEditOpsToStoryboard(storyboard: VideoStoryboard, operations: CreativeEditOperation[], brief: ProductionBrief): void {
  for (const op of operations) {
    if (op.type === "set_headline" || op.type === "set_text" || op.type === "set_cta" || op.type === "set_body") {
      const text = (op.text ?? "").trim();
      if (!text) continue;
      if (op.type === "set_headline" || op.target === "headline" || op.target === "title") {
        const first = storyboard.scenes[0];
        if (first) { first.title = text.slice(0, 120); first.onScreen.title = text.slice(0, 120); }
        if (op.type === "set_headline" || op.target === "headline") brief.headline = text;
      } else if (op.type === "set_cta" || op.target === "cta") {
        const last = storyboard.scenes[storyboard.scenes.length - 1];
        if (last) { last.onScreen.cta = text.slice(0, 80); }
        brief.callToAction = text;
      } else if (op.type === "set_body" || op.target === "body") {
        const first = storyboard.scenes[0];
        if (first) { first.onScreen.body = text.slice(0, 220); }
        brief.body = text;
      } else {
        const matching = storyboard.scenes.find((scene) => scene.id === op.target || scene.title === op.target) ?? storyboard.scenes[0];
        if (matching) matching.onScreen.subtitle = text.slice(0, 180);
      }
    } else if (op.type === "adapt_format" && op.format) {
      storyboard.width = Math.round(op.format.width);
      storyboard.height = Math.round(op.format.height);
    } else if (op.type === "remove_layer") {
      // Scene-level best effort: remove matching text from scenes.
      for (const scene of storyboard.scenes) {
        if (op.target === "offer-badge") { scene.onScreen.badge = undefined; }
      }
    }
  }
}

function applyNarrationToStoryboard(storyboard: VideoStoryboard, narration: string): void {
  const clean = narration.trim();
  if (!clean) return;
  const parts = clean.split(/(?<=[.!?;:])\s+/).map((entry) => entry.trim()).filter(Boolean);
  if (parts.length === 0) return;
  storyboard.scenes.forEach((scene, index) => {
    if (storyboard.scenes.length === 1) scene.narration = clean;
    else {
      const start = Math.floor((index / storyboard.scenes.length) * parts.length);
      const end = Math.floor(((index + 1) / storyboard.scenes.length) * parts.length);
      const slice = parts.slice(start, Math.max(start + 1, end));
      if (slice.length > 0) scene.narration = slice.join(" ");
    }
  });
}

const ALL_EDIT_OPERATION_TYPES = new Set<CreativeEditOperation["type"]>([
  "set_headline", "set_body", "set_cta", "set_text", "update_layer", "replace_layer_source", "remove_layer",
  "add_layer", "set_background", "set_palette", "adjust_lighting", "regenerate_background", "regenerate_scene",
  "replace_narration", "adapt_format", "apply_style",
]);

function mergePipelineSuggestions(review: PipelineReviewOutcome): string[] {
  const suggestions = [...(review.suggestions ?? [])];
  for (const failure of review.criticalFailures ?? []) {
    if (failure.message) suggestions.push(failure.message);
  }
  return [...new Set(suggestions)].slice(0, 20);
}

export async function executeProductionPipeline(
  runtime: ProductionPipelineRuntime,
  input: {
    runId: string;
    name: string;
    brief: unknown;
    spec: unknown;
    issueId: string | null;
    projectId?: string | null;
    db: CreativeDb;
    editBase?: {
      runId: string | null;
      projectId: string | null;
      artifactId: string | null;
      version: number | null;
      document: StudioDocument;
      brief: Record<string, unknown>;
      spec: Record<string, unknown>;
    } | null;
  },
): Promise<ProductionPipelineResult> {
  const db = input.db;
  let brief = normalizeProductionBrief(input.brief);
  const spec = normalizeProductionSpec(input.spec);
  const startedAt = nowIso();
  const deadlineMs = Date.now() + (spec.timeoutMs ?? 600_000);
  const steps: ProductionStepRow[] = [];
  const visualReviews: JsonObject[] = [];

  const existing = await db.getProductionRun(input.runId);
  const maxCost = spec.maxCostCents ?? runtime.config.maxCostCentsPerJob ?? 0;
  let run: ProductionRunRow = existing ?? {
    id: input.runId,
    companyId: runtime.companyId,
    clientId: spec.clientId ?? null,
    campaignId: spec.campaignId ?? null,
    issueId: input.issueId,
    projectId: input.projectId ?? null,
    name: input.name,
    brief: brief as unknown as JsonObject,
    spec: spec as unknown as JsonObject,
    status: "queued",
    currentStage: null,
    attempts: 0,
    maxAttempts: spec.maxAttempts ?? 3,
    costCents: 0,
    maxCostCents: maxCost,
    deadlineAt: new Date(deadlineMs).toISOString(),
    result: null,
    createdAt: startedAt,
    updatedAt: startedAt,
    startedAt: null,
    finishedAt: null,
  };
  if (!existing) await db.insertProductionRun(run);
  await db.updateProductionRun(run.id, {
    status: "running",
    startedAt: startedAt,
    updatedAt: startedAt,
    currentStage: "briefing",
    deadlineAt: new Date(deadlineMs).toISOString(),
    maxCostCents: maxCost,
  });
  run = { ...run, status: "running", startedAt, deadlineAt: new Date(deadlineMs).toISOString(), maxCostCents: maxCost };

  const recordStage = async (stage: PipelineStage, attempt: number, status: ProductionStepRow["status"], details: JsonObject = {}, score: number | null = null, stageStartedAt?: string) => {
    const row: ProductionStepRow = {
      id: newId(),
      runId: run.id,
      companyId: runtime.companyId,
      stage,
      attempt,
      status,
      score,
      details,
      startedAt: stageStartedAt ?? nowIso(),
      finishedAt: nowIso(),
    };
    steps.push(row);
    try {
      await db.insertProductionStep(row);
    } catch (err) {
      await runtime.log?.("warn", `Falha ao registrar etapa ${stage}: ${errorMessageOf(err)}`);
    }
    await db.updateProductionRun(run.id, { currentStage: stage, updatedAt: nowIso() });
  };

  const finish = async (status: ProductionRunRow["status"], result: JsonObject): Promise<ProductionPipelineResult> => {
    const finishedAt = nowIso();
    const usedCost = await runtime.usedCostCents().catch(() => 0);
    await db.updateProductionRun(run.id, {
      status,
      result,
      costCents: usedCost,
      finishedAt,
      updatedAt: finishedAt,
    });
    run = { ...run, status, result, costCents: usedCost, finishedAt, updatedAt: finishedAt };
    const summary: JsonObject = {
      runId: run.id,
      status,
      completedStages: steps.filter((step) => step.status === "succeeded").map((step) => step.stage),
      attempts: run.attempts,
      maxAttempts: run.maxAttempts,
      costCents: usedCost,
      maxCostCents: run.maxCostCents,
      issueId: run.issueId,
      projectId: run.projectId,
      outcome: result.outcome ?? null,
    };
    return { run, steps, delivered: (result.delivered as JsonObject | undefined) ?? null, studioProjectId: (result.studioProjectId as string | undefined) ?? run.projectId ?? null, visualReviews, summary };
  };

  const fail = async (code: string, message: string, extra: JsonObject = {}) => finish("failed", { outcome: "failed", code, message, ...extra });

  // 1. Briefing -------------------------------------------------------------
  const briefingStarted = nowIso();
  if (!brief.objective) {
    await recordStage("briefing", 1, "failed", { error: "objective_required" }, null, briefingStarted);
    return fail("brief_missing_objective", "Briefing obrigatório: informe objective (e de preferência product/headline).");
  }
  let expectedText = buildExpectedText(brief);
  const forbiddenText = brief.forbiddenText ?? [];
  await recordStage("briefing", 1, "succeeded", {
    objective: brief.objective,
    product: brief.product ?? null,
    channel: brief.channel ?? null,
    expectedText,
    forbiddenText,
    mandatoryElements: brief.mandatoryElements ?? [],
    forbiddenElements: brief.forbiddenElements ?? [],
    requiresPhotorealism: brief.requiresPhotorealism === true,
    threshold: spec.threshold,
  }, null, briefingStarted);

  // Optional audiovisual reference knowledge (ReaVideo) orientation ---------
  let referenceAnalysisId: string | null = null;
  let referenceGuidance: ReferenceVideoGuidance | null = null;
  if (spec.referenceAnalysisId) {
    const analysisRow = await db.getVideoAnalysis(spec.referenceAnalysisId).catch(() => null);
    if (!analysisRow || analysisRow.companyId !== runtime.companyId) {
      return fail("reference_analysis_not_found", `Análise audiovisual de referência não encontrada nesta empresa: ${spec.referenceAnalysisId}`);
    }
    if (analysisRow.clientId && analysisRow.clientId !== (spec.clientId ?? null)) {
      return fail("reference_cross_client_forbidden", "A análise audiovisual de referência pertence a outro cliente e não pode orientar esta produção.", { analysisId: analysisRow.id, analysisClientId: analysisRow.clientId });
    }
    if (analysisRow.campaignId && analysisRow.campaignId !== (spec.campaignId ?? null)) {
      return fail("reference_cross_campaign_forbidden", "A análise audiovisual de referência pertence a outra campanha e não pode orientar esta produção.", { analysisId: analysisRow.id, analysisCampaignId: analysisRow.campaignId });
    }
    if (analysisRow.status !== "succeeded" || Object.keys(analysisRow.knowledge).length === 0) {
      return fail("reference_analysis_not_ready", `A análise audiovisual de referência ainda não está concluída (status ${analysisRow.status}).`);
    }
    referenceAnalysisId = analysisRow.id;
    referenceGuidance = buildReferenceGuidance(analysisRow.knowledge as unknown as ReaVideoKnowledge, brief.objective) as unknown as ReferenceVideoGuidance;
  }

  // 2. Art direction --------------------------------------------------------
  const adStarted = nowIso();
  let plan: ArtDirectionPlan;
  let artDirectionRowId: string | null = null;
  try {
    const resolvedAd = await runtime.resolveArtDirection({ brief, segment: brief.segment, format: brief.format });
    plan = resolvedAd.plan;
    artDirectionRowId = resolvedAd.rowId;
    await recordStage("art_direction", 1, "succeeded", {
      artDirectionId: artDirectionRowId,
      name: plan.name,
      conceptName: plan.conceptName,
      layoutStyle: plan.composition.layoutStyle,
      segment: plan.segment,
      summary: resolvedAd.summary,
    }, null, adStarted);
  } catch (err) {
    await recordStage("art_direction", 1, "failed", { error: errorMessageOf(err) }, null, adStarted);
    return fail("art_direction_failed", `Falha na direção de arte: ${errorMessageOf(err)}`);
  }

  // 3. Reference selection --------------------------------------------------
  const refStarted = nowIso();
  let references: PipelineReference[] = [];
  try {
    references = await runtime.selectReferences({ brief, plan, limit: 12 });
    const approvedCount = references.filter((ref) => ref.approved).length;
    await recordStage("reference_selection", 1, references.length > 0 ? "succeeded" : "skipped", {
      selected: references.map((ref) => ({ id: ref.id, name: ref.name, role: ref.role, approved: ref.approved })),
      approvedCount,
      hasProductPhoto: references.some((ref) => ref.role === "product-photo"),
      hasLogo: references.some((ref) => ref.role === "logo"),
      note: references.length === 0 ? "Nenhum ativo aprovado encontrado na biblioteca; composição usará brand kit e tipografia." : null,
    }, null, refStarted);
  } catch (err) {
    await runtime.log?.("warn", `Seleção de referências falhou: ${errorMessageOf(err)}`);
    await recordStage("reference_selection", 1, "failed", { error: errorMessageOf(err) }, null, refStarted);
    references = [];
  }

  // Creative Memory identity (palette/fonts/brand name) overrides the generic art direction for this client/campaign.
  plan = applyMemoryStyleToPlan(plan, references);
  const effectiveBrand = applyMemoryStyleToBrand(runtime.brand, references);

  // 4. Creative orchestration (concept, copy, storyboard, engine/task plan) --
  const orchestrationStarted = nowIso();
  let orchestrationPlan: CreativeOrchestrationPlan | null = null;
  const memoryTokens = [...new Set(references.flatMap((ref) => ref.promptTokens ?? []))];
  const referenceAssetIds = [...new Set(references.flatMap((ref) => [ref.assetId, ...(ref.referenceAssetIds ?? [])].filter((value): value is string => Boolean(value))))];
  try {
    if (runtime.buildOrchestrationPlan) {
      orchestrationPlan = await runtime.buildOrchestrationPlan({ brief, spec, plan, references, referenceVideo: referenceGuidance });
    } else {
      orchestrationPlan = await orchestrateCreativePlan({
        companyId: runtime.companyId,
        brief: brief as never,
        spec: spec as never,
        brand: effectiveBrand,
        artDirection: plan,
        referenceVideo: referenceGuidance,
        capabilities: {
          hardware: { tier: "standard", gpuDetected: false, summary: "Runtime injetado" },
          engines: {
            studio: true,
            ffmpeg: Boolean(runtime.renderVideo),
            blender: false,
            comfyui: false,
            piper: Boolean(runtime.generateNarration),
            whisper: false,
          },
          providers: [],
          externalProvidersEnabled: runtime.config.externalProvidersEnabled === true,
          allowPaidProviders: runtime.config.allowPaidProviders === true,
          textProviders: [],
        },
        memory: {
          styleTokens: memoryTokens,
          negativeTokens: [],
          referenceAssetIds,
          items: references.filter((ref) => ref.memoryId).map((ref) => ({
            id: ref.memoryId,
            kind: ref.memoryKind ?? ref.kind,
            name: ref.name,
            assetId: ref.assetId ?? null,
            promptTokens: ref.promptTokens ?? [],
          })),
        },
      });
    }
    await recordStage("orchestration", 1, "succeeded", {
      planId: orchestrationPlan.id,
      planning: orchestrationPlan.planning,
      format: orchestrationPlan.format,
      quality: orchestrationPlan.quality,
      concept: {
        name: orchestrationPlan.concept.name,
        bigIdea: orchestrationPlan.concept.bigIdea,
        narrative: orchestrationPlan.concept.narrative,
        visualStyle: orchestrationPlan.concept.visualStyle,
        cinematography: orchestrationPlan.concept.cinematography,
      },
      copy: orchestrationPlan.copy,
      video: orchestrationPlan.video ? {
        mode: orchestrationPlan.video.mode,
        requestedMode: orchestrationPlan.video.requestedMode,
        sceneCount: orchestrationPlan.video.scenes.length,
        scenes: orchestrationPlan.video.scenes.map((scene) => ({
          id: scene.id,
          title: scene.title,
          purpose: scene.purpose ?? null,
          durationSeconds: scene.durationSeconds,
          camera: scene.camera ?? null,
          transition: scene.transition,
          motion: scene.motion,
        })),
        audio: orchestrationPlan.video.audio,
        continuity: orchestrationPlan.video.continuity,
      } : null,
      visual: orchestrationPlan.visual ?? null,
      tasks: orchestrationPlan.tasks as unknown as JsonObject[],
      engineBudget: orchestrationPlan.engineBudget,
      reviewCriteria: orchestrationPlan.reviewCriteria,
      risks: orchestrationPlan.risks,
      limitations: orchestrationPlan.limitations,
      memory: { tokens: memoryTokens, referenceAssetIds },
    }, null, orchestrationStarted);
    if (orchestrationPlan.copy.headline && orchestrationPlan.copy.headline.trim()) brief = { ...brief, headline: orchestrationPlan.copy.headline };
    if (orchestrationPlan.copy.body && orchestrationPlan.copy.body.trim()) brief = { ...brief, body: orchestrationPlan.copy.body };
    if (orchestrationPlan.copy.callToAction && orchestrationPlan.copy.callToAction.trim()) brief = { ...brief, callToAction: orchestrationPlan.copy.callToAction };
    expectedText = buildExpectedText(brief);
  } catch (err) {
    await runtime.log?.("warn", `Orquestração criativa falhou; seguindo com pipeline determinístico: ${errorMessageOf(err)}`);
    await recordStage("orchestration", 1, "failed", { error: errorMessageOf(err) }, null, orchestrationStarted);
  }

  // 4b. Incremental edit context (preserve approved untouched layers) ---------
  let editPlan: IncrementalEditPlan | null = null;
  let editLineage: EditLineage | null = null;
  if (spec.editOfRunId && input.editBase) {
    const instruction = spec.editInstruction || brief.objective;
    const baseBrief = normalizeProductionBrief(input.editBase.brief);
    const lineage: EditLineage = {
      baseProjectId: input.editBase.projectId,
      baseRunId: input.editBase.runId,
      baseArtifactId: input.editBase.artifactId,
      baseVersion: input.editBase.version,
      baseDocumentSha256: createHash("sha256").update(JSON.stringify(input.editBase.document)).digest("hex"),
    };
    editLineage = lineage;
    if (spec.editOperations && spec.editOperations.length > 0) {
      const basePlan = planIncrementalEdits({ instruction, document: input.editBase.document, brief: baseBrief, references, lineage });
      const validated = spec.editOperations.filter((op) => ALL_EDIT_OPERATION_TYPES.has(op.type));
      editPlan = {
        ...basePlan,
        operations: validated,
        requiresAssetRegeneration: validated.some((op) => op.type === "regenerate_background" || op.type === "regenerate_scene"),
        regenerateBackground: validated.some((op) => op.type === "regenerate_background"),
        regenerateSceneIds: validated.filter((op) => op.type === "regenerate_scene").map((op) => op.sceneId || "all"),
        ambiguities: [],
        method: "rules",
      };
    } else {
      try {
        editPlan = runtime.resolveEditPlan
          ? await runtime.resolveEditPlan({ instruction, document: input.editBase.document, brief: baseBrief, references, lineage })
          : null;
      } catch (err) {
        await runtime.log?.("warn", `Resolução de edição incremental falhou; usando parser determinístico: ${errorMessageOf(err)}`);
      }
      if (!editPlan) editPlan = planIncrementalEdits({ instruction, document: input.editBase.document, brief: baseBrief, references, lineage });
    }
    brief = {
      ...baseBrief,
      objective: brief.objective || baseBrief.objective,
      product: brief.product ?? baseBrief.product,
      offer: brief.offer ?? baseBrief.offer,
      audience: brief.audience ?? baseBrief.audience,
      script: brief.script ?? baseBrief.script,
      narrationScript: brief.narrationScript ?? baseBrief.narrationScript,
    };
    expectedText = buildExpectedText(brief);
  }

  // 4-8. Generate → compose → render → review → refine loop ------------------
  let feedback: PipelineFeedback | null = null;
  let passed = false;
  let lastReview: PipelineReviewOutcome | null = null;
  let lastFilePath: string | null = null;
  let lastFilename = "";
  let lastContentType = "image/png";
  let lastDocument: StudioDocument | null = null;
  let lastGenerated: PipelineGeneratedAsset | null = null;
  let studioProjectId: string | null = input.projectId ?? input.editBase?.projectId ?? null;
  let stopReason: string | null = null;
  let stopMessage: string | null = null;
  let attemptUsed = 0;
  let videoMode: string | null = orchestrationPlan?.video?.mode ?? null;
  let videoRenderEngine: "studio" | "hyperframes" = orchestrationPlan?.video?.engine === "hyperframes" || spec.renderEngine === "hyperframes" ? "hyperframes" : "studio";
  let storyboard: VideoStoryboard | null = spec.kind === "video" && orchestrationPlan?.video ? scenesToStoryboard(orchestrationPlan) : null;
  if (storyboard) storyboard.subtitles.cues = buildCuesFromScenes(storyboard.scenes);
  let videoClips: Array<{ sceneId: string; filePath: string; durationSeconds: number; transition?: string; transitionSeconds?: number; width?: number; height?: number; fps?: number }> = [];
  let narrationInfo: { filePath: string; filename: string; contentType: string; providerId: string; voiceId?: string | null } | null = null;
  let musicInfo: { filePath: string; filename: string; contentType: string; providerId: string; license?: JsonObject } | null = null;
  let renderedSubtitles: { srt?: string; vtt?: string } = {};
  let sceneAssets: PipelineGeneratedAsset[] = [];
  const planLimitations = new Set<string>(orchestrationPlan?.limitations ?? []);
  let lastEditResultMeta: { changedLayers: string[]; preservedLayers: string[]; lineage: EditLineage | null; warnings: string[] } | null = null;
  let lastVideoRenderMeta: {
    srt?: string;
    vtt?: string;
    mode?: string;
    engine?: string;
    hyperframesProjectId?: string | null;
    previewConsistency?: JsonObject | null;
    codec?: JsonObject;
    audioTracks?: JsonObject;
    subtitles?: JsonObject;
    sceneSnapshots?: JsonObject[];
    limitations?: string[];
  } | null = null;
  let finalStoryboardForDelivery: VideoStoryboard | null = null;

  for (let attempt = 1; attempt <= (spec.maxAttempts ?? 3); attempt += 1) {
    if (runtime.signal?.aborted) {
      stopReason = "canceled";
      break;
    }
    if (Date.now() > deadlineMs) {
      stopReason = "deadline_exceeded";
      break;
    }
    attemptUsed = attempt;
    await db.updateProductionRun(run.id, { attempts: attempt, updatedAt: nowIso() });
    run = { ...run, attempts: attempt };
    await runtime.progress?.(Math.round(10 + ((attempt - 1) / (spec.maxAttempts ?? 3)) * 60), `Tentativa ${attempt}: geração de ativos`);

    // Asset generation + composition.
    const genStarted = nowIso();
    const composeStarted = nowIso();
    const width = spec.width ?? (spec.kind === "story" ? 1080 : spec.kind === "banner" ? 1200 : spec.kind === "thumbnail" ? 1280 : spec.kind === "video" ? 1920 : spec.kind === "carousel" ? 1350 : 1080);
    const height = spec.height ?? (spec.kind === "story" ? 1920 : spec.kind === "banner" ? 628 : spec.kind === "thumbnail" || spec.kind === "video" ? 1080 : spec.kind === "carousel" ? 1350 : 1080);
    let generatedAsset: PipelineGeneratedAsset | null = null;
    let document: StudioDocument | null = null;
    const editBase = spec.editOfRunId && input.editBase ? input.editBase : null;
    const useStoryboardVideo = spec.kind === "video" && Boolean(runtime.renderVideo) && Boolean(storyboard);

    if (useStoryboardVideo && storyboard) {
      // ---------------------------------------------------------------------
      // Multi-scene audiovisual path (programmatic storyboard or generative)
      // ---------------------------------------------------------------------
      let projectDocument: StudioDocument | null = null;
      let firstVisual: PipelineGeneratedAsset | null = null;
      const isEditVideo = Boolean(editBase && editPlan);
      if (isEditVideo && editBase && editPlan) {
        const baseStoryboard = asRecord(editBase.document.metadata?.storyboard);
        if (baseStoryboard.schema === "squadia.storyboard.v1") {
          try {
            storyboard = normalizeStoryboard(baseStoryboard);
            storyboard.subtitles.cues = buildCuesFromScenes(storyboard.scenes);
          } catch (err) {
            await runtime.log?.("warn", `Storyboard base inválido para edição incremental; mantendo storyboard do plano: ${errorMessageOf(err)}`);
          }
        }
        videoMode = asString(editBase.document.metadata?.videoMode) || videoMode || "programmatic";
        const metadataOps = editPlan.operations.filter((op) => !["regenerate_scene", "regenerate_background"].includes(op.type));
        const applied = applyIncrementalEdits({
          document: editBase.document,
          brief,
          operations: metadataOps,
          instruction: editPlan.instruction,
          lineage: editLineage ?? undefined,
          attempt,
        });
        projectDocument = applied.document;
        if (applied.brief.headline) brief = { ...brief, headline: String(applied.brief.headline) };
        if (applied.brief.body) brief = { ...brief, body: String(applied.brief.body) };
        if (applied.brief.callToAction) brief = { ...brief, callToAction: String(applied.brief.callToAction) };
        if (storyboard) {
          applyEditOpsToStoryboard(storyboard, metadataOps, brief);
          const narrationText = asString(applied.document.metadata.narrationScript);
          if (narrationText) {
            applyNarrationToStoryboard(storyboard, narrationText);
            narrationInfo = null;
          }
          storyboard.subtitles.cues = buildCuesFromScenes(storyboard.scenes);
        }
        expectedText = buildExpectedText(brief);
        lastEditResultMeta = {
          changedLayers: applied.changedLayers,
          preservedLayers: applied.preservedLayers,
          lineage: editLineage,
          warnings: [...(editPlan.warnings ?? []), ...(editPlan.ambiguities ?? []), ...applied.warnings],
        };
        await recordStage("asset_generation", attempt, "skipped", {
          mode: "incremental_edit_storyboard",
          instruction: editPlan.instruction,
          operations: metadataOps.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null })),
          regenerateSceneIds: editPlan.regenerateSceneIds,
          preservedLayers: applied.preservedLayers,
          changedLayers: applied.changedLayers,
          lineage: editLineage,
        }, null, genStarted);
      }

      const regenIds = new Set<string>((editPlan?.regenerateSceneIds ?? []).map((id) => id || "all"));
      const regenAll = regenIds.has("all") || regenIds.size === 0;
      const scenes = storyboard.scenes;
      const effectiveMode = videoMode ?? "programmatic";

      if (effectiveMode === "generative") {
        if (!runtime.generateSceneClip) {
          const message = "Vídeo generativo solicitado, mas nenhum motor de vídeo generativo está disponível no runtime.";
          await recordStage("asset_generation", attempt, "failed", { code: "generative_provider_unavailable", error: message, mode: "generative_video" }, null, genStarted);
          feedback = {
            attempt,
            score: 0,
            passed: false,
            criticalFailures: [{ code: "generative_provider_unavailable", message }],
            suggestions: ["Configure um provedor de vídeo generativo (Veo, Runway, fal, Replicate ou ComfyUI) e autorize o gasto, ou peça animação programática explicitamente."],
          };
          stopReason = "generative_provider_unavailable";
          stopMessage = message;
          lastReview = { passed: false, score: 0, threshold: spec.threshold ?? 88, criticalFailures: feedback.criticalFailures, suggestions: feedback.suggestions };
          await recordStage("refinement", attempt, "needs_revision", { reason: stopReason, feedback }, 0, nowIso());
          break;
        }
        const videoTask = orchestrationPlan?.tasks.find((task) => task.type === "generate_video");
        const operation = videoTask?.operation ?? "text_to_video";
        const clips: typeof videoClips = [];
        let failure: { code: string; message: string } | null = null;
        for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
          const scene = scenes[sceneIndex]!;
          if (editPlan && !regenAll && !regenIds.has(scene.id)) continue;
          let keyframe: PipelineGeneratedAsset | null = null;
          if (operation === "image_to_video") {
            try {
              const visualOp = orchestrationPlan?.visual?.operation;
              if (visualOp && visualOp !== "local_compose") {
                const stills = await runtime.generateVisual({
                  brief,
                  plan,
                  references,
                  attempt,
                  feedback,
                  providerId: spec.providerId ?? null,
                  spec,
                  operation: visualOp,
                  target: "scene",
                  scene: {
                    id: scene.id,
                    title: scene.title,
                    imagePrompt: scene.imagePrompt,
                    negativePrompt: scene.negativePrompt,
                    narration: scene.narration,
                    shot: scene.shot,
                    camera: scene.camera,
                    lighting: scene.lighting,
                    referenceAssetIds: scene.referenceAssetIds,
                  },
                  orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
                });
                keyframe = stills[0] ?? null;
              }
            } catch (err) {
              await runtime.log?.("warn", `Keyframe da cena ${scene.id} não pôde ser gerado; usando text_to_video/imagem de referência: ${errorMessageOf(err)}`);
            }
          }
          try {
            const clip = await runtime.generateSceneClip({
              brief,
              plan,
              spec,
              scene: {
                id: scene.id,
                title: scene.title,
                imagePrompt: scene.imagePrompt,
                negativePrompt: scene.negativePrompt,
                narration: scene.narration,
                shot: scene.shot,
                camera: scene.camera,
                durationSeconds: scene.durationSeconds,
                referenceAssetIds: scene.referenceAssetIds,
              },
              sceneIndex,
              totalScenes: scenes.length,
              references,
              attempt,
              feedback,
              providerId: spec.providerId ?? null,
              operation,
              keyframeAsset: keyframe,
            });
            if (!clip) throw new CreativeError("provider_unavailable", `Nenhum clipe foi gerado para a cena ${scene.id}.`);
            if (!clip.filePath) throw new CreativeError("provider_invalid_response", `Clipe da cena ${scene.id} sem arquivo local.`);
            if (clip.durationSeconds !== undefined) scene.durationSeconds = clip.durationSeconds;
            clips.push({
              sceneId: scene.id,
              filePath: clip.filePath,
              durationSeconds: clip.durationSeconds ?? scene.durationSeconds,
              transition: scene.transition,
              transitionSeconds: scene.transitionSeconds,
              width: clip.width ?? width,
              height: clip.height ?? height,
              fps: storyboard.fps,
            });
            sceneAssets.push(clip);
            if (sceneIndex === 0 && clip.contentType.startsWith("image/")) firstVisual = clip;
          } catch (err) {
            const code = err instanceof CreativeError ? err.code : "generative_video_failed";
            failure = {
              code: ["external_providers_disabled", "provider_not_configured", "provider_not_found", "provider_capability_unsupported"].includes(code)
                ? "generative_provider_unavailable"
                : code,
              message: errorMessageOf(err),
            };
            break;
          }
        }
        if (failure) {
          await recordStage("asset_generation", attempt, "failed", { ...failure, mode: "generative_video", storyboard: storyboardSummary(storyboard) }, null, genStarted);
          feedback = {
            attempt,
            score: 0,
            passed: false,
            criticalFailures: [failure],
            suggestions: [
              failure.code === "spend_authorization_required" || failure.code === "spend_limit_exceeded"
                ? "Autorize o gasto e ajuste o orçamento (maxCostCents/authorizeSpend) para o provedor de vídeo generativo."
                : "Configure/autorize um provedor de vídeo generativo ou altere o briefing para animação programática.",
            ],
          };
          stopReason = ["spend_authorization_required", "spend_limit_exceeded", "spend_limit_not_configured"].includes(failure.code)
            ? failure.code
            : "generative_provider_unavailable";
          stopMessage = failure.message;
          lastReview = { passed: false, score: 0, threshold: spec.threshold ?? 88, criticalFailures: feedback.criticalFailures, suggestions: feedback.suggestions };
          await recordStage("refinement", attempt, "needs_revision", { reason: stopReason, feedback }, 0, nowIso());
          break;
        }
        videoClips = clips;
        storyboard.durationSeconds = Math.round(scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) * 100) / 100;
        storyboard.subtitles.cues = buildCuesFromScenes(scenes);
        finalStoryboardForDelivery = storyboard;
        await recordStage("asset_generation", attempt, "succeeded", {
          mode: "generative_video",
          operation,
          clipCount: clips.length,
          clips: clips.map((clip) => ({ sceneId: clip.sceneId, durationSeconds: clip.durationSeconds })),
          assets: sceneAssets.map((asset) => ({ sceneId: asset.sceneId ?? null, assetId: asset.assetId ?? null, providerId: asset.providerId ?? null, operation: asset.operation ?? null, provenance: asset.provenance ?? {} })),
          referencesUsed: references.length,
          referenceAssetIds,
          memoryTokens,
          continuity: orchestrationPlan?.video?.continuity ?? null,
          feedbackApplied: feedback ? { previousScore: feedback.score, issues: feedback.suggestions.slice(0, 6) } : null,
        }, null, genStarted);
      } else {
        // Programmatic storyboard: scene stills when provider allowed, otherwise local scene-graph composition.
        const plannedOpRaw = orchestrationPlan?.visual?.operation;
        const operation = plannedOpRaw && plannedOpRaw !== "local_compose" ? plannedOpRaw : null;
        const generatedScenes: PipelineGeneratedAsset[] = [];
        if (operation) {
          for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
            const scene = scenes[sceneIndex]!;
            if (editPlan && !regenAll && !regenIds.has(scene.id)) continue;
            const remaining = await runtime.remainingCostCents(run).catch(() => maxCost);
            if (maxCost > 0 && remaining <= 0) {
              stopReason = "budget_exhausted";
              stopMessage = "Orçamento por job esgotado durante a geração das cenas.";
              break;
            }
            try {
              const stills = await runtime.generateVisual({
                brief,
                plan,
                references,
                attempt,
                feedback,
                providerId: spec.providerId ?? null,
                spec,
                operation,
                target: "scene",
                scene: {
                  id: scene.id,
                  title: scene.title,
                  imagePrompt: scene.imagePrompt,
                  negativePrompt: scene.negativePrompt,
                  narration: scene.narration,
                  shot: scene.shot,
                  camera: scene.camera,
                  lighting: scene.lighting,
                  referenceAssetIds: scene.referenceAssetIds,
                },
                orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
              });
              const asset = stills[0] ?? null;
              if (asset) {
                const assetWithScene: PipelineGeneratedAsset = { ...asset, sceneId: scene.id };
                scene.backgroundImage = asset.assetId ? { assetId: asset.assetId } : asset.filePath ? { filePath: asset.filePath } : undefined;
                generatedScenes.push(assetWithScene);
                sceneAssets.push(assetWithScene);
                if (sceneIndex === 0) firstVisual = asset;
              }
            } catch (err) {
              const code = err instanceof CreativeError ? err.code : "scene_generation_failed";
              planLimitations.add(`Cena ${scene.id}: geração externa indisponível (${errorMessageOf(err).slice(0, 160)}); usada composição local da cena.`);
              if (spec.allowLocalFallback === false) {
                await recordStage("asset_generation", attempt, "failed", { code, error: errorMessageOf(err), sceneId: scene.id }, null, genStarted);
                return fail(code, errorMessageOf(err), { stage: "asset_generation", attempt });
              }
            }
          }
        }
        if (stopReason === "budget_exhausted") {
          await recordStage("asset_generation", attempt, "skipped", { reason: "budget_exhausted", generatedScenes: generatedScenes.length }, null, genStarted);
          break;
        }
        if (editPlan && regenIds.size > 0) {
          // Local regeneration of selected scenes without external provider: vary motion/transition deterministically.
          for (const scene of scenes) {
            if (regenAll || regenIds.has(scene.id)) {
              if (!generatedScenes.some((asset) => asset.sceneId === scene.id)) {
                const motionCycle: StoryboardScene["motion"][] = ["fade", "slide-up", "zoom", "slide-left"];
                const currentIndex = motionCycle.indexOf(scene.motion);
                scene.motion = motionCycle[(currentIndex + 1) % motionCycle.length] ?? "fade";
                scene.transition = scene.transition === "fade" ? "slide-left" : "fade";
                planLimitations.add(`Cena ${scene.id} regenerada localmente (variação de motion/transição) sem provedor de imagem; para nova composição visual conecte um provedor de imagem.`);
              }
            }
          }
        }
        finalStoryboardForDelivery = storyboard;
        if (!editPlan || generatedScenes.length > 0) {
          await recordStage("asset_generation", attempt, generatedScenes.length > 0 ? "succeeded" : "skipped", {
            mode: generatedScenes.length > 0 ? "provider_scene_stills" : "local_deterministic_scenes",
            operation: operation ?? "local_compose",
            sceneCount: scenes.length,
            generatedScenes: generatedScenes.map((asset) => ({
              sceneId: asset.sceneId ?? null,
              assetId: asset.assetId ?? null,
              providerId: asset.providerId ?? null,
              operation: asset.operation ?? null,
              provenance: asset.provenance ?? {},
            })),
            referencesUsed: references.length,
            referenceAssetIds,
            memoryTokens,
            feedbackApplied: feedback ? { previousScore: feedback.score, issues: feedback.suggestions.slice(0, 6) } : null,
            note: generatedScenes.length > 0
              ? "Stills de cena gerados por provedor e usados como fundo; texto/logo/CTA permanecem em camadas determinísticas."
              : "Vídeo programático: cenas compostas localmente com direção de arte, marca, transições e trilha/legendas (não é vídeo generativo).",
          }, null, genStarted);
        }
      }

      // Narration (Piper/TTS) and original procedural music.
      const narrationEnabled = orchestrationPlan?.video?.audio.narrationEnabled ?? true;
      const narrationText = scenes.map((scene) => scene.narration.trim()).filter(Boolean).join(" ");
      if (!narrationInfo && narrationEnabled && narrationText && runtime.generateNarration) {
        try {
          const generated = await runtime.generateNarration({
            text: narrationText,
            language: orchestrationPlan?.video?.audio.voiceLanguage ?? brief.language ?? "pt-BR",
            attempt,
            spec,
          });
          if (generated) {
            narrationInfo = generated;
            if (generated.limitations?.length) generated.limitations.forEach((limitation) => planLimitations.add(limitation));
          } else {
            planLimitations.add("Narração solicitada, mas nenhum sintetizador TTS local/externo está disponível; material entregue com legendas.");
          }
        } catch (err) {
          planLimitations.add(`Narração indisponível (${errorMessageOf(err).slice(0, 160)}); material entregue com legendas.`);
          await runtime.log?.("warn", `Falha ao sintetizar narração: ${errorMessageOf(err)}`);
        }
      }
      if (!musicInfo && orchestrationPlan?.video?.audio.musicEnabled && runtime.generateMusicBed) {
        try {
          const generated = await runtime.generateMusicBed({
            durationSeconds: storyboard.durationSeconds,
            mood: orchestrationPlan.video.audio.musicMood,
            attempt,
            spec,
          });
          if (generated) musicInfo = generated;
        } catch (err) {
          planLimitations.add(`Trilha original procedural indisponível (${errorMessageOf(err).slice(0, 140)}).`);
          await runtime.log?.("warn", `Falha ao gerar trilha procedural: ${errorMessageOf(err)}`);
        }
      }

      if (!projectDocument) {
        const firstScene = scenes[0];
        const sceneBrief: ProductionBrief = {
          ...brief,
          headline: firstScene?.onScreen.title || brief.headline,
          body: firstScene?.onScreen.body || firstScene?.onScreen.subtitle || brief.body,
          callToAction: firstScene?.onScreen.cta || brief.callToAction,
        };
        projectDocument = composePipelineDocument({
          brief: sceneBrief,
          plan,
          brand: effectiveBrand,
          width,
          height,
          fps: storyboard.fps,
          durationMs: Math.round(storyboard.durationSeconds * 1000),
          kind: "video",
          generatedAsset: firstVisual && firstVisual.contentType.startsWith("image/") ? firstVisual : null,
          references,
          attempt,
          feedback,
        });
      }
      const editableDocument: StudioDocument = {
        ...projectDocument,
        metadata: {
          ...(projectDocument.metadata ?? {}),
          storyboard: storyboard as unknown as JsonObject,
          storyboardSummary: storyboardSummary(storyboard),
          videoMode,
          orchestrationPlanId: orchestrationPlan?.id ?? null,
          sceneAssets: sceneAssets.map((asset) => ({
            sceneId: asset.sceneId ?? null,
            assetId: asset.assetId ?? null,
            providerId: asset.providerId ?? null,
            operation: asset.operation ?? null,
          })),
          narration: narrationInfo ? { providerId: narrationInfo.providerId, filename: narrationInfo.filename, voiceId: narrationInfo.voiceId ?? null } : null,
          music: musicInfo ? { providerId: musicInfo.providerId, filename: musicInfo.filename, license: musicInfo.license ?? null } : null,
          memory: { tokens: memoryTokens, referenceAssetIds },
          ...(editPlan ? {
            incrementalEdit: {
              instruction: editPlan.instruction,
              changedLayers: lastEditResultMeta?.changedLayers ?? [],
              preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
              lineage: editLineage,
            },
          } : {}),
        },
      };
      document = editableDocument;
      let persisted: { projectId: string; version: number } | null = null;
      try {
        persisted = await runtime.persistStudioProject({
          document: editableDocument,
          attempt,
          kind: "video",
          name: editBase ? input.name : `${input.name} — tentativa ${attempt}`,
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          previousProjectId: studioProjectId,
        });
        studioProjectId = persisted.projectId;
        await db.updateProductionRun(run.id, { projectId: studioProjectId, updatedAt: nowIso() });
        run = { ...run, projectId: studioProjectId };
      } catch (err) {
        await runtime.log?.("warn", `Não foi possível persistir projeto do estúdio: ${errorMessageOf(err)}`);
      }
      await recordStage("composition", attempt, "succeeded", {
        projectId: studioProjectId,
        version: persisted?.version ?? null,
        ...studioDocumentSummary(editableDocument),
        layers: editableDocument.layers.map((layer) => ({ id: layer.id, type: layer.type, name: layer.name })),
        exactFidelityElements: ["typography", "logo", "cta", "product-photo"],
        generatedAssetUsed: Boolean(firstVisual || sceneAssets.length > 0),
        videoMode,
        storyboard: storyboardSummary(storyboard),
        sceneAssets: sceneAssets.map((asset) => ({ sceneId: asset.sceneId ?? null, assetId: asset.assetId ?? null, providerId: asset.providerId ?? null, operation: asset.operation ?? null })),
        narration: narrationInfo ? { providerId: narrationInfo.providerId, filename: narrationInfo.filename, voiceId: narrationInfo.voiceId ?? null } : null,
        music: musicInfo ? { providerId: musicInfo.providerId, filename: musicInfo.filename } : null,
        ...(editPlan ? {
          editPlan: {
            instruction: editPlan.instruction,
            method: editPlan.method,
            operations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null })),
            changedLayers: lastEditResultMeta?.changedLayers ?? [],
            preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
            warnings: lastEditResultMeta?.warnings ?? [],
          },
          lineage: editLineage,
        } : {}),
      }, null, composeStarted);
    } else {
      // ---------------------------------------------------------------------
      // Image / legacy single-scene path (+ incremental edit preservation)
      // ---------------------------------------------------------------------
      if (editBase && editPlan) {
        let generatedBackground: PipelineGeneratedAsset | null = null;
        if (editPlan.regenerateBackground) {
          const remaining = await runtime.remainingCostCents(run).catch(() => maxCost);
          if (maxCost > 0 && remaining <= 0) {
            stopReason = "budget_exhausted";
            stopMessage = "Orçamento por job esgotado antes de regenerar o fundo.";
            await recordStage("asset_generation", attempt, "skipped", { reason: "budget_exhausted", remainingCostCents: remaining }, null, genStarted);
            break;
          }
          const plannedOp = orchestrationPlan?.visual?.operation;
          if (plannedOp && plannedOp !== "local_compose") {
            try {
              const generated = await runtime.generateVisual({
                brief,
                plan,
                references,
                attempt,
                feedback,
                providerId: spec.providerId ?? null,
                spec,
                operation: plannedOp,
                target: "background",
                orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
              });
              generatedBackground = generated[0] ?? null;
              if (generatedBackground) generatedAsset = generatedBackground;
            } catch (err) {
              planLimitations.add(`Regeneração de fundo via provedor indisponível (${errorMessageOf(err).slice(0, 160)}); aplicada variação local controlada sem substituir elementos aprovados.`);
            }
          }
        }
        if (stopReason === "budget_exhausted") break;
        const feedbackOps: CreativeEditOperation[] = [];
        if (attempt > 1 && feedback) {
          if (
            feedback.suggestions.some((suggestion) => /contraste|legib|tipograf|fonte|texto/i.test(suggestion))
            || feedback.criticalFailures.some((failure) => /contrast|legib|overflow|overlap|texto/i.test(failure.message))
          ) {
            feedbackOps.push({ type: "apply_style", value: "contrast", instructions: "Refinamento automático por feedback de qualidade" });
          }
        }
        const applied = applyIncrementalEdits({
          document: editBase.document,
          brief,
          operations: [...editPlan.operations, ...feedbackOps],
          instruction: editPlan.instruction,
          lineage: editLineage ?? undefined,
          generatedBackground: generatedBackground ? { assetId: generatedBackground.assetId, filePath: generatedBackground.filePath } : null,
          attempt,
        });
        document = applied.document;
        if (applied.brief.headline) brief = { ...brief, headline: String(applied.brief.headline) };
        if (applied.brief.body) brief = { ...brief, body: String(applied.brief.body) };
        if (applied.brief.callToAction) brief = { ...brief, callToAction: String(applied.brief.callToAction) };
        expectedText = buildExpectedText(brief);
        lastGenerated = generatedBackground;
        lastEditResultMeta = {
          changedLayers: applied.changedLayers,
          preservedLayers: applied.preservedLayers,
          lineage: editLineage,
          warnings: [...(editPlan.warnings ?? []), ...(editPlan.ambiguities ?? []), ...applied.warnings],
        };
        await recordStage("asset_generation", attempt, generatedBackground ? "succeeded" : "skipped", {
          mode: "incremental_edit",
          editInstruction: editPlan.instruction,
          editMethod: editPlan.method,
          editOperations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, assetId: op.assetId ?? null })),
          backgroundGenerated: Boolean(generatedBackground),
          asset: generatedBackground ? { assetId: generatedBackground.assetId ?? null, filename: generatedBackground.filename, contentType: generatedBackground.contentType, providerId: generatedBackground.providerId ?? null, provenance: generatedBackground.provenance ?? {} } : null,
          referencesUsed: references.length,
          preservedLayers: applied.preservedLayers,
          changedLayers: applied.changedLayers,
          lineage: editLineage,
          warnings: lastEditResultMeta.warnings,
        }, null, genStarted);
      } else {
        try {
          const remaining = await runtime.remainingCostCents(run).catch(() => maxCost);
          if (maxCost > 0 && remaining <= 0) {
            stopReason = "budget_exhausted";
            stopMessage = "Orçamento por job esgotado antes da geração de ativos.";
            await recordStage("asset_generation", attempt, "skipped", { reason: "budget_exhausted", remainingCostCents: remaining }, null, genStarted);
            break;
          }
          const plannedOpRaw = orchestrationPlan?.visual?.operation;
          const plannedOp = plannedOpRaw && plannedOpRaw !== "local_compose" ? plannedOpRaw : undefined;
          if (plannedOp) {
            const generated = await runtime.generateVisual({
              brief,
              plan,
              references,
              attempt,
              feedback,
              providerId: spec.providerId ?? null,
              spec,
              operation: plannedOp,
              target: "hero",
              orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
            });
            generatedAsset = generated[0] ?? null;
          } else if (!orchestrationPlan) {
            const generated = await runtime.generateVisual({
              brief,
              plan,
              references,
              attempt,
              feedback,
              providerId: spec.providerId ?? null,
              spec,
            });
            generatedAsset = generated[0] ?? null;
          } else {
            generatedAsset = null;
          }
          lastGenerated = generatedAsset;
          await recordStage("asset_generation", attempt, generatedAsset ? "succeeded" : "skipped", {
            mode: generatedAsset ? "provider_or_library" : "local_deterministic",
            operation: plannedOp ?? "local_compose",
            asset: generatedAsset
              ? {
                  assetId: generatedAsset.assetId ?? null,
                  filename: generatedAsset.filename,
                  contentType: generatedAsset.contentType,
                  providerId: generatedAsset.providerId ?? null,
                  operation: generatedAsset.operation ?? plannedOp ?? null,
                  provenance: generatedAsset.provenance ?? {},
                }
              : null,
            referencesUsed: references.length,
            referenceAssetIds,
            memoryTokens,
            feedbackApplied: feedback ? { previousScore: feedback.score, issues: feedback.suggestions.slice(0, 6) } : null,
            note: generatedAsset
              ? null
              : orchestrationPlan?.visual?.requiresGenerative
                ? "Geração exigida indisponível: composição local usada apenas como fallback explícito; não será aprovada como substituição silenciosa de geração fotorrealista."
                : "Nenhum ativo generativo disponível/autorizado; composição local determinística com brand kit e referências aprovadas.",
          }, null, genStarted);
        } catch (err) {
          const code = err instanceof CreativeError ? err.code : "asset_generation_failed";
          const fallbackCodes = ["spend_authorization_required", "spend_limit_exceeded", "spend_limit_not_configured", "provider_not_configured", "external_providers_disabled", "provider_call_limit_exceeded", "provider_not_found", "provider_secret_required"];
          if (fallbackCodes.includes(code)) {
            if (spec.allowLocalFallback === false) {
              await recordStage("asset_generation", attempt, "failed", { code, error: errorMessageOf(err) }, null, genStarted);
              return fail(code, errorMessageOf(err), { stage: "asset_generation", attempt });
            }
            planLimitations.add(`Geração via provedor indisponível (${code}: ${errorMessageOf(err).slice(0, 160)}); fallback formal para composição local determinística (limitação registrada, não é geração fotorrealista).`);
            await recordStage("asset_generation", attempt, "skipped", { code, reason: errorMessageOf(err), fallback: "local_deterministic", fallbackExplicit: true, requiresGenerative: orchestrationPlan?.visual?.requiresGenerative === true }, null, genStarted);
            generatedAsset = null;
          } else {
            await recordStage("asset_generation", attempt, "failed", { code, error: errorMessageOf(err) }, null, genStarted);
            if (spec.allowLocalFallback === false) {
              return fail(code, errorMessageOf(err), { stage: "asset_generation", attempt });
            }
            planLimitations.add(`Geração de ativo falhou (${errorMessageOf(err).slice(0, 160)}); fallback local determinístico com limitação explícita.`);
            await runtime.log?.("warn", `Geração de ativo falhou (fallback local): ${errorMessageOf(err)}`);
            generatedAsset = null;
          }
        }
      }

      if (!document) {
        const composed = composePipelineDocument({
          brief,
          plan,
          brand: effectiveBrand,
          width,
          height,
          fps: spec.fps,
          durationMs: spec.durationMs,
          kind: spec.kind ?? "image",
          generatedAsset,
          references,
          attempt,
          feedback,
        });
        document = {
          ...composed,
          metadata: {
            ...composed.metadata,
            orchestrationPlanId: orchestrationPlan?.id ?? null,
            memory: { tokens: memoryTokens, referenceAssetIds },
            ...(editPlan ? {
              incrementalEdit: {
                instruction: editPlan.instruction,
                changedLayers: lastEditResultMeta?.changedLayers ?? [],
                preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
                lineage: editLineage,
              },
            } : {}),
          },
        };
      } else {
        document = {
          ...document,
          metadata: {
            ...document.metadata,
            orchestrationPlanId: orchestrationPlan?.id ?? null,
            memory: { tokens: memoryTokens, referenceAssetIds },
            ...(editPlan ? {
              incrementalEdit: {
                instruction: editPlan.instruction,
                changedLayers: lastEditResultMeta?.changedLayers ?? [],
                preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
                lineage: editLineage,
              },
            } : {}),
          },
        };
      }
      let persisted: { projectId: string; version: number } | null = null;
      try {
        persisted = await runtime.persistStudioProject({
          document,
          attempt,
          kind: spec.kind ?? "image",
          name: editBase ? input.name : `${input.name} — tentativa ${attempt}`,
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          previousProjectId: studioProjectId,
        });
        studioProjectId = persisted.projectId;
        await db.updateProductionRun(run.id, { projectId: studioProjectId, updatedAt: nowIso() });
        run = { ...run, projectId: studioProjectId };
      } catch (err) {
        await runtime.log?.("warn", `Não foi possível persistir projeto do estúdio: ${errorMessageOf(err)}`);
      }
      await recordStage("composition", attempt, "succeeded", {
        projectId: studioProjectId,
        version: persisted?.version ?? null,
        ...studioDocumentSummary(document),
        layers: document.layers.map((layer) => ({ id: layer.id, type: layer.type, name: layer.name })),
        exactFidelityElements: ["typography", "logo", "cta", "product-photo"],
        generatedAssetUsed: Boolean(generatedAsset),
        ...(editPlan ? {
          mode: "incremental_edit",
          editPlan: {
            instruction: editPlan.instruction,
            method: editPlan.method,
            operations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, assetId: op.assetId ?? null })),
            changedLayers: lastEditResultMeta?.changedLayers ?? [],
            preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
            warnings: lastEditResultMeta?.warnings ?? [],
          },
          lineage: editLineage,
          preservedLayersCount: lastEditResultMeta?.preservedLayers.length ?? 0,
        } : {}),
      }, null, composeStarted);
    }
    if (!document) {
      await recordStage("composition", attempt, "failed", { error: "composition_empty" }, null, composeStarted);
      return fail("composition_failed", "Não foi possível compor o documento da peça.");
    }
    lastDocument = document;

    // Rendering.
    const renderStarted = nowIso();
    const frameFile = path.join(runtime.workDir, `pipeline-run-${run.id}-attempt-${attempt}.png`);
    const safeSlug = brief.product ? brief.product.toLowerCase().replace(/[^a-z0-9]+/gi, "-").slice(0, 30) : "creative";
    try {
      await runtime.progress?.(Math.round(55 + ((attempt - 1) / (spec.maxAttempts ?? 3)) * 25), `Tentativa ${attempt}: renderização`);
      if (useStoryboardVideo && runtime.renderVideo && storyboard) {
        const renderStoryboard = finalStoryboardForDelivery ?? storyboard;
        const video = await runtime.renderVideo({
          document,
          workDir: runtime.workDir,
          attempt,
          mode: (videoMode as "generative" | "programmatic" | "hybrid") ?? "programmatic",
          renderEngine: videoRenderEngine,
          storyboard: renderStoryboard,
          clips: videoClips,
          narrationPath: narrationInfo?.filePath ?? null,
          musicPath: musicInfo?.filePath ?? null,
          plan,
          brand: effectiveBrand,
          logoImage: (() => {
            const ref = references.find((entry) => entry.role === "logo" && entry.assetId);
            return ref?.assetId ? { assetId: ref.assetId, filename: ref.name } : null;
          })(),
          productImage: (() => {
            const ref = references.find((entry) => entry.role === "product-photo" && entry.assetId);
            return ref?.assetId ? { assetId: ref.assetId, filename: ref.name } : null;
          })(),
          fullDocument: document,
          subtitlesEnabled: orchestrationPlan?.video?.subtitles.enabled !== false,
        });
        if (video.missingAssets.length > 0) {
          await recordStage("rendering", attempt, "failed", { error: "missing_assets", missingAssets: video.missingAssets }, null, renderStarted);
          feedback = { attempt, score: 0, passed: false, criticalFailures: [{ code: "missing_assets", message: `Ativos ausentes na composição: ${video.missingAssets.join(", ")}` }], suggestions: ["Verifique os ativos da biblioteca referenciados na composição."] };
          await recordStage("refinement", attempt, "needs_revision", { reason: "missing_assets", feedback }, 0, nowIso());
          lastReview = { passed: false, score: 0, threshold: spec.threshold ?? 88, criticalFailures: feedback.criticalFailures, suggestions: feedback.suggestions };
          if (attempt >= (spec.maxAttempts ?? 3)) break;
          continue;
        }
        lastFilePath = video.outputPath;
        lastFilename = video.filename;
        lastContentType = video.contentType;
        renderedSubtitles = { srt: video.srt, vtt: video.vtt };
        lastVideoRenderMeta = {
          srt: video.srt,
          vtt: video.vtt,
          mode: video.mode ?? videoMode ?? undefined,
          engine: video.engine ?? videoRenderEngine,
          hyperframesProjectId: video.hyperframesProjectId ?? null,
          previewConsistency: video.previewConsistency ?? null,
          codec: video.codec,
          audioTracks: video.audioTracks,
          subtitles: video.subtitles as JsonObject | undefined,
          sceneSnapshots: video.sceneSnapshots,
          limitations: video.limitations,
        };
        if (video.limitations) video.limitations.forEach((limitation) => planLimitations.add(limitation));
        await recordStage("rendering", attempt, "succeeded", {
          width: video.width,
          height: video.height,
          contentType: video.contentType,
          fps: video.fps,
          durationMs: video.durationMs,
          frames: video.frames,
          byteSize: await (await import("node:fs/promises")).stat(video.outputPath).then((s) => s.size).catch(() => 0),
          missingAssets: video.missingAssets,
          mode: video.mode ?? videoMode ?? "programmatic",
          storyboard: storyboardSummary(renderStoryboard),
          codec: video.codec ?? null,
          audioTracks: video.audioTracks ?? null,
          subtitles: video.subtitles ?? null,
          sceneSnapshots: video.sceneSnapshots ?? null,
        }, null, renderStarted);
      } else if (spec.kind === "video" && runtime.renderVideo) {
        const video = await runtime.renderVideo({
          document,
          workDir: runtime.workDir,
          attempt,
          mode: "programmatic",
          renderEngine: videoRenderEngine,
          storyboard: null,
          clips: [],
          narrationPath: narrationInfo?.filePath ?? null,
          musicPath: musicInfo?.filePath ?? null,
          plan,
          brand: runtime.brand,
          fullDocument: document,
          subtitlesEnabled: false,
        });
        if (video.missingAssets.length > 0) {
          await recordStage("rendering", attempt, "failed", { error: "missing_assets", missingAssets: video.missingAssets }, null, renderStarted);
          feedback = { attempt, score: 0, passed: false, criticalFailures: [{ code: "missing_assets", message: `Ativos ausentes na composição: ${video.missingAssets.join(", ")}` }], suggestions: ["Verifique os ativos da biblioteca referenciados na composição."] };
          await recordStage("refinement", attempt, "needs_revision", { reason: "missing_assets", feedback }, 0, nowIso());
          lastReview = { passed: false, score: 0, threshold: spec.threshold ?? 88, criticalFailures: feedback.criticalFailures, suggestions: feedback.suggestions };
          if (attempt >= (spec.maxAttempts ?? 3)) break;
          continue;
        }
        lastFilePath = video.outputPath;
        lastFilename = video.filename;
        lastContentType = video.contentType;
        renderedSubtitles = { srt: video.srt, vtt: video.vtt };
        lastVideoRenderMeta = { srt: video.srt, vtt: video.vtt, mode: video.mode ?? "programmatic", engine: video.engine ?? videoRenderEngine, hyperframesProjectId: video.hyperframesProjectId ?? null, previewConsistency: video.previewConsistency ?? null, codec: video.codec, audioTracks: video.audioTracks, subtitles: video.subtitles as JsonObject | undefined, sceneSnapshots: video.sceneSnapshots, limitations: video.limitations };
        await recordStage("rendering", attempt, "succeeded", {
          width: video.width,
          height: video.height,
          contentType: video.contentType,
          fps: video.fps,
          durationMs: video.durationMs,
          frames: video.frames,
          byteSize: await (await import("node:fs/promises")).stat(video.outputPath).then((s) => s.size).catch(() => 0),
          missingAssets: video.missingAssets,
          mode: video.mode ?? "programmatic",
        }, null, renderStarted);
      } else {
        const rendered = await renderStudioFrame(document, {
          timeMs: 0,
          resolver: runtime.resolveStudioSource,
          format: "png",
          signal: runtime.signal,
        });
        if (rendered.missingAssets.length > 0) {
          await recordStage("rendering", attempt, "failed", { error: "missing_assets", missingAssets: rendered.missingAssets }, null, renderStarted);
          feedback = { attempt, score: 0, passed: false, criticalFailures: [{ code: "missing_assets", message: `Ativos ausentes na composição: ${rendered.missingAssets.join(", ")}` }], suggestions: ["Verifique os ativos da biblioteca referenciados na composição."] };
          await recordStage("refinement", attempt, "needs_revision", { reason: "missing_assets", feedback }, 0, nowIso());
          lastReview = { passed: false, score: 0, threshold: spec.threshold ?? 88, criticalFailures: feedback.criticalFailures, suggestions: feedback.suggestions };
          if (attempt >= (spec.maxAttempts ?? 3)) break;
          continue;
        }
        await writeFile(frameFile, rendered.buffer);
        lastFilePath = frameFile;
        lastFilename = `pipeline-${safeSlug}-v${attempt}.png`;
        lastContentType = rendered.contentType;
        await recordStage("rendering", attempt, "succeeded", {
          width: rendered.width,
          height: rendered.height,
          contentType: rendered.contentType,
          byteSize: rendered.buffer.length,
          missingFonts: rendered.missingFonts,
          layersRendered: rendered.layersRendered,
        }, null, renderStarted);
      }
    } catch (err) {
      await recordStage("rendering", attempt, "failed", { error: errorMessageOf(err) }, null, renderStarted);
      return fail("render_failed", `Falha ao renderizar: ${errorMessageOf(err)}`, { attempt });
    }

    // Visual review on the actually rendered file.
    const reviewStarted = nowIso();
    let outcome: PipelineReviewOutcome;
    try {
      await runtime.progress?.(Math.round(80 + ((attempt - 1) / (spec.maxAttempts ?? 3)) * 10), `Tentativa ${attempt}: revisão visual`);
      const storyboardForReview = finalStoryboardForDelivery ?? storyboard;
      const additionalSceneText = storyboardForReview
        ? storyboardForReview.scenes.flatMap((scene) => [
            scene.title,
            scene.onScreen.title,
            scene.onScreen.subtitle,
            scene.onScreen.body,
            scene.onScreen.eyebrow,
            scene.onScreen.badge,
            scene.onScreen.cta,
            scene.narration,
          ].filter((entry): entry is string => Boolean(entry && entry.trim())))
        : [];
      outcome = await runtime.review({
        filePath: lastFilePath!,
        filename: lastFilename,
        contentType: lastContentType,
        document,
        plan,
        brief,
        attempt,
        threshold: spec.threshold ?? 88,
        expectedText,
        forbiddenText,
        mandatoryElements: brief.mandatoryElements ?? [],
        forbiddenElements: brief.forbiddenElements ?? [],
        videoMode: videoMode ?? undefined,
        requireMultimodal: spec.requireVisionReview === true,
        storyboard: storyboardForReview ? storyboardSummary(storyboardForReview) as JsonObject : null,
        additionalSceneText,
        expectedDurationSeconds: storyboardForReview ? storyboardForReview.durationSeconds : null,
        expectedFps: storyboardForReview?.fps ?? null,
        orchestrationPlanId: orchestrationPlan?.id ?? null,
        paletteOverride: Object.keys(memoryStyleGuidance(references).palette).length > 0 ? memoryStyleGuidance(references).palette : null,
      });
    } catch (err) {
      await recordStage("visual_review", attempt, "failed", { error: errorMessageOf(err) }, null, reviewStarted);
      return fail("visual_review_failed", `Falha na revisão visual: ${errorMessageOf(err)}`, { attempt });
    }
    lastReview = outcome;
    visualReviews.push({
      attempt,
      passed: outcome.passed,
      score: outcome.score,
      threshold: outcome.threshold,
      criticalFailures: outcome.criticalFailures,
      suggestions: outcome.suggestions,
      methods: outcome.methods ?? {},
      dimensions: outcome.dimensions ?? {},
      visualReviewId: outcome.visualReviewId ?? null,
    });
    await recordStage("visual_review", attempt, outcome.passed ? "succeeded" : "needs_revision", {
      score: outcome.score,
      threshold: outcome.threshold,
      passed: outcome.passed,
      criticalFailures: outcome.criticalFailures,
      suggestions: outcome.suggestions,
      rubric: outcome.rubric ?? {},
      dimensions: outcome.dimensions ?? {},
      methods: outcome.methods ?? {},
      visualReviewId: outcome.visualReviewId ?? null,
      limitations: outcome.limitations ?? [],
      reviewedFile: { filename: lastFilename, contentType: lastContentType, byteSize: await (await import("node:fs/promises")).stat(lastFilePath!).then((s) => s.size).catch(() => 0) },
    }, outcome.score, reviewStarted);

    // Gate beyond technical validity: threshold + no critical + multimodal gate when required.
    const gateFailures: Array<{ code?: string; message: string }> = [];
    if (outcome.score < (spec.threshold ?? 88)) {
      gateFailures.push({ code: "score_below_threshold", message: `Score ${outcome.score} abaixo do mínimo ${spec.threshold ?? 88}.` });
    }
    if (!outcome.passed) {
      gateFailures.push({ code: "visual_review_not_passed", message: "Revisão visual não aprovou o material." });
    }
    if ((outcome.criticalFailures ?? []).length > 0) {
      gateFailures.push(...outcome.criticalFailures);
    }
    const multimodalUsed = outcome.methods?.multimodal === "vision" || outcome.methods?.ocr === "vision";
    if ((brief.requiresPhotorealism || spec.requireVisionReview) && !multimodalUsed) {
      gateFailures.push({
        code: "multimodal_review_unavailable",
        message: spec.quality === "premium"
          ? "Modo premium exige revisão multimodal obrigatória, mas nenhum provedor de visão (OCR/multimodal) estava disponível; material fica pendente de revisão e não pode ser aprovado apenas por checagens técnicas/determinísticas."
          : "Briefing exige fotorrealismo/revisão multimodal, mas nenhum provedor de visão (OCR/multimodal) estava disponível; material não pode ser aprovado apenas por checagens técnicas/determinísticas.",
      });
    }
    if (orchestrationPlan?.visual?.requiresGenerative && !lastGenerated && !lastVideoRenderMeta && !editPlan) {
      gateFailures.push({
        code: "generative_provider_unavailable",
        message: "Geração fotorrealista/generativa exigida pelo briefing não foi executada por nenhum provedor; composição determinística local não substitui silenciosamente a geração.",
      });
    }
    if (finalStoryboardForDelivery && videoMode === "generative" && videoClips.length === 0) {
      gateFailures.push({
        code: "generative_provider_unavailable",
        message: "Vídeo generativo exigido não produziu clipes; animação programática não substitui silenciosamente o vídeo generativo.",
      });
    }
    if (brief.forbiddenText && brief.forbiddenText.length > 0) {
      const storyboardText = finalStoryboardForDelivery
        ? finalStoryboardForDelivery.scenes.flatMap((scene) => [scene.title, scene.onScreen.title, scene.onScreen.subtitle, scene.onScreen.body, scene.onScreen.cta, scene.narration]).filter(Boolean).join(" \n ")
        : "";
      const haystack = `${document.layers.map((layer) => layer.text ?? "").join(" \n ")}\n${storyboardText}`.toLowerCase();
      for (const forbidden of brief.forbiddenText) {
        if (forbidden && haystack.includes(forbidden.toLowerCase())) {
          gateFailures.push({ code: "forbidden_text_present", message: `Texto proibido presente no documento: "${forbidden}".` });
        }
      }
    }
    const gatePassed = gateFailures.length === 0;
    if (gatePassed) {
      passed = true;
      break;
    }
    const mergedFailures = [...(outcome.criticalFailures ?? []), ...gateFailures];
    feedback = {
      attempt,
      score: outcome.score,
      passed: false,
      criticalFailures: mergedFailures,
      suggestions: [...new Set([...mergePipelineSuggestions(outcome), ...gateFailures.map((f) => f.message)])].slice(0, 20),
    };
    const refinementDetails = {
      attempt,
      score: outcome.score,
      threshold: spec.threshold ?? 88,
      issues: feedback.criticalFailures,
      suggestions: feedback.suggestions,
      nextAction: attempt < (spec.maxAttempts ?? 3) ? "recompose_and_regenerate" : "max_attempts_reached",
    };
    await recordStage("refinement", attempt, attempt < (spec.maxAttempts ?? 3) ? "succeeded" : "needs_revision", refinementDetails, outcome.score, nowIso());
    if (attempt < (spec.maxAttempts ?? 3)) {
      const remaining = await runtime.remainingCostCents(run).catch(() => maxCost);
      if (Date.now() > deadlineMs) {
        stopReason = "deadline_exceeded";
        break;
      }
      if (maxCost > 0 && remaining <= 0) {
        stopReason = "budget_exhausted";
        break;
      }
    }
  }

  // 9. Delivery (only when quality gate passed) -----------------------------
  const deliveryStarted = nowIso();
  if (!passed || !lastReview || !lastDocument || !lastFilePath) {
    const reason = stopReason ?? "quality_threshold_not_met";
    await recordStage("delivery", attemptUsed || 1, "failed", {
      delivered: false,
      reason,
      score: lastReview?.score ?? 0,
      threshold: lastReview?.threshold ?? spec.threshold ?? 88,
      unresolvedIssues: feedback?.criticalFailures ?? lastReview?.criticalFailures ?? [],
      suggestions: feedback?.suggestions ?? lastReview?.suggestions ?? [],
      status: reason === "canceled" ? "canceled" : "needs_revision",
    }, lastReview?.score ?? null, deliveryStarted);
    const finalStatus: ProductionRunRow["status"] = reason === "canceled" ? "canceled" : "needs_revision";
    const result: JsonObject = {
      outcome: reason === "canceled" ? "canceled" : "needs_revision",
      reason,
      ...(stopMessage ? { message: stopMessage } : {}),
      threshold: spec.threshold ?? 88,
      attempts: attemptUsed,
      maxAttempts: spec.maxAttempts ?? 3,
      lastScore: lastReview?.score ?? null,
      unresolvedIssues: feedback?.criticalFailures ?? lastReview?.criticalFailures ?? [],
      suggestions: feedback?.suggestions ?? lastReview?.suggestions ?? [],
      delivered: null,
      artDirectionId: artDirectionRowId,
      studioProjectId,
      referenceAnalysisId,
      visualReviews,
      videoMode,
      videoEngine: lastVideoRenderMeta?.engine ?? videoRenderEngine,
      hyperframesProjectId: lastVideoRenderMeta?.hyperframesProjectId ?? null,
      previewConsistency: lastVideoRenderMeta?.previewConsistency ?? null,
      storyboard: finalStoryboardForDelivery ? storyboardSummary(finalStoryboardForDelivery) : null,
      orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
      planning: orchestrationPlan?.planning ?? null,
      ...(editPlan ? {
        editPlan: {
          instruction: editPlan.instruction,
          method: editPlan.method,
          operations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null })),
          warnings: [...(editPlan.warnings ?? []), ...(editPlan.ambiguities ?? [])],
        },
        lineage: editLineage as unknown as JsonObject,
      } : {}),
      memory: { tokens: memoryTokens, referenceAssetIds },
      limitations: [...new Set([...(lastReview?.limitations ?? []), ...planLimitations])],
      nextStep: reason === "budget_exhausted" || reason === "spend_authorization_required" || reason === "spend_limit_exceeded" || reason === "spend_limit_not_configured"
        ? "Autorize o gasto e ajuste maxCostCents/maxCostCentsPerJob (ou reduza tentativas/escopo) antes de tentar novamente."
        : reason === "deadline_exceeded"
          ? "Aumente timeoutMs ou simplifique o briefing; o pipeline interrompeu refinamentos dentro do limite de tempo."
          : reason === "generative_provider_unavailable"
            ? "Configure/autorize um provedor de vídeo/imagem generativo compatível ou solicite explicitamente uma animação programática; não houve substituição silenciosa."
            : "Revise os problemas apontados, ajuste briefing/ativos de referência e execute novamente com creative_production_run.",
      costCents: await runtime.usedCostCents().catch(() => 0),
    };
    return finish(finalStatus, result);
  }

  await runtime.progress?.(95, "Entrega do material aprovado");
  try {
    const sidecars: Array<{ filePath: string; filename: string; contentType: string; role: string; metadata?: JsonObject }> = [];
    if (renderedSubtitles.srt?.trim()) {
      const baseName = lastFilename.replace(/\.[^.]+$/, "");
      const srtPath = path.join(runtime.workDir, `${baseName}.srt`);
      const vttPath = path.join(runtime.workDir, `${baseName}.vtt`);
      await writeFile(srtPath, renderedSubtitles.srt, "utf8");
      sidecars.push({ filePath: srtPath, filename: `${baseName}.srt`, contentType: "text/plain; charset=utf-8", role: "subtitles-srt", metadata: { cueCount: finalStoryboardForDelivery?.subtitles.cues.length ?? 0 } });
      if (renderedSubtitles.vtt?.trim()) {
        await writeFile(vttPath, renderedSubtitles.vtt, "utf8");
        sidecars.push({ filePath: vttPath, filename: `${baseName}.vtt`, contentType: "text/plain; charset=utf-8", role: "subtitles-vtt", metadata: { cueCount: finalStoryboardForDelivery?.subtitles.cues.length ?? 0 } });
      }
    }
    const delivered = await runtime.deliver({
      filePath: lastFilePath,
      filename: lastFilename,
      contentType: lastContentType,
      document: lastDocument,
      plan,
      brief,
      review: lastReview,
      attempt: attemptUsed,
      projectId: studioProjectId,
      videoMode: videoMode ?? undefined,
      storyboard: finalStoryboardForDelivery ? storyboardSummary(finalStoryboardForDelivery) as JsonObject : null,
      orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
      editPlan: editPlan ? {
        schema: editPlan.schema,
        instruction: editPlan.instruction,
        method: editPlan.method,
        operations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null, assetId: op.assetId ?? null })),
        changedLayers: lastEditResultMeta?.changedLayers ?? [],
        preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
        warnings: lastEditResultMeta?.warnings ?? [],
      } as unknown as JsonObject : null,
      lineage: editLineage as unknown as JsonObject,
      memory: { tokens: memoryTokens, referenceAssetIds, isolationClientId: spec.clientId ?? null, isolationCampaignId: spec.campaignId ?? null },
      sidecars,
      metadata: {
        videoMode: videoMode ?? null,
        videoEngine: lastVideoRenderMeta?.engine ?? videoRenderEngine,
        hyperframesProjectId: lastVideoRenderMeta?.hyperframesProjectId ?? null,
        previewConsistency: lastVideoRenderMeta?.previewConsistency ?? null,
        sceneAssets: sceneAssets.map((asset) => ({ sceneId: asset.sceneId ?? null, assetId: asset.assetId ?? null, providerId: asset.providerId ?? null, operation: asset.operation ?? null })),
        narration: narrationInfo ? { providerId: narrationInfo.providerId, filename: narrationInfo.filename } : null,
        music: musicInfo ? { providerId: musicInfo.providerId, filename: musicInfo.filename, license: musicInfo.license ?? null } : null,
        planningMethod: orchestrationPlan?.planning.method ?? null,
        memoryTokenCount: memoryTokens.length,
        referenceAssetIds,
      },
    });
    const deliveredPayload: JsonObject = {
      artifactId: delivered.artifactId,
      filename: delivered.filename,
      attachmentId: delivered.attachmentId ?? null,
      workProductId: delivered.workProductId ?? null,
      ...(delivered.sidecars && delivered.sidecars.length > 0 ? { sidecars: delivered.sidecars as unknown as JsonObject[] } : {}),
    };
    await recordStage("delivery", attemptUsed, "succeeded", {
      delivered: true,
      ...deliveredPayload,
      reviewScore: lastReview.score,
      threshold: lastReview.threshold,
      attempts: attemptUsed,
      visualReviewId: lastReview.visualReviewId ?? null,
      videoMode: videoMode ?? null,
      sidecars: delivered.sidecars ?? [],
    }, lastReview.score, deliveryStarted);
    const result: JsonObject = {
      outcome: "delivered",
      delivered: deliveredPayload,
      score: lastReview.score,
      threshold: lastReview.threshold,
      attempts: attemptUsed,
      artDirectionId: artDirectionRowId,
      studioProjectId,
      referenceAnalysisId,
      visualReviews,
      methods: lastReview.methods ?? {},
      limitations: [...new Set([...(lastReview.limitations ?? []), ...planLimitations])],
      costCents: await runtime.usedCostCents().catch(() => 0),
      videoMode,
      videoEngine: lastVideoRenderMeta?.engine ?? videoRenderEngine,
      hyperframesProjectId: lastVideoRenderMeta?.hyperframesProjectId ?? null,
      previewConsistency: lastVideoRenderMeta?.previewConsistency ?? null,
      storyboard: finalStoryboardForDelivery ? storyboardSummary(finalStoryboardForDelivery) : null,
      orchestrationPlan: orchestrationPlan ? orchestrationPlanSummary(orchestrationPlan) : null,
      planning: orchestrationPlan?.planning ?? null,
      ...(editPlan ? {
        editPlan: {
          instruction: editPlan.instruction,
          method: editPlan.method,
          operations: editPlan.operations.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null, assetId: op.assetId ?? null })),
          changedLayers: lastEditResultMeta?.changedLayers ?? [],
          preservedLayers: lastEditResultMeta?.preservedLayers ?? [],
          warnings: lastEditResultMeta?.warnings ?? [],
        },
        lineage: editLineage as unknown as JsonObject,
      } : {}),
      memory: { tokens: memoryTokens, referenceAssetIds },
      deliveryEngine: videoMode === "programmatic" ? "studio+ffmpeg (programmatic)" : videoMode === "generative" ? "generative video + ffmpeg" : "studio/skia",
      approvalNote: "Revisão visual automática aprovou o material; aprovação humana permanece registrada no Artifact Manager quando aplicável.",
    };
    return finish("succeeded", result);
  } catch (err) {
    await recordStage("delivery", attemptUsed, "failed", { error: errorMessageOf(err) }, null, deliveryStarted);
    return fail("delivery_failed", `Falha ao entregar o artefato no Artifact Manager: ${errorMessageOf(err)}`, {
      score: lastReview.score,
      studioProjectId,
    });
  }
}
