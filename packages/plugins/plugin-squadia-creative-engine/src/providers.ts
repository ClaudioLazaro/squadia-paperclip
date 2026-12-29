import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CreativeError, errorMessageOf } from "./errors.js";
import { mimeForExtension, nowIso } from "./paths.js";
import type {
  CreativeDb,
  ExternalProviderConfig,
  HostBridge,
  HostLogger,
  JsonObject,
  ProviderUsageRow,
  RuntimeConfig,
  SecretRefLike,
} from "./types.js";

interface ResolvedProvider {
  id: string;
  kind: "image" | "video" | "tts" | "stt" | "vision";
  type: "openai" | "comfyui";
  baseUrl: string;
  secretRef?: SecretRefLike;
  configPath: string;
  model?: string;
  voice?: string;
  workflow?: JsonObject;
  checkpoint?: string;
  costPerCallCents: number;
  timeoutMs: number;
}

export interface ProviderCallContext {
  companyId: string;
  jobId: string | null;
  workDir: string;
  signal?: AbortSignal;
  authorizeSpend?: boolean;
}

export interface ProviderOutput {
  providerId: string;
  contentType: string;
  bytes: Buffer;
  metadata: JsonObject;
}

const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function resolveProviders(config: RuntimeConfig, kind: ResolvedProvider["kind"]): ResolvedProvider[] {
  const result: ResolvedProvider[] = [];
  for (const provider of config.providers ?? []) {
    if (!provider || typeof provider !== "object" || provider.enabled === false) continue;
    if (provider.kind !== kind) continue;
    const rawType = provider.type ?? (provider.workflow || provider.checkpoint ? "comfyui" : "openai");
    if (rawType !== "openai" && rawType !== "comfyui") continue;
    const type: "openai" | "comfyui" = rawType;
    const baseUrl = provider.baseUrl?.trim() || (type === "openai" ? DEFAULT_OPENAI_BASE : "");
    if (!baseUrl) continue;
    result.push({
      id: provider.id?.trim() || `${type}-${kind}`,
      kind,
      type,
      baseUrl: normalizeBaseUrl(baseUrl),
      secretRef: provider.secretRef,
      configPath: `providers.${provider.id ?? type}.secretRef`,
      model: provider.model,
      voice: provider.voice,
      workflow: provider.workflow,
      checkpoint: provider.checkpoint,
      costPerCallCents: Math.max(0, Math.round(provider.costPerCallCents ?? 0)),
      timeoutMs: Math.max(1000, Math.min(provider.timeoutMs ?? 120_000, 600_000)),
    });
  }
  const shorthand: Array<{ id: string; type: "openai" | "comfyui"; baseUrl?: string; secretRef?: SecretRefLike; configPath: string; extra: Partial<ResolvedProvider> }> = [];
  if (config.openaiBaseUrl || config.openaiApiKey) {
    shorthand.push({
      id: "openai",
      type: "openai",
      baseUrl: config.openaiBaseUrl || DEFAULT_OPENAI_BASE,
      secretRef: config.openaiApiKey,
      configPath: "openaiApiKey",
      extra: {
        model: kind === "image" ? config.openaiImageModel ?? "gpt-image-1"
          : kind === "tts" ? config.openaiTtsModel ?? "gpt-4o-mini-tts"
            : kind === "stt" ? config.openaiSttModel ?? "whisper-1"
              : kind === "vision" ? config.openaiVisionModel ?? "gpt-4o-mini"
                : undefined,
        voice: config.openaiTtsVoice ?? "alloy",
      },
    });
  }
  if (config.comfyuiUrl && (kind === "image" || kind === "video")) {
    shorthand.push({
      id: "comfyui",
      type: "comfyui",
      baseUrl: config.comfyuiUrl,
      secretRef: config.comfyuiApiKey,
      configPath: "comfyuiApiKey",
      extra: { workflow: config.comfyuiWorkflow, checkpoint: config.comfyuiCheckpoint },
    });
  }
  const existingIds = new Set(result.map((p) => p.id));
  for (const entry of shorthand) {
    if (existingIds.has(entry.id)) continue;
    const supports =
      entry.type === "openai"
        ? true
        : kind === "image" || kind === "video";
    if (!supports) continue;
    result.push({
      id: entry.id,
      kind,
      type: entry.type,
      baseUrl: normalizeBaseUrl(entry.baseUrl!),
      secretRef: entry.secretRef,
      configPath: entry.configPath,
      costPerCallCents: 0,
      timeoutMs: 180_000,
      ...entry.extra,
    });
  }
  return result;
}

