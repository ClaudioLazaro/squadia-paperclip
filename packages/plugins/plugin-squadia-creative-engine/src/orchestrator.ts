import type { ArtDirectionPlan } from "./art-direction.js";
import { errorMessageOf } from "./errors.js";
import { newId, nowIso } from "./paths.js";
import type { StudioProjectKind } from "./studio.js";
import type { StoryboardScene, VideoStoryboard } from "./timeline.js";
import type { BrandKit, JsonObject, MediaOperation } from "./types.js";

export type CreativeQualityTier = "draft" | "standard" | "high" | "premium";
export type CreativeVideoMode = "auto" | "generative" | "programmatic" | "hybrid";

export interface CreativePlanBrief {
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

export interface CreativePlanSpec {
  kind?: StudioProjectKind;
  width?: number;
  height?: number;
  fps?: number;
  durationMs?: number;
  threshold?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  maxCostCents?: number;
  quality?: CreativeQualityTier;
  videoMode?: CreativeVideoMode;
  requireGenerative?: boolean;
  requireVisionReview?: boolean;
  allowLocalFallback?: boolean;
  authorizeSpend?: boolean;
  providerId?: string | null;
  model?: string | null;
  clientId?: string | null;
  campaignId?: string | null;
  renderEngine?: "auto" | "studio" | "hyperframes" | "threejs";
}

export interface OrchestrationProvider {
  id: string;
  type: string;
  title?: string;
  kind?: string;
  available: boolean;
  operations: MediaOperation[];
  supportsVisualReference?: boolean;
  costPerCallCents?: number;
  model?: string | null;
  models?: Record<string, string> | null;
}

export interface OrchestrationCapabilities {
  hardware?: { tier?: string; gpuDetected?: boolean; summary?: string };
  engines: {
    studio: boolean;
    ffmpeg: boolean;
    blender: boolean;
    comfyui: boolean;
    piper: boolean;
    whisper?: boolean;
    hyperframes?: boolean;
    threejs?: boolean;
  };
  providers: OrchestrationProvider[];
  externalProvidersEnabled: boolean;
  allowPaidProviders: boolean;
  textProviders?: Array<{ id: string; type: string; model?: string | null }>;
}

export interface CreativeMemoryInput {
  id?: string;
  kind: string;
  name: string;
  assetId?: string | null;
  referenceAssetIds?: string[];
  promptTokens?: string[];
  content?: JsonObject;
  style?: string;
  role?: string;
}

export interface CreativeLlmPlanner {
  providerId?: string;
  model?: string;
  generate(input: { prompt: string; systemPrompt: string; maxTokens?: number }): Promise<{ text: string; providerId: string; model: string }>;
}

export interface CreativeScenePlan {
  id: string;
  title: string;
  purpose?: string;
  shot?: string;
  camera?: string;
  lighting?: string;
  subject?: string;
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
  transition: "cut" | "fade" | "slide-left" | "wipe-left";
  transitionSeconds: number;
  motion: "none" | "fade" | "slide-up" | "slide-left" | "zoom" | "pulse";
  motionIntensity?: number;
  imagePrompt?: string;
  negativePrompt?: string;
  referenceAssetIds?: string[];
  continuity?: { seed?: number; palette?: string[]; fonts?: { heading?: string; body?: string }; characterRefs?: string[] };
}

export interface CreativePlanTask {
  id: string;
  type: string;
  title: string;
  engine: "studio" | "ffmpeg" | "blender" | "comfyui" | "gateway" | "piper" | "local" | "hyperframes" | "threejs";
  operation?: string;
  providerId?: string | null;
  model?: string | null;
  sceneId?: string | null;
  instructions?: string;
  dependsOn?: string[];
  inputs?: string[];
  output?: string;
  fallback?: { allowed: boolean; engine?: string; reason?: string };
  estimatedCostCents?: number;
  availability: "available" | "local" | "requires_authorization" | "requires_component" | "unavailable";
}

export interface CreativePlanFormat {
  kind: StudioProjectKind;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  orientation: "portrait" | "square" | "landscape";
  channel?: string;
}

export interface CreativeOrchestrationPlan {
  schema: "squadia.creative-plan.v1";
  id: string;
  companyId?: string;
  createdAt: string;
  objective: string;
  format: CreativePlanFormat;
  quality: {
    tier: CreativeQualityTier;
    threshold: number;
    requireMultimodalReview: boolean;
    maxAttempts: number;
  };
  concept: {
    name: string;
    bigIdea: string;
    narrative: string;
    tone: string;
    visualStyle: string;
    composition: string;
    photography: {
      subject: string;
      lighting: string;
      framing: string;
      lens: string;
      colorTreatment: string;
    };
    cinematography: {
      cameraStyle: string;
      movement: string;
      pacing: string;
      transitions: string[];
      colorGrading: string;
    };
    motion: {
      pacing: string;
      typographyAnimation: string;
      transitions: string[];
    };
    typography: { heading: string; body: string };
    color: { palette: Record<string, string>; mode: string };
  };
  copy: {
    headline: string;
    body?: string;
    callToAction: string;
    supporting?: string;
    alternatives?: string[];
  };
  video?: {
    mode: "generative" | "programmatic" | "hybrid";
    /** Selected programmatic composition engine (Studio/Skia+FFmpeg or HyperFrames HTML/GSAP). */
    engine?: "studio" | "hyperframes" | "threejs";
    requestedMode: CreativeVideoMode;
    aspectRatio: string;
    scenes: CreativeScenePlan[];
    subtitles: { enabled: boolean; burnIn: boolean };
    audio: {
      narrationEnabled: boolean;
      musicEnabled: boolean;
      musicSource: "procedural-original" | "licensed-asset" | "none";
      musicMood: string;
      voiceLanguage: string;
    };
    continuity: {
      seedBase: number;
      palette: string[];
      fonts: { heading: string; body: string };
      referenceAssetIds: string[];
      notes: string[];
    };
  };
  visual?: {
    mode: "generative" | "referenced" | "procedural" | "3d_hybrid";
    operation: MediaOperation | "local_compose";
    supportedOperations: string[];
    editOperation?: MediaOperation | null;
    sceneSpecs: Array<{ purpose: string; prompt: string; negativePrompt: string }>;
    referenceAssetIds: string[];
    requiresGenerative: boolean;
  };
  tasks: CreativePlanTask[];
  engineBudget: {
    maxCostCents: number;
    estimatedCostCents: number;
    authorizeSpend: boolean;
    externalProvidersEnabled: boolean;
    allowLocalFallback: boolean;
    requiresGenerative: boolean;
  };
  constraints: {
    brandName: string;
    palette: Record<string, string>;
    fonts: { heading: string; body: string };
    mandatoryElements: string[];
    forbiddenElements: string[];
    mandatoryText: string[];
    forbiddenText: string[];
    keywords: string[];
    references: string[];
    memoryTokens: string[];
  };
  reviewCriteria: string[];
  risks: string[];
  limitations: string[];
  planning: {
    method: "llm" | "rules";
    providerId?: string | null;
    model?: string | null;
    fallbackReason?: string | null;
    rawSummary?: JsonObject;
  };
  referenceVideo?: {
    analysisId: string | null;
    sourceSha256: string | null;
    evidencePolicy: string;
    doNotCopy: string[];
  };
}

export interface ReferenceVideoGuidance {
  analysisId?: string | null;
  sourceSha256?: string;
  sourceFilename?: string;
  durationSeconds?: number;
  aspectRatio?: string | null;
  shots: Array<{
    index: number;
    durationSeconds: number;
    purpose?: string;
    camera?: string;
    framing?: string | null;
    lighting?: string | null;
    transitionIn?: string;
    productionMethod?: string;
    evidenceType?: string;
    confidence?: number | null;
  }>;
  pacing?: JsonObject;
  styleTokens?: string[];
  cameraGrammar?: string[];
  lightingGrammar?: string[];
  transitionPlan?: string[];
  palette?: string[];
  audioPlan?: JsonObject;
  productionTechniques?: string[];
  originalScenePrompts?: JsonObject[];
  narrative?: JsonObject;
  doNotCopy?: string[];
  limitations?: string[];
}

export interface OrchestrationInput {
  companyId?: string;
  brief: CreativePlanBrief;
  spec: CreativePlanSpec;
  brand: BrandKit;
  artDirection: ArtDirectionPlan;
  capabilities: OrchestrationCapabilities;
  memory?: {
    styleTokens?: string[];
    negativeTokens?: string[];
    referenceAssetIds?: string[];
    items?: CreativeMemoryInput[];
  };
  /** Optional audiovisual reference guidance (ReaVideo) for original, technique-driven planning. */
  referenceVideo?: ReferenceVideoGuidance | null;
  llm?: CreativeLlmPlanner | null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map((entry) => asString(entry)).filter(Boolean) : [];
}

function truncate(value: string, max: number): string {
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function stableSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 2_147_483_647;
}

function requestedDurationMs(text: string, fallback: number): number {
  const match = /(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundos?|seconds?)\b/i.exec(text);
  if (!match) return fallback;
  const seconds = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  return Math.round(clampNumber(seconds, 2, 60) * 1000);
}

export function inferCreativeFormat(brief: CreativePlanBrief, spec: CreativePlanSpec): CreativePlanFormat {
  const kind: StudioProjectKind = spec.kind ?? "image";
  const defaults: Record<string, { width: number; height: number; fps: number; durationMs: number }> = {
    image: { width: 1080, height: 1080, fps: 30, durationMs: 1000 },
    ad: { width: 1080, height: 1080, fps: 30, durationMs: 1000 },
    story: { width: 1080, height: 1920, fps: 30, durationMs: 5000 },
    video: { width: 1920, height: 1080, fps: 30, durationMs: 5000 },
    banner: { width: 1200, height: 628, fps: 30, durationMs: 1000 },
    thumbnail: { width: 1280, height: 720, fps: 30, durationMs: 1000 },
    carousel: { width: 1080, height: 1350, fps: 30, durationMs: 1000 },
  };
  const base = defaults[kind] ?? defaults.image!;
  const combined = `${brief.objective} ${brief.format ?? ""}`.toLowerCase();
  const vertical = kind === "video" && /\bvertical\b|9\s*[:x]\s*16|reels?|stories|story|tiktok|shorts/.test(combined);
  const width = Math.round(clampNumber(spec.width ?? (vertical ? 1080 : base.width), 64, 8192));
  const height = Math.round(clampNumber(spec.height ?? (vertical ? 1920 : base.height), 64, 8192));
  const fps = Math.round(clampNumber(spec.fps ?? base.fps, 1, 60));
  const durationMs = Math.round(clampNumber(
    spec.durationMs ?? (kind === "video" ? requestedDurationMs(brief.objective, base.durationMs) : base.durationMs),
    200,
    60_000,
  ));
  const orientation = width > height ? "landscape" : height > width ? "portrait" : "square";
  return { kind, width, height, fps, durationMs, orientation, channel: brief.channel };
}

function pickQuality(spec: CreativePlanSpec): CreativeOrchestrationPlan["quality"] {
  const tier: CreativeQualityTier = spec.quality
    ?? (spec.requireVisionReview ? "premium" : (spec.threshold ?? 88) >= 91 ? "premium" : (spec.threshold ?? 88) <= 85 ? "draft" : "standard");
  const threshold = clampNumber(spec.threshold ?? (tier === "draft" ? 85 : tier === "premium" ? 91 : tier === "high" ? 90 : 88), 85, 98);
  const maxAttempts = spec.maxAttempts ?? (tier === "draft" ? 1 : tier === "premium" ? 3 : 2);
  return {
    tier,
    threshold,
    requireMultimodalReview: tier === "premium" || spec.requireVisionReview === true,
    maxAttempts,
  };
}

interface NeedsAnalysis {
  isVideo: boolean;
  wants3d: boolean;
  wantsGenerativeVideo: boolean;
  wantsFoto: boolean;
  editOperation: MediaOperation | null;
  wantsNarration: boolean;
  wantsMusic: boolean;
  wantsSubtitles: boolean;
  wantsMultiScene: boolean;
  wantsHyperframes: boolean;
  wantsThreejs: boolean;
}

function analyzeNeeds(brief: CreativePlanBrief, format: CreativePlanFormat, spec: CreativePlanSpec): NeedsAnalysis {
  const combined = [
    brief.objective,
    brief.product,
    brief.offer,
    brief.body,
    brief.mood,
    brief.tone,
    ...(brief.keywords ?? []),
  ].filter(Boolean).join(" ").toLowerCase();
  const isVideo = format.kind === "video";
  const wants3d = /\b3d\b|blender|render 3d|modelo 3d|produto 3d|rota[çc][ãa]o|giro 360|isom[ée]tric|glb|gltf|\.blend|embalagem 3d/.test(combined);
  const generativeCue = /v[íi]deo generativo|gerado por ia|gerar v[íi]deo com ia|text[- ]to[- ]video|image[- ]to[- ]video|v[íi]deo cinematogr[áa]fico|filmagem|fotorreal|foto ?realista|hiper ?real|realista|ator|atriz|pessoa real|anima[çc][ãa]o realista|b-roll/.test(combined);
  const wantsFoto = brief.requiresPhotorealism === true || generativeCue;
  const wantsGenerativeVideo = isVideo && (spec.videoMode === "generative" || brief.requiresPhotorealism === true || /v[íi]deo generativo|text[- ]to[- ]video|image[- ]to[- ]video|cinematogr[áa]fico|filmagem|fotorreal/.test(combined));
  let editOperation: MediaOperation | null = null;
  if (/inpaint|preencher|substituir (o )?fundo|trocar (o )?fundo|remover (o )?fundo|remo[çc][ãa]o de objeto/.test(combined)) editOperation = "inpainting";
  else if (/outpaint|expandir (a )?imagem|estender (a )?cena|aumentar (o )?enquadramento/.test(combined)) editOperation = "outpainting";
  else if (/upscal|ampliar|aumentar (a )?resolu[çc][ãa]o|mais nitidez/.test(combined)) editOperation = "upscaling";
  else if (/segmenta|m[áa]scara|recortar objeto|isolamento/.test(combined)) editOperation = "segmentation";
  const wantsNarration = isVideo && brief.script !== undefined || brief.narrationScript !== undefined || isVideo && /narra[çc][ãa]o|voz|locu[çc][ãa]o|voice ?over|dublagem/.test(combined);
  const wantsMusic = isVideo && /trilha|m[úu]sica|sonoriza|jingle|trilha sonora/.test(combined);
  const wantsSubtitles = isVideo && spec.durationMs !== 0 && (brief.format !== "sem legendas" && /legenda|subt[íi]tulo|caption/.test(combined) || true);
  const wantsMultiScene = isVideo && (format.durationMs >= 2500 || /cenas?|storyboard|multicena|tomadas?/.test(combined));
  const hfCue = /hyperframes|motion graphics?|motion design|anima[çc][ãa]o tipogr[áa]fica|kinetic typography|tipografia animada|\bkinetic\b|gr[aá]fico animado|gr[aá]ficos animados|data ?viz|visualiza[çc][ãa]o de dados animada|dashboard animado|lower[- ]third|html animado|composi[çc][ãa]o audiovisual program[aá]tica|v[íi]deo explicativo|explainer|apresenta[çc][ãa]o animada|anima[çc][ãa]o 2d|anima[çc][ãa]o 3d via web|motion/.test(combined);
  const explicitHyperframes = spec.renderEngine === "hyperframes";
  const wantsHyperframes = isVideo && spec.renderEngine !== "studio" && (explicitHyperframes || (hfCue && spec.videoMode !== "generative"));
  const threeCue = /three\.?js|webgl|3d interativo|tempo real|real[- ]time|logo 3d|logotipo 3d|embalagem 3d|packaging 3d|mockup 3d|produto 3d|infogr[aá]fico 3d|gr[aá]fico 3d|dados 3d|shader|glsl|part[íi]culas|vfx|glb|gltf|360|turntable|three/.test(combined);
  const wantsThreejs = spec.renderEngine === "threejs" || (threeCue && spec.videoMode !== "generative" && !explicitHyperframes);
  return { isVideo, wants3d, wantsGenerativeVideo, wantsFoto, editOperation, wantsNarration, wantsMusic, wantsSubtitles, wantsMultiScene, wantsHyperframes, wantsThreejs };
}

function providerForOperation(caps: OrchestrationCapabilities, operation: MediaOperation, spec: CreativePlanSpec): OrchestrationProvider | null {
  const candidates = caps.providers.filter((provider) => provider.available && provider.operations.includes(operation));
  if (candidates.length === 0) return null;
  if (spec.providerId) {
    const requested = candidates.find((provider) => provider.id === spec.providerId);
    if (requested) return requested;
  }
  return [...candidates].sort((a, b) => (a.costPerCallCents ?? 0) - (b.costPerCallCents ?? 0))[0] ?? null;
}

function providerAuthorization(caps: OrchestrationCapabilities, provider: OrchestrationProvider | null, spec: CreativePlanSpec): { availability: CreativePlanTask["availability"]; note: string | null } {
  if (!provider) return { availability: "unavailable", note: "Nenhum provedor disponível para a operação." };
  const cost = provider.costPerCallCents ?? 0;
  if (cost > 0) {
    if (!caps.allowPaidProviders || !spec.authorizeSpend) {
      return { availability: "requires_authorization", note: `Provedor pago (${cost}c/chamada) exige allowPaidProviders e authorizeSpend=true.` };
    }
    const maxCost = spec.maxCostCents ?? 0;
    if (maxCost > 0 && cost > maxCost) {
      return { availability: "requires_authorization", note: `Custo estimado (${cost}c) excede o orçamento por job (${maxCost}c).` };
    }
  }
  return { availability: "available", note: null };
}

function buildScenePlans(input: {
  brief: CreativePlanBrief;
  plan: ArtDirectionPlan;
  brand: BrandKit;
  format: CreativePlanFormat;
  memoryTokens: string[];
  styleReferenceIds: string[];
  seedBase: number;
  referenceVideo?: ReferenceVideoGuidance | null;
}): CreativeScenePlan[] {
  const { brief, plan, brand, format } = input;
  const totalSeconds = Math.max(1, format.durationMs / 1000);
  const headline = truncate(brief.headline || brief.product || brand.name || "Sua marca", 72);
  const body = truncate(brief.body || (brief.offer ? `Oferta especial: ${brief.offer}` : brief.audience ? `Feito para ${brief.audience}` : ""), 120);
  const cta = truncate(brief.callToAction || "Saiba mais", 32);
  const eyebrow = truncate(brief.segment || brand.name || plan.segmentLabel, 40);
  const product = brief.product || brand.name;
  const narrationLanguage = (brief.language ?? brand.language ?? "pt").toLowerCase();
  const narrationScript = asString(brief.narrationScript) || asString(brief.script);
  const sentences = narrationScript
    ? narrationScript.split(/(?<=[.!?;:])\s+/).map((entry) => entry.trim()).filter(Boolean).slice(0, 6)
    : [];
  const pacing = plan.motion.pacing;
  const transitions = plan.motion.transitions?.length ? plan.motion.transitions : ["fade", "slide-left", "wipe-left"];
  const styleSuffix = [
    plan.visualLanguage.style,
    plan.photography.lighting,
    plan.photography.framing,
    input.memoryTokens.slice(0, 4).join(", "),
    "sem texto, sem letras, sem logotipo, sem marca d'água",
  ].filter(Boolean).join(", ");
  const prompts = plan.imagery?.assetPrompts ?? [];
  const basePrompt = prompts[0]?.prompt || `${plan.creativeConcept}. ${plan.photography.subject}, ${plan.photography.lighting}.`;
  const negative = [
    prompts[0]?.negativePrompt,
    brief.negativePrompt,
    "texto, letras, tipografia, logotipo inventado, marca d'água, assinatura, distorção",
  ].filter(Boolean).join(", ");

  const hookNarration = narrationLanguage.startsWith("en")
    ? `${headline}. ${brief.offer ? `${brief.offer}.` : body}.`
    : narrationLanguage.startsWith("es")
      ? `${headline}. ${brief.offer ? `${brief.offer}.` : body}.`
      : `${headline}. ${brief.offer ? `${brief.offer}.` : body}.`;
  const valueNarration = narrationLanguage.startsWith("en")
    ? `${product}: ${body}.`
    : narrationLanguage.startsWith("es")
      ? `${product}: ${body}.`
      : `${product}: ${body}.`;
  const ctaNarration = narrationLanguage.startsWith("en")
    ? `${cta}. ${brand.name}.`
    : narrationLanguage.startsWith("es")
      ? `${cta}. ${brand.name}.`
      : `${cta}. ${brand.name}.`;

  interface Beat {
    title: string;
    purpose: string;
    subtitle?: string;
    body?: string;
    cta?: string;
    transition?: string;
    motion?: string;
    narration: string;
    shot: string;
    camera: string;
    lighting: string;
    subject: string;
    imagePrompt: string;
    weight: number;
  }
  const beats: Beat[] = [];
  if (sentences.length > 0) {
    sentences.forEach((sentence, index) => {
      const isFirst = index === 0;
      const isLast = index === sentences.length - 1;
      beats.push({
        title: isFirst ? headline : isLast ? cta : truncate(sentence, 70),
        purpose: isFirst ? "hook" : isLast ? "cta" : "value",
        subtitle: isFirst ? body || undefined : undefined,
        cta: isLast ? cta : undefined,
        narration: sentence,
        shot: isFirst
          ? "Hook visual com a promessa principal e produto/cena em destaque"
          : isLast
            ? "Fechamento com CTA em bloco de alto contraste e assinatura da marca"
            : `Cena ilustrando: ${truncate(sentence, 80)}`,
        camera: isFirst ? plan.motion.camera : isLast ? "zoom-in suave" : "push-in lateral leve",
        lighting: plan.photography.lighting,
        subject: isFirst ? product : isLast ? `${product} e chamada para ação` : truncate(sentence, 60),
        imagePrompt: `${index === 0 ? basePrompt : `${plan.creativeConcept}. ${sentence}. ${plan.photography.subject}`}, ${styleSuffix}`,
        weight: 1,
      });
    });
  } else {
    beats.push({
      title: headline,
      purpose: "hook",
      subtitle: truncate(brief.offer || brief.audience || "", 80) || undefined,
      narration: hookNarration,
      shot: "Hook visual: promessa principal em tipografia grande sobre composição da direção de arte",
      camera: plan.motion.camera || "push-in suave",
      lighting: plan.photography.lighting,
      subject: product,
      imagePrompt: `${basePrompt}, ${styleSuffix}`,
      weight: 0.32,
    });
    beats.push({
      title: truncate(product || "A solução em ação", 60),
      purpose: "value",
      subtitle: truncate(brief.offer || brief.audience || "", 80) || undefined,
      body: body || undefined,
      narration: valueNarration,
      shot: `Demonstração de ${product} em uso, enquadramento ${plan.photography.framing.split(";")[0]}`,
      camera: "movimento lateral leve com foco no produto",
      lighting: plan.photography.lighting,
      subject: product,
      imagePrompt: `${plan.creativeConcept}. Produto em uso: ${product}. ${plan.photography.subject}, ${plan.photography.lighting}, ${styleSuffix}`,
      weight: 0.4,
    });
    if (totalSeconds >= 10) {
      beats.push({
        title: truncate(brief.audience ? `Para ${brief.audience}` : "Feito para você", 64),
        purpose: "proof",
        body: truncate(brief.offer || brief.body || "Qualidade e confiança em cada detalhe.", 110) || undefined,
        narration: narrationLanguage.startsWith("en") ? `Made for ${brief.audience || "you"}. ${brief.offer || "Quality you can trust."}` : `Feito para ${brief.audience || "você"}. ${brief.offer || "Qualidade e confiança em cada detalhe."}`,
        shot: "Plano de contexto/prova com detalhe do produto e atmosfera da marca",
        camera: "panorâmica lenta",
        lighting: plan.photography.lighting,
        subject: brief.audience || "cliente usando o produto",
        imagePrompt: `${plan.creativeConcept}. ${brief.audience || "Cliente"} vivenciando ${product}. ${styleSuffix}`,
        weight: 0.25,
      });
    }
    beats.push({
      title: cta,
      purpose: "cta",
      body: truncate(brightBrandLine(brief, brand), 90) || undefined,
      cta,
      narration: ctaNarration,
      shot: "Fechamento com CTA em bloco sólido de alto contraste, logo e assinatura da marca",
      camera: "zoom-in suave com destaque no CTA",
      lighting: plan.photography.lighting,
      subject: `${product} e chamada para ação`,
      imagePrompt: `${plan.creativeConcept}. Composição final da marca ${brand.name} com espaço para CTA. ${styleSuffix}`,
      weight: 0.28,
    });
  }

  const referenceShots = input.referenceVideo?.shots ?? [];
  if (referenceShots.length > 0) {
    beats.length = 0;
    const totalRef = referenceShots.reduce((sum, shot) => sum + Math.max(0.1, Number(shot.durationSeconds) || 0.1), 0) || 1;
    const copySentences = body.split(/(?<=[.!?;])\s+/).map((entry) => entry.trim()).filter(Boolean);
    referenceShots.slice(0, 8).forEach((ref, index) => {
      const first = index === 0;
      const last = index === referenceShots.length - 1;
      const title = first ? headline : last ? cta : truncate(copySentences[(index - 1) % Math.max(1, copySentences.length)] || product || `Cena ${index + 1}`, 70);
      const sceneBody = first ? (body || undefined) : last ? undefined : (copySentences[index % Math.max(1, copySentences.length)] || undefined);
      const camera = ref.camera || plan.motion.camera;
      const lighting = ref.lighting || plan.photography.lighting;
      const confidence = typeof ref.confidence === "number" ? `${Math.round(ref.confidence * 100)}%` : "n/d";
      const framing = ref.framing ? `, enquadramento ${ref.framing}` : "";
      const technique = `Técnica audiovisual observada (${ref.evidenceType || "inferred"}, confiança ${confidence}, ${ref.productionMethod || "referência"}): câmera ${camera}${framing}; iluminação ${lighting}; transição ${ref.transitionIn || "cut"}.`;
      beats.push({
        title,
        purpose: first ? "hook" : last ? "cta" : "value",
        subtitle: first ? sceneBody : undefined,
        body: !first && !last ? sceneBody : undefined,
        cta: last ? cta : undefined,
        narration: first ? (body || headline) : last ? `${cta}. ${brand.name}.` : (sceneBody || title),
        shot: technique,
        camera,
        lighting,
        subject: product,
        imagePrompt: `${index === 0 ? basePrompt : `${plan.creativeConcept}. ${title}. ${plan.photography.subject}`}, ${technique} Cena ORIGINAL para ${product}; não copiar pessoas, marcas, textos ou imagens da referência. ${styleSuffix}`,
        weight: Math.max(0.1, Number(ref.durationSeconds) || 0.1) / totalRef,
        transition: ref.transitionIn,
        motion: /zoom|push|dolly|approach/i.test(camera) ? "zoom" : /pan|slide|track|truck/i.test(camera) ? "slide-left" : undefined,
      });
    });
  }
  const weightSum = beats.reduce((sum, beat) => sum + beat.weight, 0) || 1;
  let remaining = totalSeconds;
  const minDuration = Math.min(0.8, Math.max(0.1, (totalSeconds / beats.length) * 0.5));
  const scenes: CreativeScenePlan[] = beats.map((beat, index) => {
    const isLast = index === beats.length - 1;
    let duration: number;
    if (isLast) {
      duration = Math.max(0.1, Math.round(remaining * 100) / 100);
    } else {
      const share = Math.round(totalSeconds * (beat.weight / weightSum) * 100) / 100;
      const maxForScene = remaining - minDuration * (beats.length - index - 1);
      duration = Math.max(minDuration, Math.min(share, Math.max(minDuration, maxForScene)));
      duration = Math.round(duration * 100) / 100;
    }
    remaining = Math.max(0, Math.round((remaining - duration) * 100) / 100);
    const refTransitionRaw = referenceShots[index]?.transitionIn || beat.transition || "";
    const mappedRefTransition: CreativeScenePlan["transition"] | null = /fade|dissolve|flash/i.test(refTransitionRaw)
      ? "fade"
      : /slide|wipe|pan/i.test(refTransitionRaw)
        ? "slide-left"
        : /cut|jump|hard/i.test(refTransitionRaw) ? "cut" : null;
    const transition = index === 0 ? "cut" as const : (mappedRefTransition ?? (transitions.filter((entry) => entry !== "cut")[index % Math.max(1, transitions.filter((entry) => entry !== "cut").length)] as CreativeScenePlan["transition"] || "fade"));
    const motion: CreativeScenePlan["motion"] = (beat.motion as CreativeScenePlan["motion"] | undefined)
      ?? (beat.purpose === "cta"
        ? "zoom"
        : pacing === "energetic" ? (index % 2 === 0 ? "zoom" : "slide-up") : pacing === "calm" ? "fade" : (index % 2 === 0 ? "slide-up" : "fade"));
    return {
      id: `scene-${index + 1}`,
      title: beat.title,
      purpose: beat.purpose,
      shot: beat.shot,
      camera: beat.camera,
      lighting: beat.lighting,
      subject: beat.subject,
      narration: beat.narration,
      onScreen: {
        title: beat.title,
        subtitle: beat.subtitle,
        body: beat.body,
        eyebrow: index === 0 ? eyebrow : undefined,
        cta: beat.cta,
      },
      durationSeconds: Math.max(0.1, duration),
      transition: ["cut", "fade", "slide-left", "wipe-left"].includes(transition) ? transition : "fade",
      transitionSeconds: pacing === "energetic" ? 0.25 : 0.45,
      motion,
      motionIntensity: pacing === "calm" ? 0.6 : 1,
      imagePrompt: beat.imagePrompt,
      negativePrompt: negative,
      referenceAssetIds: input.styleReferenceIds,
      continuity: {
        seed: (input.seedBase + index) % 2_147_483_647,
        palette: [plan.color.palette.primary, plan.color.palette.accent, plan.color.palette.background],
        fonts: { heading: plan.typography.headingFont, body: plan.typography.bodyFont },
        characterRefs: input.styleReferenceIds,
      },
    };
  });
  return scenes;
}

function brightBrandLine(brief: CreativePlanBrief, brand: BrandKit): string {
  const offer = brief.offer?.trim();
  if (offer) return `${brand.name} • ${offer}`;
  const audience = brief.audience?.trim();
  if (audience) return `${brand.name} • ${audience}`;
  return brand.name;
}

export function scenesToStoryboard(plan: CreativeOrchestrationPlan): VideoStoryboard {
  const video = plan.video;
  const width = plan.format.width;
  const height = plan.format.height;
  const fps = plan.format.fps;
  const scenes: StoryboardScene[] = (video?.scenes ?? []).map((scene, index) => ({
    id: scene.id || `scene-${index + 1}`,
    title: scene.title,
    purpose: scene.purpose,
    shot: scene.shot,
    camera: scene.camera,
    lighting: scene.lighting,
    subject: scene.subject,
    imagePrompt: scene.imagePrompt,
    negativePrompt: scene.negativePrompt,
    referenceAssetIds: scene.referenceAssetIds,
    continuity: scene.continuity,
    narration: scene.narration,
    onScreen: scene.onScreen,
    durationSeconds: scene.durationSeconds,
    transition: ["cut", "fade", "slide-left", "wipe-left"].includes(scene.transition) ? scene.transition : (index === 0 ? "cut" : "fade"),
    transitionSeconds: scene.transitionSeconds,
    motion: scene.motion,
    motionIntensity: scene.motionIntensity,
  }));
  const durationSeconds = Math.round(scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) * 100) / 100;
  return {
    schema: "squadia.storyboard.v1",
    name: plan.concept.name || plan.format.channel || "Vídeo",
    width,
    height,
    fps,
    durationSeconds,
    scenes,
    subtitles: { enabled: video?.subtitles.enabled !== false, cues: [] },
    audio: { voiceVolume: 1, musicVolume: 0.2, ducking: true },
    metadata: {
      orchestrationPlanId: plan.id,
      mode: video?.mode ?? "programmatic",
      generatedBy: "creative-orchestrator",
    },
  };
}

