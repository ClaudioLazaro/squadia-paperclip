import { randomUUID } from "node:crypto";
import { CreativeError, errorMessageOf } from "./errors.js";
import { mimeForExtension, nowIso } from "./paths.js";
import type {
  CreativeDb,
  ExternalProviderConfig,
  HostBridge,
  HostLogger,
  JsonObject,
  MediaOperation,
  ProviderKind,
  ProviderType,
  ProviderUsageRow,
  RuntimeConfig,
  SecretRefLike,
} from "./types.js";

export interface GatewayProvider {
  id: string;
  kind: ProviderKind;
  type: ProviderType;
  baseUrl: string;
  secretRef?: SecretRefLike;
  secretRefSecondary?: SecretRefLike;
  configPath: string;
  model?: string;
  models?: Record<string, string>;
  fallbackProviderIds?: string[];
  voice?: string;
  workflow?: JsonObject;
  checkpoint?: string;
  costPerCallCents: number;
  timeoutMs: number;
  capabilitiesOverride?: MediaOperation[];
  formatsOverride?: string[];
  limitsOverride?: JsonObject;
  pricingNote?: string;
  extra?: JsonObject;
}

export interface ProviderAdapterDescriptor {
  type: ProviderType;
  title: string;
  vendor: string;
  description: string;
  defaultBaseUrl: string;
  docsUrl: string;
  licenseNote: string;
  /** Static adapter limit: every operation the adapter knows how to speak. */
  operations: MediaOperation[];
  supportsVisualReference: boolean;
  inputFormats: string[];
  outputFormats: string[];
  limits: JsonObject;
  defaultModels: Partial<Record<MediaOperation, string>>;
  pricingNote: string;
  requiresSecret: boolean;
}