export function listConfiguredProviders(config: RuntimeConfig): Array<{
  id: string;
  kinds: Array<ResolvedProvider["kind"]>;
  type: "openai" | "comfyui";
  ready: boolean;
  reason?: string;
}> {
  const byId = new Map<string, { id: string; kinds: Array<ResolvedProvider["kind"]>; type: "openai" | "comfyui" }>();
  for (const kind of ["image", "video", "tts", "stt", "vision"] as const) {
    for (const provider of resolveProviders(config, kind)) {
      const existing = byId.get(provider.id) ?? { id: provider.id, kinds: [], type: provider.type };
      if (!existing.kinds.includes(kind)) existing.kinds.push(kind);
      byId.set(provider.id, existing);
    }
  }
  return [...byId.values()].map((provider) => ({
    ...provider,
    ready: config.externalProvidersEnabled === true,
    reason: config.externalProvidersEnabled === true ? undefined : "externalProvidersEnabled não está ativo",
  }));
}

export function localProviderCatalog(): Array<{ id: string; kinds: string[]; description: string }> {
  return [
    { id: "local", kinds: ["image", "video", "tts", "stt", "document", "presentation", "pattern"], description: "Composição e assets gráficos determinísticos com SVG/Sharp/Resvg/FFmpeg (sem custo, sem rede); não gera fotografia fotorrealista." },
    { id: "comfyui", kinds: ["image", "video"], description: "ComfyUI local/remoto configurado pelo operador para geração de imagens, edições e vídeo com workflows próprios." },
    { id: "openai", kinds: ["image", "tts", "stt", "vision"], description: "Endpoint compatível com OpenAI configurado pelo operador (geração, edição com máscara e revisão multimodal quando o modelo suportar)." },
  ];
}

function substituteWorkflow(value: unknown, vars: Record<string, string | number>): unknown {
  if (typeof value === "string") {
    return value.replace(/\{\{(\w+)\}\}/g, (_match, key: string) =>
      vars[key] !== undefined ? String(vars[key]) : "",
    );
  }
  if (Array.isArray(value)) return value.map((entry) => substituteWorkflow(entry, vars));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = substituteWorkflow(entry, vars);
    }
    return out;
  }
  return value;
}

function defaultComfyWorkflow(options: { prompt: string; negativePrompt?: string; width: number; height: number; checkpoint?: string }): JsonObject {
  const seed = Math.floor(Math.random() * 2_147_483_647);
  return {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: options.checkpoint || "{{checkpoint}}" },
    },
    "2": {
      class_type: "CLIPTextEncode",
      inputs: { text: options.prompt, clip: ["1", 1] },
    },
    "3": {
      class_type: "CLIPTextEncode",
      inputs: { text: options.negativePrompt || "", clip: ["1", 1] },
    },
    "4": {
      class_type: "EmptyLatentImage",
      inputs: { width: options.width, height: options.height, batch_size: 1 },
    },
    "5": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 20,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
      },
    },
    "6": {
      class_type: "VAEDecode",
      inputs: { samples: ["5", 0], vae: ["1", 2] },
    },
    "7": {
      class_type: "SaveImage",
      inputs: { filename_prefix: "squadia", images: ["6", 0] },
    },
  };
}

export class ProviderService {
  private readonly host: HostBridge;
  private readonly db: CreativeDb;
  private readonly logger?: HostLogger;

  constructor(options: { host: HostBridge; db: CreativeDb; logger?: HostLogger }) {
    this.host = options.host;
    this.db = options.db;
    this.logger = options.logger;
  }