function buildTasks(input: {
  plan: Omit<CreativeOrchestrationPlan, "tasks">;
  needs: NeedsAnalysis;
  caps: OrchestrationCapabilities;
  spec: CreativePlanSpec;
  providerOps: { image: OrchestrationProvider | null; operation: MediaOperation | "local_compose"; video: OrchestrationProvider | null; videoOperation: MediaOperation | null; narration: OrchestrationProvider | null };
}): CreativePlanTask[] {
  const { plan, needs, caps, spec, providerOps } = input;
  const tasks: CreativePlanTask[] = [];
  const add = (task: CreativePlanTask): void => { tasks.push(task); };
  const maxCents = spec.maxCostCents ?? 0;
  const paidReady = caps.allowPaidProviders && spec.authorizeSpend === true;
  const authorizationFor = (provider: OrchestrationProvider | null) => {
    const auth = providerAuthorization(caps, provider, spec);
    const cost = provider?.costPerCallCents ?? 0;
    const blockedByBudget = cost > 0 && maxCents > 0 && plan.engineBudget.estimatedCostCents + cost > maxCents;
    if (blockedByBudget) return { availability: "requires_authorization" as const, note: `Orçamento máximo (${maxCents}c) seria excedido.` };
    if (provider && cost > 0 && !paidReady) return { availability: "requires_authorization" as const, note: auth.note ?? "Autorização de gasto necessária." };
    return auth;
  };

  const storyboardId = "task-storyboard";
  if (needs.isVideo) {
    add({
      id: storyboardId,
      type: "storyboard",
      title: plan.video?.engine === "threejs" ? "Storyboard 3D + overlay 2D (Three.js × HyperFrames)" : plan.video?.engine === "hyperframes" ? "Storyboard multicenas HTML/GSAP (HyperFrames)" : "Storyboard multicenas e continuidade visual",
      engine: plan.video?.engine === "threejs" ? "threejs" : plan.video?.engine === "hyperframes" ? "hyperframes" : "studio",
      operation: "build_storyboard",
      availability: "local",
      instructions: `${plan.video?.scenes.length ?? 0} cenas com continuidade de paleta, tipografia, referências e enquadramento.`,
      output: "squadia.storyboard.v1",
    });
  }

  // 3D task: Three.js (tempo real/3D programático) ou Blender (fotorreal/simulação) conforme o objetivo.
  if ((needs.wants3d || needs.wantsThreejs) && plan.video?.engine !== "threejs") {
    const useThree = spec.renderEngine === "threejs" ? caps.engines.threejs === true : needs.wantsThreejs && !/blender|\.blend/i.test(plan.concept.bigIdea) && caps.engines.threejs === true;
    const available = useThree ? true : caps.engines.blender;
    add({
      id: "task-3d",
      type: "generate_3d",
      title: useThree ? "Cena 3D Three.js (WebGL2/PBR) + composição HyperFrames" : "Render 3D headless (Blender) do produto/cena",
      engine: useThree ? "threejs" : "blender",
      operation: useThree ? "render_threejs" : "render_3d",
      availability: available ? "available" : "requires_component",
      instructions: plan.concept.bigIdea,
      inputs: plan.visual?.referenceAssetIds ?? [],
      output: useThree ? "PNG/MP4 3D + projeto squadia.3d.scene.v1" : "PNG/MP4 3D ou .blend/GLB",
      fallback: available
        ? { allowed: true, engine: useThree ? "studio" : "studio", reason: "Usar composição 2D se a cena 3D falhar." }
        : { allowed: true, engine: "studio", reason: "Componente 3D não instalado; composição 2D com referências aprovadas (limitação explícita)." },
      estimatedCostCents: 0,
    });
  }

  if (needs.isVideo) {
    const video = plan.video!;
    if (video.mode === "generative" || video.mode === "hybrid") {
      const provider = providerOps.video;
      const operation = providerOps.videoOperation ?? "text_to_video";
      const auth = authorizationFor(provider);
      const sceneCount = Math.max(1, video.scenes.length);
      const perCall = provider?.costPerCallCents ?? 0;
      for (const scene of video.scenes) {
        add({
          id: `task-video-${scene.id}`,
          type: "generate_video",
          title: `Gerar clipe da cena ${scene.id}: ${truncate(scene.title, 40)}`,
          engine: provider?.type === "comfyui" ? "comfyui" : "gateway",
          operation,
          providerId: provider?.id ?? null,
          model: spec.model ?? provider?.models?.[operation] ?? provider?.model ?? null,
          sceneId: scene.id,
          availability: provider ? auth.availability : "unavailable",
          instructions: scene.imagePrompt ?? scene.shot ?? scene.title,
          inputs: scene.referenceAssetIds ?? [],
          output: "clipe MP4",
          fallback: { allowed: plan.engineBudget.allowLocalFallback && !video.mode.includes("generative") ? true : video.mode === "hybrid", engine: "studio", reason: "Fallback para animação programática apenas quando permitido pelo plano." },
          estimatedCostCents: perCall || undefined,
        });
      }
      plan.engineBudget.estimatedCostCents += perCall * sceneCount;
      plan.engineBudget.requiresGenerative = true;
      void auth;
    } else if (plan.video?.engine === "threejs") {
      const sceneCount = Math.max(1, video.scenes.length);
      add({
        id: "task-scene-compose",
        type: "compose_scenes",
        title: "Compor cena 3D Three.js + overlay HTML/CSS/GSAP (HyperFrames)",
        engine: "threejs",
        operation: "compose_threejs",
        availability: caps.engines.threejs === true ? "available" : "requires_component",
        instructions: "Gerar cena 3D original squadia.3d.scene.v1 (PBR, luzes, câmera animada, efeitos) e composição HTML compatível com HyperFrames, com canvas Three.js sincronizado à timeline GSAP pausada e overlay 2D.",
        output: "projeto squadia.3d.scene.v1 + HTML autocontido",
      });
      add({
        id: "task-render-video",
        type: "render_video",
        title: "Renderizar cena Three.js (Chromium headless WebGL2 + FFmpeg)",
        engine: "threejs",
        operation: "render_threejs",
        dependsOn: ["task-scene-compose"],
        availability: caps.engines.hyperframes === true ? "available" : "requires_component",
        instructions: "Render determinístico seek-by-frame com rede bloqueada, validação/lint, consistência preview × render e benchmark opcional; saída MP4/WebM/MOV/GIF ou still de alta resolução.",
        output: "MP4/WebM/MOV/GIF + projeto editável",
        fallback: caps.engines.hyperframes === true ? { allowed: true, engine: "studio", reason: "Fallback para Studio+FFmpeg apenas se o render Three.js/HyperFrames falhar em runtime." } : { allowed: true, engine: "studio", reason: "Componente HyperFrames ausente para render; usar Studio+FFmpeg com limitação explícita." },
      });
      void sceneCount;
    } else if (plan.video?.engine === "hyperframes") {
      const sceneCount = Math.max(1, video.scenes.length);
      add({
        id: "task-scene-compose",
        type: "compose_scenes",
        title: "Compor cenas HTML/CSS/JS/GSAP originais (HyperFrames)",
        engine: "hyperframes",
        operation: "compose_hyperframes",
        availability: caps.engines.hyperframes === true ? "available" : "requires_component",
        instructions: "Gerar composição original squadia.hyperframes.v1 com tipografia animada, formas, dados/gráficos, legendas dinâmicas, transições e ativos aprovados; GSAP local e runtime isolado.",
        output: "projeto squadia.hyperframes.v1 + fonte HTML/CSS/JS",
      });
      add({
        id: "task-render-video",
        type: "render_video",
        title: "Renderizar composição HyperFrames (Chromium headless + FFmpeg)",
        engine: "hyperframes",
        operation: "render_hyperframes",
        dependsOn: ["task-scene-compose"],
        availability: caps.engines.hyperframes === true ? "available" : "requires_component",
        instructions: "Render determinístico seek-by-frame com rede bloqueada por padrão, telemetria desabilitada, validação/lint e consistência preview × render; saída MP4/WebM/MOV/GIF/PNG-sequence.",
        output: "MP4/WebM/MOV/GIF + projeto editável",
        fallback: caps.engines.hyperframes === true ? { allowed: true, engine: "studio", reason: "Fallback para Studio+FFmpeg apenas se o HyperFrames falhar em runtime e o fallback for permitido." } : { allowed: true, engine: "studio", reason: "HyperFrames não instalado; usar Studio+FFmpeg com limitação explícita." },
      });
      // Optional generated stills/references still feed the HyperFrames project.
      const imageOp = providerOps.operation;
      const imageProvider = providerOps.image;
      const imageAuth = imageOp === "local_compose" ? { availability: "local" as const, note: null } : authorizationFor(imageProvider);
      const useGeneratedStills = imageOp !== "local_compose" && imageProvider && (imageAuth.availability === "available" || imageAuth.availability === "local");
      if (useGeneratedStills) {
        for (const scene of video.scenes) {
          add({
            id: `task-scene-${scene.id}`,
            type: "generate_image",
            title: `Gerar still da cena ${scene.id}: ${truncate(scene.title, 40)}`,
            engine: imageProvider.type === "comfyui" ? "comfyui" : "gateway",
            operation: imageOp as string,
            providerId: imageProvider.id,
            model: spec.model ?? imageProvider.models?.[imageOp as string] ?? imageProvider.model ?? null,
            sceneId: scene.id,
            availability: imageAuth.availability,
            instructions: scene.imagePrompt ?? scene.shot ?? scene.title,
            inputs: scene.referenceAssetIds ?? [],
            output: "PNG/JPEG da cena",
            fallback: { allowed: plan.engineBudget.allowLocalFallback, engine: "studio", reason: "Composição local da cena com direção de arte." },
            estimatedCostCents: imageProvider.costPerCallCents || undefined,
          });
        }
        plan.engineBudget.estimatedCostCents += (imageProvider.costPerCallCents ?? 0) * sceneCount;
      }
      // Update the review task dependency is already handled below.
    } else {
      // Programmatic / hybrid: scene stills then animated timeline.
      const imageOp = providerOps.operation;
      const imageProvider = providerOps.image;
      const imageAuth = imageOp === "local_compose" ? { availability: "local" as const, note: null } : authorizationFor(imageProvider);
      const sceneCount = Math.max(1, video.scenes.length);
      const useGeneratedStills = imageOp !== "local_compose" && imageProvider && (imageAuth.availability === "available" || imageAuth.availability === "local");
      if (useGeneratedStills) {
        for (const scene of video.scenes) {
          add({
            id: `task-scene-${scene.id}`,
            type: "generate_image",
            title: `Gerar still da cena ${scene.id}: ${truncate(scene.title, 40)}`,
            engine: imageProvider.type === "comfyui" ? "comfyui" : "gateway",
            operation: imageOp as string,
            providerId: imageProvider.id,
            model: spec.model ?? imageProvider.models?.[imageOp as string] ?? imageProvider.model ?? null,
            sceneId: scene.id,
            availability: imageAuth.availability,
            instructions: scene.imagePrompt ?? scene.shot ?? scene.title,
            inputs: scene.referenceAssetIds ?? [],
            output: "PNG/JPEG da cena",
            fallback: { allowed: plan.engineBudget.allowLocalFallback, engine: "studio", reason: "Composição local da cena com direção de arte." },
            estimatedCostCents: imageProvider.costPerCallCents || undefined,
          });
        }
        plan.engineBudget.estimatedCostCents += (imageProvider.costPerCallCents ?? 0) * sceneCount;
      } else {
        add({
          id: "task-scene-compose",
          type: "compose_scenes",
          title: "Compor cenas programáticas com direção de arte e marca",
          engine: "studio",
          operation: "compose_storyboard",
          availability: "local",
          instructions: "Cenas determinísticas com tipografia OFL, paleta da marca, transições e motion; sem alegação de geração fotorrealista.",
          output: "cenas + storyboard",
        });
      }
      add({
        id: "task-render-video",
        type: "render_video",
        title: "Renderizar vídeo multicenas (FFmpeg)",
        engine: "ffmpeg",
        operation: "render_storyboard_video",
        dependsOn: video.scenes.map((scene) => `task-scene-${scene.id}`),
        availability: caps.engines.ffmpeg ? "available" : "requires_component",
        instructions: "Transições, motion, legendas e trilha; codificação H.264/VP9 com fallback CPU.",
        output: "MP4/WebM + SRT/VTT",
      });
    }
    if (video.audio.narrationEnabled) {
      const narrationProvider = providerOps.narration;
      const narrationAvailable = caps.engines.piper || Boolean(narrationProvider);
      const narrationAuth = narrationProvider && !caps.engines.piper ? authorizationFor(narrationProvider) : { availability: "local" as const, note: null };
      add({
        id: "task-narration",
        type: "voiceover",
        title: "Sintetizar narração",
        engine: caps.engines.piper ? "piper" : narrationProvider ? "gateway" : "local",
        operation: "voiceover",
        providerId: narrationProvider?.id ?? null,
        availability: narrationAvailable ? narrationAuth.availability : "requires_component",
        instructions: video.scenes.map((scene) => scene.narration).filter(Boolean).join(" "),
        output: "áudio de narração",
        fallback: { allowed: true, engine: "subtitles", reason: "Entregar com legendas se TTS não estiver disponível." },
        estimatedCostCents: narrationProvider?.costPerCallCents || undefined,
      });
      if (narrationProvider && !caps.engines.piper) plan.engineBudget.estimatedCostCents += narrationProvider.costPerCallCents ?? 0;
    }
    if (video.audio.musicEnabled) {
      add({
        id: "task-music",
        type: "music",
        title: "Gerar trilha original procedural",
        engine: "ffmpeg",
        operation: "procedural_music",
        availability: caps.engines.ffmpeg ? "local" : "requires_component",
        instructions: `Trilha original gerada localmente (${video.audio.musicMood}), sem royalties de terceiros.`,
        output: "WAV/MP3",
      });
    }
    add({
      id: "task-video-review",
      type: "review_video",
      title: "Revisão visual/audiovisual de frames + continuidade temporal",
      engine: "studio",
      operation: "review_visual",
      dependsOn: ["task-render-video"],
      availability: "local",
      instructions: plan.quality.requireMultimodalReview ? "Revisão multimodal obrigatória (modo premium)." : "Revisão determinística + scene graph + multimodal quando disponível.",
      output: "relatório de qualidade",
    });
  } else {
    const op = providerOps.operation;
    const provider = providerOps.image;
    if ((needs.wants3d || needs.wantsThreejs) && (caps.engines.blender || caps.engines.threejs === true)) {
      add({
        id: "task-compose-2d",
        type: "compose",
        title: "Compor peça 2D com render 3D e tipografia/CTA",
        engine: "studio",
        operation: "compose",
        dependsOn: ["task-3d"],
        availability: "local",
        instructions: "Integrar render 3D como hero visual preservando logo, texto e CTA em camadas vetoriais.",
        output: "squadia.studio.v1",
      });
    } else if (op === "local_compose") {
      if (needs.wantsFoto) {
        add({
          id: "task-generate-image",
          type: "generate_image",
          title: "Gerar visual fotorrealista (provedor ausente)",
          engine: "gateway",
          operation: "text_to_image",
          providerId: null,
          availability: "unavailable",
          instructions: plan.concept.bigIdea,
          inputs: plan.visual?.referenceAssetIds ?? [],
          output: "imagem fotorrealista gerada",
          fallback: { allowed: false, engine: "studio", reason: "Composição local não substitui silenciosamente geração fotorrealista." },
        });
      }
      add({
        id: "task-compose",
        type: "compose",
        title: "Compor peça em camadas com direção de arte e marca",
        engine: "studio",
        operation: "compose",
        availability: "local",
        instructions: plan.concept.bigIdea,
        output: "squadia.studio.v1",
      });
    } else {
      const auth = authorizationFor(provider);
      add({
        id: "task-generate-image",
        type: "generate_image",
        title: `Gerar visual (${op})`,
        engine: provider?.type === "comfyui" ? "comfyui" : "gateway",
        operation: op,
        providerId: provider?.id ?? null,
        model: spec.model ?? provider?.models?.[op] ?? provider?.model ?? null,
        availability: provider ? auth.availability : "unavailable",
        instructions: plan.concept.bigIdea,
        inputs: plan.visual?.referenceAssetIds ?? [],
        output: "imagem de cena/fundo",
        fallback: { allowed: plan.engineBudget.allowLocalFallback, engine: "studio", reason: "Composição determinística local; limitação explícita." },
        estimatedCostCents: provider?.costPerCallCents || undefined,
      });
      if (provider) plan.engineBudget.estimatedCostCents += provider.costPerCallCents ?? 0;
      add({
        id: "task-compose",
        type: "compose",
        title: "Compor peça com texto, logo, produto e CTA fiéis",
        engine: "studio",
        operation: "compose",
        dependsOn: ["task-generate-image"],
        availability: "local",
        instructions: "Tipografia/logo/CTA/produto em camadas determinísticas; visual gerado apenas como cena/fundo.",
        output: "squadia.studio.v1",
      });
    }
  }
  add({
    id: "task-render",
    type: "render",
    title: needs.isVideo ? "Renderizar vídeo final" : "Renderizar imagem final",
    engine: needs.isVideo ? "ffmpeg" : "studio",
    operation: needs.isVideo ? "render_video" : "render_image",
    dependsOn: needs.isVideo ? [] : tasks.filter((task) => task.type === "compose").map((task) => task.id),
    availability: "local",
    instructions: "Render real com Skia/FFmpeg; arquivo verificado tecnicamente.",
    output: needs.isVideo ? "MP4/WebM" : "PNG/JPEG/WebP",
  });
  add({
    id: "task-review",
    type: "review",
    title: "Revisão de qualidade híbrida e gate",
    engine: "studio",
    operation: "review_visual",
    dependsOn: ["task-render"],
    availability: "local",
    instructions: plan.quality.requireMultimodalReview ? "Multimodal obrigatória; sem provedor de visão o material fica pendente de revisão." : "Rubrica determinística + scene graph + multimodal/OCR quando disponível.",
    output: "score, críticas e sugestões",
  });
  add({
    id: "task-deliver",
    type: "export",
    title: "Entregar artefatos finais e projeto editável",
    engine: "studio",
    operation: "deliver",
    dependsOn: ["task-review"],
    availability: "local",
    instructions: "Artifact Manager + biblioteca + projeto versionado/OTIO + metadados de proveniência/lineage.",
    output: "artefato final + projeto editável",
  });
  return tasks;
}