export const PROVIDER_ADAPTERS: readonly ProviderAdapterDescriptor[] = [
  {
    type: "comfyui",
    title: "ComfyUI (workflow local/remoto)",
    vendor: "Comfy Org / comunidade",
    description: "Executa workflows ComfyUI via HTTP (/prompt, /upload/image, /history, /view). Suporta imagem, edição com máscara, upscale, segmentação e vídeo conforme o grafo configurado.",
    defaultBaseUrl: "http://127.0.0.1:8188",
    docsUrl: "https://docs.comfy.org/",
    licenseNote: "GPL-3.0 (ComfyUI); workflows e modelos têm licenças próprias.",
    operations: ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "segmentation", "image_to_video", "text_to_video", "video_to_video"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp", "mp4", "webm"],
    outputFormats: ["png", "webp", "mp4", "webm", "gif"],
    limits: { workflowDependent: true, note: "Limites de resolução/duração dependem do grafo e do hardware local." },
    defaultModels: {},
    pricingNote: "Sem custo por chamada quando local; energia/GPU por conta do operador.",
    requiresSecret: false,
  },
  {
    type: "openai",
    title: "OpenAI Images",
    vendor: "OpenAI",
    description: "Geração e edição de imagens via /images/generations e /images/edits (endpoint compatível com OpenAI).",
    defaultBaseUrl: "https://api.openai.com/v1",
    docsUrl: "https://platform.openai.com/docs/api-reference/images",
    licenseNote: "Termos de uso da API OpenAI; conteúdo gerado sujeito aos termos do provedor.",
    operations: ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "vision_analyze"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp"],
    outputFormats: ["png", "jpeg", "webp"],
    limits: { maxWidth: 1536, maxHeight: 1536, maxReferenceImages: 16, note: "Limites efetivos variam por modelo (gpt-image-1, dall-e-3 etc.)." },
    defaultModels: { text_to_image: "gpt-image-1", image_to_image: "gpt-image-1", inpainting: "gpt-image-1", outpainting: "gpt-image-1", upscaling: "gpt-image-1" },
    pricingNote: "Defina costPerCallCents por provedor conforme a tabela vigente; allowPaidProviders + maxCostCentsPerJob controlam gastos.",
    requiresSecret: true,
  },
  {
    type: "gemini",
    title: "Google Gemini / Nano Banana (imagem e multimodal)",
    vendor: "Google",
    description: "Geração e edição de imagens com Gemini (Nano Banana, Gemini Omni) via generateContent com partes inlineData.",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    docsUrl: "https://ai.google.dev/gemini-api/docs/image-generation",
    licenseNote: "Termos da API Gemini; não treine modelos com dados sem direito.",
    operations: ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "segmentation", "vision_analyze"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp"],
    outputFormats: ["png", "jpeg", "webp"],
    limits: { maxWidth: 2048, maxHeight: 2048, maxReferenceImages: 14, note: "Modelos Nano Banana/Gemini Omni podem variar nomes e limites; sobrescreva via limits/capabilities." },
    defaultModels: { text_to_image: "gemini-2.5-flash-image", image_to_image: "gemini-2.5-flash-image", inpainting: "gemini-2.5-flash-image", outpainting: "gemini-2.5-flash-image", upscaling: "gemini-2.5-flash-image", segmentation: "gemini-2.5-flash-image" },
    pricingNote: "Custo varia por modelo/tokens; configure costPerCallCents e limites de orçamento.",
    requiresSecret: true,
  },
  {
    type: "google",
    title: "Google Veo / Gemini Omni (vídeo)",
    vendor: "Google",
    description: "Geração de vídeo texto→vídeo e imagem→vídeo com Veo (predictLongRunning) e operações de imagem via Gemini.",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    docsUrl: "https://ai.google.dev/gemini-api/docs/video",
    licenseNote: "Termos da API Google; vídeos gerados incluem marca d'água sintética (SynthID) quando aplicável.",
    operations: ["text_to_video", "image_to_video", "text_to_image", "image_to_image", "vision_analyze"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp"],
    outputFormats: ["mp4", "png", "jpeg"],
    limits: { maxDurationSeconds: 8, maxWidth: 1920, maxHeight: 1080, note: "Duração/resolução dependem do modelo Veo escolhido." },
    defaultModels: { text_to_video: "veo-3.0-generate-preview", image_to_video: "veo-3.0-generate-preview", text_to_image: "gemini-2.5-flash-image", image_to_image: "gemini-2.5-flash-image" },
    pricingNote: "Vídeos são cobrados por segundo/geração; configure costPerCallCents e orçamento.",
    requiresSecret: true,
  },
  {
    type: "fal",
    title: "fal.ai",
    vendor: "fal.ai",
    description: "Gateway de modelos hospedados via fila assíncrona (queue.fal.run): imagem, vídeo, upscale, segmentação e edição.",
    defaultBaseUrl: "https://queue.fal.run",
    docsUrl: "https://docs.fal.ai/",
    licenseNote: "Termos fal.ai + licença de cada modelo hospedado.",
    operations: ["text_to_image", "image_to_image", "image_to_video", "text_to_video", "video_to_video", "inpainting", "outpainting", "upscaling", "segmentation"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp", "mp4", "webm"],
    outputFormats: ["png", "jpeg", "webp", "mp4", "webm"],
    limits: { modelDependent: true, maxReferenceImages: 8 },
    defaultModels: {
      text_to_image: "fal-ai/flux/schnell",
      image_to_image: "fal-ai/flux/dev/image-to-image",
      inpainting: "fal-ai/flux-lora/inpainting",
      outpainting: "fal-ai/image-editing/outpainting",
      upscaling: "fal-ai/upscaler",
      segmentation: "fal-ai/sam2/auto-segment",
      image_to_video: "fal-ai/kling-video/v1.6/standard/image-to-video",
      text_to_video: "fal-ai/kling-video/v1.6/standard/text-to-video",
      video_to_video: "fal-ai/video-to-video",
    },
    pricingNote: "Cobrado por modelo/segundo; configure costPerCallCents.",
    requiresSecret: true,
  },
  {
    type: "replicate",
    title: "Replicate",
    vendor: "Replicate",
    description: "Execução de modelos comunitários e comerciais via predictions API (imagem, vídeo, inpainting, upscale, segmentação).",
    defaultBaseUrl: "https://api.replicate.com/v1",
    docsUrl: "https://replicate.com/docs/reference/http",
    licenseNote: "Termos Replicate + licença de cada modelo (verifique uso comercial).",
    operations: ["text_to_image", "image_to_image", "image_to_video", "text_to_video", "video_to_video", "inpainting", "outpainting", "upscaling", "segmentation"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp", "mp4", "webm"],
    outputFormats: ["png", "jpeg", "webp", "mp4", "webm"],
    limits: { modelDependent: true, maxReferenceImages: 8 },
    defaultModels: {
      text_to_image: "black-forest-labs/flux-schnell",
      image_to_image: "black-forest-labs/flux-schnell",
      inpainting: "black-forest-labs/flux-fill-dev",
      outpainting: "black-forest-labs/flux-fill-dev",
      upscaling: "nightmareai/real-esrgan",
      segmentation: "meta/sam-2",
      image_to_video: "wan-video/wan-2.2-i2v-fast",
      text_to_video: "wan-video/wan-2.2-t2v-fast",
      video_to_video: "lucataco/real-esrgan-video",
    },
    pricingNote: "Cobrado por segundo/uso do modelo; configure costPerCallCents.",
    requiresSecret: true,
  },
  {
    type: "runway",
    title: "Runway",
    vendor: "Runway",
    description: "Geração de vídeo com Gen-4/Gen-3 via API de tarefas assíncronas (/image_to_video, /text_to_video, /video_to_video).",
    defaultBaseUrl: "https://api.dev.runwayml.com/v1",
    docsUrl: "https://docs.dev.runwayml.com/",
    licenseNote: "Termos Runway API; créditos por segundo de vídeo gerado.",
    operations: ["image_to_video", "text_to_video", "video_to_video"],
    supportsVisualReference: true,
    inputFormats: ["png", "jpeg", "webp", "mp4"],
    outputFormats: ["mp4"],
    limits: { maxDurationSeconds: 10, aspectRatios: ["1280:720", "720:1280", "1104:832", "832:1104", "960:960", "1584:672"] },
    defaultModels: { image_to_video: "gen4_turbo", text_to_video: "gen4.5", video_to_video: "gen4_aleph" },
    pricingNote: "Cobrado por crédito/segundo; configure costPerCallCents.",
    requiresSecret: true,
  },
  {
    type: "canva",
    title: "Canva Connect API",
    vendor: "Canva",
    description: "Lista designs e exporta templates/artes do Canva (PNG/PDF) para reutilização como referência, template ou asset aprovado.",
    defaultBaseUrl: "https://api.canva.com/rest/v1",
    docsUrl: "https://www.canva.dev/docs/connect/",
    licenseNote: "Canva Connect API e licenças dos elementos/templates do usuário.",
    operations: ["design_list", "design_export"],
    supportsVisualReference: false,
    inputFormats: ["canva-design"],
    outputFormats: ["png", "pdf", "jpg"],
    limits: { exportPollTimeoutMs: 120_000, formats: ["PNG", "PDF", "JPG"] },
    defaultModels: {},
    pricingNote: "Uso conforme plano Canva do usuário; sem custo por chamada no gateway.",
    requiresSecret: true,
  },
  {
    type: "penpot",
    title: "Penpot (auto-hospedado ou SaaS)",
    vendor: "Penpot / Kaleidos",
    description: "Integração de design aberto via API RPC do Penpot: lista arquivos/projetos e exporta arquivos .penpot para o estúdio.",
    defaultBaseUrl: "https://design.penpot.app",
    docsUrl: "https://help.penpot.app/technical-guide/developer/",
    licenseNote: "MPL-2.0 (Penpot); instâncias self-hosted seguem a licença do servidor.",
    operations: ["design_list", "design_export"],
    supportsVisualReference: true,
    inputFormats: ["penpot-file"],
    outputFormats: ["penpot"],
    limits: { note: "Comandos RPC variam por versão do Penpot; valide em creative_provider_capabilities." },
    defaultModels: {},
    pricingNote: "Sem custo por chamada; instância própria ou SaaS conforme plano.",
    requiresSecret: false,
  },
];

const ADAPTER_BY_TYPE = new Map(PROVIDER_ADAPTERS.map((adapter) => [adapter.type, adapter]));

const MAX_IMAGE_DIMENSION = 8192;
const MAX_VIDEO_DURATION_SECONDS = 60;

function adapterFor(type: ProviderType): ProviderAdapterDescriptor {
  const adapter = ADAPTER_BY_TYPE.get(type);
  if (!adapter) throw new CreativeError("provider_unknown_type", `Tipo de provedor desconhecido: ${type}`);
  return adapter;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}

function inferType(provider: ExternalProviderConfig): ProviderType {
  if (provider.type) return provider.type;
  if (provider.workflow || provider.checkpoint) return "comfyui";
  return "openai";
}

export function listGatewayProviders(config: RuntimeConfig): GatewayProvider[] {
  const providers: GatewayProvider[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of (config.providers ?? []).entries()) {
    if (!raw || typeof raw !== "object" || raw.enabled === false) continue;
    const type = inferType(raw);
    const adapter = ADAPTER_BY_TYPE.get(type);
    if (!adapter) continue;
    const id = raw.id?.trim() || `${type}-${index}`;
    if (seen.has(id)) continue;
    seen.add(id);
    providers.push({
      id,
      kind: raw.kind,
      type,
      baseUrl: normalizeBaseUrl(raw.baseUrl?.trim() || adapter.defaultBaseUrl),
      secretRef: raw.secretRef,
      secretRefSecondary: raw.secretRefSecondary,
      configPath: `providers.${raw.id ?? type}.secretRef`,
      model: raw.model,
      models: raw.models && typeof raw.models === "object" && !Array.isArray(raw.models)
        ? Object.fromEntries(Object.entries(raw.models).filter(([, value]) => typeof value === "string" && value.trim())) as Record<string, string>
        : undefined,
      fallbackProviderIds: Array.isArray(raw.fallbackProviderIds)
        ? raw.fallbackProviderIds.map((id) => String(id ?? "").trim()).filter(Boolean)
        : undefined,
      voice: raw.voice,
      workflow: raw.workflow,
      checkpoint: raw.checkpoint,
      costPerCallCents: Math.max(0, Math.round(raw.costPerCallCents ?? 0)),
      timeoutMs: Math.max(1000, Math.min(raw.timeoutMs ?? 180_000, 600_000)),
      capabilitiesOverride: Array.isArray(raw.capabilities) ? raw.capabilities.filter((op): op is MediaOperation => typeof op === "string") : undefined,
      formatsOverride: Array.isArray(raw.formats) ? raw.formats.filter((f): f is string => typeof f === "string") : undefined,
      limitsOverride: raw.limits && typeof raw.limits === "object" && !Array.isArray(raw.limits) ? raw.limits as JsonObject : undefined,
      pricingNote: raw.pricingNote,
      extra: raw.extra && typeof raw.extra === "object" && !Array.isArray(raw.extra) ? raw.extra as JsonObject : undefined,
    });
  }
  // Shorthand providers (backward compatible with v2 config).
  const addShorthand = (id: string, type: ProviderType, kind: ProviderKind, baseUrl: string | undefined, secretRef: SecretRefLike | undefined, configPath: string, extra: Partial<GatewayProvider> = {}) => {
    if (seen.has(id)) return;
    const adapter = ADAPTER_BY_TYPE.get(type);
    if (!adapter) return;
    if (type === "openai" && !baseUrl && !secretRef) return;
    if (type === "comfyui" && !baseUrl) return;
    seen.add(id);
    providers.push({
      id,
      kind,
      type,
      baseUrl: normalizeBaseUrl(baseUrl || adapter.defaultBaseUrl),
      secretRef,
      configPath,
      costPerCallCents: 0,
      timeoutMs: 180_000,
      ...extra,
    });
  };
  addShorthand("openai", "openai", "image", config.openaiBaseUrl, config.openaiApiKey, "openaiApiKey", {
    model: config.openaiImageModel ?? "gpt-image-1",
    voice: config.openaiTtsVoice,
  });
  addShorthand("comfyui", "comfyui", "image", config.comfyuiUrl, config.comfyuiApiKey, "comfyuiApiKey", {
    workflow: config.comfyuiWorkflow,
    checkpoint: config.comfyuiCheckpoint,
  });
  return providers;
}

export function resolvedOperations(provider: GatewayProvider): MediaOperation[] {
  const adapter = adapterFor(provider.type);
  const base = provider.capabilitiesOverride ?? adapter.operations;
  return [...new Set(base)];
}

export interface ProviderCapabilityDescription {
  id: string;
  kind: ProviderKind;
  type: ProviderType;
  title: string;
  model: string | null;
  configured: boolean;
  available: boolean;
  reason: string | null;
  operations: MediaOperation[];
  models: Record<string, string> | null;
  fallbackProviderIds: string[];
  supportsVisualReference: boolean;
  formats: { input: string[]; output: string[] };
  limits: JsonObject;
  cost: { perCallCents: number; pricingNote: string | null };
  baseUrl: string;
  docsUrl: string;
  licenseNote: string;
}

export function describeGatewayProviders(config: RuntimeConfig): ProviderCapabilityDescription[] {
  return listGatewayProviders(config).map((provider) => {
    const adapter = adapterFor(provider.type);
    const ops = resolvedOperations(provider);
    const available = config.externalProvidersEnabled === true;
    const reason = available
      ? null
      : "externalProvidersEnabled não está ativo na configuração do plugin";
    return {
      id: provider.id,
      kind: provider.kind,
      type: provider.type,
      title: adapter.title,
      model: provider.model ?? null,
      configured: true,
      available,
      reason,
      operations: ops,
      models: provider.models ?? null,
      fallbackProviderIds: provider.fallbackProviderIds ?? [],
      supportsVisualReference: adapter.supportsVisualReference,
      formats: { input: adapter.inputFormats, output: provider.formatsOverride ?? adapter.outputFormats },
      limits: { ...adapter.limits, ...(provider.limitsOverride ?? {}) },
      cost: { perCallCents: provider.costPerCallCents, pricingNote: provider.pricingNote ?? adapter.pricingNote },
      baseUrl: provider.baseUrl,
      docsUrl: adapter.docsUrl,
      licenseNote: adapter.licenseNote,
    };
  });
}

export function providerTypeCatalog(): ProviderAdapterDescriptor[] {
  return PROVIDER_ADAPTERS.map((adapter) => ({ ...adapter }));
}

export interface ProviderCallContext {
  companyId: string;
  jobId: string | null;
  workDir: string;
  signal?: AbortSignal;
  authorizeSpend?: boolean;
}

export interface GatewayInputAsset {
  bytes: Buffer;
  filename?: string;
  contentType?: string;
}

export interface ExecuteOperationInput {
  operation: MediaOperation;
  providerId?: string;
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  seed?: number;
  model?: string;
  format?: string;
  inputImages?: GatewayInputAsset[];
  inputVideo?: GatewayInputAsset;
  mask?: GatewayInputAsset;
  aspectRatio?: string;
  designId?: string;
  extra?: JsonObject;
}

export interface ExecuteOperationResult {
  providerId: string;
  providerType: ProviderType;
  operation: MediaOperation;
  contentType: string;
  bytes?: Buffer;
  text?: string;
  items?: JsonObject[];
  metadata: JsonObject;
}

export interface ProviderOutputLike {
  providerId: string;
  contentType: string;
  bytes: Buffer;
  metadata: JsonObject;
}

function isMediaImageOperation(op: MediaOperation): boolean {
  return ["text_to_image", "image_to_image", "inpainting", "outpainting", "upscaling", "segmentation"].includes(op);
}

function isVideoOperation(op: MediaOperation): boolean {
  return ["image_to_video", "text_to_video", "video_to_video"].includes(op);
}

function dataUrl(asset: GatewayInputAsset): string {
  const contentType = asset.contentType || mimeForExtension(asset.filename ?? "image.png") || "image/png";
  return `data:${contentType};base64,${asset.bytes.toString("base64")}`;
}

function clampDimension(value: number | undefined, fallback: number): number {
  const num = value ?? fallback;
  return Math.max(64, Math.min(MAX_IMAGE_DIMENSION, Math.round(num)));
}

function clampDuration(value: number | undefined, fallback = 5): number {
  const num = value ?? fallback;
  return Math.max(1, Math.min(MAX_VIDEO_DURATION_SECONDS, Math.round(num)));
}

function filterGatewayExtra(extra: JsonObject | undefined): JsonObject {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return {};
  const controlKeys = new Set(["fallbackProviderIds", "allowAutoFallback", "workflow", "designId", "formatType", "fileId"]);
  return Object.fromEntries(Object.entries(extra).filter(([key]) => !controlKeys.has(key)));
}

function operationPrompt(operation: MediaOperation, prompt: string, negativePrompt?: string): string {
  const suffix = negativePrompt ? `\nEvite: ${negativePrompt}` : "";
  switch (operation) {
    case "inpainting": return `${prompt}\nEdite somente a região indicada pela máscara, preservando o restante da imagem.${suffix}`;
    case "outpainting": return `${prompt}\nExpanda a cena além das bordas originais mantendo perspectiva, iluminação e estilo.${suffix}`;
    case "upscaling": return prompt || "Aumente a resolução e a nitidez preservando fielmente o conteúdo original.";
    case "segmentation": return prompt || "Gere uma máscara de segmentação nítida (branco = objeto, preto = fundo) para os elementos pedidos.";
    default: return `${prompt}${suffix}`;
  }
}

export class MultimodalProviderGateway {
  private readonly host: HostBridge;
  private readonly db: CreativeDb;
  private readonly logger?: HostLogger;

  constructor(options: { host: HostBridge; db: CreativeDb; logger?: HostLogger }) {
    this.host = options.host;
    this.db = options.db;
    this.logger = options.logger;
  }

  private pickProvider(config: RuntimeConfig, operation: MediaOperation, requestedId?: string): GatewayProvider {
    if (config.externalProvidersEnabled !== true) {
      throw new CreativeError(
        "external_providers_disabled",
        "Provedores externos estão desativados. Ative externalProvidersEnabled e configure um provedor (ou use os motores locais: Studio/Skia, FFmpeg, Blender local).",
        { operation, requestedProvider: requestedId ?? null },
      );
    }
    const all = listGatewayProviders(config);
    const supporting = all.filter((provider) => resolvedOperations(provider).includes(operation));
    if (supporting.length === 0) {
      throw new CreativeError(
        "provider_not_configured",
        `Nenhum provedor configurado declara suporte à operação ${operation}. Configure um provedor compatível em providers ou use o motor local.`,
        { operation, configured: all.map((p) => ({ id: p.id, type: p.type, operations: resolvedOperations(p) })) },
      );
    }
    if (requestedId) {
      const found = all.find((provider) => provider.id === requestedId);
      if (!found) {
        throw new CreativeError("provider_not_found", `Provedor "${requestedId}" não está configurado.`, {
          available: all.map((p) => p.id),
        });
      }
      if (!resolvedOperations(found).includes(operation)) {
        throw new CreativeError(
          "provider_capability_unsupported",
          `O provedor "${requestedId}" (${found.type}) não declara a operação ${operation}.`,
          { providerId: requestedId, operation, capabilities: resolvedOperations(found) },
        );
      }
      return found;
    }
    return supporting[0]!;
  }

  private async secretFor(provider: GatewayProvider, ref: SecretRefLike | undefined, configPath: string, ctx: ProviderCallContext): Promise<string | null> {
    if (!ref) return null;
    try {
      return await this.host.resolveSecret(ref, { companyId: ctx.companyId, configPath });
    } catch (err) {
      throw new CreativeError(
        "provider_secret_unavailable",
        `Não foi possível resolver a credencial do provedor ${provider.id}: ${errorMessageOf(err)}`,
        { providerId: provider.id, configPath },
      );
    }
  }

  private async authorizeCall(provider: GatewayProvider, config: RuntimeConfig, ctx: ProviderCallContext): Promise<void> {
    const maxCalls = Math.max(1, Math.min(config.maxExternalCallsPerJob ?? 4, 50));
    const maxCost = Math.max(0, config.maxCostCentsPerJob ?? 0);
    const usage = ctx.jobId ? await this.db.listProviderUsage(ctx.jobId) : [];
    const successful = usage.filter((row) => row.status === "succeeded");
    if (successful.length >= maxCalls) {
      throw new CreativeError(
        "provider_call_limit_exceeded",
        `Limite de ${maxCalls} chamadas externas por job atingido.`,
        { maxExternalCallsPerJob: maxCalls, used: successful.length },
      );
    }
    if (provider.costPerCallCents > 0) {
      if (config.allowPaidProviders !== true || ctx.authorizeSpend !== true) {
        throw new CreativeError(
          "spend_authorization_required",
          `O provedor ${provider.id} tem custo estimado de ${provider.costPerCallCents} centavos por chamada. Confirme com o usuário e chame novamente com authorizeSpend=true (e allowPaidProviders=true na configuração).`,
          { providerId: provider.id, estimatedCostCents: provider.costPerCallCents, maxCostCentsPerJob: maxCost },
        );
      }
      if (maxCost <= 0) {
        throw new CreativeError(
          "spend_limit_not_configured",
          "Defina maxCostCentsPerJob na configuração do plugin antes de usar provedores pagos.",
          { providerId: provider.id },
        );
      }
      const spent = successful.reduce((sum, row) => sum + (row.costCents ?? 0), 0);
      if (spent + provider.costPerCallCents > maxCost) {
        throw new CreativeError(
          "spend_limit_exceeded",
          `Orçamento por job insuficiente: já gasto ${spent} centavos, limite ${maxCost}, próxima chamada ${provider.costPerCallCents}.`,
          { spentCents: spent, maxCostCentsPerJob: maxCost },
        );
      }
    }
  }

  private async recordUsage(provider: GatewayProvider, ctx: ProviderCallContext, operation: MediaOperation | string, status: "succeeded" | "failed", metadata: JsonObject): Promise<void> {
    const row: ProviderUsageRow = {
      id: randomUUID(),
      companyId: ctx.companyId,
      jobId: ctx.jobId,
      providerId: provider.id,
      kind: provider.kind,
      costCents: status === "succeeded" ? provider.costPerCallCents : 0,
      status,
      metadata: { operation, providerType: provider.type, ...metadata },
      createdAt: nowIso(),
    };
    try {
      await this.db.recordProviderUsage(row);
    } catch (err) {
      this.logger?.warn(`Falha ao registrar uso do provedor ${provider.id}: ${errorMessageOf(err)}`);
    }
  }

  private async rawFetch(url: string, init: RequestInit): Promise<Response> {
    return this.host.fetch ? this.host.fetch(url, init) : fetch(url, init);
  }

  private async request(
    provider: GatewayProvider,
    url: string,
    init: RequestInit,
    headers: Record<string, string>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Response> {
    const finalHeaders = new Headers(init.headers ?? {});
    for (const [key, value] of Object.entries(headers)) finalHeaders.set(key, value);
    const signals: AbortSignal[] = [];
    if (signal) signals.push(signal);
    signals.push(AbortSignal.timeout(timeoutMs));
    let response: Response;
    try {
      response = await this.rawFetch(url, {
        ...init,
        headers: finalHeaders,
        signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
      });
    } catch (err) {
      if (signal?.aborted) throw new CreativeError("job_canceled", "Chamada ao provedor cancelada");
      const name = err instanceof Error ? err.name : "";
      if (name === "TimeoutError" || name === "AbortError") {
        throw new CreativeError("provider_timeout", `Provedor ${provider.id} excedeu o tempo limite`, { providerId: provider.id, timeoutMs });
      }
      throw new CreativeError("provider_unreachable", `Falha de rede ao chamar ${provider.id}: ${errorMessageOf(err)}`, { providerId: provider.id });
    }
    if (!response.ok) {
      const snippet = (await response.text().catch(() => "")).slice(0, 500);
      throw new CreativeError("provider_request_failed", `Provedor ${provider.id} retornou HTTP ${response.status}`, {
        providerId: provider.id,
        status: response.status,
        responseSnippet: snippet,
      });
    }
    return response;
  }

  private async downloadResult(provider: GatewayProvider, url: string, timeoutMs: number, signal?: AbortSignal): Promise<{ bytes: Buffer; contentType: string }> {
    const response = await this.request(provider, url, { method: "GET" }, {}, timeoutMs, signal);
    const bytes = Buffer.from(await response.arrayBuffer());
    return { bytes, contentType: response.headers.get("content-type") || mimeForExtension(new URL(url, provider.baseUrl).pathname) };
  }

  private defaultModel(provider: GatewayProvider, operation: MediaOperation): string {
    const adapter = adapterFor(provider.type);
    return provider.models?.[operation] || provider.model || adapter.defaultModels[operation] || "";
  }

  private isRetryableProviderFailure(err: unknown): boolean {
    const code = err instanceof CreativeError ? err.code : "";
    return [
      "provider_unreachable",
      "provider_timeout",
      "provider_request_failed",
      "provider_invalid_response",
      "provider_capability_unsupported",
    ].includes(code);
  }

  private async executeSingleProvider(
    provider: GatewayProvider,
    config: RuntimeConfig,
    input: ExecuteOperationInput,
    ctx: ProviderCallContext,
  ): Promise<ExecuteOperationResult> {
    const adapter = adapterFor(provider.type);
    await this.authorizeCall(provider, config, ctx);
    let primarySecret: string | null = null;
    let secondarySecret: string | null = null;
    try {
      primarySecret = await this.secretFor(provider, provider.secretRef, provider.configPath, ctx);
      if (provider.secretRefSecondary) {
        secondarySecret = await this.secretFor(provider, provider.secretRefSecondary, `${provider.configPath.replace(/\.secretRef$/, "")}.secretRefSecondary`, ctx);
      }
    } catch (err) {
      await this.recordUsage(provider, ctx, input.operation, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
    if (adapter.requiresSecret && !primarySecret) {
      const err = new CreativeError(
        "provider_secret_required",
        `O provedor ${provider.id} (${provider.type}) requer secretRef configurado.`,
        { providerId: provider.id, type: provider.type },
      );
      await this.recordUsage(provider, ctx, input.operation, "failed", { error: err.message });
      throw err;
    }
    try {
      let result: ExecuteOperationResult;
      switch (provider.type) {
        case "openai":
          result = await this.runOpenAi(provider, input, primarySecret, ctx);
          break;
        case "comfyui":
          result = await this.runComfy(provider, input, primarySecret, ctx);
          break;
        case "gemini":
        case "google":
          result = await this.runGoogle(provider, input, primarySecret, ctx);
          break;
        case "fal":
          result = await this.runFal(provider, input, primarySecret, ctx);
          break;
        case "replicate":
          result = await this.runReplicate(provider, input, primarySecret, ctx);
          break;
        case "runway":
          result = await this.runRunway(provider, input, primarySecret, ctx);
          break;
        case "canva":
          result = await this.runCanva(provider, input, primarySecret, secondarySecret, ctx);
          break;
        case "penpot":
          result = await this.runPenpot(provider, input, primarySecret, ctx);
          break;
        default:
          throw new CreativeError("provider_unknown_type", `Tipo de provedor não suportado: ${String(provider.type)}`);
      }
      await this.recordUsage(provider, ctx, input.operation, "succeeded", {
        model: result.metadata.model ?? provider.model ?? null,
        contentType: result.contentType,
        bytes: result.bytes?.length ?? 0,
      });
      return result;
    } catch (err) {
      await this.recordUsage(provider, ctx, input.operation, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
  }

  async executeOperation(
    config: RuntimeConfig,
    input: ExecuteOperationInput,
    ctx: ProviderCallContext,
  ): Promise<ExecuteOperationResult> {
    const primary = this.pickProvider(config, input.operation, input.providerId);
    const candidates: GatewayProvider[] = [primary];
    const all = listGatewayProviders(config);
    const explicitFallback = Array.isArray(input.extra?.fallbackProviderIds)
      ? input.extra!.fallbackProviderIds!.map((entry) => String(entry)).filter(Boolean)
      : [];
    const fallbackIds = explicitFallback.length > 0 ? explicitFallback : (primary.fallbackProviderIds ?? []);
    for (const id of fallbackIds) {
      const candidate = all.find((provider) => provider.id === id);
      if (candidate && candidate.id !== primary.id && resolvedOperations(candidate).includes(input.operation) && !candidates.some((entry) => entry.id === candidate.id)) {
        candidates.push(candidate);
      }
    }
    if (candidates.length === 1 && input.extra?.allowAutoFallback === true) {
      const others = all
        .filter((provider) => provider.id !== primary.id && resolvedOperations(provider).includes(input.operation))
        .sort((a, b) => a.costPerCallCents - b.costPerCallCents);
      for (const candidate of others) candidates.push(candidate);
    }
    let lastError: unknown = null;
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index]!;
      try {
        const result = await this.executeSingleProvider(candidate, config, input, ctx);
        if (index > 0) {
          result.metadata = {
            ...result.metadata,
            fallbackUsed: true,
            primaryProviderId: primary.id,
            fallbackIndex: index,
          };
        }
        return result;
      } catch (err) {
        lastError = err;
        if (index >= candidates.length - 1 || !this.isRetryableProviderFailure(err)) throw err;
        this.logger?.warn(`Provedor ${candidate.id} falhou (${errorMessageOf(err)}); tentando fallback ${candidates[index + 1]!.id}`);
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Nenhum provedor disponível para a operação");
  }

  /** Text providers usable for creative planning (concept, copy, storyboard). */
  listTextProviders(config: RuntimeConfig): GatewayProvider[] {
    return listGatewayProviders(config).filter((provider) => {
      if (provider.type !== "openai" && provider.type !== "gemini" && provider.type !== "google") return false;
      if (provider.kind === "text" || provider.kind === "multimodal" || provider.kind === "vision") return true;
      if (provider.models?.text_generation) return true;
      return provider.type === "openai" && Boolean(config.openaiTextModel || config.openaiVisionModel);
    });
  }

  async generateText(
    config: RuntimeConfig,
    input: {
      prompt: string;
      systemPrompt?: string;
      providerId?: string;
      model?: string;
      maxTokens?: number;
      temperature?: number;
      authorizeSpend?: boolean;
    },
    ctx: ProviderCallContext,
  ): Promise<{ providerId: string; providerType: ProviderType; model: string; text: string; metadata: JsonObject }> {
    if (config.externalProvidersEnabled !== true) {
      throw new CreativeError("external_providers_disabled", "Provedores externos estão desativados; planejamento por LLM indisponível.", { operation: "text_generation" });
    }
    const providers = this.listTextProviders(config);
    if (providers.length === 0) {
      throw new CreativeError("provider_not_configured", "Nenhum provedor de texto/LLM configurado para planejamento criativo.", { operation: "text_generation" });
    }
    let provider: GatewayProvider | undefined;
    if (input.providerId) {
      provider = providers.find((entry) => entry.id === input.providerId);
      if (!provider) {
        throw new CreativeError("provider_not_found", `Provedor de texto "${input.providerId}" não está configurado ou não suporta geração de texto.`, {
          available: providers.map((entry) => entry.id),
        });
      }
    } else {
      provider = providers.find((entry) => entry.type === "openai") ?? providers[0];
    }
    if (!provider) throw new CreativeError("provider_not_configured", "Nenhum provedor de texto disponível.");
    const callCtx: ProviderCallContext = { ...ctx, authorizeSpend: input.authorizeSpend === true || ctx.authorizeSpend === true };
    await this.authorizeCall(provider, config, callCtx);
    let secret: string | null = null;
    try {
      secret = await this.secretFor(provider, provider.secretRef, provider.configPath, callCtx);
    } catch (err) {
      await this.recordUsage(provider, callCtx, "text_generation", "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
    const adapter = adapterFor(provider.type);
    const keylessLocalOpenAi = provider.type === "openai" && !secret
      && (provider.extra?.allowNoSecret === true || (() => {
        try {
          const host = new URL(provider.baseUrl).hostname.replace(/^\[|\]$/g, "");
          return host === "localhost" || host === "127.0.0.1" || host === "::1";
        } catch {
          return false;
        }
      })());
    if (adapter.requiresSecret && !secret && !keylessLocalOpenAi) {
      const err = new CreativeError("provider_secret_required", `O provedor ${provider.id} requer secretRef configurado.`, { providerId: provider.id, type: provider.type });
      await this.recordUsage(provider, callCtx, "text_generation", "failed", { error: err.message });
      throw err;
    }
    const model = input.model
      || provider.models?.text_generation
      || (provider.kind === "text" || provider.kind === "multimodal" || provider.kind === "vision" ? provider.model : undefined)
      || (provider.type === "openai" ? (config.openaiTextModel ?? config.openaiVisionModel) : undefined)
      || (provider.type === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash");
    try {
      let text = "";
      if (provider.type === "openai") {
        const body = {
          model,
          temperature: input.temperature ?? 0.4,
          max_tokens: input.maxTokens ?? 2400,
          messages: [
            { role: "system", content: input.systemPrompt ?? "Você é um diretor criativo sênior. Responda somente JSON válido quando solicitado." },
            { role: "user", content: input.prompt },
          ],
        };
        const response = await this.request(
          provider,
          `${provider.baseUrl}/chat/completions`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
          this.authHeaders(provider, secret, "bearer"),
          provider.timeoutMs,
          callCtx.signal,
        );
        const json = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }> };
        const raw = json.choices?.[0]?.message?.content;
        text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((part) => part.text ?? "").join("") : "";
      } else {
        const parts: unknown[] = [{ text: input.prompt }];
        const body: Record<string, unknown> = {
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: input.temperature ?? 0.4,
            maxOutputTokens: input.maxTokens ?? 2400,
          },
        };
        if (input.systemPrompt) body.systemInstruction = { parts: [{ text: input.systemPrompt }] };
        const response = await this.request(
          provider,
          `${provider.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
          { ...this.authHeaders(provider, secret, "google"), "content-type": "application/json" },
          provider.timeoutMs,
          callCtx.signal,
        );
        const json = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        text = (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
      }
      if (!text.trim()) {
        throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou texto de planejamento.`, { providerId: provider.id, model });
      }
      await this.recordUsage(provider, callCtx, "text_generation", "succeeded", { model, chars: text.length, kind: "creative-planning" });
      return {
        providerId: provider.id,
        providerType: provider.type,
        model,
        text,
        metadata: { model, providerId: provider.id, operation: "text_generation" },
      };
    } catch (err) {
      await this.recordUsage(provider, callCtx, "text_generation", "failed", { error: errorMessageOf(err).slice(0, 300), model });
      throw err;
    }
  }

  /** Providers that can analyze reference images/video frames (vision/multimodal) through the gateway. */
  listVisionProviders(config: RuntimeConfig): GatewayProvider[] {
    return listGatewayProviders(config).filter((provider) => {
      if (provider.type !== "openai" && provider.type !== "gemini" && provider.type !== "google") return false;
      if (resolvedOperations(provider).includes("vision_analyze")) return true;
      if (provider.kind === "vision" || provider.kind === "multimodal") return true;
      if (provider.models?.vision_analyze) return true;
      return provider.type === "openai" && Boolean(config.openaiVisionModel);
    });
  }

  /**
   * Multimodal analysis of images/frames (reference-video intelligence) through the configured
   * Provider Gateway: OpenAI-compatible chat.completions or Google Gemini generateContent.
   * BYOK, capabilities, cost authorization, usage accounting, fallback and cancellation are shared
   * with the media generation path; ReaVideo never configures a second provider system.
   */
  async analyzeImages(
    config: RuntimeConfig,
    input: {
      prompt: string;
      systemPrompt?: string;
      images: GatewayInputAsset[];
      providerId?: string;
      model?: string;
      maxTokens?: number;
      temperature?: number;
      authorizeSpend?: boolean;
      fallbackProviderIds?: string[];
      responseSchema?: JsonObject;
    },
    ctx: ProviderCallContext,
  ): Promise<{ providerId: string; providerType: ProviderType; model: string; text: string; metadata: JsonObject }> {
    if (config.externalProvidersEnabled !== true) {
      throw new CreativeError("external_providers_disabled", "Provedores externos estão desativados; análise multimodal indisponível (análise determinística local permanece disponível).", { operation: "vision_analyze" });
    }
    const providers = this.listVisionProviders(config);
    if (providers.length === 0) {
      throw new CreativeError("provider_not_configured", "Nenhum provedor multimodal configurado para análise de referências audiovisuais.", { operation: "vision_analyze" });
    }
    if (!Array.isArray(input.images) || input.images.length === 0) {
      throw new CreativeError("provider_input_required", "A análise multimodal requer ao menos uma imagem/keyframe.", { operation: "vision_analyze" });
    }
    const images = input.images.slice(0, 12);
    let primary: GatewayProvider | undefined;
    if (input.providerId) {
      primary = providers.find((entry) => entry.id === input.providerId);
      if (!primary) {
        throw new CreativeError("provider_not_found", `Provedor multimodal "${input.providerId}" não está configurado ou não suporta análise de imagens.`, {
          available: providers.map((entry) => entry.id),
        });
      }
    } else {
      primary = providers.find((entry) => entry.type === "openai") ?? providers[0];
    }
    if (!primary) throw new CreativeError("provider_not_configured", "Nenhum provedor multimodal disponível.");
    const all = listGatewayProviders(config);
    const explicitFallback = (input.fallbackProviderIds ?? []).filter(Boolean);
    const fallbackIds = explicitFallback.length > 0 ? explicitFallback : (primary.fallbackProviderIds ?? []);
    const candidates: GatewayProvider[] = [primary];
    for (const id of fallbackIds) {
      const candidate = providers.find((entry) => entry.id === id);
      if (candidate && candidate.id !== primary.id && !candidates.some((entry) => entry.id === candidate.id)) candidates.push(candidate);
    }
    // Compatibility: if primary has no fallback list but another configured text provider is listed in all, don't auto-switch.
    void all;
    const callCtx: ProviderCallContext = { ...ctx, authorizeSpend: input.authorizeSpend === true || ctx.authorizeSpend === true };
    let lastError: unknown = null;
    for (let index = 0; index < candidates.length; index += 1) {
      const provider = candidates[index]!;
      try {
        const outcome = await this.analyzeImagesWithProvider(provider, config, input, images, callCtx);
        if (index > 0) {
          outcome.metadata = {
            ...outcome.metadata,
            fallbackUsed: true,
            primaryProviderId: primary.id,
            fallbackIndex: index,
          };
        }
        return outcome;
      } catch (err) {
        lastError = err;
        if (index >= candidates.length - 1 || !this.isRetryableProviderFailure(err)) throw err;
        this.logger?.warn(`Provedor multimodal ${provider.id} falhou (${errorMessageOf(err)}); tentando fallback ${candidates[index + 1]!.id}`);
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Nenhum provedor multimodal disponível para análise");
  }

  private async analyzeImagesWithProvider(
    provider: GatewayProvider,
    config: RuntimeConfig,
    input: {
      prompt: string;
      systemPrompt?: string;
      model?: string;
      maxTokens?: number;
      temperature?: number;
      responseSchema?: JsonObject;
    },
    images: GatewayInputAsset[],
    ctx: ProviderCallContext,
  ): Promise<{ providerId: string; providerType: ProviderType; model: string; text: string; metadata: JsonObject }> {
    await this.authorizeCall(provider, config, ctx);
    let secret: string | null = null;
    try {
      secret = await this.secretFor(provider, provider.secretRef, provider.configPath, ctx);
    } catch (err) {
      await this.recordUsage(provider, ctx, "vision_analyze", "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
    const adapter = adapterFor(provider.type);
    const keylessLocalOpenAi = provider.type === "openai" && !secret
      && (provider.extra?.allowNoSecret === true || (() => {
        try {
          const host = new URL(provider.baseUrl).hostname.replace(/^\[|\]$/g, "");
          return host === "localhost" || host === "127.0.0.1" || host === "::1";
        } catch {
          return false;
        }
      })());
    if (adapter.requiresSecret && !secret && !keylessLocalOpenAi) {
      const err = new CreativeError("provider_secret_required", `O provedor ${provider.id} requer secretRef configurado.`, { providerId: provider.id, type: provider.type });
      await this.recordUsage(provider, ctx, "vision_analyze", "failed", { error: err.message });
      throw err;
    }
    const model = input.model
      || provider.models?.vision_analyze
      || provider.model
      || (provider.type === "openai" ? config.openaiVisionModel : undefined)
      || (provider.type === "openai" ? "gpt-4o-mini" : "gemini-2.5-flash");
    try {
      let text = "";
      if (provider.type === "openai") {
        const content: Array<Record<string, unknown>> = [{ type: "text", text: input.prompt }];
        for (const image of images) {
          content.push({ type: "image_url", image_url: { url: dataUrl(image) } });
        }
        const body = {
          model,
          temperature: input.temperature ?? 0,
          max_tokens: input.maxTokens ?? 2400,
          ...(provider.extra?.responseFormat === "json_schema" && input.responseSchema
            ? { response_format: { type: "json_schema", json_schema: { name: "video_semantic_analysis", strict: true, schema: input.responseSchema } } }
            : provider.extra?.responseFormat === "json_object"
              ? { response_format: { type: "json_object" } }
              : {}),
          messages: [
            { role: "system", content: input.systemPrompt ?? "Você é um analista audiovisual sênior. Responda somente JSON válido quando solicitado." },
            { role: "user", content },
          ],
        };
        const response = await this.request(
          provider,
          `${provider.baseUrl}/chat/completions`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
          this.authHeaders(provider, secret, "bearer"),
          provider.timeoutMs,
          ctx.signal,
        );
        const json = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }> };
        const raw = json.choices?.[0]?.message?.content;
        text = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.map((part) => part.text ?? "").join("") : "";
      } else {
        const parts: Array<Record<string, unknown>> = [{ text: input.prompt }];
        for (const image of images) {
          const contentType = image.contentType || mimeForExtension(image.filename ?? "frame.jpg") || "image/jpeg";
          parts.push({ inlineData: { mimeType: contentType, data: image.bytes.toString("base64") } });
        }
        const body: Record<string, unknown> = {
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: input.temperature ?? 0,
            maxOutputTokens: input.maxTokens ?? 2400,
          },
        };
        if (input.systemPrompt) body.systemInstruction = { parts: [{ text: input.systemPrompt }] };
        const response = await this.request(
          provider,
          `${provider.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
          { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
          { ...this.authHeaders(provider, secret, "google"), "content-type": "application/json" },
          provider.timeoutMs,
          ctx.signal,
        );
        const json = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        text = (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
      }
      if (!text.trim()) {
        throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou análise multimodal.`, { providerId: provider.id, model });
      }
      await this.recordUsage(provider, ctx, "vision_analyze", "succeeded", { model, images: images.length, chars: text.length, kind: "reference-analysis" });
      return {
        providerId: provider.id,
        providerType: provider.type,
        model,
        text,
        metadata: { model, providerId: provider.id, providerType: provider.type, operation: "vision_analyze", images: images.length },
      };
    } catch (err) {
      await this.recordUsage(provider, ctx, "vision_analyze", "failed", { error: errorMessageOf(err).slice(0, 300), model, images: images.length });
      throw err;
    }
  }

  estimateOperationCost(config: RuntimeConfig, operation: MediaOperation, providerId?: string): { providerId: string; model: string | null; costCents: number; available: boolean; reason: string | null } | null {
    try {
      const provider = this.pickProvider(config, operation, providerId);
      return {
        providerId: provider.id,
        model: this.defaultModel(provider, operation) || null,
        costCents: provider.costPerCallCents,
        available: true,
        reason: null,
      };
    } catch (err) {
      return { providerId: providerId ?? "", model: null, costCents: 0, available: false, reason: errorMessageOf(err) };
    }
  }

  // -------------------------------------------------------------------------
  // OpenAI (-compatible) images
  // -------------------------------------------------------------------------

  private authHeaders(provider: GatewayProvider, secret: string | null, style: "bearer" | "key" | "google"): Record<string, string> {
    if (style === "google") return secret ? { "x-goog-api-key": secret } : {};
    if (style === "key") return secret ? { authorization: `Key ${secret}` } : {};
    return secret ? { authorization: `Bearer ${secret}` } : {};
  }

  private async runOpenAi(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    if (!isMediaImageOperation(input.operation)) {
      throw new CreativeError(
        "provider_capability_unsupported",
        `OpenAI (${provider.id}) no gateway genérico suporta apenas operações de imagem; para vídeo use google/runway/fal/replicate/comfyui.`,
        { providerId: provider.id, operation: input.operation },
      );
    }
    const model = input.model || this.defaultModel(provider, input.operation);
    const width = clampDimension(input.width, 1024);
    const height = clampDimension(input.height, 1024);
    const isGptImage = /^gpt-image|chatgpt-image/i.test(model);
    const isDallE3 = /^dall-e-3/i.test(model);
    const openAiHosted = /(^|\.)openai\.com$/i.test((() => { try { return new URL(provider.baseUrl).hostname; } catch { return ""; } })());
    const size = openAiHosted
      ? (() => {
          const orientation = width === height ? "square" : width > height ? "landscape" : "portrait";
          if (orientation === "square") return "1024x1024";
          if (isDallE3) return orientation === "landscape" ? "1792x1024" : "1024x1792";
          return orientation === "landscape" ? "1536x1024" : "1024x1536";
        })()
      : `${width}x${height}`;
    const headers = this.authHeaders(provider, secret, "bearer");
    const firstImage = input.inputImages?.[0];
    const useEdit = input.operation !== "text_to_image" || Boolean(firstImage);
    if (!useEdit) {
      const generationBody: Record<string, unknown> = {
        model,
        prompt: operationPrompt(input.operation, input.prompt, input.negativePrompt),
        n: 1,
        size,
      };
      if (isGptImage) generationBody.output_format = "png";
      else generationBody.response_format = "b64_json";
      if (input.seed !== undefined && !isGptImage) generationBody.seed = input.seed;
      Object.assign(generationBody, filterGatewayExtra(input.extra));
      const response = await this.request(
        provider,
        `${provider.baseUrl}/images/generations`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(generationBody),
        },
        headers,
        provider.timeoutMs,
        ctx.signal,
      );
      const json = await response.json() as { data?: Array<{ b64_json?: string; url?: string }> };
      const first = json.data?.[0];
      let bytes: Buffer;
      if (first?.b64_json) bytes = Buffer.from(first.b64_json, "base64");
      else if (first?.url) bytes = (await this.downloadResult(provider, first.url, provider.timeoutMs, ctx.signal)).bytes;
      else throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou imagem`, { providerId: provider.id });
      return {
        providerId: provider.id,
        providerType: provider.type,
        operation: input.operation,
        contentType: "image/png",
        bytes,
        metadata: { model, size, operation: input.operation },
      };
    }
    if (!firstImage) {
      throw new CreativeError("provider_input_required", `A operação ${input.operation} requer ao menos uma imagem de entrada.`, { operation: input.operation });
    }
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", operationPrompt(input.operation, input.prompt, input.negativePrompt));
    form.append("n", "1");
    if (isGptImage) form.append("output_format", "png");
    else form.append("response_format", "b64_json");
    form.append("image", new Blob([new Uint8Array(firstImage.bytes)], { type: firstImage.contentType || "image/png" }), firstImage.filename || "image.png");
    if (input.mask) {
      form.append("mask", new Blob([new Uint8Array(input.mask.bytes)], { type: "image/png" }), input.mask.filename || "mask.png");
    }
    for (const reference of (input.inputImages ?? []).slice(1)) {
      form.append("image[]", new Blob([new Uint8Array(reference.bytes)], { type: reference.contentType || "image/png" }), reference.filename || "reference.png");
    }
    form.append("size", size);
    const response = await this.request(
      provider,
      `${provider.baseUrl}/images/edits`,
      { method: "POST", body: form },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const json = await response.json() as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json.data?.[0];
    let bytes: Buffer;
    if (first?.b64_json) bytes = Buffer.from(first.b64_json, "base64");
    else if (first?.url) bytes = (await this.downloadResult(provider, first.url, provider.timeoutMs, ctx.signal)).bytes;
    else throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou imagem editada`, { providerId: provider.id });
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType: "image/png",
      bytes,
      metadata: { model, size, mode: "edit", operation: input.operation, hasMask: Boolean(input.mask), referenceCount: input.inputImages?.length ?? 0 },
    };
  }

  // -------------------------------------------------------------------------
  // ComfyUI workflows
  // -------------------------------------------------------------------------

  private substituteWorkflow(value: unknown, vars: Record<string, string | number>): unknown {
    if (typeof value === "string") {
      return value.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => vars[key] !== undefined ? String(vars[key]) : "");
    }
    if (Array.isArray(value)) return value.map((entry) => this.substituteWorkflow(entry, vars));
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) out[key] = this.substituteWorkflow(entry, vars);
      return out;
    }
    return value;
  }

  private async uploadComfyInput(provider: GatewayProvider, asset: GatewayInputAsset, secret: string | null, headers: Record<string, string>, ctx: ProviderCallContext): Promise<string> {
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(asset.bytes)], { type: asset.contentType || "image/png" }), asset.filename || "input.png");
    form.append("overwrite", "true");
    const response = await this.request(provider, `${provider.baseUrl}/upload/image`, { method: "POST", body: form }, headers, provider.timeoutMs, ctx.signal);
    const json = await response.json() as { name?: string; subfolder?: string };
    if (!json.name) throw new CreativeError("provider_invalid_response", "ComfyUI não confirmou upload de entrada", { providerId: provider.id });
    return json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
  }

  private async runComfyWorkflow(provider: GatewayProvider, workflow: unknown, headers: Record<string, string>, ctx: ProviderCallContext): Promise<{ bytes: Buffer; contentType: string; metadata: JsonObject }> {
    const clientId = randomUUID();
    const response = await this.request(
      provider,
      `${provider.baseUrl}/prompt`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: workflow, client_id: clientId }) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const submission = await response.json() as { prompt_id?: string; error?: unknown };
    const promptId = submission.prompt_id;
    if (!promptId) {
      throw new CreativeError("provider_invalid_response", "ComfyUI não retornou prompt_id", { providerId: provider.id, error: submission.error ?? null });
    }
    const deadline = Date.now() + provider.timeoutMs;
    let fileInfo: { filename: string; subfolder?: string; type?: string } | null = null;
    while (Date.now() < deadline) {
      if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração cancelada");
      await new Promise((resolve) => setTimeout(resolve, 350));
      const historyResponse = await this.request(provider, `${provider.baseUrl}/history/${encodeURIComponent(promptId)}`, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      const history = await historyResponse.json() as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }>; gifs?: Array<{ filename: string; subfolder?: string; type?: string }>; videos?: Array<{ filename: string; subfolder?: string; type?: string }> }>; status?: { completed?: boolean } }>;
      const entry = history[promptId];
      if (entry?.outputs) {
        for (const output of Object.values(entry.outputs)) {
          const candidate = output.images?.[0] ?? output.videos?.[0] ?? output.gifs?.[0];
          if (candidate?.filename) { fileInfo = candidate; break; }
        }
        if (fileInfo) break;
        if (entry.status?.completed) break;
      }
    }
    if (!fileInfo) {
      throw new CreativeError("provider_timeout", `ComfyUI não concluiu o workflow dentro de ${provider.timeoutMs} ms`, { providerId: provider.id, promptId });
    }
    const query = new URLSearchParams({ filename: fileInfo.filename, subfolder: fileInfo.subfolder ?? "", type: fileInfo.type ?? "output" });
    const fileResponse = await this.request(provider, `${provider.baseUrl}/view?${query.toString()}`, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
    const bytes = Buffer.from(await fileResponse.arrayBuffer());
    return {
      bytes,
      contentType: fileResponse.headers.get("content-type") || mimeForExtension(fileInfo.filename),
      metadata: { promptId, filename: fileInfo.filename },
    };
  }

  private async runComfy(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    const headers = this.authHeaders(provider, secret, "key");
    const width = clampDimension(input.width, 1024);
    const height = clampDimension(input.height, 1024);
    const seed = input.seed ?? Math.floor(Math.random() * 2_147_483_647);
    const duration = clampDuration(input.durationSeconds, 5);
    let inputName = "";
    const image = input.inputImages?.[0];
    if (image) inputName = await this.uploadComfyInput(provider, image, secret, headers, ctx);
    let maskName = "";
    if (input.mask) maskName = await this.uploadComfyInput(provider, { ...input.mask, contentType: "image/png", filename: input.mask.filename || "mask.png" }, secret, headers, ctx);
    let videoName = "";
    if (input.inputVideo) videoName = await this.uploadComfyInput(provider, input.inputVideo, secret, headers, ctx);
    const customWorkflow = input.extra?.workflow && typeof input.extra.workflow === "object" ? input.extra.workflow : provider.workflow;
    const workflow = customWorkflow
      ? this.substituteWorkflow(customWorkflow, {
          prompt: input.prompt,
          negative_prompt: input.negativePrompt ?? "",
          width,
          height,
          seed,
          duration,
          checkpoint: provider.checkpoint ?? "",
          input_image: inputName,
          mask_image: maskName,
          input_video: videoName,
          operation: input.operation,
        })
      : defaultComfyWorkflow({ prompt: operationPrompt(input.operation, input.prompt, input.negativePrompt), negativePrompt: input.negativePrompt, width, height, checkpoint: provider.checkpoint, inputName, maskName });
    const output = await this.runComfyWorkflow(provider, workflow, headers, ctx);
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType: output.contentType,
      bytes: output.bytes,
      metadata: { model: input.model || provider.model || "comfyui-workflow", width, height, seed, operation: input.operation, ...output.metadata },
    };
  }

  // -------------------------------------------------------------------------
  // Google Gemini / Nano Banana / Veo
  // -------------------------------------------------------------------------

  private async runGoogle(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    if (isVideoOperation(input.operation)) {
      return this.runGoogleVideo(provider, input, secret, ctx);
    }
    if (!isMediaImageOperation(input.operation)) {
      throw new CreativeError("provider_capability_unsupported", `Google (${provider.id}) não suporta ${input.operation}.`, { providerId: provider.id, operation: input.operation });
    }
    const model = input.model || this.defaultModel(provider, input.operation) || "gemini-2.5-flash-image";
    const headers = { ...this.authHeaders(provider, secret, "google"), "content-type": "application/json" };
    const parts: unknown[] = [{ text: `${operationPrompt(input.operation, input.prompt, input.negativePrompt)}${input.width && input.height ? `\nDimensões desejadas: ${clampDimension(input.width, 1024)}x${clampDimension(input.height, 1024)}.` : ""}` }];
    for (const image of input.inputImages ?? []) {
      parts.push({ inlineData: { mimeType: image.contentType || "image/png", data: image.bytes.toString("base64") } });
    }
    if (input.mask) {
      parts.push({ text: "Máscara (região branca = editar):" });
      parts.push({ inlineData: { mimeType: "image/png", data: input.mask.bytes.toString("base64") } });
    }
    const body = {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(input.seed !== undefined ? { seed: input.seed } : {}),
      },
    };
    const response = await this.request(
      provider,
      `${provider.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
      { method: "POST", body: JSON.stringify(body) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const json = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }> } }>;
      promptFeedback?: { blockReason?: string };
    };
    const responseParts = json.candidates?.[0]?.content?.parts ?? [];
    let imagePart: { mimeType?: string; data?: string } | null = null;
    const texts: string[] = [];
    for (const part of responseParts) {
      const inline = part.inlineData ?? (part.inline_data ? { mimeType: part.inline_data.mime_type, data: part.inline_data.data } : undefined);
      if (inline?.data) imagePart = inline;
      if (part.text) texts.push(part.text);
    }
    if (!imagePart?.data) {
      throw new CreativeError("provider_invalid_response", `Google ${provider.id} não retornou imagem${texts.length ? ` (texto: ${texts.join(" ").slice(0, 200)})` : ""}`, {
        providerId: provider.id,
        model,
        blockReason: json.promptFeedback?.blockReason ?? null,
      });
    }
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType: imagePart.mimeType || "image/png",
      bytes: Buffer.from(imagePart.data, "base64"),
      text: texts.join("\n").trim() || undefined,
      metadata: { model, operation: input.operation, width: input.width ?? null, height: input.height ?? null },
    };
  }

  private async runGoogleVideo(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    const model = input.model || this.defaultModel(provider, input.operation) || "veo-3.0-generate-preview";
    const headers = { ...this.authHeaders(provider, secret, "google"), "content-type": "application/json" };
    const image = input.inputImages?.[0];
    if (input.operation === "image_to_video" && !image) {
      throw new CreativeError("provider_input_required", "image_to_video requer uma imagem de entrada.", { operation: input.operation });
    }
    if (input.operation === "video_to_video") {
      throw new CreativeError(
        "provider_capability_unsupported",
        `O adaptador Google Veo não implementa video_to_video; use fal/replicate/comfyui/runway ou configure capabilities diferentes.`,
        { providerId: provider.id, operation: input.operation },
      );
    }
    const durationSeconds = clampDuration(input.durationSeconds, 5);
    const aspectRatio = input.aspectRatio ?? ((input.width ?? 0) < (input.height ?? 0) ? "9:16" : "16:9");
    const instance: Record<string, unknown> = { prompt: input.prompt };
    if (image) {
      instance.image = { bytesBase64Encoded: image.bytes.toString("base64"), mimeType: image.contentType || "image/png" };
    }
    const body = {
      instances: [instance],
      parameters: { aspectRatio, durationSeconds, ...(input.negativePrompt ? { negativePrompt: input.negativePrompt } : {}), ...(input.seed !== undefined ? { seed: input.seed } : {}) },
    };
    const start = await this.request(
      provider,
      `${provider.baseUrl}/models/${encodeURIComponent(model)}:predictLongRunning`,
      { method: "POST", body: JSON.stringify(body) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const operation = await start.json() as { name?: string; done?: boolean; error?: { message?: string }; response?: Record<string, unknown> };
    const operationName = operation.name;
    if (!operationName) throw new CreativeError("provider_invalid_response", `Google ${provider.id} não retornou nome da operação de vídeo`, { providerId: provider.id });
    const deadline = Date.now() + provider.timeoutMs;
    let final = operation;
    while (!final.done && Date.now() < deadline) {
      if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração de vídeo cancelada");
      await new Promise((resolve) => setTimeout(resolve, 500));
      const poll = await this.request(provider, `${provider.baseUrl}/${operationName.replace(/^\/+/, "")}`, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      final = await poll.json() as typeof final;
      if (final.error) {
        throw new CreativeError("provider_request_failed", `Operação Veo falhou: ${final.error.message ?? "erro desconhecido"}`, { providerId: provider.id, operationName });
      }
    }
    if (!final.done) throw new CreativeError("provider_timeout", `Veo não concluiu a operação dentro de ${provider.timeoutMs} ms`, { providerId: provider.id, operationName });
    const response = (final.response ?? {}) as Record<string, unknown>;
    const generated = response.generateVideoResponse as Record<string, unknown> | undefined;
    const samples = (generated?.generatedSamples ?? response.videos ?? response.generatedSamples ?? []) as Array<Record<string, unknown>>;
    const first = samples[0] ?? {};
    const video = (first.video ?? first) as Record<string, unknown>;
    let bytes: Buffer | null = null;
    let contentType = "video/mp4";
    const base64 = asString(video.bytesBase64Encoded);
    if (base64) {
      bytes = Buffer.from(base64, "base64");
      contentType = asString(video.mimeType) || contentType;
    } else if (asString(video.uri)) {
      const uri = asString(video.uri);
      const url = uri.startsWith("http") ? uri : `${provider.baseUrl}/${uri.replace(/^\/+/, "")}`;
      const downloadHeaders = this.authHeaders(provider, secret, "google");
      const responseDownload = await this.request(provider, url, { method: "GET" }, downloadHeaders, provider.timeoutMs, ctx.signal);
      bytes = Buffer.from(await responseDownload.arrayBuffer());
      contentType = responseDownload.headers.get("content-type") || contentType;
    }
    if (!bytes) {
      throw new CreativeError("provider_invalid_response", `Google ${provider.id} concluiu a operação sem arquivo de vídeo`, { providerId: provider.id, operationName });
    }
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType,
      bytes,
      metadata: { model, operation: input.operation, durationSeconds, aspectRatio, operationName },
    };
  }

  // -------------------------------------------------------------------------
  // fal.ai queue API
  // -------------------------------------------------------------------------

  private async runFal(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    const model = input.model || this.defaultModel(provider, input.operation);
    if (!model) throw new CreativeError("provider_model_required", `Informe model para o provedor fal "${provider.id}".`, { providerId: provider.id });
    const headers = { ...this.authHeaders(provider, secret, "key"), "content-type": "application/json" };
    const payload: Record<string, unknown> = { prompt: operationPrompt(input.operation, input.prompt, input.negativePrompt), ...filterGatewayExtra(input.extra) };
    if (input.negativePrompt) payload.negative_prompt = input.negativePrompt;
    if (isMediaImageOperation(input.operation) && input.operation !== "upscaling" && input.operation !== "segmentation") {
      payload.image_size = { width: clampDimension(input.width, 1024), height: clampDimension(input.height, 1024) };
    }
    if (input.inputImages && input.inputImages.length > 0) {
      payload.image_url = dataUrl(input.inputImages[0]!);
      if (input.inputImages.length > 1) payload.image_urls = input.inputImages.map(dataUrl);
    }
    if (input.inputVideo) payload.video_url = dataUrl(input.inputVideo);
    if (input.mask) payload.mask_url = dataUrl(input.mask);
    if (input.durationSeconds !== undefined) payload.duration = clampDuration(input.durationSeconds, 5);
    if (input.seed !== undefined) payload.seed = input.seed;
    if (input.aspectRatio) payload.aspect_ratio = input.aspectRatio;
    const baseUrl = provider.baseUrl.replace(/\/+$/, "");
    const submit = await this.request(
      provider,
      `${baseUrl}/${model.replace(/^\/+/, "")}`,
      { method: "POST", body: JSON.stringify(payload) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const submission = await submit.json() as { request_id?: string; status_url?: string; response_url?: string };
    const requestId = submission.request_id;
    const statusUrl = submission.status_url || (requestId ? `${baseUrl}/${model}/requests/${requestId}/status` : "");
    const responseUrl = submission.response_url || (requestId ? `${baseUrl}/${model}/requests/${requestId}` : "");
    if (!responseUrl) throw new CreativeError("provider_invalid_response", `fal (${provider.id}) não retornou request_id/response_url`, { providerId: provider.id });
    const deadline = Date.now() + provider.timeoutMs;
    let outputJson: Record<string, unknown> | null = null;
    if (statusUrl) {
      while (Date.now() < deadline) {
        if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração fal.ai cancelada");
        const statusRes = await this.request(provider, statusUrl, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
        const status = await statusRes.json() as { status?: string };
        if (status.status === "COMPLETED") {
          const resultRes = await this.request(provider, responseUrl, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
          outputJson = await resultRes.json() as Record<string, unknown>;
          break;
        }
        if (status.status === "FAILED" || status.status === "ERROR" || status.status === "CANCELLED") {
          throw new CreativeError("provider_request_failed", `fal (${provider.id}) falhou com status ${status.status}`, { providerId: provider.id, requestId });
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } else {
      const resultRes = await this.request(provider, responseUrl, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      outputJson = await resultRes.json() as Record<string, unknown>;
    }
    if (!outputJson) throw new CreativeError("provider_timeout", `fal (${provider.id}) não concluiu dentro de ${provider.timeoutMs} ms`, { providerId: provider.id, requestId });
    const extracted = extractRemoteOutput(outputJson);
    if (!extracted) throw new CreativeError("provider_invalid_response", `fal (${provider.id}) retornou saída sem mídia`, { providerId: provider.id, keys: Object.keys(outputJson) });
    let bytes = extracted.bytes;
    let contentType = extracted.contentType;
    if (!bytes && extracted.url) {
      const download = await this.request(provider, extracted.url, { method: "GET" }, {}, provider.timeoutMs, ctx.signal);
      bytes = Buffer.from(await download.arrayBuffer());
      contentType = download.headers.get("content-type") || contentType;
    }
    if (!bytes) throw new CreativeError("provider_invalid_response", `fal (${provider.id}) não retornou bytes de mídia`, { providerId: provider.id });
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType: extracted.contentType || contentType || (isVideoOperation(input.operation) ? "video/mp4" : "image/png"),
      bytes,
      text: extracted.text,
      metadata: { model, operation: input.operation, requestId: requestId ?? null, ...(input.seed !== undefined ? { seed: input.seed } : {}) },
    };
  }

  // -------------------------------------------------------------------------
  // Replicate predictions API
  // -------------------------------------------------------------------------

  private async runReplicate(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    const model = input.model || this.defaultModel(provider, input.operation);
    if (!model) throw new CreativeError("provider_model_required", `Informe model (owner/name) para o provedor Replicate "${provider.id}".`, { providerId: provider.id });
    const headers = { ...this.authHeaders(provider, secret, "bearer"), "content-type": "application/json", prefer: "wait=5" };
    const payload: Record<string, unknown> = { prompt: operationPrompt(input.operation, input.prompt, input.negativePrompt), ...filterGatewayExtra(input.extra) };
    if (input.negativePrompt) payload.negative_prompt = input.negativePrompt;
    if (input.inputImages && input.inputImages.length > 0) payload.image = dataUrl(input.inputImages[0]!);
    if (input.inputImages && input.inputImages.length > 1) payload.images = input.inputImages.map(dataUrl);
    if (input.mask) payload.mask = dataUrl(input.mask);
    if (input.inputVideo) {
      if (isVideoOperation(input.operation) && input.operation !== "image_to_video") payload.video = dataUrl(input.inputVideo);
      else payload.video = dataUrl(input.inputVideo);
    }
    if (input.width) payload.width = clampDimension(input.width, 1024);
    if (input.height) payload.height = clampDimension(input.height, 1024);
    if (input.durationSeconds !== undefined) payload.duration = clampDuration(input.durationSeconds, 5);
    if (input.seed !== undefined) payload.seed = input.seed;
    const endpoint = model.includes("/") ? `${provider.baseUrl}/models/${model}/predictions` : `${provider.baseUrl}/predictions`;
    const body = model.includes("/") ? payload : { ...payload, version: model };
    const response = await this.request(
      provider,
      endpoint,
      { method: "POST", body: JSON.stringify(body) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    let prediction = await response.json() as { id?: string; status?: string; output?: unknown; error?: unknown; urls?: { get?: string; cancel?: string } };
    const pollUrl = prediction.urls?.get || (prediction.id ? `${provider.baseUrl}/predictions/${prediction.id}` : "");
    const deadline = Date.now() + provider.timeoutMs;
    while (prediction.status && !["succeeded", "failed", "canceled"].includes(prediction.status) && Date.now() < deadline) {
      if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração Replicate cancelada");
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (!pollUrl) break;
      const poll = await this.request(provider, pollUrl, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      prediction = await poll.json() as typeof prediction;
    }
    if (prediction.status !== "succeeded") {
      throw new CreativeError(
        prediction.status === "failed" ? "provider_request_failed" : "provider_timeout",
        `Replicate (${provider.id}) terminou com status ${prediction.status ?? "desconhecido"}${prediction.error ? `: ${typeof prediction.error === "string" ? prediction.error : JSON.stringify(prediction.error).slice(0, 200)}` : ""}`,
        { providerId: provider.id, predictionId: prediction.id ?? null },
      );
    }
    const extracted = extractRemoteOutput({ output: prediction.output });
    if (!extracted) throw new CreativeError("provider_invalid_response", `Replicate (${provider.id}) retornou saída sem mídia`, { providerId: provider.id });
    const defaultContentType = isVideoOperation(input.operation) ? "video/mp4" : "image/png";
    let bytes = extracted.bytes;
    let contentType = extracted.contentType || defaultContentType;
    if (!bytes && extracted.url) {
      const download = await this.request(provider, extracted.url, { method: "GET" }, {}, provider.timeoutMs, ctx.signal);
      bytes = Buffer.from(await download.arrayBuffer());
      contentType = download.headers.get("content-type") || contentType;
    }
    if (!bytes) throw new CreativeError("provider_invalid_response", `Replicate (${provider.id}) não retornou bytes de mídia`, { providerId: provider.id });
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType,
      bytes,
      text: extracted.text,
      metadata: { model, operation: input.operation, predictionId: prediction.id ?? null, ...(input.seed !== undefined ? { seed: input.seed } : {}) },
    };
  }

  // -------------------------------------------------------------------------
  // Runway tasks API
  // -------------------------------------------------------------------------

  private async runRunway(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    if (!isVideoOperation(input.operation)) {
      throw new CreativeError("provider_capability_unsupported", `Runway (${provider.id}) não declara a operação ${input.operation}.`, { providerId: provider.id, operation: input.operation });
    }
    const model = input.model || this.defaultModel(provider, input.operation) || "gen4_turbo";
    const headers = {
      ...this.authHeaders(provider, secret, "bearer"),
      "content-type": "application/json",
      "x-runway-version": "2024-11-06",
    };
    const promptImage = input.inputImages?.[0];
    if (input.operation === "image_to_video" && !promptImage) {
      throw new CreativeError("provider_input_required", "image_to_video requer imagem de entrada.", { operation: input.operation });
    }
    if (input.operation === "video_to_video" && !input.inputVideo) {
      throw new CreativeError("provider_input_required", "video_to_video requer vídeo de entrada.", { operation: input.operation });
    }
    const body: Record<string, unknown> = {
      model,
      promptText: input.prompt,
      duration: clampDuration(input.durationSeconds, 5),
      ratio: input.aspectRatio ?? ((input.width ?? 0) < (input.height ?? 0) ? "720:1280" : "1280:720"),
      ...(input.seed !== undefined ? { seed: input.seed } : {}),
    };
    if (promptImage) body.promptImage = dataUrl(promptImage);
    if (input.inputVideo) body.videoUri = dataUrl(input.inputVideo);
    if (input.mask) body.mask = dataUrl(input.mask);
    Object.assign(body, filterGatewayExtra(input.extra));
    const endpoint = input.operation === "image_to_video" ? "/image_to_video" : input.operation === "video_to_video" ? "/video_to_video" : "/text_to_video";
    const start = await this.request(
      provider,
      `${provider.baseUrl}${endpoint}`,
      { method: "POST", body: JSON.stringify(body) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    const task = await start.json() as { id?: string; status?: string; output?: unknown; failure?: string };
    const taskId = task.id;
    if (!taskId) throw new CreativeError("provider_invalid_response", `Runway (${provider.id}) não retornou task id`, { providerId: provider.id });
    const deadline = Date.now() + provider.timeoutMs;
    let current = task;
    while (!["SUCCEEDED", "FAILED", "CANCELLED"].includes(String(current.status ?? "")) && Date.now() < deadline) {
      if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração Runway cancelada");
      await new Promise((resolve) => setTimeout(resolve, 500));
      const poll = await this.request(provider, `${provider.baseUrl}/tasks/${taskId}`, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      current = await poll.json() as typeof current;
    }
    if (current.status !== "SUCCEEDED") {
      throw new CreativeError(
        current.status === "FAILED" ? "provider_request_failed" : "provider_timeout",
        `Runway (${provider.id}) terminou com status ${current.status ?? "desconhecido"}${current.failure ? `: ${current.failure.slice(0, 200)}` : ""}`,
        { providerId: provider.id, taskId },
      );
    }
    const urls = Array.isArray(current.output) ? current.output.filter((u): u is string => typeof u === "string") : typeof current.output === "string" ? [current.output] : [];
    const url = urls[0];
    if (!url) throw new CreativeError("provider_invalid_response", `Runway (${provider.id}) concluiu sem URL de saída`, { providerId: provider.id, taskId });
    const download = await this.request(provider, url, { method: "GET" }, {}, provider.timeoutMs, ctx.signal);
    const bytes = Buffer.from(await download.arrayBuffer());
    return {
      providerId: provider.id,
      providerType: provider.type,
      operation: input.operation,
      contentType: download.headers.get("content-type") || "video/mp4",
      bytes,
      metadata: { model, operation: input.operation, taskId },
    };
  }

  // -------------------------------------------------------------------------
  // Canva Connect API (design bridge)
  // -------------------------------------------------------------------------

  private async runCanva(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, secondary: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    void secondary;
    const headers = { ...this.authHeaders(provider, secret, "bearer"), "content-type": "application/json" };
    if (input.operation === "design_list") {
      const response = await this.request(provider, `${provider.baseUrl}/designs?limit=50`, { method: "GET" }, headers, provider.timeoutMs, ctx.signal);
      const json = await response.json() as { items?: Array<Record<string, unknown>>; continuation?: string | null };
      const items = (json.items ?? []).map((item) => {
        const urls = (item.urls && typeof item.urls === "object" ? item.urls : {}) as Record<string, unknown>;
        const thumb = (item.thumbnail && typeof item.thumbnail === "object" ? item.thumbnail : {}) as Record<string, unknown>;
        return {
        id: String(item.id ?? ""),
        title: String(item.title ?? ""),
        url: String(urls.edit_url ?? item.url ?? ""),
        thumbnailUrl: thumb.url ? String(thumb.url) : null,
        pageCount: item.page_count ?? null,
        updatedAt: item.updated_at ?? null,
        providerId: provider.id,
        type: "canva",
        };
      });
      return {
        providerId: provider.id,
        providerType: provider.type,
        operation: input.operation,
        contentType: "application/json",
        items,
        metadata: { model: "canva-connect", count: items.length, continuation: json.continuation ?? null },
      };
    }
    if (input.operation === "design_export") {
      const designId = input.designId || asString(input.extra?.designId);
      if (!designId) throw new CreativeError("provider_input_required", "design_export no Canva requer designId.", { providerId: provider.id });
      const formatType = (input.format || asString(input.extra?.formatType) || "PNG").toUpperCase();
      const allowedFormats = ["PNG", "PDF", "JPG"];
      if (!allowedFormats.includes(formatType)) {
        throw new CreativeError("provider_invalid_format", `Formato Canva inválido: ${formatType}. Use PNG, PDF ou JPG.`, { providerId: provider.id });
      }
      const start = await this.request(
        provider,
        `${provider.baseUrl}/designs/${encodeURIComponent(designId)}/exports`,
        { method: "POST", body: JSON.stringify({ format: { type: formatType } }) },
        headers,
        provider.timeoutMs,
        ctx.signal,
      );
      const job = await start.json() as { job?: { id?: string; status?: string; urls?: string[]; error?: unknown } };
      let jobState = job.job ?? {};
      const jobId = jobState.id;
      if (!jobId) throw new CreativeError("provider_invalid_response", `Canva (${provider.id}) não retornou job de exportação`, { providerId: provider.id });
      const deadline = Date.now() + provider.timeoutMs;
      while (jobState.status !== "success" && jobState.status !== "failed" && Date.now() < deadline) {
        if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Exportação Canva cancelada");
        await new Promise((resolve) => setTimeout(resolve, 500));
        const poll = await this.request(
          provider,
          `${provider.baseUrl}/designs/${encodeURIComponent(designId)}/exports/${encodeURIComponent(jobId)}`,
          { method: "GET" },
          headers,
          provider.timeoutMs,
          ctx.signal,
        );
        const polled = await poll.json() as { job?: typeof jobState };
        jobState = polled.job ?? jobState;
      }
      if (jobState.status !== "success") {
        throw new CreativeError("provider_request_failed", `Exportação Canva não concluiu (status ${jobState.status ?? "desconhecido"})`, { providerId: provider.id, designId, jobId });
      }
      const url = (jobState.urls ?? [])[0];
      if (!url) throw new CreativeError("provider_invalid_response", "Canva não retornou URL de exportação", { providerId: provider.id, jobId });
      const download = await this.request(provider, url, { method: "GET" }, {}, provider.timeoutMs, ctx.signal);
      const bytes = Buffer.from(await download.arrayBuffer());
      const contentType = formatType === "PDF" ? "application/pdf" : formatType === "JPG" ? "image/jpeg" : "image/png";
      return {
        providerId: provider.id,
        providerType: provider.type,
        operation: input.operation,
        contentType: download.headers.get("content-type") || contentType,
        bytes,
        metadata: { designId, formatType, jobId, providerUrl: provider.baseUrl },
      };
    }
    throw new CreativeError("provider_capability_unsupported", `Canva (${provider.id}) não declara a operação ${input.operation}.`, { providerId: provider.id, operation: input.operation });
  }

  // -------------------------------------------------------------------------
  // Penpot RPC (design bridge)
  // -------------------------------------------------------------------------

  private async runPenpot(provider: GatewayProvider, input: ExecuteOperationInput, secret: string | null, ctx: ProviderCallContext): Promise<ExecuteOperationResult> {
    const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
    if (secret) headers.authorization = `Token ${secret}`;
    const rpc = async (command: string, body: JsonObject): Promise<Response> => this.request(
      provider,
      `${provider.baseUrl}/api/rpc/command/${command}`,
      { method: "POST", body: JSON.stringify(body) },
      headers,
      provider.timeoutMs,
      ctx.signal,
    );
    if (input.operation === "design_list") {
      const projectsRes = await rpc("get-projects", {});
      const projects = await projectsRes.json() as Array<Record<string, unknown>> | { projects?: Array<Record<string, unknown>> };
      const projectList = Array.isArray(projects) ? projects : projects.projects ?? [];
      const items: JsonObject[] = [];
      for (const project of projectList.slice(0, 20)) {
        const projectId = String(project.id ?? "");
        if (!projectId) continue;
        try {
          const filesRes = await rpc("get-project-files", { projectId });
          const files = await filesRes.json() as Array<Record<string, unknown>> | { files?: Array<Record<string, unknown>> };
          const fileList = Array.isArray(files) ? files : files.files ?? [];
          for (const file of fileList) {
            items.push({
              id: String(file.id ?? ""),
              projectId,
              title: String(file.name ?? file.title ?? ""),
              url: `${provider.baseUrl}/#/workspace?file-id=${String(file.id ?? "")}`,
              updatedAt: file.modifiedAt ?? file["modified-at"] ?? null,
              providerId: provider.id,
              type: "penpot",
            });
          }
        } catch (err) {
          this.logger?.warn(`Penpot get-project-files falhou para ${projectId}: ${errorMessageOf(err)}`);
        }
      }
      return {
        providerId: provider.id,
        providerType: provider.type,
        operation: input.operation,
        contentType: "application/json",
        items,
        metadata: { model: "penpot-rpc", count: items.length, projects: projectList.length },
      };
    }
    if (input.operation === "design_export") {
      const fileId = input.designId || asString(input.extra?.fileId);
      if (!fileId) throw new CreativeError("provider_input_required", "design_export no Penpot requer designId (fileId).", { providerId: provider.id });
      const response = await rpc("export-binfile", { fileId });
      const contentType = response.headers.get("content-type") || "application/octet-stream";
      const bytes = Buffer.from(await response.arrayBuffer());
      return {
        providerId: provider.id,
        providerType: provider.type,
        operation: input.operation,
        contentType,
        bytes,
        metadata: { fileId, command: "export-binfile" },
      };
    }
    throw new CreativeError("provider_capability_unsupported", `Penpot (${provider.id}) não declara a operação ${input.operation}.`, { providerId: provider.id, operation: input.operation });
  }
}