  private pickProvider(
    config: RuntimeConfig,
    kind: ResolvedProvider["kind"],
    requestedId?: string | null,
  ): ResolvedProvider {
    if (config.externalProvidersEnabled !== true) {
      throw new CreativeError(
        "external_providers_disabled",
        "Provedores externos estão desativados. Ative externalProvidersEnabled na configuração do plugin e configure um provedor, ou use provider=local.",
        { kind, requestedProvider: requestedId ?? null },
      );
    }
    const available = resolveProviders(config, kind);
    if (available.length === 0) {
      throw new CreativeError(
        "provider_not_configured",
        `Nenhum provedor externo configurado para ${kind}. Use provider=local ou configure um provedor compatível com OpenAI/ComfyUI.`,
        { kind, requestedProvider: requestedId ?? null },
      );
    }
    if (requestedId) {
      const found = available.find((p) => p.id === requestedId);
      if (!found) {
        throw new CreativeError("provider_not_found", `Provedor "${requestedId}" não está configurado para ${kind}`, {
          kind,
          available: available.map((p) => p.id),
        });
      }
      return found;
    }
    return available[0]!;
  }

  private async secretFor(provider: ResolvedProvider, ctx: ProviderCallContext): Promise<string | null> {
    if (!provider.secretRef) return null;
    try {
      return await this.host.resolveSecret(provider.secretRef, {
        companyId: ctx.companyId,
        configPath: provider.configPath,
      });
    } catch (err) {
      throw new CreativeError(
        "provider_secret_unavailable",
        `Não foi possível resolver a credencial do provedor ${provider.id}: ${errorMessageOf(err)}`,
        { providerId: provider.id, configPath: provider.configPath },
      );
    }
  }