function normalizeSceneFromLlm(raw: unknown, index: number, fallback: CreativeScenePlan, input: {
  styleSuffix: string;
  negative: string;
  referenceAssetIds: string[];
  seedBase: number;
  palette: string[];
  fonts: { heading: string; body: string };
}): CreativeScenePlan {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const onScreenRaw = record.onScreen && typeof record.onScreen === "object" && !Array.isArray(record.onScreen) ? record.onScreen as Record<string, unknown> : {};
  const text = (value: unknown, max: number) => asString(value).slice(0, max) || undefined;
  const transitionRaw = asString(record.transition);
  const motionRaw = asString(record.motion);
  const duration = typeof record.durationSeconds === "number" && Number.isFinite(record.durationSeconds)
    ? clampNumber(record.durationSeconds, 0.4, 30)
    : fallback.durationSeconds;
  const title = text(record.title ?? onScreenRaw.title, 90) ?? fallback.title;
  const imagePrompt = text(record.imagePrompt, 1200) ?? fallback.imagePrompt;
  return {
    id: text(record.id, 60) ?? fallback.id ?? `scene-${index + 1}`,
    title,
    purpose: text(record.purpose, 40) ?? fallback.purpose,
    shot: text(record.shot, 300) ?? fallback.shot,
    camera: text(record.camera, 200) ?? fallback.camera,
    lighting: text(record.lighting, 200) ?? fallback.lighting,
    subject: text(record.subject, 200) ?? fallback.subject,
    narration: text(record.narration, 700) ?? fallback.narration,
    onScreen: {
      title: text(onScreenRaw.title ?? record.title, 100) ?? fallback.onScreen.title,
      subtitle: text(onScreenRaw.subtitle, 160) ?? fallback.onScreen.subtitle,
      body: text(onScreenRaw.body, 220) ?? fallback.onScreen.body,
      eyebrow: text(onScreenRaw.eyebrow, 80) ?? fallback.onScreen.eyebrow,
      badge: text(onScreenRaw.badge, 60) ?? fallback.onScreen.badge,
      cta: text(onScreenRaw.cta ?? record.cta, 60) ?? fallback.onScreen.cta,
    },
    durationSeconds: duration,
    transition: ["cut", "fade", "slide-left", "wipe-left"].includes(transitionRaw) ? transitionRaw as CreativeScenePlan["transition"] : fallback.transition,
    transitionSeconds: typeof record.transitionSeconds === "number" ? clampNumber(record.transitionSeconds, 0.05, 2) : fallback.transitionSeconds,
    motion: ["none", "fade", "slide-up", "slide-left", "zoom", "pulse"].includes(motionRaw) ? motionRaw as CreativeScenePlan["motion"] : fallback.motion,
    motionIntensity: typeof record.motionIntensity === "number" ? clampNumber(record.motionIntensity, 0, 2) : fallback.motionIntensity,
    imagePrompt: imagePrompt ? `${imagePrompt}. ${input.styleSuffix}`.slice(0, 1400) : fallback.imagePrompt,
    negativePrompt: text(record.negativePrompt, 600) ?? input.negative,
    referenceAssetIds: fallback.referenceAssetIds,
    continuity: {
      seed: (input.seedBase + index) % 2_147_483_647,
      palette: input.palette,
      fonts: input.fonts,
      characterRefs: input.referenceAssetIds,
    },
  };
}