function extractRemoteOutput(json: Record<string, unknown>): { url?: string; bytes?: Buffer; contentType?: string; text?: string } | null {
  const visit = (value: unknown, depth = 0): { url?: string; bytes?: Buffer; contentType?: string; text?: string } | null => {
    if (depth > 4 || value === null || value === undefined) return null;
    if (typeof value === "string") {
      if (/^https?:\/\//i.test(value)) return { url: value };
      return null;
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        const found = visit(entry, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (typeof record.url === "string") return { url: record.url, contentType: typeof record.content_type === "string" ? record.content_type : undefined };
      if (typeof record.uri === "string" && /^https?:\/\//i.test(record.uri)) return { url: record.uri };
      if (typeof record.b64_json === "string") return { bytes: Buffer.from(record.b64_json, "base64"), contentType: typeof record.content_type === "string" ? record.content_type : undefined };
      if (typeof record.bytesBase64Encoded === "string") return { bytes: Buffer.from(record.bytesBase64Encoded, "base64"), contentType: typeof record.mimeType === "string" ? record.mimeType : undefined };
      for (const key of ["output", "outputs", "images", "image", "videos", "video", "data", "result", "results", "mask", "masks"]) {
        if (key in record) {
          const found = visit(record[key], depth + 1);
          if (found) return found;
        }
      }
      if (typeof record.text === "string") return { text: record.text };
    }
    return null;
  };
  return visit(json);
}

function defaultComfyWorkflow(options: {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  checkpoint?: string;
  inputName: string;
  maskName: string;
}): JsonObject {
  const seed = Math.floor(Math.random() * 2_147_483_647);
  return {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: options.checkpoint || "{{checkpoint}}" } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: options.prompt, clip: ["1", 1] } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: options.negativePrompt || "", clip: ["1", 1] } },
    "4": { class_type: "EmptyLatentImage", inputs: { width: options.width, height: options.height, batch_size: 1 } },
    "5": { class_type: "KSampler", inputs: { seed, steps: 20, cfg: 7, sampler_name: "euler", scheduler: "normal", denoise: 1, model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0] } },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { filename_prefix: "squadia", images: ["6", 0] } },
  };
}