  private async authorizeCall(
    provider: ResolvedProvider,
    config: RuntimeConfig,
    ctx: ProviderCallContext,
  ): Promise<void> {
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
          `O provedor ${provider.id} tem custo estimado de ${provider.costPerCallCents} centavos por chamada. Confirme com o usuário e chame novamente com authorizeSpend=true (e allowPaidProviders=true na configuração do plugin).`,
          {
            providerId: provider.id,
            estimatedCostCents: provider.costPerCallCents,
            maxCostCentsPerJob: maxCost,
          },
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

  private async recordUsage(
    provider: ResolvedProvider,
    ctx: ProviderCallContext,
    status: "succeeded" | "failed",
    metadata: JsonObject,
  ): Promise<void> {
    const row: ProviderUsageRow = {
      id: randomUUID(),
      companyId: ctx.companyId,
      jobId: ctx.jobId,
      providerId: provider.id,
      kind: provider.kind,
      costCents: status === "succeeded" ? provider.costPerCallCents : 0,
      status,
      metadata,
      createdAt: nowIso(),
    };
    try {
      await this.db.recordProviderUsage(row);
    } catch (err) {
      this.logger?.warn(`Falha ao registrar uso do provedor ${provider.id}: ${errorMessageOf(err)}`);
    }
  }

  private async request(
    provider: ResolvedProvider,
    url: string,
    init: RequestInit,
    secret: string | null,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Response> {
    const headers = new Headers(init.headers ?? {});
    if (secret) headers.set("authorization", `Bearer ${secret}`);
    const signals: AbortSignal[] = [];
    if (signal) signals.push(signal);
    signals.push(AbortSignal.timeout(timeoutMs));
    let response: Response;
    const requestInit: RequestInit = {
      ...init,
      headers,
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
    };
    try {
      response = this.host.fetch
        ? await this.host.fetch(url, requestInit)
        : await fetch(url, requestInit);
    } catch (err) {
      if (signal?.aborted) throw new CreativeError("job_canceled", "Chamada ao provedor cancelada");
      const name = err instanceof Error ? err.name : "";
      if (name === "TimeoutError" || name === "AbortError") {
        throw new CreativeError("provider_timeout", `Provedor ${provider.id} excedeu o tempo limite`, {
          providerId: provider.id,
          timeoutMs,
        });
      }
      throw new CreativeError("provider_unreachable", `Falha de rede ao chamar ${provider.id}: ${errorMessageOf(err)}`, {
        providerId: provider.id,
      });
    }
    if (!response.ok) {
      const snippet = (await response.text().catch(() => "")).slice(0, 400);
      throw new CreativeError("provider_request_failed", `Provedor ${provider.id} retornou HTTP ${response.status}`, {
        providerId: provider.id,
        status: response.status,
        responseSnippet: snippet,
      });
    }
    return response;
  }

  async generateImage(
    config: RuntimeConfig,
    options: {
      provider: string;
      prompt: string;
      negativePrompt?: string;
      width: number;
      height: number;
      referenceImagePath?: string;
      referenceImages?: Array<{ bytes: Buffer; filename: string; contentType: string }>;
    },
    ctx: ProviderCallContext,
  ): Promise<ProviderOutput> {
    const firstReference = options.referenceImages?.[0];
    if (firstReference) {
      const output = await this.editImage(config, {
        provider: options.provider,
        prompt: options.prompt,
        negativePrompt: options.negativePrompt,
        image: firstReference,
        referenceImages: options.referenceImages!.slice(1),
        width: options.width,
        height: options.height,
      }, ctx);
      return output;
    }
    const provider = this.pickProvider(config, "image", options.provider);
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    try {
      let output: ProviderOutput;
      if (provider.type === "openai") {
        const model = provider.model || "gpt-image-1";
        const body: Record<string, unknown> = {
          model,
          prompt: options.prompt,
          n: 1,
          size: `${Math.max(256, Math.round(options.width))}x${Math.max(256, Math.round(options.height))}`,
          response_format: "b64_json",
        };
        if (options.negativePrompt) body.negative_prompt = options.negativePrompt;
        const response = await this.request(
          provider,
          `${provider.baseUrl}/images/generations`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
          secret,
          provider.timeoutMs,
          ctx.signal,
        );
        const json = await response.json() as { data?: Array<{ b64_json?: string; url?: string }> };
        const first = json.data?.[0];
        let bytes: Buffer;
        if (first?.b64_json) {
          bytes = Buffer.from(first.b64_json, "base64");
        } else if (first?.url) {
          const imageResponse = await this.request(provider, first.url, { method: "GET" }, null, provider.timeoutMs, ctx.signal);
          bytes = Buffer.from(await imageResponse.arrayBuffer());
        } else {
          throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou imagem`, { providerId: provider.id });
        }
        output = { providerId: provider.id, contentType: "image/png", bytes, metadata: { model, size: body.size } };
      } else {
        const vars = {
          prompt: options.prompt,
          negative_prompt: options.negativePrompt ?? "",
          width: Math.round(options.width),
          height: Math.round(options.height),
          seed: Math.floor(Math.random() * 2_147_483_647),
          checkpoint: provider.checkpoint ?? "",
        };
        const workflowTemplate = provider.workflow ?? defaultComfyWorkflow({
          prompt: options.prompt,
          negativePrompt: options.negativePrompt,
          width: options.width,
          height: options.height,
          checkpoint: provider.checkpoint,
        });
        const workflow = substituteWorkflow(workflowTemplate, vars);
        output = await this.runComfyWorkflow(provider, workflow, secret, ctx);
      }
      await this.recordUsage(provider, ctx, "succeeded", { model: provider.model ?? provider.type });
      return output;
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
  }

  async generateVideo(
    config: RuntimeConfig,
    options: {
      provider: string;
      prompt: string;
      width: number;
      height: number;
      durationSeconds?: number;
    },
    ctx: ProviderCallContext,
  ): Promise<ProviderOutput> {
    const provider = this.pickProvider(config, "video", options.provider);
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    if (provider.type !== "comfyui") {
      throw new CreativeError(
        "provider_unsupported_kind",
        `Provedor ${provider.id} não implementa geração de vídeo. Use um provedor ComfyUI com workflow de vídeo ou compose vídeos localmente com creative_compose_video/creative_generate_motion_graphics.`,
        { providerId: provider.id },
      );
    }
    try {
      const workflow = substituteWorkflow(provider.workflow ?? {}, {
        prompt: options.prompt,
        width: Math.round(options.width),
        height: Math.round(options.height),
        duration: Math.round(options.durationSeconds ?? 5),
        seed: Math.floor(Math.random() * 2_147_483_647),
      });
      const output = await this.runComfyWorkflow(provider, workflow, secret, ctx);
      await this.recordUsage(provider, ctx, "succeeded", { workflow: "custom" });
      return output;
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
  }

  private async runComfyWorkflow(
    provider: ResolvedProvider,
    workflow: unknown,
    secret: string | null,
    ctx: ProviderCallContext,
  ): Promise<ProviderOutput> {
    const clientId = randomUUID();
    const response = await this.request(
      provider,
      `${provider.baseUrl}/prompt`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: workflow, client_id: clientId }),
      },
      secret,
      provider.timeoutMs,
      ctx.signal,
    );
    const submission = await response.json() as { prompt_id?: string; error?: unknown };
    const promptId = submission.prompt_id;
    if (!promptId) {
      throw new CreativeError("provider_invalid_response", `ComfyUI não retornou prompt_id`, {
        providerId: provider.id,
        error: submission.error ?? null,
      });
    }
    const deadline = Date.now() + provider.timeoutMs;
    let fileInfo: { filename: string; subfolder?: string; type?: string } | null = null;
    while (Date.now() < deadline) {
      if (ctx.signal?.aborted) throw new CreativeError("job_canceled", "Geração cancelada");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const historyResponse = await this.request(
        provider,
        `${provider.baseUrl}/history/${encodeURIComponent(promptId)}`,
        { method: "GET" },
        secret,
        provider.timeoutMs,
        ctx.signal,
      );
      const history = await historyResponse.json() as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }>; gifs?: Array<{ filename: string; subfolder?: string; type?: string }>; videos?: Array<{ filename: string; subfolder?: string; type?: string }> }>; status?: { completed?: boolean } }>;
      const entry = history[promptId];
      if (entry?.outputs) {
        for (const output of Object.values(entry.outputs)) {
          const candidate = output.images?.[0] ?? output.videos?.[0] ?? output.gifs?.[0];
          if (candidate?.filename) {
            fileInfo = candidate;
            break;
          }
        }
        if (fileInfo) break;
        if (entry.status?.completed) break;
      }
    }
    if (!fileInfo) {
      throw new CreativeError("provider_timeout", `ComfyUI não concluiu o workflow dentro de ${provider.timeoutMs} ms`, {
        providerId: provider.id,
        promptId,
      });
    }
    const query = new URLSearchParams({
      filename: fileInfo.filename,
      subfolder: fileInfo.subfolder ?? "",
      type: fileInfo.type ?? "output",
    });
    const fileResponse = await this.request(
      provider,
      `${provider.baseUrl}/view?${query.toString()}`,
      { method: "GET" },
      secret,
      provider.timeoutMs,
      ctx.signal,
    );
    const bytes = Buffer.from(await fileResponse.arrayBuffer());
    const contentType = fileResponse.headers.get("content-type") || mimeForExtension(fileInfo.filename);
    return { providerId: provider.id, contentType, bytes, metadata: { promptId, filename: fileInfo.filename } };
  }

  private extractImageResponse(json: { data?: Array<{ b64_json?: string; url?: string }> }, provider: ResolvedProvider): Promise<{ bytes: Buffer; inline: boolean; url?: string }> {
    const first = json.data?.[0];
    if (first?.b64_json) return Promise.resolve({ bytes: Buffer.from(first.b64_json, "base64"), inline: true });
    if (first?.url) return Promise.resolve({ bytes: Buffer.alloc(0), inline: false, url: first.url });
    return Promise.reject(new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou imagem`, { providerId: provider.id }));
  }

  private async uploadComfyInput(
    provider: ResolvedProvider,
    bytes: Buffer,
    filename: string,
    contentType: string,
    secret: string | null,
    ctx: ProviderCallContext,
  ): Promise<string> {
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(bytes)], { type: contentType || "image/png" }), filename || "input.png");
    form.append("overwrite", "true");
    const response = await this.request(
      provider,
      `${provider.baseUrl}/upload/image`,
      { method: "POST", body: form },
      secret,
      provider.timeoutMs,
      ctx.signal,
    );
    const json = await response.json() as { name?: string; subfolder?: string };
    if (!json.name) throw new CreativeError("provider_invalid_response", `ComfyUI não confirmou upload de imagem`, { providerId: provider.id });
    return json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
  }