function extractJsonPayload(text: string): Record<string, unknown> | null {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const candidates = [cleaned];
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(cleaned.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // try next
    }
  }
  return null;
}

function buildLlmPrompt(input: OrchestrationInput, plan: CreativeOrchestrationPlan, needs: NeedsAnalysis): { systemPrompt: string; prompt: string } {
  const format = plan.format;
  const providerLines = input.capabilities.providers
    .filter((provider) => provider.available)
    .map((provider) => `- ${provider.id} (${provider.type}): ${provider.operations.join(", ")}; custo ${provider.costPerCallCents ?? 0}c/chamada; referência visual=${provider.supportsVisualReference ? "sim" : "não"}`);
  const systemPrompt = "Você é um diretor criativo sênior (Creative Director + Art Director + Motion Designer + Copywriter). Planeje campanhas e peças com conceito, direção de arte, copy, cinematografia e storyboard estruturados. Responda SOMENTE JSON válido, sem markdown.";
  const prompt = [
    "Elabore um plano criativo profissional em JSON para a produção abaixo. Não escolha engines/provedores fora da lista de capacidades; o orquestrador validará as tarefas.",
    "Formato JSON esperado:",
    '{"concept":{"name":"...","bigIdea":"...","narrative":"...","tone":"...","visualStyle":"...","composition":"...","photography":{"subject":"","lighting":"","framing":"","lens":"","colorTreatment":""},"cinematography":{"cameraStyle":"","movement":"","pacing":"","colorGrading":""}},"copy":{"headline":"...","body":"...","callToAction":"...","supporting":"...","alternatives":["..."]},"video":{"musicMood":"...","scenes":[{"id":"scene-1","title":"...","purpose":"hook|value|proof|cta","shot":"...","camera":"...","lighting":"...","subject":"...","narration":"...","imagePrompt":"...","durationSeconds":1.5,"transition":"cut|fade|slide-left|wipe-left","motion":"fade|slide-up|slide-left|zoom|pulse|none","onScreen":{"title":"...","subtitle":"","body":"","eyebrow":"","cta":""}}]},"reviewCriteria":["..."],"risks":["..."]}',
    `Briefing: ${JSON.stringify(input.brief)}`,
    `Formato: kind=${format.kind}; ${format.width}x${format.height}; fps=${format.fps}; duração=${format.durationMs}ms; canal=${format.channel ?? "não informado"}.`,
    `Marca: ${input.brand.name}; paleta=${JSON.stringify(input.brand.palette)}; fontes=${JSON.stringify(input.brand.fonts)}.`,
    `Direção de arte base: segmento=${input.artDirection.segmentLabel}; conceito=${input.artDirection.conceptName}; estilo=${input.artDirection.visualLanguage.style}; layout=${input.artDirection.composition.layoutStyle}; fotografia=${JSON.stringify(input.artDirection.photography)}; motion=${JSON.stringify(input.artDirection.motion)}.`,
    `Memória criativa (tokens de estilo): ${plan.constraints.memoryTokens.join(" | ") || "nenhuma"}.`,
    `Qualidade: ${plan.quality.tier} (threshold ${plan.quality.threshold}; revisão multimodal obrigatória=${plan.quality.requireMultimodalReview}).`,
    `Necessidades detectadas: vídeo=${needs.isVideo}; vídeo generativo=${needs.wantsGenerativeVideo}; 3D=${needs.wants3d}; 3D tempo real Three.js=${needs.wantsThreejs}; fotorrealismo=${needs.wantsFoto}; narração=${needs.wantsNarration}; trilha=${needs.wantsMusic}; operação de edição=${needs.editOperation ?? "nenhuma"}; HyperFrames=${needs.wantsHyperframes}.`,
    `Capacidades locais: Studio/Skia=${input.capabilities.engines.studio}; FFmpeg=${input.capabilities.engines.ffmpeg}; Blender=${input.capabilities.engines.blender}; Three.js=${input.capabilities.engines.threejs === true}; ComfyUI=${input.capabilities.engines.comfyui}; Piper TTS=${input.capabilities.engines.piper}; HyperFrames=${input.capabilities.engines.hyperframes === true}.`,
    `Provedores externos disponíveis:\n${providerLines.join("\n") || "- nenhum"}`,
    "Regras: preserve fidelidade de marca (paleta/fontes do brand kit); não inclua texto/letras/logotipo dentro de prompts de imagem/vídeo generativo; texto/logo/CTA serão compostos em camadas determinísticas; para vídeo, crie cenas com continuidade visual e duração total próxima à solicitada; evite clichês e templates repetidos; seja específico e executável.",
  ].join("\n");
  return { systemPrompt, prompt };
}

