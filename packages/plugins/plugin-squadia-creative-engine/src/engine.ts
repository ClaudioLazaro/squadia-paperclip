import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import sharp from "sharp";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ArtifactService, type ArtifactWithDelivery } from "./artifact-service.js";
import { AssetLibraryService, ASSET_KINDS } from "./asset-library.js";
import { runBlenderOperation, encodeBlenderAnimationFrames, blenderSceneSummary, type BlenderAssetRef, type BlenderOperation } from "./blender.js";
import { describeGatewayProviders, providerTypeCatalog, listGatewayProviders, MultimodalProviderGateway, type GatewayInputAsset, type ExecuteOperationInput } from "./provider-gateway.js";
import { detectHardwareProfile, buildCapabilityReport } from "./hardware.js";
import {
  applyMemoryStyleToBrand,
  applyMemoryStyleToPlan,
  executeProductionPipeline,
  normalizeProductionBrief,
  normalizeProductionSpec,
  rankReferenceAssets,
  selectReferenceRole,
  studioDocumentToSceneDocument,
  type PipelineGeneratedAsset,
  type PipelineReference,
  type PipelineReviewOutcome,
  type ProductionPipelineRuntime,
  type ProductionSpec,
} from "./pipeline.js";
import {
  defaultStudioTemplate,
  editStudioLayers,
  normalizeStudioDocument,
  renderStudioFrame,
  renderStudioVideo,
  studioDocumentSummary,
  studioFromOtio,
  studioToOtio,
  type StudioAssetResolver,
  type StudioDocument,
  type StudioLayerAction,
  type StudioProjectKind,
  type StudioSourceRef,
} from "./studio.js";
import { runProcessBuffer } from "./process-runner.js";

import { buildArtDirection, normalizeArtDirectionPlan, artDirectionSummary, normalizeBrief, type ArtDirectionPlan } from "./art-direction.js";
import { getBrandKit, setBrandKit } from "./brand.js";
import { ComponentManager, probeBinaryVersion, resolvePlatformKey, type BinaryName, type ComponentCatalogEntry, type InstallProgress, type PlatformKey } from "./components.js";
import { CreativeMemoryService, memoryPromptTokens, memoryRoleForKind } from "./creative-memory.js";
import {
  normalizeEditOperations,
  planIncrementalEdits,
  type CreativeEditOperation,
  type EditLineage,
  type IncrementalEditPlan,
} from "./incremental-edit.js";
import {
  orchestrateCreativePlan,
  orchestrationPlanSummary,
  stableSeed,
  type CreativeOrchestrationPlan,
  type OrchestrationCapabilities,
} from "./orchestrator.js";
import { buildSlidesPdf, composeLocalImage, type ImageOutputFormat } from "./composer.js";
import {
  buildAssetPrompt,
  createProceduralAsset,
  encodeLocalImage,
  extendCanvasLocal,
  parseVisionJson,
  removeUniformBackground,
  replaceBackground,
  upscaleImageLocal,
} from "./media-assets.js";
import { convertFile as convertFileModule, contentTypeForFormat, type ConvertTargetFormat } from "./convert.js";
import {
  DEFAULT_JOB_TIMEOUT_MS,
  DEFAULT_WAIT_MS,
  MAX_WAIT_MS,
  PLUGIN_VERSION,
  TERMINAL_JOB_STATUSES,
  TOOLS,
  type JobStatus,
} from "./constants.js";
import { parseMarkdownToDocument, renderDocument, type DocumentFormat, type DocumentModel, type DocumentSection } from "./documents.js";
import { CreativeError, errorMessageOf, serializeError } from "./errors.js";
import { encodeImage, editImage, type CompositeLayer, type ImageOperationInput, type OutputImageFormat } from "./image-ops.js";
import { JobQueue, type JobExecutionContext } from "./job-queue.js";
import {
  getFfmpegCapabilities,
  hardwareEncoderRuntimeAvailable,
  probeMedia,
  type MediaProbe,
  type VideoCodecPreference,
} from "./media.js";
import { ensureLayout, layoutFor, newId, nowIso, resolveDataDir, safeSegment, sanitizeFilename, sha256Hex, slugFromFilename, type DataLayout } from "./paths.js";
import { createPresentation } from "./presentations.js";
import { buildStarterScene } from "./scene-builder.js";
import {
  SCENE_ASPECT_PRESETS,
  adaptSceneToFormat,
  auditSceneToJson,
  normalizeScene,
  prepareAndRenderScene,
  prepareScene,
  renderSceneToImage,
  resolveSceneAssets,
  sceneTextContent,
  themeFromBrand,
  type SceneAssetMap,
  type SceneAudit,
  type SceneDocument,
  type SceneImageSource,
  type SceneTheme,
} from "./scene-graph.js";
import {
  buildCameraReport,
  buildOriginalStoryboard,
  buildReferenceGuidance,
  buildSemanticPrompt,
  buildStudioDocumentFromStoryboard,
  compareKnowledge,
  extractVideoMdSections,
  imageFilesFromPackage,
  knowledgeSummary,
  mergeSemanticIntoKnowledge,
  normalizeSemanticAnalysis,
  parseBreakdownToKnowledge,
  readBreakdownJson,
  renderAnalysisMarkdown,
  runReaVideoCli,
  semanticToReviewAnswers,
  type ReaVideoKnowledge,
  type ReaVideoRuntime,
  VIDEO_SEMANTIC_JSON_SCHEMA,
} from "./reavideo.js";
import {
  assembleVideoClips,
  buildCuesFromScenes,
  buildStoryboard,
  normalizeStoryboard,
  renderStoryboardFrames,
  storyboardFromSceneRow,
  storyboardSummary,
  type VideoStoryboard,
} from "./timeline.js";
import { listConfiguredProviders, localProviderCatalog, ProviderService } from "./providers.js";
import { renderHtmlDocument, renderSvgDocument } from "./render.js";
import { pickSourceInput, resolveSource, type SourceRefInput } from "./source-resolver.js";
import { SqlCreativeDb } from "./sql-store.js";
import { estimateCuesFromScript, formatSrt, formatVtt, normalizeCues, parseSrt, type SubtitleCue } from "./subtitles.js";
import { getTemplate, listTemplates, saveTemplate } from "./templates.js";
import type {
  ArtDirectionRow,
  ArtifactRow,
  BrandKit,
  CreativeAssetRow,
  CreativeDb,
  HostBridge,
  JsonObject,
  JobRow,
  MediaOperation,
  ProductionRunRow,
  RuntimeConfig,
  StudioProjectRow,
  TemplateRow,
  VideoAnalysisRow,
} from "./types.js";
import { validateArtifact as validateArtifactModule, type ValidationExpected, type ValidationReport } from "./validation.js";
import { reviewVisual, visualReviewRubricDescription, visualReviewSummary, type VisionReviewContext, type VisualReviewReport } from "./visual-review.js";
import { composeVideo, generateMotionGraphics, type MotionStyle, type VideoSceneInput } from "./video.js";

export interface CreativeEngineOptions {
  host: HostBridge;
  db?: CreativeDb;
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: PlatformKey | null;
  concurrency?: number;
  autoInstallEssential?: boolean;
  allowLoopbackHttp?: boolean;
  pollIntervalMs?: number;
  catalog?: readonly ComponentCatalogEntry[];
}

interface RunCtxLike {
  companyId: string;
  agentId?: string;
  runId?: string;
  projectId?: string;
}


function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function truncateText(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…` : clean;
}

function assetSummaryLite(asset: CreativeAssetRow): JsonObject {
  return {
    id: asset.id,
    kind: asset.kind,
    name: asset.name,
    filename: asset.filename,
    contentType: asset.contentType,
    byteSize: asset.byteSize,
    sha256: asset.sha256,
    durationMs: asset.durationMs,
    width: asset.width,
    height: asset.height,
    status: asset.status,
    approved: asset.approved,
    clientId: asset.clientId,
    campaignId: asset.campaignId,
    license: asset.license,
  };
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
function asNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}
function asBool(value: unknown): boolean {
  return value === true;
}
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function extensionFor(format: string): string {
  if (format === "jpeg") return "jpg";
  return format;
}

function artifactSummary(artifact: ArtifactWithDelivery | ArtifactRow): JsonObject {
  const delivery = "delivery" in artifact ? artifact.delivery : null;
  return {
    id: artifact.id,
    artifactId: artifact.id,
    filename: artifact.filename,
    version: artifact.version,
    contentType: artifact.contentType,
    byteSize: artifact.byteSize,
    sha256: artifact.sha256,
    attachmentId: artifact.attachmentId,
    workProductId: artifact.workProductId,
    reviewState: artifact.reviewState,
    issueId: artifact.issueId,
    ...(delivery ? { attached: delivery.attached, attachmentStatus: delivery.attachmentStatus, attachmentError: delivery.attachmentError } : {}),
    metadata: artifact.metadata,
  };
}

function parseBrandRecord(raw: Record<string, unknown>): Partial<RuntimeConfig> {
  const config: Partial<RuntimeConfig> = {};
  if (typeof raw.dataDir === "string") config.dataDir = raw.dataDir;
  if (asNumber(raw.concurrency) !== undefined) config.concurrency = asNumber(raw.concurrency);
  if (typeof raw.externalProvidersEnabled === "boolean") config.externalProvidersEnabled = raw.externalProvidersEnabled;
  if (typeof raw.allowPaidProviders === "boolean") config.allowPaidProviders = raw.allowPaidProviders;
  if (asNumber(raw.maxExternalCallsPerJob) !== undefined) config.maxExternalCallsPerJob = asNumber(raw.maxExternalCallsPerJob);
  if (asNumber(raw.maxCostCentsPerJob) !== undefined) config.maxCostCentsPerJob = asNumber(raw.maxCostCentsPerJob);
  if (raw.openaiBaseUrl !== undefined) config.openaiBaseUrl = String(raw.openaiBaseUrl);
  if (raw.openaiApiKey !== undefined) config.openaiApiKey = raw.openaiApiKey as RuntimeConfig["openaiApiKey"];
  if (raw.openaiImageModel !== undefined) config.openaiImageModel = String(raw.openaiImageModel);
  if (raw.openaiTextModel !== undefined) config.openaiTextModel = String(raw.openaiTextModel);
  if (raw.openaiTtsModel !== undefined) config.openaiTtsModel = String(raw.openaiTtsModel);
  if (raw.openaiTtsVoice !== undefined) config.openaiTtsVoice = String(raw.openaiTtsVoice);
  if (raw.openaiSttModel !== undefined) config.openaiSttModel = String(raw.openaiSttModel);
  if (raw.openaiVisionModel !== undefined) config.openaiVisionModel = String(raw.openaiVisionModel);
  if (raw.comfyuiUrl !== undefined) config.comfyuiUrl = String(raw.comfyuiUrl);
  if (raw.comfyuiApiKey !== undefined) config.comfyuiApiKey = raw.comfyuiApiKey as RuntimeConfig["comfyuiApiKey"];
  if (raw.comfyuiWorkflow && typeof raw.comfyuiWorkflow === "object") config.comfyuiWorkflow = raw.comfyuiWorkflow as JsonObject;
  if (raw.comfyuiCheckpoint !== undefined) config.comfyuiCheckpoint = String(raw.comfyuiCheckpoint);
  if (Array.isArray(raw.providers)) {
    const kinds = ["image", "video", "tts", "stt", "vision", "text", "design", "multimodal"];
    const types = ["openai", "comfyui", "gemini", "google", "fal", "replicate", "runway", "canva", "penpot"];
    config.providers = raw.providers
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)))
      .map((entry) => ({
        id: String(entry.id ?? ""),
        kind: String(entry.kind ?? "") as RuntimeConfig["providers"] extends Array<infer P> ? (P extends { kind: infer K } ? K : never) : never,
        type: types.includes(String(entry.type)) ? String(entry.type) as never : undefined,
        baseUrl: typeof entry.baseUrl === "string" ? entry.baseUrl : undefined,
        secretRef: entry.secretRef as RuntimeConfig["openaiApiKey"],
        secretRefSecondary: entry.secretRefSecondary as RuntimeConfig["openaiApiKey"],
        model: typeof entry.model === "string" ? entry.model : undefined,
        models: entry.models && typeof entry.models === "object" && !Array.isArray(entry.models)
          ? Object.fromEntries(Object.entries(entry.models as Record<string, unknown>).filter(([, value]) => typeof value === "string").map(([key, value]) => [key, String(value)]))
          : undefined,
        fallbackProviderIds: Array.isArray(entry.fallbackProviderIds)
          ? entry.fallbackProviderIds.map((value) => String(value)).filter(Boolean)
          : undefined,
        voice: typeof entry.voice === "string" ? entry.voice : undefined,
        workflow: entry.workflow && typeof entry.workflow === "object" ? entry.workflow as JsonObject : undefined,
        checkpoint: typeof entry.checkpoint === "string" ? entry.checkpoint : undefined,
        enabled: entry.enabled !== false,
        costPerCallCents: asNumber(entry.costPerCallCents),
        timeoutMs: asNumber(entry.timeoutMs),
        capabilities: Array.isArray(entry.capabilities) ? entry.capabilities.filter((v): v is string => typeof v === "string") as never : undefined,
        formats: Array.isArray(entry.formats) ? entry.formats.filter((v): v is string => typeof v === "string") : undefined,
        limits: entry.limits && typeof entry.limits === "object" && !Array.isArray(entry.limits) ? entry.limits as JsonObject : undefined,
        pricingNote: typeof entry.pricingNote === "string" ? entry.pricingNote : undefined,
        extra: entry.extra && typeof entry.extra === "object" && !Array.isArray(entry.extra) ? entry.extra as JsonObject : undefined,
      }))
      .filter((entry) => entry.id && kinds.includes(entry.kind)) as RuntimeConfig["providers"];
  }
  return config;
}

export class CreativeEngine {
  readonly host: HostBridge;
  readonly db: CreativeDb;
  readonly layout: DataLayout;
  readonly components: ComponentManager;
  readonly providers: ProviderService;
  readonly gateway: MultimodalProviderGateway;
  readonly assets: AssetLibraryService;
  readonly memory: CreativeMemoryService;
  readonly artifacts: ArtifactService;
  readonly queue: JobQueue;
  readonly env: NodeJS.ProcessEnv;
  readonly logger: HostBridge["logger"];
  private pollTimer: NodeJS.Timeout | null = null;
  private initialized = false;
  private managedComfy: { child: ChildProcess; url: string } | null = null;
  private managedComfyStarting: Promise<string | null> | null = null;

  static async create(options: CreativeEngineOptions): Promise<CreativeEngine> {
    const engine = new CreativeEngine(options);
    await ensureLayout(engine.layout);
    await engine.init();
    return engine;
  }

  constructor(options: CreativeEngineOptions) {
    this.host = options.host;
    this.logger = options.host.logger;
    this.env = options.env ?? process.env;
    this.db = options.db ?? new SqlCreativeDb(options.host);
    const dataDir = resolveDataDir(options.dataDir, this.env);
    this.layout = layoutFor(dataDir);
    this.components = new ComponentManager({
      layout: this.layout,
      db: this.db,
      env: this.env,
      platform: options.platform,
      logger: this.logger,
      allowLoopbackHttp: options.allowLoopbackHttp,
      autoInstallEssential: options.autoInstallEssential,
      catalog: options.catalog,
    });
    this.providers = new ProviderService({ host: this.host, db: this.db, logger: this.logger });
    this.gateway = new MultimodalProviderGateway({ host: this.host, db: this.db, logger: this.logger });
    this.assets = new AssetLibraryService({ db: this.db, host: this.host, layout: this.layout, env: this.env, logger: this.logger });
    this.memory = new CreativeMemoryService({ db: this.db, logger: this.logger });
    this.artifacts = new ArtifactService({ db: this.db, host: this.host, layout: this.layout, logger: this.logger });
    const executors = new Map<string, (job: JobRow, ctx: JobExecutionContext) => Promise<JsonObject>>();
    this.registerExecutors(executors);
    const envConcurrency = Number(this.env.SQUADIA_CREATIVE_CONCURRENCY);
    const concurrency = options.concurrency
      ?? (Number.isFinite(envConcurrency) && envConcurrency > 0 ? envConcurrency : 2);
    this.queue = new JobQueue({
      db: this.db,
      layout: this.layout,
      executors,
      concurrency,
      logger: this.logger,
      pollIntervalMs: options.pollIntervalMs,
    });
  }

  private async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      const recovered = await this.queue.recoverInterrupted();
      if (recovered.requeued || recovered.failed || recovered.canceled) {
        this.logger.info("Recuperação de jobs após reinício", recovered);
      }
    } catch (err) {
      this.logger.warn(`Recuperação de jobs falhou: ${errorMessageOf(err)}`);
    }
    this.queue.kick();
    // The first kick can land before the worker finishes its initialize
    // handshake; retry shortly after so recovered jobs resume on their own.
    const resumeTimer = setTimeout(() => this.queue.kick(), 1500);
    resumeTimer.unref?.();
    const queuePollMs = Math.max(500, Number(this.env.SQUADIA_CREATIVE_QUEUE_POLL_MS) || 2000);
    this.pollTimer = setInterval(() => this.queue.kick(), queuePollMs);
    this.pollTimer.unref?.();
  }

  dispose(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.queue.dispose();
    if (this.managedComfy) {
      try {
        this.managedComfy.child.kill("SIGKILL");
      } catch {
        // already stopped
      }
      this.managedComfy = null;
    }
  }

  private async reserveLoopbackPort(): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      const server = createNetServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const port = (server.address() as AddressInfo).port;
        server.close(() => resolve(port));
      });
    });
  }

  private async waitForComfyReady(url: string, timeoutMs: number): Promise<boolean> {
    try {
      const response = await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(timeoutMs) });
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Starts the component-manager-managed ComfyUI runtime (if installed) on a
   * loopback free port, keeping the child process owned by this engine.
   */
  private async ensureManagedComfyUrl(): Promise<string | null> {
    if (this.managedComfy) return this.managedComfy.url;
    if (this.managedComfyStarting) return this.managedComfyStarting;
    this.managedComfyStarting = (async () => {
      const managed = await this.components.resolveManagedComfyUi();
      if (!managed) return null;
      try {
        const port = await this.reserveLoopbackPort();
        const child = spawn(managed.launcherPath, [], {
          cwd: managed.installPath,
          env: { ...process.env, COMFYUI_PORT: String(port) },
          stdio: "ignore",
          shell: false,
          windowsHide: true,
        });
        let exited = false;
        child.once("exit", () => {
          exited = true;
          if (this.managedComfy?.child === child) this.managedComfy = null;
        });
        child.once("error", () => {
          exited = true;
        });
        const url = `http://127.0.0.1:${port}`;
        const deadline = Date.now() + 90_000;
        while (Date.now() < deadline && !exited) {
          if (await this.waitForComfyReady(url, 1500)) {
            this.managedComfy = { child, url };
            return url;
          }
          await new Promise((resolve) => setTimeout(resolve, 700));
        }
        try {
          child.kill("SIGKILL");
        } catch {
          // already dead
        }
        return null;
      } catch (err) {
        this.logger.warn(`Falha ao iniciar ComfyUI gerenciado: ${errorMessageOf(err)}`);
        return null;
      } finally {
        this.managedComfyStarting = null;
      }
    })();
    return this.managedComfyStarting;
  }

  private async configWithManagedComfy(config: RuntimeConfig): Promise<RuntimeConfig> {
    const hasComfy = Boolean(config.comfyuiUrl) || (config.providers ?? []).some((provider) =>
      provider.enabled !== false && (provider.type === "comfyui" || (!provider.type && Boolean(provider.workflow || provider.checkpoint))));
    if (hasComfy) return config;
    const url = await this.ensureManagedComfyUrl();
    if (!url) return config;
    return {
      ...config,
      providers: [
        ...(config.providers ?? []),
        {
          id: "comfyui-managed",
          kind: "image",
          type: "comfyui",
          baseUrl: url,
          enabled: true,
          workflow: config.comfyuiWorkflow,
          checkpoint: config.comfyuiCheckpoint,
        },
      ],
    };
  }

  async loadConfig(companyId: string): Promise<RuntimeConfig> {
    let raw: Record<string, unknown> = {};
    try {
      raw = await this.host.companyConfig(companyId);
    } catch {
      raw = {};
    }
    const config = { ...parseBrandRecord(raw) };
    if (this.env.SQUADIA_CREATIVE_CONCURRENCY) {
      const value = Number(this.env.SQUADIA_CREATIVE_CONCURRENCY);
      if (Number.isFinite(value)) config.concurrency = value;
    }
    return config;
  }

  private resolveSourceFor(companyId: string, workDir: string) {
    return (source: SourceRefInput) =>
      resolveSource(source, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
  }

  private normalizeBriefInput(raw: unknown): Record<string, unknown> {
    if (typeof raw === "string") return { objective: raw };
    return asRecord(raw);
  }

  private briefFromParams(params: Record<string, unknown>): Record<string, unknown> {
    const base = this.normalizeBriefInput(params.brief);
    const merged: Record<string, unknown> = { ...base };
    for (const key of ["objective", "product", "offer", "audience", "channel", "format", "segment", "tone", "mood", "language", "callToAction", "headline", "body"]) {
      const value = asString(params[key]);
      if (value && merged[key] === undefined) merged[key] = value;
    }
    for (const key of ["keywords", "mandatoryElements", "forbiddenElements", "references", "assetRequests"]) {
      if (Array.isArray(params[key]) && merged[key] === undefined) merged[key] = params[key];
    }
    return merged;
  }

  private sceneImageResolver(companyId: string, workDir: string) {
    return async (source: unknown, _key: string): Promise<{ buffer: Buffer; sha256?: string } | null> => {
      try {
        if (typeof source === "string") {
          const raw = source.trim();
          if (!raw) return null;
          const dataMatch = /^data:([^;]+);base64,(.*)$/s.exec(raw);
          if (dataMatch) {
            const buffer = Buffer.from(dataMatch[2]!, "base64");
            return { buffer, sha256: sha256Hex(buffer) };
          }
          const resolved = await resolveSource({ filePath: raw }, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
          const buffer = await readFile(resolved.filePath);
          return { buffer, sha256: resolved.sha256 };
        }
        if (!source || typeof source !== "object" || Array.isArray(source)) return null;
        const record = source as SceneImageSource & { assetId?: string };
        if (record.assetId) {
          const resolvedAsset = await this.assets.resolveSource(companyId, { assetId: record.assetId });
          if (!resolvedAsset?.bytes?.length) return null;
          return { buffer: resolvedAsset.bytes, sha256: resolvedAsset.sha256 };
        }
        let input: SourceRefInput | null = null;
        if (record.artifactId) input = { artifactId: record.artifactId };
        else if (record.attachmentId) input = { attachmentId: record.attachmentId };
        else if (record.filePath) input = { filePath: record.filePath };
        else if (record.dataBase64) input = { dataBase64: record.dataBase64, filename: record.filename };
        if (!input) return null;
        const resolved = await resolveSource(input, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
        const buffer = await readFile(resolved.filePath);
        return { buffer, sha256: resolved.sha256 };
      } catch (err) {
        this.logger.warn(`Falha ao resolver imagem da cena: ${errorMessageOf(err)}`);
        return null;
      }
    };
  }

  private async loadArtDirectionRow(companyId: string, id: string): Promise<ArtDirectionRow> {
    const row = await this.db.getArtDirection(id);
    if (!row || row.companyId !== companyId) {
      throw new CreativeError("art_direction_not_found", `Direção de arte não encontrada: ${id}`);
    }
    return row;
  }

  private async persistArtDirectionRow(companyId: string, issueId: string | null, plan: ArtDirectionPlan, nameOverride?: string): Promise<ArtDirectionRow> {
    const id = plan.id && plan.id.length > 0 ? plan.id : newId();
    const now = nowIso();
    const storedPlan: ArtDirectionPlan = { ...plan, id, companyId, createdAt: plan.createdAt ?? now };
    const row: ArtDirectionRow = {
      id,
      companyId,
      issueId,
      name: nameOverride || storedPlan.name,
      segment: storedPlan.segment,
      brief: storedPlan.brief as unknown as JsonObject,
      plan: storedPlan as unknown as JsonObject,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insertArtDirection(row);
    return row;
  }

  private async resolvePlanFor(
    companyId: string,
    options: {
      artDirectionId?: string | null;
      brief?: unknown;
      segment?: string | null;
      format?: string | null;
      issueId?: string | null;
      persist?: boolean;
      name?: string | null;
      fallbackSegment?: string | null;
    },
  ): Promise<{ plan: ArtDirectionPlan; brand: BrandKit; row: ArtDirectionRow | null }> {
    const brand = await getBrandKit(this.db, companyId);
    if (options.artDirectionId) {
      const row = await this.loadArtDirectionRow(companyId, options.artDirectionId);
      return { plan: normalizeArtDirectionPlan(row.plan), brand, row };
    }
    const brief = normalizeBrief(options.brief ?? {});
    if (options.segment) brief.segment = brief.segment ?? String(options.segment);
    if (options.fallbackSegment && !brief.segment) brief.segment = options.fallbackSegment;
    if (options.format) brief.format = brief.format ?? String(options.format);
    const plan = buildArtDirection({
      companyId,
      brand,
      brief,
      segment: options.segment ?? brief.segment,
      format: options.format ?? brief.format,
      createdAt: nowIso(),
    });
    if (options.persist === false) return { plan, brand, row: null };
    const row = await this.persistArtDirectionRow(companyId, options.issueId ?? null, plan, options.name ?? undefined);
    return { plan: normalizeArtDirectionPlan(row.plan), brand, row };
  }

  private async buildVisionContext(
    config: RuntimeConfig,
    companyId: string,
    jobId: string | null,
    workDir: string,
    signal?: AbortSignal,
    authorizeSpend = false,
    requestedProvider?: string | null,
  ): Promise<VisionReviewContext> {
    if (config.externalProvidersEnabled !== true) {
      return { available: false, reason: "externalProvidersEnabled não está ativo; revisão multimodal indisponível (somente verificações determinísticas/scene graph)." };
    }
    const providers = listConfiguredProviders(config).filter((provider) => provider.kinds.includes("vision"));
    if (providers.length === 0) {
      return { available: false, reason: "Nenhum provedor multimodal configurado (kind=vision ou OpenAI-compatível com openaiVisionModel); revisão feita apenas com verificações determinísticas." };
    }
    const provider = requestedProvider ? providers.find((entry) => entry.id === requestedProvider) : providers[0];
    if (!provider) {
      return { available: false, reason: `Provedor multimodal "${requestedProvider}" não está configurado; usando apenas verificações determinísticas.` };
    }
    return {
      available: true,
      providerId: provider.id,
      call: async ({ prompt, systemPrompt, imageBuffer, contentType }) => {
        const result = await this.providers.reviewImage(
          config,
          { provider: provider.id, prompt, systemPrompt, imageBytes: imageBuffer, contentType },
          { companyId, jobId, workDir, signal, authorizeSpend },
        );
        const parsed = parseVisionJson(result.text);
        return { ...result, parsed };
      },
    };
  }

  private async runFileVisualReview(input: {
    companyId: string;
    jobId: string | null;
    workDir: string;
    signal?: AbortSignal;
    filePath: string;
    filename: string;
    contentType: string;
    brand: BrandKit;
    plan?: ArtDirectionPlan | null;
    scene?: SceneDocument | null;
    audit?: SceneAudit | null;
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
    additionalSceneText?: string[];
    paletteOverride?: Partial<Record<"background" | "surface" | "primary" | "secondary" | "accent" | "text" | "muted", string>> | null;
    artifactId?: string | null;
    sceneId?: string | null;
    authorizeSpend?: boolean;
    config: RuntimeConfig;
    threshold?: number;
    visionProvider?: string | null;
  }): Promise<{ report: VisualReviewReport; reviewId: string }> {
    const expected: ValidationExpected = {
      width: input.expectedWidth,
      height: input.expectedHeight,
      aspectRatio: input.expectedAspectRatio,
      ...(input.expectedDurationSeconds !== null && input.expectedDurationSeconds !== undefined ? { durationSeconds: input.expectedDurationSeconds } : {}),
      ...(input.expectedFps !== null && input.expectedFps !== undefined ? { fps: input.expectedFps } : {}),
    };
    let technicalReport: ValidationReport | null = null;
    try {
      technicalReport = await validateArtifactModule({
        sourcePath: input.filePath,
        filename: input.filename,
        contentType: input.contentType,
        brand: input.brand,
        expected,
        components: this.components,
        workDir: input.workDir,
        signal: input.signal,
      });
    } catch (err) {
      this.logger.warn(`Validação técnica prévia à revisão visual falhou: ${errorMessageOf(err)}`);
    }
    const vision = await this.buildVisionContext(input.config, input.companyId, input.jobId, input.workDir, input.signal, input.authorizeSpend === true, input.visionProvider);
    const report = await reviewVisual({
      sourcePath: input.filePath,
      filename: input.filename,
      contentType: input.contentType,
      brand: input.brand,
      scene: input.scene ?? null,
      sceneAudit: input.audit ?? null,
      artDirection: input.plan ?? null,
      brief: input.brief ?? null,
      expectedText: input.expectedText,
      forbiddenText: input.forbiddenText,
      mandatoryElements: input.mandatoryElements,
      forbiddenElements: input.forbiddenElements,
      expectedWidth: input.expectedWidth,
      expectedHeight: input.expectedHeight,
      expectedAspectRatio: input.expectedAspectRatio,
      expectedDurationSeconds: input.expectedDurationSeconds,
      expectedFps: input.expectedFps,
      additionalSceneText: input.additionalSceneText,
      paletteOverride: input.paletteOverride ?? undefined,
      technicalReport,
      components: this.components,
      workDir: input.workDir,
      signal: input.signal,
      threshold: input.threshold,
      vision,
    });
    const reviewId = newId();
    await this.db.insertVisualReview({
      id: reviewId,
      companyId: input.companyId,
      artifactId: input.artifactId ?? null,
      sceneId: input.sceneId ?? null,
      score: Math.round(report.score),
      passed: report.passed,
      threshold: report.threshold,
      rubric: report.rubric as unknown as JsonObject,
      criticalFailures: report.criticalFailures.map((failure) => failure.message),
      evidence: { evidence: report.evidence, suggestions: report.suggestions, criticalFailures: report.criticalFailures, methods: report.methods, limitations: report.limitations, metadata: report.metadata } as unknown as JsonObject,
      methods: report.methods as unknown as JsonObject,
      createdAt: nowIso(),
    });
    if (input.artifactId) {
      const artifact = await this.db.getArtifact(input.artifactId);
      if (artifact && artifact.companyId === input.companyId) {
        await this.db.updateArtifact(artifact.id, {
          metadata: {
            ...artifact.metadata,
            visualReview: { ...visualReviewSummary(report), reviewId, evaluatedAt: nowIso() },
          },
          updatedAt: nowIso(),
        });
      }
    }
    return { report, reviewId };
  }

  async resolveIssueId(explicit: unknown, runCtx: RunCtxLike): Promise<string | null> {
    const fromParam = asString(explicit);
    if (fromParam) return fromParam;
    if (runCtx.runId) {
      try {
        return await this.host.resolveIssueForRun(runCtx.runId, runCtx.companyId);
      } catch {
        return null;
      }
    }
    return null;
  }

  private artifactContext(job: JobRow) {
    return {
      companyId: job.companyId,
      issueId: job.issueId,
      jobId: job.id,
      runId: job.runId,
      agentId: job.agentId,
    };
  }

  private jobParams(job: JobRow): Record<string, unknown> {
    return asRecord(job.params);
  }

  // -------------------------------------------------------------------------
  // Job API helpers
  // -------------------------------------------------------------------------

  async enqueueAndWait(
    kind: string,
    toolName: string,
    params: Record<string, unknown>,
    runCtx: RunCtxLike,
    options: { timeoutMs?: number; maxAttempts?: number; issueId?: unknown } = {},
  ): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(options.issueId ?? params.issueId, runCtx);
    const timeoutSeconds = asNumber(params.timeoutSeconds);
    const timeoutMs = options.timeoutMs ?? (timeoutSeconds ? Math.min(timeoutSeconds * 1000, 30 * 60_000) : DEFAULT_JOB_TIMEOUT_MS);
    const job = await this.queue.enqueue({
      companyId: runCtx.companyId,
      issueId,
      projectId: runCtx.projectId ?? null,
      runId: runCtx.runId ?? null,
      agentId: runCtx.agentId ?? null,
      toolName,
      kind,
      params: JSON.parse(JSON.stringify(params)) as JsonObject,
      timeoutMs,
      maxAttempts: options.maxAttempts ?? 2,
    });
    const waitMs = Math.max(0, Math.min(asNumber(params.waitMs) ?? DEFAULT_WAIT_MS, MAX_WAIT_MS));
    const current = waitMs > 0 ? await this.queue.wait(job.id, waitMs) : job;
    return this.jobResultPayload(current);
  }

  jobResultPayload(job: JobRow): JsonObject {
    if (job.status === "succeeded") {
      return {
        ...(job.result ?? {}),
        jobId: job.id,
        jobStatus: job.status,
        progress: 100,
      };
    }
    if (TERMINAL_JOB_STATUSES.has(job.status)) {
      const err = new CreativeError(
        job.errorCode || (job.status === "canceled" ? "job_canceled" : job.status === "timed_out" ? "job_timeout" : "job_failed"),
        job.error || `Job terminou com status ${job.status}`,
        { jobId: job.id, status: job.status },
      );
      throw err;
    }
    return {
      status: "running",
      jobId: job.id,
      jobStatus: job.status,
      progress: job.progress,
      progressLabel: job.progressLabel,
      message: `Job em andamento (${job.progress}%). Chame creative_job_wait com jobId="${job.id}" para aguardar a conclusão e obter os artefatos.`,
    };
  }

  async jobStatus(jobId: string, companyId: string, includeEvents = false): Promise<JsonObject> {
    const job = await this.db.getJob(jobId);
    if (!job || job.companyId !== companyId) throw new CreativeError("job_not_found", `Job não encontrado: ${jobId}`);
    const payload: JsonObject = {
      jobId: job.id,
      tool: job.toolName,
      kind: job.kind,
      status: job.status,
      progress: job.progress,
      progressLabel: job.progressLabel,
      attempts: job.attempts,
      error: job.error,
      errorCode: job.errorCode,
      issueId: job.issueId,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      result: job.result,
    };
    if (includeEvents) payload.events = await this.db.listJobEvents(job.id, 100);
    return payload;
  }

  async jobWait(jobId: string, companyId: string, timeoutMs?: number): Promise<JsonObject> {
    const job = await this.db.getJob(jobId);
    if (!job || job.companyId !== companyId) throw new CreativeError("job_not_found", `Job não encontrado: ${jobId}`);
    const waitMs = Math.max(0, Math.min(timeoutMs ?? MAX_WAIT_MS - 2000, MAX_WAIT_MS));
    const current = await this.queue.wait(jobId, waitMs);
    return this.jobResultPayload(current);
  }

  async jobCancel(jobId: string, companyId: string): Promise<JsonObject> {
    const job = await this.db.getJob(jobId);
    if (!job || job.companyId !== companyId) throw new CreativeError("job_not_found", `Job não encontrado: ${jobId}`);
    const canceled = await this.queue.cancel(jobId);
    return {
      jobId,
      status: canceled?.status ?? job.status,
      message: canceled && TERMINAL_JOB_STATUSES.has(canceled.status)
        ? `Job ${canceled.status === "succeeded" ? "já havia concluído" : `marcado como ${canceled.status}`}`
        : "Cancelamento solicitado",
    };
  }

  async jobsList(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const statuses = asArray(params.statuses).filter((s): s is JobStatus => typeof s === "string");
    const jobs = await this.db.listJobs({
      companyId,
      issueId: asString(params.issueId),
      statuses: statuses.length > 0 ? statuses : undefined,
      limit: asNumber(params.limit) ?? 30,
    });
    return {
      jobs: jobs.map((job) => ({
        jobId: job.id,
        tool: job.toolName,
        kind: job.kind,
        status: job.status,
        progress: job.progress,
        progressLabel: job.progressLabel,
        error: job.error,
        errorCode: job.errorCode,
        issueId: job.issueId,
        createdAt: job.createdAt,
        finishedAt: job.finishedAt,
      })),
    };
  }

  // -------------------------------------------------------------------------
  // System & components
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Creative Studio (Skia/Konva/OTIO) — fb28
  // -------------------------------------------------------------------------

  private studioProjectPayload(row: StudioProjectRow, includeDocument = false): JsonObject {
    const payload: JsonObject = {
      id: row.id,
      projectId: row.id,
      companyId: row.companyId,
      clientId: row.clientId,
      campaignId: row.campaignId,
      name: row.name,
      kind: row.kind,
      width: row.width,
      height: row.height,
      fps: row.fps,
      durationMs: row.durationMs,
      version: row.version,
      status: row.status,
      thumbnailArtifactId: row.thumbnailArtifactId,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
    if (includeDocument) {
      payload.document = row.document;
      payload.summary = studioDocumentSummary(normalizeStudioDocument(row.document));
    }
    return payload;
  }

  private async loadStudioProject(companyId: string, params: Record<string, unknown>): Promise<StudioProjectRow> {
    const id = asString(params.projectId) ?? asString(params.id);
    if (!id) throw new CreativeError("project_id_required", "Informe projectId.");
    const row = await this.db.getStudioProject(id);
    if (!row || row.companyId !== companyId) {
      throw new CreativeError("studio_project_not_found", `Projeto do estúdio não encontrado: ${id}`);
    }
    return row;
  }

  private async persistStudioProjectRow(input: {
    companyId: string;
    existing: StudioProjectRow | null;
    document: StudioDocument;
    name?: string;
    kind?: StudioProjectKind;
    clientId?: string | null;
    campaignId?: string | null;
    status?: string;
    createdBy?: string | null;
    note?: string | null;
    snapshot?: boolean;
    thumbnailArtifactId?: string | null;
  }): Promise<StudioProjectRow> {
    const now = nowIso();
    const baseDoc = input.existing ? normalizeStudioDocument(input.existing.document, {
      name: input.existing.name,
      kind: input.existing.kind as StudioProjectKind,
      width: input.existing.width,
      height: input.existing.height,
      fps: input.existing.fps,
      durationMs: input.existing.durationMs,
    }) : null;
    const normalized = normalizeStudioDocument(input.document, baseDoc ? {
      name: baseDoc.name,
      kind: baseDoc.kind,
      width: baseDoc.width,
      height: baseDoc.height,
      fps: baseDoc.fps,
      durationMs: baseDoc.durationMs,
      background: baseDoc.background,
    } : {});
    const name = (input.name?.trim() || normalized.name || "Projeto").slice(0, 160);
    const doc: StudioDocument = { ...normalized, name };
    const version = input.existing ? input.existing.version + 1 : 1;
    const sha = sha256Hex(JSON.stringify(doc));
    const summary: JsonObject = {
      ...studioDocumentSummary(doc),
      ...(input.note ? { note: input.note } : {}),
      snapshotAt: now,
    };
    let row: StudioProjectRow;
    if (input.existing) {
      const patch: Partial<StudioProjectRow> = {
        name,
        kind: input.kind ?? doc.kind,
        width: doc.width,
        height: doc.height,
        fps: doc.fps,
        durationMs: doc.durationMs,
        version,
        document: doc as unknown as JsonObject,
        updatedAt: now,
      };
      if (input.clientId !== undefined) patch.clientId = input.clientId;
      if (input.campaignId !== undefined) patch.campaignId = input.campaignId;
      if (input.status !== undefined) patch.status = input.status;
      if (input.thumbnailArtifactId !== undefined) patch.thumbnailArtifactId = input.thumbnailArtifactId;
      await this.db.updateStudioProject(input.existing.id, patch);
      row = { ...input.existing, ...patch } as StudioProjectRow;
    } else {
      row = {
        id: newId(),
        companyId: input.companyId,
        clientId: input.clientId ?? null,
        campaignId: input.campaignId ?? null,
        name,
        kind: input.kind ?? doc.kind,
        width: doc.width,
        height: doc.height,
        fps: doc.fps,
        durationMs: doc.durationMs,
        version,
        status: input.status ?? "draft",
        document: doc as unknown as JsonObject,
        thumbnailArtifactId: input.thumbnailArtifactId ?? null,
        createdBy: input.createdBy ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await this.db.insertStudioProject(row);
    }
    if (input.snapshot !== false) {
      await this.db.insertStudioVersion({
        id: newId(),
        projectId: row.id,
        companyId: input.companyId,
        version,
        document: doc as unknown as JsonObject,
        sha256: sha,
        summary,
        createdAt: now,
      });
    }
    return row;
  }

  async studioProjectCreate(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const brand = await getBrandKit(this.db, companyId);
    const kindRaw = asString(params.kind) ?? "image";
    const kinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
    const kind = kinds.includes(kindRaw as StudioProjectKind) ? kindRaw as StudioProjectKind : "image";
    const defaults = defaultStudioTemplate(kind, {
      name: asString(params.name) ?? brand.name,
      palette: asRecord(params.palette) as Record<string, string>,
      fonts: brand.fonts,
    });
    const inputDoc = params.document && typeof params.document === "object"
      ? { ...(params.document as Record<string, unknown>), kind: (params.document as Record<string, unknown>).kind ?? kind }
      : {
          ...defaults,
          ...(asString(params.name) ? { name: asString(params.name) } : {}),
          ...(asNumber(params.width) ? { width: asNumber(params.width) } : {}),
          ...(asNumber(params.height) ? { height: asNumber(params.height) } : {}),
          ...(asNumber(params.durationMs) ? { durationMs: asNumber(params.durationMs) } : {}),
          ...(asNumber(params.fps) ? { fps: asNumber(params.fps) } : {}),
          ...(asString(params.background) ? { background: asString(params.background) } : {}),
          ...(Array.isArray(params.layers) ? { layers: params.layers } : {}),
          ...(Array.isArray(params.tracks) ? { tracks: params.tracks } : {}),
          ...(Array.isArray(params.audio) ? { audio: params.audio } : {}),
          ...(Array.isArray(params.markers) ? { markers: params.markers } : {}),
        };
    const normalized = normalizeStudioDocument({
      ...inputDoc,
      kind,
      width: asNumber(params.width) ?? asRecord(inputDoc).width ?? defaults.width,
      height: asNumber(params.height) ?? asRecord(inputDoc).height ?? defaults.height,
      fps: asNumber(params.fps) ?? asRecord(inputDoc).fps ?? defaults.fps,
      durationMs: asNumber(params.durationMs) ?? asRecord(inputDoc).durationMs ?? defaults.durationMs,
      background: asString(params.background) ?? asRecord(inputDoc).background ?? defaults.background,
      name: asString(params.name) ?? asRecord(inputDoc).name ?? defaults.name,
    });
    const row = await this.persistStudioProjectRow({
      companyId,
      existing: null,
      document: normalized,
      name: asString(params.name) ?? normalized.name,
      kind,
      clientId: asString(params.clientId) ?? null,
      campaignId: asString(params.campaignId) ?? null,
      status: asString(params.status) ?? "draft",
      createdBy: runCtx.agentId ?? null,
      note: "created",
    });
    return {
      project: this.studioProjectPayload(row, true),
      projectId: row.id,
      document: row.document,
      summary: studioDocumentSummary(normalized),
      nextSteps: [
        "Edite camadas com creative_studio_layer_edit (add/update/remove/duplicate/reorder; suporta keyframes, máscaras, efeitos, transições e vetores).",
        "Renderize com creative_studio_render (PNG/JPEG/WebP ou vídeo MP4/WebM com trilhas de áudio).",
        "Exporte/importe timeline com creative_studio_otio_export/creative_studio_otio_import.",
      ],
    };
  }

  async studioProjectGet(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const row = await this.loadStudioProject(companyId, params);
    const includeVersions = params.includeVersions !== false;
    const versions = includeVersions ? await this.db.listStudioVersions(row.id, companyId, asNumber(params.versionLimit) ?? 20) : [];
    const includeDocument = params.includeDocument !== false;
    return {
      project: this.studioProjectPayload(row, includeDocument),
      document: includeDocument ? row.document : undefined,
      versions: versions.map((version) => ({
        id: version.id,
        version: version.version,
        sha256: version.sha256,
        summary: version.summary,
        createdAt: version.createdAt,
        ...(params.includeVersionDocuments === true ? { document: version.document } : {}),
      })),
    };
  }

  async studioProjectList(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const rows = await this.db.listStudioProjects({
      companyId,
      clientId: asString(params.clientId) ?? null,
      campaignId: asString(params.campaignId) ?? null,
      kind: asString(params.kind) ?? null,
      status: asString(params.status) ?? null,
      search: asString(params.search) ?? null,
      limit: asNumber(params.limit) ?? 50,
    });
    return {
      projects: rows.map((row) => ({
        ...this.studioProjectPayload(row, false),
        summary: studioDocumentSummary(normalizeStudioDocument(row.document)),
      })),
      count: rows.length,
    };
  }

  async studioProjectSave(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const row = await this.loadStudioProject(runCtx.companyId, params);
    const existingDoc = normalizeStudioDocument(row.document);
    let nextDoc: unknown;
    if (params.document && typeof params.document === "object") {
      const rawDoc = params.document as Record<string, unknown>;
      nextDoc = {
        ...existingDoc,
        ...rawDoc,
        kind: rawDoc.kind ?? asString(params.kind) ?? existingDoc.kind,
        width: asNumber(params.width) ?? rawDoc.width ?? existingDoc.width,
        height: asNumber(params.height) ?? rawDoc.height ?? existingDoc.height,
        fps: asNumber(params.fps) ?? rawDoc.fps ?? existingDoc.fps,
        durationMs: asNumber(params.durationMs) ?? rawDoc.durationMs ?? existingDoc.durationMs,
        background: asString(params.background) ?? rawDoc.background ?? existingDoc.background,
        name: asString(params.name) ?? rawDoc.name ?? existingDoc.name,
      };
    } else {
      nextDoc = {
        ...existingDoc,
        ...(asString(params.name) ? { name: asString(params.name) } : {}),
        ...(asString(params.kind) ? { kind: asString(params.kind) } : {}),
        ...(asNumber(params.width) ? { width: asNumber(params.width) } : {}),
        ...(asNumber(params.height) ? { height: asNumber(params.height) } : {}),
        ...(asNumber(params.fps) ? { fps: asNumber(params.fps) } : {}),
        ...(asNumber(params.durationMs) ? { durationMs: asNumber(params.durationMs) } : {}),
        ...(asString(params.background) ? { background: asString(params.background) } : {}),
        ...(Array.isArray(params.layers) ? { layers: params.layers } : {}),
        ...(Array.isArray(params.tracks) ? { tracks: params.tracks } : {}),
        ...(Array.isArray(params.audio) ? { audio: params.audio } : {}),
        ...(Array.isArray(params.markers) ? { markers: params.markers } : {}),
      };
    }
    const updated = await this.persistStudioProjectRow({
      companyId: runCtx.companyId,
      existing: row,
      document: normalizeStudioDocument(nextDoc, {
        name: row.name,
        kind: row.kind as StudioProjectKind,
        width: row.width,
        height: row.height,
        fps: row.fps,
        durationMs: row.durationMs,
      }),
      name: asString(params.name) ?? row.name,
      clientId: params.clientId !== undefined ? (asString(params.clientId) ?? null) : row.clientId,
      campaignId: params.campaignId !== undefined ? (asString(params.campaignId) ?? null) : row.campaignId,
      status: asString(params.status) ?? row.status,
      note: asString(params.note) ?? "saved",
      snapshot: params.snapshot !== false,
    });
    return {
      project: this.studioProjectPayload(updated, true),
      projectId: updated.id,
      version: updated.version,
      document: updated.document,
      summary: studioDocumentSummary(normalizeStudioDocument(updated.document)),
    };
  }

  async studioProjectDelete(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const row = await this.loadStudioProject(runCtx.companyId, params);
    if (params.archive === true) {
      const updated = await this.persistStudioProjectRow({
        companyId: runCtx.companyId,
        existing: row,
        document: normalizeStudioDocument(row.document),
        status: "archived",
        snapshot: false,
      });
      return { projectId: updated.id, archived: true, status: updated.status, project: this.studioProjectPayload(updated) };
    }
    const deleted = await this.db.deleteStudioProject(row.id, runCtx.companyId);
    return { projectId: row.id, deleted, archived: false };
  }

  async studioLayerEdit(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const row = await this.loadStudioProject(runCtx.companyId, params);
    const actionRaw = asString(params.action) ?? (params.layer ? "add" : "update");
    const allowedActions: StudioLayerAction[] = ["add", "update", "remove", "duplicate", "reorder"];
    if (!allowedActions.includes(actionRaw as StudioLayerAction)) {
      throw new CreativeError("studio_invalid_action", `Ação inválida: ${actionRaw}. Use add, update, remove, duplicate ou reorder.`);
    }
    const result = editStudioLayers(row.document, actionRaw as StudioLayerAction, params);
    const updated = await this.persistStudioProjectRow({
      companyId: runCtx.companyId,
      existing: row,
      document: result.document,
      note: `layer:${actionRaw}${result.layerId ? `:${result.layerId}` : ""}`,
    });
    return {
      projectId: updated.id,
      version: updated.version,
      action: actionRaw,
      layerId: result.layerId,
      layer: result.layer as unknown as JsonObject | null,
      document: result.document as unknown as JsonObject,
      summary: studioDocumentSummary(result.document),
    };
  }

  async studioRender(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const exportVideo = params.exportVideo === true || asString(params.output) === "video" || ["mp4", "webm", "mov"].includes((asString(params.format) ?? "").toLowerCase());
    return this.enqueueAndWait("studio.render", TOOLS.studioRender, params, runCtx, {
      timeoutMs: exportVideo ? 20 * 60_000 : 6 * 60_000,
    });
  }

  async studioOtioExport(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const row = await this.loadStudioProject(runCtx.companyId, params);
    const doc = normalizeStudioDocument(row.document);
    const otio = studioToOtio(doc);
    let artifact: JsonObject | null = null;
    if (params.registerArtifact === true) {
      const tmp = path.join(this.layout.tmp, `otio-${row.id}-${newId().slice(0, 6)}.otio`);
      await mkdir(path.dirname(tmp), { recursive: true });
      await writeFile(tmp, JSON.stringify(otio, null, 2), "utf8");
      const filename = sanitizeFilename(asString(params.filename) ?? `${slugFromFilename(row.name)}.otio`, "timeline.otio", ".otio");
      const registered = await this.artifacts.registerFile({
        sourcePath: tmp,
        filename,
        contentType: "application/json",
        context: { companyId: runCtx.companyId, issueId: await this.resolveIssueId(params.issueId, runCtx), agentId: runCtx.agentId ?? null, runId: runCtx.runId ?? null },
        metadata: { tool: TOOLS.studioOtioExport, studioProjectId: row.id, format: "OpenTimelineIO JSON (Timeline.1)" },
      });
      artifact = artifactSummary(registered);
    }
    return {
      projectId: row.id,
      name: row.name,
      otio,
      summary: {
        schema: otio.OTIO_SCHEMA,
        trackCount: asArray(asRecord(otio.tracks).children).length,
        clipCount: asArray(asRecord(otio.tracks).children).reduce((sum: number, track) => sum + asArray(asRecord(track).children).filter((item) => String(asRecord(item).OTIO_SCHEMA).startsWith("Clip.")).length, 0),
        durationMs: doc.durationMs,
        fps: doc.fps,
      },
      artifact,
    };
  }

  async studioOtioImport(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    let otio: unknown = params.otio;
    if (!otio) {
      const rawSource = params.source && typeof params.source === "object" ? params.source : params;
      const source = pickSourceInput(rawSource);
      if (!source) throw new CreativeError("otio_required", "Informe otio (objeto OTIO) ou source (attachmentId/artifactId/filePath/dataBase64) de um arquivo .otio JSON.");
      const workDir = path.join(this.layout.tmp, `otio-import-${newId().slice(0, 8)}`);
      await mkdir(workDir, { recursive: true });
      const resolved = await resolveSource(source, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId: runCtx.companyId, workDir });
      const text = await readFile(resolved.filePath, "utf8");
      try {
        otio = JSON.parse(text);
      } catch (err) {
        throw new CreativeError("invalid_otio", `Arquivo OTIO não é JSON válido: ${errorMessageOf(err)}`);
      }
    }
    const kindRaw = asString(params.kind);
    const kinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
    const doc = studioFromOtio(otio, {
      name: asString(params.name),
      kind: kindRaw && kinds.includes(kindRaw as StudioProjectKind) ? kindRaw as StudioProjectKind : "video",
      width: asNumber(params.width),
      height: asNumber(params.height),
      fps: asNumber(params.fps),
      durationMs: asNumber(params.durationMs),
      background: asString(params.background),
    });
    let project: StudioProjectRow | null = null;
    if (params.registerProject !== false) {
      project = await this.persistStudioProjectRow({
        companyId: runCtx.companyId,
        existing: null,
        document: doc,
        name: asString(params.name) ?? doc.name,
        clientId: asString(params.clientId) ?? null,
        campaignId: asString(params.campaignId) ?? null,
        createdBy: runCtx.agentId ?? null,
        note: "otio_import",
      });
    }
    return {
      projectId: project?.id ?? null,
      project: project ? this.studioProjectPayload(project, true) : null,
      document: doc as unknown as JsonObject,
      summary: studioDocumentSummary(doc),
      note: "Links externos de mídia (target_url) só são lidos se estiverem dentro dos diretórios autorizados; URLs remotas não são baixadas implicitamente.",
    };
  }

  async studioVersionTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const row = await this.loadStudioProject(runCtx.companyId, params);
    const action = asString(params.action) ?? "list";
    if (action === "list") {
      const versions = await this.db.listStudioVersions(row.id, runCtx.companyId, asNumber(params.limit) ?? 50);
      return {
        projectId: row.id,
        currentVersion: row.version,
        versions: versions.map((version) => ({
          id: version.id,
          version: version.version,
          sha256: version.sha256,
          summary: version.summary,
          createdAt: version.createdAt,
        })),
      };
    }
    if (action === "snapshot") {
      const updated = await this.persistStudioProjectRow({
        companyId: runCtx.companyId,
        existing: row,
        document: normalizeStudioDocument(row.document),
        note: asString(params.note) ?? "snapshot",
      });
      return { projectId: updated.id, action, version: updated.version, project: this.studioProjectPayload(updated) };
    }
    if (action === "restore") {
      const targetVersion = asNumber(params.version);
      if (targetVersion === undefined) throw new CreativeError("version_required", "Informe version para restore.");
      const versions = await this.db.listStudioVersions(row.id, runCtx.companyId, 200);
      const target = versions.find((entry) => entry.version === Math.round(targetVersion));
      if (!target) throw new CreativeError("studio_version_not_found", `Versão ${targetVersion} não encontrada para o projeto ${row.id}.`);
      const restoredDoc = normalizeStudioDocument(target.document);
      const updated = await this.persistStudioProjectRow({
        companyId: runCtx.companyId,
        existing: row,
        document: restoredDoc,
        note: `restored_from_v${target.version}`,
      });
      return {
        projectId: updated.id,
        action,
        restoredFrom: target.version,
        version: updated.version,
        project: this.studioProjectPayload(updated, true),
        document: updated.document,
      };
    }
    throw new CreativeError("studio_invalid_action", `Ação inválida: ${action}. Use list, snapshot ou restore.`);
  }

  // -------------------------------------------------------------------------
  // Creative Asset Library — fb28
  // -------------------------------------------------------------------------

  private assetPayload(asset: CreativeAssetRow): JsonObject {
    return {
      id: asset.id,
      assetId: asset.id,
      companyId: asset.companyId,
      clientId: asset.clientId,
      campaignId: asset.campaignId,
      kind: asset.kind,
      name: asset.name,
      description: asset.description,
      tags: asset.tags,
      status: asset.status,
      approved: asset.approved,
      filename: asset.filename,
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      sha256: asset.sha256,
      width: asset.width,
      height: asset.height,
      durationMs: asset.durationMs,
      metadata: asset.metadata,
      provenance: asset.provenance,
      license: asset.license,
      version: asset.version,
      parentId: asset.parentId,
      createdBy: asset.createdBy,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
    };
  }

  private async sourceBytesForLibrary(companyId: string, rawSource: unknown, workDir: string): Promise<{ filePath?: string; bytes?: Buffer; filename: string; contentType: string }> {
    const record = rawSource && typeof rawSource === "object" && !Array.isArray(rawSource) ? rawSource as Record<string, unknown> : {};
    const dataUrl = typeof record.dataUrl === "string" ? record.dataUrl : undefined;
    if (dataUrl) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
      if (!match) throw new CreativeError("source_invalid", "dataUrl inválido.");
      return { bytes: Buffer.from(match[2]!, "base64"), filename: asString(record.filename) ?? `inline-${newId().slice(0, 6)}.png`, contentType: match[1]! };
    }
    const source = pickSourceInput(rawSource);
    if (!source) throw new CreativeError("source_required", "Informe source (attachmentId, artifactId, filePath ou dataBase64) ou bytesBase64.");
    const resolved = await resolveSource(source, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
    return { filePath: resolved.filePath, bytes: resolved.bytes, filename: resolved.filename, contentType: resolved.contentType };
  }

  async assetLibrarySave(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const workDir = path.join(this.layout.tmp, `asset-save-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const kind = asString(params.kind) ?? "reference";
    const name = asString(params.name) ?? "Ativo";
    const license = params.license && typeof params.license === "object" ? params.license as Record<string, unknown> : {};
    const provenance = {
      source: "manual",
      createdBy: runCtx.agentId ?? null,
      runId: runCtx.runId ?? null,
      ...(params.provenance && typeof params.provenance === "object" ? params.provenance as Record<string, unknown> : {}),
    };
    let asset: CreativeAssetRow;
    if (asString(params.copyOfAssetId)) {
      const sourceAsset = await this.db.getAsset(asString(params.copyOfAssetId)!);
      if (!sourceAsset || sourceAsset.companyId !== companyId) throw new CreativeError("asset_not_found", `Ativo de origem não encontrado: ${asString(params.copyOfAssetId)}`);
      asset = await this.assets.save({
        companyId,
        clientId: asString(params.clientId) ?? sourceAsset.clientId,
        campaignId: asString(params.campaignId) ?? sourceAsset.campaignId,
        kind,
        name,
        description: asString(params.description) ?? sourceAsset.description,
        tags: Array.isArray(params.tags) ? params.tags.map(String) : sourceAsset.tags,
        status: asString(params.status) as CreativeAssetRow["status"] | undefined,
        approved: params.approved === true,
        filePath: sourceAsset.filePath,
        filename: asString(params.filename) ?? sourceAsset.filename,
        contentType: asString(params.contentType) ?? sourceAsset.contentType,
        metadata: { ...sourceAsset.metadata, ...(params.metadata && typeof params.metadata === "object" ? params.metadata as JsonObject : {}), copiedFromAssetId: sourceAsset.id },
        provenance: { ...sourceAsset.provenance, ...provenance, copiedFromAssetId: sourceAsset.id },
        license: { ...sourceAsset.license, ...license },
        createdBy: runCtx.agentId ?? null,
      });
    } else if (typeof params.textContent === "string") {
      asset = await this.assets.save({
        companyId,
        clientId: asString(params.clientId) ?? null,
        campaignId: asString(params.campaignId) ?? null,
        kind,
        name,
        description: asString(params.description) ?? null,
        tags: Array.isArray(params.tags) ? params.tags.map(String) : [],
        status: asString(params.status) as CreativeAssetRow["status"] | undefined,
        approved: params.approved === true,
        filename: asString(params.filename),
        contentType: asString(params.contentType),
        textContent: params.textContent,
        metadata: params.metadata && typeof params.metadata === "object" ? params.metadata as JsonObject : {},
        provenance,
        license,
        createdBy: runCtx.agentId ?? null,
      });
    } else {
      const rawSource = params.source && typeof params.source === "object" ? params.source : params;
      if (typeof params.bytesBase64 === "string" && params.bytesBase64.trim()) {
        const bytes = Buffer.from(params.bytesBase64, "base64");
        asset = await this.assets.save({
          companyId,
          clientId: asString(params.clientId) ?? null,
          campaignId: asString(params.campaignId) ?? null,
          kind,
          name,
          description: asString(params.description) ?? null,
          tags: Array.isArray(params.tags) ? params.tags.map(String) : [],
          status: asString(params.status) as CreativeAssetRow["status"] | undefined,
          approved: params.approved === true,
          bytes,
          filename: asString(params.filename) ?? `asset-${newId().slice(0, 6)}.bin`,
          contentType: asString(params.contentType),
          metadata: params.metadata && typeof params.metadata === "object" ? params.metadata as JsonObject : {},
          provenance,
          license,
          createdBy: runCtx.agentId ?? null,
        });
      } else {
        const resolved = await this.sourceBytesForLibrary(companyId, rawSource, workDir);
        asset = await this.assets.save({
          companyId,
          clientId: asString(params.clientId) ?? null,
          campaignId: asString(params.campaignId) ?? null,
          kind,
          name,
          description: asString(params.description) ?? null,
          tags: Array.isArray(params.tags) ? params.tags.map(String) : [],
          status: asString(params.status) as CreativeAssetRow["status"] | undefined,
          approved: params.approved === true,
          filePath: resolved.filePath,
          bytes: resolved.filePath ? undefined : resolved.bytes,
          filename: asString(params.filename) ?? resolved.filename,
          contentType: asString(params.contentType) ?? resolved.contentType,
          metadata: params.metadata && typeof params.metadata === "object" ? params.metadata as JsonObject : {},
          provenance,
          license,
          createdBy: runCtx.agentId ?? null,
        });
      }
    }
    return {
      asset: this.assetPayload(asset),
      assetId: asset.id,
      version: asset.version,
      message: asset.approved
        ? "Ativo salvo e aprovado na biblioteca."
        : "Ativo salvo como rascunho na biblioteca. Use creative_asset_library_update com action=approve antes de reutilizar em produções oficiais.",
    };
  }

  async assetLibraryList(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const kinds = Array.isArray(params.kinds) ? params.kinds.map(String) : Array.isArray(params.kind) ? [String(params.kind)] : [];
    const statuses = Array.isArray(params.statuses) ? params.statuses.map(String) : asString(params.status) ? [asString(params.status)!] : [];
    const tags = Array.isArray(params.tags) ? params.tags.map(String) : [];
    const rows = await this.db.listAssets({
      companyId,
      clientId: asString(params.clientId) ?? null,
      campaignId: asString(params.campaignId) ?? null,
      kinds,
      statuses,
      tags,
      approved: typeof params.approved === "boolean" ? params.approved : null,
      search: asString(params.search) ?? null,
      limit: asNumber(params.limit) ?? 100,
    });
    return {
      assets: rows.map((asset) => this.assetPayload(asset)),
      count: rows.length,
      availableKinds: [...ASSET_KINDS],
      note: "Ativos aprovados (approved=true) devem ser priorizados para continuidade visual; itens em draft/archived não são reutilizados automaticamente pelo pipeline.",
    };
  }

  async assetLibraryGet(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const assetId = asString(params.assetId) ?? asString(params.id);
    if (!assetId) throw new CreativeError("asset_id_required", "Informe assetId.");
    const { asset, versions } = await this.assets.get(companyId, assetId);
    return {
      asset: this.assetPayload(asset),
      versions: versions.map((version) => ({
        id: version.id,
        version: version.version,
        sha256: version.sha256,
        byteSize: version.byteSize,
        provenance: version.provenance,
        license: version.license,
        createdAt: version.createdAt,
      })),
    };
  }

  async assetLibraryUpdate(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const assetId = asString(params.assetId) ?? asString(params.id);
    if (!assetId) throw new CreativeError("asset_id_required", "Informe assetId.");
    const action = asString(params.action) ?? "update";
    if (action === "approve") {
      const asset = await this.assets.approve(companyId, assetId);
      return { asset: this.assetPayload(asset), action };
    }
    if (action === "archive") {
      const asset = await this.assets.archive(companyId, assetId);
      return { asset: this.assetPayload(asset), action };
    }
    if (action === "new_version") {
      const workDir = path.join(this.layout.tmp, `asset-version-${newId().slice(0, 8)}`);
      await mkdir(workDir, { recursive: true });
      const rawSource = params.source && typeof params.source === "object" ? params.source : params;
      let resolved: { filePath?: string; bytes?: Buffer; filename: string; contentType: string } | null = null;
      if (typeof params.bytesBase64 === "string" && params.bytesBase64.trim()) {
        resolved = { bytes: Buffer.from(params.bytesBase64, "base64"), filename: asString(params.filename) ?? "version.bin", contentType: asString(params.contentType) ?? "application/octet-stream" };
      } else {
        resolved = await this.sourceBytesForLibrary(companyId, rawSource, workDir);
      }
      const result = await this.assets.newVersion(companyId, assetId, {
        filePath: resolved.filePath,
        bytes: resolved.filePath ? undefined : resolved.bytes,
        filename: asString(params.filename) ?? resolved.filename,
        contentType: asString(params.contentType) ?? resolved.contentType,
        provenance: params.provenance && typeof params.provenance === "object" ? params.provenance as JsonObject : undefined,
        license: params.license && typeof params.license === "object" ? params.license as Record<string, unknown> : undefined,
        metadata: params.metadata && typeof params.metadata === "object" ? params.metadata as JsonObject : undefined,
      });
      return {
        asset: this.assetPayload(result.asset),
        action,
        version: {
          id: result.version.id,
          version: result.version.version,
          sha256: result.version.sha256,
          byteSize: result.version.byteSize,
          createdAt: result.version.createdAt,
        },
      };
    }
    if (action !== "update") throw new CreativeError("asset_invalid_action", `Ação inválida: ${action}. Use update, approve, archive ou new_version.`);
    const patch: Record<string, unknown> = {};
    if (asString(params.name)) patch.name = asString(params.name);
    if (params.description !== undefined) patch.description = params.description === null ? null : String(params.description);
    if (Array.isArray(params.tags)) patch.tags = params.tags.map(String);
    if (asString(params.status)) patch.status = asString(params.status);
    if (typeof params.approved === "boolean") patch.approved = params.approved;
    if (asString(params.kind)) patch.kind = asString(params.kind);
    if (params.clientId !== undefined) patch.clientId = asString(params.clientId) ?? null;
    if (params.campaignId !== undefined) patch.campaignId = asString(params.campaignId) ?? null;
    if (params.metadata && typeof params.metadata === "object") patch.metadata = params.metadata as JsonObject;
    if (params.license && typeof params.license === "object") patch.license = params.license as JsonObject;
    if (params.provenance && typeof params.provenance === "object") patch.provenance = params.provenance as JsonObject;
    const asset = await this.assets.update(companyId, assetId, patch as never);
    return { asset: this.assetPayload(asset), action };
  }

  // -------------------------------------------------------------------------
  // Multimodal Provider Gateway & design bridges — fb28
  // -------------------------------------------------------------------------

  async providerCapabilities(companyId: string): Promise<JsonObject> {
    const config = await this.configWithManagedComfy(await this.loadConfig(companyId));
    const configured = describeGatewayProviders(config);
    return {
      externalProvidersEnabled: config.externalProvidersEnabled === true,
      allowPaidProviders: config.allowPaidProviders === true,
      maxExternalCallsPerJob: config.maxExternalCallsPerJob ?? 4,
      maxCostCentsPerJob: config.maxCostCentsPerJob ?? 0,
      adapters: providerTypeCatalog() as unknown as JsonObject[],
      configured: configured as unknown as JsonObject[],
      operations: [
        "text_to_image", "image_to_image", "image_to_video", "text_to_video", "video_to_video",
        "inpainting", "outpainting", "upscaling", "segmentation", "design_list", "design_export",
      ],
      designBridges: { canva: ["design_list", "design_export"], penpot: ["design_list", "design_export"] },
      localEngines: [
        { id: "studio", title: "Creative Studio local (Skia/Konva/FFmpeg)", operations: ["compose", "typography", "vector", "keyframes", "masks", "transitions", "image_export", "video_export", "otio_exchange"] },
        { id: "blender", title: "Blender headless (opcional)", operations: ["3d_scene", "pbr_materials", "lighting", "camera", "animation", "render_still", "render_video", "export_blend_glb_obj_fbx_stl"] },
        { id: "library", title: "Creative Asset Library", operations: ["asset_search", "asset_approval", "versioning", "provenance", "license_control"] },
      ],
      guidance: "Cada provedor declara operações, formatos, limites, custo e suporte a referência visual. Sem provedor compatível/autorização de gasto, o pipeline usa composição local determinística com ativos aprovados. Para provedores pagos, configure allowPaidProviders=true, maxCostCentsPerJob e chame com authorizeSpend=true.",
    };
  }

  async mediaGenerate(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const operation = asString(params.operation);
    if (!operation) throw new CreativeError("operation_required", "Informe operation (text_to_image, image_to_image, image_to_video, text_to_video, video_to_video, inpainting, outpainting, upscaling, segmentation ou design_*).");
    return this.enqueueAndWait("provider.operation", TOOLS.mediaGenerate, { ...params, operation }, runCtx, {
      timeoutMs: 15 * 60_000,
      maxAttempts: 1,
    });
  }

  async designBridge(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const operation = asString(params.operation) ?? asString(params.action);
    const normalized = operation === "list" ? "design_list" : operation === "export" ? "design_export" : operation;
    if (!["design_list", "design_export"].includes(String(normalized))) {
      throw new CreativeError("operation_required", "Use operation=design_list ou design_export para pontes Canva/Penpot.");
    }
    return this.enqueueAndWait("provider.operation", TOOLS.designBridge, { ...params, operation: normalized }, runCtx, {
      timeoutMs: 8 * 60_000,
      maxAttempts: 1,
    });
  }

  // -------------------------------------------------------------------------
  // Blender headless — fb28
  // -------------------------------------------------------------------------

  async blenderRender(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const scene = params.scene ?? params;
    const summary = blenderSceneSummary(scene);
    const operation = asString(params.operation) === "animation" ? "animation" : "still";
    return this.enqueueAndWait("blender.render", TOOLS.blenderRender, { ...params, scene, operation, sceneSummary: summary }, runCtx, {
      timeoutMs: operation === "animation" ? 25 * 60_000 : 12 * 60_000,
      maxAttempts: 1,
    });
  }

  async blenderExport(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const scene = params.scene ?? params;
    const format = (asString(params.format) ?? "glb").toLowerCase();
    if (!["blend", "glb", "gltf", "obj", "fbx", "stl"].includes(format)) {
      throw new CreativeError("blender_invalid_format", `Formato de exportação inválido: ${format}. Use blend, glb, gltf, obj, fbx ou stl.`);
    }
    return this.enqueueAndWait("blender.export", TOOLS.blenderExport, { ...params, scene, format, sceneSummary: blenderSceneSummary(scene) }, runCtx, {
      timeoutMs: 10 * 60_000,
      maxAttempts: 1,
    });
  }

  // -------------------------------------------------------------------------
  // Production quality pipeline & engine recommendation — fb28
  // -------------------------------------------------------------------------

  async productionRun(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const brief = normalizeProductionBrief(params.brief ?? params);
    const spec = normalizeProductionSpec(params.spec ?? params);
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const runId = newId();
    const now = nowIso();
    const deadlineMs = Date.now() + (spec.timeoutMs ?? 600_000);
    const maxCost = spec.maxCostCents ?? (await this.loadConfig(companyId)).maxCostCentsPerJob ?? 0;
    const name = asString(params.name) ?? [brief.product, brief.headline, brief.objective].find(Boolean)?.slice(0, 120) ?? "Produção criativa";
    const row: ProductionRunRow = {
      id: runId,
      companyId,
      clientId: spec.clientId ?? null,
      campaignId: spec.campaignId ?? null,
      issueId,
      projectId: asString(params.projectId) ?? null,
      name,
      brief: brief as unknown as JsonObject,
      spec: spec as unknown as JsonObject,
      status: "queued",
      currentStage: "briefing",
      attempts: 0,
      maxAttempts: spec.maxAttempts ?? 3,
      costCents: 0,
      maxCostCents: maxCost,
      deadlineAt: new Date(deadlineMs).toISOString(),
      result: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null,
    };
    await this.db.insertProductionRun(row);
    const payload = await this.enqueueAndWait(
      "production.run",
      TOOLS.productionRun,
      { ...params, runId, brief, spec, name },
      runCtx,
      {
        timeoutMs: Math.min(30 * 60_000, (spec.timeoutMs ?? 600_000) + 30_000),
        maxAttempts: 1,
        issueId,
      },
    );
    return payload;
  }

  async productionGet(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const id = asString(params.runId) ?? asString(params.id);
    if (!id) throw new CreativeError("run_id_required", "Informe runId.");
    const run = await this.db.getProductionRun(id);
    if (!run || run.companyId !== companyId) throw new CreativeError("production_run_not_found", `Execução de produção não encontrada: ${id}`);
    const steps = await this.db.listProductionSteps(run.id, companyId, 300);
    return {
      run: run as unknown as JsonObject,
      steps: steps as unknown as JsonObject[],
      delivered: (run.result?.delivered as JsonObject | undefined) ?? null,
      visualReviews: (run.result?.visualReviews as JsonObject[] | undefined) ?? [],
      result: run.result,
    };
  }

  async productionList(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const rows = await this.db.listProductionRuns({
      companyId,
      issueId: asString(params.issueId) ?? null,
      status: asString(params.status) ?? null,
      limit: asNumber(params.limit) ?? 50,
    });
    return {
      runs: rows.map((run) => ({
        runId: run.id,
        name: run.name,
        status: run.status,
        currentStage: run.currentStage,
        attempts: run.attempts,
        maxAttempts: run.maxAttempts,
        costCents: run.costCents,
        maxCostCents: run.maxCostCents,
        issueId: run.issueId,
        projectId: run.projectId,
        createdAt: run.createdAt,
        finishedAt: run.finishedAt,
        lastScore: typeof run.result?.score === "number" ? run.result.score : (typeof run.result?.lastScore === "number" ? run.result.lastScore : null),
        delivered: (run.result?.delivered as JsonObject | undefined) ?? null,
        outcome: run.result?.outcome ?? null,
      })),
      count: rows.length,
    };
  }

  private async buildReferencesForPlanning(companyId: string, brief: ReturnType<typeof normalizeProductionBrief>, spec: ProductionSpec, brand: BrandKit, limit = 12): Promise<PipelineReference[]> {
    const clientId = spec.clientId ?? null;
    const campaignId = spec.campaignId ?? null;
    const allApproved = await this.db.listAssets({ companyId, statuses: ["approved"], approved: true, limit: 400 });
    const isolated = allApproved.filter((asset) => {
      if (asset.clientId && asset.clientId !== clientId) return false;
      if (asset.campaignId && campaignId && asset.campaignId !== campaignId) return false;
      if (asset.campaignId && !campaignId) return false;
      return true;
    });
    const ranked = rankReferenceAssets(isolated, brief).slice(0, limit);
    const references: PipelineReference[] = ranked.map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      role: selectReferenceRole(asset.kind),
      assetId: asset.id,
      approved: asset.approved && asset.status === "approved",
      contentType: asset.contentType,
    }));
    for (const pinnedId of (spec.referenceAssetIds ?? []).slice(0, 20)) {
      if (!pinnedId || references.some((ref) => ref.assetId === pinnedId)) continue;
      const pinned = await this.db.getAsset(pinnedId).catch(() => null);
      if (!pinned || pinned.companyId !== companyId || pinned.status === "archived") continue;
      if (pinned.clientId && pinned.clientId !== clientId) continue;
      if (pinned.campaignId && campaignId && pinned.campaignId !== campaignId) continue;
      if (pinned.campaignId && !campaignId) continue;
      references.unshift({ id: pinned.id, kind: pinned.kind, name: pinned.name, role: selectReferenceRole(pinned.kind), assetId: pinned.id, approved: pinned.approved && pinned.status === "approved", contentType: pinned.contentType });
    }
    try {
      const resolvedMemory = await this.memory.resolve({
        companyId,
        clientId,
        campaignId,
        briefText: `${brief.objective} ${brief.product ?? ""} ${brief.offer ?? ""} ${brief.audience ?? ""}`,
        keywords: brief.keywords ?? [],
        limit: 10,
      });
      for (const memoryId of (spec.memoryIds ?? []).slice(0, 20)) {
        if (resolvedMemory.items.some((item) => item.id === memoryId)) continue;
        const item = await this.db.getMemoryItem(memoryId).catch(() => null);
        if (item && this.memory.isVisible(item, { companyId, clientId, campaignId })) resolvedMemory.items.push(item);
      }
      for (const item of resolvedMemory.items) {
        const role = memoryRoleForKind(item.kind);
        let asset: CreativeAssetRow | null = null;
        if (item.assetId) {
          asset = await this.db.getAsset(item.assetId).catch(() => null);
          if (asset && (asset.companyId !== companyId || asset.status === "archived" || (asset.clientId && asset.clientId !== clientId) || (asset.campaignId && asset.campaignId !== campaignId))) asset = null;
        }
        const tokens = memoryPromptTokens(item);
        references.push({
          id: item.id,
          kind: item.kind,
          name: item.name,
          role: role === "other" ? "other" : role,
          ...(asset ? { assetId: asset.id, contentType: asset.contentType } : {}),
          approved: true,
          memoryId: item.id,
          memoryKind: item.kind,
          promptTokens: tokens.length > 0 ? tokens : undefined,
          referenceAssetIds: item.referenceAssetIds.slice(0, 10),
          memoryContent: item.content,
        });
      }
    } catch (err) {
      this.logger.warn(`Memória criativa indisponível: ${errorMessageOf(err)}`);
    }
    for (const logo of brand.logos.slice(0, 2)) {
      if (logo.filePath) {
        references.push({ id: `brand-logo-${logo.id}`, kind: "logo", name: logo.filename, role: "logo", filePath: logo.filePath, approved: true });
      }
    }
    return references;
  }

  async orchestrateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const brief = normalizeProductionBrief(params.brief ?? params);
    const spec = normalizeProductionSpec(params.spec ?? params);
    await mkdir(this.layout.tmp, { recursive: true });
    const resolved = await this.resolvePlanFor(companyId, {
      brief: brief as unknown as Record<string, unknown>,
      segment: brief.segment,
      format: brief.format,
      issueId: await this.resolveIssueId(params.issueId, runCtx).catch(() => null),
      persist: params.persist !== false,
      name: asString(params.name) ?? brief.product ?? brief.headline,
    });
    const references = await this.buildReferencesForPlanning(companyId, brief, spec, resolved.brand);
    const plan = await this.planCreativeFor(companyId, {
      brief,
      spec,
      plan: resolved.plan,
      references,
      brand: resolved.brand,
    }, { jobId: null, workDir: this.layout.tmp });
    const summary = orchestrationPlanSummary(plan);
    if (params.execute === true) {
      const run = await this.productionRun({
        name: asString(params.name) ?? brief.product ?? brief.headline ?? "Produção criativa",
        brief,
        spec,
        ...(params.issueId ? { issueId: params.issueId } : {}),
        ...(params.waitMs ? { waitMs: params.waitMs } : {}),
      }, runCtx);
      return { plan: summary, orchestrationPlan: plan as unknown as JsonObject, run };
    }
    return { plan: summary, orchestrationPlan: plan as unknown as JsonObject };
  }

  async memorySaveTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const references = Array.isArray(params.referenceAssetIds)
      ? params.referenceAssetIds.map(String)
      : Array.isArray(params.references)
        ? params.references.map((entry) => typeof entry === "string" ? entry : asString(asRecord(entry).assetId))
        : [];
    const memory = await this.memory.save({
      companyId: runCtx.companyId,
      clientId: asString(params.clientId) || null,
      campaignId: asString(params.campaignId) || null,
      kind: asString(params.kind),
      name: asString(params.name) ?? "",
      description: asString(params.description) ?? null,
      tags: Array.isArray(params.tags) ? params.tags.map(String) : undefined,
      scope: (["company", "client", "campaign"].includes(asString(params.scope) ?? "") ? asString(params.scope) : undefined) as never,
      sharedWith: Array.isArray(params.sharedWith) ? params.sharedWith.map(String) : undefined,
      assetId: asString(params.assetId) || null,
      referenceAssetIds: references.filter((value): value is string => Boolean(value)),
      content: asRecord(params.content),
      status: asString(params.status) === "archived" ? "archived" : "active",
      approved: params.approved !== false,
      createdBy: runCtx.agentId ?? null,
      shareExistingAsset: params.shareExistingAsset === true,
    });
    return { memory: memory as unknown as JsonObject, memoryId: memory.id };
  }

  async memoryListTool(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const kinds = Array.isArray(params.kinds) ? params.kinds.map(String) : asString(params.kind) ? [asString(params.kind)!] : undefined;
    const tags = Array.isArray(params.tags) ? params.tags.map(String) : undefined;
    const rows = await this.memory.list(companyId, {
      clientId: asString(params.clientId) || null,
      campaignId: asString(params.campaignId) || null,
      kinds,
      tags,
      activeOnly: params.includeArchived !== true ? true : false,
      limit: asNumber(params.limit) ?? 100,
      enforceIsolation: true,
    });
    return { memories: rows as unknown as JsonObject[], count: rows.length, isolation: { applied: true, clientId: asString(params.clientId) || null, campaignId: asString(params.campaignId) || null } };
  }

  async memoryGetTool(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const id = asString(params.memoryId) ?? asString(params.id);
    if (!id) throw new CreativeError("memory_id_required", "Informe memoryId.");
    const item = await this.memory.get(companyId, id);
    if (!this.memory.isVisible(item, { companyId, clientId: asString(params.clientId) || null, campaignId: asString(params.campaignId) || null })) {
      throw new CreativeError("memory_forbidden", "Referência criativa não visível neste escopo de cliente/campanha.", { memoryId: id });
    }
    return { memory: item as unknown as JsonObject };
  }

  async memoryUpdateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const id = asString(params.memoryId) ?? asString(params.id);
    if (!id) throw new CreativeError("memory_id_required", "Informe memoryId.");
    const patch: Record<string, unknown> = {};
    for (const key of ["name", "description", "kind", "scope", "status"]) {
      if (params[key] !== undefined) patch[key] = params[key];
    }
    for (const key of ["tags", "sharedWith", "referenceAssetIds"]) {
      if (Array.isArray(params[key])) patch[key] = (params[key] as unknown[]).map(String);
    }
    if (params.assetId !== undefined) patch.assetId = asString(params.assetId) || null;
    if (params.content && typeof params.content === "object") patch.content = params.content;
    if (params.approved !== undefined) patch.approved = params.approved === true;
    const memory = await this.memory.update(runCtx.companyId, id, patch as never);
    return { memory: memory as unknown as JsonObject, memoryId: memory.id };
  }

  async incrementalEditTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const runIdInput = asString(params.runId) ?? asString(params.sourceRunId);
    let projectId = asString(params.projectId) ?? null;
    let artifactId = asString(params.artifactId) ?? null;
    let baseRun: ProductionRunRow | null = null;
    if (runIdInput) {
      baseRun = await this.db.getProductionRun(runIdInput);
      if (!baseRun || baseRun.companyId !== companyId) throw new CreativeError("production_run_not_found", `Execução base não encontrada: ${runIdInput}`);
      projectId = projectId ?? baseRun.projectId ?? null;
      artifactId = artifactId ?? (asString(asRecord(baseRun.result?.delivered).artifactId) || null);
    }
    let artifactRow: ArtifactRow | null = null;
    if (artifactId) {
      artifactRow = await this.db.getArtifact(artifactId);
      if (artifactRow && artifactRow.companyId !== companyId) artifactRow = null;
      if (artifactRow && !projectId) projectId = asString(artifactRow.metadata.studioProjectId) || null;
      if (!projectId && artifactRow) projectId = asString(artifactRow.metadata.studioProjectId) || null;
    }
    let project: StudioProjectRow | null = projectId ? await this.db.getStudioProject(projectId) : null;
    if (!project && projectId) throw new CreativeError("studio_project_not_found", `Projeto base não encontrado: ${projectId}`);
    if (!project) {
      throw new CreativeError("edit_source_required", "Informe runId, projectId ou artifactId de uma criação com projeto do Studio vinculado para edição incremental.", { runId: runIdInput, projectId, artifactId });
    }
    if (project.companyId !== companyId) throw new CreativeError("studio_project_not_found", `Projeto base não encontrado: ${project.id}`);
    if (!baseRun) {
      const runs = await this.db.listProductionRuns({ companyId, limit: 200 });
      baseRun = runs.find((run) => run.projectId === project!.id) ?? null;
    }
    const projectMetadata = asRecord(asRecord(project.document).metadata);
    const projectPipelineMeta = asRecord(projectMetadata.pipeline);
    const briefBase = baseRun ? normalizeProductionBrief(baseRun.brief) : normalizeProductionBrief({
      objective: asString(projectPipelineMeta.objective) || project.name,
      product: asString(project.name),
      ...(asRecord(artifactRow?.metadata?.brief)),
    });
    const brief = normalizeProductionBrief({
      ...briefBase,
      ...(params.brief && typeof params.brief === "object" ? params.brief : {}),
      ...(asString(params.objective) ? { objective: asString(params.objective) } : {}),
    });
    const instruction = asString(params.instruction) ?? asString(params.prompt) ?? asString(params.adjustment) ?? asString(params.objective) ?? "Ajuste incremental";
    const operationsInput = Array.isArray(params.operations) ? params.operations.filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry)) : undefined;
    if (!operationsInput && instruction.trim().length < 2) throw new CreativeError("edit_instruction_required", "Informe instruction (linguagem natural) ou operations (edição estruturada).");
    const inheritedSpecRaw: Record<string, unknown> = baseRun
      ? { ...asRecord(baseRun.spec) }
      : { kind: project.kind, width: project.width, height: project.height, fps: project.fps, durationMs: project.durationMs, allowLocalFallback: true };
    const spec = normalizeProductionSpec({
      ...inheritedSpecRaw,
      ...(params.spec && typeof params.spec === "object" ? params.spec : {}),
      editOfRunId: baseRun?.id ?? runIdInput ?? null,
      editInstruction: instruction,
      ...(operationsInput ? { editOperations: operationsInput } : {}),
    });
    // Need a persisted base run for runtime editBase lookup; create a synthetic one if source was a standalone project.
    if (!baseRun && spec.editOfRunId) {
      const now = nowIso();
      const synthetic: ProductionRunRow = {
        id: spec.editOfRunId,
        companyId,
        clientId: spec.clientId ?? null,
        campaignId: spec.campaignId ?? null,
        issueId: null,
        projectId: project.id,
        name: project.name,
        brief: briefBase as unknown as JsonObject,
        spec: inheritedSpecRaw,
        status: "succeeded",
        currentStage: "delivery",
        attempts: 1,
        maxAttempts: 1,
        costCents: 0,
        maxCostCents: 0,
        deadlineAt: null,
        result: { outcome: "delivered", studioProjectId: project.id },
        createdAt: now,
        updatedAt: now,
        startedAt: now,
        finishedAt: now,
      };
      await this.db.insertProductionRun(synthetic);
      baseRun = synthetic;
    }
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const runId = newId();
    const now = nowIso();
    const timeoutMs = spec.timeoutMs ?? 600_000;
    const maxCost = spec.maxCostCents ?? (await this.loadConfig(companyId)).maxCostCentsPerJob ?? 0;
    const name = asString(params.name) ?? `${project.name} — ajuste`.slice(0, 120);
    await this.db.insertProductionRun({
      id: runId,
      companyId,
      clientId: spec.clientId ?? baseRun?.clientId ?? null,
      campaignId: spec.campaignId ?? baseRun?.campaignId ?? null,
      issueId,
      projectId: project.id,
      name,
      brief: brief as unknown as JsonObject,
      spec: spec as unknown as JsonObject,
      status: "queued",
      currentStage: "briefing",
      attempts: 0,
      maxAttempts: spec.maxAttempts ?? 3,
      costCents: 0,
      maxCostCents: maxCost,
      deadlineAt: new Date(Date.now() + timeoutMs).toISOString(),
      result: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null,
    });
    const payload = await this.enqueueAndWait(
      "production.run",
      TOOLS.incrementalEdit,
      { name, brief, spec, runId, editOfRunId: spec.editOfRunId, editInstruction: instruction, ...(operationsInput ? { editOperations: operationsInput } : {}), waitMs: params.waitMs },
      runCtx,
      { timeoutMs: Math.min(30 * 60_000, timeoutMs + 30_000), maxAttempts: 1, issueId },
    );
    return payload;
  }

  async providerUsageTool(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const rows = await this.db.listProviderUsageByCompany({
      companyId,
      jobId: asString(params.jobId) || null,
      providerId: asString(params.providerId) || null,
      status: asString(params.status) || null,
      since: asString(params.since) || null,
      limit: asNumber(params.limit) ?? 500,
    });
    const byProvider = new Map<string, { providerId: string; calls: number; succeeded: number; failed: number; costCents: number; operations: Record<string, number>; models: Record<string, number> }>();
    const byOperation: Record<string, { calls: number; costCents: number }> = {};
    let totalCalls = 0;
    let totalSucceeded = 0;
    let totalFailed = 0;
    let totalCostCents = 0;
    for (const row of rows) {
      const meta = asRecord(row.metadata);
      const operation = asString(meta.operation) || row.kind || "unknown";
      const model = asString(meta.model) || "unknown";
      const entry = byProvider.get(row.providerId) ?? { providerId: row.providerId, calls: 0, succeeded: 0, failed: 0, costCents: 0, operations: {}, models: {} };
      entry.calls += 1;
      if (row.status === "succeeded") entry.succeeded += 1;
      else entry.failed += 1;
      entry.costCents += row.costCents ?? 0;
      entry.operations[operation] = (entry.operations[operation] ?? 0) + 1;
      entry.models[model] = (entry.models[model] ?? 0) + 1;
      byProvider.set(row.providerId, entry);
      const opEntry = byOperation[operation] ?? { calls: 0, costCents: 0 };
      opEntry.calls += 1;
      opEntry.costCents += row.costCents ?? 0;
      byOperation[operation] = opEntry;
      totalCalls += 1;
      if (row.status === "succeeded") totalSucceeded += 1;
      else totalFailed += 1;
      totalCostCents += row.costCents ?? 0;
    }
    return {
      filters: { companyId, jobId: asString(params.jobId) || null, providerId: asString(params.providerId) || null, status: asString(params.status) || null, since: asString(params.since) || null },
      summary: {
        totalCalls,
        totalSucceeded,
        totalFailed,
        totalCostCents,
        byProvider: [...byProvider.values()],
        byOperation,
      },
      usage: rows.map((row) => ({
        id: row.id,
        jobId: row.jobId,
        providerId: row.providerId,
        kind: row.kind,
        costCents: row.costCents,
        status: row.status,
        operation: asString(asRecord(row.metadata).operation) || row.kind,
        model: asString(asRecord(row.metadata).model) || null,
        createdAt: row.createdAt,
      })),
      count: rows.length,
    };
  }

  async recommendEngine(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const config = await this.loadConfig(companyId);
    const hardware = await detectHardwareProfile(this.env);
    const [ffmpegBinary, blenderBinary] = await Promise.all([
      this.components.resolveBinary("ffmpeg"),
      this.components.resolveBinary("blender"),
    ]);
    const configured = describeGatewayProviders(config);
    const available = configured.filter((provider) => provider.available);
    const goalRaw = (asString(params.goal) ?? asString(params.task) ?? asString(params.objective) ?? "criar uma peça visual").toLowerCase();
    const quality = (asString(params.quality) ?? "standard").toLowerCase();
    const needs3d = /3d|blender|modelo 3d|render 3d|produto 3d|isometric|glb|gltf|\.blend/.test(goalRaw);
    const needsVideo = /v[íi]deo|reel|anima[çc][ãa]o|motion|clipe|filme|storyboard/.test(goalRaw);
    const needsPhoto = /foto|fotorreal|realista|publicidade|an[úu]ncio|post|social|banner|imagem|criativ|arte/.test(goalRaw);
    const needsEdit = /editar|inpaint|outpaint|remover fundo|upscale|ampliar|segmenta|m[áa]scara/.test(goalRaw);
    const needsDesign = /canva|penpot|template|design system|layout/.test(goalRaw);
    const needsExactFidelity = params.preserveProduct === true || params.preserveLogo === true || /produto real|logotipo|logo|embalagem|packaging|fidelidade|texto exato/.test(goalRaw);
    const hasReferences = Array.isArray(params.references) ? params.references.length > 0 : Boolean(params.referenceAssetIds);
    const budgetCents = asNumber(params.budgetCents) ?? config.maxCostCentsPerJob ?? 0;
    const authorizePaid = params.allowPaid === true || config.allowPaidProviders === true;
    const recommendations: JsonObject[] = [];
    const add = (entry: JsonObject) => recommendations.push({ rank: recommendations.length + 1, ...entry });

    const providersFor = (operation: string) => available
      .filter((provider) => provider.operations.includes(operation as never))
      .sort((a, b) => a.cost.perCallCents - b.cost.perCallCents);
    const paidBlockNote = (provider: { cost: { perCallCents: number } }): string | null => {
      if (provider.cost.perCallCents <= 0) return null;
      if (!authorizePaid) return "Provedor pago: allowPaidProviders está desativado ou não autorizado.";
      if (budgetCents > 0 && provider.cost.perCallCents > budgetCents) return `Custo estimado (${provider.cost.perCallCents}c) excede o orçamento informado (${budgetCents}c).`;
      return null;
    };

    if (needs3d) {
      add({
        engine: "blender",
        title: "Blender headless 3D",
        tool: TOOLS.blenderRender,
        availability: blenderBinary ? "available" : "requires_component_install",
        mode: "blender",
        reason: blenderBinary
          ? "Cena 3D, materiais PBR, câmera, iluminação, animação e render/export (.blend/GLB) são executados localmente pelo Blender com script estruturado isolado."
          : "Blender ainda não está instalado; o componente oficial 4.2.9 (~350 MB, GPL) pode ser instalado sob demanda com autorização.",
        estimatedCost: "0 (local); consome CPU/GPU",
        requirements: ["creative_blender_render/creative_blender_export", "componente blender instalado (creative_components_install authorize=true)"],
        hardwareFit: hardware.tier,
        nextStep: blenderBinary ? "Descreva a cena e chame creative_blender_render (operação still/animation) ou creative_blender_export." : "Peça autorização e instale o componente blender; depois use creative_blender_render/export.",
      });
    }
    if (needsVideo) {
      const videoProviders = [
        ...providersFor("text_to_video"),
        ...providersFor("image_to_video").filter((p) => !providersFor("text_to_video").some((x) => x.id === p.id)),
      ];
      for (const provider of videoProviders.slice(0, 3)) {
        const block = paidBlockNote(provider);
        add({
          engine: provider.type,
          title: provider.title,
          tool: TOOLS.productionRun,
          availability: block ? "needs_authorization_or_budget" : "available",
          mode: "external_provider",
          providerId: provider.id,
          operation: provider.operations.includes("text_to_video") ? "text_to_video" : "image_to_video",
          reason: `${provider.title} (${provider.model ?? "modelo padrão"}) é o provedor configurado para vídeo generativo${block ? ` — ${block}` : ""}.`,
          estimatedCost: `${provider.cost.perCallCents}c/chamada; ${provider.cost.pricingNote ?? ""}`.slice(0, 240),
          requirements: ["externalProvidersEnabled=true", `provedor ${provider.id}`, "authorizeSpend=true se pago", "maxCostCentsPerJob"],
          hardwareFit: "remoto",
          nextStep: `Use creative_media_generate (operation=${provider.operations.includes("text_to_video") ? "text_to_video" : "image_to_video"}, providerId=${provider.id}) ou creative_production_run.`,
        });
      }
      add({
        engine: "studio+ffmpeg",
        title: "Creative Studio + FFmpeg (timeline local)",
        tool: TOOLS.studioRender,
        availability: ffmpegBinary ? "available" : "auto_install_essential",
        mode: "local_studio_video",
        reason: "Vídeo determinístico em camadas com keyframes, máscaras, transições, tipografia e trilhas de áudio; exporta MP4/WebM sem depender de modelo generativo.",
        estimatedCost: "0 (local; CPU/GPU para codificação)",
        requirements: ["projeto no Creative Studio", "FFmpeg (autoinstalável)"],
        hardwareFit: hardware.tier,
        nextStep: "Crie o projeto em creative_studio_project_create, edite camadas com creative_studio_layer_edit e exporte com creative_studio_render exportVideo=true.",
      });
    }
    if (needsPhoto || (!needs3d && !needsVideo)) {
      const imageOps = needsEdit ? ["inpainting", "outpainting", "upscaling", "segmentation", "image_to_image"] : ["text_to_image", "image_to_image"];
      const candidates = available
        .filter((provider) => imageOps.some((op) => provider.operations.includes(op as never)))
        .sort((a, b) => a.cost.perCallCents - b.cost.perCallCents);
      if (quality === "draft") {
        add({
          engine: "studio",
          title: "Creative Studio local (Skia/Konva) — determinístico",
          tool: TOOLS.studioRender,
          availability: "available",
          mode: "local_deterministic",
          reason: "Rascunho rápido sem custo: composição em camadas com brand kit, textos editáveis e ativos aprovados da biblioteca.",
          estimatedCost: "0",
          requirements: ["brand kit", "ativos aprovados (opcional)"],
          hardwareFit: "qualquer",
          nextStep: "Use creative_studio_project_create + creative_studio_layer_edit + creative_studio_render.",
        });
      }
      for (const provider of candidates.slice(0, 4)) {
        const block = paidBlockNote(provider);
        add({
          engine: provider.type,
          title: provider.title,
          tool: needsEdit ? TOOLS.mediaGenerate : TOOLS.productionRun,
          availability: block ? "needs_authorization_or_budget" : "available",
          mode: "external_provider",
          providerId: provider.id,
          operation: needsEdit ? imageOps.find((op) => provider.operations.includes(op as never)) : "text_to_image",
          reason: `${provider.title} (${provider.model ?? "modelo padrão"}) cobre ${provider.operations.filter((op) => imageOps.includes(op as never)).join(", ")}${needsExactFidelity ? "; texto/logo/produto devem ser compostos deterministicamente sobre a geração para fidelidade" : ""}${block ? ` — ${block}` : ""}.`,
          estimatedCost: `${provider.cost.perCallCents}c/chamada; ${provider.cost.pricingNote ?? ""}`.slice(0, 240),
          requirements: ["externalProvidersEnabled=true", `provedor ${provider.id}`, "authorizeSpend=true se pago", "maxCostCentsPerJob"],
          hardwareFit: "remoto",
          nextStep: needsEdit ? `Use creative_media_generate com operation=${imageOps.find((op) => provider.operations.includes(op as never))}.` : `Use creative_production_run com providerId=${provider.id} informando briefing e referências aprovadas.`,
        });
      }
      add({
        engine: "studio",
        title: "Creative Studio local + Biblioteca de Ativos (Skia/Konva)",
        tool: TOOLS.productionRun,
        availability: "available",
        mode: "local_deterministic",
        reason: needsExactFidelity
          ? "Para produto/embalagem/logotipo/texto exatos, a composição determinística em camadas garante fidelidade (sem redesenhar marca/texto por IA); geração externa, se usada, entra apenas como fundo/cena."
          : "Composição em camadas com tipografia vetorial, máscaras, efeitos, brand kit e ativos aprovados; custo zero e previsível.",
        estimatedCost: "0",
        requirements: ["brand kit", "ativos aprovados na biblioteca para continuidade", "creative_production_run para pipeline com revisão visual"],
        hardwareFit: "qualquer",
        nextStep: "Cadastre/aprove ativos (creative_asset_library_save/update) e execute creative_production_run (gate de qualidade + revisão + refinamento).",
      });
    }
    if (needsDesign) {
      for (const provider of available.filter((p) => ["canva", "penpot"].includes(p.type))) {
        add({
          engine: provider.type,
          title: provider.title,
          tool: TOOLS.designBridge,
          availability: "available",
          mode: "design_bridge",
          providerId: provider.id,
          reason: `${provider.title} configurado para importar/exportar templates e designs (${provider.operations.join(", ")}).`,
          estimatedCost: `${provider.cost.perCallCents}c/chamada`,
          requirements: ["OAuth/token do provedor", "designId para exportação"],
          hardwareFit: "remoto",
          nextStep: `Use creative_design_bridge com operation=design_list ou design_export e providerId=${provider.id}.`,
        });
      }
    }
    // Ensure at least one recommendation.
    if (recommendations.length === 0) {
      add({
        engine: "studio",
        title: "Creative Studio local (Skia/Konva)",
        tool: TOOLS.studioRender,
        availability: "available",
        mode: "local_deterministic",
        reason: "Fallback local universal para composição visual determinística sem rede/custo.",
        estimatedCost: "0",
        requirements: ["brand kit (opcional)"],
        hardwareFit: "qualquer",
        nextStep: "Crie o projeto com creative_studio_project_create e renderize com creative_studio_render.",
      });
    }
    return {
      goal: goalRaw,
      analysis: { needs3d, needsVideo, needsPhoto, needsEdit, needsDesign, needsExactFidelity, hasReferences, quality, budgetCents, authorizePaid, hardwareTier: hardware.tier, gpuDetected: hardware.gpu.detected },
      recommendations,
      unavailable: configured.filter((provider) => !provider.available).map((provider) => ({ id: provider.id, type: provider.type, reason: provider.reason })),
      hardware: {
        tier: hardware.tier,
        cpu: hardware.cpu.model,
        cores: hardware.cpu.cores,
        memoryGb: Math.round(hardware.memory.totalBytes / 1024 ** 3),
        gpu: hardware.gpu.devices.map((device) => ({ name: device.name, memoryTotalBytes: device.memoryTotalBytes })),
        accelerators: hardware.accelerators,
        notes: hardware.notes,
      },
      configuredEngines: {
        studio: true,
        ffmpeg: Boolean(ffmpegBinary),
        blender: Boolean(blenderBinary),
        externalProviders: available.map((provider) => ({ id: provider.id, type: provider.type, operations: provider.operations })),
      },
      decisionRules: [
        "Produto/embalagem/logotipo/texto exatos → composição determinística no Studio; IA apenas para cena/fundo.",
        "Fotorrealismo/edição generativa → provedor com a operação necessária, respeitando budget/authorization e referências visuais.",
        "3D/rotação/iluminação → Blender headless local (instalação sob demanda autorizada).",
        "Vídeo programático/motion → Studio + FFmpeg; vídeo generativo → provedor de vídeo configurado.",
        "Qualidade premium → pipeline de produção com revisão visual real (OCR/determinística/multimodal) e refinamento limitado.",
      ],
    };
  }

  async systemInfo(companyId: string): Promise<JsonObject> {
    const binaries: JsonObject = {};
    const names: BinaryName[] = ["ffmpeg", "ffprobe", "piper", "whisper-cli", "chromium", "blender"];
    const resolved = await Promise.all(names.map(async (name) => ({ name, result: await this.components.resolveBinary(name) })));
    for (const { name, result } of resolved) {
      if (!result) {
        binaries[name] = { available: false };
        continue;
      }
      const version = await probeBinaryVersion(
        result.path,
        name === "chromium" ? ["--version"] : name === "piper" ? ["--help"] : name === "blender" ? ["--version"] : ["-version"],
      );
      binaries[name] = {
        available: true,
        source: result.source,
        componentId: result.componentId ?? null,
        version: version ? version.slice(0, 120) : null,
      };
    }
    let acceleration: string[] = [];
    let ffmpegVersion: string | null = null;
    const ffmpegResult = resolved.find((entry) => entry.name === "ffmpeg")?.result;
    if (ffmpegResult) {
      try {
        const caps = await getFfmpegCapabilities(ffmpegResult.path);
        ffmpegVersion = caps.version;
        acceleration = [...caps.encoders].filter((encoder) =>
          /nvenc|qsv|vaapi|videotoolbox|amf|mediacodec|v4l2m2m/.test(encoder)
          && hardwareEncoderRuntimeAvailable(encoder, process.platform),
        );
        (binaries.ffmpeg as Record<string, unknown>).encoders = {
          h264: [...caps.encoders].filter((e) => /264/.test(e)).slice(0, 10),
          vp9: [...caps.encoders].filter((e) => /vp9|vp8/.test(e)).slice(0, 6),
          av1: [...caps.encoders].filter((e) => /av1/.test(e)).slice(0, 6),
          audio: [...caps.encoders].filter((e) => /aac|mp3|opus|vorbis|pcm_s16le/.test(e)).slice(0, 10),
        };
        (binaries.ffmpeg as Record<string, unknown>).filters = {
          subtitles: caps.filters.has("subtitles"),
          sidechaincompress: caps.filters.has("sidechaincompress"),
          loudnorm: caps.filters.has("loudnorm"),
          zoompan: caps.filters.has("zoompan"),
        };
      } catch (err) {
        (binaries.ffmpeg as Record<string, unknown>).capabilityError = errorMessageOf(err);
      }
    }
    const gpu = await this.detectGpu();
    const components = await this.components.status();
    const config = await this.loadConfig(companyId);
    const hardwareProfile = await detectHardwareProfile(this.env);
    const capabilityReport = buildCapabilityReport({
      hardware: hardwareProfile,
      binaries: binaries as unknown as Record<BinaryName, { available: boolean; source?: string; version?: string | null }>,
      components: components.map((component) => ({ id: component.id, installed: component.installed, platformSupported: component.platformSupported })),
      externalProvidersEnabled: config.externalProvidersEnabled === true,
      configuredProviderTypes: listGatewayProviders(config).map((provider) => provider.type),
      studioRenderer: "skia",
      otio: true,
    });
    const cpus = os.cpus();
    return {
      platform: process.platform,
      arch: process.arch,
      platformKey: this.components.platform ?? resolvePlatformKey(),
      osRelease: os.release(),
      hostname: os.hostname(),
      cpu: {
        model: cpus[0]?.model ?? "unknown",
        cores: cpus.length,
        speedMHz: cpus[0]?.speed ?? null,
      },
      memory: {
        totalBytes: os.totalmem(),
        freeBytes: os.freemem(),
      },
      gpu,
      hardwareAcceleration: {
        availableEncoders: acceleration,
        recommended: "auto",
        strategy: "auto usa aceleração por hardware somente quando o encoder e o dispositivo estão disponíveis, com fallback automático para CPU.",
      },
      ffmpegVersion,
      binaries,
      components: {
        installed: components.filter((c) => c.installed).map((c) => ({ id: c.id, version: c.version, license: c.license })),
        notInstalled: components.filter((c) => !c.installed && c.platformSupported).map((c) => ({
          id: c.id,
          title: c.title,
          kind: c.kind,
          approxBytes: c.approxBytes,
          license: c.license,
          autoInstall: c.autoInstall,
          requiresAuthorization: c.requiresAuthorization,
        })),
        unsupported: components.filter((c) => !c.platformSupported).map((c) => c.id),
      },
      localProviders: localProviderCatalog(),
      externalProviders: listConfiguredProviders(config),
      dataDir: this.layout.root,
      engineVersion: PLUGIN_VERSION,
      bundledFonts: (await import("./fonts.js")).bundledFontCatalog(),
      hardware: hardwareProfile as unknown as JsonObject,
      capabilityReport,
      gatewayProviders: describeGatewayProviders(config) as unknown as JsonObject[],
      studio: {
        renderer: "skia (@napi-rs/canvas)",
        uiPreview: "konva/react-konva (Creative Studio)",
        otio: "OpenTimelineIO JSON Timeline.1 (import/export nativo)",
        videoExport: "FFmpeg (image2pipe + áudio)",
        formats: ["png", "jpeg", "webp", "mp4", "webm", "mov", "otio"],
      },
      blender: {
        available: Boolean(binaries.blender && (binaries.blender as JsonObject).available),
        binary: binaries.blender,
        componentCatalogId: "blender",
      },
      reavideo: await (async () => {
        const runtime = await this.components.resolveReaVideo();
        return {
          installed: Boolean(runtime),
          componentCatalogId: "reavideo",
          platformSupported: Boolean(components.find((component) => component.id === "reavideo")?.platformSupported),
          version: runtime?.version ?? null,
          sourceCommit: runtime?.sourceCommit ?? null,
          pythonPath: runtime?.pythonPath ?? null,
          modelsDir: runtime?.modelsDir ?? null,
          capabilities: [
            "video_decompose", "storyboard_extract", "keyframes", "camera_analysis",
            "audio_stems_onnx", "video_md_package", "video_compare", "reference_memory",
            "provider_gateway_multimodal_optional",
          ],
          note: "Camada de inteligência audiovisual local/opcional; geração/composição/render continuam no Creative Engine (Skia/Konva/Blender/FFmpeg/Provider Gateway).",
        };
      })(),
      comfyuiManaged: {
        installed: components.some((component) => component.id === "comfyui" && component.installed),
        platformSupported: Boolean(components.find((component) => component.id === "comfyui")?.platformSupported),
        componentCatalogId: "comfyui",
        runningUrl: this.managedComfy?.url ?? null,
        note: "ComfyUI gerenciado usa runtime Python isolado criado pelo componente comfyui (uv + commit fixo verificado); modelos/checkpoints são baixados à parte respeitando licenças.",
      },
    };
  }

  private async detectGpu(): Promise<JsonObject> {
    const info: JsonObject = { detected: false, devices: [] as string[], provider: null };
    try {
      if (process.platform === "linux") {
        const devices: string[] = [];
        const drm = await readdir("/sys/class/drm").catch(() => [] as string[]);
        for (const entry of drm) {
          if (!/^card\d+$/.test(entry)) continue;
          const vendor = await readFile(`/sys/class/drm/${entry}/device/vendor`, "utf8").catch(() => "");
          const device = await readFile(`/sys/class/drm/${entry}/device/device`, "utf8").catch(() => "");
          if (vendor || device) devices.push(`${entry}:${vendor.trim()}:${device.trim()}`);
        }
        if (devices.length > 0) {
          info.detected = true;
          info.devices = devices.slice(0, 8);
          info.provider = "linux-drm";
        }
      } else if (process.platform === "darwin") {
        info.devices = [process.arch === "arm64" ? "Apple Silicon GPU (Metal/VideoToolbox)" : "Intel Mac GPU (VideoToolbox)"];
        info.detected = true;
        info.provider = "apple-videotoolbox";
      } else if (process.platform === "win32") {
        info.detected = true;
        info.devices = ["Windows video adapter (NVENC/QSV/AMF quando disponível)"];
        info.provider = "windows-media";
      }
    } catch {
      // best-effort detection
    }
    return info;
  }

  async componentsStatus(): Promise<JsonObject> {
    return {
      platform: this.components.platform,
      components: await this.components.status(),
    };
  }

  async componentsInstall(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const componentId = asString(params.componentId) ?? asString(params.id);
    if (!componentId) throw new CreativeError("component_id_required", "Informe componentId");
    const action = asString(params.action) ?? (params.uninstall === true ? "uninstall" : "install");
    return this.enqueueAndWait(
      "components.install",
      "creative_components_install",
      { componentId, action, authorize: asBool(params.authorize), waitMs: params.waitMs },
      runCtx,
      { timeoutMs: 30 * 60_000 },
    );
  }

  // -------------------------------------------------------------------------
  // Brand & templates
  // -------------------------------------------------------------------------

  async brandGet(companyId: string): Promise<JsonObject> {
    const brand = await getBrandKit(this.db, companyId);
    return { brand, defaults: brand.id.startsWith("default:") };
  }

  async brandSet(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const brand = await setBrandKit(this.db, this.layout, companyId, params);
    return { brand };
  }

  async templatesList(companyId: string): Promise<JsonObject> {
    return listTemplates(this.db, companyId);
  }

  async templatesSave(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const template = await saveTemplate(this.db, companyId, {
      slug: String(params.slug ?? ""),
      name: String(params.name ?? ""),
      kind: String(params.kind ?? "image"),
      description: params.description === undefined || params.description === null ? null : String(params.description),
      spec: asRecord(params.spec),
    });
    return { template };
  }

  private async templateFor(companyId: string, slug: unknown): Promise<TemplateRow | null> {
    const value = asString(slug);
    if (!value) return null;
    const template = await getTemplate(this.db, companyId, value);
    if (!template) {
      throw new CreativeError("template_not_found", `Template não encontrado: ${value}. Use creative_template_list para ver os disponíveis.`);
    }
    return template;
  }

  // -------------------------------------------------------------------------
  // Tool-facing generation methods
  // -------------------------------------------------------------------------

  async generateImage(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("image.generate", "creative_generate_image", params, runCtx);
  }

  async editImageTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("image.edit", "creative_edit_image", params, runCtx);
  }

  async generateCarousel(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("carousel.generate", "creative_generate_carousel", params, runCtx);
  }

  async composeVideoTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("video.compose", "creative_compose_video", params, runCtx);
  }

  async motionGraphics(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("video.motion", "creative_generate_motion_graphics", params, runCtx);
  }

  async voiceover(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("audio.voiceover", "creative_generate_voiceover", params, runCtx);
  }

  async transcribe(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("audio.transcribe", "creative_transcribe_audio", params, runCtx);
  }

  async mixAudioTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("audio.mix", "creative_mix_audio", params, runCtx);
  }

  async createDocumentTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("document.create", "creative_create_document", params, runCtx);
  }

  async createPresentationTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("presentation.create", "creative_create_presentation", params, runCtx);
  }

  async renderTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("render.document", "creative_render", params, runCtx);
  }

  async convertFileTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("file.convert", "creative_convert_file", params, runCtx);
  }

  async generateSubtitlesTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    let cues: SubtitleCue[];
    if (params.cues) {
      cues = normalizeCues(asArray(params.cues).map((cue) => asRecord(cue)).map((cue) => ({
        start: Number(cue.start),
        end: Number(cue.end),
        text: String(cue.text ?? ""),
      })));
    } else if (typeof params.srt === "string") {
      cues = parseSrt(params.srt);
    } else if (typeof params.script === "string") {
      cues = estimateCuesFromScript(params.script, {
        durationSeconds: asNumber(params.durationSeconds),
        charsPerSecond: asNumber(params.charsPerSecond),
        maxCharsPerCue: asNumber(params.maxCharsPerCue),
      });
    } else {
      throw new CreativeError("subtitle_input_required", "Informe script, cues ou srt para gerar legendas");
    }
    const formats = asArray(params.formats).length > 0
      ? asArray(params.formats).map((f) => String(f).toLowerCase())
      : ["srt", "vtt"];
    for (const format of formats) {
      if (!["srt", "vtt"].includes(format)) {
        throw new CreativeError("unsupported_subtitle_format", `Formato de legenda não suportado: ${format}. Use srt ou vtt.`);
      }
    }
    const workDir = path.join(this.layout.tmp, `subtitles-${newId().slice(0, 8)}`);
    await ensureLayout(this.layout);
    await import("node:fs/promises").then((fs) => fs.mkdir(workDir, { recursive: true }));
    const base = sanitizeFilename(asString(params.filename) || `subtitles-${Date.now()}`, "subtitles").replace(/\.(srt|vtt)$/i, "");
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const context = {
      companyId: runCtx.companyId,
      issueId,
      jobId: null,
      runId: runCtx.runId ?? null,
      agentId: runCtx.agentId ?? null,
    };
    const artifacts: JsonObject[] = [];
    for (const format of formats) {
      const filename = `${base}.${format}`;
      const filePath = path.join(workDir, filename);
      const content = format === "srt" ? formatSrt(cues) : formatVtt(cues);
      await writeFile(filePath, content, "utf8");
      const artifact = await this.artifacts.registerFile({
        sourcePath: filePath,
        filename,
        contentType: "text/plain",
        context,
        metadata: {
          kind: format,
          cueCount: cues.length,
          durationSeconds: cues[cues.length - 1]?.end ?? null,
          tool: "creative_generate_subtitles",
        },
      });
      artifacts.push(artifactSummary(artifact));
    }
    return {
      cueCount: cues.length,
      cues,
      artifacts,
    };
  }

  async validateArtifactTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source (attachmentId, artifactId, filePath ou dataBase64)");
    const workDir = path.join(this.layout.tmp, `validate-${newId().slice(0, 8)}`);
    await import("node:fs/promises").then((fs) => fs.mkdir(workDir, { recursive: true }));
    const resolved = await resolveSource(
      source,
      { db: this.db, host: this.host, layout: this.layout, env: this.env },
      { companyId: runCtx.companyId, workDir },
    );
    const brand = await getBrandKit(this.db, runCtx.companyId);
    const expected = asRecord(params.expected) as ValidationExpected;
    const report = await validateArtifactModule({
      sourcePath: resolved.filePath,
      filename: resolved.filename,
      contentType: resolved.contentType,
      brand,
      expected,
      components: this.components,
      workDir,
    });
    const suggestions = report.checks
      .filter((check) => check.status === "fail" || check.status === "warn")
      .map((check) => `${check.id} (${check.status}): ${check.message}`);
    if (resolved.artifactId) {
      const artifact = await this.db.getArtifact(resolved.artifactId);
      if (artifact && artifact.companyId === runCtx.companyId) {
        await this.db.updateArtifact(artifact.id, {
          metadata: {
            ...artifact.metadata,
            validation: {
              passed: report.passed,
              score: report.score,
              kind: report.kind,
              checkedAt: nowIso(),
              failCount: report.checks.filter((c) => c.status === "fail").length,
              warnCount: report.checks.filter((c) => c.status === "warn").length,
            },
          },
          updatedAt: nowIso(),
        });
      }
    }
    return {
      passed: report.passed,
      score: report.score,
      kind: report.kind,
      checks: report.checks,
      suggestions,
      metadata: report.metadata,
      source: {
        filename: resolved.filename,
        contentType: resolved.contentType,
        byteSize: resolved.byteSize,
        sha256: resolved.sha256,
        artifactId: resolved.artifactId ?? null,
        attachmentId: resolved.attachmentId ?? null,
      },
    } as unknown as JsonObject;
  }

  // -------------------------------------------------------------------------
  // Creative Engine 2.0: art direction, scene graph, media assets, visual QA, timeline
  // -------------------------------------------------------------------------

  async artDirectionTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const brand = await getBrandKit(this.db, companyId);
    const briefInput = params.brief !== undefined ? this.briefFromParams(params) : this.briefFromParams(params);
    const brief = normalizeBrief({
      ...briefInput,
      segment: asString(params.segment) ?? asString(briefInput.segment),
      format: asString(params.format) ?? asString(briefInput.format),
      channel: asString(params.channel) ?? asString(briefInput.channel),
    });
    const plan = buildArtDirection({
      companyId,
      brand,
      brief,
      segment: asString(params.segment),
      format: asString(params.format) ?? brief.format,
      seed: (params.seed as string | number | undefined) ?? undefined,
      createdAt: nowIso(),
    });
    const shouldSave = params.save !== false;
    let row: ArtDirectionRow | null = null;
    if (shouldSave) {
      row = await this.persistArtDirectionRow(companyId, issueId, plan, asString(params.name));
    }
    const storedPlan = row ? normalizeArtDirectionPlan(row.plan) : plan;
    return {
      artDirectionId: storedPlan.id ?? null,
      saved: Boolean(row),
      issueId,
      plan: storedPlan as unknown as JsonObject,
      summary: artDirectionSummary(storedPlan),
      rubricHint: "Próximo passo: gerar assets com creative_generate_asset (ou procedural local) e compor no Scene Graph Engine com creative_scene_save + creative_scene_render + creative_visual_review.",
    };
  }

  async artDirectionGetTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const id = asString(params.artDirectionId) ?? asString(params.id);
    if (id) {
      const row = await this.loadArtDirectionRow(companyId, id);
      const plan = normalizeArtDirectionPlan(row.plan);
      return { found: true, artDirection: row, plan, summary: artDirectionSummary(plan) };
    }
    const issueId = asString(params.issueId) ?? null;
    const rows = await this.db.listArtDirections({ companyId, issueId, limit: asNumber(params.limit) ?? 1 });
    if (rows.length === 0) return { found: false, artDirection: null };
    const row = rows[0]!;
    const plan = normalizeArtDirectionPlan(row.plan);
    return { found: true, artDirection: row, plan, summary: artDirectionSummary(plan) };
  }

  private async loadSceneRow(companyId: string, sceneId: string) {
    const row = await this.db.getScene(sceneId);
    if (!row || row.companyId !== companyId) {
      throw new CreativeError("scene_not_found", `Cena não encontrada: ${sceneId}`);
    }
    return row;
  }

  private dimensionsForParams(params: Record<string, unknown>, fallback?: { width: number; height: number }): { width: number; height: number } {
    const aspect = asString(params.aspect);
    if (aspect) {
      const preset = SCENE_ASPECT_PRESETS[aspect];
      if (preset) return { width: asNumber(params.width) ?? preset.width, height: asNumber(params.height) ?? preset.height };
      const match = /^(\d+(?:\.\d+)?)\s*[:x]\s*(\d+(?:\.\d+)?)$/.exec(aspect);
      if (match) {
        const ratio = Number(match[1]) / Number(match[2]);
        const width = asNumber(params.width) ?? (ratio >= 1 ? 1200 : 1080);
        return { width, height: asNumber(params.height) ?? Math.round(width / ratio) };
      }
    }
    return {
      width: asNumber(params.width) ?? fallback?.width ?? 1080,
      height: asNumber(params.height) ?? fallback?.height ?? 1080,
    };
  }

  private starterContentFromParams(params: Record<string, unknown>): Record<string, unknown> {
    const content = asRecord(params.content ?? params.fields ?? params);
    const pick = (key: string): unknown => content[key] !== undefined ? content[key] : params[key];
    return {
      title: pick("title"),
      subtitle: pick("subtitle"),
      body: pick("body"),
      eyebrow: pick("eyebrow"),
      badge: pick("badge"),
      cta: pick("cta"),
      footer: pick("footer"),
      backgroundImage: pick("backgroundImage") ?? pick("background"),
      slideIndex: pick("slideIndex"),
      slideTotal: pick("slideTotal"),
    };
  }

  async sceneSaveTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const existing = asString(params.sceneId) ? await this.loadSceneRow(companyId, asString(params.sceneId)!) : null;
    const rawScene = params.scene ?? params.document;
    const sceneInput = rawScene && typeof rawScene === "object" && !Array.isArray(rawScene) ? rawScene as Record<string, unknown> : null;
    const artDirectionId = asString(params.artDirectionId) ?? existing?.artDirectionId ?? (sceneInput && asString(sceneInput.artDirectionId)) ?? null;
    const brief = this.briefFromParams(params);
    let brand = await getBrandKit(this.db, companyId);
    let plan: ArtDirectionPlan | null = null;
    let planRow: ArtDirectionRow | null = null;
    if (artDirectionId) {
      const resolved = await this.resolvePlanFor(companyId, { artDirectionId, issueId });
      plan = resolved.plan; brand = resolved.brand; planRow = resolved.row;
    } else if (sceneInput && asRecord(asRecord(sceneInput.theme).artDirection).schema === "squadia.art-direction.v1") {
      plan = normalizeArtDirectionPlan(asRecord(sceneInput.theme).artDirection);
    } else {
      const content = this.starterContentFromParams(params);
      const fallbackFormat = asString(params.format) ?? asString(brief.format);
      const resolved = await this.resolvePlanFor(companyId, {
        brief: { ...brief, objective: brief.objective ?? content.title, product: brief.product, offer: brief.offer ?? content.subtitle, headline: brief.headline ?? content.title, format: fallbackFormat, segment: asString(params.segment) ?? brief.segment },
        issueId,
        persist: true,
      });
      plan = resolved.plan; brand = resolved.brand; planRow = resolved.row;
    }
    const theme = themeFromBrand(brand, plan);
    const workDir = path.join(this.layout.tmp, `scene-save-${newId().slice(0, 8)}`);
    await (await import("node:fs/promises")).mkdir(workDir, { recursive: true });
    const notes: string[] = [];
    let sceneDoc: SceneDocument;
    if (sceneInput) {
      sceneDoc = normalizeScene(sceneInput, theme);
      if (!sceneDoc.theme) sceneDoc.theme = theme;
      if (plan?.id && !sceneDoc.artDirectionId) sceneDoc.artDirectionId = plan.id;
    } else {
      if (!plan) throw new CreativeError("scene_input_required", "Informe scene (layers estruturadas) ou content (title/subtitle/body/cta/backgroundImage) para gerar uma cena a partir da direção de arte.");
      const dims = this.dimensionsForParams(params, existing ? { width: existing.width, height: existing.height } : this.dimensionsForParams({ format: plan.brief.format }));
      const content = this.starterContentFromParams(params);
      const built = await buildStarterScene({
        plan,
        brand,
        width: dims.width,
        height: dims.height,
        name: asString(params.name) ?? existing?.name,
        content: {
          title: asString(content.title),
          subtitle: asString(content.subtitle),
          body: asString(content.body),
          eyebrow: asString(content.eyebrow),
          badge: asString(content.badge),
          cta: asString(content.cta),
          footer: asString(content.footer),
          slideIndex: asNumber(content.slideIndex),
          slideTotal: asNumber(content.slideTotal),
          backgroundImage: pickSourceInput(content.backgroundImage) ? (content.backgroundImage as SceneImageSource | string) : (asString(content.backgroundImage) as string | undefined),
        },
      });
      sceneDoc = built.scene;
      notes.push(...built.notes);
    }
    const requestedDims = (asString(params.aspect) || asNumber(params.width) || asNumber(params.height))
      ? this.dimensionsForParams(params, { width: sceneDoc.width, height: sceneDoc.height })
      : null;
    if (requestedDims && (requestedDims.width !== sceneDoc.width || requestedDims.height !== sceneDoc.height)) {
      const adapted = adaptSceneToFormat(sceneDoc, requestedDims, { theme });
      sceneDoc = adapted.scene;
      notes.push(...adapted.adaptation.notes);
    }
    if (asString(params.name)) sceneDoc.name = asString(params.name);
    const name = asString(params.name) ?? existing?.name ?? sceneDoc.name ?? plan?.name ?? "Cena";
    const sceneKey = existing?.sceneKey ?? slugFromFilename(asString(params.sceneKey) || name || "scene");
    const version = await this.db.nextSceneVersion(companyId, sceneKey);
    const resolver = this.sceneImageResolver(companyId, workDir);
    const prep = await prepareScene(sceneDoc, { theme: sceneDoc.theme ?? theme, resolveImage: resolver });
    sceneDoc = prep.scene;
    const rowId = newId();
    const row = {
      id: rowId,
      companyId,
      issueId: issueId ?? existing?.issueId ?? null,
      artDirectionId: planRow?.id ?? plan?.id ?? null,
      sceneKey,
      version,
      parentSceneId: existing?.id ?? null,
      name,
      kind: "image" as const,
      width: sceneDoc.width,
      height: sceneDoc.height,
      scene: sceneDoc as unknown as JsonObject,
      layoutAudit: auditSceneToJson(prep.audit),
      createdAt: nowIso(),
    };
    await this.db.insertScene(row);
    this.logger.info("Cena salva", { sceneId: rowId, sceneKey, version, layoutOk: prep.audit.ok, issues: prep.audit.issues.length });
    return {
      sceneId: rowId,
      sceneKey,
      version,
      previousSceneId: existing?.id ?? null,
      name,
      width: sceneDoc.width,
      height: sceneDoc.height,
      artDirectionId: row.artDirectionId,
      layoutOk: prep.audit.ok,
      layoutAudit: auditSceneToJson(prep.audit),
      textContent: sceneTextContent(sceneDoc),
      notes,
      scene: sceneDoc as unknown as JsonObject,
    };
  }

  async sceneGetTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const sceneId = asString(params.sceneId) ?? asString(params.id);
    let row;
    if (sceneId) row = await this.loadSceneRow(companyId, sceneId);
    else {
      const rows = await this.db.listScenes({ companyId, issueId: asString(params.issueId) ?? undefined, sceneKey: asString(params.sceneKey), limit: 1 });
      if (rows.length === 0) return { found: false, scene: null };
      row = rows[0]!;
    }
    return {
      found: true,
      sceneId: row.id,
      sceneKey: row.sceneKey,
      version: row.version,
      parentSceneId: row.parentSceneId,
      name: row.name,
      kind: row.kind,
      width: row.width,
      height: row.height,
      artDirectionId: row.artDirectionId,
      issueId: row.issueId,
      createdAt: row.createdAt,
      layoutAudit: row.layoutAudit,
      scene: row.scene,
    };
  }

  async sceneListTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const rows = await this.db.listScenes({
      companyId: runCtx.companyId,
      issueId: asString(params.issueId) ?? undefined,
      sceneKey: asString(params.sceneKey),
      kind: asString(params.kind),
      limit: asNumber(params.limit) ?? 30,
    });
    return {
      scenes: rows.map((row) => ({
        sceneId: row.id,
        sceneKey: row.sceneKey,
        version: row.version,
        parentSceneId: row.parentSceneId,
        name: row.name,
        kind: row.kind,
        width: row.width,
        height: row.height,
        artDirectionId: row.artDirectionId,
        issueId: row.issueId,
        layoutOk: row.layoutAudit ? row.layoutAudit.ok : null,
        createdAt: row.createdAt,
      })),
    };
  }

  async sceneAdaptTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const sceneId = asString(params.sceneId) ?? asString(params.id);
    if (!sceneId) throw new CreativeError("scene_id_required", "Informe sceneId para adaptar a cena");
    const row = await this.loadSceneRow(companyId, sceneId);
    const brand = await getBrandKit(this.db, companyId);
    let plan: ArtDirectionPlan | null = null;
    if (row.artDirectionId) {
      const resolved = await this.resolvePlanFor(companyId, { artDirectionId: row.artDirectionId });
      plan = resolved.plan;
    }
    const scene = normalizeScene(row.scene, themeFromBrand(brand, plan));
    if (asString(params.aspect) && asNumber(params.width) === undefined && asNumber(params.height) === undefined) {
      const preset = SCENE_ASPECT_PRESETS[asString(params.aspect)!];
      if (!preset) {
        const match = /^(\d+(?:\.\d+)?)\s*[:x]\s*(\d+(?:\.\d+)?)$/.exec(asString(params.aspect)!);
        if (!match) throw new CreativeError("invalid_aspect", `aspect inválido: ${asString(params.aspect)}. Use 1:1, 4:5, 9:16, 16:9, 1.91:1, 3:4 ou W:H.`);
      }
    }
    const target = asString(params.aspect) && SCENE_ASPECT_PRESETS[asString(params.aspect)!]
      ? { aspect: asString(params.aspect)! }
      : this.dimensionsForParams(params, { width: scene.width, height: scene.height });
    const adapted = adaptSceneToFormat(scene, target, { theme: scene.theme ?? themeFromBrand(brand, plan) });
    const workDir = path.join(this.layout.tmp, `scene-adapt-${newId().slice(0, 8)}`);
    await (await import("node:fs/promises")).mkdir(workDir, { recursive: true });
    const prep = await prepareScene(adapted.scene, { theme: adapted.scene.theme ?? themeFromBrand(brand, plan), resolveImage: this.sceneImageResolver(companyId, workDir) });
    const version = await this.db.nextSceneVersion(companyId, row.sceneKey);
    const rowId = newId();
    const newRow = {
      id: rowId,
      companyId,
      issueId: row.issueId,
      artDirectionId: row.artDirectionId,
      sceneKey: row.sceneKey,
      version,
      parentSceneId: row.id,
      name: `${row.name} — ${asString(params.aspect) ?? `${adapted.scene.width}×${adapted.scene.height}`}`,
      kind: "image" as const,
      width: adapted.scene.width,
      height: adapted.scene.height,
      scene: adapted.scene as unknown as JsonObject,
      layoutAudit: auditSceneToJson(prep.audit),
      createdAt: nowIso(),
    };
    await this.db.insertScene(newRow);
    return {
      sceneId: rowId,
      sceneKey: row.sceneKey,
      version,
      previousSceneId: row.id,
      width: adapted.scene.width,
      height: adapted.scene.height,
      adaptation: adapted.adaptation as unknown as JsonObject,
      layoutOk: prep.audit.ok,
      layoutAudit: auditSceneToJson(prep.audit),
      scene: adapted.scene as unknown as JsonObject,
    };
  }

  async sceneRenderTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("scene.render", "creative_scene_render", params, runCtx, { timeoutMs: 6 * 60_000 });
  }

  async generateAssetTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("asset.generate", "creative_generate_asset", params, runCtx, { timeoutMs: 8 * 60_000 });
  }

  async editAssetTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("asset.edit", "creative_edit_asset", params, runCtx, { timeoutMs: 8 * 60_000 });
  }

  async visualReviewTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("visual.review", "creative_visual_review", params, runCtx, { timeoutMs: 5 * 60_000 });
  }

  async videoStoryboardTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const brief = this.briefFromParams(params);
    const { plan, brand, row: planRow } = await this.resolvePlanFor(companyId, {
      artDirectionId: asString(params.artDirectionId),
      brief,
      segment: asString(params.segment),
      issueId,
      persist: true,
    });
    const dims = this.dimensionsForParams(params, plan.brief.format ? this.dimensionsFromFormat(plan.brief.format) : { width: 1080, height: 1920 });
    const storyboard = buildStoryboard({
      brand,
      plan,
      name: asString(params.name) ?? asString(params.title),
      width: dims.width,
      height: dims.height,
      fps: asNumber(params.fps) ?? 30,
      title: asString(params.title),
      subtitle: asString(params.subtitle),
      cta: asString(params.cta),
      eyebrow: asString(params.eyebrow),
      script: asString(params.script),
      narrationScript: asString(params.narrationScript),
      scenes: asArray(params.scenes),
      subtitles: params.subtitles !== false,
      voiceVolume: asNumber(params.voiceVolume),
      musicVolume: asNumber(params.musicVolume),
      artDirectionId: plan.id,
    });
    let storyboardId: string | null = null;
    let version: number | null = null;
    let sceneKey: string | null = null;
    if (params.save !== false) {
      sceneKey = slugFromFilename(asString(params.sceneKey) || storyboard.name || "storyboard");
      version = await this.db.nextSceneVersion(companyId, sceneKey);
      storyboardId = newId();
      await this.db.insertScene({
        id: storyboardId,
        companyId,
        issueId,
        artDirectionId: planRow?.id ?? plan.id ?? null,
        sceneKey,
        version,
        parentSceneId: null,
        name: storyboard.name,
        kind: "timeline",
        width: storyboard.width,
        height: storyboard.height,
        scene: storyboard as unknown as JsonObject,
        layoutAudit: null,
        createdAt: nowIso(),
      });
    }
    return {
      storyboardId,
      storyboardKey: sceneKey,
      version,
      artDirectionId: plan.id ?? null,
      storyboard: storyboard as unknown as JsonObject,
      summary: storyboardSummary(storyboard),
      nextStep: "Gere a narração (creative_generate_voiceover) se necessário e renderize com creative_render_video_timeline informando storyboardId.",
    };
  }

  private dimensionsFromFormat(format: string | null | undefined): { width: number; height: number } {
    const raw = String(format ?? "").trim().toLowerCase();
    const mapping: Record<string, [number, number]> = {
      "1:1": [1080, 1080], square: [1080, 1080], quadrado: [1080, 1080],
      "4:5": [1080, 1350], feed: [1080, 1350],
      "9:16": [1080, 1920], story: [1080, 1920], stories: [1080, 1920], reel: [1080, 1920], reels: [1080, 1920], vertical: [1080, 1920],
      "16:9": [1920, 1080], youtube: [1920, 1080], landscape: [1920, 1080], horizontal: [1920, 1080],
      "1.91:1": [1200, 628], banner: [1200, 628],
    };
    if (mapping[raw]) return { width: mapping[raw]![0], height: mapping[raw]![1] };
    const custom = SCENE_ASPECT_PRESETS[raw];
    return custom ? { width: custom.width, height: custom.height } : { width: 1080, height: 1920 };
  }

  async renderVideoTimelineTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    return this.enqueueAndWait("video.timeline", "creative_render_video_timeline", params, runCtx, { timeoutMs: 20 * 60_000 });
  }

  async registerArtifactTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source (attachmentId, artifactId, filePath ou dataBase64)");
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    if (source.artifactId && !source.attachmentId && !source.filePath && !source.dataBase64) {
      const existing = await this.db.getArtifact(source.artifactId);
      if (!existing || existing.companyId !== runCtx.companyId) {
        throw new CreativeError("artifact_not_found", `Artefato não encontrado: ${source.artifactId}`);
      }
      const targetIssueId = issueId ?? existing.issueId;
      let attachmentId = existing.attachmentId;
      let workProductId = existing.workProductId;
      let delivery: ArtifactWithDelivery["delivery"];
      if (targetIssueId && !attachmentId) {
        try {
          const uploaded = await this.host.uploadAttachment({
            companyId: runCtx.companyId,
            issueId: targetIssueId,
            originalFilename: existing.filename,
            contentType: existing.contentType,
            filePath: existing.filePath,
            createdByAgentId: runCtx.agentId ?? null,
            createdByRunId: runCtx.runId ?? null,
          });
          attachmentId = uploaded.attachmentId;
          workProductId = uploaded.artifactWorkProductId;
          await this.db.updateArtifact(existing.id, {
            attachmentId,
            workProductId,
            issueId: targetIssueId,
            updatedAt: nowIso(),
          });
          delivery = { attached: true, attachmentStatus: "attached", attachmentError: null };
        } catch (err) {
          delivery = { attached: false, attachmentStatus: "failed", attachmentError: errorMessageOf(err) };
        }
      } else {
        delivery = attachmentId
          ? { attached: true, attachmentStatus: "attached", attachmentError: null }
          : { attached: false, attachmentStatus: "skipped_no_issue", attachmentError: null };
      }
      const merged: ArtifactWithDelivery = {
        ...existing,
        issueId: targetIssueId,
        attachmentId,
        workProductId,
        delivery,
      };
      return { artifact: artifactSummary(merged), artifacts: [artifactSummary(merged)] };
    }
    const workDir = path.join(this.layout.tmp, `register-${newId().slice(0, 8)}`);
    await import("node:fs/promises").then((fs) => fs.mkdir(workDir, { recursive: true }));
    const resolved = await resolveSource(
      source,
      { db: this.db, host: this.host, layout: this.layout, env: this.env },
      { companyId: runCtx.companyId, workDir },
    );
    const filename = sanitizeFilename(asString(params.filename) || resolved.filename, "artifact");
    const artifact = await this.artifacts.registerFile({
      sourcePath: resolved.filePath,
      filename,
      contentType: asString(params.contentType) || (filename.endsWith(".svg") ? "image/svg+xml" : resolved.contentType),
      context: {
        companyId: runCtx.companyId,
        issueId,
        jobId: null,
        runId: runCtx.runId ?? null,
        agentId: runCtx.agentId ?? null,
      },
      slug: asString(params.slug),
      attach: params.attach !== false,
      reviewState: (asString(params.reviewState) as ArtifactRow["reviewState"]) ?? "unreviewed",
      metadata: {
        ...asRecord(params.metadata),
        sourceKind: resolved.source,
        sourceSha256: resolved.sha256,
        tool: "creative_register_artifact",
      },
    });
    return { artifact: artifactSummary(artifact), artifacts: [artifactSummary(artifact)] };
  }

  async requestApprovalTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const prompt = asString(params.prompt);
    if (!prompt) throw new CreativeError("prompt_required", "Informe prompt para a solicitação de aprovação");
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    if (!issueId) {
      throw new CreativeError("issue_required", "Não foi possível determinar a issue atual; informe issueId explicitamente");
    }
    if (!this.host.requestConfirmation) {
      throw new CreativeError("approval_unsupported", "Host não expõe issue.interactions.create para solicitações de aprovação");
    }
    const artifactIds = asArray(params.artifactIds).map((id) => String(id)).filter(Boolean);
    const artifacts: ArtifactRow[] = [];
    for (const id of artifactIds) {
      const row = await this.db.getArtifact(id);
      if (row && row.companyId === runCtx.companyId) artifacts.push(row);
    }
    const lines: string[] = [];
    if (artifacts.length > 0) {
      lines.push("### Artefatos para aprovação");
      for (const artifact of artifacts) {
        const validation = asRecord(asRecord(artifact.metadata).validation);
        const validationText = validation.passed !== undefined ? ` — validação: ${validation.passed ? "aprovada" : "com alertas"} (${validation.score ?? "-"})` : "";
        lines.push(`- **${artifact.filename}** v${artifact.version} (${artifact.contentType}, ${artifact.byteSize} bytes)${artifact.attachmentId ? ` · anexo \`${artifact.attachmentId}\`` : ""}${validationText}`);
      }
    }
    const details = [lines.join("\n"), asString(params.detailsMarkdown) ?? ""].filter(Boolean).join("\n\n");
    const interaction = await this.host.requestConfirmation(
      issueId,
      {
        title: asString(params.title) ?? "Aprovação de artefato",
        summary: prompt.slice(0, 300),
        payload: {
          version: 1,
          prompt,
          acceptLabel: asString(params.acceptLabel) ?? "Aprovar",
          rejectLabel: asString(params.rejectLabel) ?? "Solicitar ajustes",
          detailsMarkdown: details.slice(0, 19_000) || null,
          allowDeclineReason: true,
        },
        continuationPolicy: "wake_assignee",
      },
      runCtx.companyId,
      { authorAgentId: runCtx.agentId },
    );
    for (const artifact of artifacts) {
      await this.db.updateArtifact(artifact.id, {
        reviewState: "pending_approval",
        metadata: { ...artifact.metadata, approvalInteractionId: interaction.id },
        updatedAt: nowIso(),
      });
    }
    return {
      interactionId: interaction.id,
      issueId,
      artifactIds: artifacts.map((a) => a.id),
      status: "pending",
      message: "Solicitação de aprovação criada na issue; o usuário pode aprovar ou solicitar ajustes.",
    };
  }

  async listArtifacts(companyId: string, params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = asString(params.issueId) ?? (params.issueId === null ? null : await this.resolveIssueId(undefined, runCtx));
    const ids = asArray(params.artifactIds).map((id) => String(id)).filter(Boolean);
    const rows = await this.db.listArtifacts({
      companyId,
      issueId: issueId ?? undefined,
      ids: ids.length > 0 ? ids : undefined,
      limit: asNumber(params.limit) ?? 50,
    });
    return { artifacts: rows.map((row) => artifactSummary(row)) };
  }

  // -------------------------------------------------------------------------
  // Executors (persistent queue)
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Executors: Studio, Provider Gateway, Blender, Production Pipeline (fb28)
  // -------------------------------------------------------------------------

  private studioSourceResolverFor(companyId: string, workDir: string, signal?: AbortSignal): StudioAssetResolver {
    return async (source, context) => {
      const mediaType = source.mediaType ?? context.mediaType;
      if (mediaType === "audio") {
        return this.assets.resolveSource(companyId, source);
      }
      const resolved = await this.assets.resolveSource(companyId, source);
      if (!resolved) return null;
      if (mediaType === "video") {
        if (signal?.aborted) throw new CreativeError("job_canceled", "Renderização cancelada");
        const ffmpeg = await this.components.ensureBinary("ffmpeg", { signal });
        const ext = path.extname(source.filename ?? "") || ".mp4";
        const sourcePath = path.join(workDir, `video-src-${sha256Hex(resolved.bytes).slice(0, 10)}${ext}`);
        await writeFile(sourcePath, resolved.bytes);
        const frame = await runProcessBuffer(
          ffmpeg.path,
          ["-ss", String(Math.max(0, context.timeMs / 1000)), "-i", sourcePath, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"],
          { cwd: workDir, timeoutMs: 30_000, signal, maxOutputBytes: 30 * 1024 * 1024 },
        );
        if (frame.exitCode !== 0 || frame.stdout.length === 0) {
          throw new CreativeError("video_frame_extract_failed", `Não foi possível extrair frame do vídeo para a camada ${context.layerId}: ${frame.stderr.slice(0, 200)}`, { layerId: context.layerId, timeMs: context.timeMs });
        }
        return { bytes: frame.stdout, contentType: "image/png", sha256: sha256Hex(frame.stdout) };
      }
      return { bytes: resolved.bytes, contentType: resolved.contentType, sha256: resolved.sha256 };
    };
  }

  private async execStudioRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const row = await this.loadStudioProject(companyId, params);
    const doc = normalizeStudioDocument(row.document);
    const summary = studioDocumentSummary(doc);
    const resolver = this.studioSourceResolverFor(companyId, workDir, ctx.signal);
    const exportVideo = params.exportVideo === true || asString(params.output) === "video" || ["mp4", "webm", "mov"].includes((asString(params.format) ?? "").toLowerCase());
    const saveToLibrary = params.saveToLibrary !== false;

    if (exportVideo) {
      const mediaFormat = (asString(params.mediaFormat) ?? (["mp4", "webm", "mov"].includes((asString(params.format) ?? "").toLowerCase()) ? asString(params.format)! : "mp4")).toLowerCase() as "mp4" | "webm" | "mov";
      const ext = mediaFormat;
      const filename = sanitizeFilename(
        asString(params.filename) || `${slugFromFilename(row.name)}.${ext}`,
        "studio-video",
        `.${ext}`,
      );
      const outputPath = path.join(workDir, filename);
      await ctx.report(5, "Exportando vídeo do Creative Studio");
      const result = await renderStudioVideo(doc, {
        resolver,
        components: this.components,
        workDir,
        outputPath,
        format: mediaFormat,
        fps: asNumber(params.fps),
        durationMs: asNumber(params.durationMs),
        crf: asNumber(params.crf),
        preset: asString(params.preset),
        signal: ctx.signal,
        onProgress: (progress, label) => ctx.report(Math.max(5, Math.min(94, progress)), label),
      });
      await ctx.report(95, "Registrando vídeo");
      const artifact = await this.artifacts.registerFile({
        sourcePath: result.outputPath,
        filename,
        contentType: result.contentType,
        context: this.artifactContext(job),
        slug: asString(params.slug),
        metadata: {
          tool: TOOLS.studioRender,
          studio: true,
          studioProjectId: row.id,
          projectVersion: row.version,
          projectName: row.name,
          kind: doc.kind,
          width: result.width,
          height: result.height,
          fps: result.fps,
          durationMs: result.durationMs,
          frames: result.frames,
          audioMuxed: result.audioMuxed,
          missingAssets: result.missingAssets,
          missingFonts: result.missingFonts,
          documentSummary: summary,
        },
      });
      let asset: JsonObject | null = null;
      if (saveToLibrary) {
        try {
          const saved = await this.assets.save({
            companyId,
            clientId: row.clientId,
            campaignId: row.campaignId,
            kind: "video",
            name: `${row.name} (vídeo)`,
            description: `Exportação do projeto de estúdio ${row.id} v${row.version}`,
            tags: ["studio", "video", doc.kind],
            bytes: await readFile(result.outputPath),
            filename,
            contentType: result.contentType,
            provenance: { source: "studio", tool: TOOLS.studioRender, studioProjectId: row.id, projectVersion: row.version, fps: result.fps, frames: result.frames, runId: job.runId, agentId: job.agentId },
            license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Fontes OFL embarcadas; ativos de terceiros mantêm suas licenças." },
            metadata: { studioProjectId: row.id, width: result.width, height: result.height, fps: result.fps, durationMs: result.durationMs },
            status: "draft",
            approved: false,
            createdBy: job.agentId ?? null,
          });
          asset = this.assetPayload(saved);
        } catch (err) {
          this.logger.warn(`Falha ao salvar vídeo do Studio na biblioteca: ${errorMessageOf(err)}`);
        }
      }
      await ctx.report(99, "Concluído");
      return {
        artifact: artifactSummary(artifact),
        artifacts: [artifactSummary(artifact)],
        asset,
        studioProjectId: row.id,
        projectVersion: row.version,
        width: result.width,
        height: result.height,
        fps: result.fps,
        durationMs: result.durationMs,
        frames: result.frames,
        format: mediaFormat,
        contentType: result.contentType,
        audioMuxed: result.audioMuxed,
        missingAssets: result.missingAssets,
        missingFonts: result.missingFonts,
        summary,
      };
    }

    const requestedFormat = (asString(params.format) ?? "png").toLowerCase();
    const format = (["png", "jpeg", "webp"].includes(requestedFormat) ? requestedFormat : "png") as "png" | "jpeg" | "webp";
    const quality = asNumber(params.quality);
    const scale = asNumber(params.scale);
    const widthOpt = asNumber(params.width);
    const heightOpt = asNumber(params.height);
    const timeMs = Math.max(0, Math.min(doc.durationMs, asNumber(params.timeMs) ?? 0));
    await ctx.report(10, "Renderizando frame com Skia");
    const rendered = await renderStudioFrame(doc, {
      timeMs,
      resolver,
      format,
      quality,
      scale,
      width: widthOpt,
      height: heightOpt,
      transparent: params.transparent === true,
      signal: ctx.signal,
    });
    const ext = format === "jpeg" ? "jpg" : format;
    const filename = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(row.name)}-${Math.round(timeMs)}ms.${ext}`,
      "studio-render",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, rendered.buffer);
    await ctx.report(85, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType: rendered.contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        tool: TOOLS.studioRender,
        studio: true,
        studioProjectId: row.id,
        projectVersion: row.version,
        projectName: row.name,
        kind: doc.kind,
        timeMs,
        width: rendered.width,
        height: rendered.height,
        format,
        layersRendered: rendered.layersRendered,
        missingAssets: rendered.missingAssets,
        missingFonts: rendered.missingFonts,
        documentSummary: summary,
      },
    });
    let asset: JsonObject | null = null;
    if (saveToLibrary) {
      try {
        const saved = await this.assets.save({
          companyId,
          clientId: row.clientId,
          campaignId: row.campaignId,
          kind: "image",
          name: `${row.name} (render ${Math.round(timeMs)}ms)`,
          description: `Render do projeto de estúdio ${row.id} v${row.version}`,
          tags: ["studio", doc.kind],
          bytes: rendered.buffer,
          filename,
          contentType: rendered.contentType,
          metadata: { studioProjectId: row.id, timeMs, width: rendered.width, height: rendered.height, format },
          provenance: { source: "studio", tool: TOOLS.studioRender, studioProjectId: row.id, projectVersion: row.version, timeMs, runId: job.runId, agentId: job.agentId, layerSummary: summary },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Fontes OFL embarcadas; ativos de terceiros mantêm suas licenças." },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
        });
        asset = this.assetPayload(saved);
      } catch (err) {
        this.logger.warn(`Falha ao salvar render do Studio na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    await this.db.updateStudioProject(row.id, {
      thumbnailArtifactId: artifact.id,
      status: row.status === "archived" ? row.status : "rendered",
      updatedAt: nowIso(),
    });
    await ctx.report(99, "Concluído");
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset,
      studioProjectId: row.id,
      projectVersion: row.version,
      width: rendered.width,
      height: rendered.height,
      timeMs,
      format,
      contentType: rendered.contentType,
      layersRendered: rendered.layersRendered,
      missingAssets: rendered.missingAssets,
      missingFonts: rendered.missingFonts,
      summary,
    };
  }

  private async resolveGatewayInput(companyId: string, raw: unknown, fallbackType: string): Promise<GatewayInputAsset | undefined> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const record = raw as Record<string, unknown>;
    const source: StudioSourceRef = {
      assetId: asString(record.assetId),
      artifactId: asString(record.artifactId),
      attachmentId: asString(record.attachmentId),
      filePath: asString(record.filePath),
      dataBase64: asString(record.dataBase64),
      dataUrl: asString(record.dataUrl),
      filename: asString(record.filename),
    };
    const resolved = await this.assets.resolveSource(companyId, source);
    if (!resolved?.bytes?.length) return undefined;
    const filename = source.filename
      ?? (source.filePath ? path.basename(source.filePath) : undefined)
      ?? `input-${newId().slice(0, 6)}.${fallbackType === "video" ? "mp4" : fallbackType === "audio" ? "wav" : "png"}`;
    return { bytes: resolved.bytes, filename, contentType: resolved.contentType ?? (fallbackType === "video" ? "video/mp4" : fallbackType === "audio" ? "audio/wav" : "image/png") };
  }

  private async execProviderOperation(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.configWithManagedComfy(await this.loadConfig(companyId));
    const operationRaw = asString(params.operation);
    const mediaOps = ["text_to_image", "image_to_image", "image_to_video", "text_to_video", "video_to_video", "inpainting", "outpainting", "upscaling", "segmentation"];
    const designOps = ["design_list", "design_export"];
    if (!operationRaw || ![...mediaOps, ...designOps].includes(operationRaw)) {
      throw new CreativeError("operation_required", `Operação inválida: ${operationRaw ?? "ausente"}.`);
    }
    const operation = operationRaw as ExecuteOperationInput["operation"];
    const inputImages: GatewayInputAsset[] = [];
    const rawImages = Array.isArray(params.inputImages) ? params.inputImages : params.inputImage ? [params.inputImage] : [];
    for (const raw of rawImages) {
      const image = await this.resolveGatewayInput(companyId, raw, "image");
      if (image) inputImages.push(image);
    }
    const mask = await this.resolveGatewayInput(companyId, params.mask, "image");
    const inputVideo = await this.resolveGatewayInput(companyId, params.inputVideo ?? params.video, "video");
    if (inputImages.length > 0 && operation === "text_to_image") {
      // Images supplied to text_to_image imply image-to-image/editing semantics.
      // Keep the operation explicit; providers receive references as declared.
    }
    await ctx.report(10, `Executando ${operation} em ${asString(params.providerId) ?? "provedor disponível"}`);
    const result = await this.gateway.executeOperation(
      config,
      {
        operation,
        providerId: asString(params.providerId),
        prompt: asString(params.prompt) ?? "",
        negativePrompt: asString(params.negativePrompt),
        width: asNumber(params.width),
        height: asNumber(params.height),
        durationSeconds: asNumber(params.durationSeconds),
        seed: asNumber(params.seed),
        model: asString(params.model),
        format: asString(params.format),
        aspectRatio: asString(params.aspectRatio),
        designId: asString(params.designId),
        inputImages: inputImages.length > 0 ? inputImages : undefined,
        inputVideo,
        mask,
        extra: params.extra && typeof params.extra === "object" ? params.extra as JsonObject : undefined,
      },
      {
        companyId,
        jobId: job.id,
        workDir,
        signal: ctx.signal,
        authorizeSpend: params.authorizeSpend === true,
      },
    );
    if (!result.bytes) {
      await ctx.report(98, "Concluído");
      return {
        providerId: result.providerId,
        providerType: result.providerType,
        operation: result.operation,
        contentType: result.contentType,
        items: (result.items ?? []) as unknown as JsonObject[],
        text: result.text ?? null,
        metadata: result.metadata,
      };
    }
    const contentType = result.contentType || "application/octet-stream";
    const extFromType = (type: string): string => {
      if (/png/i.test(type)) return "png";
      if (/jpe?g/i.test(type)) return "jpg";
      if (/webp/i.test(type)) return "webp";
      if (/webm/i.test(type)) return "webm";
      if (/mp4/i.test(type)) return "mp4";
      if (/pdf/i.test(type)) return "pdf";
      if (/svg/i.test(type)) return "svg";
      if (/json/i.test(type)) return "json";
      if (/penpot/i.test(type)) return "penpot";
      if (/audio|mpeg|wav/i.test(type)) return "mp3";
      return "bin";
    };
    const ext = extFromType(contentType);
    const filename = sanitizeFilename(
      asString(params.filename) || `${operation}-${result.providerId}-${newId().slice(0, 6)}.${ext}`,
      "provider-output",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, result.bytes);
    await ctx.report(80, "Registrando resultado do provedor");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: this.artifactContext(job),
      metadata: {
        tool: operation.startsWith("design_") ? TOOLS.designBridge : TOOLS.mediaGenerate,
        providerId: result.providerId,
        providerType: result.providerType,
        operation: result.operation,
        prompt: asString(params.prompt) ?? null,
        metadata: result.metadata,
        text: result.text ?? null,
      },
    });
    let asset: CreativeAssetRow | null = null;
    if (params.saveToLibrary !== false) {
      const isVideo = ["image_to_video", "text_to_video", "video_to_video"].includes(operation) || /^video\//.test(contentType);
      const kind = operation === "segmentation" ? "mask" : isVideo ? "video" : operation === "design_export" ? "template" : "image";
      try {
        asset = await this.assets.save({
          companyId,
          clientId: asString(params.clientId) ?? null,
          campaignId: asString(params.campaignId) ?? null,
          kind,
          name: asString(params.name) ?? `${operation} (${result.providerId})`,
          description: asString(params.prompt)?.slice(0, 1000) ?? null,
          tags: ["provider", result.providerType, operation],
          bytes: result.bytes,
          filename,
          contentType,
          provenance: {
            source: "provider",
            providerId: result.providerId,
            providerType: result.providerType,
            model: result.metadata.model ?? asString(params.model) ?? null,
            operation,
            prompt: asString(params.prompt) ?? null,
            negativePrompt: asString(params.negativePrompt) ?? null,
            seed: asNumber(params.seed) ?? null,
            jobId: job.id,
            runId: job.runId ?? null,
            agentId: job.agentId ?? null,
            ...result.metadata,
          },
          license: {
            type: "provider-terms",
            holder: result.providerType,
            restrictions: "Consulte os termos de uso e licença do provedor/modelo antes do uso comercial.",
            commercialUse: null,
          },
          metadata: { providerId: result.providerId, providerType: result.providerType, operation, ...(result.metadata as JsonObject) },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
        });
      } catch (err) {
        this.logger.warn(`Falha ao salvar resultado do provedor na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    await ctx.report(98, "Concluído");
    return {
      providerId: result.providerId,
      providerType: result.providerType,
      operation: result.operation,
      contentType,
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset: asset ? this.assetPayload(asset) : null,
      text: result.text ?? null,
      metadata: result.metadata,
      note: asset && !asset.approved ? "Resultado salvo como rascunho na biblioteca; aprove com creative_asset_library_update antes de reutilizar como referência oficial." : undefined,
    };
  }

  private blenderResolverFor(companyId: string): (ref: BlenderAssetRef, info: { kind: "import" | "texture"; filename?: string }) => Promise<{ bytes: Buffer; filename?: string; contentType?: string } | null> {
    return async (ref) => {
      const source: StudioSourceRef = {
        assetId: ref.assetId,
        artifactId: ref.artifactId,
        attachmentId: ref.attachmentId,
        filePath: ref.filePath,
        dataBase64: ref.dataBase64,
        filename: ref.filename,
      };
      const resolved = await this.assets.resolveSource(companyId, source);
      if (!resolved?.bytes?.length) return null;
      const filename = ref.filename ?? (ref.filePath ? path.basename(ref.filePath) : undefined) ?? `blender-input-${newId().slice(0, 6)}.bin`;
      return { bytes: resolved.bytes, filename, contentType: resolved.contentType };
    };
  }

  private async execBlenderRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const operation = params.operation === "animation" ? "animation" : "still";
    const rawScene = asRecord(params.scene ?? params);
    const summary = blenderSceneSummary(rawScene);
    const outputFormat = (asString(params.outputFormat) ?? (operation === "animation" ? "mp4" : "png")).toLowerCase();
    const resolver = this.blenderResolverFor(companyId);
    const saveToLibrary = params.saveToLibrary !== false;
    if (operation === "animation") {
      const fps = Math.round(asNumber(params.fps) ?? asNumber(asRecord(asRecord(rawScene.animation)).fps) ?? 24);
      const framesDir = path.join(workDir, "blender-frames");
      const filename = sanitizeFilename(asString(params.filename) || `blender-${newId().slice(0, 8)}.mp4`, "blender-animation", ".mp4");
      const videoPath = path.join(workDir, filename);
      await ctx.report(5, "Renderizando animação no Blender headless");
      const result = await runBlenderOperation({
        companyId,
        operation: "animation",
        scene: { ...rawScene, render: { ...asRecord(rawScene.render), format: "PNG" } },
        outputPath: framesDir,
        signal: ctx.signal,
        timeoutMs: Math.max(30_000, Math.min(asNumber(params.timeoutSeconds) ? asNumber(params.timeoutSeconds)! * 1000 : 20 * 60_000, 30 * 60_000)),
        components: this.components,
        workDir,
        resolveAsset: resolver,
        onProgress: (progress, label) => ctx.report(5 + Math.round(progress * 0.5), label),
      });
      const encoded = await encodeBlenderAnimationFrames(result.files, videoPath, fps, this.components, {
        signal: ctx.signal,
        onProgress: (progress, label) => ctx.report(Math.max(60, Math.min(95, progress)), label),
        workDir,
      });
      const artifact = await this.artifacts.registerFile({
        sourcePath: videoPath,
        filename,
        contentType: "video/mp4",
        context: this.artifactContext(job),
        metadata: {
          tool: TOOLS.blenderRender,
          blender: true,
          operation: "animation",
          engine: result.engine,
          fps,
          frames: encoded.frames,
          durationMs: result.durationMs,
          sceneSummary: summary,
        },
      });
      let asset: JsonObject | null = null;
      if (saveToLibrary) {
        try {
          const saved = await this.assets.save({
            companyId,
            clientId: asString(params.clientId) ?? null,
            campaignId: asString(params.campaignId) ?? null,
            kind: "video",
            name: asString(params.name) ?? "Render 3D animado (Blender)",
            tags: ["blender", "3d", "animation"],
            bytes: await readFile(videoPath),
            filename,
            contentType: "video/mp4",
            provenance: { source: "blender", tool: TOOLS.blenderRender, operation: "animation", engine: result.engine, fps, frames: encoded.frames, sceneSummary: summary, runId: job.runId, agentId: job.agentId },
            license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Blender é GPL-3.0; o material gerado não é derivado da GPL." },
            status: "draft",
            approved: false,
            createdAt: nowIso(),
            createdBy: job.agentId ?? null,
          } as never);
          asset = this.assetPayload(saved);
        } catch (err) {
          this.logger.warn(`Falha ao salvar animação Blender na biblioteca: ${errorMessageOf(err)}`);
        }
      }
      return {
        artifact: artifactSummary(artifact),
        artifacts: [artifactSummary(artifact)],
        asset,
        operation: "animation",
        engine: result.engine,
        fps,
        frames: encoded.frames,
        bytes: encoded.bytes,
        sceneSummary: summary,
        durationMs: result.durationMs,
      };
    }
    const pngFormat = (["png", "jpeg", "webp"].includes(outputFormat) ? outputFormat : "png").toUpperCase();
    const ext = pngFormat === "JPEG" ? "jpg" : pngFormat.toLowerCase();
    const filename = sanitizeFilename(asString(params.filename) || `blender-${newId().slice(0, 8)}.${ext}`, "blender-render", `.${ext}`);
    const outputPath = path.join(workDir, filename);
    await ctx.report(5, "Renderizando cena no Blender headless");
    const result = await runBlenderOperation({
      companyId,
      operation: "still",
      scene: { ...rawScene, render: { ...asRecord(rawScene.render), format: pngFormat } },
      outputPath,
      signal: ctx.signal,
      timeoutMs: Math.max(15_000, Math.min(asNumber(params.timeoutSeconds) ? asNumber(params.timeoutSeconds)! * 1000 : 8 * 60_000, 15 * 60_000)),
      components: this.components,
      workDir,
      resolveAsset: resolver,
      onProgress: (progress, label) => ctx.report(Math.max(5, Math.min(90, progress)), label),
    });
    const imageFormat = (asString(params.outputFormat) ?? "png").toLowerCase();
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType: imageFormat === "jpeg" ? "image/jpeg" : imageFormat === "webp" ? "image/webp" : "image/png",
      context: this.artifactContext(job),
      metadata: {
        tool: TOOLS.blenderRender,
        blender: true,
        operation: "still",
        engine: result.engine,
        durationMs: result.durationMs,
        sceneSummary: summary,
      },
    });
    let asset: JsonObject | null = null;
    if (saveToLibrary) {
      try {
        const saved = await this.assets.save({
          companyId,
          clientId: asString(params.clientId) ?? null,
          campaignId: asString(params.campaignId) ?? null,
          kind: "image",
          name: asString(params.name) ?? "Render 3D (Blender)",
          tags: ["blender", "3d", "render"],
          filePath: outputPath,
          filename,
          contentType: imageFormat === "jpeg" ? "image/jpeg" : imageFormat === "webp" ? "image/webp" : "image/png",
          provenance: { source: "blender", tool: TOOLS.blenderRender, operation: "still", engine: result.engine, sceneSummary: summary, runId: job.runId, agentId: job.agentId },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Blender é GPL-3.0; o material gerado não é derivado da GPL." },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
        });
        asset = this.assetPayload(saved);
      } catch (err) {
        this.logger.warn(`Falha ao salvar render Blender na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset,
      operation: "still",
      engine: result.engine,
      sceneSummary: summary,
      durationMs: result.durationMs,
    };
  }

  private async execBlenderExport(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const format = (asString(params.format) ?? "glb").toLowerCase();
    const extMap: Record<string, string> = { blend: "blend", glb: "glb", gltf: "gltf", obj: "obj", fbx: "fbx", stl: "stl" };
    const contentTypeMap: Record<string, string> = {
      blend: "application/x-blender",
      glb: "model/gltf-binary",
      gltf: "model/gltf+json",
      obj: "model/obj",
      fbx: "application/octet-stream",
      stl: "model/stl",
    };
    const ext = extMap[format] ?? "glb";
    const filename = sanitizeFilename(asString(params.filename) || `blender-export-${newId().slice(0, 8)}.${ext}`, "blender-export", `.${ext}`);
    const outputPath = path.join(workDir, filename);
    const rawScene = asRecord(params.scene ?? params);
    const operation = `export_${format}` as BlenderOperation;
    await ctx.report(5, `Exportando cena Blender (${format})`);
    const result = await runBlenderOperation({
      companyId,
      operation,
      scene: rawScene,
      outputPath,
      signal: ctx.signal,
      timeoutMs: Math.max(15_000, Math.min(asNumber(params.timeoutSeconds) ? asNumber(params.timeoutSeconds)! * 1000 : 8 * 60_000, 15 * 60_000)),
      components: this.components,
      workDir,
      resolveAsset: this.blenderResolverFor(companyId),
      onProgress: (progress, label) => ctx.report(Math.max(5, Math.min(90, progress)), label),
    });
    const contentType = contentTypeMap[format] ?? "application/octet-stream";
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: this.artifactContext(job),
      metadata: {
        tool: TOOLS.blenderExport,
        blender: true,
        exportFormat: format,
        engine: result.engine,
        sceneSummary: blenderSceneSummary(rawScene),
      },
    });
    let asset: JsonObject | null = null;
    if (params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId,
          clientId: asString(params.clientId) ?? null,
          campaignId: asString(params.campaignId) ?? null,
          kind: "3d-model",
          name: asString(params.name) ?? `Modelo 3D (${format})`,
          tags: ["blender", "3d", format],
          filePath: outputPath,
          filename,
          contentType,
          provenance: { source: "blender", tool: TOOLS.blenderExport, exportFormat: format, engine: result.engine, sceneSummary: blenderSceneSummary(rawScene), runId: job.runId, agentId: job.agentId },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Modelo gerado pelo usuário; assets importados mantêm suas licenças originais." },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
        });
        asset = this.assetPayload(saved);
      } catch (err) {
        this.logger.warn(`Falha ao salvar export Blender na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset,
      format,
      engine: result.engine,
      sceneSummary: blenderSceneSummary(rawScene),
      durationMs: result.durationMs,
    };
  }

  private async buildOrchestrationCapabilities(config: RuntimeConfig): Promise<OrchestrationCapabilities> {
    const [hardware, ffmpegBinary, blenderBinary, piperBinary, componentStatuses] = await Promise.all([
      detectHardwareProfile(this.env),
      this.components.resolveBinary("ffmpeg"),
      this.components.resolveBinary("blender"),
      this.components.resolveBinary("piper"),
      this.components.status().catch(() => []),
    ]);
    const gatewayProviders = describeGatewayProviders(config);
    const providers = gatewayProviders.map((provider) => ({
      id: provider.id,
      type: provider.type,
      title: provider.title,
      kind: provider.kind,
      available: provider.available,
      operations: provider.operations,
      supportsVisualReference: provider.supportsVisualReference,
      costPerCallCents: provider.cost.perCallCents,
      model: provider.model,
      models: provider.models,
    }));
    const textProviders = this.gateway.listTextProviders(config).map((provider) => {
      const textModel = provider.models?.text_generation
        || (["text", "multimodal", "vision"].includes(String(provider.kind)) ? provider.model || undefined : undefined)
        || (provider.type === "openai" ? (config.openaiTextModel || config.openaiVisionModel || "gpt-4o-mini") : "gemini-2.5-flash");
      return { id: provider.id, type: provider.type, model: textModel || null };
    });
    const comfyInstalled = componentStatuses.some((component) => component.id === "comfyui" && component.installed);
    return {
      hardware: {
        tier: hardware.tier,
        gpuDetected: hardware.gpu.detected,
        summary: hardware.notes.join(" ") || hardware.tier,
      },
      engines: {
        studio: true,
        ffmpeg: Boolean(ffmpegBinary),
        blender: Boolean(blenderBinary),
        comfyui: comfyInstalled || gatewayProviders.some((provider) => provider.type === "comfyui" && provider.available),
        piper: Boolean(piperBinary),
        whisper: Boolean(await this.components.resolveBinary("whisper-cli")),
      },
      providers,
      externalProvidersEnabled: config.externalProvidersEnabled === true,
      allowPaidProviders: config.allowPaidProviders === true,
      textProviders,
    };
  }

  private textProviderAllowed(config: RuntimeConfig, providerId: string, authorizeSpend: boolean): { allowed: boolean; reason?: string } {
    if (config.externalProvidersEnabled !== true) return { allowed: false, reason: "externalProvidersEnabled não está ativo." };
    const provider = this.gateway.listTextProviders(config).find((entry) => entry.id === providerId);
    if (!provider) return { allowed: false, reason: "Provedor de texto não configurado." };
    const cost = provider.costPerCallCents ?? 0;
    if (cost <= 0) return { allowed: true };
    if (config.allowPaidProviders !== true || !authorizeSpend) return { allowed: false, reason: "Provedor de texto pago exige allowPaidProviders=true e authorizeSpend=true." };
    const maxCost = config.maxCostCentsPerJob ?? 0;
    if (maxCost <= 0) return { allowed: false, reason: "Defina maxCostCentsPerJob para usar planejamento por LLM pago." };
    if (cost > maxCost) return { allowed: false, reason: `Custo do planejamento (${cost}c) excede o orçamento por job (${maxCost}c).` };
    return { allowed: true };
  }

  private async planCreativeFor(
    companyId: string,
    input: {
      brief: unknown;
      spec: unknown;
      plan: ArtDirectionPlan;
      references: PipelineReference[];
      brand?: BrandKit;
      config?: RuntimeConfig;
      referenceVideo?: import("./orchestrator.js").ReferenceVideoGuidance | null;
    },
    ctx: { jobId: string | null; workDir: string; signal?: AbortSignal },
  ): Promise<CreativeOrchestrationPlan> {
    const spec = normalizeProductionSpec(input.spec);
    const brief = normalizeProductionBrief(input.brief);
    const baseBrand = input.brand ?? await getBrandKit(this.db, companyId);
    const brand = applyMemoryStyleToBrand(baseBrand, input.references);
    const effectiveArtDirection = applyMemoryStyleToPlan(input.plan, input.references);
    const config = input.config ?? await this.configWithManagedComfy(await this.loadConfig(companyId));
    const capabilities = await this.buildOrchestrationCapabilities(config);
    let llm: import("./orchestrator.js").CreativeLlmPlanner | null = null;
    let blockedTextReason: string | null = null;
    const textProvider = capabilities.textProviders?.[0];
    if (textProvider) {
      const allowed = this.textProviderAllowed(config, textProvider.id, spec.authorizeSpend === true);
      if (allowed.allowed) {
        llm = {
          providerId: textProvider.id,
          model: spec.model ?? textProvider.model ?? undefined,
          generate: async ({ prompt, systemPrompt, maxTokens }) => {
            const response = await this.gateway.generateText(config, {
              prompt,
              systemPrompt,
              providerId: textProvider.id,
              model: spec.model ?? textProvider.model ?? undefined,
              maxTokens,
              authorizeSpend: spec.authorizeSpend === true,
            }, {
              companyId,
              jobId: ctx.jobId,
              workDir: ctx.workDir,
              signal: ctx.signal,
              authorizeSpend: spec.authorizeSpend === true,
            });
            return { text: response.text, providerId: response.providerId, model: response.model };
          },
        };
      } else {
        blockedTextReason = allowed.reason ?? null;
      }
    }
    const memoryTokens = [...new Set(input.references.flatMap((ref) => ref.promptTokens ?? []))];
    const referenceAssetIds = [...new Set(input.references.flatMap((ref) => [ref.assetId, ...(ref.referenceAssetIds ?? [])].filter((value): value is string => Boolean(value))))];
    const plan = await orchestrateCreativePlan({
      companyId,
      brief: brief as never,
      spec: spec as never,
      brand,
      artDirection: effectiveArtDirection,
      capabilities,
      referenceVideo: input.referenceVideo ?? null,
      memory: {
        styleTokens: memoryTokens,
        negativeTokens: [],
        referenceAssetIds,
        items: input.references.filter((ref) => ref.memoryId).map((ref) => ({
          id: ref.memoryId,
          kind: ref.memoryKind ?? ref.kind,
          name: ref.name,
          assetId: ref.assetId ?? null,
          referenceAssetIds: ref.referenceAssetIds ?? [],
          promptTokens: ref.promptTokens ?? [],
          role: ref.role,
        })),
      },
      llm,
    });
    if (blockedTextReason && plan.planning.method !== "llm") {
      plan.limitations = [...new Set([...plan.limitations, `Planejamento por LLM não utilizado: ${blockedTextReason} Planejamento determinístico por regras aplicado.`])];
    }
    if (memoryTokens.length > 0 && !plan.limitations.some((entry) => entry.includes("memória"))) {
      // memory tokens are embedded in prompts; keep explicit count for observability
    }
    return plan;
  }

  private parseJsonRecord(text: string): Record<string, unknown> | null {
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    const candidates = [cleaned];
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

  private async resolveEditPlanFor(
    companyId: string,
    input: {
      instruction: string;
      document: StudioDocument;
      brief: unknown;
      references: PipelineReference[];
      lineage: EditLineage;
      spec: ProductionSpec;
      config?: RuntimeConfig;
    },
    ctx: { jobId: string | null; workDir: string; signal?: AbortSignal },
  ): Promise<IncrementalEditPlan> {
    const brief = normalizeProductionBrief(input.brief);
    const basePlan = planIncrementalEdits({
      instruction: input.instruction,
      document: input.document,
      brief,
      references: input.references.map((ref) => ({ id: ref.id, name: ref.name, role: ref.role, assetId: ref.assetId, kind: ref.kind })),
      lineage: input.lineage,
    });
    const config = input.config ?? await this.loadConfig(companyId);
    const capabilities = await this.buildOrchestrationCapabilities(config);
    const textProvider = capabilities.textProviders?.[0];
    if (!textProvider) return basePlan;
    const allowed = this.textProviderAllowed(config, textProvider.id, input.spec.authorizeSpend === true);
    if (!allowed.allowed) {
      return { ...basePlan, warnings: [...basePlan.warnings, `Edição incremental por LLM não utilizada: ${allowed.reason} Parser determinístico aplicado.`] };
    }
    try {
      const layerSummary = input.document.layers.map((layer) => ({
        id: layer.id,
        type: layer.type,
        name: layer.name,
        text: layer.type === "text" ? layer.text?.slice(0, 160) : undefined,
      }));
      const prompt = [
        "Converta o pedido de ajuste do usuário em operações ESTRUTURAIS incrementais sobre o documento squadia.studio.v1.",
        "Preserve todas as camadas não envolvidas. Nunca recrie a composição inteira.",
        "Retorne SOMENTE JSON: {\"operations\":[{...}]}.",
        "Tipos permitidos: set_headline {text}; set_body {text}; set_cta {text}; set_text {target,text}; update_layer {target,patch}; replace_layer_source {target,assetId?}; remove_layer {target}; set_background {value:#RRGGBB}; set_palette {value:[\"#...\"]}; adjust_lighting {value:darker|brighter|warmer|cooler|balance}; regenerate_background {}; regenerate_scene {sceneId} (para vídeo); replace_narration {text}; adapt_format {format:{kind,width,height}}; apply_style {value:vibrant|minimal|contrast}; add_layer {layer:{...}}.",
        `Pedido: ${input.instruction}`,
        `Camadas atuais: ${JSON.stringify(layerSummary)}`,
        `Briefing atual: ${JSON.stringify({ headline: brief.headline, body: brief.body, callToAction: brief.callToAction, product: brief.product })}`,
        `Referências aprovadas: ${JSON.stringify(input.references.filter((ref) => ref.assetId).map((ref) => ({ id: ref.id, name: ref.name, role: ref.role, assetId: ref.assetId })).slice(0, 12))}`,
        `Dimensões: ${input.document.width}x${input.document.height}; kind=${input.document.kind}; duração=${input.document.durationMs}ms.`,
      ].join("\n");
      const response = await this.gateway.generateText(config, {
        prompt,
        systemPrompt: "Você é um editor de arte sênior que aplica ajustes incrementais precisos. Responda somente JSON válido.",
        providerId: textProvider.id,
        model: input.spec.model ?? textProvider.model ?? undefined,
        maxTokens: 1600,
        authorizeSpend: input.spec.authorizeSpend === true,
      }, { companyId, jobId: ctx.jobId, workDir: ctx.workDir, signal: ctx.signal, authorizeSpend: input.spec.authorizeSpend === true });
      const parsed = this.parseJsonRecord(response.text);
      const normalized = normalizeEditOperations(parsed?.operations, input.document);
      if (!parsed || normalized.operations.length === 0) {
        return { ...basePlan, warnings: [...basePlan.warnings, "LLM não retornou operações válidas; parser determinístico aplicado.", ...normalized.warnings] };
      }
      // Merge LLM ops with deterministic ops that target different aspects; LLM first.
      const merged: CreativeEditOperation[] = [...normalized.operations];
      for (const op of basePlan.operations) {
        const duplicate = merged.some((existing) => existing.type === op.type && (existing.target ?? "") === (op.target ?? "") && (existing.sceneId ?? "") === (op.sceneId ?? ""));
        if (!duplicate) merged.push(op);
      }
      const requiresRegen = merged.some((op) => op.type === "regenerate_background" || op.type === "regenerate_scene");
      const regenerateSceneIds = merged.filter((op) => op.type === "regenerate_scene").map((op) => op.sceneId || "all");
      const preWarnings = [...basePlan.warnings, ...normalized.warnings];
      return {
        ...basePlan,
        operations: merged,
        requiresAssetRegeneration: requiresRegen,
        regenerateBackground: merged.some((op) => op.type === "regenerate_background"),
        regenerateSceneIds,
        warnings: preWarnings,
        ambiguities: basePlan.ambiguities.filter((entry) => !entry.includes("Não foi possível converter")),
        method: "llm",
      };
    } catch (err) {
      return { ...basePlan, warnings: [...basePlan.warnings, `LLM de edição incremental indisponível (${errorMessageOf(err).slice(0, 160)}); parser determinístico aplicado.`] };
    }
  }

  private async resolveReferenceInputImages(
    companyId: string,
    references: PipelineReference[],
    options: { clientId?: string | null; campaignId?: string | null; limit?: number } = {},
  ): Promise<{ inputs: GatewayInputAsset[]; metadata: JsonObject[] }> {
    const inputs: GatewayInputAsset[] = [];
    const metadata: JsonObject[] = [];
    const seenAssets = new Set<string>();
    const limit = options.limit ?? 6;
    const addAsset = async (assetId: string, role: string): Promise<void> => {
      if (inputs.length >= limit || seenAssets.has(assetId)) return;
      seenAssets.add(assetId);
      const asset = await this.db.getAsset(assetId).catch(() => null);
      if (!asset || asset.companyId !== companyId || asset.status === "archived") return;
      // Defense in depth: never forward references from another client/campaign unless explicitly shared at company scope.
      if (asset.clientId && asset.clientId !== (options.clientId ?? null)) return;
      if (asset.campaignId && asset.campaignId !== (options.campaignId ?? null)) return;
      if (!asset.contentType.startsWith("image/")) return;
      try {
        const resolved = await this.assets.resolveSource(companyId, { assetId });
        if (!resolved?.bytes?.length) return;
        inputs.push({ bytes: resolved.bytes, filename: asset.filename, contentType: asset.contentType });
        metadata.push({
          assetId: asset.id,
          name: asset.name,
          role,
          kind: asset.kind,
          version: asset.version,
          sha256: asset.sha256,
          clientId: asset.clientId,
          campaignId: asset.campaignId,
          approved: asset.approved,
        });
      } catch {
        // unreadable reference: skip without blocking generation
      }
    };
    // Product/character/style references first for continuity conditioning.
    const prioritized = [...references].sort((a, b) => {
      const rank = (role: string) => role === "product-photo" || role === "packaging" ? 0 : role === "character" ? 1 : role === "style" || role === "photo-style" || role === "scene-continuity" ? 2 : 3;
      return rank(a.role) - rank(b.role);
    });
    for (const ref of prioritized) {
      if (ref.assetId) await addAsset(ref.assetId, ref.role);
      for (const id of ref.referenceAssetIds ?? []) await addAsset(id, ref.role);
      if (ref.filePath && inputs.length < limit) {
        try {
          const resolved = await resolveSource({ filePath: ref.filePath }, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir: this.layout.tmp });
          if (resolved.contentType.startsWith("image/")) {
            const bytes = await readFile(resolved.filePath);
            inputs.push({ bytes, filename: resolved.filename, contentType: resolved.contentType });
            metadata.push({ assetId: null, name: ref.name, role: ref.role, version: null, sha256: resolved.sha256, source: "filePath" });
          }
        } catch {
          // ignore unreadable brand logo path
        }
      }
      if (inputs.length >= limit) break;
    }
    return { inputs, metadata };
  }

  private async execProductionRun(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.configWithManagedComfy(await this.loadConfig(companyId));
    const brand = await getBrandKit(this.db, companyId);
    const brief = normalizeProductionBrief(params.brief ?? params);
    const spec = normalizeProductionSpec({
      ...(asRecord(params.spec)),
      ...(asString(params.editOfRunId) ? { editOfRunId: asString(params.editOfRunId) } : {}),
      ...(asString(params.editInstruction) ? { editInstruction: asString(params.editInstruction) } : {}),
    });
    const runId = asString(params.runId) ?? job.id;
    const projectId = asString(params.projectId) ?? null;
    const name = asString(params.name) ?? brief.product ?? brief.headline ?? "Produção criativa";
    const studioResolver = this.studioSourceResolverFor(companyId, workDir, ctx.signal);
    let editBase: {
      runId: string | null;
      projectId: string | null;
      artifactId: string | null;
      version: number | null;
      document: StudioDocument;
      brief: Record<string, unknown>;
      spec: Record<string, unknown>;
    } | null = null;
    if (spec.editOfRunId) {
      const priorRun = await this.db.getProductionRun(spec.editOfRunId);
      if (priorRun && priorRun.companyId === companyId) {
        const priorProject = priorRun.projectId ? await this.db.getStudioProject(priorRun.projectId) : null;
        if (priorProject && priorProject.companyId === companyId) {
          const priorDocument = normalizeStudioDocument(priorProject.document);
          const delivered = asRecord(priorRun.result?.delivered);
          editBase = {
            runId: priorRun.id,
            projectId: priorProject.id,
            artifactId: asString(delivered.artifactId) || null,
            version: priorProject.version,
            document: priorDocument,
            brief: priorRun.brief ?? {},
            spec: priorRun.spec ?? {},
          };
        }
      }
      if (!editBase) {
        this.logger.warn("Edição incremental solicitada, mas execução/projeto base não foi encontrado; produção recomeçará do briefing.", { runId: spec.editOfRunId });
      }
    }

    const runtime: ProductionPipelineRuntime = {
      companyId,
      jobId: job.id,
      runId,
      issueId: job.issueId,
      workDir,
      config,
      brand,
      signal: ctx.signal,
      log: (level, message, data) => ctx.log(level, message, data).then(() => undefined),
      progress: (percent, label) => ctx.report(percent, label).then(() => undefined),
      resolveArtDirection: async (input) => {
        const resolved = await this.resolvePlanFor(companyId, {
          brief: input.brief as unknown as Record<string, unknown>,
          segment: input.segment,
          format: input.format,
          issueId: job.issueId,
          persist: true,
          name,
        });
        return { plan: resolved.plan, rowId: resolved.row?.id ?? null, summary: artDirectionSummary(resolved.plan) };
      },
      selectReferences: async (input) => {
        const clientId = spec.clientId ?? null;
        const campaignId = spec.campaignId ?? null;
        const allApproved = await this.db.listAssets({ companyId, statuses: ["approved"], approved: true, limit: 400 });
        // Strict isolation: company-shared assets (clientId null) or assets of this client;
        // campaign-specific assets only for the same campaign.
        const isolated = allApproved.filter((asset) => {
          if (asset.clientId && asset.clientId !== clientId) return false;
          if (asset.campaignId && campaignId && asset.campaignId !== campaignId) return false;
          if (asset.campaignId && !campaignId) return false;
          return true;
        });
        const ranked = rankReferenceAssets(isolated, input.brief).slice(0, input.limit ?? 12);
        const references: PipelineReference[] = ranked.map((asset) => ({
          id: asset.id,
          kind: asset.kind,
          name: asset.name,
          role: selectReferenceRole(asset.kind),
          assetId: asset.id,
          approved: asset.approved && asset.status === "approved",
          contentType: asset.contentType,
        }));
        // User-selected references pinned from the Studio UI (validated for company/client/campaign isolation).
        for (const pinnedId of (spec.referenceAssetIds ?? []).slice(0, 20)) {
          if (!pinnedId || references.some((ref) => ref.assetId === pinnedId)) continue;
          const pinned = await this.db.getAsset(pinnedId).catch(() => null);
          if (!pinned || pinned.companyId !== companyId || pinned.status === "archived") continue;
          if (pinned.clientId && pinned.clientId !== clientId) continue;
          if (pinned.campaignId && campaignId && pinned.campaignId !== campaignId) continue;
          if (pinned.campaignId && !campaignId) continue;
          references.unshift({
            id: pinned.id,
            kind: pinned.kind,
            name: pinned.name,
            role: selectReferenceRole(pinned.kind),
            assetId: pinned.id,
            approved: pinned.approved && pinned.status === "approved",
            contentType: pinned.contentType,
          });
        }
        // Persistent creative memory (client/campaign/company scoped, explicit sharing only).
        try {
          const resolvedMemory = await this.memory.resolve({
            companyId,
            clientId,
            campaignId,
            briefText: `${input.brief.objective} ${input.brief.product ?? ""} ${input.brief.offer ?? ""} ${input.brief.audience ?? ""}`,
            keywords: input.brief.keywords ?? [],
            limit: 10,
          });
          const explicitMemoryIds = (spec.memoryIds ?? []).slice(0, 20);
          for (const memoryId of explicitMemoryIds) {
            if (resolvedMemory.items.some((item) => item.id === memoryId)) continue;
            const item = await this.db.getMemoryItem(memoryId).catch(() => null);
            if (item && this.memory.isVisible(item, { companyId, clientId, campaignId })) resolvedMemory.items.push(item);
          }
          for (const item of resolvedMemory.items) {
            const role = memoryRoleForKind(item.kind);
            let asset: CreativeAssetRow | null = null;
            if (item.assetId) {
              asset = await this.db.getAsset(item.assetId).catch(() => null);
              if (asset && (asset.companyId !== companyId || asset.status === "archived" || (asset.clientId && asset.clientId !== clientId) || (asset.campaignId && asset.campaignId !== campaignId))) {
                asset = null;
              }
            }
            const tokens = memoryPromptTokens(item);
            // Never forward another client's asset implicitly.
            const safeReferenceIds = (item.referenceAssetIds ?? []).slice(0, 10);
            references.push({
              id: item.id,
              kind: item.kind,
              name: item.name,
              role: role === "other" ? "other" : role,
              ...(asset ? { assetId: asset.id, contentType: asset.contentType } : {}),
              approved: true,
              memoryId: item.id,
              memoryKind: item.kind,
              promptTokens: tokens.length > 0 ? tokens : undefined,
              referenceAssetIds: safeReferenceIds.length > 0 ? safeReferenceIds : undefined,
              memoryContent: item.content,
            });
          }
        } catch (err) {
          this.logger.warn(`Memória criativa indisponível na seleção de referências: ${errorMessageOf(err)}`);
        }
        for (const logo of brand.logos.slice(0, 2)) {
          if (logo.filePath) {
            references.push({
              id: `brand-logo-${logo.id}`,
              kind: "logo",
              name: logo.filename,
              role: "logo",
              filePath: logo.filePath,
              approved: true,
            });
          }
        }
        return references.slice(0, Math.max(input.limit ?? 12, 12) + 10);
      },
      buildOrchestrationPlan: async (input) => this.planCreativeFor(companyId, {
        brief: input.brief,
        spec: input.spec,
        plan: input.plan,
        references: input.references,
        brand,
        config,
        referenceVideo: input.referenceVideo ?? null,
      }, { jobId: job.id, workDir, signal: ctx.signal }),
      resolveEditPlan: async (input) => this.resolveEditPlanFor(companyId, {
        instruction: input.instruction,
        document: input.document,
        brief: input.brief,
        references: input.references,
        lineage: input.lineage,
        spec,
        config,
      }, { jobId: job.id, workDir, signal: ctx.signal }),
      generateVisual: async (input) => {
        if (config.externalProvidersEnabled !== true) {
          throw new CreativeError("external_providers_disabled", "Provedores externos estão desativados; geração por IA indisponível.");
        }
        const descriptors = describeGatewayProviders(config);
        const pick = (operation: MediaOperation) => descriptors
          .filter((provider) => provider.available && provider.operations.includes(operation) && (!input.providerId || provider.id === input.providerId))
          .sort((a, b) => a.cost.perCallCents - b.cost.perCallCents)[0] ?? null;
        const referenceImageInputs = await this.resolveReferenceInputImages(companyId, input.references, {
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          limit: 6,
        });
        const hasImages = referenceImageInputs.inputs.length > 0;
        const requestedOperation = input.operation && input.operation !== "local_compose" ? input.operation as MediaOperation : null;
        let operation: MediaOperation | null = null;
        let provider: ReturnType<typeof pick> | null = null;
        if (requestedOperation) {
          provider = pick(requestedOperation);
          if (provider) operation = requestedOperation;
        }
        if (!operation || !provider) {
          const candidates: MediaOperation[] = [];
          if (hasImages) candidates.push("image_to_image", "text_to_image");
          else candidates.push("text_to_image", "image_to_image");
          candidates.push("inpainting", "outpainting", "upscaling", "segmentation");
          for (const candidate of candidates) {
            const found = pick(candidate);
            if (found) { operation = candidate; provider = found; break; }
          }
        }
        if (!operation || !provider) {
          const requested = requestedOperation ?? "text_to_image";
          throw new CreativeError("provider_not_configured", `Nenhum provedor disponível para a operação ${requested}.`, { operation: requested, providerId: input.providerId ?? null });
        }
        if (operation === "image_to_image" && !hasImages) {
          const fallback = pick("text_to_image");
          if (fallback) { operation = "text_to_image"; provider = fallback; }
        }
        if (["inpainting", "outpainting", "upscaling", "segmentation"].includes(operation) && !hasImages) {
          throw new CreativeError("provider_input_required", `A operação ${operation} requer ao menos uma imagem de referência/ativo aprovado.`, { operation });
        }
        const basePrompt = input.scene?.imagePrompt
          || input.plan.imagery?.assetPrompts?.[0]?.prompt
          || `${input.plan.creativeConcept}. ${input.plan.photography.subject}, ${input.plan.photography.lighting}, ${input.plan.photography.framing}, ${input.plan.photography.lens}.`;
        const styleTokens = [...new Set(input.references.flatMap((ref) => ref.promptTokens ?? []))];
        const negativeTokens = [...new Set(input.references.filter((ref) => ref.memoryKind === "negative").flatMap((ref) => ref.promptTokens ?? []))];
        const contextParts = [
          input.brief.objective,
          input.brief.product ? `Contexto do produto (sem redesenhar embalagem/logotipo/texto): ${input.brief.product}` : "",
          input.brief.mood ? `Atmosfera: ${input.brief.mood}` : "",
          input.brief.audience ? `Público: ${input.brief.audience}` : "",
          input.scene ? `Cena: ${input.scene.title}. ${input.scene.shot ?? ""} ${input.scene.camera ? `Câmera: ${input.scene.camera}` : ""} ${input.scene.lighting ? `Luz: ${input.scene.lighting}` : ""}` : "",
          styleTokens.length ? `Memória criativa (manter consistência): ${styleTokens.slice(0, 6).join(". ")}` : "",
          input.target === "background" ? "Gerar apenas fundo/cena visual sem textos, sem letras, sem logotipo, preservando espaço para tipografia." : "",
        ].filter(Boolean);
        let prompt = `${basePrompt} ${contextParts.join(". ")}`.slice(0, 5000);
        if (input.feedback && input.feedback.suggestions.length > 0) {
          prompt += `\nAjustes solicitados pela revisão visual anterior (tentativa ${input.feedback.attempt}, score ${input.feedback.score}): ${input.feedback.suggestions.slice(0, 5).join("; ")}`;
        }
        const negativePrompt = [
          input.scene?.negativePrompt,
          input.plan.imagery?.assetPrompts?.[0]?.negativePrompt,
          input.brief.negativePrompt,
          ...negativeTokens,
          "texto, letras, tipografia renderizada, logotipo inventado, marca d'água, assinatura",
        ].filter(Boolean).join(", ").slice(0, 2000);
        const width = spec.width ?? (spec.kind === "story" ? 1080 : spec.kind === "banner" ? 1200 : spec.kind === "thumbnail" ? 1280 : spec.kind === "video" ? 1920 : 1080);
        const height = spec.height ?? (spec.kind === "story" ? 1920 : spec.kind === "banner" ? 628 : spec.kind === "thumbnail" || spec.kind === "video" ? 1080 : 1080);
        const aspectRatio = width < height ? "9:16" : width === height ? "1:1" : "16:9";
        const continuityRaw = asRecord(asRecord(asRecord(input.orchestrationPlan).video).continuity);
        const seedBase = typeof continuityRaw.seedBase === "number"
          ? continuityRaw.seedBase
          : stableSeed(`${runId}|${input.scene?.id ?? input.target ?? "hero"}`);
        const sceneNumber = Number(/scene-(\d+)/.exec(input.scene?.id ?? "")?.[1] ?? 0);
        const seed = (Number.isFinite(sceneNumber) && sceneNumber > 0
          ? seedBase + sceneNumber - 1
          : seedBase + input.attempt - 1 + (input.target === "background" ? 100003 : 0)) % 2_147_483_647;
        const model = spec.model ?? provider.models?.[operation] ?? provider.model ?? undefined;
        let mask: GatewayInputAsset | undefined;
        for (const ref of input.references) {
          if (ref.role !== "mask" || !ref.assetId) continue;
          try {
            const resolvedMask = await this.assets.resolveSource(companyId, { assetId: ref.assetId });
            if (resolvedMask?.bytes?.length) {
              mask = { bytes: resolvedMask.bytes, filename: ref.name || "mask.png", contentType: resolvedMask.contentType };
              break;
            }
          } catch {
            // ignore unreadable mask
          }
        }
        const result = await this.gateway.executeOperation(
          config,
          {
            operation,
            providerId: provider.id,
            prompt,
            negativePrompt,
            width: Math.round(width),
            height: Math.round(height),
            model,
            seed,
            aspectRatio,
            inputImages: referenceImageInputs.inputs.length > 0 ? referenceImageInputs.inputs : undefined,
            mask,
          },
          {
            companyId,
            jobId: job.id,
            workDir,
            signal: ctx.signal,
            authorizeSpend: spec.authorizeSpend === true,
          },
        );
        if (!result.bytes) return [];
        const isVideoResult = result.contentType.startsWith("video/");
        const ext = isVideoResult ? "mp4" : /jpe?g/i.test(result.contentType) ? "jpg" : /webp/i.test(result.contentType) ? "webp" : "png";
        const filename = `pipeline-${provider.id}-${input.scene?.id ?? input.target ?? "visual"}-${newId().slice(0, 6)}.${ext}`;
        const assetKind = isVideoResult ? "video" : operation === "segmentation" ? "mask" : "image";
        const effectiveSeed = typeof result.metadata.seed === "number" ? result.metadata.seed : seed;
        const provenance: JsonObject = {
          source: "provider",
          providerId: provider.id,
          providerType: provider.type,
          model: result.metadata.model ?? model ?? null,
          operation,
          requestedOperation,
          target: input.target ?? "hero",
          sceneId: input.scene?.id ?? null,
          prompt,
          negativePrompt,
          seed: effectiveSeed,
          parameters: {
            width: Math.round(width),
            height: Math.round(height),
            aspectRatio,
            model: model ?? null,
            seed: effectiveSeed,
            hasMask: Boolean(mask),
            inputImageCount: referenceImageInputs.inputs.length,
          },
          referenceImages: referenceImageInputs.metadata,
          referenceAssetIds: referenceImageInputs.metadata.map((entry) => entry.assetId).filter(Boolean),
          memoryIds: input.references.filter((ref) => ref.memoryId).map((ref) => ref.memoryId),
          continuity: typeof continuityRaw.seedBase === "number" ? { seedBase: continuityRaw.seedBase, sceneSeed: seed } : null,
          pipelineRunId: runId,
          jobId: job.id,
          attempt: input.attempt,
          ...result.metadata,
        };
        const asset = await this.assets.save({
          companyId,
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          kind: assetKind,
          name: `${input.scene?.title ?? input.brief.product ?? "Cena"} — visual gerado (${provider.id})`.slice(0, 180),
          description: prompt.slice(0, 1000),
          tags: ["pipeline", "generated", provider.type, operation, input.target ?? "hero"],
          bytes: result.bytes,
          filename,
          contentType: result.contentType,
          provenance,
          license: {
            type: "provider-terms",
            holder: provider.type,
            restrictions: provider.licenseNote,
            commercialUse: null,
          },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
          metadata: {
            pipelineRunId: runId,
            attempt: input.attempt,
            providerId: provider.id,
            providerType: provider.type,
            operation,
            sceneId: input.scene?.id ?? null,
            target: input.target ?? "hero",
            seed: effectiveSeed,
            model: model ?? null,
            referenceImages: referenceImageInputs.metadata,
            ...result.metadata,
          },
        });
        const generated: PipelineGeneratedAsset = {
          assetId: asset.id,
          filePath: asset.filePath,
          filename: asset.filename,
          contentType: asset.contentType,
          providerId: provider.id,
          provenance: asset.provenance,
          width: asset.width,
          height: asset.height,
          operation,
          sceneId: input.scene?.id,
          metadata: {
            model: result.metadata.model ?? model ?? null,
            seed: effectiveSeed,
            referenceImages: referenceImageInputs.metadata,
            fallbackUsed: result.metadata.fallbackUsed === true,
          },
        };
        return [generated];
      },
      generateSceneClip: async (input) => {
        if (config.externalProvidersEnabled !== true) {
          throw new CreativeError("external_providers_disabled", "Provedores externos estão desativados; geração de vídeo generativo indisponível.");
        }
        const operation = input.operation as MediaOperation;
        if (!["text_to_video", "image_to_video", "video_to_video"].includes(operation)) {
          throw new CreativeError("provider_capability_unsupported", `Operação de vídeo generativo inválida: ${operation}`, { operation });
        }
        const descriptors = describeGatewayProviders(config);
        const provider = descriptors
          .filter((entry) => entry.available && entry.operations.includes(operation) && (!input.providerId || entry.id === input.providerId))
          .sort((a, b) => a.cost.perCallCents - b.cost.perCallCents)[0];
        if (!provider) {
          throw new CreativeError("provider_not_configured", `Nenhum provedor de vídeo generativo configurado para ${operation}.`, { operation, providerId: input.providerId ?? null });
        }
        const refs = await this.resolveReferenceInputImages(companyId, input.references, {
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          limit: 4,
        });
        let inputImages = refs.inputs;
        let keyframeMeta: JsonObject | null = null;
        if (input.keyframeAsset) {
          try {
            const resolvedKeyframe = await this.assets.resolveSource(companyId, input.keyframeAsset.assetId ? { assetId: input.keyframeAsset.assetId } : { filePath: input.keyframeAsset.filePath });
            if (resolvedKeyframe?.bytes?.length) {
              inputImages = [{
                bytes: resolvedKeyframe.bytes,
                filename: input.keyframeAsset.filename,
                contentType: resolvedKeyframe.contentType ?? input.keyframeAsset.contentType,
              }, ...inputImages].slice(0, 4);
              keyframeMeta = { assetId: input.keyframeAsset.assetId ?? null, sha256: resolvedKeyframe.sha256 ?? null };
            }
          } catch (err) {
            this.logger.warn(`Keyframe da cena indisponível para image_to_video: ${errorMessageOf(err)}`);
          }
        }
        if (operation === "image_to_video" && inputImages.length === 0) {
          throw new CreativeError("provider_input_required", "image_to_video requer uma imagem de referência ou keyframe.", { operation, sceneId: input.scene.id });
        }
        const continuity = asRecord(asRecord(asRecord(input.orchestrationPlan).video).continuity);
        const styleTokens = [...new Set(input.references.flatMap((ref) => ref.promptTokens ?? []))];
        const prompt = [
          input.scene.imagePrompt || input.scene.shot || input.scene.title,
          input.brief.objective,
          input.brief.product ? `Produto: ${input.brief.product}` : "",
          `Cena ${input.sceneIndex + 1}/${input.totalScenes}: ${input.scene.title}`,
          input.scene.camera ? `Movimento de câmera: ${input.scene.camera}` : "",
          input.scene.lighting ? `Iluminação: ${input.scene.lighting}` : "",
          styleTokens.length ? `Continuidade visual entre cenas: ${styleTokens.slice(0, 4).join(". ")}` : "",
          "Sem texto, sem letras, sem logotipo, sem marca d'água",
        ].filter(Boolean).join(". ").slice(0, 5000);
        const negativePrompt = [
          input.scene.negativePrompt,
          input.brief.negativePrompt,
          "texto, legendas, logotipo, marca d'água, cortes bruscos, morphing",
        ].filter(Boolean).join(", ").slice(0, 1800);
        const seedBase = typeof continuity.seedBase === "number" ? continuity.seedBase : stableSeed(`${runId}|video`);
        const seed = (seedBase + input.sceneIndex) % 2_147_483_647;
        const durationSeconds = Math.max(1, Math.min(10, Math.round(input.scene.durationSeconds || 5)));
        const width = spec.width ?? (spec.kind === "story" ? 1080 : 1920);
        const height = spec.height ?? (spec.kind === "story" ? 1920 : 1080);
        const aspectRatio = width < height ? "9:16" : width === height ? "1:1" : "16:9";
        const model = spec.model ?? provider.models?.[operation] ?? provider.model ?? undefined;
        const result = await this.gateway.executeOperation(
          config,
          {
            operation,
            providerId: provider.id,
            prompt,
            negativePrompt,
            width,
            height,
            durationSeconds,
            aspectRatio,
            model,
            seed,
            inputImages: inputImages.length > 0 ? inputImages : undefined,
          },
          { companyId, jobId: job.id, workDir, signal: ctx.signal, authorizeSpend: spec.authorizeSpend === true },
        );
        if (!result.bytes) throw new CreativeError("provider_invalid_response", `Provedor ${provider.id} não retornou vídeo para a cena ${input.scene.id}.`);
        const contentType = result.contentType.startsWith("video/") ? result.contentType : "video/mp4";
        const ext = contentType.includes("webm") ? "webm" : "mp4";
        const filename = `pipeline-scene-${input.scene.id}-${provider.id}-${newId().slice(0, 6)}.${ext}`;
        const effectiveSeed = typeof result.metadata.seed === "number" ? result.metadata.seed : seed;
        const asset = await this.assets.save({
          companyId,
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          kind: "video",
          name: `Cena ${input.scene.id}: ${input.scene.title}`.slice(0, 180),
          description: prompt.slice(0, 1000),
          tags: ["pipeline", "generated", "video", provider.type, operation],
          bytes: result.bytes,
          filename,
          contentType,
          provenance: {
            source: "provider",
            providerId: provider.id,
            providerType: provider.type,
            model: result.metadata.model ?? model ?? null,
            operation,
            sceneId: input.scene.id,
            sceneIndex: input.sceneIndex,
            prompt,
            negativePrompt,
            seed: effectiveSeed,
            parameters: { durationSeconds, aspectRatio, seed: effectiveSeed, model: model ?? null },
            referenceImages: refs.metadata,
            keyframe: keyframeMeta,
            continuity,
            pipelineRunId: runId,
            jobId: job.id,
            attempt: input.attempt,
            ...result.metadata,
          },
          license: {
            type: "provider-terms",
            holder: provider.type,
            restrictions: provider.licenseNote,
            commercialUse: null,
          },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
          metadata: {
            pipelineRunId: runId,
            attempt: input.attempt,
            providerId: provider.id,
            operation,
            sceneId: input.scene.id,
            durationSeconds,
            seed: effectiveSeed,
            ...result.metadata,
          },
        });
        return {
          assetId: asset.id,
          filePath: asset.filePath,
          filename: asset.filename,
          contentType: asset.contentType,
          providerId: provider.id,
          provenance: asset.provenance,
          width: asset.width,
          height: asset.height,
          operation,
          sceneId: input.scene.id,
          durationSeconds: result.metadata.durationSeconds && typeof result.metadata.durationSeconds === "number" ? result.metadata.durationSeconds : durationSeconds,
          metadata: { model: result.metadata.model ?? model ?? null, seed: effectiveSeed, referenceImages: refs.metadata, keyframe: keyframeMeta },
        };
      },
      generateNarration: async (input) => {
        const text = input.text.trim();
        if (!text) return null;
        const language = input.language ?? brief.language ?? brand.language ?? "pt-BR";
        // Local Piper TTS when installed (offline, MIT) + voice model.
        try {
          const piper = await this.components.resolveBinary("piper");
          if (piper) {
            const statuses = await this.components.status();
            const hasVoice = statuses.some((component) => component.kind === "voice" && component.installed);
            if (hasVoice) {
              const { synthesizeLocalVoiceover } = await import("./audio.js");
              const result = await synthesizeLocalVoiceover(this.components, {
                text,
                language,
                format: "wav",
                authorizeDownloads: false,
                filename: `pipeline-narration-${runId.slice(0, 8)}-v${input.attempt}`,
                workDir,
                signal: ctx.signal,
              });
              const asset = await this.assets.save({
                companyId,
                clientId: spec.clientId ?? null,
                campaignId: spec.campaignId ?? null,
                kind: "audio",
                name: "Narração AI (Piper local)",
                description: text.slice(0, 1000),
                tags: ["pipeline", "narration", "piper", language],
                filePath: result.outputPath,
                filename: result.filename,
                contentType: result.contentType,
                provenance: {
                  source: "local-tts",
                  providerId: "piper",
                  voiceId: result.voiceId,
                  language: result.language,
                  text,
                  pipelineRunId: runId,
                  attempt: input.attempt,
                  license: "MIT (Piper)",
                },
                license: { type: "local-tool", holder: "Piper (MIT)", commercialUse: true, attributionRequired: false },
                status: "draft",
                approved: false,
                createdBy: job.agentId ?? null,
                metadata: { pipelineRunId: runId, attempt: input.attempt, providerId: "piper", voiceId: result.voiceId },
              });
              return {
                filePath: asset.filePath,
                filename: asset.filename,
                contentType: asset.contentType,
                providerId: "piper",
                voiceId: result.voiceId,
                durationSeconds: result.durationSeconds,
              };
            }
          }
        } catch (err) {
          this.logger.warn(`Narração local Piper indisponível: ${errorMessageOf(err)}`);
        }
        // External TTS provider when configured and authorized.
        if (config.externalProvidersEnabled === true) {
          const ttsProviders = listConfiguredProviders(config).filter((provider) => provider.kinds.includes("tts"));
          for (const providerInfo of ttsProviders) {
            try {
              const output = await this.providers.synthesizeSpeech(config, {
                provider: providerInfo.id,
                text,
                language,
                format: "mp3",
              }, {
                companyId,
                jobId: job.id,
                workDir,
                signal: ctx.signal,
                authorizeSpend: spec.authorizeSpend === true,
              });
              const filename = `pipeline-narration-${newId().slice(0, 6)}.${output.contentType.includes("wav") ? "wav" : "mp3"}`;
              const filePath = path.join(workDir, filename);
              await writeFile(filePath, output.bytes);
              const asset = await this.assets.save({
                companyId,
                clientId: spec.clientId ?? null,
                campaignId: spec.campaignId ?? null,
                kind: "audio",
                name: "Narração AI (TTS externo)",
                description: text.slice(0, 1000),
                tags: ["pipeline", "narration", providerInfo.type, language],
                filePath,
                filename,
                contentType: output.contentType,
                provenance: {
                  source: "provider",
                  providerId: output.providerId,
                  model: output.metadata.model ?? null,
                  voiceId: output.metadata.voice ?? null,
                  language,
                  text,
                  pipelineRunId: runId,
                  attempt: input.attempt,
                  ...output.metadata,
                },
                license: { type: "provider-terms", holder: providerInfo.type, commercialUse: null },
                status: "draft",
                approved: false,
                createdBy: job.agentId ?? null,
                metadata: { pipelineRunId: runId, attempt: input.attempt, providerId: output.providerId, ...output.metadata },
              });
              return {
                filePath: asset.filePath,
                filename: asset.filename,
                contentType: asset.contentType,
                providerId: output.providerId,
                voiceId: asString(output.metadata.voice) || null,
              };
            } catch (err) {
              this.logger.warn(`TTS ${providerInfo.id} indisponível: ${errorMessageOf(err)}`);
            }
          }
        }
        return null;
      },
      generateMusicBed: async (input) => {
        const { synthesizeProceduralMusicBed } = await import("./audio.js");
        const filename = `pipeline-music-${runId.slice(0, 8)}-v${input.attempt}.wav`;
        const result = await synthesizeProceduralMusicBed(this.components, {
          workDir,
          filename,
          durationSeconds: input.durationSeconds,
          mood: input.mood,
          signal: ctx.signal,
        });
        const asset = await this.assets.save({
          companyId,
          clientId: spec.clientId ?? null,
          campaignId: spec.campaignId ?? null,
          kind: "audio",
          name: "Trilha original procedural",
          description: `Trilha original gerada localmente (${input.mood ?? "neutra"})`,
          tags: ["pipeline", "music", "original", "procedural"],
          filePath: result.outputPath,
          filename: result.filename,
          contentType: result.contentType,
          provenance: {
            source: "local-procedural-synthesis",
            providerId: "ffmpeg-lavfi",
            mood: input.mood ?? null,
            durationSeconds: result.durationSeconds,
            pipelineRunId: runId,
            attempt: input.attempt,
          },
          license: result.license,
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
          metadata: { pipelineRunId: runId, attempt: input.attempt, providerId: "ffmpeg-lavfi", mood: input.mood ?? null },
        });
        return {
          filePath: asset.filePath,
          filename: asset.filename,
          contentType: asset.contentType,
          providerId: "ffmpeg-lavfi",
          durationSeconds: result.durationSeconds,
          license: asset.license,
        };
      },
      persistStudioProject: async (input) => {
        const existing = input.previousProjectId ? await this.db.getStudioProject(input.previousProjectId) : null;
        const row = await this.persistStudioProjectRow({
          companyId,
          existing: existing && existing.companyId === companyId ? existing : null,
          document: input.document,
          name: input.name,
          kind: input.kind,
          clientId: input.clientId,
          campaignId: input.campaignId,
          status: "review",
          createdBy: job.agentId ?? null,
          note: `pipeline:attempt:${input.attempt}`,
        });
        return { projectId: row.id, version: row.version };
      },
      review: async (input) => {
        const briefText = [
          input.brief.objective,
          input.brief.product ? `Produto: ${input.brief.product}` : "",
          input.brief.offer ? `Oferta: ${input.brief.offer}` : "",
          input.brief.audience ? `Público: ${input.brief.audience}` : "",
          input.brief.tone ? `Tom: ${input.brief.tone}` : "",
          input.brief.mood ? `Atmosfera: ${input.brief.mood}` : "",
          input.brief.requiresPhotorealism ? "Exige fotorrealismo fotográfico." : "",
        ].filter(Boolean).join(". ").slice(0, 3000);
        let sceneDoc: SceneDocument | null = null;
        let sceneAudit: SceneAudit | null = null;
        try {
          const converted = await studioDocumentToSceneDocument(input.document, input.plan, brand, async (source) => {
            const resolved = await this.assets.resolveSource(companyId, source);
            if (!resolved?.bytes?.length) return null;
            const contentType = resolved.contentType ?? "image/png";
            if (!/^image\/(png|jpeg|webp)$/i.test(contentType)) return null;
            return `data:${contentType};base64,${resolved.bytes.toString("base64")}`;
          });
          const prepared = await prepareScene(converted, {
            theme: {
              palette: { ...input.plan.color.palette, ...(input.paletteOverride ?? {}) },
              fonts: { heading: input.plan.typography.headingFont, body: input.plan.typography.bodyFont },
              artDirection: input.plan,
            },
          });
          sceneDoc = prepared.scene;
          sceneAudit = prepared.audit;
        } catch (err) {
          this.logger.warn(`Auditoria de scene graph do Studio falhou (usando revisão só de pixels): ${errorMessageOf(err)}`);
        }
        const evaluated = await this.runFileVisualReview({
          companyId,
          jobId: job.id,
          workDir,
          signal: ctx.signal,
          filePath: input.filePath,
          filename: input.filename,
          contentType: input.contentType,
          brand,
          plan: input.plan,
          scene: sceneDoc,
          audit: sceneAudit,
          brief: briefText,
          expectedText: input.expectedText,
          forbiddenText: input.forbiddenText,
          mandatoryElements: input.mandatoryElements,
          forbiddenElements: input.forbiddenElements,
          expectedWidth: input.document.width,
          expectedHeight: input.document.height,
          expectedDurationSeconds: input.expectedDurationSeconds ?? null,
          expectedFps: input.expectedFps ?? null,
          additionalSceneText: input.additionalSceneText,
          paletteOverride: input.paletteOverride ?? null,
          artifactId: null,
          sceneId: null,
          authorizeSpend: spec.authorizeSpend === true,
          config,
          threshold: input.threshold,
          visionProvider: asString(params.visionProvider),
        });
        const report = evaluated.report;
        const outcome: PipelineReviewOutcome = {
          passed: report.passed && report.score >= input.threshold && report.criticalFailures.length === 0,
          score: Math.round(report.score),
          threshold: report.threshold,
          criticalFailures: report.criticalFailures.map((failure) => ({ code: failure.code, message: failure.message })),
          suggestions: report.suggestions,
          rubric: report.rubric as unknown as JsonObject,
          dimensions: (report.dimensions ?? {}) as unknown as JsonObject,
          methods: report.methods as unknown as JsonObject,
          visualReviewId: evaluated.reviewId,
          limitations: report.limitations,
        };
        return outcome;
      },
      deliver: async (input) => {
        const artifact = await this.artifacts.registerFile({
          sourcePath: input.filePath,
          filename: input.filename,
          contentType: input.contentType,
          context: {
            companyId,
            issueId: job.issueId,
            jobId: job.id,
            runId: job.runId,
            agentId: job.agentId,
          },
          metadata: {
            tool: TOOLS.productionRun,
            pipelineRunId: runId,
            pipelineStatus: "delivered",
            attempt: input.attempt,
            studioProjectId: input.projectId,
            artDirectionId: input.plan.id ?? null,
            score: input.review.score,
            threshold: input.review.threshold,
            visualReviewId: input.review.visualReviewId ?? null,
            visualReview: {
              passed: input.review.passed,
              score: input.review.score,
              threshold: input.review.threshold,
              criticalFailures: input.review.criticalFailures,
              suggestions: input.review.suggestions,
              rubric: input.review.rubric ?? {},
              dimensions: input.review.dimensions ?? {},
              methods: input.review.methods ?? {},
              limitations: input.review.limitations ?? [],
            },
            brief: input.brief as unknown as JsonObject,
            summary: studioDocumentSummary(input.document),
            exactFidelityElements: ["typography", "logo", "product-photo", "cta"],
            qualityGate: "score >= threshold + zero falhas críticas + revisão multimodal obrigatória quando exigida",
            videoMode: input.videoMode ?? null,
            storyboard: input.storyboard ?? null,
            orchestrationPlan: input.orchestrationPlan ?? null,
            editPlan: input.editPlan ?? null,
            lineage: input.lineage ?? null,
            memory: input.memory ?? null,
            ...(input.metadata ?? {}),
          },
          reviewState: "pending_approval",
        });
        const sidecars: Array<{ role: string; artifactId: string; filename: string }> = [];
        for (const sidecar of input.sidecars ?? []) {
          try {
            const extra = await this.artifacts.registerFile({
              sourcePath: sidecar.filePath,
              filename: sidecar.filename,
              contentType: sidecar.contentType,
              context: {
                companyId,
                issueId: job.issueId,
                jobId: job.id,
                runId: job.runId,
                agentId: job.agentId,
              },
              metadata: {
                tool: TOOLS.productionRun,
                pipelineRunId: runId,
                sidecarRole: sidecar.role,
                parentArtifactId: artifact.id,
                studioProjectId: input.projectId,
                ...(sidecar.metadata ?? {}),
              },
              reviewState: "pending_approval",
            });
            sidecars.push({ role: sidecar.role, artifactId: extra.id, filename: extra.filename });
          } catch (err) {
            this.logger.warn(`Falha ao registrar arquivo auxiliar ${sidecar.filename}: ${errorMessageOf(err)}`);
          }
        }
        return {
          artifactId: artifact.id,
          filename: artifact.filename,
          attachmentId: artifact.attachmentId,
          workProductId: artifact.workProductId,
          ...(sidecars.length > 0 ? { sidecars } : {}),
        };
      },
      resolveStudioSource: studioResolver,
      renderVideo: async (input) => {
        const slug = input.document.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-").slice(0, 40) || "creative";
        const filename = `pipeline-${slug}-v${input.attempt}.mp4`;
        const outputPath = path.join(input.workDir, filename);
        const storyboard = input.storyboard ?? null;
        const mode = input.mode ?? (input.clips && input.clips.length > 0 ? "generative" : "programmatic");
        if (storyboard && input.clips && input.clips.length > 0) {
          await ctx.report(55, "Montando vídeo generativo (clipes + transições + áudio)");
          const assembled = await assembleVideoClips({
            clips: input.clips,
            storyboard,
            width: storyboard.width,
            height: storyboard.height,
            fps: storyboard.fps,
            components: this.components,
            outputPath,
            workDir: input.workDir,
            narrationPath: input.narrationPath ?? null,
            musicPath: input.musicPath ?? null,
            subtitlesEnabled: input.subtitlesEnabled !== false,
            signal: ctx.signal,
            onProgress: (percent, label) => { void ctx.report(Math.max(55, Math.min(92, percent)), label); },
          });
          return {
            outputPath,
            filename,
            contentType: "video/mp4",
            width: assembled.width,
            height: assembled.height,
            fps: assembled.fps,
            durationMs: Math.round(assembled.durationSeconds * 1000),
            frames: Math.max(1, Math.round(assembled.durationSeconds * assembled.fps)),
            missingAssets: [],
            mode: "generative",
            srt: assembled.srt,
            vtt: assembled.vtt,
            codec: assembled.codec as unknown as JsonObject,
            audioTracks: { narration: Boolean(input.narrationPath), music: Boolean(input.musicPath), mode: "generative-clips" },
            subtitles: {
              enabled: input.subtitlesEnabled !== false,
              cueCount: storyboard.subtitles?.cues?.length ?? 0,
              burnedIn: input.subtitlesEnabled !== false && (storyboard.subtitles?.cues?.length ?? 0) > 0,
            },
            sceneSnapshots: assembled.sceneSnapshots as unknown as JsonObject[],
          };
        }
        if (storyboard) {
          const brandForRender = input.brand ?? brand;
          const planForRender = input.plan ?? buildArtDirection({
            companyId,
            brand: brandForRender,
            brief: { objective: input.document.name || "Vídeo promocional" },
          });
          const missingAssets: string[] = [];
          const imageResolver = this.sceneImageResolver(companyId, input.workDir);
          for (const scene of storyboard.scenes) {
            if (!scene.backgroundImage) continue;
            const resolved = await imageResolver(scene.backgroundImage as unknown, scene.id).catch(() => null);
            if (!resolved) missingAssets.push(scene.id);
          }
          if (!storyboard.subtitles.cues || storyboard.subtitles.cues.length === 0) {
            storyboard.subtitles.cues = buildCuesFromScenes(storyboard.scenes);
          }
          await ctx.report(55, mode === "generative" ? "Renderizando cenas e montando vídeo híbrido" : "Renderizando vídeo multicenas com Skia + FFmpeg");
          const rendered = await renderStoryboardFrames({
            storyboard,
            plan: planForRender,
            brand: brandForRender,
            workDir: input.workDir,
            components: this.components,
            outputPath,
            format: "mp4",
            quality: "standard",
            narrationPath: input.narrationPath ?? null,
            musicPath: input.musicPath ?? null,
            signal: ctx.signal,
            onProgress: (percent, label) => { void ctx.report(Math.max(55, Math.min(92, percent)), label); },
            resolveImage: imageResolver,
            logoImage: input.logoImage ?? null,
            productImage: input.productImage ?? null,
          });
          return {
            outputPath,
            filename,
            contentType: "video/mp4",
            width: rendered.width,
            height: rendered.height,
            fps: rendered.fps,
            durationMs: Math.round(rendered.durationSeconds * 1000),
            frames: rendered.framesRendered,
            missingAssets,
            mode: mode === "hybrid" ? "hybrid" : "programmatic",
            srt: rendered.srt,
            vtt: rendered.vtt,
            codec: rendered.codec as unknown as JsonObject,
            audioTracks: { narration: Boolean(input.narrationPath), music: Boolean(input.musicPath) },
            subtitles: {
              enabled: storyboard.subtitles?.enabled !== false,
              cueCount: storyboard.subtitles.cues.length,
              burnedIn: storyboard.subtitles.enabled !== false && storyboard.subtitles.cues.length > 0,
            },
            sceneSnapshots: rendered.sceneSnapshots as unknown as JsonObject[],
          };
        }
        await ctx.report(55, "Renderizando vídeo com Skia + FFmpeg");
        const rendered = await renderStudioVideo(input.document, {
          resolver: studioResolver,
          components: this.components,
          workDir: input.workDir,
          outputPath,
          format: "mp4",
          fps: input.document.fps,
          durationMs: input.document.durationMs,
          signal: ctx.signal,
          onProgress: (progress, label) => ctx.report(Math.max(55, Math.min(84, progress)), label),
        });
        return {
          outputPath,
          filename,
          contentType: rendered.contentType,
          width: rendered.width,
          height: rendered.height,
          fps: rendered.fps,
          durationMs: rendered.durationMs,
          frames: rendered.frames,
          missingAssets: rendered.missingAssets,
          mode: "programmatic",
          audioTracks: { narration: Boolean(input.narrationPath), music: Boolean(input.musicPath) },
        };
      },
      remainingCostCents: async (run) => {
        const maxCost = run.maxCostCents > 0 ? run.maxCostCents : (config.maxCostCentsPerJob ?? 0);
        const used = job.id ? (await this.db.listProviderUsage(job.id)).filter((row) => row.status === "succeeded").reduce((sum, row) => sum + (row.costCents ?? 0), 0) : 0;
        return Math.max(0, maxCost - used);
      },
      usedCostCents: async () => {
        if (!job.id) return 0;
        const usage = await this.db.listProviderUsage(job.id);
        return usage.filter((row) => row.status === "succeeded").reduce((sum, row) => sum + (row.costCents ?? 0), 0);
      },
    };
    const result = await executeProductionPipeline(runtime, {
      runId,
      name,
      brief: params.brief ?? params,
      spec: {
        ...(asRecord(params.spec)),
        ...(spec.editOfRunId ? { editOfRunId: spec.editOfRunId } : {}),
        ...(spec.editInstruction ? { editInstruction: spec.editInstruction } : {}),
      },
      issueId: job.issueId,
      projectId,
      db: this.db,
      editBase,
    });
    return JSON.parse(JSON.stringify(result)) as JsonObject;
  }

  // -------------------------------------------------------------------------
  // ReaVideo audiovisual intelligence integration (fb28)
  // -------------------------------------------------------------------------

  private async requireReaVideoRuntime(): Promise<ReaVideoRuntime> {
    const runtime = await this.components.resolveReaVideo();
    if (!runtime) {
      throw new CreativeError(
        "component_required",
        "O componente ReaVideo não está instalado. Instale-o com creative_components_install(componentId=\"reavideo\", authorize=true) após confirmar o tamanho (~720 MB) e as licenças (Apache-2.0 no ReaVideo; pesos/modelos com licenças próprias). A análise local não exige API externa.",
        { componentId: "reavideo", requiresAuthorization: true, catalogEntry: "reavideo" },
      );
    }
    return runtime;
  }

  private videoIsAllowedType(contentType: string, filename: string): boolean {
    if (/^video\//i.test(contentType)) return true;
    return /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(filename);
  }

  private async assertReferenceAuthorization(params: Record<string, unknown>, asset?: CreativeAssetRow | null): Promise<void> {
    if (params.authorizedUse === true) return;
    const authorized = asRecord(asset?.metadata).referenceAuthorized === true;
    if (authorized) return;
    throw new CreativeError(
      "reference_authorization_required",
      "Confirme que você tem autorização para analisar/importar este vídeo de referência (authorizedUse=true). Referências devem ser usadas para compreender técnicas e produzir materiais originais, sem copiar conteúdo protegido.",
      { requires: "authorizedUse=true" },
    );
  }

  private async resolveVideoSourceForEngine(
    companyId: string,
    params: Record<string, unknown>,
    workDir: string,
    scope: { clientId: string | null; campaignId: string | null },
  ): Promise<{ filePath: string; filename: string; contentType: string; byteSize: number; sha256: string; assetId: string | null; artifactId: string | null; attachmentId: string | null }> {
    const sourceRecord = asRecord(params.source);
    const assetId = asString(params.assetId) ?? asString(sourceRecord.assetId);
    if (assetId) {
      const asset = await this.db.getAsset(assetId);
      if (!asset || asset.companyId !== companyId) throw new CreativeError("asset_not_found", `Ativo de vídeo não encontrado: ${assetId}`);
      if (asset.clientId && asset.clientId !== scope.clientId) {
        throw new CreativeError("reference_cross_client_forbidden", "O vídeo de referência pertence a outro cliente e não pode ser analisado neste escopo.", { assetId, assetClientId: asset.clientId, requestedClientId: scope.clientId });
      }
      if (asset.campaignId && asset.campaignId !== scope.campaignId) {
        throw new CreativeError("reference_cross_campaign_forbidden", "O vídeo de referência pertence a outra campanha/escopo e não pode ser analisado aqui.", { assetId, assetCampaignId: asset.campaignId, requestedCampaignId: scope.campaignId });
      }
      if (!this.videoIsAllowedType(asset.contentType, asset.filename)) {
        throw new CreativeError("video_required", "O ativo informado não é um vídeo suportado (MP4/WebM/MOV/MKV/AVI).", { assetId, contentType: asset.contentType });
      }
      const info = await stat(asset.filePath).catch(() => null);
      if (!info || !info.isFile()) throw new CreativeError("video_file_missing", "Arquivo do vídeo de referência não está mais disponível no disco.", { assetId });
      return { filePath: asset.filePath, filename: asset.filename, contentType: asset.contentType, byteSize: info.size, sha256: asset.sha256, assetId: asset.id, artifactId: null, attachmentId: null };
    }
    const sourceInput = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!sourceInput) throw new CreativeError("source_required", "Informe um vídeo de referência: assetId ou source (attachmentId, artifactId, filePath ou dataBase64).");
    const resolved = await resolveSource(sourceInput, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
    if (!this.videoIsAllowedType(resolved.contentType, resolved.filename)) {
      throw new CreativeError("video_required", "A origem informada não é um vídeo suportado (MP4/WebM/MOV/MKV/AVI).", { filename: resolved.filename, contentType: resolved.contentType });
    }
    const bytes = await readFile(resolved.filePath);
    const sha256 = resolved.sha256 || sha256Hex(bytes);
    if (bytes.length > 512 * 1024 * 1024) throw new CreativeError("video_too_large", "Vídeo de referência excede 512 MB.");
    return { filePath: resolved.filePath, filename: resolved.filename, contentType: resolved.contentType, byteSize: bytes.length, sha256, assetId: null, artifactId: resolved.artifactId ?? null, attachmentId: resolved.attachmentId ?? null };
  }

  private videoAnalysisOptions(params: Record<string, unknown>, kind: "analysis" | "decompose"): JsonObject {
    const raw = asRecord(params.options);
    const languageRaw = asString(params.language) ?? asString(raw.language) ?? "pt";
    const language = ["pt", "en", "es", "zh"].includes(languageRaw) ? languageRaw : "pt";
    const ocrLangRaw = asString(params.ocrLang) ?? asString(raw.ocrLang);
    return {
      language,
      ocr: params.noOcr === true ? false : raw.ocr !== false,
      ocrLang: ocrLangRaw && ["zh", "en", "ja", "ko"].includes(ocrLangRaw) ? ocrLangRaw : (language === "zh" ? "zh" : "en"),
      packaging: params.packaging === false ? false : raw.packaging !== false,
      stems: params.stems === false ? false : raw.stems !== false,
      moments: params.moments === true || raw.moments === true,
      asr: false,
      useGateway: kind === "analysis" && (params.useGateway === true || params.multimodal === true || raw.useGateway === true),
      providerId: asString(params.providerId) ?? asString(raw.providerId) ?? null,
      model: asString(params.model) ?? asString(raw.model) ?? null,
      authorizeSpend: params.authorizeSpend === true || raw.authorizeSpend === true,
      question: asString(params.question) ?? asString(raw.question) ?? null,
      maxImages: Math.max(1, Math.min(6, Math.round(asNumber(params.maxImages) ?? asNumber(raw.maxImages) ?? 4))),
      force: params.force === true || raw.force === true,
      approved: params.approved !== false && raw.approved !== false,
      importSource: raw.importSource !== false,
    };
  }

  private async createVideoAnalysisRow(input: {
    companyId: string;
    clientId: string | null;
    campaignId: string | null;
    issueId: string | null;
    sourceAssetId: string | null;
    sourceArtifactId: string | null;
    kind: string;
    options: JsonObject;
    createdBy: string | null;
  }): Promise<VideoAnalysisRow> {
    const now = nowIso();
    const row: VideoAnalysisRow = {
      id: newId(),
      companyId: input.companyId,
      clientId: input.clientId,
      campaignId: input.campaignId,
      issueId: input.issueId,
      sourceAssetId: input.sourceAssetId,
      sourceArtifactId: input.sourceArtifactId,
      sourceSha256: "",
      sourceFilename: "",
      sourceContentType: "video/mp4",
      durationMs: null,
      width: null,
      height: null,
      fps: null,
      kind: input.kind,
      status: "queued",
      language: asString(input.options.language) ?? "pt",
      options: input.options,
      summary: {},
      knowledge: {},
      semantic: {},
      limitations: [],
      packageDir: "",
      videoMdAssetId: null,
      breakdownAssetId: null,
      reportAssetId: null,
      storyboardAssetId: null,
      timelineAssetId: null,
      keyframes: [],
      artifacts: {},
      providerIds: [],
      costCents: 0,
      error: null,
      errorCode: null,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };
    await this.db.insertVideoAnalysis(row);
    return row;
  }

  private async loadVideoAnalysisRow(companyId: string, analysisId: string, options: { checkScope?: { clientId?: string | null; campaignId?: string | null } } = {}): Promise<VideoAnalysisRow> {
    const row = await this.db.getVideoAnalysis(analysisId);
    if (!row || row.companyId !== companyId) throw new CreativeError("video_analysis_not_found", `Análise audiovisual não encontrada: ${analysisId}`);
    if (options.checkScope) {
      const clientId = options.checkScope.clientId ?? null;
      const campaignId = options.checkScope.campaignId ?? null;
      if (row.clientId && options.checkScope.clientId !== undefined && row.clientId !== clientId) {
        throw new CreativeError("reference_cross_client_forbidden", "Análise pertencente a outro cliente não pode ser acessada neste escopo.", { analysisId, analysisClientId: row.clientId });
      }
      if (row.campaignId && options.checkScope.campaignId !== undefined && row.campaignId !== campaignId) {
        throw new CreativeError("reference_cross_campaign_forbidden", "Análise pertencente a outra campanha não pode ser acessada neste escopo.", { analysisId, analysisCampaignId: row.campaignId });
      }
    }
    return row;
  }

  private videoAnalysisPublicPayload(row: VideoAnalysisRow, knowledge?: ReaVideoKnowledge | null, includeFull = false): JsonObject {
    const k = knowledge ?? (Object.keys(row.knowledge).length > 0 ? row.knowledge as unknown as ReaVideoKnowledge : null);
    const semantic = asRecord(row.semantic);
    const artifacts = asRecord(row.artifacts);
    return {
      analysisId: row.id,
      status: row.status,
      kind: row.kind,
      companyId: row.companyId,
      clientId: row.clientId,
      campaignId: row.campaignId,
      source: {
        filename: row.sourceFilename,
        sha256: row.sourceSha256,
        contentType: row.sourceContentType,
        durationSeconds: row.durationMs === null ? null : Math.round((row.durationMs / 1000) * 100) / 100,
        width: row.width,
        height: row.height,
        fps: row.fps,
        assetId: row.sourceAssetId,
        artifactId: row.sourceArtifactId,
      },
      summary: row.summary,
      verdict: k?.verdict ?? null,
      shots: k ? k.shots.map((shot) => ({
        id: shot.id,
        index: shot.index,
        startSeconds: shot.startSeconds,
        endSeconds: shot.endSeconds,
        durationSeconds: shot.durationSeconds,
        productionMethod: shot.productionMethod,
        description: shot.description,
        narrative: shot.narrative,
        camera: shot.camera,
        lighting: shot.lighting,
        composition: shot.composition,
        visualStyle: shot.visualStyle,
        overlays: shot.overlays,
        onScreenText: shot.onScreenText,
        keyframes: shot.keyframes,
        assets: shot.assets,
        productionTechniques: shot.productionTechniques,
        prompts: shot.prompts,
        evidence: shot.evidence,
      })) : asArray(asRecord(row.summary).shots),
      narrative: k?.narrative ?? null,
      cast: k?.cast ?? null,
      audio: k?.audio ?? null,
      packaging: k ? { counts: k.packaging.counts, cueCount: k.packaging.textCues.length, summary: k.packaging.summary, files: k.packaging.files } : null,
      creativeGuidance: k?.creativeGuidance ?? null,
      evidence: k?.evidence?.slice(0, 60) ?? [],
      inferences: k?.inferences?.slice(0, 60) ?? [],
      evidencePolicy: {
        observedAndMeasured: "Campo evidence/kind=measured|observed com fonte e confiança.",
        inferred: "Campo inferences/productionMethod.evidenceType=inferred com probabilidade/confiança.",
        note: "Método de produção por ferramentas determinísticas é inferência probabilística; revisão multimodal/agente é observada e fundida com evidência.",
      },
      semantic: {
        status: textValue(semantic.status) || "not_requested",
        method: textValue(semantic.method) || null,
        providerId: textValue(semantic.providerId) || null,
        model: textValue(semantic.model) || null,
        reason: textValue(semantic.reason) || null,
        appliedToReaVideo: semantic.appliedToReaVideo === true,
        overview: semantic.overview ?? null,
        techniques: semantic.techniques ?? [],
        originalScenePrompts: semantic.originalScenePrompts ?? [],
        cast: semantic.cast ?? null,
      },
      artifacts,
      assets: {
        sourceAssetId: row.sourceAssetId,
        videoMdAssetId: row.videoMdAssetId,
        breakdownAssetId: row.breakdownAssetId,
        reportAssetId: row.reportAssetId,
        storyboardAssetId: row.storyboardAssetId,
        timelineAssetId: row.timelineAssetId,
        keyframes: row.keyframes,
        ...asRecord(artifacts.assets),
      },
      memoryId: textValue(artifacts.memoryId) || null,
      packageDir: row.packageDir,
      limitations: row.limitations,
      providerIds: row.providerIds,
      costCents: row.costCents,
      cached: Boolean(artifacts.cachedFromAnalysisId),
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      completedAt: row.completedAt,
      ...(includeFull ? { knowledge: k as unknown as JsonObject, semanticData: semantic } : {}),
    };
  }

  private async registerReaVideoPackageAsset(input: {
    companyId: string;
    clientId: string | null;
    campaignId: string | null;
    packageDir: string;
    relativePath: string;
    kind: string;
    name: string;
    contentType?: string;
    tags: string[];
    approved: boolean;
    analysisId: string;
    sourceSha256: string;
    license?: JsonObject;
    metadata?: JsonObject;
  }): Promise<CreativeAssetRow | null> {
    const resolved = path.resolve(input.packageDir, input.relativePath);
    if (!resolved.startsWith(path.resolve(input.packageDir) + path.sep)) return null;
    const bytes = await readFile(resolved).catch(() => null);
    if (!bytes?.length) return null;
    const filename = path.basename(resolved);
    try {
      return await this.assets.save({
        companyId: input.companyId,
        clientId: input.clientId,
        campaignId: input.campaignId,
        kind: input.kind,
        name: input.name.slice(0, 180),
        filename,
        bytes,
        contentType: input.contentType,
        tags: ["reavideo", ...input.tags],
        status: input.approved ? "approved" : "draft",
        approved: input.approved,
        metadata: { analysisId: input.analysisId, packagePath: input.relativePath, sourceVideoSha256: input.sourceSha256, ...(input.metadata ?? {}) },
        provenance: {
          source: "reavideo",
          tool: "creative_video_analyze",
          analysisId: input.analysisId,
          sourceVideoSha256: input.sourceSha256,
          reaVideoCommit: "fc2879f92e7392311aa312bbba2fe5c1a7c30362",
        },
        license: input.license ?? {
          type: "analysis-derived",
          holder: "SquadIA",
          restrictions: "Conhecimento/artefato derivado de referência autorizada; não reutilizar conteúdo protegido da obra original.",
          commercialUse: true,
          attributionRequired: false,
        },
      });
    } catch (err) {
      this.logger.warn(`Falha ao salvar ativo ReaVideo ${input.relativePath}: ${errorMessageOf(err)}`);
      return null;
    }
  }

  private async registerReaVideoArtifact(input: {
    companyId: string;
    jobId: string | null;
    issueId: string | null;
    agentId: string | null;
    packageDir: string;
    relativePath: string;
    filename?: string;
    contentType: string;
    metadata?: JsonObject;
  }): Promise<JsonObject | null> {
    const resolved = path.resolve(input.packageDir, input.relativePath);
    if (!resolved.startsWith(path.resolve(input.packageDir) + path.sep)) return null;
    const info = await stat(resolved).catch(() => null);
    if (!info?.isFile() || info.size <= 0) return null;
    try {
      const artifact = await this.artifacts.registerFile({
        sourcePath: resolved,
        filename: input.filename ?? path.basename(resolved),
        contentType: input.contentType,
        context: { companyId: input.companyId, issueId: input.issueId, jobId: input.jobId, runId: null, agentId: input.agentId },
        metadata: { tool: "creative_video_analyze", ...(input.metadata ?? {}) },
      });
      return artifactSummary(artifact);
    } catch (err) {
      this.logger.warn(`Falha ao registrar artefato ReaVideo ${input.relativePath}: ${errorMessageOf(err)}`);
      return null;
    }
  }

  private async runReaVideoAnalysisCore(input: {
    companyId: string;
    clientId: string | null;
    campaignId: string | null;
    jobId: string | null;
    issueId: string | null;
    agentId: string | null;
    workDir: string;
    signal?: AbortSignal;
    report?: (percent: number, label: string) => Promise<void>;
    row: VideoAnalysisRow;
    kind: "analysis" | "decompose";
    sourceParams: Record<string, unknown>;
    options: JsonObject;
    createdBy: string | null;
  }): Promise<{ row: VideoAnalysisRow; knowledge: ReaVideoKnowledge; cached: boolean }> {
    const { companyId, kind, options } = input;
    let row = input.row;
    const report = async (percent: number, label: string) => {
      if (input.report) await input.report(percent, label).catch(() => undefined);
    };
    const runtime = await this.requireReaVideoRuntime();
    await report(3, "Resolvendo vídeo de referência");
    const source = await this.resolveVideoSourceForEngine(companyId, input.sourceParams, input.workDir, { clientId: row.clientId, campaignId: row.campaignId });
    let probe: MediaProbe | null = null;
    try {
      probe = await probeMedia(source.filePath, this.components, { signal: input.signal, allowDownload: false });
    } catch (err) {
      this.logger.warn(`Probe do vídeo de referência falhou: ${errorMessageOf(err)}`);
    }
    const width = typeof probe?.video?.width === "number" ? probe.video.width : null;
    const height = typeof probe?.video?.height === "number" ? probe.video.height : null;
    const fps = typeof probe?.video?.fps === "number" ? probe.video.fps : null;
    const durationMs = typeof probe?.durationSeconds === "number" ? Math.round(probe.durationSeconds * 1000) : null;
    const now = nowIso();
    await this.db.updateVideoAnalysis(row.id, {
      status: "running",
      sourceAssetId: source.assetId ?? row.sourceAssetId,
      sourceArtifactId: source.artifactId ?? row.sourceArtifactId,
      sourceSha256: source.sha256,
      sourceFilename: source.filename,
      sourceContentType: source.contentType,
      durationMs,
      width,
      height,
      fps,
      updatedAt: now,
    });
    row = { ...row, status: "running", sourceSha256: source.sha256, sourceFilename: source.filename, sourceContentType: source.contentType, durationMs, width, height, fps, sourceAssetId: source.assetId ?? row.sourceAssetId };

    // Cache by source SHA-256 + exact client/campaign isolation + requested kind/semantic mode.
    const force = options.force === true;
    if (!force) {
      const candidates = await this.db.listVideoAnalyses({ companyId, sourceSha256: source.sha256, limit: 100 });
      const useGateway = options.useGateway === true;
      const usable: VideoAnalysisRow[] = [];
      for (const candidate of candidates) {
        if (candidate.id === row.id || candidate.status !== "succeeded") continue;
        if (candidate.clientId !== row.clientId || candidate.campaignId !== row.campaignId) continue;
        if (kind === "analysis") {
          if (candidate.kind !== "analysis") continue;
          if (useGateway) {
            const semantic = asRecord(candidate.semantic);
            if (textValue(semantic.status) !== "available") continue;
            const requestedProvider = textValue(options.providerId);
            const requestedModel = textValue(options.model);
            if (requestedProvider && textValue(semantic.providerId) !== requestedProvider) continue;
            if (requestedModel && textValue(semantic.model) !== requestedModel) continue;
          }
        }
        if (!candidate.packageDir) continue;
        const breakdownOk = await stat(path.join(candidate.packageDir, "breakdown.json")).then((info) => info.isFile()).catch(() => false);
        if (breakdownOk) usable.push(candidate);
      }
      const cached = usable.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (cached) {
        await report(40, "Reutilizando análise ReaVideo em cache para o mesmo vídeo/escopo");
        const artifacts = { ...cached.artifacts, cachedFromAnalysisId: cached.id };
        await this.db.updateVideoAnalysis(row.id, {
          status: "succeeded",
          sourceAssetId: row.sourceAssetId ?? cached.sourceAssetId,
          sourceSha256: cached.sourceSha256,
          sourceFilename: cached.sourceFilename,
          sourceContentType: cached.sourceContentType,
          durationMs: cached.durationMs,
          width: cached.width,
          height: cached.height,
          fps: cached.fps,
          language: cached.language,
          summary: cached.summary,
          knowledge: cached.knowledge,
          semantic: cached.semantic,
          limitations: cached.limitations,
          packageDir: cached.packageDir,
          videoMdAssetId: cached.videoMdAssetId,
          breakdownAssetId: cached.breakdownAssetId,
          reportAssetId: cached.reportAssetId,
          storyboardAssetId: cached.storyboardAssetId,
          timelineAssetId: cached.timelineAssetId,
          keyframes: cached.keyframes,
          artifacts,
          providerIds: cached.providerIds,
          costCents: 0,
          error: null,
          errorCode: null,
          updatedAt: nowIso(),
          completedAt: nowIso(),
        });
        const updated = (await this.db.getVideoAnalysis(row.id)) ?? { ...row, status: "succeeded", completedAt: nowIso() };
        return { row: updated, knowledge: cached.knowledge as unknown as ReaVideoKnowledge, cached: true };
      }
    }

    const packageDir = path.join(this.layout.root, "reavideo", safeSegment(companyId, "company"), row.id);
    await mkdir(packageDir, { recursive: true });
    if (force) await rm(packageDir, { recursive: true, force: true }).catch(() => undefined);
    await mkdir(packageDir, { recursive: true });
    await this.db.updateVideoAnalysis(row.id, { packageDir, updatedAt: nowIso() });
    row = { ...row, packageDir };

    let ffmpeg = await this.components.resolveBinary("ffmpeg");
    if (!ffmpeg) {
      try {
        ffmpeg = await this.components.ensureBinary("ffmpeg", { signal: input.signal, allowDownload: false });
      } catch {
        throw new CreativeError("component_required", "FFmpeg é necessário para o ReaVideo. Instale o componente ffmpeg.", { componentId: "ffmpeg" });
      }
    }
    const reportLanguage = textValue(options.language) === "zh" ? "zh" : "en";
    const semanticLanguage = textValue(options.language) === "pt" ? "pt" : reportLanguage;
    const args = ["decompose", source.filePath, "-o", packageDir, "--lang", reportLanguage, "--no-vlm"];
    if (options.ocr === false) args.push("--no-ocr");
    else if (textValue(options.ocrLang)) args.push("--ocr-lang", textValue(options.ocrLang));
    if (options.packaging === false) args.push("--no-packaging");
    if (options.stems === false) args.push("--no-stems");
    if (options.moments !== true) args.push("--no-moments");
    args.push("--no-asr", "--no-speakers");

    await report(8, "Executando análise determinística local (ReaVideo/ONNX)");
    const ffmpegDir = path.dirname(ffmpeg.path);
    const runtimeHome = path.join(this.layout.root, "reavideo", safeSegment(companyId, "company"), "home");
    await mkdir(runtimeHome, { recursive: true });
    let progress = 10;
    const result = await runReaVideoCli(runtime, args, {
      cwd: packageDir,
      signal: input.signal,
      timeoutMs: Math.max(60_000, (asNumber(options.timeoutSeconds) ?? 900) * 1000),
      env: {
        PATH: `${ffmpegDir}${path.delimiter}${process.env.PATH ?? ""}`,
        REA_VIDEO_HOME: runtimeHome,
        ...(textValue(options.ocrLang) ? { REA_OCR_LANG: textValue(options.ocrLang) } : {}),
      },
      onLine: (line) => {
        if (/detected \d+ shots/i.test(line)) progress = Math.max(progress, 16);
        else if (/separating stems/i.test(line)) progress = Math.max(progress, 23);
        else if (/packaging layer/i.test(line)) progress = Math.max(progress, 30);
        else if (/rendered shots/i.test(line)) progress = Math.max(progress, 74);
        else if (/done in/i.test(line)) progress = Math.max(progress, 88);
        else if (/shot_\d+/i.test(line)) progress = Math.min(68, progress + 3);
        if (progress > 10 && progress < 88) void report(progress, "ReaVideo analisando cenas, áudio e packaging").catch(() => undefined);
      },
    });
    void result;
    await report(88, "Consolidando breakdown e evidenças");
    let breakdown = await readBreakdownJson(packageDir);
    let knowledge = parseBreakdownToKnowledge(breakdown, { analysisId: row.id, language: reportLanguage });
    let semanticPayload: JsonObject = { schema: "squadia.video-semantic.v1", status: "not_requested", method: "provider-gateway" };
    const limitations = new Set<string>(knowledge.limitations);
    const providerIds: string[] = [];
    let costCents = 0;

    if (kind === "analysis" && options.useGateway === true) {
      await report(90, "Enriquecendo com análise multimodal via Provider Gateway");
      try {
        const config = await this.loadConfig(companyId);
        const images = await imageFilesFromPackage(packageDir, knowledge, { maxImages: Math.max(1, Math.min(6, Math.round(asNumber(options.maxImages) ?? 4))) });
        if (images.length === 0) {
          throw new CreativeError("reavideo_no_frames", "Não há keyframes/imagens disponíveis para a análise multimodal.");
        }
        const { systemPrompt, prompt } = buildSemanticPrompt({
          knowledge,
          imageLabels: images.map((image) => ({ slot: image.slot, kind: image.kind, label: image.label, shotId: image.shotId })),
          language: semanticLanguage,
          question: asString(options.question) ?? undefined,
        });
        const response = await this.gateway.analyzeImages(config, {
          prompt,
          systemPrompt,
          images: images.map((image) => ({ bytes: image.bytes, filename: path.basename(image.filePath), contentType: image.contentType })),
          providerId: asString(options.providerId) ?? undefined,
          model: asString(options.model) ?? undefined,
          maxTokens: 3200,
          authorizeSpend: options.authorizeSpend === true,
          responseSchema: VIDEO_SEMANTIC_JSON_SCHEMA,
        }, {
          companyId,
          jobId: input.jobId,
          workDir: packageDir,
          signal: input.signal,
          authorizeSpend: options.authorizeSpend === true,
        });
        const parsed = this.parseJsonRecord(response.text);
        if (!parsed) {
          semanticPayload = { schema: "squadia.video-semantic.v1", status: "failed", method: "provider-gateway", providerId: response.providerId, model: response.model, reason: "invalid_json_response" };
          limitations.add("Revisão multimodal configurada, mas o modelo não retornou JSON estruturado válido; mantida a análise determinística local.");
        } else {
          const normalized = normalizeSemanticAnalysis(parsed, knowledge);
          semanticPayload = {
            ...normalized,
            status: "available",
            providerId: response.providerId,
            providerType: response.providerType,
            model: response.model,
            metadata: response.metadata,
            appliedToReaVideo: false,
          };
          providerIds.push(response.providerId);
          const answers = semanticToReviewAnswers(normalized, knowledge);
          if (answers) {
            const reviewer = `squadia-gateway:${response.providerId}:${response.model}`;
            const answersPath = path.join(packageDir, "squadia_review_answers.json");
            await writeFile(answersPath, JSON.stringify({ ...answers, by: reviewer }, null, 2), "utf8");
            try {
              const applied = await runReaVideoCli(runtime, ["apply-review", packageDir, answersPath, "--by", reviewer, "--lang", reportLanguage], {
                cwd: packageDir,
                signal: input.signal,
                timeoutMs: 120_000,
                env: { PATH: `${ffmpegDir}${path.delimiter}${process.env.PATH ?? ""}`, REA_VIDEO_HOME: runtimeHome },
              });
              const appliedSummary = (applied.stdout || "").trim().split(/\r?\n/).slice(-4).join(" | ");
              semanticPayload.appliedToReaVideo = true;
              semanticPayload.applySummary = appliedSummary.slice(0, 500);
              breakdown = await readBreakdownJson(packageDir);
              knowledge = parseBreakdownToKnowledge(breakdown, { analysisId: row.id, language: reportLanguage });
              knowledge = mergeSemanticIntoKnowledge(knowledge, semanticPayload);
            } catch (err) {
              semanticPayload.applyError = errorMessageOf(err).slice(0, 400);
              limitations.add(`Revisão multimodal obtida, mas não foi possível aplicar ao pacote ReaVideo (${errorMessageOf(err).slice(0, 160)}); dados semânticos preservados no SquadIA.`);
              knowledge = mergeSemanticIntoKnowledge(knowledge, semanticPayload);
            }
          } else {
            semanticPayload.status = "parsed";
            knowledge = mergeSemanticIntoKnowledge(knowledge, semanticPayload);
            limitations.add("Revisão multimodal obteve dados semânticos sem probabilidades de método suficientes para alterar o veredito do ReaVideo; conhecimentos adicionais foram preservados.");
          }
          for (const limitation of asArray(asRecord(semanticPayload.overview).limitations)) {
            const value = textValue(limitation);
            if (value) limitations.add(`Multimodal: ${value.slice(0, 240)}`);
          }
        }
      } catch (err) {
        const message = errorMessageOf(err);
        semanticPayload = {
          schema: "squadia.video-semantic.v1",
          status: "unavailable",
          method: "provider-gateway",
          reason: message.slice(0, 500),
        };
        limitations.add(`Análise multimodal indisponível (${message.slice(0, 220)}); análise determinística local mantida como fallback.`);
      }
    } else if (kind === "analysis") {
      limitations.add("Enriquecimento multimodal não solicitado (useGateway=false); conhecimento baseado em análise determinística local, OCR e áudio.");
    }
    knowledge.limitations = [...limitations];
    if (kind === "decompose") {
      knowledge.limitations = [...new Set([...knowledge.limitations, "Decomposição determinística local solicitada (creative_video_decompose); para síntese semântica completa use creative_video_analyze com useGateway=true quando houver provedor multimodal."])];
    }

    // Persist source video asset into library when it came from raw source and importSource is enabled.
    let sourceAssetId = row.sourceAssetId ?? source.assetId;
    if (!sourceAssetId && options.importSource !== false) {
      try {
        const sourceBytes = await readFile(source.filePath);
        const saved = await this.assets.save({
          companyId,
          clientId: row.clientId,
          campaignId: row.campaignId,
          kind: "reference",
          name: `Referência audiovisual — ${source.filename}`.slice(0, 180),
          description: "Vídeo de referência importado para análise ReaVideo (uso autorizado; técnicas apenas, sem cópia de conteúdo protegido).",
          tags: ["reavideo", "video-reference", "reference-authorized"],
          status: "approved",
          approved: true,
          bytes: sourceBytes,
          filename: source.filename,
          contentType: source.contentType,
          metadata: { mediaType: "video", durationMs, width, height, fps, sha256: source.sha256, referenceAuthorized: true, analysisId: row.id },
          provenance: { source: "reavideo-analysis", originalFilename: source.filename, sha256: source.sha256, referenceAuthorized: true, analysisId: row.id },
          license: { type: "reference-authorized", holder: asString(input.sourceParams.rightsHolder), restrictions: "Uso autorizado apenas como referência de técnicas; não redistribuir conteúdo da obra original.", commercialUse: null, attributionRequired: null },
          createdBy: input.createdBy,
        });
        sourceAssetId = saved.id;
      } catch (err) {
        this.logger.warn(`Não foi possível salvar vídeo de referência na biblioteca: ${errorMessageOf(err)}`);
      }
    }

    // Extra package outputs: normalized markdown/json + review answers/semantic.
    const analysisJsonPath = path.join(packageDir, "squadia-analysis.json");
    const analysisMdPath = path.join(packageDir, "squadia-analysis.md");
    const summary = knowledgeSummary(knowledge);
    const semanticForFile = { ...semanticPayload, generatedAt: nowIso() };
    await writeFile(analysisJsonPath, JSON.stringify({
      schema: "squadia.video-analysis-bundle.v1",
      analysisId: row.id,
      generatedAt: nowIso(),
      source: knowledge.source,
      knowledge,
      semantic: semanticForFile,
      summary,
      evidencePolicy: { observedVsInferred: true, confidenceRequired: true },
      limitations: knowledge.limitations,
      provenance: {
        reaVideoCommit: runtime.sourceCommit,
        reaVideoVersion: runtime.version,
        analyzer: "squadia-creative-engine/reavideo",
        component: "reavideo",
      },
    }, null, 2), "utf8");
    await writeFile(analysisMdPath, renderAnalysisMarkdown(knowledge, semanticForFile, { analysisId: row.id, packageDir, videoMdPath: path.join(packageDir, "VIDEO.md") }), "utf8");

    await report(94, "Persistindo VIDEO.md, biblioteca e memória criativa");
    const licenseForKnowledge: JsonObject = { type: "analysis-derived", holder: "SquadIA", restrictions: "Conhecimento derivado de referência autorizada; usar para técnicas/estrutura e produzir conteúdo original.", commercialUse: true, attributionRequired: false };
    const assetsMap: JsonObject = {};
    const saveAsset = async (rel: string, kind: string, name: string, approved: boolean, contentType?: string, license?: JsonObject) => {
      const saved = await this.registerReaVideoPackageAsset({
        companyId, clientId: row.clientId, campaignId: row.campaignId, packageDir, relativePath: rel, kind, name, contentType,
        tags: ["video-analysis", kind], approved, analysisId: row.id, sourceSha256: source.sha256, license,
      });
      if (saved) assetsMap[rel] = saved.id;
      return saved;
    };
    const videoMdAsset = await saveAsset("VIDEO.md", "document", `VIDEO.md — ${source.filename}`, true, "text/markdown", licenseForKnowledge);
    const breakdownAsset = await saveAsset("breakdown.json", "document", `breakdown.json — ${source.filename}`, true, "application/json", licenseForKnowledge);
    const analysisJsonAsset = await saveAsset("squadia-analysis.json", "document", `Análise estruturada (JSON) — ${source.filename}`, true, "application/json", licenseForKnowledge);
    const analysisMdAsset = await saveAsset("squadia-analysis.md", "document", `Análise audiovisual (MD) — ${source.filename}`, true, "text/markdown", licenseForKnowledge);
    await saveAsset("report.md", "document", `Relatório ReaVideo (MD) — ${source.filename}`, false, "text/markdown", licenseForKnowledge);
    const reportAsset = await saveAsset("report.html", "document", `Relatório ReaVideo (HTML) — ${source.filename}`, false, "text/html", licenseForKnowledge);
    const timelineAsset = await saveAsset("video/timeline.md", "document", `Timeline audiovisual — ${source.filename}`, true, "text/markdown", licenseForKnowledge);
    await saveAsset("packaging/subtitles.srt", "document", `Legendas detectadas (SRT) — ${source.filename}`, false, "text/plain", licenseForKnowledge);
    const storyboardAsset = await saveAsset("storyboard.jpg", "image", `Storyboard — ${source.filename}`, false, "image/jpeg", { type: "reference-derived", restrictions: "Uso interno como referência autorizada; não redistribuir." });
    const keyframes: JsonObject[] = [];
    for (const shot of knowledge.shots.slice(0, 12)) {
      for (const [role, rel] of [["first_frame", textValue(asRecord(shot.assets).first_frame)], ["last_frame", textValue(asRecord(shot.assets).last_frame)], ["sheet", textValue(asRecord(shot.assets).sheet)]]) {
        if (!rel) continue;
        const saved = await saveAsset(rel, "image", `Keyframe ${role} — cena ${shot.index} (${source.filename})`, false, undefined, { type: "reference-derived", restrictions: "Uso interno como referência autorizada; não redistribuir." });
        if (saved) keyframes.push({ shotId: shot.id, shotIndex: shot.index, timeSeconds: role === "first_frame" ? shot.startSeconds : role === "last_frame" ? shot.endSeconds : null, role, assetId: saved.id, path: rel });
      }
    }
    const artifactMeta = { analysisId: row.id, sourceSha256: source.sha256, sourceFilename: source.filename };
    const videoMdArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "VIDEO.md", contentType: "text/markdown", metadata: artifactMeta });
    const breakdownArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "breakdown.json", contentType: "application/json", metadata: artifactMeta });
    const analysisMdArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "squadia-analysis.md", contentType: "text/markdown", metadata: artifactMeta });
    const analysisJsonArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "squadia-analysis.json", contentType: "application/json", metadata: artifactMeta });
    const reportArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "report.html", contentType: "text/html", metadata: artifactMeta });
    const storyboardArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "storyboard.jpg", contentType: "image/jpeg", metadata: artifactMeta });
    const timelineArtifact = await this.registerReaVideoArtifact({ companyId, jobId: input.jobId, issueId: input.issueId, agentId: input.agentId, packageDir, relativePath: "video/timeline.md", contentType: "text/markdown", metadata: artifactMeta });

    const scope = row.campaignId ? "campaign" : row.clientId ? "client" : "company";
    let memoryId: string | null = null;
    try {
      const memory = await this.memory.save({
        companyId,
        clientId: row.clientId,
        campaignId: row.campaignId,
        kind: "video-analysis",
        name: `Análise audiovisual — ${source.filename}`.slice(0, 180),
        description: truncateText(knowledge.verdict.summary, 380),
        tags: ["reavideo", "video-analysis", "referencia-audiovisual"],
        scope,
        assetId: sourceAssetId,
        referenceAssetIds: [sourceAssetId, videoMdAsset?.id, breakdownAsset?.id, analysisJsonAsset?.id, storyboardAsset?.id].filter((value): value is string => Boolean(value)),
        content: {
          analysisId: row.id,
          sourceSha256: source.sha256,
          sourceFilename: source.filename,
          summary: knowledge.verdict.summary,
          narrative: knowledge.narrative,
          castStyle: knowledge.cast.style,
          creativeGuidance: knowledge.creativeGuidance,
          evidenceCount: knowledge.evidence.length,
          inferenceCount: knowledge.inferences.length,
          productionTechniques: knowledge.creativeGuidance.productionTechniques,
          styleTokens: knowledge.creativeGuidance.styleTokens,
          cameraGrammar: knowledge.creativeGuidance.cameraGrammar,
          lightingGrammar: knowledge.creativeGuidance.lightingGrammar,
          beatTemplate: knowledge.creativeGuidance.beatTemplate,
          palette: knowledge.creativeGuidance.palette,
          audioPlan: knowledge.creativeGuidance.audioPlan,
          originalScenePrompts: knowledge.creativeGuidance.originalScenePrompts,
          doNotCopy: knowledge.creativeGuidance.doNotCopy,
          semanticStatus: textValue(semanticPayload.status) || "not_requested",
          limitations: knowledge.limitations,
          packageDir,
          videoMdAssetId: videoMdAsset?.id ?? null,
          breakdownAssetId: breakdownAsset?.id ?? null,
          timelineAssetId: timelineAsset?.id ?? null,
        },
        status: "active",
        approved: true,
        createdBy: input.createdBy,
      });
      memoryId = memory.id;
    } catch (err) {
      this.logger.warn(`Falha ao salvar memória criativa da análise ReaVideo: ${errorMessageOf(err)}`);
    }

    try {
      const usageRows = input.jobId ? await this.db.listProviderUsage(input.jobId) : [];
      costCents = usageRows.reduce((sum, usage) => sum + (usage.costCents ?? 0), 0);
    } catch {
      costCents = 0;
    }
    const storedSummary: JsonObject = {
      ...summary,
      semantic: {
        status: textValue(semanticPayload.status) || "not_requested",
        providerId: textValue(semanticPayload.providerId) || null,
        model: textValue(semanticPayload.model) || null,
        appliedToReaVideo: semanticPayload.appliedToReaVideo === true,
      },
      evidenceCount: knowledge.evidence.length,
      inferenceCount: knowledge.inferences.length,
    };
    const artifacts: JsonObject = {
      videoMd: videoMdArtifact,
      breakdown: breakdownArtifact,
      analysisMd: analysisMdArtifact,
      analysisJson: analysisJsonArtifact,
      report: reportArtifact,
      storyboard: storyboardArtifact,
      timeline: timelineArtifact,
      assets: assetsMap,
      keyframeAssets: keyframes,
      memoryId,
      providerIds,
      stems: knowledge.audio.stems,
      limitations: knowledge.limitations,
      evidenceCount: knowledge.evidence.length,
      inferenceCount: knowledge.inferences.length,
      sourceAssetId,
      videoMdAssetId: videoMdAsset?.id ?? null,
      breakdownAssetId: breakdownAsset?.id ?? null,
      reportAssetId: reportAsset?.id ?? null,
      storyboardAssetId: storyboardAsset?.id ?? null,
      timelineAssetId: timelineAsset?.id ?? null,
      analysisMdAssetId: analysisMdAsset?.id ?? null,
      analysisJsonAssetId: analysisJsonAsset?.id ?? null,
    };
    const completedAt = nowIso();
    await this.db.updateVideoAnalysis(row.id, {
      status: "succeeded",
      sourceAssetId,
      sourceSha256: source.sha256,
      sourceFilename: source.filename,
      sourceContentType: source.contentType,
      durationMs,
      width,
      height,
      fps,
      language: textValue(options.language) ?? "pt",
      summary: storedSummary,
      knowledge: knowledge as unknown as JsonObject,
      semantic: semanticPayload,
      limitations: knowledge.limitations,
      packageDir,
      videoMdAssetId: videoMdAsset?.id ?? null,
      breakdownAssetId: breakdownAsset?.id ?? null,
      reportAssetId: reportAsset?.id ?? null,
      storyboardAssetId: storyboardAsset?.id ?? null,
      timelineAssetId: timelineAsset?.id ?? null,
      keyframes,
      artifacts,
      providerIds,
      costCents,
      error: null,
      errorCode: null,
      updatedAt: completedAt,
      completedAt,
    });
    await report(99, "Análise audiovisual concluída");
    const updated = (await this.db.getVideoAnalysis(row.id)) ?? { ...row, status: "succeeded", completedAt, artifacts, summary: storedSummary };
    return { row: updated, knowledge, cached: false };
  }

  private analysisSourceParams(params: Record<string, unknown>): Record<string, unknown> {
    const source = asRecord(params.source);
    const sourceInput = pickSourceInput(params.source);
    return {
      ...(asString(params.assetId) ? { assetId: asString(params.assetId) } : {}),
      ...(asString(source.assetId) ? { assetId: asString(source.assetId) } : {}),
      ...(sourceInput ? { source: sourceInput } : {}),
      ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
      ...(params.rightsHolder ? { rightsHolder: params.rightsHolder } : {}),
    };
  }

  async videoAnalyzeTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const action = asString(params.action) ?? "analyze";
    const analysisId = asString(params.analysisId);
    const hasSource = Boolean(params.assetId || params.source || params.artifactId || params.attachmentId || params.filePath || params.dataBase64);
    if ((action === "get" || action === "query" || action === "sections" || (!hasSource && analysisId))) {
      if (!analysisId) throw new CreativeError("analysis_id_required", "Informe analysisId para consultar a análise.");
      const row = await this.loadVideoAnalysisRow(companyId, analysisId, {
        checkScope: (params.clientId !== undefined || params.campaignId !== undefined) ? { clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null } : undefined,
      });
      const base = this.videoAnalysisPublicPayload(row, null, params.includeKnowledge === true);
      if (action === "sections" || action === "query" || Array.isArray(params.sections) || asString(params.question)) {
        const sections = Array.isArray(params.sections) ? params.sections.map(String) : undefined;
        const selected = await extractVideoMdSections(row.packageDir, sections);
        return { ...base, videoMd: selected, answerHint: "Use as seções retornadas (VIDEO.md/timeline/shots) para responder com baixo consumo de tokens; não reprocesse o vídeo." };
      }
      return { ...base, videoMd: await extractVideoMdSections(row.packageDir, ["video", "timeline"]) };
    }
    await this.requireReaVideoRuntime();
    const clientId = asString(params.clientId) ?? null;
    const campaignId = asString(params.campaignId) ?? null;
    const assetId = asString(params.assetId) ?? asString(asRecord(params.source).assetId);
    const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
    await this.assertReferenceAuthorization(params, asset);
    if (!hasSource) throw new CreativeError("source_required", "Informe um vídeo de referência em source ou assetId.");
    const options = this.videoAnalysisOptions(params, "analysis");
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const row = await this.createVideoAnalysisRow({
      companyId, clientId, campaignId, issueId,
      sourceAssetId: asset?.id ?? null,
      sourceArtifactId: null,
      kind: "analysis",
      options,
      createdBy: runCtx.agentId ?? null,
    });
    const jobParams = {
      ...params,
      analysisId: row.id,
      kind: "analysis",
      clientId,
      campaignId,
      sourceAssetId: asset?.id ?? null,
      source: pickSourceInput(params.source) ?? pickSourceInput(params) ?? null,
      options,
    };
    const payload = await this.enqueueAndWait("reavideo.analyze", TOOLS.videoAnalyze, jobParams, runCtx, {
      timeoutMs: Math.max(120_000, (asNumber(options.timeoutSeconds) ?? 900) * 1000 + 60_000),
      maxAttempts: 1,
      issueId,
    });
    return { analysisId: row.id, ...payload };
  }

  async videoDecomposeTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const analysisId = asString(params.analysisId);
    const hasSource = Boolean(params.assetId || params.source);
    if (analysisId && !hasSource) {
      const row = await this.loadVideoAnalysisRow(companyId, analysisId);
      if (row.status !== "succeeded") throw new CreativeError("video_analysis_not_ready", `Análise ${analysisId} está em status ${row.status}; aguarde o job ou consulte creative_job_wait.`);
      return { ...this.videoAnalysisPublicPayload(row), decomposition: { shots: row.summary.shots ?? [], keyframes: row.keyframes, packaging: asRecord(row.summary).packaging ?? null } };
    }
    await this.requireReaVideoRuntime();
    const clientId = asString(params.clientId) ?? null;
    const campaignId = asString(params.campaignId) ?? null;
    const assetId = asString(params.assetId) ?? asString(asRecord(params.source).assetId);
    const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
    await this.assertReferenceAuthorization(params, asset);
    if (!hasSource) throw new CreativeError("source_required", "Informe um vídeo em source ou assetId.");
    const options = this.videoAnalysisOptions({ ...params, useGateway: false }, "decompose");
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const row = await this.createVideoAnalysisRow({
      companyId, clientId, campaignId, issueId,
      sourceAssetId: asset?.id ?? null, sourceArtifactId: null,
      kind: "decompose", options, createdBy: runCtx.agentId ?? null,
    });
    const payload = await this.enqueueAndWait("reavideo.analyze", TOOLS.videoDecompose, {
      ...params, analysisId: row.id, kind: "decompose", clientId, campaignId,
      sourceAssetId: asset?.id ?? null, source: pickSourceInput(params.source) ?? pickSourceInput(params) ?? null, options,
    }, runCtx, { timeoutMs: Math.max(120_000, (asNumber(options.timeoutSeconds) ?? 900) * 1000 + 60_000), maxAttempts: 1, issueId });
    return { analysisId: row.id, ...payload };
  }

  async cameraAnalyzeTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    await this.requireReaVideoRuntime();
    let analysisId = asString(params.analysisId);
    let row: VideoAnalysisRow | null = null;
    if (analysisId) {
      row = await this.loadVideoAnalysisRow(companyId, analysisId, {
        checkScope: (params.clientId !== undefined || params.campaignId !== undefined) ? { clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null } : undefined,
      });
    } else {
      const assetId = asString(params.assetId) ?? asString(asRecord(params.source).assetId);
      const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
      await this.assertReferenceAuthorization(params, asset);
      if (!params.source && !assetId) throw new CreativeError("source_required", "Informe analysisId ou vídeo (source/assetId).");
    }
    return this.enqueueAndWait("reavideo.camera", TOOLS.cameraAnalyze, {
      ...params,
      ...(analysisId ? { analysisId } : {}),
      clientId: asString(params.clientId) ?? row?.clientId ?? null,
      campaignId: asString(params.campaignId) ?? row?.campaignId ?? null,
      source: pickSourceInput(params.source) ?? null,
    }, runCtx, { timeoutMs: 20 * 60_000, maxAttempts: 1, issueId: await this.resolveIssueId(params.issueId, runCtx) });
  }

  async storyboardExtractTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    await this.requireReaVideoRuntime();
    let analysisId = asString(params.analysisId);
    let row: VideoAnalysisRow | null = null;
    if (analysisId) {
      row = await this.loadVideoAnalysisRow(companyId, analysisId, {
        checkScope: (params.clientId !== undefined || params.campaignId !== undefined) ? { clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null } : undefined,
      });
    } else {
      const assetId = asString(params.assetId) ?? asString(asRecord(params.source).assetId);
      const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
      await this.assertReferenceAuthorization(params, asset);
      if (!params.source && !assetId) throw new CreativeError("source_required", "Informe analysisId ou vídeo (source/assetId).");
    }
    return this.enqueueAndWait("reavideo.storyboard", TOOLS.storyboardExtract, {
      ...params,
      ...(analysisId ? { analysisId } : {}),
      clientId: asString(params.clientId) ?? row?.clientId ?? null,
      campaignId: asString(params.campaignId) ?? row?.campaignId ?? null,
      source: pickSourceInput(params.source) ?? null,
    }, runCtx, { timeoutMs: 20 * 60_000, maxAttempts: 1, issueId: await this.resolveIssueId(params.issueId, runCtx) });
  }

  async audioSeparateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    await this.requireReaVideoRuntime();
    let analysisId = asString(params.analysisId);
    let row: VideoAnalysisRow | null = null;
    if (analysisId) {
      row = await this.loadVideoAnalysisRow(companyId, analysisId, {
        checkScope: (params.clientId !== undefined || params.campaignId !== undefined) ? { clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null } : undefined,
      });
    } else {
      const assetId = asString(params.assetId) ?? asString(asRecord(params.source).assetId);
      const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
      await this.assertReferenceAuthorization(params, asset);
      if (!params.source && !assetId) throw new CreativeError("source_required", "Informe analysisId ou vídeo (source/assetId).");
    }
    return this.enqueueAndWait("reavideo.stems", TOOLS.audioSeparate, {
      ...params,
      ...(analysisId ? { analysisId } : {}),
      clientId: asString(params.clientId) ?? row?.clientId ?? null,
      campaignId: asString(params.campaignId) ?? row?.campaignId ?? null,
      source: pickSourceInput(params.source) ?? null,
    }, runCtx, { timeoutMs: 15 * 60_000, maxAttempts: 1, issueId: await this.resolveIssueId(params.issueId, runCtx) });
  }

  async videoReferenceImportTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    if (params.authorizedUse !== true) {
      throw new CreativeError("reference_authorization_required", "Informe authorizedUse=true confirmando que o vídeo de referência é autorizado para uso como referência de técnicas.", { requires: "authorizedUse=true" });
    }
    const clientId = asString(params.clientId) ?? null;
    const campaignId = asString(params.campaignId) ?? null;
    const workDir = path.join(this.layout.tmp, `reavideo-import-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const resolved = await this.resolveVideoSourceForEngine(companyId, params, workDir, { clientId, campaignId });
    let asset: CreativeAssetRow | null = resolved.assetId ? await this.db.getAsset(resolved.assetId) : null;
    const probe = await probeMedia(resolved.filePath, this.components, { allowDownload: false }).catch(() => null);
    const width = typeof probe?.video?.width === "number" ? probe.video.width : null;
    const height = typeof probe?.video?.height === "number" ? probe.video.height : null;
    const fps = typeof probe?.video?.fps === "number" ? probe.video.fps : null;
    const durationMs = typeof probe?.durationSeconds === "number" ? Math.round(probe.durationSeconds * 1000) : null;
    const licenseInput = asRecord(params.license);
    const license = {
      type: asString(licenseInput.type) ?? "reference-authorized",
      holder: asString(params.rightsHolder) ?? asString(licenseInput.holder),
      url: asString(licenseInput.url),
      restrictions: asString(licenseInput.restrictions) ?? "Uso como referência de técnicas/estrutura; não reutilizar footage, áudio, texto ou personagens protegidos.",
      commercialUse: typeof licenseInput.commercialUse === "boolean" ? licenseInput.commercialUse : null,
      attributionRequired: typeof licenseInput.attributionRequired === "boolean" ? licenseInput.attributionRequired : null,
    };
    if (!asset) {
      const bytes = await readFile(resolved.filePath);
      asset = await this.assets.save({
        companyId,
        clientId,
        campaignId,
        kind: "reference",
        name: (asString(params.name) ?? `Referência audiovisual — ${resolved.filename}`).slice(0, 180),
        description: asString(params.description) ?? "Vídeo de referência importado com autorização para análise e planejamento original.",
        tags: ["reavideo", "video-reference", "reference-authorized", ...(Array.isArray(params.tags) ? params.tags.map(String) : [])],
        status: params.approved === false ? "draft" : "approved",
        approved: params.approved !== false,
        bytes,
        filename: resolved.filename,
        contentType: resolved.contentType,
        metadata: { mediaType: "video", durationMs, width, height, fps, sha256: resolved.sha256, referenceAuthorized: true, authorizationNote: asString(params.authorizationNote) ?? null },
        provenance: { source: "creative_video_reference_import", originalFilename: resolved.filename, sha256: resolved.sha256, referenceAuthorized: true, authorizationNote: asString(params.authorizationNote) ?? null },
        license,
        createdBy: runCtx.agentId ?? null,
      });
    }
    const scope = campaignId ? "campaign" : clientId ? "client" : "company";
    const memory = await this.memory.save({
      companyId,
      clientId,
      campaignId,
      kind: "video-reference",
      name: `Referência audiovisual — ${asset.filename}`.slice(0, 180),
      description: asString(params.description) ?? "Referência audiovisual autorizada para compreensão de técnicas e produção original.",
      tags: ["reavideo", "video-reference", "reference-authorized"],
      scope,
      assetId: asset.id,
      referenceAssetIds: [asset.id],
      content: {
        mediaType: "video",
        assetId: asset.id,
        filename: asset.filename,
        sha256: resolved.sha256,
        durationMs,
        width,
        height,
        fps,
        referenceAuthorized: true,
        authorizationNote: asString(params.authorizationNote) ?? null,
        rightsHolder: asString(params.rightsHolder) ?? null,
        license,
        doNotCopy: [
          "Compreender técnicas/estrutura e produzir material original; não copiar footage, áudio, textos, personagens ou marcas.",
        ],
        nextStep: "Use creative_video_reference_import → creative_video_analyze (assetId) para gerar VIDEO.md/breakdown e depois creative_video_plan/storyboard_extract.",
      },
      status: "active",
      approved: true,
      createdBy: runCtx.agentId ?? null,
    });
    return {
      asset: assetSummaryLite(asset),
      assetId: asset.id,
      memoryId: memory.id,
      media: { durationMs, width, height, fps, sha256: resolved.sha256, contentType: resolved.contentType, byteSize: resolved.byteSize },
      license,
      isolation: { companyId, clientId, campaignId, scope },
      ipPolicy: "authorized_technique_reference_only_no_content_copy",
    };
  }

  async videoPlanTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const analysisId = asString(params.analysisId);
    if (!analysisId) throw new CreativeError("analysis_id_required", "Informe analysisId para orientar o planejamento pela referência.");
    const row = await this.loadVideoAnalysisRow(companyId, analysisId, {
      checkScope: (params.clientId !== undefined || params.campaignId !== undefined) ? { clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null } : undefined,
    });
    if (row.status !== "succeeded") throw new CreativeError("video_analysis_not_ready", `A análise ${analysisId} está em status ${row.status}; aguarde concluir antes de planejar.`);
    const rawSpec = asRecord(params.spec);
    const clientId = asString(rawSpec.clientId) ?? asString(params.clientId) ?? row.clientId ?? null;
    const campaignId = asString(rawSpec.campaignId) ?? asString(params.campaignId) ?? row.campaignId ?? null;
    if (row.clientId && row.clientId !== clientId) throw new CreativeError("reference_cross_client_forbidden", "A análise pertence a outro cliente e não pode orientar produção neste escopo.", { analysisId, analysisClientId: row.clientId, requestedClientId: clientId });
    if (row.campaignId && row.campaignId !== campaignId) throw new CreativeError("reference_cross_campaign_forbidden", "A análise pertence a outra campanha e não pode orientar produção neste escopo.", { analysisId, analysisCampaignId: row.campaignId, requestedCampaignId: campaignId });
    const rawBrief = asRecord(params.brief ?? params);
    const objective = textValue(rawBrief.objective) || `Criar vídeo original inspirado nas técnicas audiovisuais de ${row.sourceFilename}`;
    const brief = {
      ...rawBrief,
      objective,
      ...(asString(params.name) && !rawBrief.product ? { product: asString(params.name) } : {}),
    };
    const spec = { ...rawSpec, kind: "video", referenceAnalysisId: analysisId, clientId, campaignId };
    const plan = await this.enqueueAndWait("reavideo.plan", TOOLS.videoPlan, {
      ...params, analysisId, brief, spec, clientId, campaignId,
    }, runCtx, { timeoutMs: 10 * 60_000, maxAttempts: 1, issueId: await this.resolveIssueId(params.issueId, runCtx) });
    if (params.execute === true && plan.orchestrationPlan) {
      const run = await this.productionRun({
        name: asString(params.name) ?? asString(rawBrief.headline) ?? asString(rawBrief.product) ?? "Produção orientada por referência",
        brief,
        spec,
        ...(params.issueId ? { issueId: params.issueId } : {}),
      }, runCtx);
      return { ...plan, run };
    }
    return plan;
  }

  async videoCompareTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    await this.requireReaVideoRuntime();
    const referenceAnalysisId = asString(params.referenceAnalysisId);
    const targetAnalysisId = asString(params.targetAnalysisId);
    const hasRefSource = Boolean(params.referenceSource || params.referenceAssetId);
    const hasTargetSource = Boolean(params.targetSource || params.targetAssetId || params.targetArtifactId);
    if (!referenceAnalysisId && !hasRefSource) throw new CreativeError("reference_required", "Informe referenceAnalysisId ou referenceSource/referenceAssetId.");
    if (!targetAnalysisId && !hasTargetSource) throw new CreativeError("target_required", "Informe targetAnalysisId ou targetSource/targetAssetId/targetArtifactId.");
    if ((!referenceAnalysisId || !targetAnalysisId) && params.authorizedUse !== true) {
      const refAsset = asString(params.referenceAssetId) ? await this.db.getAsset(asString(params.referenceAssetId)!).catch(() => null) : null;
      const targetAsset = asString(params.targetAssetId) ? await this.db.getAsset(asString(params.targetAssetId)!).catch(() => null) : null;
      if (refAsset?.metadata?.referenceAuthorized !== true && targetAsset?.metadata?.referenceAuthorized !== true) {
        if (params.authorizedUse !== true) await this.assertReferenceAuthorization(params, null);
      }
    }
    return this.enqueueAndWait("reavideo.compare", TOOLS.videoCompare, {
      ...params,
      referenceAnalysisId: referenceAnalysisId ?? null,
      targetAnalysisId: targetAnalysisId ?? null,
      clientId: asString(params.clientId) ?? null,
      campaignId: asString(params.campaignId) ?? null,
      referenceSource: pickSourceInput(params.referenceSource) ?? null,
      targetSource: pickSourceInput(params.targetSource) ?? null,
    }, runCtx, { timeoutMs: 30 * 60_000, maxAttempts: 1, issueId: await this.resolveIssueId(params.issueId, runCtx) });
  }


  private registerExecutors(executors: Map<string, (job: JobRow, ctx: JobExecutionContext) => Promise<JsonObject>>): void {
    executors.set("components.install", async (job, ctx) => this.execInstallComponent(job, ctx));
    executors.set("image.generate", async (job, ctx) => this.execGenerateImage(job, ctx));
    executors.set("image.edit", async (job, ctx) => this.execEditImage(job, ctx));
    executors.set("carousel.generate", async (job, ctx) => this.execCarousel(job, ctx));
    executors.set("video.compose", async (job, ctx) => this.execComposeVideo(job, ctx));
    executors.set("video.motion", async (job, ctx) => this.execMotionGraphics(job, ctx));
    executors.set("audio.voiceover", async (job, ctx) => this.execVoiceover(job, ctx));
    executors.set("audio.transcribe", async (job, ctx) => this.execTranscribe(job, ctx));
    executors.set("audio.mix", async (job, ctx) => this.execMixAudio(job, ctx));
    executors.set("document.create", async (job, ctx) => this.execDocument(job, ctx));
    executors.set("presentation.create", async (job, ctx) => this.execPresentation(job, ctx));
    executors.set("render.document", async (job, ctx) => this.execRender(job, ctx));
    executors.set("file.convert", async (job, ctx) => this.execConvert(job, ctx));
    executors.set("scene.render", async (job, ctx) => this.execSceneRender(job, ctx));
    executors.set("asset.generate", async (job, ctx) => this.execAssetGenerate(job, ctx));
    executors.set("asset.edit", async (job, ctx) => this.execAssetEdit(job, ctx));
    executors.set("visual.review", async (job, ctx) => this.execVisualReview(job, ctx));
    executors.set("video.timeline", async (job, ctx) => this.execVideoTimeline(job, ctx));
    // Creative Studio & Advanced Media Engine (fb28)
    executors.set("studio.render", async (job, ctx) => this.execStudioRender(job, ctx));
    executors.set("provider.operation", async (job, ctx) => this.execProviderOperation(job, ctx));
    executors.set("blender.render", async (job, ctx) => this.execBlenderRender(job, ctx));
    executors.set("blender.export", async (job, ctx) => this.execBlenderExport(job, ctx));
    executors.set("production.run", async (job, ctx) => this.execProductionRun(job, ctx));
    executors.set("reavideo.analyze", async (job, ctx) => this.execReaVideoAnalyze(job, ctx));
    executors.set("reavideo.stems", async (job, ctx) => this.execReaVideoStems(job, ctx));
    executors.set("reavideo.camera", async (job, ctx) => this.execReaVideoCamera(job, ctx));
    executors.set("reavideo.storyboard", async (job, ctx) => this.execReaVideoStoryboard(job, ctx));
    executors.set("reavideo.plan", async (job, ctx) => this.execReaVideoPlan(job, ctx));
    executors.set("reavideo.compare", async (job, ctx) => this.execReaVideoCompare(job, ctx));
  }

  private async execSceneRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    let brand = await getBrandKit(this.db, companyId);
    const sceneId = asString(params.sceneId) ?? asString(params.id);
    let row = sceneId ? await this.loadSceneRow(companyId, sceneId) : null;
    let plan: ArtDirectionPlan | null = null;
    const artDirectionId = asString(params.artDirectionId) ?? row?.artDirectionId ?? null;
    if (artDirectionId) {
      const resolved = await this.resolvePlanFor(companyId, { artDirectionId });
      plan = resolved.plan; brand = resolved.brand;
    }
    let sceneDoc: SceneDocument;
    if (row) {
      const rawScene = row.kind === "timeline" ? null : row.scene;
      if (!rawScene) throw new CreativeError("scene_not_renderable", "Este registro é um storyboard de vídeo; use creative_render_video_timeline para renderizá-lo.");
      sceneDoc = normalizeScene(rawScene, plannerThemeFallback(brand, plan));
    } else if (params.scene && typeof params.scene === "object" && !Array.isArray(params.scene)) {
      const raw = params.scene as Record<string, unknown>;
      if (!plan && asRecord(asRecord(raw.theme).artDirection).schema === "squadia.art-direction.v1") {
        plan = normalizeArtDirectionPlan(asRecord(raw.theme).artDirection);
      }
      if (!plan) {
        const brief = this.briefFromParams(params);
        const resolved = await this.resolvePlanFor(companyId, { brief, issueId: job.issueId, persist: false });
        plan = resolved.plan;
      }
      sceneDoc = normalizeScene(raw, themeFromBrand(brand, plan));
    } else {
      throw new CreativeError("scene_required", "Informe sceneId (cena salva) ou scene (documento squadia.scene.v1 inline)");
    }
    if (!plan && sceneDoc.theme?.artDirection && (sceneDoc.theme.artDirection as ArtDirectionPlan).schema === "squadia.art-direction.v1") {
      plan = sceneDoc.theme.artDirection as ArtDirectionPlan;
    }
    const theme = sceneDoc.theme ?? themeFromBrand(brand, plan);
    if (plan?.id && !sceneDoc.artDirectionId) sceneDoc.artDirectionId = plan.id;
    const formatRaw = (asString(params.format) ?? "png").toLowerCase();
    const format = (["png", "jpeg", "webp", "svg"].includes(formatRaw) ? formatRaw : "png") as "png" | "jpeg" | "webp" | "svg";
    await ctx.report(8, "Resolvendo assets e auditando layout");
    const resolver = this.sceneImageResolver(companyId, workDir);
    const prep = await prepareScene(sceneDoc, { theme, resolveImage: resolver });
    const errors = prep.audit.issues.filter((issue) => issue.severity === "error");
    if (errors.length > 0 && params.allowLayoutErrors !== true) {
      throw new CreativeError(
        "scene_layout_invalid",
        `A cena tem ${errors.length} problema(s) crítico(s) de layout (overflow/corte/sobreposição/contraste). Corrija as camadas antes de renderizar ou use allowLayoutErrors=true para gerar mesmo assim.`,
        { issues: errors.slice(0, 12) as unknown as JsonObject[] },
      );
    }
    await ctx.report(22, "Renderizando cena (Scene Graph Engine)");
    const quality = asNumber(params.quality) ?? 90;
    const rendered = await renderSceneToImage(prep, format, quality);
    const ext = format === "jpeg" ? "jpg" : format;
    const filename = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(row?.name ?? prep.scene.name ?? "scene")}-v${row?.version ?? 1}.${ext}`,
      "scene",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, rendered.buffer);
    await ctx.report(78, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType: rendered.contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug) ?? row?.sceneKey,
      metadata: {
        tool: "creative_scene_render",
        renderer: "scene-graph-v1",
        sceneId: row?.id ?? null,
        sceneKey: row?.sceneKey ?? null,
        sceneVersion: row?.version ?? null,
        artDirectionId: plan?.id ?? sceneDoc.artDirectionId ?? null,
        segment: plan?.segment ?? null,
        conceptName: plan?.conceptName ?? null,
        layoutStyle: prep.scene.metadata?.layoutStyle ?? plan?.composition.layoutStyle ?? null,
        width: prep.scene.width,
        height: prep.scene.height,
        format,
        quality,
        layoutAudit: auditSceneToJson(prep.audit),
        textContent: sceneTextContent(prep.scene),
        fontFamilies: [...new Set(prep.audit.boxes.filter((b) => b.type === "text").map((b) => b.fontSize ? "bundled" : "bundled"))],
        theme: { palette: theme.palette, fonts: theme.fonts },
      },
    });
    let visualReview: JsonObject | null = null;
    let reviewId: string | null = null;
    if (params.review !== false) {
      await ctx.report(86, "Revisão de qualidade visual");
      const briefText = (() => {
        const parts: string[] = [];
        if (asString(params.brief)) parts.push(asString(params.brief)!);
        if (plan) {
          if (plan.brief.objective) parts.push(plan.brief.objective);
          if (plan.brief.offer) parts.push(plan.brief.offer);
          if (plan.brief.product) parts.push(plan.brief.product);
          if (plan.brief.audience) parts.push(plan.brief.audience);
        }
        return parts.join(". ").slice(0, 3000) || null;
      })();
      try {
        const evaluated = await this.runFileVisualReview({
          companyId,
          jobId: job.id,
          workDir,
          signal: ctx.signal,
          filePath: outputPath,
          filename,
          contentType: rendered.contentType,
          brand,
          plan,
          scene: prep.scene,
          audit: prep.audit,
          brief: briefText,
          expectedText: asArray(params.expectedText).map(String).filter(Boolean),
          forbiddenText: asArray(params.forbiddenText).map(String).filter(Boolean),
          mandatoryElements: asArray(params.mandatoryElements).map(String).filter(Boolean),
          forbiddenElements: asArray(params.forbiddenElements).map(String).filter(Boolean),
          expectedWidth: asNumber(params.width),
          expectedHeight: asNumber(params.height),
          expectedAspectRatio: asNumber(params.aspectRatio),
          artifactId: artifact.id,
          sceneId: row?.id ?? null,
          authorizeSpend: asBool(params.authorizeSpend),
          config,
          threshold: asNumber(params.threshold),
          visionProvider: asString(params.visionProvider),
        });
        reviewId = evaluated.reviewId;
        visualReview = {
          ...visualReviewSummary(evaluated.report),
          reviewId,
          criticalFailures: evaluated.report.criticalFailures,
          limitations: evaluated.report.limitations,
          analyzedFrames: evaluated.report.analyzedFrames,
          evidenceCount: evaluated.report.evidence.length,
          evaluatedAt: nowIso(),
        } as unknown as JsonObject;
      } catch (err) {
        visualReview = { error: errorMessageOf(err), passed: false, score: null };
      }
    }
    await ctx.report(97, "Finalizando");
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      sceneId: row?.id ?? null,
      sceneKey: row?.sceneKey ?? null,
      sceneVersion: row?.version ?? null,
      artDirectionId: plan?.id ?? null,
      width: prep.scene.width,
      height: prep.scene.height,
      format,
      layoutOk: prep.audit.ok,
      layoutAudit: auditSceneToJson(prep.audit),
      visualReview,
      reviewId,
    };
  }

  private async execAssetGenerate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    const provider = (asString(params.provider) ?? "local").toLowerCase();
    const purpose = asString(params.purpose) ?? "hero";
    const brief = this.briefFromParams(params);
    const resolved = await this.resolvePlanFor(companyId, {
      artDirectionId: asString(params.artDirectionId),
      brief,
      segment: asString(params.segment),
      format: asString(params.aspect) ?? asString(brief.format),
      issueId: job.issueId,
      persist: true,
    });
    const plan = resolved.plan;
    const brand = resolved.brand;
    const baseDims = this.dimensionsForParams(params, { width: 1024, height: 1024 });
    let width = Math.max(256, Math.min(2048, baseDims.width));
    let height = Math.max(256, Math.min(2048, baseDims.height));
    if (width > 1536 || height > 1536) {
      const scale = 1536 / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const requestedFormat = (asString(params.format) ?? "png").toLowerCase();
    const format = (["png", "jpeg", "webp"].includes(requestedFormat) ? requestedFormat : "png") as "png" | "jpeg" | "webp";
    await ctx.report(8, provider === "local" ? "Gerando asset procedural local" : `Solicitando asset ao provedor ${provider}`);
    let buffer: Buffer;
    let contentType: string;
    let finalFormat: string;
    let method: string;
    let providerId: string | null = null;
    let promptUsed: string | null = null;
    let negativeUsed: string | null = null;
    let providerMetadata: JsonObject | null = null;
    let sourceMetadata: JsonObject = {};
    if (provider === "local") {
      const proceduralPurposes = new Set(["background", "pattern", "texture", "backdrop", "hero"]);
      if (!proceduralPurposes.has(purpose) && params.procedural !== true) {
        throw new CreativeError("provider_required_for_generative_assets", `A geração local é procedural (fundos, padrões, texturas). Para fotografia ou cena generativa de propósito "${purpose}", configure um provedor externo (ComfyUI local ou OpenAI-compatível) e informe provider.`, { purpose, provider });
      }
      const procedural = await createProceduralAsset({ plan, purpose: purpose === "hero" ? "background" : purpose as never, width, height, seed: params.seed as string | number | undefined });
      let image = await encodeLocalImage(procedural.buffer, "png", 92);
      if (format !== "png") image = await encodeLocalImage(procedural.buffer, format, asNumber(params.quality) ?? 90);
      buffer = image.buffer; contentType = image.contentType; finalFormat = format; method = "local-procedural"; sourceMetadata = procedural.metadata;
      providerId = "local";
    } else {
      const references: Array<{ bytes: Buffer; filename: string; contentType: string }> = [];
      for (const raw of [...asArray(params.productImages), ...asArray(params.referenceImages)]) {
        const refSource = pickSourceInput(raw);
        if (!refSource) continue;
        const refResolved = await resolveSource(refSource, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
        references.push({ bytes: await readFile(refResolved.filePath), filename: refResolved.filename, contentType: refResolved.contentType });
      }
      const explicitPrompt = asString(params.prompt);
      const built = buildAssetPrompt(plan, {
        purpose,
        subject: explicitPrompt ?? asString(params.subject) ?? (references.length > 0 ? (plan.brief.product ?? "produto de referência preservado com fidelidade") : undefined),
        product: asString(params.product) ?? plan.brief.product,
        offer: asString(params.offer) ?? plan.brief.offer,
        audience: asString(params.audience) ?? plan.brief.audience,
        channel: asString(params.channel) ?? plan.brief.channel,
        tone: asString(params.tone),
        aspect: asString(params.aspect) ?? `${width}:${height}`,
        preserveProduct: Boolean(references.length) || params.preserveProduct === true,
        extraNegative: asString(params.negativePrompt) ? [asString(params.negativePrompt)!] : undefined,
      });
      promptUsed = built.prompt;
      negativeUsed = built.negativePrompt;
      const output = await this.providers.generateImage(config, {
        provider,
        prompt: built.prompt,
        negativePrompt: built.negativePrompt,
        width,
        height,
        referenceImages: references.length > 0 ? references : undefined,
      }, { companyId, jobId: job.id, workDir, signal: ctx.signal, authorizeSpend: asBool(params.authorizeSpend) });
      providerId = output.providerId;
      providerMetadata = output.metadata;
      let image = await encodeImage(output.bytes, format, asNumber(params.quality) ?? 90);
      if (asNumber(params.width) || asNumber(params.height)) image = await encodeImage(image.buffer, format, asNumber(params.quality) ?? 90);
      buffer = image.buffer; contentType = image.contentType; finalFormat = format; method = "provider-generative";
      width = image.width || width; height = image.height || height;
    }
    await ctx.report(78, "Registrando asset no Artifact Manager");
    const ext = format === "jpeg" ? "jpg" : format;
    const filename = sanitizeFilename(
      asString(params.filename) || `${purpose}-${sanitizeFilename(plan.name, "asset").slice(0, 40)}-${Date.now()}.${ext}`,
      "asset",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, buffer);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        tool: "creative_generate_asset",
        asset: true,
        purpose,
        provider: providerId,
        method,
        artDirectionId: plan.id ?? null,
        segment: plan.segment,
        conceptName: plan.conceptName,
        prompt: promptUsed,
        negativePrompt: negativeUsed,
        providerMetadata,
        width, height,
        format: finalFormat,
        ...sourceMetadata,
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      assetArtifactId: artifact.id,
      provider: providerId,
      method,
      purpose,
      artDirectionId: plan.id ?? null,
      width, height, format: finalFormat,
      prompt: promptUsed,
      negativePrompt: negativeUsed,
      note: method === "local-procedural"
        ? "Asset gráfico procedural local (sem fotografia generativa). Use como fundo/padrão ou configure um provedor de imagem para cenas fotorrealistas."
        : "Asset isolado gerado sem texto/logo; componha o anúncio final com creative_scene_save + creative_scene_render usando source {artifactId} nas camadas de imagem.",
    };
  }

  private async execAssetEdit(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source (attachmentId, artifactId, filePath ou dataBase64) da imagem a editar");
    const resolved = await resolveSource(source, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
    const inputBuffer = await readFile(resolved.filePath);
    const operationRaw = (asString(params.operation) ?? asString(params.action) ?? (
      asBool(params.removeBackground) ? "remove-background" : asBool(params.upscale) ? "upscale" : asBool(params.inpaint) ? "inpaint" : asBool(params.outpaint) ? "outpaint" : asBool(params.replaceBackground) ? "replace-background" : ""
    )).toLowerCase();
    const operationMap: Record<string, string> = {
      "remove-background": "remove-background", remove_background: "remove-background", "remove-bg": "remove-background", "background-removal": "remove-background",
      "replace-background": "replace-background", replace_background: "replace-background", "swap-background": "replace-background",
      inpaint: "inpaint", "in-paint": "inpaint",
      outpaint: "outpaint", "out-paint": "outpaint", extend: "outpaint",
      upscale: "upscale", "up-scale": "upscale", enlarge: "upscale",
    };
    const operation = operationMap[operationRaw];
    if (!operation) {
      throw new CreativeError("invalid_asset_operation", `Operação inválida: "${operationRaw}". Use remove-background, replace-background, inpaint, outpaint ou upscale.`);
    }
    const provider = asString(params.provider)?.toLowerCase() ?? null;
    const useProvider = Boolean(provider && provider !== "local");
    const promptParam = asString(params.prompt);
    const quality = asNumber(params.quality) ?? 90;
    const tolerance = asNumber(params.tolerance);
    let buffer: Buffer = inputBuffer;
    let method = "local-deterministic";
    let providerUsed: string | null = null;
    let providerMetadata: JsonObject | null = null;
    let opMetadata: JsonObject = {};
    const providerCtx = { companyId, jobId: job.id, workDir, signal: ctx.signal, authorizeSpend: asBool(params.authorizeSpend) };
    await ctx.report(10, `Editando imagem: ${operation}`);
    if (operation === "remove-background") {
      try {
        const local = await removeUniformBackground(inputBuffer, { tolerance: tolerance ?? 34 });
        buffer = local.buffer; opMetadata = local.metadata;
      } catch (err) {
        if (!useProvider) {
          throw new CreativeError("background_not_uniform", "Fundo complexo: a remoção local funciona em fundos uniformes. Configure/informe um provedor de imagem (provider) para remover o fundo com IA ou recorte manualmente.", { cause: errorMessageOf(err) });
        }
        const out = await this.providers.editImage(config, {
          provider: provider!,
          prompt: promptParam ?? "Isolate the main subject/product on a pure seamless solid white background, preserving every detail, color, label and proportion exactly; no text, no shadow clutter.",
          image: { bytes: inputBuffer, filename: resolved.filename, contentType: resolved.contentType },
          width: asNumber(params.width), height: asNumber(params.height),
        }, providerCtx);
        const cleaned = await removeUniformBackground(out.bytes, { tolerance: Math.max(34, tolerance ?? 0) });
        buffer = cleaned.buffer; method = "provider-assisted"; providerUsed = out.providerId; providerMetadata = out.metadata; opMetadata = { ...cleaned.metadata, providerMetadata: out.metadata };
      }
    } else if (operation === "replace-background") {
      const background = asRecord(params.background);
      if (useProvider) {
        const bgDesc = asString(background.mode) === "gradient"
          ? `a soft brand gradient (${(asArray(background.colors).map(String).join(", ") || "brand colors")})`
          : asString(background.mode) === "image"
            ? "the provided/new photographic background"
            : `a solid ${asString(background.color) ?? "#FFFFFF"} backdrop`;
        const out = await this.providers.editImage(config, {
          provider: provider!,
          prompt: promptParam ?? `Replace the background with ${bgDesc} while preserving the product/subject exactly (shape, color, label, texture, proportions), realistic contact shadow, commercial photography, no text or logos.`,
          image: { bytes: inputBuffer, filename: resolved.filename, contentType: resolved.contentType },
          width: asNumber(params.width), height: asNumber(params.height),
        }, providerCtx);
        buffer = out.bytes; method = "provider-generative"; providerUsed = out.providerId; providerMetadata = out.metadata;
      } else {
        const bgSource = pickSourceInput(background.image) ?? pickSourceInput(params.backgroundImage);
        let bgImageBuffer: Buffer | undefined;
        if (bgSource) {
          const bgResolved = await resolveSource(bgSource, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
          bgImageBuffer = await readFile(bgResolved.filePath);
        }
        const mode = (asString(background.mode) ?? (bgImageBuffer ? "image" : asArray(background.colors).length >= 2 ? "gradient" : "solid")) as "solid" | "gradient" | "image";
        const replaced = await replaceBackground(inputBuffer, {
          mode,
          color: asString(background.color) ?? asString(params.color),
          colors: asArray(background.colors).map(String),
          backgroundImage: bgImageBuffer,
          tolerance,
        });
        buffer = replaced.buffer; opMetadata = replaced.metadata;
      }
    } else if (operation === "upscale") {
      const local = await upscaleImageLocal(inputBuffer, {
        factor: asNumber(params.factor) ?? 2,
        width: asNumber(params.width),
        height: asNumber(params.height),
        sharpen: params.sharpen !== false,
      });
      buffer = local.buffer; opMetadata = local.metadata;
    } else if (operation === "outpaint") {
      const margins = asRecord(params.margins);
      const top = Math.max(0, Math.round(asNumber(margins.top) ?? asNumber(params.top) ?? 0));
      const right = Math.max(0, Math.round(asNumber(margins.right) ?? asNumber(params.right) ?? 0));
      const bottom = Math.max(0, Math.round(asNumber(margins.bottom) ?? asNumber(params.bottom) ?? 0));
      const left = Math.max(0, Math.round(asNumber(margins.left) ?? asNumber(params.left) ?? 0));
      if (useProvider && promptParam) {
        const meta = await sharp(inputBuffer).metadata();
        const sourceW = meta.width ?? 0;
        const sourceH = meta.height ?? 0;
        if (!sourceW || !sourceH) throw new CreativeError("invalid_image", "Imagem sem dimensões para outpaint");
        const targetW = sourceW + left + right;
        const targetH = sourceH + top + bottom;
        const extended = await sharp(inputBuffer)
          .ensureAlpha()
          .extend({ top, right, bottom, left, background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
        // Mask: transparent areas are the regions to be painted by the provider; original stays opaque.
        const maskRaw = Buffer.alloc(targetW * targetH * 4, 0);
        for (let y = top; y < top + sourceH; y += 1) {
          for (let x = left; x < left + sourceW; x += 1) {
            const idx = (y * targetW + x) * 4;
            maskRaw[idx] = 255; maskRaw[idx + 1] = 255; maskRaw[idx + 2] = 255; maskRaw[idx + 3] = 255;
          }
        }
        const maskPng = await sharp(maskRaw, { raw: { width: targetW, height: targetH, channels: 4 } }).png().toBuffer();
        const out = await this.providers.editImage(config, {
          provider: provider!,
          prompt: `${promptParam}. Extend/outpaint the image naturally to fill the transparent canvas area, matching lighting, perspective, grain and background seamlessly; preserve the existing subject untouched.`,
          image: { bytes: extended, filename: `outpaint-${resolved.filename}`, contentType: "image/png" },
          mask: { bytes: maskPng, filename: "outpaint-mask.png" },
          width: targetW, height: targetH,
        }, providerCtx);
        buffer = out.bytes; method = "provider-generative"; providerUsed = out.providerId; providerMetadata = out.metadata;
      } else {
        const local = await extendCanvasLocal(inputBuffer, { top, right, bottom, left, background: asString(params.background) ?? "#111111", blurFill: params.blurFill === true });
        buffer = local.buffer; opMetadata = local.metadata;
      }
    } else if (operation === "inpaint") {
      if (!useProvider) {
        throw new CreativeError("provider_required_for_inpaint", "Inpainting requer um provedor de imagem com suporte a máscara (OpenAI-compatible /images/edits ou ComfyUI com workflow de inpaint). Informe provider e authorizeSpend se o provedor tiver custo.", { operation });
      }
      if (!promptParam) throw new CreativeError("prompt_required", "Informe prompt descrevendo o que deve ser preenchido no inpaint");
      const maskInput = pickSourceInput(params.mask);
      if (!maskInput) throw new CreativeError("mask_required", "Informe mask (imagem máscara em source: attachmentId/artifactId/filePath/dataBase64)");
      const maskResolved = await resolveSource(maskInput, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
      const out = await this.providers.editImage(config, {
        provider: provider!,
        prompt: promptParam,
        image: { bytes: inputBuffer, filename: resolved.filename, contentType: resolved.contentType },
        mask: { bytes: await readFile(maskResolved.filePath), filename: maskResolved.filename },
        width: asNumber(params.width), height: asNumber(params.height),
      }, providerCtx);
      buffer = out.bytes; method = "provider-generative"; providerUsed = out.providerId; providerMetadata = out.metadata;
    }
    if (ctx.signal.aborted) throw new CreativeError("job_canceled", "Job cancelado");
    const requestedFormat = (asString(params.format) ?? "png").toLowerCase();
    const format = (["png", "jpeg", "webp"].includes(requestedFormat) ? requestedFormat : "png") as "png" | "jpeg" | "webp";
    let finalBuffer = buffer;
    let contentType = "image/png";
    let finalWidth = 0;
    let finalHeight = 0;
    let finalFormat: string = "png";
    // Local transforms emit PNG; re-encode when needed and read final dimensions.
    try {
      const encoded = await encodeLocalImage(buffer, format, quality);
      finalBuffer = encoded.buffer; contentType = encoded.contentType; finalWidth = encoded.width; finalHeight = encoded.height; finalFormat = format;
    } catch {
      const meta = await sharp(buffer).metadata();
      finalBuffer = buffer; finalWidth = meta.width ?? 0; finalHeight = meta.height ?? 0; contentType = "image/png"; finalFormat = "png";
    }
    await ctx.report(78, "Registrando imagem editada");
    const ext = finalFormat === "jpeg" ? "jpg" : finalFormat;
    const filename = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(resolved.filename)}-${operation}.${ext}`,
      "asset",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, finalBuffer);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        tool: "creative_edit_asset",
        asset: true,
        operation,
        method,
        provider: providerUsed,
        providerMetadata,
        prompt: promptParam ?? null,
        input: { filename: resolved.filename, sha256: resolved.sha256, contentType: resolved.contentType, source: resolved.source, artifactId: resolved.artifactId ?? null },
        width: finalWidth, height: finalHeight, format: finalFormat,
        operationMetadata: opMetadata,
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      assetArtifactId: artifact.id,
      operation,
      method,
      provider: providerUsed,
      width: finalWidth,
      height: finalHeight,
      format: finalFormat,
      metadata: opMetadata,
      note: method === "local-deterministic" && (operation === "upscale" || operation === "outpaint")
        ? "Operação local clássica (não generativa). Para resultado generativo, informe provider + prompt (quando suportado)."
        : undefined,
    };
  }

  private async execVisualReview(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source/artifactId para revisão visual");
    const resolved = await resolveSource(source, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
    const brand = await getBrandKit(this.db, companyId);
    const artifactRow = resolved.artifactId ? await this.db.getArtifact(resolved.artifactId) : null;
    let sceneRow = asString(params.sceneId) ? await this.loadSceneRow(companyId, asString(params.sceneId)!) : null;
    if (!sceneRow && artifactRow && asString(artifactRow.metadata.sceneId)) {
      const candidate = await this.db.getScene(asString(artifactRow.metadata.sceneId)!);
      if (candidate && candidate.companyId === companyId) sceneRow = candidate;
    }
    let scene: SceneDocument | null = null;
    let audit: SceneAudit | null = null;
    if (sceneRow && sceneRow.kind !== "timeline") {
      let planForTheme: ArtDirectionPlan | null = null;
      if (sceneRow.artDirectionId) {
        const maybe = await this.db.getArtDirection(sceneRow.artDirectionId);
        if (maybe && maybe.companyId === companyId) {
          planForTheme = normalizeArtDirectionPlan(maybe.plan);
        }
      }
      scene = normalizeScene(sceneRow.scene, themeFromBrand(brand, planForTheme));
      if (sceneRow.layoutAudit) audit = sceneRow.layoutAudit as unknown as SceneAudit;
      else {
        const prep = await prepareScene(scene, { theme: scene.theme ?? themeFromBrand(brand, planForTheme), resolveImage: this.sceneImageResolver(companyId, workDir) });
        audit = prep.audit;
      }
    } else if (params.scene && typeof params.scene === "object" && !Array.isArray(params.scene)) {
      scene = normalizeScene(params.scene, themeFromBrand(brand, null));
      const prep = await prepareScene(scene, { theme: scene.theme ?? themeFromBrand(brand, null), resolveImage: this.sceneImageResolver(companyId, workDir) });
      audit = prep.audit;
    }
    const artDirectionId = asString(params.artDirectionId)
      ?? sceneRow?.artDirectionId
      ?? (artifactRow ? asString(artifactRow.metadata.artDirectionId) : null)
      ?? scene?.artDirectionId
      ?? null;
    let plan: ArtDirectionPlan | null = null;
    if (artDirectionId) {
      const resolvedPlan = await this.resolvePlanFor(companyId, { artDirectionId });
      plan = resolvedPlan.plan;
    } else if (scene?.theme?.artDirection && (scene.theme.artDirection as ArtDirectionPlan).schema === "squadia.art-direction.v1") {
      plan = scene.theme.artDirection as ArtDirectionPlan;
    } else {
      const brief = this.briefFromParams(params);
      const resolvedPlan = await this.resolvePlanFor(companyId, {
        brief,
        segment: asString(params.segment) ?? asString(asRecord(scene?.metadata).segment),
        format: asString(params.format) ?? (scene ? `${scene.width}:${scene.height}` : undefined),
        persist: false,
      });
      plan = resolvedPlan.plan;
    }
    const briefText = (asString(params.brief) ?? [
      plan.brief.objective, plan.brief.offer, plan.brief.product, plan.brief.audience, plan.brief.channel,
    ].filter(Boolean).join(". ")) || null;
    const evaluated = await this.runFileVisualReview({
      companyId,
      jobId: job.id,
      workDir,
      signal: ctx.signal,
      filePath: resolved.filePath,
      filename: resolved.filename,
      contentType: resolved.contentType,
      brand,
      plan,
      scene,
      audit,
      brief: briefText,
      expectedText: asArray(params.expectedText).map(String).filter(Boolean),
      forbiddenText: asArray(params.forbiddenText).map(String).filter(Boolean),
      mandatoryElements: asArray(params.mandatoryElements).map(String).filter(Boolean),
      forbiddenElements: asArray(params.forbiddenElements).map(String).filter(Boolean),
      expectedWidth: asNumber(params.expectedWidth) ?? asNumber(params.width),
      expectedHeight: asNumber(params.expectedHeight) ?? asNumber(params.height),
      expectedAspectRatio: asNumber(params.expectedAspectRatio),
      artifactId: resolved.artifactId ?? artifactRow?.id ?? null,
      sceneId: sceneRow?.id ?? asString(params.sceneId) ?? null,
      authorizeSpend: asBool(params.authorizeSpend),
      config,
      threshold: asNumber(params.threshold),
      visionProvider: asString(params.visionProvider),
    });
    return {
      reviewId: evaluated.reviewId,
      artifactId: resolved.artifactId ?? artifactRow?.id ?? null,
      sceneId: sceneRow?.id ?? null,
      source: {
        filename: resolved.filename,
        contentType: resolved.contentType,
        byteSize: resolved.byteSize,
        sha256: resolved.sha256,
      },
      ...(evaluated.report as unknown as JsonObject),
      summary: visualReviewSummary(evaluated.report),
      rubricDefinition: visualReviewRubricDescription(),
      iterationGuidance: evaluated.report.passed
        ? "Aprovado no limiar visual. Entregue o artefato (creative_request_approval se aplicável)."
        : "Reprovado/abaixo do limiar: ajuste a cena (layout/contraste/copy/paleta), crie nova versão com creative_scene_save, renderize novamente e repita creative_visual_review respeitando limites de execução/custo.",
    };
  }

  private async execVideoTimeline(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    let brand = await getBrandKit(this.db, companyId);
    let storyboard: VideoStoryboard;
    let storyboardRow: { id: string; sceneKey: string; version: number; artDirectionId: string | null } | null = null;
    let plan: ArtDirectionPlan | null = null;
    const storyboardId = asString(params.storyboardId) ?? asString(params.sceneId);
    if (storyboardId) {
      const row = await this.loadSceneRow(companyId, storyboardId);
      storyboard = storyboardFromSceneRow(row as unknown as Record<string, unknown>);
      storyboardRow = { id: row.id, sceneKey: row.sceneKey, version: row.version, artDirectionId: row.artDirectionId };
      if (row.artDirectionId) {
        const resolved = await this.resolvePlanFor(companyId, { artDirectionId: row.artDirectionId });
        plan = resolved.plan; brand = resolved.brand;
      }
    } else if (params.storyboard && typeof params.storyboard === "object" && !Array.isArray(params.storyboard)) {
      storyboard = normalizeStoryboard(params.storyboard);
    } else {
      const brief = this.briefFromParams(params);
      const resolved = await this.resolvePlanFor(companyId, {
        artDirectionId: asString(params.artDirectionId),
        brief,
        segment: asString(params.segment),
        issueId: job.issueId,
        persist: true,
      });
      plan = resolved.plan; brand = resolved.brand;
      const dims = this.dimensionsForParams(params, plan.brief.format ? this.dimensionsFromFormat(plan.brief.format) : { width: 1080, height: 1920 });
      storyboard = buildStoryboard({
        brand, plan,
        name: asString(params.name) ?? asString(params.title),
        width: dims.width, height: dims.height,
        fps: asNumber(params.fps) ?? 30,
        title: asString(params.title), subtitle: asString(params.subtitle), cta: asString(params.cta), eyebrow: asString(params.eyebrow),
        script: asString(params.script), narrationScript: asString(params.narrationScript),
        scenes: asArray(params.scenes),
        subtitles: params.subtitles !== false,
        artDirectionId: plan.id,
      });
    }
    if (!plan) {
      const candidateId = storyboardRow?.artDirectionId ?? asString(params.artDirectionId) ?? storyboard.artDirectionId ?? null;
      if (candidateId) {
        try {
          const resolved = await this.resolvePlanFor(companyId, { artDirectionId: candidateId });
          plan = resolved.plan; brand = resolved.brand;
        } catch {
          plan = null;
        }
      }
    }
    if (!plan) {
      const brief = this.briefFromParams(params);
      const resolved = await this.resolvePlanFor(companyId, {
        brief: { ...brief, format: brief.format ?? `${storyboard.width}:${storyboard.height}` },
        segment: asString(params.segment) ?? asString(asRecord(storyboard.metadata).segment),
        issueId: job.issueId,
        persist: true,
      });
      plan = resolved.plan; brand = resolved.brand;
      storyboard.artDirectionId = plan.id;
    }
    const resolveOptionalAudio = async (value: unknown): Promise<string | null> => {
      const src = pickSourceInput(value);
      if (!src) return null;
      const res = await resolveSource(src, { db: this.db, host: this.host, layout: this.layout, env: this.env }, { companyId, workDir });
      return res.filePath;
    };
    const narrationPath = await resolveOptionalAudio(params.narration ?? params.voiceover ?? params.narrationSource);
    const musicPath = await resolveOptionalAudio(params.music ?? params.musicSource);
    const format = (asString(params.format) ?? "mp4").toLowerCase() === "webm" ? "webm" as const : "mp4" as const;
    const quality = (["draft", "standard", "high"].includes(asString(params.quality) ?? "") ? asString(params.quality) : "standard") as "draft" | "standard" | "high";
    const baseName = sanitizeFilename(asString(params.filename) || `${slugFromFilename(storyboard.name || "timeline")}-${Date.now()}`, "video").replace(/\.(mp4|webm)$/i, "");
    const outputFilename = `${baseName}.${format}`;
    const outputPath = path.join(workDir, outputFilename);
    await ctx.report(5, "Preparando timeline e cenas");
    const rendered = await renderStoryboardFrames({
      storyboard,
      plan,
      brand,
      workDir,
      components: this.components,
      outputPath,
      format,
      quality,
      videoCodec: asString(params.videoCodec) as VideoCodecPreference | undefined,
      hardwareAcceleration: (asString(params.hardwareAcceleration) === "none" ? "none" : "auto"),
      narrationPath,
      musicPath,
      signal: ctx.signal,
      onProgress: (percent, label) => { void ctx.report(Math.max(2, Math.min(95, percent)), label); },
      resolveImage: this.sceneImageResolver(companyId, workDir),
    });
    await ctx.report(90, "Registrando vídeo e legendas");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename: outputFilename,
      contentType: format === "webm" ? "video/webm" : "video/mp4",
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        tool: "creative_render_video_timeline",
        renderer: "scene-graph-timeline-v1",
        storyboardId: storyboardRow?.id ?? null,
        storyboardKey: storyboardRow?.sceneKey ?? null,
        artDirectionId: plan.id ?? null,
        segment: plan.segment,
        conceptName: plan.conceptName,
        storyboard: storyboardSummary(storyboard),
        codec: rendered.codec,
        durationSeconds: rendered.durationSeconds,
        framesRendered: rendered.framesRendered,
        width: rendered.width,
        height: rendered.height,
        fps: rendered.fps,
        format,
        audioTracks: { narration: Boolean(narrationPath), music: Boolean(musicPath) },
        subtitles: { enabled: storyboard.subtitles.enabled, cueCount: storyboard.subtitles.cues.length, burnedIn: storyboard.subtitles.enabled && storyboard.subtitles.cues.length > 0 },
      },
    });
    const artifacts: JsonObject[] = [artifactSummary(artifact)];
    if (rendered.srt.trim()) {
      const srtPath = path.join(workDir, `${baseName}.srt`);
      const vttPath = path.join(workDir, `${baseName}.vtt`);
      await writeFile(srtPath, rendered.srt, "utf8");
      await writeFile(vttPath, rendered.vtt, "utf8");
      const srtArtifact = await this.artifacts.registerFile({ sourcePath: srtPath, filename: `${baseName}.srt`, contentType: "text/plain", context: this.artifactContext(job), metadata: { tool: "creative_render_video_timeline", kind: "subtitles-srt", cueCount: storyboard.subtitles.cues.length } });
      const vttArtifact = await this.artifacts.registerFile({ sourcePath: vttPath, filename: `${baseName}.vtt`, contentType: "text/plain", context: this.artifactContext(job), metadata: { tool: "creative_render_video_timeline", kind: "subtitles-vtt", cueCount: storyboard.subtitles.cues.length } });
      artifacts.push(artifactSummary(srtArtifact), artifactSummary(vttArtifact));
    }
    let visualReview: JsonObject | null = null;
    let reviewId: string | null = null;
    if (params.review !== false) {
      await ctx.report(94, "Revisão visual de frames representativos");
      const briefText = [plan.brief.objective, plan.brief.offer, plan.brief.product, plan.brief.audience].filter(Boolean).join(". ") || asString(params.brief) || null;
      try {
        const evaluated = await this.runFileVisualReview({
          companyId,
          jobId: job.id,
          workDir,
          signal: ctx.signal,
          filePath: outputPath,
          filename: outputFilename,
          contentType: format === "webm" ? "video/webm" : "video/mp4",
          brand,
          plan,
          scene: null,
          audit: null,
          brief: briefText,
          expectedText: asArray(params.expectedText).map(String).filter(Boolean),
          forbiddenText: asArray(params.forbiddenText).map(String).filter(Boolean),
          expectedWidth: rendered.width,
          expectedHeight: rendered.height,
          artifactId: artifact.id,
          authorizeSpend: asBool(params.authorizeSpend),
          config,
          threshold: asNumber(params.threshold),
          visionProvider: asString(params.visionProvider),
        });
        reviewId = evaluated.reviewId;
        visualReview = {
          ...visualReviewSummary(evaluated.report),
          reviewId,
          criticalFailures: evaluated.report.criticalFailures,
          limitations: evaluated.report.limitations,
          analyzedFrames: evaluated.report.analyzedFrames,
        } as unknown as JsonObject;
      } catch (err) {
        visualReview = { error: errorMessageOf(err), passed: false, score: null };
      }
    }
    await ctx.report(98, "Finalizando");
    return {
      artifact: artifactSummary(artifact),
      artifacts,
      storyboardId: storyboardRow?.id ?? null,
      artDirectionId: plan.id ?? null,
      durationSeconds: rendered.durationSeconds,
      framesRendered: rendered.framesRendered,
      width: rendered.width,
      height: rendered.height,
      fps: rendered.fps,
      format,
      codec: rendered.codec as unknown as JsonObject,
      subtitles: { cueCount: storyboard.subtitles.cues.length, artifacts: artifacts.slice(1) },
      storyboard: storyboardSummary(storyboard),
      visualReview,
      reviewId,
    };
  }

  private async ensureAnalysisForExecutor(
    job: JobRow,
    ctx: JobExecutionContext,
    config: {
      params: Record<string, unknown>;
      sourceParams: Record<string, unknown>;
      options?: JsonObject;
      kind?: "analysis" | "decompose";
      clientId?: string | null;
      campaignId?: string | null;
    },
  ): Promise<{ row: VideoAnalysisRow; knowledge: ReaVideoKnowledge; cached: boolean }> {
    const companyId = job.companyId;
    const analysisId = asString(config.params.analysisId) ?? asString(config.sourceParams.analysisId);
    if (analysisId) {
      const row = await this.loadVideoAnalysisRow(companyId, analysisId);
      if (row.status === "succeeded" && Object.keys(row.knowledge).length > 0) {
        return { row, knowledge: row.knowledge as unknown as ReaVideoKnowledge, cached: true };
      }
      const options = { ...asRecord(row.options), ...(config.options ?? {}), force: config.options?.force === true || asRecord(row.options).force === true };
      const sourceParams = {
        ...config.sourceParams,
        ...(row.sourceAssetId ? { assetId: row.sourceAssetId } : {}),
      };
      const out = await this.runReaVideoAnalysisCore({
        companyId,
        clientId: row.clientId,
        campaignId: row.campaignId,
        jobId: job.id,
        issueId: job.issueId,
        agentId: job.agentId,
        workDir: job.workDir!,
        signal: ctx.signal,
        report: (percent, label) => ctx.report(percent, label),
        row,
        kind: row.kind === "decompose" ? "decompose" : (config.kind ?? "analysis"),
        sourceParams,
        options,
        createdBy: row.createdBy ?? job.agentId ?? null,
      });
      return { row: out.row, knowledge: out.knowledge, cached: out.cached };
    }
    const clientId = asString(config.clientId) ?? asString(config.params.clientId) ?? null;
    const campaignId = asString(config.campaignId) ?? asString(config.params.campaignId) ?? null;
    const assetId = asString(config.sourceParams.assetId) ?? asString(config.params.assetId) ?? asString(asRecord(config.params.source).assetId) ?? null;
    const asset = assetId ? await this.db.getAsset(assetId).catch(() => null) : null;
    if (asset && asset.companyId !== companyId) throw new CreativeError("asset_not_found", `Ativo não encontrado: ${assetId}`);
    const options = {
      ...this.videoAnalysisOptions({ ...config.params, useGateway: config.params.useGateway === true, options: { ...asRecord(config.params.options), ...(config.options ?? {}) } }, config.kind ?? "analysis"),
      ...(config.options ?? {}),
    };
    const row = await this.createVideoAnalysisRow({
      companyId, clientId, campaignId, issueId: job.issueId,
      sourceAssetId: asset?.id ?? null, sourceArtifactId: null,
      kind: config.kind ?? "analysis",
      options,
      createdBy: job.agentId ?? null,
    });
    try {
      const out = await this.runReaVideoAnalysisCore({
        companyId, clientId, campaignId, jobId: job.id, issueId: job.issueId, agentId: job.agentId,
        workDir: job.workDir!, signal: ctx.signal,
        report: (percent, label) => ctx.report(percent, label),
        row, kind: config.kind ?? "analysis", sourceParams: config.sourceParams, options, createdBy: job.agentId ?? null,
      });
      return { row: out.row, knowledge: out.knowledge, cached: out.cached };
    } catch (err) {
      await this.db.updateVideoAnalysis(row.id, {
        status: "failed", error: errorMessageOf(err).slice(0, 1500), errorCode: err instanceof CreativeError ? err.code : "reavideo_failed",
        updatedAt: nowIso(), completedAt: nowIso(),
      }).catch(() => undefined);
      throw err;
    }
  }

  private async execReaVideoAnalyze(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const analysisId = asString(params.analysisId);
    const kind: "analysis" | "decompose" = asString(params.kind) === "decompose" ? "decompose" : "analysis";
    let row = analysisId ? await this.db.getVideoAnalysis(analysisId) : null;
    if (row && row.companyId !== companyId) throw new CreativeError("video_analysis_not_found", "Análise audiovisual não pertence a esta empresa.");
    if (!row) {
      row = await this.createVideoAnalysisRow({
        companyId,
        clientId: asString(params.clientId) ?? null,
        campaignId: asString(params.campaignId) ?? null,
        issueId: job.issueId,
        sourceAssetId: asString(params.sourceAssetId) ?? null,
        sourceArtifactId: null,
        kind,
        options: asRecord(params.options),
        createdBy: job.agentId ?? null,
      });
    }
    const options = { ...asRecord(row.options), ...asRecord(params.options) };
    const sourceParams: Record<string, unknown> = {
      ...(params.source ? { source: params.source } : {}),
      ...(asString(params.assetId) ? { assetId: asString(params.assetId) } : {}),
      ...(asString(params.sourceAssetId) ? { assetId: asString(params.sourceAssetId) } : {}),
      ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
      ...(asString(params.rightsHolder) ? { rightsHolder: params.rightsHolder } : {}),
    };
    try {
      const out = await this.runReaVideoAnalysisCore({
        companyId,
        clientId: row.clientId,
        campaignId: row.campaignId,
        jobId: job.id,
        issueId: job.issueId,
        agentId: job.agentId,
        workDir,
        signal: ctx.signal,
        report: (percent, label) => ctx.report(percent, label),
        row,
        kind,
        sourceParams,
        options,
        createdBy: job.agentId ?? null,
      });
      return { ...this.videoAnalysisPublicPayload(out.row, out.knowledge), analysisId: out.row.id, cached: out.cached };
    } catch (err) {
      await this.db.updateVideoAnalysis(row.id, {
        status: "failed",
        error: errorMessageOf(err).slice(0, 1500),
        errorCode: err instanceof CreativeError ? err.code : "reavideo_failed",
        updatedAt: nowIso(),
        completedAt: nowIso(),
      }).catch(() => undefined);
      throw err;
    }
  }

  private async saveReaVideoStemAssets(
    row: VideoAnalysisRow,
    knowledge: ReaVideoKnowledge,
    job: JobRow,
    packageDir: string,
  ): Promise<JsonObject> {
    const existing = asRecord(asRecord(row.artifacts).stemAssets);
    if (Object.keys(existing).length > 0) return existing;
    const assets: JsonObject = {};
    const stems = asRecord(knowledge.audio.stems);
    const names: Array<[string, string]> = [
      ["original", textValue(stems.original) || "original.wav"],
      ["vocals", textValue(stems.vocals) || "vocals.wav"],
      ["music", textValue(stems.music) || "music.wav"],
      ["effects", textValue(stems.effects) || "effects.wav"],
    ];
    for (const [role, filename] of names) {
      const rel = `stems/${filename}`;
      const filePath = path.resolve(packageDir, rel);
      const info = await stat(filePath).catch(() => null);
      if (!info?.isFile() || info.size <= 0) continue;
      const bytes = await readFile(filePath);
      let assetId: string | null = null;
      try {
        const saved = await this.assets.save({
          companyId: row.companyId,
          clientId: row.clientId,
          campaignId: row.campaignId,
          kind: "audio",
          name: `Stem ${role} — ${row.sourceFilename}`.slice(0, 180),
          filename,
          bytes,
          contentType: "audio/wav",
          tags: ["reavideo", "stem", role],
          status: "draft",
          approved: false,
          metadata: { analysisId: row.id, role, sourceVideoSha256: row.sourceSha256, mediaType: "audio" },
          provenance: { source: "reavideo", tool: "creative_audio_separate", analysisId: row.id, role, model: textValue(stems[role === "effects" ? "effects_model" : "model"]) || null },
          license: { type: "reference-derived", restrictions: "Stem extraído de referência autorizada; uso interno para análise/planejamento, não redistribuir.", commercialUse: null, attributionRequired: null },
        });
        assetId = saved.id;
      } catch (err) {
        this.logger.warn(`Falha ao salvar stem ${role}: ${errorMessageOf(err)}`);
      }
      const artifact = await this.registerReaVideoArtifact({
        companyId: job.companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId,
        packageDir, relativePath: rel, filename, contentType: "audio/wav",
        metadata: { analysisId: row.id, role, sourceFilename: row.sourceFilename },
      });
      assets[role] = { assetId, artifact, filename, byteSize: info.size, path: rel };
    }
    return assets;
  }

  private async execReaVideoStems(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const runtime = await this.requireReaVideoRuntime();
    const sourceParams: Record<string, unknown> = {
      ...(params.source ? { source: params.source } : {}),
      ...(asString(params.assetId) ? { assetId: asString(params.assetId) } : {}),
      ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
    };
    const ensured = await this.ensureAnalysisForExecutor(job, ctx, {
      params, sourceParams, options: { stems: true }, kind: "analysis",
      clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null,
    });
    let { row, knowledge } = ensured;
    const packageDir = row.packageDir;
    const stems = asRecord(knowledge.audio.stems);
    const stemsFilesReady = textValue(stems.original) && await stat(path.join(packageDir, "stems", textValue(stems.original))).then((info) => info.isFile()).catch(() => false);
    if (!stemsFilesReady) {
      await ctx.report(45, "Separando voz, música e efeitos com ReaVideo/ONNX");
      let sourcePath: string | null = row.sourceAssetId ? (await this.db.getAsset(row.sourceAssetId))?.filePath ?? null : null;
      if (!sourcePath) {
        const resolved = await this.resolveVideoSourceForEngine(companyId, sourceParams, job.workDir!, { clientId: row.clientId, campaignId: row.campaignId });
        sourcePath = resolved.filePath;
      }
      const ffmpeg = await this.components.resolveBinary("ffmpeg");
      if (!ffmpeg) throw new CreativeError("component_required", "FFmpeg é necessário para separar áudio.", { componentId: "ffmpeg" });
      const runtimeHome = path.join(this.layout.root, "reavideo", safeSegment(companyId, "company"), "home");
      await mkdir(runtimeHome, { recursive: true });
      await runReaVideoCli(runtime, ["stems", sourcePath, "-o", packageDir], {
        cwd: packageDir,
        signal: ctx.signal,
        timeoutMs: 10 * 60_000,
        env: { PATH: `${path.dirname(ffmpeg.path)}${path.delimiter}${process.env.PATH ?? ""}`, REA_VIDEO_HOME: runtimeHome },
      });
      const fresh = await parseBreakdownToKnowledge(await readBreakdownJson(packageDir), { analysisId: row.id });
      knowledge = { ...knowledge, audio: { ...knowledge.audio, stems: fresh.audio.stems, metrics: fresh.audio.metrics } };
      await this.db.updateVideoAnalysis(row.id, { knowledge: { ...row.knowledge, audio: { ...asRecord(row.knowledge.audio), stems: fresh.audio.stems } }, updatedAt: nowIso() });
      row = (await this.db.getVideoAnalysis(row.id)) ?? row;
    }
    await ctx.report(80, "Persistindo stems de áudio");
    const stemAssets = await this.saveReaVideoStemAssets(row, knowledge, job, packageDir);
    const artifacts = { ...asRecord(row.artifacts), stemAssets };
    await this.db.updateVideoAnalysis(row.id, { artifacts, updatedAt: nowIso() });
    return {
      analysisId: row.id,
      status: row.status,
      stems: knowledge.audio.stems,
      metrics: knowledge.audio.metrics,
      soundSources: knowledge.audio.soundSources,
      assets: stemAssets,
      limitations: [
        ...(knowledge.limitations ?? []).slice(0, 3),
        `Separação local com ${textValue(asRecord(knowledge.audio.stems).model) || "UVR MDX-Net"} e ${textValue(asRecord(knowledge.audio.stems).effects_model) || "BandIt v2"}; stems derivados da referência autorizada.`,
      ],
    };
  }

  private async execReaVideoCamera(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const sourceParams: Record<string, unknown> = {
      ...(params.source ? { source: params.source } : {}),
      ...(asString(params.assetId) ? { assetId: asString(params.assetId) } : {}),
      ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
    };
    await ctx.report(15, "Obtendo/análise de câmera e fotografia");
    const { row, knowledge } = await this.ensureAnalysisForExecutor(job, ctx, {
      params, sourceParams, options: { ...asRecord(params.options), ...(params.useGateway === true ? { useGateway: true } : {}) }, kind: "analysis",
      clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null,
    });
    const report = buildCameraReport(knowledge);
    const cameraPath = path.join(row.packageDir, "squadia-camera.json");
    await writeFile(cameraPath, JSON.stringify(report, null, 2), "utf8");
    const artifact = await this.registerReaVideoArtifact({
      companyId: job.companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId,
      packageDir: row.packageDir, relativePath: "squadia-camera.json", filename: `${slugFromFilename(row.sourceFilename || "video")}-camera.json`,
      contentType: "application/json", metadata: { analysisId: row.id, kind: "camera_analysis" },
    });
    const asset = await this.registerReaVideoPackageAsset({
      companyId: job.companyId, clientId: row.clientId, campaignId: row.campaignId, packageDir: row.packageDir,
      relativePath: "squadia-camera.json", kind: "document", name: `Análise de câmera — ${row.sourceFilename}`, contentType: "application/json",
      tags: ["camera-analysis", "analysis"], approved: true, analysisId: row.id, sourceSha256: row.sourceSha256,
    });
    const artifacts = { ...asRecord(row.artifacts), cameraReport: { artifact, assetId: asset?.id ?? null, generatedAt: nowIso() } };
    await this.db.updateVideoAnalysis(row.id, { artifacts, updatedAt: nowIso() });
    return { analysisId: row.id, cameraReport: report, artifact, assetId: asset?.id ?? null };
  }

  private async execReaVideoStoryboard(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const sourceParams: Record<string, unknown> = {
      ...(params.source ? { source: params.source } : {}),
      ...(asString(params.assetId) ? { assetId: asString(params.assetId) } : {}),
      ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
    };
    await ctx.report(15, "Obtendo conhecimento audiovisual da referência");
    const { row, knowledge } = await this.ensureAnalysisForExecutor(job, ctx, {
      params, sourceParams, options: { ...asRecord(params.options), ...(params.useGateway === true ? { useGateway: true } : {}) }, kind: "analysis",
      clientId: asString(params.clientId) ?? null, campaignId: asString(params.campaignId) ?? null,
    });
    const rawBriefRecord = { ...asRecord(params), ...asRecord(params.brief) };
    const brief = normalizeProductionBrief({
      ...rawBriefRecord,
      objective: asString(rawBriefRecord.objective) ?? `Criar novo vídeo original orientado pelas técnicas observadas na referência ${row.sourceFilename}`,
      ...(asString(params.headline) ? { headline: asString(params.headline) } : {}),
      ...(asString(params.body) ? { body: asString(params.body) } : {}),
      ...(asString(params.callToAction) ? { callToAction: asString(params.callToAction) } : {}),
    });
    const resolved = await this.resolvePlanFor(companyId, { brief: brief as unknown as Record<string, unknown>, persist: false });
    const brand = resolved.brand;
    const refIds = new Set<string>();
    for (const id of asArray(params.referenceAssetIds)) if (asString(id)) refIds.add(String(id));
    try {
      const mem = await this.memory.resolve({ companyId, clientId: row.clientId, campaignId: row.campaignId, briefText: brief.objective, limit: 8 });
      for (const id of mem.referenceAssetIds) refIds.add(id);
    } catch {
      // memory optional
    }
    const safeRefs: string[] = [];
    for (const id of [...refIds].slice(0, 12)) {
      const asset = await this.db.getAsset(id).catch(() => null);
      if (!asset || asset.companyId !== companyId || asset.status === "archived" || !asset.contentType.startsWith("image/")) continue;
      if (asset.clientId && asset.clientId !== row.clientId) continue;
      if (asset.campaignId && asset.campaignId !== row.campaignId) continue;
      if (!asset.approved) continue;
      safeRefs.push(asset.id);
      if (safeRefs.length >= 6) break;
    }
    const width = Math.max(64, Math.min(8192, Math.round(asNumber(params.width) ?? 1080)));
    const height = Math.max(64, Math.min(8192, Math.round(asNumber(params.height) ?? 1920)));
    const fps = Math.max(1, Math.min(60, Math.round(asNumber(params.fps) ?? knowledge.source.fps ?? 30)));
    const targetDuration = Math.max(1, Math.min(60, asNumber(params.durationSeconds) ?? knowledge.source.durationSeconds ?? 6));
    const storyboard = buildOriginalStoryboard(knowledge, {
      brief: {
        objective: brief.objective,
        product: brief.product,
        offer: brief.offer,
        audience: brief.audience,
        headline: brief.headline,
        body: brief.body,
        callToAction: brief.callToAction,
        mandatoryText: brief.mandatoryText,
      },
      brand,
      width,
      height,
      fps,
      targetDurationSeconds: targetDuration,
      maxScenes: Math.max(1, Math.min(8, Math.round(asNumber(params.maxScenes) ?? 8))),
      referenceAssetIds: safeRefs,
      referenceAnalysisId: row.id,
    });
    await ctx.report(55, "Persistindo storyboard editável e timeline");
    const name = asString(params.name) ?? storyboard.name ?? `Storyboard — ${row.sourceFilename}`;
    const sceneKey = slugFromFilename(name || "storyboard");
    const version = await this.db.nextSceneVersion(companyId, sceneKey);
    const storyboardId = newId();
    await this.db.insertScene({
      id: storyboardId,
      companyId,
      issueId: job.issueId,
      artDirectionId: null,
      sceneKey,
      version,
      parentSceneId: null,
      name: storyboard.name,
      kind: "timeline",
      width: storyboard.width,
      height: storyboard.height,
      scene: storyboard as unknown as JsonObject,
      layoutAudit: null,
      createdAt: nowIso(),
    });
    const storyboardPath = path.join(row.packageDir, "squadia-storyboard.json");
    await writeFile(storyboardPath, JSON.stringify({ storyboardId, projectId: null, analysisId: row.id, storyboard }, null, 2), "utf8");
    const storyboardAsset = await this.registerReaVideoPackageAsset({
      companyId, clientId: row.clientId, campaignId: row.campaignId, packageDir: row.packageDir,
      relativePath: "squadia-storyboard.json", kind: "document", name: `Storyboard original — ${row.sourceFilename}`,
      contentType: "application/json", tags: ["storyboard", "original-production"], approved: true, analysisId: row.id, sourceSha256: row.sourceSha256,
    });
    const storyboardArtifact = await this.registerReaVideoArtifact({
      companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId, packageDir: row.packageDir,
      relativePath: "squadia-storyboard.json", filename: `${slugFromFilename(row.sourceFilename || "video")}-storyboard.json`,
      contentType: "application/json", metadata: { analysisId: row.id, storyboardId, sceneKey, version },
    });
    let projectId: string | null = null;
    let otioArtifact: JsonObject | null = null;
    let otioAssetId: string | null = null;
    if (params.createProject !== false) {
      const studioDocument = buildStudioDocumentFromStoryboard(storyboard, brand, { name, referenceAnalysisId: row.id });
      studioDocument.metadata = { ...(studioDocument.metadata ?? {}), storyboardId, sceneKey, sceneVersion: version, analysisId: row.id };
      const project = await this.persistStudioProjectRow({
        companyId, existing: null, document: studioDocument, name, kind: "video",
        clientId: row.clientId, campaignId: row.campaignId, status: "draft", createdBy: job.agentId ?? null,
        note: "created from ReaVideo analysis storyboard", snapshot: true,
      });
      projectId = project.id;
      const otio = studioToOtio(studioDocument);
      const otioFilename = `${slugFromFilename(name || "storyboard")}-v${project.version}.otio`;
      const otioPath = path.join(row.packageDir, otioFilename);
      await writeFile(otioPath, JSON.stringify(otio, null, 2), "utf8");
      otioArtifact = await this.registerReaVideoArtifact({
        companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId, packageDir: row.packageDir,
        relativePath: otioFilename, filename: otioFilename, contentType: "application/json",
        metadata: { analysisId: row.id, storyboardId, studioProjectId: project.id, format: "OpenTimelineIO JSON (Timeline.1)" },
      });
      const otioAsset = await this.registerReaVideoPackageAsset({
        companyId, clientId: row.clientId, campaignId: row.campaignId, packageDir: row.packageDir,
        relativePath: otioFilename, kind: "editable-project", name: `Timeline OTIO editável — ${name}`,
        contentType: "application/json", tags: ["otio", "timeline", "editable"], approved: true, analysisId: row.id, sourceSha256: row.sourceSha256,
      });
      otioAssetId = otioAsset?.id ?? null;
    }
    let memoryId: string | null = null;
    try {
      const memory = await this.memory.save({
        companyId, clientId: row.clientId, campaignId: row.campaignId,
        kind: "storyboard",
        name: `Storyboard original — ${name}`.slice(0, 180),
        description: `Storyboard original (${storyboard.scenes.length} cenas, ${storyboard.durationSeconds}s) orientado por técnicas da referência ${row.sourceFilename}; sem cópia de conteúdo protegido.`,
        tags: ["reavideo", "storyboard", "original-production"],
        scope: row.campaignId ? "campaign" : row.clientId ? "client" : "company",
        assetId: storyboardAsset?.id ?? null,
        referenceAssetIds: [row.sourceAssetId, row.videoMdAssetId, storyboardAsset?.id, otioAssetId].filter((value): value is string => Boolean(value)),
        content: {
          analysisId: row.id, storyboardId, projectId, sceneKey, version,
          storyboard: { scenes: storyboard.scenes.length, durationSeconds: storyboard.durationSeconds, width: storyboard.width, height: storyboard.height, fps: storyboard.fps, beatTemplate: knowledge.creativeGuidance.beatTemplate },
          originalProduction: true,
          doNotCopy: knowledge.creativeGuidance.doNotCopy,
          otioArtifactId: textValue(asRecord(otioArtifact).artifactId) || null,
        },
        status: "active", approved: true, createdBy: job.agentId ?? null,
      });
      memoryId = memory.id;
    } catch (err) {
      this.logger.warn(`Falha ao salvar memória do storyboard: ${errorMessageOf(err)}`);
    }
    const artifacts = {
      ...asRecord(row.artifacts),
      storyboardEdit: { storyboardId, storyboardAssetId: storyboardAsset?.id ?? null, storyboardArtifact, projectId, otioArtifact, otioAssetId, memoryId, sceneKey, version, generatedAt: nowIso() },
    };
    await this.db.updateVideoAnalysis(row.id, {
      artifacts,
      storyboardAssetId: storyboardAsset?.id ?? row.storyboardAssetId,
      timelineAssetId: otioAssetId ?? row.timelineAssetId,
      updatedAt: nowIso(),
    });
    await ctx.report(95, "Storyboard e projeto editável criados");
    return {
      analysisId: row.id,
      storyboardId,
      sceneKey,
      version,
      projectId,
      memoryId,
      storyboard: storyboard as unknown as JsonObject,
      summary: storyboardSummary(storyboard) as unknown as JsonObject,
      assets: { storyboardAssetId: storyboardAsset?.id ?? null, otioAssetId, sourceAnalysisAssetId: row.sourceAssetId },
      artifacts: { storyboard: storyboardArtifact, otio: otioArtifact },
      originalProduction: true,
      doNotCopy: knowledge.creativeGuidance.doNotCopy,
      nextSteps: [
        "Edite o projeto no Creative Studio (camadas/timeline) ou exporte/importe OTIO com creative_studio_otio_export/import.",
        "Renderize com creative_render_video_timeline usando storyboardId ou siga para creative_video_plan com execute=true.",
      ],
    };
  }

  private async execReaVideoPlan(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const analysisId = asString(params.analysisId);
    if (!analysisId) throw new CreativeError("analysis_id_required", "Informe analysisId.");
    const row = await this.loadVideoAnalysisRow(companyId, analysisId);
    if (row.status !== "succeeded" || Object.keys(row.knowledge).length === 0) {
      throw new CreativeError("video_analysis_not_ready", `A análise ${analysisId} ainda não está concluída.`);
    }
    const knowledge = row.knowledge as unknown as ReaVideoKnowledge;
    const brief = normalizeProductionBrief(params.brief ?? params);
    const spec = normalizeProductionSpec({ ...asRecord(params.spec), kind: "video", referenceAnalysisId: analysisId });
    const resolved = await this.resolvePlanFor(companyId, {
      brief: brief as unknown as Record<string, unknown>,
      persist: true,
      issueId: job.issueId,
      name: asString(params.name) ?? brief.product ?? brief.headline,
    });
    const effectiveBrand = applyMemoryStyleToBrand(resolved.brand, []);
    const effectivePlan = applyMemoryStyleToPlan(resolved.plan, []);
    const references = await this.buildReferencesForPlanning(companyId, brief, spec, effectiveBrand);
    const guidance = buildReferenceGuidance(knowledge, brief.objective);
    await ctx.report(40, "Orquestrando produção original orientada pela análise ReaVideo");
    const config = await this.loadConfig(companyId);
    const orchestrationPlan = await this.planCreativeFor(companyId, {
      brief,
      spec,
      plan: effectivePlan,
      references,
      brand: effectiveBrand,
      config,
      referenceVideo: guidance as unknown as import("./orchestrator.js").ReferenceVideoGuidance,
    }, { jobId: job.id, workDir: job.workDir!, signal: ctx.signal });
    const summary = orchestrationPlanSummary(orchestrationPlan);
    const planPath = path.join(row.packageDir, `squadia-video-plan-${job.id.slice(0, 8)}.json`);
    await writeFile(planPath, JSON.stringify({ analysisId, brief, spec, referenceGuidance: guidance, plan: orchestrationPlan }, null, 2), "utf8");
    const planArtifact = await this.registerReaVideoArtifact({
      companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId, packageDir: row.packageDir,
      relativePath: path.basename(planPath), filename: `${slugFromFilename(brief.product || "plano")}-video-plan.json`,
      contentType: "application/json", metadata: { analysisId, kind: "video-plan" },
    });
    const planAsset = await this.registerReaVideoPackageAsset({
      companyId, clientId: row.clientId, campaignId: row.campaignId, packageDir: row.packageDir,
      relativePath: path.basename(planPath), kind: "document", name: `Plano audiovisual original — ${brief.product ?? brief.headline ?? "produção"}`,
      contentType: "application/json", tags: ["video-plan", "orchestration", "original-production"], approved: true, analysisId, sourceSha256: row.sourceSha256,
    });
    const artifacts = { ...asRecord(row.artifacts), lastPlan: { artifact: planArtifact, assetId: planAsset?.id ?? null, analysisId, generatedAt: nowIso() } };
    await this.db.updateVideoAnalysis(row.id, { artifacts, updatedAt: nowIso() });
    return {
      analysisId: row.id,
      planning: orchestrationPlan.planning,
      summary,
      orchestrationPlan: orchestrationPlan as unknown as JsonObject,
      referenceGuidance: guidance,
      brief: brief as unknown as JsonObject,
      spec: spec as unknown as JsonObject,
      artifacts: { plan: planArtifact },
      assets: { planAssetId: planAsset?.id ?? null },
      nextStep: "Chame creative_video_plan com execute=true (ou creative_production_run com spec.referenceAnalysisId) para produzir usando este plano; métodos/recursos podem ser ajustados no spec.",
    };
  }

  private async execReaVideoCompare(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const refId = asString(params.referenceAnalysisId);
    const targetId = asString(params.targetAnalysisId);
    let reference: { row: VideoAnalysisRow; knowledge: ReaVideoKnowledge };
    let target: { row: VideoAnalysisRow; knowledge: ReaVideoKnowledge };
    await ctx.report(10, "Obtendo análise da referência");
    if (refId) {
      const row = await this.loadVideoAnalysisRow(companyId, refId);
      if (row.status !== "succeeded" || Object.keys(row.knowledge).length === 0) throw new CreativeError("video_analysis_not_ready", `Análise de referência ${refId} não está concluída.`);
      reference = { row, knowledge: row.knowledge as unknown as ReaVideoKnowledge };
    } else {
      const out = await this.ensureAnalysisForExecutor(job, ctx, {
        params: { ...params, analysisId: undefined },
        sourceParams: {
          ...(params.referenceSource ? { source: params.referenceSource } : {}),
          ...(asString(params.referenceAssetId) ? { assetId: asString(params.referenceAssetId) } : {}),
          ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
        },
        kind: "decompose",
        clientId: asString(params.clientId) ?? null,
        campaignId: asString(params.campaignId) ?? null,
      });
      reference = { row: out.row, knowledge: out.knowledge };
    }
    await ctx.report(45, "Obtendo análise do vídeo produzido");
    if (targetId) {
      const row = await this.loadVideoAnalysisRow(companyId, targetId);
      if (row.status !== "succeeded" || Object.keys(row.knowledge).length === 0) throw new CreativeError("video_analysis_not_ready", `Análise do resultado ${targetId} não está concluída.`);
      target = { row, knowledge: row.knowledge as unknown as ReaVideoKnowledge };
    } else {
      const out = await this.ensureAnalysisForExecutor(job, ctx, {
        params: { ...params, analysisId: undefined },
        sourceParams: {
          ...(params.targetSource ? { source: params.targetSource } : {}),
          ...(asString(params.targetArtifactId) ? { source: { artifactId: asString(params.targetArtifactId) } } : {}),
          ...(asString(params.targetAssetId) ? { assetId: asString(params.targetAssetId) } : {}),
          ...(params.authorizedUse === true ? { authorizedUse: true } : {}),
        },
        kind: "decompose",
        clientId: asString(params.clientId) ?? null,
        campaignId: asString(params.campaignId) ?? null,
      });
      target = { row: out.row, knowledge: out.knowledge };
    }
    await ctx.report(80, "Comparando estrutura, ritmo, câmera, áudio e estilo");
    const comparison = compareKnowledge(reference.knowledge, target.knowledge);
    const compareId = newId();
    const compareDir = path.join(this.layout.root, "reavideo", safeSegment(companyId, "company"), reference.row.id);
    await mkdir(compareDir, { recursive: true });
    const compareJsonPath = path.join(compareDir, `squadia-compare-${compareId.slice(0, 8)}.json`);
    const compareMdPath = path.join(compareDir, `squadia-compare-${compareId.slice(0, 8)}.md`);
    await writeFile(compareJsonPath, JSON.stringify({ compareId, referenceAnalysisId: reference.row.id, targetAnalysisId: target.row.id, comparison }, null, 2), "utf8");
    const dims = asRecord(comparison.dimensions);
    const md = [
      `# Comparação audiovisual — ${reference.row.sourceFilename} × ${target.row.sourceFilename}`,
      "",
      `- **Score estrutural/técnico:** ${String(comparison.score)}/100`,
      `- **Referência:** ${reference.row.sourceFilename} (${reference.knowledge.shots.length} cenas, ${reference.knowledge.source.durationSeconds}s)`,
      `- **Resultado:** ${target.row.sourceFilename} (${target.knowledge.shots.length} cenas, ${target.knowledge.source.durationSeconds}s)`,
      "",
      "## Dimensões",
      ...Object.entries(dims).map(([key, value]) => `- ${key}: ${String(value)}%`),
      "",
      "## Sugestões",
      ...asArray(comparison.suggestions).map((item) => `- ${String(item)}`),
      "",
      "## Propriedade intelectual",
      `- ${String(comparison.ipNotice ?? "")}`,
      "",
      "## Limitações",
      ...asArray(comparison.limitations).map((item) => `- ${String(item)}`),
      "",
    ].join("\n");
    await writeFile(compareMdPath, md, "utf8");
    const jsonArtifact = await this.registerReaVideoArtifact({ companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId, packageDir: compareDir, relativePath: path.basename(compareJsonPath), filename: `compare-${compareId.slice(0, 8)}.json`, contentType: "application/json", metadata: { compareId, referenceAnalysisId: reference.row.id, targetAnalysisId: target.row.id } });
    const mdArtifact = await this.registerReaVideoArtifact({ companyId, jobId: job.id, issueId: job.issueId, agentId: job.agentId, packageDir: compareDir, relativePath: path.basename(compareMdPath), filename: `compare-${compareId.slice(0, 8)}.md`, contentType: "text/markdown", metadata: { compareId, referenceAnalysisId: reference.row.id, targetAnalysisId: target.row.id } });
    const jsonAsset = await this.registerReaVideoPackageAsset({ companyId, clientId: reference.row.clientId, campaignId: reference.row.campaignId, packageDir: compareDir, relativePath: path.basename(compareJsonPath), kind: "document", name: `Comparação audiovisual (JSON) — ${reference.row.sourceFilename} × ${target.row.sourceFilename}`, contentType: "application/json", tags: ["video-compare"], approved: true, analysisId: reference.row.id, sourceSha256: reference.row.sourceSha256 });
    const artifacts = { ...asRecord(reference.row.artifacts) };
    const previous = asArray(artifacts.compareReports);
    previous.push({ compareId, targetAnalysisId: target.row.id, score: comparison.score, jsonArtifact, mdArtifact, jsonAssetId: jsonAsset?.id ?? null, generatedAt: nowIso() });
    artifacts.compareReports = previous.slice(-20);
    await this.db.updateVideoAnalysis(reference.row.id, { artifacts, updatedAt: nowIso() });
    await ctx.report(98, "Comparação concluída");
    return {
      compareId,
      referenceAnalysisId: reference.row.id,
      targetAnalysisId: target.row.id,
      comparison,
      artifacts: { json: jsonArtifact, markdown: mdArtifact },
      assets: { jsonAssetId: jsonAsset?.id ?? null },
    };
  }


  private async execInstallComponent(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const componentId = asString(params.componentId);
    if (!componentId) throw new CreativeError("component_id_required", "componentId é obrigatório");
    if (asString(params.action) === "uninstall" || params.uninstall === true) {
      const removed = await this.components.uninstallComponent(componentId);
      return { ...removed, action: "uninstall" };
    }
    const result = await this.components.installComponent(componentId, {
      authorize: asBool(params.authorize),
      signal: ctx.signal,
      onProgress: (progress: InstallProgress) => {
        void ctx.report(progress.percent, progress.message);
      },
    });
    ctx.job.issueId;
    return {
      componentId: result.componentId,
      version: result.version,
      installPath: result.installPath,
      alreadyInstalled: result.alreadyInstalled,
      license: result.status.license,
      installedAt: result.status.installedAt,
    };
  }

  private async execGenerateImage(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const config = await this.loadConfig(companyId);
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const provider = (asString(params.provider) ?? "local").toLowerCase();
    const width = asNumber(params.width) ?? (typeof template?.spec.width === "number" ? template.spec.width as number : undefined);
    const height = asNumber(params.height) ?? (typeof template?.spec.height === "number" ? template.spec.height as number : undefined);
    const requestedFormat = (asString(params.format) ?? "png").toLowerCase();
    await ctx.report(5, provider === "local" ? "Compondo imagem local" : `Solicitando imagem ao provedor ${provider}`);

    let outputPath: string;
    let filename: string;
    let contentType: string;
    let metadata: JsonObject;

    if (provider === "local") {
      const format = (["png", "jpeg", "webp", "svg"].includes(requestedFormat) ? requestedFormat : "png") as ImageOutputFormat;
      let backgroundPath: string | null = null;
      const bgSource = pickSourceInput(params.backgroundImage);
      if (bgSource) {
        const resolved = await resolveSource(
          bgSource,
          { db: this.db, host: this.host, layout: this.layout, env: this.env },
          { companyId, workDir },
        );
        backgroundPath = resolved.filePath;
      }
      if (ctx.signal.aborted) throw new CreativeError("job_canceled", "Job cancelado");
      let artDirection: ArtDirectionPlan | null = null;
      if (asString(params.artDirectionId) || params.artDirection || params.brief || asString(params.segment) || params.engine === "scene-graph") {
        const brief = {
          ...this.briefFromParams(params),
          objective: asString(params.brief) ?? asString(params.objective) ?? asString(params.prompt) ?? asString(params.title),
          offer: asString(params.offer) ?? asString(params.subtitle),
          product: asString(params.product) ?? asString(params.eyebrow),
          headline: asString(params.headline) ?? asString(params.title),
          callToAction: asString(params.callToAction) ?? asString(params.cta),
          format: asString(params.aspect) ?? `${width ?? 1080}:${height ?? 1080}`,
        };
        const resolvedPlan = await this.resolvePlanFor(companyId, {
          artDirectionId: asString(params.artDirectionId),
          brief,
          segment: asString(params.segment),
          issueId: job.issueId,
          persist: true,
        });
        artDirection = resolvedPlan.plan;
      }
      const composed = await composeLocalImage({
        width,
        height,
        format,
        template,
        brand,
        title: asString(params.title),
        subtitle: asString(params.subtitle),
        body: asString(params.body),
        eyebrow: asString(params.eyebrow),
        badge: asString(params.badge),
        cta: asString(params.cta),
        footer: asString(params.footer),
        prompt: asString(params.prompt),
        backgroundImagePath: backgroundPath,
        logoRole: asString(params.logoRole),
        seed: (params.seed as string | number | undefined) ?? undefined,
        quality: asNumber(params.quality),
        artDirection,
      });
      const ext = extensionFor(format);
      filename = sanitizeFilename(
        asString(params.filename) || `${template?.slug ?? "creative"}-${Date.now()}.${ext}`,
        "image",
        `.${ext}`,
      );
      outputPath = path.join(workDir, filename);
      await writeFile(outputPath, composed.buffer);
      contentType = composed.contentType;
      metadata = {
        provider: "local",
        tool: "creative_generate_image",
        template: template?.slug ?? null,
        ...composed.metadata,
        prompt: asString(params.prompt)?.slice(0, 1000) ?? null,
      };
    } else {
      const prompt = asString(params.prompt)
        ?? [asString(params.title), asString(params.subtitle), asString(params.body)].filter(Boolean).join(". ");
      if (!prompt) throw new CreativeError("prompt_required", "Informe prompt (ou title/subtitle) para geração com provedor externo");
      const targetW = width ?? 1024;
      const targetH = height ?? 1024;
      const output = await this.providers.generateImage(
        config,
        {
          provider,
          prompt,
          negativePrompt: asString(params.negativePrompt),
          width: targetW,
          height: targetH,
        },
        {
          companyId,
          jobId: job.id,
          workDir,
          signal: ctx.signal,
          authorizeSpend: asBool(params.authorizeSpend),
        },
      );
      await ctx.report(65, "Normalizando imagem do provedor");
      const format = (requestedFormat === "svg" ? "png" : requestedFormat) as OutputImageFormat;
      const normalized = await editImage(output.bytes, {
        format: ["png", "jpeg", "webp"].includes(format) ? format : "png",
        resize: (asNumber(params.width) || asNumber(params.height))
          ? { width: targetW, height: targetH, fit: "cover" }
          : undefined,
        quality: asNumber(params.quality) ?? 90,
      }, []);
      const ext = extensionFor(normalized.format);
      filename = sanitizeFilename(
        asString(params.filename) || `${provider}-${Date.now()}.${ext}`,
        "image",
        `.${ext}`,
      );
      outputPath = path.join(workDir, filename);
      await writeFile(outputPath, normalized.buffer);
      contentType = normalized.contentType;
      metadata = {
        provider: output.providerId,
        providerMetadata: output.metadata,
        tool: "creative_generate_image",
        template: template?.slug ?? null,
        prompt: prompt.slice(0, 1000),
        negativePrompt: asString(params.negativePrompt) ?? null,
        width: normalized.width,
        height: normalized.height,
        format: normalized.format,
        ...normalized.metadata,
      };
    }

    await ctx.report(85, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        ...metadata,
        jobId: job.id,
        paramsHash: sha256Hex(JSON.stringify({ ...params, waitMs: undefined })).slice(0, 16),
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      provider,
      width: metadata.width ?? width ?? null,
      height: metadata.height ?? height ?? null,
      format: metadata.format ?? requestedFormat,
    };
  }

  private async execEditImage(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source para editar a imagem");
    const resolved = await resolveSource(
      source,
      { db: this.db, host: this.host, layout: this.layout, env: this.env },
      { companyId, workDir },
    );
    await ctx.report(15, "Carregando imagem");
    const inputBuffer = await readFile(resolved.filePath);
    const operationsInput = asRecord(params.operations);
    const operations: ImageOperationInput = {
      crop: operationsInput.crop as ImageOperationInput["crop"] ?? (params.crop as ImageOperationInput["crop"]),
      resize: operationsInput.resize as ImageOperationInput["resize"] ?? (params.resize as ImageOperationInput["resize"]),
      rotate: asNumber(operationsInput.rotate ?? params.rotate),
      flip: asBool(operationsInput.flip ?? params.flip),
      flop: asBool(operationsInput.flop ?? params.flop),
      grayscale: asBool(operationsInput.grayscale ?? params.grayscale),
      blur: asNumber(operationsInput.blur ?? params.blur),
      sharpen: (operationsInput.sharpen ?? params.sharpen) as ImageOperationInput["sharpen"],
      normalize: asBool(operationsInput.normalize ?? params.normalize),
      modulate: (operationsInput.modulate ?? params.modulate) as ImageOperationInput["modulate"],
      trim: asBool(operationsInput.trim ?? params.trim),
      trimTolerance: asNumber(operationsInput.trimTolerance ?? params.trimTolerance),
      background: asString(operationsInput.background ?? params.background),
      format: (asString(operationsInput.format ?? params.format) ?? asString(params.outputFormat)) as ImageOperationInput["format"],
      quality: asNumber(operationsInput.quality ?? params.quality),
      maxBytes: asNumber(operationsInput.maxBytes ?? params.maxBytes),
      maxWidth: asNumber(operationsInput.maxWidth ?? params.maxWidth),
      maxHeight: asNumber(operationsInput.maxHeight ?? params.maxHeight),
    };
    const layers: CompositeLayer[] = [];
    const brand = await getBrandKit(this.db, companyId);
    const rawLayers = asArray(params.layers ?? (params.operations ? asRecord(params.operations).layers : undefined));
    for (const rawLayer of rawLayers) {
      const layer = asRecord(rawLayer);
      const type = asString(layer.type) ?? (layer.text !== undefined ? "text" : "image");
      if (type === "text") {
        layers.push({
          type: "text",
          text: String(layer.text ?? ""),
          x: layer.x as number | string | undefined,
          y: layer.y as number | string | undefined,
          offsetX: asNumber(layer.offsetX),
          offsetY: asNumber(layer.offsetY),
          opacity: asNumber(layer.opacity),
          fontSize: asNumber(layer.fontSize),
          color: asString(layer.color),
          background: asString(layer.background),
          padding: asNumber(layer.padding),
          fontFamily: asString(layer.fontFamily) ?? brand.fonts.body,
          fontWeight: asNumber(layer.fontWeight),
          maxWidth: asNumber(layer.maxWidth),
          radius: asNumber(layer.radius),
        });
      } else {
        let imageBuffer: Buffer | null = null;
        const wantsBrandLogo = Boolean(asString(layer.logoRole) || asString(layer.role)) && !layer.source && !asString(layer.sourceFilePath) && !asString(layer.dataBase64);
        if (wantsBrandLogo) {
          const role = asString(layer.logoRole) ?? asString(layer.role) ?? "primary";
          const logo = brand.logos.find((entry) => entry.role === role) ?? brand.logos[0];
          if (logo) imageBuffer = await readFile(logo.filePath).catch(() => null);
        }
        const layerSource = pickSourceInput(layer.source) ?? (asString(layer.sourceFilePath) ? { filePath: asString(layer.sourceFilePath) } : null);
        if (!imageBuffer && layerSource) {
          const layerResolved = await resolveSource(
            layerSource,
            { db: this.db, host: this.host, layout: this.layout, env: this.env },
            { companyId, workDir },
          );
          imageBuffer = await readFile(layerResolved.filePath);
        }
        if (!imageBuffer && asString(layer.dataBase64)) {
          imageBuffer = Buffer.from(asString(layer.dataBase64)!, "base64");
        }
        if (!imageBuffer) throw new CreativeError("overlay_source_missing", "Camada de imagem requer source, logoRole/dataBase64");
        layers.push({
          type: "image",
          input: imageBuffer,
          x: layer.x as number | string | undefined,
          y: layer.y as number | string | undefined,
          offsetX: asNumber(layer.offsetX),
          offsetY: asNumber(layer.offsetY),
          opacity: asNumber(layer.opacity),
          width: asNumber(layer.width),
          height: asNumber(layer.height),
          fit: layer.fit as CompositeLayer["fit"],
          blend: asString(layer.blend),
        });
      }
    }
    await ctx.report(35, "Aplicando operações");
    const result = await editImage(inputBuffer, operations, layers);
    const filename = sanitizeFilename(
      asString(params.filename) || `edited-${Date.now()}.${extensionFor(result.format)}`,
      "image",
      `.${extensionFor(result.format)}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, result.buffer);
    await ctx.report(85, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType: result.contentType,
      context: this.artifactContext(job),
      slug: asString(params.slug),
      metadata: {
        tool: "creative_edit_image",
        source: {
          filename: resolved.filename,
          sha256: resolved.sha256,
          source: resolved.source,
          artifactId: resolved.artifactId ?? null,
        },
        width: result.width,
        height: result.height,
        format: result.format,
        operations,
        layerCount: layers.length,
        ...result.metadata,
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      width: result.width,
      height: result.height,
      format: result.format,
    };
  }

  private async execCarousel(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const rawSlides = asArray(params.slides);
    if (rawSlides.length === 0) throw new CreativeError("slides_required", "Informe ao menos um slide em slides");
    if (rawSlides.length > 20) throw new CreativeError("too_many_slides", "Máximo de 20 slides por carrossel");
    const width = asNumber(params.width) ?? (template?.kind === "carousel" ? undefined : undefined);
    const height = asNumber(params.height);
    const format = (asString(params.format) ?? "png").toLowerCase() as ImageOutputFormat;
    if (!["png", "jpeg", "webp", "svg"].includes(format)) {
      throw new CreativeError("unsupported_image_format", `Formato não suportado: ${format}. Use png, jpeg, webp ou svg.`);
    }
    const prefix = sanitizeFilename(asString(params.filenamePrefix) || asString(params.filename) || "carousel", "carousel").replace(/\.(png|jpg|jpeg|webp|svg)$/i, "");
    const resolvedBrand = brand;
    const slidePngs: Array<{ buffer: Buffer; width: number; height: number }> = [];
    const artifacts: JsonObject[] = [];
    for (let index = 0; index < rawSlides.length; index += 1) {
      const slide = asRecord(rawSlides[index]);
      let bgPath: string | null = null;
      const bgSource = pickSourceInput(slide.backgroundImage);
      if (bgSource) {
        const resolved = await resolveSource(
          bgSource,
          { db: this.db, host: this.host, layout: this.layout, env: this.env },
          { companyId, workDir },
        );
        bgPath = resolved.filePath;
      }
      const common = {
        template,
        brand: resolvedBrand,
        title: asString(slide.title),
        subtitle: asString(slide.subtitle),
        body: asString(slide.body),
        eyebrow: asString(slide.eyebrow),
        badge: asString(slide.badge),
        cta: asString(slide.cta),
        footer: asString(slide.footer),
        backgroundImagePath: bgPath,
        slideIndex: index,
        slideTotal: rawSlides.length,
        width,
        height,
        quality: asNumber(params.quality),
      };
      const pngComposed = await composeLocalImage({ ...common, format: "png" });
      slidePngs.push({ buffer: pngComposed.buffer, width: pngComposed.width, height: pngComposed.height });
      let slideBuffer = pngComposed.buffer;
      let slideContentType = pngComposed.contentType;
      if (format !== "png") {
        if (format === "svg") {
          const svgComposed = await composeLocalImage({ ...common, format: "svg" });
          slideBuffer = svgComposed.buffer;
          slideContentType = svgComposed.contentType;
        } else {
          const encoded = await encodeImage(pngComposed.buffer, format, asNumber(params.quality) ?? 88);
          slideBuffer = encoded.buffer;
          slideContentType = encoded.contentType;
        }
      }
      const filename = `${prefix}-${String(index + 1).padStart(2, "0")}.${extensionFor(format)}`;
      const outputPath = path.join(workDir, filename);
      await writeFile(outputPath, slideBuffer);
      const artifact = await this.artifacts.registerFile({
        sourcePath: outputPath,
        filename,
        contentType: slideContentType,
        context: this.artifactContext(job),
        metadata: {
          tool: "creative_generate_carousel",
          slideIndex: index + 1,
          slideTotal: rawSlides.length,
          template: template?.slug ?? null,
          ...pngComposed.metadata,
          format,
          width: pngComposed.width,
          height: pngComposed.height,
        },
      });
      artifacts.push(artifactSummary(artifact));
      await ctx.report(10 + ((index + 1) / rawSlides.length) * 70, `Slide ${index + 1}/${rawSlides.length}`);
    }
    if (asBool(params.exportPdf)) {
      const pdfBuffer = await buildSlidesPdf(slidePngs);
      const pdfFilename = `${prefix}.pdf`;
      const pdfPath = path.join(workDir, pdfFilename);
      await writeFile(pdfPath, pdfBuffer);
      const pdfArtifact = await this.artifacts.registerFile({
        sourcePath: pdfPath,
        filename: pdfFilename,
        contentType: "application/pdf",
        context: this.artifactContext(job),
        metadata: { tool: "creative_generate_carousel", kind: "carousel-pdf", slideCount: rawSlides.length },
      });
      artifacts.push(artifactSummary(pdfArtifact));
    }
    return { artifacts, slideCount: rawSlides.length, format };
  }

  private async execComposeVideo(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const rawScenes = asArray(params.scenes);
    if (rawScenes.length === 0) throw new CreativeError("scenes_required", "Informe scenes com ao menos uma cena");
    const scenes: VideoSceneInput[] = [];
    for (const raw of rawScenes) {
      const scene = asRecord(raw);
      const image = pickSourceInput(scene.image) ?? undefined;
      const sceneTemplate = asString(scene.template) ? await this.templateFor(companyId, scene.template) : null;
      scenes.push({
        image: image ?? null,
        title: asString(scene.title),
        subtitle: asString(scene.subtitle),
        body: asString(scene.body),
        eyebrow: asString(scene.eyebrow),
        badge: asString(scene.badge),
        cta: asString(scene.cta),
        footer: asString(scene.footer),
        backgroundImagePath: asString(scene.backgroundImagePath),
        template: sceneTemplate,
        durationSeconds: asNumber(scene.durationSeconds),
        transition: scene.transition === "none" ? "none" : "fade",
        kenBurns: scene.kenBurns ? {
          enabled: asRecord(scene.kenBurns).enabled !== false,
          zoom: asNumber(asRecord(scene.kenBurns).zoom),
        } : null,
      });
    }
    const audio = asRecord(params.audio);
    const rawSubtitles = asRecord(params.subtitles);
    const format = params.format === "webm" ? "webm" : "mp4";
    const outputFormat = format;
    const filename = sanitizeFilename(
      asString(params.filename) || `video-${Date.now()}.${outputFormat}`,
      "video",
      `.${outputFormat}`,
    );
    const result = await composeVideo(this.components, {
      scenes,
      width: asNumber(params.width),
      height: asNumber(params.height),
      fps: asNumber(params.fps),
      format: outputFormat,
      videoCodec: asString(params.videoCodec) as VideoCodecPreference | undefined,
      quality: (asString(params.quality) as "draft" | "standard" | "high" | undefined) ?? "standard",
      hardwareAcceleration: params.hardwareAcceleration === "none" ? "none" : "auto",
      template,
      brand,
      audio: Object.keys(audio).length > 0 ? {
        voice: pickSourceInput(audio.voice) ?? undefined,
        music: pickSourceInput(audio.music) ?? undefined,
        musicVolume: asNumber(audio.musicVolume),
        ducking: audio.ducking !== false,
        fadeInSeconds: asNumber(audio.fadeInSeconds),
        fadeOutSeconds: asNumber(audio.fadeOutSeconds),
        normalize: asBool(audio.normalize),
      } : null,
      subtitles: Object.keys(rawSubtitles).length > 0 ? {
        cues: Array.isArray(rawSubtitles.cues) ? rawSubtitles.cues as Array<{ start: number; end: number; text: string }> : undefined,
        srt: asString(rawSubtitles.srt),
        script: asString(rawSubtitles.script),
        language: asString(rawSubtitles.language),
        burnIn: rawSubtitles.burnIn !== false,
        fontName: asString(rawSubtitles.fontName),
        fontSize: asNumber(rawSubtitles.fontSize),
      } : null,
      outputFilename: filename,
      workDir,
      resolveSource: this.resolveSourceFor(companyId, workDir),
      signal: ctx.signal,
      onProgress: (percent, label) => {
        void ctx.report(Math.max(2, Math.min(98, percent)), label);
      },
    });
    const artifacts: JsonObject[] = [];
    const baseName = path.basename(filename, path.extname(filename));
    const videoArtifact = await this.artifacts.registerFile({
      sourcePath: result.outputPath,
      filename,
      contentType: format === "webm" ? "video/webm" : "video/mp4",
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_compose_video",
        template: template?.slug ?? null,
        sceneCount: result.sceneCount,
        durationSeconds: result.durationSeconds,
        width: result.width,
        height: result.height,
        fps: result.fps,
        format: result.format,
        probe: {
          format: result.probe.formatName,
          video: result.probe.video,
          audio: result.probe.audio,
        },
        subtitlesBurnedIn: result.subtitles.burnedIn,
      },
    });
    artifacts.push(artifactSummary(videoArtifact));
    if (result.subtitles.srtPath && result.subtitles.cues) {
      const srtFilename = `${baseName}.srt`;
      const srtPath = path.join(workDir, srtFilename);
      await import("node:fs/promises").then((fs) => fs.copyFile(result.subtitles.srtPath!, srtPath));
      const srtArtifact = await this.artifacts.registerFile({
        sourcePath: srtPath,
        filename: srtFilename,
        contentType: "text/plain",
        context: this.artifactContext(job),
        metadata: { tool: "creative_compose_video", kind: "subtitles-srt", cueCount: result.subtitles.cues.length },
      });
      artifacts.push(artifactSummary(srtArtifact));
      if (result.subtitles.vttPath) {
        const vttFilename = `${baseName}.vtt`;
        const vttPath = path.join(workDir, vttFilename);
        await import("node:fs/promises").then((fs) => fs.copyFile(result.subtitles.vttPath!, vttPath));
        const vttArtifact = await this.artifacts.registerFile({
          sourcePath: vttPath,
          filename: vttFilename,
          contentType: "text/plain",
          context: this.artifactContext(job),
          metadata: { tool: "creative_compose_video", kind: "subtitles-vtt", cueCount: result.subtitles.cues.length },
        });
        artifacts.push(artifactSummary(vttArtifact));
      }
    }
    return {
      artifact: artifactSummary(videoArtifact),
      artifacts,
      durationSeconds: result.durationSeconds,
      width: result.width,
      height: result.height,
      fps: result.fps,
      sceneCount: result.sceneCount,
      subtitlesBurnedIn: result.subtitles.burnedIn,
      subtitleCueCount: result.subtitles.cues?.length ?? 0,
    };
  }

  private async execMotionGraphics(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const title = asString(params.title);
    if (!title) throw new CreativeError("title_required", "Informe title para o motion graphic");
    const format = params.format === "webm" ? "webm" : params.format === "gif" ? "gif" : "mp4";
    let audioPath: string | null = null;
    const audioSource = pickSourceInput(params.audio);
    if (audioSource) {
      const resolved = await resolveSource(
        audioSource,
        { db: this.db, host: this.host, layout: this.layout, env: this.env },
        { companyId, workDir },
      );
      audioPath = resolved.filePath;
    }
    const width = asNumber(params.width) ?? (typeof template?.spec.width === "number" ? template.spec.width as number : 1080);
    const height = asNumber(params.height) ?? (typeof template?.spec.height === "number" ? template.spec.height as number : 1080);
    const fps = asNumber(params.fps) ?? (typeof template?.spec.fps === "number" ? template.spec.fps as number : 24);
    const durationSeconds = asNumber(params.durationSeconds) ?? (typeof template?.spec.durationSeconds === "number" ? template.spec.durationSeconds as number : 5);
    const styles: MotionStyle[] = ["fade", "slide-up", "zoom", "typewriter", "reveal", "pulse", "slide-left"];
    const style = (styles.includes(asString(params.style) as MotionStyle) ? asString(params.style) : "fade") as MotionStyle;
    const filename = sanitizeFilename(
      asString(params.filename) || `motion-${Date.now()}.${format}`,
      "motion",
      `.${format}`,
    );
    const result = await generateMotionGraphics(this.components, {
      width,
      height,
      fps,
      durationSeconds,
      title,
      subtitle: asString(params.subtitle),
      cta: asString(params.cta),
      eyebrow: asString(params.eyebrow),
      style,
      format,
      quality: (asString(params.quality) as "draft" | "standard" | "high" | undefined) ?? "standard",
      videoCodec: asString(params.videoCodec) as VideoCodecPreference | undefined,
      hardwareAcceleration: params.hardwareAcceleration === "none" ? "none" : "auto",
      brand,
      logoText: asString(params.logoText),
      audioPath,
      outputFilename: filename,
      workDir,
      signal: ctx.signal,
      onProgress: (percent, label) => {
        void ctx.report(Math.max(2, Math.min(98, percent)), label);
      },
    });
    await ctx.report(97, "Registrando artefato");
    const videoArtifact = await this.artifacts.registerFile({
      sourcePath: result.outputPath,
      filename,
      contentType: format === "gif" ? "image/gif" : format === "webm" ? "video/webm" : "video/mp4",
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_generate_motion_graphics",
        template: template?.slug ?? null,
        style,
        frames: result.frames,
        durationSeconds: result.durationSeconds,
        width: result.width,
        height: result.height,
        fps: result.fps,
        format: result.format,
        probe: { format: result.probe.formatName, video: result.probe.video, audio: result.probe.audio },
      },
    });
    return {
      artifact: artifactSummary(videoArtifact),
      artifacts: [artifactSummary(videoArtifact)],
      durationSeconds: result.durationSeconds,
      width: result.width,
      height: result.height,
      fps: result.fps,
      frames: result.frames,
      style,
      format,
    };
  }

  private async execVoiceover(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const text = asString(params.text) ?? asString(params.script);
    if (!text) throw new CreativeError("text_required", "Informe o texto da narração em text");
    const requestedProvider = (asString(params.provider) ?? "local").toLowerCase();
    const config = await this.loadConfig(companyId);
    const format = params.format === "wav" ? "wav" : "mp3";
    const baseFilename = sanitizeFilename(asString(params.filename) || `voiceover-${Date.now()}.${format}`, "voiceover", `.${format}`);
    let outputPath: string;
    let contentType: string;
    let providerId: string;
    let voiceId: string | null = null;
    let language: string | null = asString(params.language) ?? null;
    let durationSeconds: number | null = null;
    if (requestedProvider === "local" || requestedProvider === "piper") {
      const { synthesizeLocalVoiceover } = await import("./audio.js");
      const result = await synthesizeLocalVoiceover(this.components, {
        text,
        language: asString(params.language),
        voiceId: asString(params.voiceId) ?? asString(params.voice),
        speed: asNumber(params.speed),
        format,
        authorizeDownloads: asBool(params.authorizeDownloads),
        filename: path.basename(baseFilename, path.extname(baseFilename)),
        workDir,
        signal: ctx.signal,
        onProgress: (percent, label) => {
          void ctx.report(Math.max(2, Math.min(97, percent)), label);
        },
      });
      outputPath = result.outputPath;
      contentType = result.contentType;
      providerId = result.providerId;
      voiceId = result.voiceId;
      language = result.language;
      durationSeconds = result.durationSeconds;
    } else {
      const output = await this.providers.synthesizeSpeech(
        config,
        {
          provider: requestedProvider,
          text,
          language: asString(params.language),
          voice: asString(params.voice) ?? asString(params.voiceId),
          format,
        },
        { companyId, jobId: job.id, workDir, signal: ctx.signal, authorizeSpend: asBool(params.authorizeSpend) },
      );
      const isWav = output.contentType.includes("wav") || format === "wav";
      const finalFilename = isWav ? baseFilename.replace(/\.[^.]+$/, ".wav") : baseFilename.replace(/\.[^.]+$/, ".mp3");
      outputPath = path.join(workDir, finalFilename);
      await writeFile(outputPath, output.bytes);
      contentType = isWav ? "audio/wav" : "audio/mpeg";
      providerId = output.providerId;
      voiceId = asString(params.voice) ?? asString(params.voiceId) ?? null;
      try {
        const probe = await probeMedia(outputPath, this.components, { signal: ctx.signal, allowDownload: false });
        durationSeconds = probe.durationSeconds;
      } catch {
        durationSeconds = null;
      }
    }
    await ctx.report(96, "Registrando artefato");
    const finalName = path.basename(outputPath);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename: finalName,
      contentType,
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_generate_voiceover",
        provider: providerId,
        voiceId,
        language,
        durationSeconds,
        textLength: text.length,
        textSha256: sha256Hex(text).slice(0, 16),
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      provider: providerId,
      voiceId,
      language,
      durationSeconds,
      format,
    };
  }

  private async execTranscribe(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source do áudio a transcrever");
    const resolved = await resolveSource(
      source,
      { db: this.db, host: this.host, layout: this.layout, env: this.env },
      { companyId, workDir },
    );
    const requestedProvider = (asString(params.provider) ?? "local").toLowerCase();
    await ctx.report(8, "Analisando áudio");
    let text: string;
    let segments: SubtitleCue[] = [];
    let language: string | null = asString(params.language) ?? null;
    let providerId: string;
    let srtContent: string | null = null;
    let vttContent: string | null = null;
    if (requestedProvider === "local" || requestedProvider === "whisper" || requestedProvider === "whisper.cpp") {
      const { transcribeLocalAudio } = await import("./audio.js");
      const result = await transcribeLocalAudio(this.components, {
        inputPath: resolved.filePath,
        language: asString(params.language),
        model: asString(params.model),
        authorizeDownloads: asBool(params.authorizeDownloads),
        workDir,
        signal: ctx.signal,
        onProgress: (percent, label) => {
          void ctx.report(Math.max(2, Math.min(97, percent)), label);
        },
      });
      text = result.text;
      segments = result.segments;
      language = result.language ?? language;
      providerId = result.providerId;
      srtContent = result.srt || null;
      vttContent = result.vtt || null;
    } else {
      const config = await this.loadConfig(companyId);
      const result = await this.providers.transcribeAudio(
        config,
        {
          provider: requestedProvider,
          filePath: resolved.filePath,
          filename: resolved.filename,
          language: asString(params.language),
        },
        { companyId, jobId: job.id, workDir, signal: ctx.signal, authorizeSpend: asBool(params.authorizeSpend) },
      );
      text = result.text;
      segments = result.segments;
      language = result.language ?? language;
      providerId = result.providerId;
      if (segments.length > 0) {
        srtContent = formatSrt(segments);
        vttContent = formatVtt(segments);
      }
    }
    const base = sanitizeFilename(
      asString(params.filename) || `${path.basename(resolved.filename, path.extname(resolved.filename))}-transcript`,
      "transcript",
    ).replace(/\.(txt|srt|vtt)$/i, "");
    const artifacts: JsonObject[] = [];
    const writeAndRegister = async (filename: string, content: string, kind: string) => {
      const filePath = path.join(workDir, filename);
      await writeFile(filePath, content, "utf8");
      const artifact = await this.artifacts.registerFile({
        sourcePath: filePath,
        filename,
        contentType: "text/plain",
        context: this.artifactContext(job),
        metadata: { tool: "creative_transcribe_audio", kind, provider: providerId, language, segmentCount: segments.length },
      });
      artifacts.push(artifactSummary(artifact));
    };
    await writeAndRegister(`${base}.txt`, `${text}\n`, "transcript");
    if (segments.length > 0) {
      if (!srtContent) srtContent = formatSrt(segments);
      if (!vttContent) vttContent = formatVtt(segments);
      await writeAndRegister(`${base}.srt`, srtContent, "subtitles-srt");
      await writeAndRegister(`${base}.vtt`, vttContent, "subtitles-vtt");
    }
    return {
      text,
      language,
      provider: providerId,
      segments,
      artifacts,
    };
  }

  private async execMixAudio(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const rawTracks = asArray(params.tracks);
    if (rawTracks.length === 0) throw new CreativeError("tracks_required", "Informe tracks com ao menos uma trilha");
    const tracks = [];
    for (const rawTrack of rawTracks) {
      const track = asRecord(rawTrack);
      const source = pickSourceInput(track.source) ?? pickSourceInput(track);
      if (!source) throw new CreativeError("source_required", "Cada trilha requer source");
      const resolved = await resolveSource(
        source,
        { db: this.db, host: this.host, layout: this.layout, env: this.env },
        { companyId, workDir },
      );
      tracks.push({
        filePath: resolved.filePath,
        volume: asNumber(track.volume),
        startMs: asNumber(track.startMs),
        delayMs: asNumber(track.delayMs),
        loop: asBool(track.loop),
        trimStartSeconds: asNumber(track.trimStartSeconds),
        trimEndSeconds: asNumber(track.trimEndSeconds),
        fadeInSeconds: asNumber(track.fadeInSeconds),
        fadeOutSeconds: asNumber(track.fadeOutSeconds),
      });
    }
    const outputFormat = (["mp3", "wav", "m4a", "ogg"].includes(asString(params.outputFormat) ?? "")
      ? asString(params.outputFormat)!
      : "mp3") as "mp3" | "wav" | "m4a" | "ogg";
    const filename = sanitizeFilename(
      asString(params.filename) || `mix-${Date.now()}.${outputFormat}`,
      "mix",
      `.${outputFormat}`,
    );
    const { mixAudio } = await import("./audio.js");
    const result = await mixAudio(this.components, {
      tracks,
      outputFormat,
      totalDurationSeconds: asNumber(params.totalDurationSeconds),
      normalize: asBool(params.normalize),
      outputFilename: filename,
      workDir,
      signal: ctx.signal,
      onProgress: (percent, label) => {
        void ctx.report(Math.max(2, Math.min(97, percent)), label);
      },
    });
    const artifact = await this.artifacts.registerFile({
      sourcePath: result.outputPath,
      filename: result.filename,
      contentType: contentTypeForFormat(outputFormat),
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_mix_audio",
        trackCount: tracks.length,
        outputFormat,
        durationSeconds: result.durationSeconds,
        probe: { format: result.probe.formatName, audio: result.probe.audio },
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      durationSeconds: result.durationSeconds,
      format: outputFormat,
    };
  }

  private buildDocumentModel(params: Record<string, unknown>): DocumentModel {
    if (typeof params.markdown === "string" && params.markdown.trim()) {
      return parseMarkdownToDocument(params.markdown, {
        title: asString(params.title),
        subtitle: asString(params.subtitle) ?? null,
        kind: asString(params.kind) ?? "document",
        language: asString(params.language) ?? "pt-BR",
        author: asString(params.author) ?? null,
        date: asString(params.date) ?? null,
      });
    }
    const title = asString(params.title);
    if (!title) throw new CreativeError("title_required", "Informe title (ou markdown) para o documento");
    const sections: DocumentSection[] = asArray(params.sections).map((raw) => {
      const section = asRecord(raw);
      const table = section.table && typeof section.table === "object"
        ? {
          headers: asArray(asRecord(section.table).headers).map((h) => String(h)),
          rows: asArray(asRecord(section.table).rows).map((row) => asArray(row).map((cell) => String(cell))),
        }
        : null;
      return {
        heading: asString(section.heading) ?? null,
        level: ([1, 2, 3].includes(Number(section.level)) ? Number(section.level) : 1) as 1 | 2 | 3,
        body: asString(section.body) ?? null,
        bullets: asArray(section.bullets).map((b) => String(b)),
        numbered: asArray(section.numbered).map((b) => String(b)),
        table,
        callout: asString(section.callout) ?? null,
        pageBreakBefore: asBool(section.pageBreakBefore),
      };
    });
    if (sections.length === 0) {
      throw new CreativeError("sections_required", "Informe sections ou markdown");
    }
    return {
      title,
      subtitle: asString(params.subtitle) ?? null,
      kind: asString(params.kind) ?? "document",
      language: asString(params.language) ?? "pt-BR",
      author: asString(params.author) ?? null,
      date: asString(params.date) ?? null,
      sections,
      footerText: asString(params.footerText) ?? null,
    };
  }

  private async execDocument(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const model = this.buildDocumentModel(params);
    const templateSpec = asRecord(template?.spec);
    const formatsRaw = asArray(params.formats).length > 0
      ? asArray(params.formats).map((f) => String(f).toLowerCase())
      : Array.isArray(templateSpec.formats)
        ? (templateSpec.formats as unknown[]).map((f) => String(f).toLowerCase())
        : ["md", "pdf"];
    const formats = formatsRaw as DocumentFormat[];
    const includeCover = params.includeCover !== undefined
      ? asBool(params.includeCover)
      : templateSpec.includeCover !== false;
    const logo = brand.logos.find((entry) => entry.role === "primary") ?? brand.logos[0] ?? null;
    const baseName = sanitizeFilename(
      asString(params.filename) || asString(params.outputBaseName) || `${slugFromFilename(model.title)}-${Date.now()}`,
      "document",
    ).replace(/\.(md|html|pdf|docx)$/i, "");
    await ctx.report(10, "Montando documento");
    const rendered = await renderDocument({
      model,
      brand,
      formats,
      includeCover,
      outputBaseName: baseName,
      workDir,
      logoPath: logo?.filePath ?? null,
    });
    const artifacts: JsonObject[] = [];
    for (let index = 0; index < rendered.files.length; index += 1) {
      const file = rendered.files[index]!;
      await ctx.report(30 + ((index + 1) / rendered.files.length) * 55, `Registrando ${file.format}`);
      const artifact = await this.artifacts.registerFile({
        sourcePath: file.filePath,
        filename: file.filename,
        contentType: file.contentType,
        context: this.artifactContext(job),
        metadata: {
          tool: "creative_create_document",
          template: template?.slug ?? null,
          kind: model.kind,
          language: model.language,
          documentFormat: file.format,
          sectionCount: model.sections.length,
          title: model.title,
        },
      });
      artifacts.push(artifactSummary(artifact));
    }
    return {
      artifacts,
      title: model.title,
      formats: rendered.files.map((f) => f.format),
      sectionCount: model.sections.length,
      metadata: rendered.metadata,
    };
  }

  private async execPresentation(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const brand = await getBrandKit(this.db, companyId);
    const template = await this.templateFor(companyId, params.template);
    const title = asString(params.title);
    if (!title) throw new CreativeError("title_required", "Informe title da apresentação");
    const rawSlides = asArray(params.slides);
    if (rawSlides.length === 0) throw new CreativeError("slides_required", "Informe slides");
    const slides = [];
    for (const rawSlide of rawSlides) {
      const slide = asRecord(rawSlide);
      let imagePath: string | null = null;
      const imageSource = pickSourceInput(slide.image);
      if (imageSource) {
        const resolved = await resolveSource(
          imageSource,
          { db: this.db, host: this.host, layout: this.layout, env: this.env },
          { companyId, workDir },
        );
        imagePath = resolved.filePath;
      }
      slides.push({
        title: asString(slide.title),
        subtitle: asString(slide.subtitle),
        bullets: asArray(slide.bullets).map((b) => String(b)),
        notes: asString(slide.notes),
        quote: asString(slide.quote),
        author: asString(slide.author),
        imagePath,
        layout: asString(slide.layout) as never,
      });
    }
    const formatsRaw = asArray(params.formats).length > 0 ? asArray(params.formats).map((f) => String(f).toLowerCase()) : ["pptx", "pdf"];
    const baseName = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(title)}-${Date.now()}`,
      "presentation",
    ).replace(/\.(pptx|pdf|png)$/i, "");
    await ctx.report(10, "Montando apresentação");
    const result = await createPresentation({
      title,
      subtitle: asString(params.subtitle),
      author: asString(params.author),
      date: asString(params.date),
      slides,
      brand,
      formats: formatsRaw as Array<"pptx" | "pdf" | "png">,
      outputBaseName: baseName,
      workDir,
    });
    const artifacts: JsonObject[] = [];
    for (let index = 0; index < result.files.length; index += 1) {
      const file = result.files[index]!;
      await ctx.report(35 + ((index + 1) / result.files.length) * 55, `Registrando ${file.filename}`);
      const artifact = await this.artifacts.registerFile({
        sourcePath: file.filePath,
        filename: file.filename,
        contentType: file.contentType,
        context: this.artifactContext(job),
        slug: file.format === "png" ? `slide-${String((file.slideIndex ?? index) + 1).padStart(2, "0")}` : undefined,
        metadata: {
          tool: "creative_create_presentation",
          template: template?.slug ?? null,
          presentationFormat: file.format,
          slideIndex: file.slideIndex ?? null,
          slideCount: result.slideCount,
          title,
        },
      });
      artifacts.push(artifactSummary(artifact));
    }
    return {
      artifacts,
      slideCount: result.slideCount,
      formats: [...new Set(result.files.map((f) => f.format))],
      metadata: result.metadata,
    };
  }

  private async execRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const format = (asString(params.format) ?? asString(params.outputFormat) ?? "png").toLowerCase();
    let svg = asString(params.svg);
    let html = asString(params.html);
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!svg && !html && source) {
      const resolved = await resolveSource(
        source,
        { db: this.db, host: this.host, layout: this.layout, env: this.env },
        { companyId, workDir },
      );
      const content = await readFile(resolved.filePath, "utf8");
      const isSvg = resolved.contentType.includes("svg") || resolved.filename.toLowerCase().endsWith(".svg") || content.trimStart().startsWith("<svg");
      if (isSvg) svg = content;
      else html = content;
    }
    if (!svg && !html) {
      throw new CreativeError("render_input_required", "Informe svg, html ou source (arquivo SVG/HTML)");
    }
    await ctx.report(15, "Renderizando");
    const result = svg
      ? await renderSvgDocument(svg, format, {
        workDir,
        signal: ctx.signal,
        width: asNumber(params.width),
        height: asNumber(params.height),
        scale: asNumber(params.scale),
        quality: asNumber(params.quality),
        background: asString(params.background),
      })
      : await renderHtmlDocument(html!, {
        format,
        workDir,
        signal: ctx.signal,
        width: asNumber(params.width),
        height: asNumber(params.height),
        scale: asNumber(params.scale),
        quality: asNumber(params.quality),
        background: asString(params.background),
        fullPage: asBool(params.fullPage),
      }, this.components);
    const ext = result.format === "jpeg" ? "jpg" : result.format;
    const filename = sanitizeFilename(
      asString(params.filename) || `render-${Date.now()}.${ext}`,
      "render",
      `.${ext}`,
    );
    const outputPath = path.join(workDir, filename);
    await writeFile(outputPath, result.buffer);
    await ctx.report(90, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType: result.contentType,
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_render",
        source: svg ? "svg" : "html",
        format: result.format,
        width: result.width,
        height: result.height,
        ...result.metadata,
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      format: result.format,
      width: result.width,
      height: result.height,
      metadata: result.metadata,
    };
  }

  private async execConvert(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const companyId = job.companyId;
    const workDir = job.workDir!;
    const source = pickSourceInput(params.source) ?? pickSourceInput(params);
    if (!source) throw new CreativeError("source_required", "Informe source do arquivo a converter");
    const resolved = await resolveSource(
      source,
      { db: this.db, host: this.host, layout: this.layout, env: this.env },
      { companyId, workDir },
    );
    const targetFormat = asString(params.targetFormat) ?? asString(params.format);
    if (!targetFormat) throw new CreativeError("target_format_required", "Informe targetFormat");
    const normalizedTarget = (targetFormat.toLowerCase() === "jpg" ? "jpeg" : targetFormat.toLowerCase()) as ConvertTargetFormat;
    const ext = normalizedTarget === "jpeg" ? "jpg" : normalizedTarget;
    const filename = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(resolved.filename)}.${ext}`,
      "converted",
      `.${ext}`,
    );
    await ctx.report(10, "Convertendo arquivo");
    const result = await convertFileModule(this.components, {
      sourcePath: resolved.filePath,
      sourceFilename: resolved.filename,
      sourceContentType: resolved.contentType,
      targetFormat: normalizedTarget,
      width: asNumber(params.width),
      height: asNumber(params.height),
      fit: asString(params.fit) as never,
      quality: asNumber(params.quality),
      maxBytes: asNumber(params.maxBytes),
      crf: asNumber(params.crf),
      videoCodec: asString(params.videoCodec) as VideoCodecPreference | undefined,
      bitrateKbps: asNumber(params.bitrateKbps),
      audioBitrateKbps: asNumber(params.audioBitrateKbps),
      fps: asNumber(params.fps),
      startSeconds: asNumber(params.startSeconds),
      durationSeconds: asNumber(params.durationSeconds),
      sampleRate: asNumber(params.sampleRate),
      channels: asNumber(params.channels),
      keepAudio: params.keepAudio !== false,
      outputFilename: filename,
      workDir,
      signal: ctx.signal,
      timeoutMs: (asNumber(params.timeoutSeconds) ?? 1800) * 1000,
      onProgress: (percent, label) => {
        void ctx.report(Math.max(2, Math.min(97, percent)), label);
      },
    });
    await ctx.report(96, "Registrando artefato");
    const artifact = await this.artifacts.registerFile({
      sourcePath: result.outputPath,
      filename: result.filename,
      contentType: result.contentType,
      context: this.artifactContext(job),
      metadata: {
        tool: "creative_convert_file",
        targetFormat: normalizedTarget,
        beforeByteSize: result.beforeByteSize,
        afterByteSize: result.byteSize,
        dimensions: result.dimensions ?? null,
        source: {
          filename: resolved.filename,
          sha256: resolved.sha256,
          contentType: resolved.contentType,
          source: resolved.source,
          artifactId: resolved.artifactId ?? null,
        },
        probe: result.probe ? { format: result.probe.formatName, video: result.probe.video, audio: result.probe.audio } : null,
        ...result.metadata,
      },
    });
    return {
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      beforeByteSize: result.beforeByteSize,
      afterByteSize: result.byteSize,
      format: normalizedTarget,
      dimensions: result.dimensions ?? null,
      metadata: result.metadata,
    };
  }
}

function plannerThemeFallback(brand: BrandKit, plan: ArtDirectionPlan | null): SceneTheme {
  return themeFromBrand(brand, plan);
}

export function formatEngineError(err: unknown): { message: string; code: string; details: Record<string, unknown> } {
  return serializeError(err);
}