  /**
   * Provider-backed image editing: mask-based inpainting/outpainting,
   * background replacement and product-preserving variations. Uses OpenAI's
   * `/images/edits` or a ComfyUI workflow receiving `{{input_image}}`/`{{mask_image}}`.
   */
  async editImage(
    config: RuntimeConfig,
    options: {
      provider: string;
      prompt: string;
      negativePrompt?: string;
      image: { bytes: Buffer; filename: string; contentType: string };
      mask?: { bytes: Buffer; filename: string };
      referenceImages?: Array<{ bytes: Buffer; filename: string; contentType: string }>;
      width?: number;
      height?: number;
    },
    ctx: ProviderCallContext,
  ): Promise<ProviderOutput> {
    const provider = this.pickProvider(config, "image", options.provider);
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    try {
      let output: ProviderOutput;
      if (provider.type === "openai") {
        const model = provider.model || "gpt-image-1";
        const form = new FormData();
        form.append("model", model);
        form.append("prompt", options.prompt);
        form.append("n", "1");
        form.append("response_format", "b64_json");
        form.append("image", new Blob([new Uint8Array(options.image.bytes)], { type: options.image.contentType || "image/png" }), options.image.filename || "image.png");
        if (options.mask) {
          form.append("mask", new Blob([new Uint8Array(options.mask.bytes)], { type: "image/png" }), options.mask.filename || "mask.png");
        }
        for (const reference of options.referenceImages ?? []) {
          form.append("image[]", new Blob([new Uint8Array(reference.bytes)], { type: reference.contentType || "image/png" }), reference.filename || "reference.png");
        }
        if (options.width && options.height) {
          form.append("size", `${Math.max(256, Math.round(options.width))}x${Math.max(256, Math.round(options.height))}`);
        }
        const response = await this.request(
          provider,
          `${provider.baseUrl}/images/edits`,
          { method: "POST", body: form },
          secret,
          provider.timeoutMs,
          ctx.signal,
        );
        const json = await response.json() as { data?: Array<{ b64_json?: string; url?: string }> };
        const extracted = await this.extractImageResponse(json, provider);
        const bytes = !extracted.inline && extracted.url
          ? Buffer.from(await (await this.request(provider, extracted.url, { method: "GET" }, null, provider.timeoutMs, ctx.signal)).arrayBuffer())
          : extracted.bytes;
        output = { providerId: provider.id, contentType: "image/png", bytes, metadata: { model, mode: "edit", size: options.width && options.height ? `${options.width}x${options.height}` : null } };
      } else {
        if (!provider.workflow) {
          throw new CreativeError("provider_capability_unsupported", `ComfyUI (${provider.id}) exige um workflow configurado para edição com imagem/máscara.`, { providerId: provider.id });
        }
        const inputName = await this.uploadComfyInput(provider, options.image.bytes, options.image.filename, options.image.contentType, secret, ctx);
        const maskName = options.mask
          ? await this.uploadComfyInput(provider, options.mask.bytes, options.mask.filename, "image/png", secret, ctx)
          : "";
        const workflow = substituteWorkflow(provider.workflow, {
          prompt: options.prompt,
          negative_prompt: options.negativePrompt ?? "",
          width: Math.round(options.width ?? 1024),
          height: Math.round(options.height ?? 1024),
          seed: Math.floor(Math.random() * 2_147_483_647),
          checkpoint: provider.checkpoint ?? "",
          input_image: inputName,
          mask_image: maskName,
        });
        output = await this.runComfyWorkflow(provider, workflow, secret, ctx);
      }
      await this.recordUsage(provider, ctx, "succeeded", { model: provider.model ?? provider.type, mode: "edit" });
      return output;
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300), mode: "edit" });
      throw err;
    }
  }

  /**
   * Multimodal review through an OpenAI-compatible chat completions endpoint.
   * Used only when a vision provider is configured; callers must surface when
   * it is unavailable instead of claiming an AI review happened.
   */
  async reviewImage(
    config: RuntimeConfig,
    options: {
      provider?: string;
      prompt: string;
      systemPrompt?: string;
      imageBytes: Buffer;
      contentType?: string;
      maxTokens?: number;
    },
    ctx: ProviderCallContext,
  ): Promise<{ providerId: string; model: string; text: string }> {
    const provider = this.pickProvider(config, "vision", options.provider);
    if (provider.type !== "openai") {
      throw new CreativeError("provider_unsupported_kind", `Provedor ${provider.id} não suporta revisão multimodal via chat completions`, { providerId: provider.id });
    }
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    try {
      const model = provider.model || "gpt-4o-mini";
      const contentType = options.contentType || "image/png";
      const body = {
        model,
        temperature: 0,
        max_tokens: options.maxTokens ?? 1400,
        messages: [
          { role: "system", content: options.systemPrompt ?? "Você é um diretor de arte sênior e revisor de qualidade publicitária. Responda somente JSON válido." },
          {
            role: "user",
            content: [
              { type: "text", text: options.prompt },
              { type: "image_url", image_url: { url: `data:${contentType};base64,${options.imageBytes.toString("base64")}` } },
            ],
          },
        ],
      };
      const response = await this.request(
        provider,
        `${provider.baseUrl}/chat/completions`,
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
        secret,
        provider.timeoutMs,
        ctx.signal,
      );
      const json = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }> };
      const raw = json.choices?.[0]?.message?.content;
      const text = typeof raw === "string"
        ? raw
        : Array.isArray(raw) ? raw.map((part) => part.text ?? "").join("") : "";
      await this.recordUsage(provider, ctx, "succeeded", { model, kind: "vision-review" });
      return { providerId: provider.id, model, text };
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300), kind: "vision-review" });
      throw err;
    }
  }

  async synthesizeSpeech(
    config: RuntimeConfig,
    options: {
      provider: string;
      text: string;
      language?: string;
      voice?: string;
      format?: "mp3" | "wav";
    },
    ctx: ProviderCallContext,
  ): Promise<ProviderOutput> {
    const provider = this.pickProvider(config, "tts", options.provider);
    if (provider.type !== "openai") {
      throw new CreativeError("provider_unsupported_kind", `Provedor ${provider.id} não suporta TTS via esta interface`);
    }
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    try {
      const format = options.format ?? "mp3";
      const body = {
        model: provider.model || "gpt-4o-mini-tts",
        voice: options.voice || provider.voice || "alloy",
        input: options.text,
        response_format: format,
      };
      const response = await this.request(
        provider,
        `${provider.baseUrl}/audio/speech`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        secret,
        provider.timeoutMs,
        ctx.signal,
      );
      const bytes = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get("content-type") || (format === "wav" ? "audio/wav" : "audio/mpeg");
      await this.recordUsage(provider, ctx, "succeeded", { model: body.model, format });
      return { providerId: provider.id, contentType, bytes, metadata: { model: body.model, voice: body.voice, format } };
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
  }

  async transcribeAudio(
    config: RuntimeConfig,
    options: {
      provider: string;
      filePath: string;
      filename: string;
      language?: string;
    },
    ctx: ProviderCallContext,
  ): Promise<{
    providerId: string;
    text: string;
    language: string | null;
    durationSeconds: number | null;
    segments: Array<{ start: number; end: number; text: string }>;
  }> {
    const provider = this.pickProvider(config, "stt", options.provider);
    if (provider.type !== "openai") {
      throw new CreativeError("provider_unsupported_kind", `Provedor ${provider.id} não suporta transcrição via esta interface`);
    }
    await this.authorizeCall(provider, config, ctx);
    const secret = await this.secretFor(provider, ctx);
    try {
      const bytes = await readFile(options.filePath);
      const attempt = async (responseFormat: "verbose_json" | "json") => {
        const form = new FormData();
        form.append("file", new Blob([bytes]), path.basename(options.filename));
        form.append("model", provider.model || "whisper-1");
        form.append("response_format", responseFormat);
        if (options.language) form.append("language", options.language);
        return this.request(
          provider,
          `${provider.baseUrl}/audio/transcriptions`,
          { method: "POST", body: form },
          secret,
          provider.timeoutMs,
          ctx.signal,
        );
      };
      let response: Response;
      try {
        response = await attempt("verbose_json");
      } catch (err) {
        const status = err instanceof CreativeError ? err.details.status : undefined;
        if (status === 400) response = await attempt("json");
        else throw err;
      }
      const json = await response.json() as {
        text?: string;
        language?: string;
        duration?: number;
        segments?: Array<{ start?: number; end?: number; text?: string }>;
      };
      const segments = (json.segments ?? [])
        .filter((seg) => typeof seg.start === "number" && typeof seg.end === "number")
        .map((seg) => ({ start: seg.start!, end: seg.end!, text: String(seg.text ?? "").trim() }));
      await this.recordUsage(provider, ctx, "succeeded", { model: provider.model || "whisper-1" });
      return {
        providerId: provider.id,
        text: String(json.text ?? "").trim(),
        language: json.language ?? null,
        durationSeconds: typeof json.duration === "number" ? json.duration : null,
        segments,
      };
    } catch (err) {
      await this.recordUsage(provider, ctx, "failed", { error: errorMessageOf(err).slice(0, 300) });
      throw err;
    }
  }
}