/**
 * Builds the creative orchestration plan. When an LLM planner is configured
 * (and budget/authorization permit), uses it for creative direction, copy and
 * storyboard; always validates structure and selects engines from real
 * capabilities. Falls back deterministically and records that honestly.
 */
export async function orchestrateCreativePlan(input: OrchestrationInput): Promise<CreativeOrchestrationPlan> {
  const format = inferCreativeFormat(input.brief, input.spec);
  const quality = pickQuality(input.spec);
  const needs = analyzeNeeds(input.brief, format, input.spec);
  const plan = input.artDirection;
  const brand = input.brand;
  const palette = { ...plan.color.palette } as unknown as Record<string, string>;
  const fonts = { heading: plan.typography.headingFont || brand.fonts.heading, body: plan.typography.bodyFont || brand.fonts.body };
  const memory = input.memory ?? {};
  const styleTokens = [...new Set([...(memory.styleTokens ?? []), ...(input.referenceVideo?.styleTokens ?? [])])].slice(0, 16);
  const negativeTokens = [...(memory.negativeTokens ?? [])].slice(0, 8);
  const referenceAssetIds = [...new Set(memory.referenceAssetIds ?? [])].slice(0, 30);
  const seedBase = stableSeed(`${input.companyId ?? brand.companyId}|${input.brief.objective}|${plan.seed ?? plan.conceptName}`);
  const headline = truncate(input.brief.headline || input.brief.product || brand.name || "Sua marca", 120);
  const body = truncate(input.brief.body || (input.brief.offer ? `Oferta especial: ${input.brief.offer}` : input.brief.audience ? `Feito para ${input.brief.audience}.` : plan.creativeConcept), 400);
  const callToAction = truncate(input.brief.callToAction || "Saiba mais", 40);
  const styleSuffix = `estilo ${plan.visualLanguage.style}, ${plan.photography.lighting}, ${plan.photography.framing}${styleTokens.length ? `, ${styleTokens.slice(0, 3).join(", ")}` : ""}, sem texto, sem letras, sem logotipo`;
  const negative = [input.brief.negativePrompt, ...negativeTokens, "texto, letras, tipografia, logotipo inventado, marca d'água, assinatura"].filter(Boolean).join(", ");
  const requestedVideoMode: CreativeVideoMode = input.spec.videoMode ?? "auto";
  let videoMode: "generative" | "programmatic" | "hybrid" = "programmatic";
  if (needs.isVideo) {
    const videoProvider = providerForOperation(input.capabilities, "text_to_video", input.spec) ?? providerForOperation(input.capabilities, "image_to_video", input.spec);
    const paidReady = !videoProvider || (videoProvider.costPerCallCents ?? 0) === 0 || (input.capabilities.allowPaidProviders && input.spec.authorizeSpend === true);
    if (requestedVideoMode === "generative" || needs.wantsGenerativeVideo) videoMode = "generative";
    else if (requestedVideoMode === "hybrid") videoMode = "hybrid";
    else if (requestedVideoMode === "programmatic") videoMode = "programmatic";
    else videoMode = videoProvider && paidReady ? "generative" : "programmatic";
  }
  const explicitHyperframes = input.spec.renderEngine === "hyperframes";
  const useHyperframes = needs.isVideo && videoMode !== "generative" && input.spec.renderEngine !== "studio" && (explicitHyperframes || (needs.wantsHyperframes && input.capabilities.engines.hyperframes === true));
  const explicitThreejs = input.spec.renderEngine === "threejs";
  const explicitBlender = /blender|\.blend/i.test([input.brief.objective, input.brief.product, input.brief.body].filter(Boolean).join(" "));
  const threeCapable = input.capabilities.engines.threejs === true;
  const useThreejs = !useHyperframes && needs.isVideo && videoMode !== "generative" && input.spec.renderEngine !== "studio" && (explicitThreejs || (threeCapable && needs.wantsThreejs && !explicitBlender));
  const canGenerateKeyframes = Boolean(providerForOperation(input.capabilities, "text_to_image", input.spec) || providerForOperation(input.capabilities, "image_to_image", input.spec));
  const videoProviderOperation: MediaOperation | null = needs.isVideo && (videoMode === "generative" || videoMode === "hybrid")
    ? (providerForOperation(input.capabilities, "image_to_video", input.spec) && (canGenerateKeyframes || referenceAssetIds.length > 0)
        ? "image_to_video"
        : providerForOperation(input.capabilities, "text_to_video", input.spec)
          ? "text_to_video"
          : "text_to_video")
    : null;
  const videoProvider = videoProviderOperation ? providerForOperation(input.capabilities, videoProviderOperation, input.spec) : null;
  const imageOperation: MediaOperation | "local_compose" = needs.editOperation
    ? (providerForOperation(input.capabilities, needs.editOperation, input.spec) ? needs.editOperation : "local_compose")
    : referenceAssetIds.length > 0 && providerForOperation(input.capabilities, "image_to_image", input.spec)
      ? "image_to_image"
      : providerForOperation(input.capabilities, "text_to_image", input.spec)
        ? "text_to_image"
        : "local_compose";
  const imageProvider = imageOperation !== "local_compose" ? providerForOperation(input.capabilities, imageOperation, input.spec) : null;
  const narrationProvider = (() => {
    if (!needs.isVideo) return null;
    const tts = input.capabilities.providers.filter((provider) => provider.available && provider.kind === "tts");
    const sorted = [...tts].sort((a, b) => (a.costPerCallCents ?? 0) - (b.costPerCallCents ?? 0));
    return sorted[0] ?? null;
  })();

  const scenes = needs.isVideo
    ? buildScenePlans({ brief: input.brief, plan, brand, format, memoryTokens: styleTokens, styleReferenceIds: referenceAssetIds, seedBase, referenceVideo: input.referenceVideo ?? null })
    : [];
  const limitations: string[] = [];
  if (input.referenceVideo) {
    limitations.push(`Plano original orientado por referência audiovisual${input.referenceVideo.analysisId ? ` (análise ${input.referenceVideo.analysisId})` : ""}: ritmo, câmera, iluminação e transições foram adaptados como técnica; conteúdo, copy e ativos são originais, sem cópia de material protegido.`);
    for (const limitation of input.referenceVideo.limitations ?? []) {
      if (limitation) limitations.push(limitation.slice(0, 300));
    }
  }
  if (needs.wants3d && !input.capabilities.engines.blender) {
    limitations.push("Blender não está instalado; a tarefa 3D fica disponível para instalação sob demanda e a produção usa composição 2D com limitação explícita.");
  }
  if (needs.isVideo && (videoMode === "generative" || needs.wantsGenerativeVideo) && !videoProvider) {
    limitations.push("Vídeo generativo solicitado/necessário, mas nenhum provedor de vídeo está disponível; o material não pode ser aprovado como vídeo generativo (pendente de revisão/provedor).");
  }
  if (input.brief.requiresPhotorealism && imageOperation === "local_compose") {
    limitations.push("Fotorrealismo solicitado sem provedor de imagem disponível; composição determinística local não substitui geração fotorrealista.");
  }
  if (needs.isVideo && videoMode === "programmatic") {
    limitations.push(useThreejs
      ? "Vídeo programático 3D em Three.js + composição HTML/CSS/GSAP renderizada por Chromium headless WebGL2 + FFmpeg — distinto de vídeo generativo por IA."
      : useHyperframes
      ? "Vídeo programático composto em HTML/CSS/JS/GSAP pelo HyperFrames (Chromium headless + FFmpeg) — distinto de vídeo generativo por IA."
      : "Vídeo programático (animações sobre cenas compostas) — distinto de vídeo generativo por IA.");
  }
  if (needs.wantsThreejs) {
    limitations.push("Three.js é usado como camada 3D programática em tempo real (WebGL2, sem CDN); Blender permanece a opção para fotorrealismo/simulação física e o pipeline híbrido Blender → GLB → Three.js → HyperFrames → FFmpeg é suportado.");
  }
  if (needs.isVideo && needs.wantsHyperframes && input.capabilities.engines.hyperframes !== true) {
    limitations.push(explicitHyperframes
      ? "HyperFrames solicitado explicitamente, mas o componente hyperframes não está instalado; instale-o com autorização para renderizar (nenhuma substituição silenciosa)."
      : "HyperFrames não está instalado; a produção programática segue com Studio/Skia + FFmpeg (instale o componente hyperframes para motion design HTML/GSAP).");
  }
  if (quality.requireMultimodalReview && (input.capabilities.textProviders ?? []).length === 0 && input.capabilities.providers.every((provider) => provider.kind !== "vision" && provider.kind !== "multimodal")) {
    limitations.push("Modo premium exige revisão multimodal; sem provedor de visão o material ficará pendente de revisão.");
  }

  let planning: CreativeOrchestrationPlan["planning"] = { method: "rules", providerId: null, model: null, fallbackReason: null };
  let conceptOverride: Partial<CreativeOrchestrationPlan["concept"]> | null = null;
  let copyOverride: Partial<CreativeOrchestrationPlan["copy"]> | null = null;
  let reviewCriteria: string[] = [
    "Estética, composição, hierarquia visual e legibilidade",
    "Fidelidade ao briefing, oferta e chamada para ação",
    "Fidelidade à marca (paleta, tipografia, logo)",
    "Realismo/artefatos de geração quando aplicável",
    "Consistência visual e continuidade temporal entre cenas",
    "Qualidade técnica audiovisual (dimensões, fps, duração, áudio/legendas)",
  ];
  const risks: string[] = [];
  if (input.llm) {
    const draftPlan: CreativeOrchestrationPlan = {
      schema: "squadia.creative-plan.v1",
      id: newId(),
      companyId: input.companyId ?? brand.companyId,
      createdAt: nowIso(),
      objective: input.brief.objective,
      format,
      quality,
      concept: {
        name: plan.name,
        bigIdea: plan.creativeConcept,
        narrative: `${headline}. ${body}`,
        tone: input.brief.tone ?? plan.visualLanguage.style,
        visualStyle: plan.visualLanguage.style,
        composition: plan.composition.layoutStyle,
        photography: { ...plan.photography },
        cinematography: {
          cameraStyle: plan.motion.camera,
          movement: plan.motion.camera,
          pacing: plan.motion.pacing,
          transitions: plan.motion.transitions,
          colorGrading: plan.photography.colorTreatment,
        },
        motion: { pacing: plan.motion.pacing, typographyAnimation: plan.motion.typographyAnimation, transitions: plan.motion.transitions },
        typography: fonts,
        color: { palette, mode: plan.color.mode },
      },
      copy: { headline, body, callToAction },
      video: needs.isVideo ? {
        mode: videoMode,
        engine: useThreejs ? "threejs" : useHyperframes ? "hyperframes" : "studio",
        requestedMode: requestedVideoMode,
        aspectRatio: format.orientation === "portrait" ? "9:16" : format.orientation === "square" ? "1:1" : "16:9",
        scenes,
        subtitles: { enabled: true, burnIn: true },
        audio: {
          narrationEnabled: needs.wantsNarration || scenes.some((scene) => scene.narration.trim().length > 0),
          musicEnabled: needs.wantsMusic,
          musicSource: "procedural-original",
          musicMood: input.brief.mood ?? input.brief.tone ?? plan.motion.pacing,
          voiceLanguage: input.brief.language ?? brand.language ?? "pt-BR",
        },
        continuity: { seedBase, palette: [palette.primary, palette.accent, palette.background].filter(Boolean), fonts, referenceAssetIds, notes: styleTokens },
      } : undefined,
      visual: !needs.isVideo ? {
        mode: needs.wants3d && input.capabilities.engines.blender ? "3d_hybrid" : imageOperation === "local_compose" ? "procedural" : referenceAssetIds.length > 0 ? "referenced" : "generative",
        operation: imageOperation,
        supportedOperations: ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "segmentation"],
        editOperation: needs.editOperation,
        sceneSpecs: [{ purpose: "hero", prompt: `${plan.imagery?.assetPrompts?.[0]?.prompt ?? plan.photography.subject}${styleTokens.length ? `, ${styleTokens.join(", ")}` : ""}`, negativePrompt: negative }],
        referenceAssetIds,
        requiresGenerative: needs.wantsFoto,
      } : undefined,
      tasks: [],
      engineBudget: {
        maxCostCents: input.spec.maxCostCents ?? 0,
        estimatedCostCents: 0,
        authorizeSpend: input.spec.authorizeSpend === true,
        externalProvidersEnabled: input.capabilities.externalProvidersEnabled,
        allowLocalFallback: input.spec.allowLocalFallback !== false,
        requiresGenerative: needs.wantsFoto || (needs.isVideo && videoMode === "generative"),
      },
      constraints: {
        brandName: brand.name,
        palette,
        fonts,
        mandatoryElements: input.brief.mandatoryElements ?? [],
        forbiddenElements: input.brief.forbiddenElements ?? [],
        mandatoryText: input.brief.mandatoryText ?? [],
        forbiddenText: input.brief.forbiddenText ?? [],
        keywords: input.brief.keywords ?? [],
        references: input.brief.references ?? [],
        memoryTokens: styleTokens,
      },
      reviewCriteria,
      risks,
      limitations,
      planning,
    };
    void draftPlan;
    try {
      const { systemPrompt, prompt } = buildLlmPrompt(input, {
        ...draftPlan,
        concept: draftPlan.concept,
        copy: draftPlan.copy,
        video: draftPlan.video,
      } as CreativeOrchestrationPlan, needs);
      const response = await input.llm.generate({ prompt, systemPrompt, maxTokens: 3000 });
      const parsed = extractJsonPayload(response.text);
      if (!parsed) {
        planning = { method: "rules", providerId: response.providerId, model: response.model, fallbackReason: "LLM respondeu sem JSON válido; usando planejamento determinístico." };
      } else {
        const conceptRaw = parsed.concept && typeof parsed.concept === "object" ? parsed.concept as Record<string, unknown> : {};
        const copyRaw = parsed.copy && typeof parsed.copy === "object" ? parsed.copy as Record<string, unknown> : {};
        const photoRaw = conceptRaw.photography && typeof conceptRaw.photography === "object" ? conceptRaw.photography as Record<string, unknown> : {};
        const cinemaRaw = conceptRaw.cinematography && typeof conceptRaw.cinematography === "object" ? conceptRaw.cinematography as Record<string, unknown> : {};
        conceptOverride = {
          name: asString(conceptRaw.name).slice(0, 120) || undefined,
          bigIdea: asString(conceptRaw.bigIdea).slice(0, 1200) || undefined,
          narrative: asString(conceptRaw.narrative).slice(0, 2000) || undefined,
          tone: asString(conceptRaw.tone).slice(0, 200) || undefined,
          visualStyle: asString(conceptRaw.visualStyle).slice(0, 300) || undefined,
          composition: asString(conceptRaw.composition).slice(0, 300) || undefined,
          photography: {
            subject: asString(photoRaw.subject).slice(0, 300) || plan.photography.subject,
            lighting: asString(photoRaw.lighting).slice(0, 200) || plan.photography.lighting,
            framing: asString(photoRaw.framing).slice(0, 200) || plan.photography.framing,
            lens: asString(photoRaw.lens).slice(0, 120) || plan.photography.lens,
            colorTreatment: asString(photoRaw.colorTreatment).slice(0, 200) || plan.photography.colorTreatment,
          },
          cinematography: {
            cameraStyle: asString(cinemaRaw.cameraStyle).slice(0, 200) || plan.motion.camera,
            movement: asString(cinemaRaw.movement).slice(0, 200) || plan.motion.camera,
            pacing: asString(cinemaRaw.pacing).slice(0, 60) || plan.motion.pacing,
            transitions: asStringArray(cinemaRaw.transitions).slice(0, 6),
            colorGrading: asString(cinemaRaw.colorGrading).slice(0, 200) || plan.photography.colorTreatment,
          },
        };
        const llmHeadline = asString(copyRaw.headline).slice(0, 120);
        const llmBody = asString(copyRaw.body).slice(0, 400);
        const llmCta = asString(copyRaw.callToAction).slice(0, 40);
        copyOverride = {
          ...(llmHeadline ? { headline: llmHeadline } : {}),
          ...(llmBody ? { body: llmBody } : {}),
          ...(llmCta ? { callToAction: llmCta } : {}),
          ...(asString(copyRaw.supporting) ? { supporting: asString(copyRaw.supporting).slice(0, 300) } : {}),
          alternatives: asStringArray(copyRaw.alternatives).slice(0, 5),
        };
        const videoRaw = parsed.video && typeof parsed.video === "object" ? parsed.video as Record<string, unknown> : null;
        if (needs.isVideo && videoRaw && Array.isArray(videoRaw.scenes) && videoRaw.scenes.length > 0) {
          const rawScenes = videoRaw.scenes.slice(0, 8);
          const normalized = rawScenes.map((rawScene, index) => normalizeSceneFromLlm(rawScene, index, scenes[Math.min(index, scenes.length - 1)] ?? scenes[0]!, {
            styleSuffix,
            negative,
            referenceAssetIds,
            seedBase,
            palette: [palette.primary, palette.accent, palette.background].filter(Boolean) as string[],
            fonts,
          }));
          // Scale durations to the requested total duration so the plan respects the brief.
          const totalTarget = Math.max(1, format.durationMs / 1000);
          const rawTotal = normalized.reduce((sum, scene) => sum + scene.durationSeconds, 0) || 1;
          const scaled = normalized.map((scene) => ({ ...scene, durationSeconds: Math.max(0.4, Math.round(scene.durationSeconds * (totalTarget / rawTotal) * 100) / 100) }));
          const fixedTotal = scaled.reduce((sum, scene) => sum + scene.durationSeconds, 0);
          const last = scaled[scaled.length - 1]!;
          last.durationSeconds = Math.max(0.4, Math.round((last.durationSeconds + (totalTarget - fixedTotal)) * 100) / 100);
          scenes.splice(0, scenes.length, ...scaled);
        }
        const llmCriteria = asStringArray(parsed.reviewCriteria).slice(0, 12);
        if (llmCriteria.length > 0) reviewCriteria = llmCriteria;
        risks.push(...asStringArray(parsed.risks).slice(0, 8));
        planning = { method: "llm", providerId: response.providerId, model: response.model, fallbackReason: null, rawSummary: { conceptName: conceptOverride.name ?? null, sceneCount: scenes.length } };
      }
    } catch (err) {
      planning = { method: "rules", providerId: input.llm.providerId ?? null, model: input.llm.model ?? null, fallbackReason: `Planejamento por LLM indisponível (${errorMessageOf(err)}); usando planejamento determinístico.` };
      limitations.push("Planejamento criativo por LLM indisponível nesta execução; usado planejamento determinístico por regras.");
    }
  }

  const mergedConcept: CreativeOrchestrationPlan["concept"] = {
    name: conceptOverride?.name || plan.name,
    bigIdea: conceptOverride?.bigIdea || plan.creativeConcept,
    narrative: conceptOverride?.narrative || `${headline}. ${body}`,
    tone: conceptOverride?.tone || input.brief.tone || plan.visualLanguage.style,
    visualStyle: conceptOverride?.visualStyle || plan.visualLanguage.style,
    composition: conceptOverride?.composition || plan.composition.layoutStyle,
    photography: conceptOverride?.photography ?? { ...plan.photography },
    cinematography: conceptOverride?.cinematography ?? {
      cameraStyle: plan.motion.camera,
      movement: plan.motion.camera,
      pacing: plan.motion.pacing,
      transitions: plan.motion.transitions,
      colorGrading: plan.photography.colorTreatment,
    },
    motion: { pacing: plan.motion.pacing, typographyAnimation: plan.motion.typographyAnimation, transitions: plan.motion.transitions },
    typography: fonts,
    color: { palette, mode: plan.color.mode },
  };
  const mergedCopy: CreativeOrchestrationPlan["copy"] = {
    headline: copyOverride?.headline || headline,
    body: copyOverride?.body || body,
    callToAction: copyOverride?.callToAction || callToAction,
    supporting: copyOverride?.supporting,
    alternatives: copyOverride?.alternatives,
  };

  const planOut: CreativeOrchestrationPlan = {
    schema: "squadia.creative-plan.v1",
    id: newId(),
    companyId: input.companyId ?? brand.companyId,
    createdAt: nowIso(),
    objective: input.brief.objective,
    format,
    quality,
    concept: mergedConcept,
    copy: mergedCopy,
    video: needs.isVideo ? {
      mode: videoMode,
      engine: useThreejs ? "threejs" : useHyperframes ? "hyperframes" : "studio",
      requestedMode: requestedVideoMode,
      aspectRatio: format.orientation === "portrait" ? "9:16" : format.orientation === "square" ? "1:1" : "16:9",
      scenes,
      subtitles: { enabled: true, burnIn: true },
      audio: {
        narrationEnabled: needs.wantsNarration || scenes.some((scene) => scene.narration.trim().length > 0),
        musicEnabled: needs.wantsMusic,
        musicSource: "procedural-original",
        musicMood: input.brief.mood ?? input.brief.tone ?? plan.motion.pacing,
        voiceLanguage: input.brief.language ?? brand.language ?? "pt-BR",
      },
      continuity: {
        seedBase,
        palette: [palette.primary, palette.accent, palette.background].filter(Boolean) as string[],
        fonts,
        referenceAssetIds,
        notes: styleTokens,
      },
    } : undefined,
    visual: {
      mode: needs.wants3d && input.capabilities.engines.blender
        ? "3d_hybrid"
        : needs.isVideo
          ? (imageOperation === "local_compose" ? "procedural" : referenceAssetIds.length > 0 ? "referenced" : "generative")
          : imageOperation === "local_compose" ? "procedural" : referenceAssetIds.length > 0 ? "referenced" : "generative",
      operation: imageOperation,
      supportedOperations: ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "segmentation"],
      editOperation: needs.editOperation,
      sceneSpecs: needs.isVideo
        ? scenes.map((scene) => ({ purpose: scene.id, prompt: scene.imagePrompt ?? "", negativePrompt: scene.negativePrompt ?? negative }))
        : [{
            purpose: "hero",
            prompt: `${plan.imagery?.assetPrompts?.[0]?.prompt ?? plan.photography.subject}, ${mergedConcept.bigIdea}${styleTokens.length ? `, ${styleTokens.join(", ")}` : ""}, sem texto, sem letras, sem logotipo`.slice(0, 1800),
            negativePrompt: negative,
          }],
      referenceAssetIds,
      requiresGenerative: needs.isVideo ? false : needs.wantsFoto,
    },
    tasks: [],
    engineBudget: {
      maxCostCents: input.spec.maxCostCents ?? 0,
      estimatedCostCents: 0,
      authorizeSpend: input.spec.authorizeSpend === true,
      externalProvidersEnabled: input.capabilities.externalProvidersEnabled,
      allowLocalFallback: input.spec.allowLocalFallback !== false,
      requiresGenerative: needs.wantsFoto || (needs.isVideo && videoMode === "generative" && needs.wantsGenerativeVideo) || false,
    },
    constraints: {
      brandName: brand.name,
      palette,
      fonts,
      mandatoryElements: input.brief.mandatoryElements ?? [],
      forbiddenElements: input.brief.forbiddenElements ?? [],
      mandatoryText: input.brief.mandatoryText ?? [],
      forbiddenText: input.brief.forbiddenText ?? [],
      keywords: input.brief.keywords ?? [],
      references: input.brief.references ?? [],
      memoryTokens: styleTokens,
    },
    reviewCriteria,
    risks: [...new Set(risks)],
    limitations: [...new Set(limitations)],
    planning,
    ...(input.referenceVideo ? {
      referenceVideo: {
        analysisId: input.referenceVideo.analysisId ?? null,
        sourceSha256: input.referenceVideo.sourceSha256 ?? null,
        evidencePolicy: "Técnicas/estrutura observadas ou inferidas com confiança; conteúdo original sem cópia de material protegido.",
        doNotCopy: input.referenceVideo.doNotCopy ?? [],
      },
    } : {}),
  };
  planOut.engineBudget.requiresGenerative = Boolean(
    needs.wantsFoto
    || (needs.isVideo && (videoMode === "generative" || needs.wantsGenerativeVideo) && (input.spec.videoMode === "generative" || needs.wantsGenerativeVideo))
    || input.spec.requireGenerative === true,
  );
  planOut.tasks = buildTasks({
    plan: planOut,
    needs,
    caps: input.capabilities,
    spec: input.spec,
    providerOps: { image: imageProvider, operation: imageOperation, video: videoProvider, videoOperation: videoProviderOperation, narration: narrationProvider },
  });
  // Mark unavailable generative video tasks as explicit limitation, never silently swapped.
  if (needs.isVideo && planOut.video?.mode === "generative" && !videoProvider) {
    planOut.limitations.push("Nenhum provedor de vídeo generativo disponível/autorizado; tarefas de vídeo generativo ficam pendentes de revisão/provedor (não há substituição silenciosa por animação programática).");
  }
  return planOut;
}

export function orchestrationPlanSummary(plan: CreativeOrchestrationPlan): JsonObject {
  return {
    schema: plan.schema,
    id: plan.id,
    objective: plan.objective,
    format: plan.format,
    quality: plan.quality,
    concept: plan.concept,
    copy: plan.copy,
    video: plan.video ? {
      mode: plan.video.mode,
      engine: plan.video.engine ?? "studio",
      requestedMode: plan.video.requestedMode,
      aspectRatio: plan.video.aspectRatio,
      sceneCount: plan.video.scenes.length,
      scenes: plan.video.scenes.map((scene) => ({
        id: scene.id,
        title: scene.title,
        purpose: scene.purpose ?? null,
        durationSeconds: scene.durationSeconds,
        camera: scene.camera ?? null,
        transition: scene.transition,
        motion: scene.motion,
        narration: scene.narration.slice(0, 300),
      })),
      audio: plan.video.audio,
      continuity: plan.video.continuity,
    } : null,
    visual: plan.visual ?? null,
    tasks: plan.tasks as unknown as JsonObject[],
    engineBudget: plan.engineBudget,
    constraints: plan.constraints,
    reviewCriteria: plan.reviewCriteria,
    risks: plan.risks,
    limitations: plan.limitations,
    planning: plan.planning,
  } as unknown as JsonObject;
}
