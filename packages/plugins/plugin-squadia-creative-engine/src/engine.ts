import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import sharp from "sharp";
import { copyFile, cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
import { runProcess, runProcessBuffer } from "./process-runner.js";
import { zipSync } from "fflate";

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
  applyHyperframesEdits,
  assertHyperframesSecurity,
  buildHyperframesProject,
  exportHyperframesProjectBundle,
  HYPERFRAMES_CURATED_REGISTRY,
  HYPERFRAMES_SCHEMA,
  HYPERFRAMES_TIMELINE_SCHEMA,
  HYPERFRAMES_VERSION,
  hyperframesRuntimeEnv,
  hyperframesTimelineToOtio,
  materializeHyperframesProject,
  normalizeHyperframesDocument,
  normalizeHyperframesTimeline,
  parseHyperframesProgressLine,
  parseHyperframesInstruction,
  parseJsonOutput,
  sanitizeRegistryItemHtml,
  scanHyperframesSecurity,
  type HyperframesAssetRef,
  type HyperframesDocument,
  type HyperframesEditOperation,
  type HyperframesRuntime,
  type HyperframesSceneSpec,
  type HyperframesTimeline,
} from "./hyperframes.js";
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
import {
  applyThreeEdits,
  assertThreeSecurity,
  buildThreeCompositionHtml,
  buildThreeEffectsPreset,
  buildThreeLightingPreset,
  buildThreeScene,
  exportThreeEditableBundle,
  exportThreeSceneJson,
  hashThreeScene,
  normalizeThreeScene,
  parseThreeInstruction,
  parseThreeModelMetadata,
  resolveThreePalette,
  scanThreeSecurity,
  summarizeThreeScene,
  THREE_EFFECT_PRESETS,
  THREE_GSAP_ASSET,
  THREE_INTEROP_LIMITATIONS,
  THREE_LIGHTING_PRESETS,
  THREE_RUNTIME_ASSET,
  THREE_RUNTIME_FILE,
  THREE_RUNTIME_VERSION,
  THREE_SCENE_SCHEMA,
  THREE_SECURITY_LIMITS,
  THREE_TEMPLATES,
  THREE_VALIDATION_SCHEMA,
  injectThreePreviewAssets,
  type ThreeAssetRef,
  type ThreeAssetsDataMap,
  type ThreeBuildInput,
  type ThreeSceneDocument,
} from "./three.js";
import { bundledFontDir } from "./fonts.js";
import { normalizeHexColor, renderSvgToPng } from "./svg.js";
import {
  LANDING_SCHEMA,
  LANDING_PROJECT_SCHEMA,
  LANDING_AB_SCHEMA,
  LANDING_REFERENCE_SCHEMA,
  LANDING_ARCHETYPES,
  createLandingDocument,
  normalizeLandingDocument,
  summarizeLandingDocument,
  applyLandingEdits,
  parseLandingInstruction,
  evaluateAbTest,
  buildLandingReferenceAnalysis,
  buildLandingAssetPlans,
  landingExportJson,
  scanLandingSecurity,
  assertLandingSecurity,
  landingRec as lrec,
  landingArr as larr,
  landingStr as lstr,
  landingFirstStr as lfirst,
  landingNum as lnum,
  landingStringList as llist,
  landingSlug,
  hashLandingDocument,
  LANDING_SECURITY_LIMITS,
  type LandingDocument,
  type LandingSection,
  type LandingForm,
  type LandingAssetRef,
  type LandingAbTest,
} from "./landing.js";
import {
  renderLandingSite, missingLandingDestinations,
  renderLandingCss,
  renderLandingJs,
  landingUsedFontFiles,
  landingUsesThreeRuntime,
  buildLandingReactProjectFiles,
  buildLandingAstroProjectFiles,
  buildLandingSourceReadme,
  buildLandingNotice,
  safeJsonForScript as landingSafeJsonForScript,
  landingUiStrings,
  type LandingRenderOptions,
} from "./landing-render.js";
import {
  auditLandingStatic,
  buildBrowserAuditChecks,
  buildVisualAuditChecks,
  buildFormFunctionalChecks,
  buildAuditReport,
  optimizeLandingDocument,
  analyzeLandingScreenshot,
  LANDING_BROWSER_AUDIT_SCRIPT,
  LANDING_FORM_TEST_SCRIPT,
  type LandingAuditCheck,
  type LandingBrowserMetrics,
  type LandingScreenshotMetrics,
} from "./landing-quality.js";
import {
  publishToExternalAdapter,
  normalizeAdapterName,
  type LandingPublishFile,
  type LandingPublishAdapter,
} from "./landing-publish.js";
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
  private threeRuntimeInstall: Promise<{ runtimePath: string; fontsDir: string; fonts: Array<{ file: string; family: string; weight: number }> }> | null = null;
  private threeFontCssCache: { inline: string; external: string } | null = null;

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
    const kinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail", "landing"];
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
    const kinds: StudioProjectKind[] = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail", "landing"];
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
    const [ffmpegBinary, blenderBinary, hyperframesRuntime] = await Promise.all([
      this.components.resolveBinary("ffmpeg"),
      this.components.resolveBinary("blender"),
      this.components.resolveHyperframes().catch(() => null),
    ]);
    const configured = describeGatewayProviders(config);
    const available = configured.filter((provider) => provider.available);
    const goalRaw = (asString(params.goal) ?? asString(params.task) ?? asString(params.objective) ?? "criar uma peça visual").toLowerCase();
    const quality = (asString(params.quality) ?? "standard").toLowerCase();
    const needs3d = /3d|blender|modelo 3d|render 3d|produto 3d|isometric|glb|gltf|\.blend/.test(goalRaw);
    const needsThree3d = /three\.?js|threejs|webgl|tempo real|real[- ]time|logo 3d|logotipo 3d|embalagem 3d|packaging 3d|mockup 3d|produto 3d|360|turntable|giro|infogr[aá]fico 3d|gr[aá]fico 3d|dados 3d|shader|glsl|part[íi]culas|vfx|glb|gltf|modelo 3d|packaging|embalagem/.test(goalRaw) || params.threejs === true || params.preferRealtime === true;
    const needsVideo = /v[íi]deo|reel|anima[çc][ãa]o|motion|clipe|filme|storyboard/.test(goalRaw);
    const needsMotionGraphics = /hyperframes|motion graphics?|motion design|anima[çc][ãa]o tipogr[áa]fica|kinetic|tipografia animada|gr[aá]fico animado|data ?viz|visualiza[çc][ãa]o de dados|dashboard animado|lower[- ]third|html animado|composi[çc][ãa]o audiovisual program[aá]tica|v[íi]deo explicativo|explainer|apresenta[çc][ãa]o animada/.test(goalRaw);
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

    if (needsMotionGraphics || hyperframesRuntime) {
      if (needsMotionGraphics) {
        add({
          engine: "hyperframes",
          title: "HyperFrames (motion design HTML/CSS/JS/GSAP)",
          tool: TOOLS.hyperframesCreate,
          availability: hyperframesRuntime ? "available" : "requires_component_install",
          mode: "hyperframes_programmatic",
          reason: hyperframesRuntime
            ? "Composição audiovisual programática original com HTML/CSS/JS/GSAP, animação tipográfica, gráficos/dados, legendas dinâmicas, transições e 3D via web; render determinístico Chromium headless + FFmpeg em sandbox offline."
            : "HyperFrames ainda não está instalado; o componente (~650 MB, Apache-2.0 + Node.js/Chromium/GSAP) pode ser instalado sob demanda com creative_components_install(componentId=\"hyperframes\", authorize=true).",
          estimatedCost: "0 (local; consome CPU/memória no render Chromium)",
          requirements: ["componente hyperframes instalado (creative_components_install authorize=true)", "creative_hyperframes_create/render/validate"],
          hardwareFit: hardware.tier,
          nextStep: hyperframesRuntime
            ? "Use creative_hyperframes_create (brief/scenes ou HTML autoral) → validate → render; edite com creative_hyperframes_edit e exporte com creative_hyperframes_export."
            : "Peça autorização e instale o componente hyperframes; depois use creative_hyperframes_create/render.",
        });
      }
    }
    if (needsThree3d && !/blender|\.blend/.test(goalRaw)) {
      add({
        engine: "threejs",
        title: "Three.js (3D em tempo real WebGL2 + HyperFrames)",
        tool: TOOLS.threeSceneCreate,
        availability: "available",
        mode: "three_realtime_pbr",
        reason: "Camada 3D programática local (Three.js r" + THREE_RUNTIME_VERSION + ", WebGL2, PBR, sombras, shaders GLSL, pós-processamento, GLTFLoader/Exporter, GLB/KTX2/HDRI locais) integrada ao HyperFrames (canvas sincronizado à timeline GSAP + overlay HTML/CSS) e ao Creative Studio (viewport interativo). Ideal para produto/embalagem 360°, logo 3D, cena 3D em vídeo, dados 3D, VFX e stills de alta resolução — sem CDN.",
        estimatedCost: "0 (local; render consome CPU/GPU no Chromium headless + FFmpeg)",
        requirements: ["creative_3d_scene_create/preview/render/validate", "WebGL2 no render (Chromium headless do componente hyperframes)" + (hyperframesRuntime ? "" : " — instale o componente hyperframes para render final")],
        hardwareFit: hardware.tier,
        nextStep: hyperframesRuntime
          ? "Use creative_3d_scene_create (template logo/product/commercial/packaging/environment/data/abstract) → creative_3d_scene_preview → validate → render; edite com creative_3d_scene_edit/material/lighting/camera/effects."
          : "Use creative_3d_scene_create + preview no viewport da UI imediatamente; para render final instale o componente hyperframes com autorização.",
      });
    }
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
        nextStep: blenderBinary ? "Descreva a cena e chame creative_blender_render (operação still/animation) ou creative_blender_export; para levar o modelo ao tempo real, exporte GLB e importe com creative_3d_model_import." : "Peça autorização e instale o componente blender; depois use creative_blender_render/export.",
      });
    }
    if (needsThree3d && /blender|\.blend/.test(goalRaw)) {
      add({
        engine: "threejs",
        title: "Three.js (3D em tempo real WebGL2 + HyperFrames)",
        tool: TOOLS.threeSceneCreate,
        availability: "available",
        mode: "three_realtime_pbr",
        reason: "Complementa o Blender no fluxo híbrido: modelagem/simulação no Blender → GLB → Three.js (viewer/interatividade/tempo real) → composição HyperFrames (overlay/áudio/vídeo) → FFmpeg → revisão visual.",
        estimatedCost: "0 (local)",
        requirements: ["creative_3d_model_import", "creative_3d_scene_create/render"],
        hardwareFit: hardware.tier,
        nextStep: "Exporte GLB do Blender e importe com creative_3d_model_import; ou crie cena Three.js direto com creative_3d_scene_create.",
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
      analysis: { needs3d, needsThree3d, needsVideo, needsMotionGraphics, needsPhoto, needsEdit, needsDesign, needsExactFidelity, hasReferences, quality, budgetCents, authorizePaid, hardwareTier: hardware.tier, gpuDetected: hardware.gpu.detected },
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
        hyperframes: Boolean(hyperframesRuntime),
        threejs: true,
        threejsRuntime: THREE_RUNTIME_VERSION,
        externalProviders: available.map((provider) => ({ id: provider.id, type: provider.type, operations: provider.operations })),
      },
      decisionRules: [
        "Produto/embalagem/logotipo/texto exatos → composição determinística no Studio; IA apenas para cena/fundo.",
        "Fotorrealismo/edição generativa → provedor com a operação necessária, respeitando budget/authorization e referências visuais.",
        "3D programático em tempo real (produto/embalagem 360°, logo 3D, cena 3D em vídeo, dados 3D, VFX, shader, still de alta resolução, GLB) → Three.js local (WebGL2/PBR) + HyperFrames; independente de componente extra para preview.",
        "3D fotorrealista/simulação física/modelagem avançada → Blender headless local (instalação sob demanda autorizada); fluxo híbrido Blender → GLB → Three.js → HyperFrames → FFmpeg → revisão visual.",
        "3D não é obrigatório: Three.js só é escolhido quando o objetivo se beneficia de 3D/tempo real/interatividade; produções 2D continuam em Studio/HyperFrames/FFmpeg.",
        "Motion design/kinetic typography/animação tipográfica/gráficos animados/data viz/HTML animado → HyperFrames (HTML/CSS/JS/GSAP) quando instalado; vídeo programático clássico → Studio + FFmpeg; vídeo generativo → provedor de vídeo configurado.",
        "Multi-motor por cena: HyperFrames pode combinar assets 3D do Blender, stills/clipes do Provider Gateway/ComfyUI, análise do ReaVideo e pós-produção FFmpeg.",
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
      threejs: {
        available: true,
        runtimeVersion: THREE_RUNTIME_VERSION,
        library: "three",
        addons: ["GLTFLoader", "GLTFExporter", "DRACOLoader", "KTX2Loader", "HDRLoader/RGBELoader", "EffectComposer", "UnrealBloomPass", "BokehPass", "ShaderPass", "OutputPass", "OrbitControls", "RoomEnvironment", "RoundedBoxGeometry"],
        webgl: "webgl2 (primário); WebGPU opcional detectado em runtime",
        local: true,
        cdn: false,
        renderPipeline: "HyperFrames CLI (Chromium headless WebGL2) + FFmpeg",
        requiresForRender: "componente hyperframes",
        studioViewportRuntimeUrl: "/three/squadia-three-runtime.min.js",
        tools: [TOOLS.threeSceneCreate, TOOLS.threeSceneEdit, TOOLS.threeModelImport, TOOLS.threeMaterialApply, TOOLS.threeEnvironmentSetup, TOOLS.threeLightingSetup, TOOLS.threeCameraAnimate, TOOLS.threeEffectsApply, TOOLS.threeScenePreview, TOOLS.threeSceneRender, TOOLS.threeSceneExport, TOOLS.threeSceneValidate],
        limitations: THREE_INTEROP_LIMITATIONS,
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
    const [hardware, ffmpegBinary, blenderBinary, piperBinary, componentStatuses, hyperframesRuntime] = await Promise.all([
      detectHardwareProfile(this.env),
      this.components.resolveBinary("ffmpeg"),
      this.components.resolveBinary("blender"),
      this.components.resolveBinary("piper"),
      this.components.status().catch(() => []),
      this.components.resolveHyperframes().catch(() => null),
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
        hyperframes: Boolean(hyperframesRuntime),
        threejs: true,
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
        if (input.renderEngine === "hyperframes" && storyboard && input.clips && input.clips.length === 0) {
          await this.requireHyperframesRuntime();
          await ctx.report(50, "Compondo cenas HTML/CSS/JS/GSAP originais com HyperFrames");
          const transitionMap: Record<string, HyperframesSceneSpec["transition"]> = {
            cut: "cut", fade: "fade", "slide-left": "slide-left", "slide-up": "slide-up", "wipe-left": "wipe", zoom: "zoom",
          };
          const hfScenes: HyperframesSceneSpec[] = storyboard.scenes.map((scene, index) => {
            const type: NonNullable<HyperframesSceneSpec["type"]> = index === 0
              ? "title"
              : index === storyboard.scenes.length - 1
                ? "cta"
                : scene.purpose === "proof" || scene.purpose === "value"
                  ? "feature"
                  : "statement";
            return {
              id: scene.id,
              type,
              eyebrow: scene.onScreen?.eyebrow,
              title: scene.onScreen?.title || scene.title || `Cena ${index + 1}`,
              subtitle: scene.onScreen?.subtitle,
              body: scene.onScreen?.body || (index > 0 && index < storyboard.scenes.length - 1 ? scene.onScreen?.subtitle : undefined),
              cta: scene.onScreen?.cta,
              duration: scene.durationSeconds,
              transition: transitionMap[scene.transition ?? "fade"] ?? "fade",
              motion: index === 0 || scene.purpose === "cta" ? "dynamic" : "calm",
              background: index % 2 === 0 ? "gradient" : "mesh",
            };
          });
          const brandForHf = input.brand ?? (await getBrandKit(this.db, companyId));
          const assetsParam: Array<{ assetId: string; role: string }> = [];
          if (input.logoImage?.assetId) assetsParam.push({ assetId: input.logoImage.assetId, role: "logo" });
          if (input.productImage?.assetId) assetsParam.push({ assetId: input.productImage.assetId, role: "product" });
          const created = await this.executeHyperframesCreate({
            name: input.document.name || "Vídeo HyperFrames",
            kind: "video",
            brief: {
              objective: input.document.name || "Vídeo promocional",
              headline: storyboard.scenes[0]?.onScreen?.title || storyboard.name,
              body: storyboard.scenes[0]?.onScreen?.subtitle || storyboard.scenes[0]?.onScreen?.body || "",
              callToAction: storyboard.scenes[storyboard.scenes.length - 1]?.onScreen?.cta || "Saiba mais",
              product: input.productImage?.filename || input.brand?.name || "",
              language: input.brand?.language || "pt-BR",
            },
            scenes: hfScenes as unknown as JsonObject[],
            width: storyboard.width,
            height: storyboard.height,
            fps: storyboard.fps,
            durationSeconds: storyboard.durationSeconds,
            palette: (brandForHf?.palette ?? {}) as unknown as Record<string, string>,
            fonts: brandForHf?.fonts,
            assets: assetsParam,
            motion: "dynamic",
            referenceAnalysisId: spec.referenceAnalysisId || null,
            clientId: spec.clientId || null,
            campaignId: spec.campaignId || null,
          }, { companyId, agentId: job.agentId ?? null, runId: job.runId ?? null, issueId: job.issueId ?? null, projectId: job.projectId ?? null } as unknown as RunCtxLike, {
            job, workDir: input.workDir,
            report: (p, l) => ctx.report(Math.max(50, Math.min(68, p)), l),
          });
          const hfProjectId = asString(created.projectId) || "";
          const hfRow = await this.db.getStudioProject(hfProjectId);
          if (!hfRow) throw new CreativeError("hyperframes_project_missing", "Projeto HyperFrames criado pelo pipeline não foi encontrado.");
          const hfDoc = normalizeHyperframesDocument(hfRec(hfRec(hfRow.document).metadata).hyperframes ?? (hfRec(hfRec(hfRec(hfRow.document).metadata).hyperframes)), { name: hfRow.name, width: hfRow.width, height: hfRow.height, fps: hfRow.fps, durationSeconds: storyboard.durationSeconds });
          const rendered = await this.executeHyperframesRenderInternal({
            companyId, job, workDir: input.workDir, row: hfRow, doc: hfDoc,
            params: {
              format: "mp4", fps: storyboard.fps, quality: "standard", filename,
              checkPreviewConsistency: true, saveToLibrary: true, slug,
            },
            runtime: await this.requireHyperframesRuntime(),
            report: (p, l) => ctx.report(Math.max(68, Math.min(94, p)), l),
            signal: ctx.signal,
          });
          const cues = storyboard.subtitles.cues ?? [];
          return {
            outputPath,
            filename,
            contentType: "video/mp4",
            width: asNumber(rendered.width) ?? storyboard.width,
            height: asNumber(rendered.height) ?? storyboard.height,
            fps: asNumber(rendered.fps) ?? storyboard.fps,
            durationMs: asNumber(rendered.durationMs) ?? Math.round(storyboard.durationSeconds * 1000),
            frames: asNumber(rendered.frames) ?? Math.max(1, Math.round(storyboard.durationSeconds * storyboard.fps)),
            missingAssets: [],
            mode: "programmatic" as const,
            engine: "hyperframes",
            hyperframesProjectId: hfProjectId,
            previewConsistency: (rendered.previewConsistency ?? null) as JsonObject | null,
            ...(cues.length > 0 && input.subtitlesEnabled !== false ? { srt: formatSrt(cues), vtt: formatVtt(cues) } : {}),
            audioTracks: { narration: Boolean(input.narrationPath), music: Boolean(input.musicPath), engine: "hyperframes" },
            subtitles: { enabled: input.subtitlesEnabled !== false, cueCount: cues.length, burnedIn: cues.length > 0, style: "animated-captions" },
            limitations: [
              "Vídeo renderizado pelo HyperFrames (HTML/CSS/JS/GSAP + Chromium headless + FFmpeg), motor programático distinto de vídeo generativo.",
              ...(Array.isArray(rendered.limitations) ? rendered.limitations.map(String) : []),
            ],
          };
        }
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
    executors.set("hyperframes.create", async (job, ctx) => this.execHyperframesCreate(job, ctx));
    executors.set("hyperframes.edit", async (job, ctx) => this.execHyperframesEdit(job, ctx));
    executors.set("hyperframes.preview", async (job, ctx) => this.execHyperframesPreview(job, ctx));
    executors.set("hyperframes.render", async (job, ctx) => this.execHyperframesRender(job, ctx));
    executors.set("hyperframes.validate", async (job, ctx) => this.execHyperframesValidate(job, ctx));
    executors.set("hyperframes.snapshot", async (job, ctx) => this.execHyperframesSnapshot(job, ctx));
    executors.set("hyperframes.export", async (job, ctx) => this.execHyperframesExport(job, ctx));
    executors.set("three.create", async (job, ctx) => this.execThreeCreate(job, ctx));
    executors.set("three.edit", async (job, ctx) => this.execThreeEdit(job, ctx));
    executors.set("three.model-import", async (job, ctx) => this.execThreeModelImport(job, ctx));
    executors.set("three.material-apply", async (job, ctx) => this.execThreeMaterialApply(job, ctx));
    executors.set("three.environment-setup", async (job, ctx) => this.execThreeEnvironmentSetup(job, ctx));
    executors.set("three.lighting-setup", async (job, ctx) => this.execThreeLightingSetup(job, ctx));
    executors.set("three.camera-animate", async (job, ctx) => this.execThreeCameraAnimate(job, ctx));
    executors.set("three.effects-apply", async (job, ctx) => this.execThreeEffectsApply(job, ctx));
    executors.set("three.preview", async (job, ctx) => this.execThreePreview(job, ctx));
    executors.set("three.render", async (job, ctx) => this.execThreeRender(job, ctx));
    executors.set("three.export", async (job, ctx) => this.execThreeExport(job, ctx));
    executors.set("three.validate", async (job, ctx) => this.execThreeValidate(job, ctx));
    // Landing Page Intelligence & Website Builder (fb28)
    executors.set("landing.create", async (job, ctx) => this.execLandingCreate(job, ctx));
    executors.set("landing.edit", async (job, ctx) => this.execLandingEdit(job, ctx));
    executors.set("landing.preview", async (job, ctx) => this.execLandingPreview(job, ctx));
    executors.set("landing.render", async (job, ctx) => this.execLandingRender(job, ctx));
    executors.set("landing.audit", async (job, ctx) => this.execLandingAudit(job, ctx));
    executors.set("landing.optimize", async (job, ctx) => this.execLandingOptimize(job, ctx));
    executors.set("landing.export", async (job, ctx) => this.execLandingExport(job, ctx));
    executors.set("landing.publish", async (job, ctx) => this.execLandingPublish(job, ctx));
    executors.set("landing.ab-test", async (job, ctx) => this.execLandingAbTest(job, ctx));
    executors.set("landing.analyze-reference", async (job, ctx) => this.execLandingAnalyzeReference(job, ctx));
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

  // -------------------------------------------------------------------------
  // HyperFrames programmatic audiovisual composition integration (fb28)
  // -------------------------------------------------------------------------

  private async requireHyperframesRuntime(): Promise<HyperframesRuntime> {
    const runtime = await this.components.resolveHyperframes();
    if (!runtime) {
      throw new CreativeError(
        "component_required",
        'O componente HyperFrames não está instalado. Instale-o com creative_components_install(componentId="hyperframes", authorize=true) ou pela UI /studio após confirmar ~650 MB e as licenças (Apache-2.0 no HyperFrames, Node.js MIT, Chromium BSD, GSAP Standard no-charge). O render é local/offline com telemetria desabilitada.',
        { componentId: "hyperframes", approxBytes: 650_000_000, requiresAuthorization: true },
      );
    }
    return runtime;
  }

  private hyperframesJobWorkDir(job: JobRow): string {
    const dir = job.workDir || path.join(this.layout.tmp, `hyperframes-${job.id}`);
    return dir;
  }

  private async runHyperframesCli(
    runtime: HyperframesRuntime,
    args: string[],
    opts: {
      cwd: string;
      workspaceDir: string;
      timeoutMs?: number;
      signal?: AbortSignal;
      onProgress?: (percent: number, label: string) => void;
      maxOutputBytes?: number;
    },
  ): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; aborted: boolean; durationMs: number }> {
    const home = path.join(opts.workspaceDir, "home");
    const tmp = path.join(opts.workspaceDir, "tmp");
    const config = path.join(opts.workspaceDir, "hf-config");
    const cache = path.join(opts.workspaceDir, "hf-cache");
    const history = path.join(opts.workspaceDir, "hf-history");
    for (const dir of [home, tmp, config, cache, history, path.join(opts.cwd, ".tmp")]) await mkdir(dir, { recursive: true }).catch(() => undefined);
    const env = hyperframesRuntimeEnv(runtime, {
      HOME: home,
      TMPDIR: tmp,
      TEMP: tmp,
      TMP: tmp,
      XDG_CACHE_HOME: cache,
      XDG_CONFIG_HOME: config,
      HYPERFRAMES_CONFIG_DIR: config,
      HYPERFRAMES_CACHE_DIR: cache,
      HYPERFRAMES_HISTORY_ROOT: history,
      HYPERFRAMES_FONT_CACHE_DIR: path.join(cache, "fonts"),
      HYPERFRAMES_FONT_SEED_CACHE_DIR: path.join(cache, "fonts-seed"),
      HYPERFRAMES_EXTRACT_CACHE_DIR: path.join(cache, "extract"),
      PRODUCER_RESTRICT_PAGE_NETWORK: "1",
      HYPERFRAMES_NO_TELEMETRY: "1",
      HYPERFRAMES_NO_UPDATE_CHECK: "1",
      DO_NOT_TRACK: "1",
    });
    let lineBuffer = "";
    const handleChunk = (chunk: string) => {
      lineBuffer += chunk;
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? "";
      for (const line of lines) {
        const parsed = parseHyperframesProgressLine(line);
        if (parsed && opts.onProgress) opts.onProgress(parsed.pct, `HyperFrames: ${parsed.code}${parsed.done !== undefined && parsed.total !== undefined ? ` (${parsed.done}/${parsed.total})` : ""}`);
      }
    };
    return runProcess(runtime.nodePath, [runtime.cliPath, ...args], {
      cwd: opts.cwd,
      env,
      timeoutMs: opts.timeoutMs ?? 10 * 60_000,
      signal: opts.signal,
      maxOutputBytes: opts.maxOutputBytes ?? 2 * 1024 * 1024,
      onStdout: handleChunk,
      onStderr: handleChunk,
    });
  }

  private hyperframesCliError(result: { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; aborted: boolean }, fallback: string): CreativeError {
    const parsed = parseJsonOutput<Record<string, unknown>>(result.stdout) ?? parseJsonOutput<Record<string, unknown>>(result.stderr);
    const errorEnvelope = asRecord(parsed?.error);
    const message = asString(errorEnvelope.message) || asString(errorEnvelope.code) || (result.stderr || result.stdout).trim().split(/\r?\n/).slice(-6).join(" ").slice(-600) || fallback;
    if (result.timedOut) return new CreativeError("hyperframes_timeout", `HyperFrames excedeu o tempo limite: ${message}`);
    if (result.aborted) return new CreativeError("hyperframes_canceled", `Renderização HyperFrames cancelada: ${message}`);
    return new CreativeError("hyperframes_failed", `HyperFrames falhou: ${message}`, {
      exitCode: result.exitCode,
      hint: asString(errorEnvelope.hint) || null,
      code: asString(errorEnvelope.code) || null,
    });
  }

  private async loadHyperframesProject(companyId: string, params: Record<string, unknown>): Promise<{ row: StudioProjectRow; doc: HyperframesDocument; studioDoc: StudioDocument }> {
    const row = await this.loadStudioProject(companyId, params);
    const studioDoc = normalizeStudioDocument(row.document);
    const meta = asRecord(studioDoc.metadata);
    const raw = hfRec(meta.hyperframes);
    if (raw.schema !== HYPERFRAMES_SCHEMA) {
      throw new CreativeError("hyperframes_project_required", `O projeto ${row.id} não é um projeto HyperFrames (documento metadata.hyperframes ausente/inválido).`);
    }
    if (row.clientId && asString(params.clientId) && row.clientId !== asString(params.clientId)) {
      throw new CreativeError("hyperframes_cross_client_forbidden", "Projeto HyperFrames pertence a outro cliente.");
    }
    if (row.campaignId && asString(params.campaignId) && row.campaignId !== asString(params.campaignId)) {
      throw new CreativeError("hyperframes_cross_campaign_forbidden", "Projeto HyperFrames pertence a outra campanha.");
    }
    const doc = normalizeHyperframesDocument(raw, { name: row.name, width: row.width, height: row.height, fps: row.fps, durationSeconds: roundMsToSeconds(row.durationMs) });
    return { row, doc, studioDoc };
  }

  private studioDocumentWithHyperframes(input: {
    doc: HyperframesDocument;
    existing?: StudioDocument | null;
    timeline?: HyperframesTimeline | null;
    palette?: Record<string, string>;
    generation?: JsonObject | null;
  }): StudioDocument {
    const existing = input.existing ? normalizeStudioDocument(input.existing) : null;
    const bg = input.palette?.background ?? existing?.background ?? "#0B101C";
    const metadata: JsonObject = {
      ...(existing?.metadata ?? {}),
      hyperframes: input.doc as unknown as JsonObject,
      hyperframesSchema: HYPERFRAMES_SCHEMA,
      hyperframesVersion: HYPERFRAMES_VERSION,
      videoMode: "hyperframes",
      engine: "hyperframes",
      sourceOfTruth: "HyperFrames HTML/CSS/JS/GSAP (metadata.hyperframes)",
      ...(input.timeline ? { hyperframesTimeline: input.timeline as unknown as JsonObject, timelineDerived: true } : {}),
    };
    return normalizeStudioDocument({
      ...(existing ?? {}),
      name: input.doc.name,
      kind: "video",
      width: input.doc.width,
      height: input.doc.height,
      fps: input.doc.fps,
      durationMs: Math.round(input.doc.durationSeconds * 1000),
      background: bg,
      layers: existing?.layers ?? [],
      tracks: existing?.tracks ?? [],
      audio: existing?.audio ?? [],
      markers: existing?.markers ?? [],
      metadata,
    }, existing ? { name: input.doc.name, kind: "video", width: input.doc.width, height: input.doc.height, fps: input.doc.fps, durationMs: Math.round(input.doc.durationSeconds * 1000), background: bg } : { name: input.doc.name, kind: "video", width: input.doc.width, height: input.doc.height, fps: input.doc.fps, durationMs: Math.round(input.doc.durationSeconds * 1000), background: bg });
  }

  private async hyperframesAssetFileMap(
    companyId: string,
    doc: HyperframesDocument,
    scope: { clientId?: string | null; campaignId?: string | null },
  ): Promise<Map<string, { filePath?: string; bytes?: Buffer }>> {
    const map = new Map<string, { filePath?: string; bytes?: Buffer }>();
    for (const asset of doc.assets) {
      if (!asset.assetId) continue;
      const row = await this.db.getAsset(asset.assetId).catch(() => null);
      if (!row || row.companyId !== companyId) {
        throw new CreativeError("hyperframes_asset_not_found", `Ativo ${asset.assetId} não encontrado na biblioteca da empresa.`);
      }
      if (row.status === "archived") throw new CreativeError("hyperframes_asset_archived", `Ativo ${asset.assetId} está arquivado e não pode ser usado.`);
      if (row.clientId && (scope.clientId === undefined || row.clientId !== (scope.clientId ?? null))) {
        throw new CreativeError("hyperframes_cross_client_forbidden", `Ativo ${asset.assetId} pertence a outro cliente e não pode ser usado neste projeto.`, { assetId: row.id, assetClientId: row.clientId });
      }
      if (row.campaignId && (scope.campaignId === undefined || row.campaignId !== (scope.campaignId ?? null))) {
        throw new CreativeError("hyperframes_cross_campaign_forbidden", `Ativo ${asset.assetId} pertence a outra campanha e não pode ser usado neste projeto.`, { assetId: row.id, assetCampaignId: row.campaignId });
      }
      map.set(asset.assetId, { filePath: row.filePath });
    }
    return map;
  }

  private async materializeHyperframes(
    companyId: string,
    doc: HyperframesDocument,
    targetDir: string,
    scope: { clientId?: string | null; campaignId?: string | null } = {},
    assetEntries?: Array<{ assetId?: string; path?: string }>,
  ): Promise<{ dir: string; files: string[]; assets: string[]; warnings: string[]; assetFiles: Map<string, { filePath?: string; bytes?: Buffer }> }> {
    const assetFiles = await this.hyperframesAssetFileMap(companyId, doc, scope);
    // Extra raw assets supplied directly (e.g., saved render references) not in doc.assets.
    for (const entry of assetEntries ?? []) {
      if (!entry.assetId) continue;
      const row = await this.db.getAsset(entry.assetId).catch(() => null);
      if (!row || row.companyId !== companyId) continue;
      assetFiles.set(entry.assetId, { filePath: row.filePath });
    }
    const result = await materializeHyperframesProject(doc, await this.requireHyperframesRuntime(), targetDir, { assetFiles });
    return { ...result, assetFiles };
  }

  private async readHyperframesTimelineForDoc(
    runtime: HyperframesRuntime,
    companyId: string,
    doc: HyperframesDocument,
    workDir: string,
    scope: { clientId?: string | null; campaignId?: string | null },
    meta: { projectId?: string | null; name?: string | null },
  ): Promise<{ timeline: HyperframesTimeline | null; raw: JsonObject | null; warnings: string[] }> {
    const projectDir = path.join(workDir, `hf-timeline-${newId().slice(0, 8)}`);
    const materialized = await this.materializeHyperframes(companyId, doc, projectDir, scope);
    const result = await this.runHyperframesCli(runtime, ["timeline", projectDir, "--json"], {
      cwd: projectDir,
      workspaceDir: workDir,
      timeoutMs: 90_000,
    });
    if (result.exitCode !== 0) {
      return { timeline: null, raw: null, warnings: [this.hyperframesCliError(result, "timeline indisponível").message, ...materialized.warnings] };
    }
    const raw = parseJsonOutput<JsonObject>(result.stdout);
    if (!raw) return { timeline: null, raw: null, warnings: ["saída JSON da timeline vazia", ...materialized.warnings] };
    const timeline = normalizeHyperframesTimeline(raw, { projectId: meta.projectId ?? null, name: meta.name ?? doc.name, fps: doc.fps, width: doc.width, height: doc.height });
    return { timeline, raw, warnings: materialized.warnings };
  }

  private async loadHyperframesRegistry(runtime: HyperframesRuntime): Promise<Record<string, { html: string; type: string; namespace: string; files: Record<string, string> }>> {
    const out: Record<string, { html: string; type: string; namespace: string; files: Record<string, string> }> = {};
    const rootDir = runtime.registryDir;
    if (!rootDir) return out;
    for (const namespace of ["blocks", "components"]) {
      const dir = path.join(rootDir, namespace);
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const itemDir = path.join(dir, entry.name);
        const metaRaw = await readFile(path.join(itemDir, "registry-item.json"), "utf8").catch(() => null);
        if (!metaRaw) continue;
        let meta: Record<string, unknown> = {};
        try { meta = JSON.parse(metaRaw) as Record<string, unknown>; } catch { continue; }
        const files: Record<string, string> = {};
        const walk = async (current: string, relBase = ""): Promise<void> => {
          const children = await readdir(current, { withFileTypes: true }).catch(() => []);
          for (const child of children) {
            const full = path.join(current, child.name);
            const rel = path.posix.join(relBase, child.name);
            if (child.isDirectory()) await walk(full, rel);
            else if (child.isFile()) {
              const text = await readFile(full, "utf8").catch(() => null);
              if (text !== null && text.length <= 2_500_000) files[rel] = text;
            }
          }
        };
        await walk(itemDir);
        const primary = hfArr(meta.files).map((f) => hfRec(f)).map((f) => asString(f.path) ?? "").find((rel) => rel.endsWith(".html") && Boolean(files[rel]));
        const html = primary ? sanitizeRegistryItemHtml(files[primary]!) : "";
        if (html) out[entry.name] = { html, type: meta.type === "hyperframes:block" ? "block" : meta.type === "hyperframes:component" ? "component" : "unknown", namespace, files };
      }
    }
    return out;
  }

  private async executeHyperframesCreate(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const runtime = await this.requireHyperframesRuntime();
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const brand = await getBrandKit(this.db, companyId);
    const clientId = asString(params.clientId) || null;
    const campaignId = asString(params.campaignId) || null;
    const name = (asString(params.name) ?? "").trim().slice(0, 160) || (asString(params.nameProject) ?? "").trim().slice(0, 160) || (asString(asRecord(params.brief).headline) ?? "").slice(0, 120) || "Nova composição HyperFrames";
    const kind = asString(params.kind);
    const kindDims: Record<string, [number, number]> = {
      video: [1920, 1080], story: [1080, 1920], ad: [1080, 1080], banner: [1200, 628], thumbnail: [1280, 720],
    };
    const defaults: [number, number] = kindDims[kind ?? ""] ?? [1920, 1080];
    const brief: Record<string, unknown> = { ...asRecord(params.brief) };
    if (!asString(brief.objective) && asString(params.prompt)) brief.objective = asString(params.prompt);
    if (!asString(brief.headline) && asString(params.headline)) brief.headline = asString(params.headline);
    const width = Math.max(64, Math.min(7680, Math.round(asNumber(params.width) ?? defaults[0])));
    const height = Math.max(64, Math.min(7680, Math.round(asNumber(params.height) ?? defaults[1])));
    const fps = Math.max(1, Math.min(60, Math.round(asNumber(params.fps) ?? 30)));
    const durationSeconds = Math.max(0.5, Math.min(180, Number(asNumber(params.durationSeconds) ?? asNumber(brief.durationSeconds) ?? 8)));

    // ReaVideo guidance (técnicas apenas; conteúdo original)
    let referenceGuidance: {
      pacing?: string | null; transitions?: string[]; cameraGrammar?: string[]; lightingGrammar?: string[];
      styleTokens?: string[]; beatTemplate?: string[];
    } | null = null;
    let referenceAnalysisId: string | null = null;
    if (asString(params.referenceAnalysisId)) {
      referenceAnalysisId = asString(params.referenceAnalysisId)!;
      const analysis = await this.loadVideoAnalysisRow(companyId, referenceAnalysisId, { checkScope: { clientId, campaignId } });
      if (analysis.status !== "succeeded") throw new CreativeError("reference_analysis_not_ready", `A análise ReaVideo ${referenceAnalysisId} ainda não foi concluída (status ${analysis.status}).`);
      const knowledge = analysis.knowledge as unknown as ReaVideoKnowledge;
      const guidance = buildReferenceGuidance(knowledge, asString(brief.objective) || name);
      const transitionPlan = hfArr(guidance.transitionPlan).map((entry) => asString(hfRec(entry).transition) || asString(hfRec(entry).type) || asString(entry)).filter((v): v is string => Boolean(v));
      const beatTemplate = hfArr(guidance.beatTemplate).map((entry) => asString(entry)).filter((v): v is string => Boolean(v));
      const shotBeats = hfArr(guidance.shots).map((entry) => {
        const shot = hfRec(entry);
        return `${asString(shot.purpose) || "scene"} ${asString(shot.camera) || ""}`.trim();
      }).filter(Boolean);
      referenceGuidance = {
        pacing: asString(guidance.pacing) ?? null,
        transitions: transitionPlan,
        cameraGrammar: hfArr(guidance.cameraGrammar).map((v) => asString(v)).filter((v): v is string => Boolean(v)),
        lightingGrammar: hfArr(guidance.lightingGrammar).map((v) => asString(v)).filter((v): v is string => Boolean(v)),
        styleTokens: hfArr(guidance.styleTokens).map((v) => asString(v)).filter((v): v is string => Boolean(v)),
        beatTemplate: beatTemplate.length > 0 ? beatTemplate : shotBeats,
      };
    }

    // Resolve library assets with company/client/campaign isolation.
    const assetRefs: HyperframesAssetRef[] = [];
    const usedPaths = new Set<string>();
    const addAssetRef = async (assetId: string, roleHint?: string, explicitPath?: string) => {
      if (!assetId) return;
      const row = await this.db.getAsset(assetId).catch(() => null);
      if (!row || row.companyId !== companyId) throw new CreativeError("hyperframes_asset_not_found", `Ativo ${assetId} não encontrado na biblioteca.`);
      if (row.status === "archived") throw new CreativeError("hyperframes_asset_archived", `Ativo ${assetId} está arquivado.`);
      if (row.clientId && row.clientId !== clientId) throw new CreativeError("hyperframes_cross_client_forbidden", `Ativo ${assetId} pertence a outro cliente e não pode ser usado neste projeto.`);
      if (row.campaignId && row.campaignId !== campaignId) throw new CreativeError("hyperframes_cross_campaign_forbidden", `Ativo ${assetId} pertence a outra campanha e não pode ser usado neste projeto.`);
      const ext = path.extname(row.filename || "") || (row.contentType === "image/png" ? ".png" : row.contentType === "image/jpeg" ? ".jpg" : row.contentType === "video/mp4" ? ".mp4" : row.contentType === "audio/wav" ? ".wav" : row.contentType === "audio/mpeg" ? ".mp3" : row.contentType === "image/svg+xml" ? ".svg" : ".bin");
      let rel = explicitPath && explicitPath.startsWith("assets/") && !explicitPath.includes("..") ? explicitPath : `assets/media/${sanitizeFilename(slugFromFilename(path.basename(row.filename || row.name || "asset", ext) || "asset"), "asset", ext)}`;
      if (usedPaths.has(rel)) rel = `assets/media/${slugFromFilename(path.basename(row.filename || row.name || "asset", ext) || "asset")}-${row.id.slice(0, 8)}${ext}`;
      usedPaths.add(rel);
      const roleMap: Record<string, string> = { logo: "logo", "brand-kit": "brand", "product-photo": "product", "composition-reference": "reference", style: "reference", moodboard: "reference", video: "media", audio: "audio" };
      const role = roleHint || roleMap[row.kind] || (row.contentType.startsWith("image/") ? "media" : row.contentType.startsWith("video/") ? "media" : row.contentType.startsWith("audio/") ? "audio" : undefined);
      assetRefs.push({ assetId: row.id, path: rel, filename: row.filename || path.basename(rel), contentType: row.contentType, ...(role ? { role } : {}), sha256: row.sha256 });
    };
    for (const entry of asArray(params.assets)) {
      const a = asRecord(entry);
      const assetId = asString(a.assetId) || asString(a.id);
      if (assetId) await addAssetRef(assetId, asString(a.role) || undefined, asString(a.path) || undefined);
    }
    for (const id of asArray(params.referenceAssetIds)) {
      const idStr = asString(id);
      if (idStr) await addAssetRef(idStr);
    }

    const components = asArray(params.components).map((c) => asString(c) || "").filter(Boolean);
    const registryRaw = await this.loadHyperframesRegistry(runtime);
    const registryForGenerator: Record<string, Record<string, string>> = {};
    if (registryRaw["grain-overlay"]) registryForGenerator["grain-overlay"] = { html: registryRaw["grain-overlay"]!.html };

    await report(15, "Gerando composição HyperFrames original");
    const rawHtml = asString(params.html) || asString(params.entryHtml);
    const inlineFiles = asRecord(params.files);
    let doc: HyperframesDocument;
    if (rawHtml || Object.keys(inlineFiles).length > 0) {
      const files: Record<string, string> = {};
      for (const [rel, content] of Object.entries(inlineFiles)) if (typeof content === "string") files[rel] = content;
      if (rawHtml) files["index.html"] = rawHtml;
      doc = normalizeHyperframesDocument({
        schema: HYPERFRAMES_SCHEMA, name, entry: "index.html", width, height, fps, durationSeconds,
        files, assets: assetRefs, generation: { template: "custom", brief, components } as JsonObject, createdAt: nowIso(), updatedAt: nowIso(),
      });
      assertHyperframesSecurity(doc);
    } else {
      const scenes = asArray(params.scenes).filter((s) => s && typeof s === "object").map((s) => ({ ...asRecord(s) })) as HyperframesSceneSpec[];
      doc = buildHyperframesProject({
        name,
        brief: brief as Record<string, unknown>,
        brand,
        scenes: scenes.length > 0 ? scenes : undefined,
        template: asString(params.template) || undefined,
        style: asString(params.style) || undefined,
        motion: asString(params.motion) || undefined,
        width, height, fps, durationSeconds,
        palette: asRecord(params.palette) as Record<string, string>,
        fonts: asRecord(params.fonts) as { heading?: string; body?: string },
        assets: assetRefs,
        components,
        variables: asRecord(params.variables) as Record<string, string | number | boolean>,
        referenceAnalysisId,
        referenceGuidance: referenceGuidance as unknown as { pacing?: string | null; transitions?: string[]; cameraGrammar?: string[]; lightingGrammar?: string[]; styleTokens?: string[]; beatTemplate?: string[] } | null,
      }, registryForGenerator);
    }
    assertHyperframesSecurity(doc);
    if (doc.files["index.html"] && !doc.files["index.html"]!.includes("hyperframes") && !doc.files["index.html"]!.includes("__timelines")) {
      // authoured custom doc: caller owns contract; lint will report issues in validate.
    }
    await report(45, "Calculando timeline HyperFrames");
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `hf-create-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const tl = await this.readHyperframesTimelineForDoc(runtime, companyId, doc, workDir, { clientId, campaignId }, { name: doc.name, projectId: null });
    const palette = resolveHyperframesPaletteFromBrand(brand, asRecord(params.palette));
    const studioDoc = this.studioDocumentWithHyperframes({ doc, timeline: tl.timeline, palette });
    const row = await this.persistStudioProjectRow({
      companyId,
      existing: null,
      document: studioDoc,
      name: doc.name,
      kind: "video",
      clientId,
      campaignId,
      status: "draft",
      createdBy: runCtx.agentId ?? null,
      note: "hyperframes:create",
    });
    const timeline = tl.timeline ?? (doc as unknown as { timeline?: HyperframesTimeline }).timeline ?? null;
    // Refresh timeline with project id stored.
    let finalTimeline = timeline;
    if (tl.timeline) {
      finalTimeline = { ...tl.timeline, projectId: row.id, name: doc.name };
      const nextStudio = this.studioDocumentWithHyperframes({ doc, existing: studioDoc, timeline: finalTimeline, palette });
      const updatedRow = await this.persistStudioProjectRow({ companyId, existing: row, document: nextStudio, name: doc.name, note: "hyperframes:timeline", snapshot: false });
      row.version = updatedRow.version;
      row.document = updatedRow.document;
    }
    await report(95, "Projeto HyperFrames versionado no Creative Studio");
    return {
      projectId: row.id,
      studioProjectId: row.id,
      name: doc.name,
      version: row.version,
      engine: "hyperframes",
      schema: HYPERFRAMES_SCHEMA,
      width: doc.width,
      height: doc.height,
      fps: doc.fps,
      durationSeconds: doc.durationSeconds,
      files: Object.keys(doc.files),
      sceneIds: doc.sceneIds ?? [],
      sourceHash: doc.sourceHash ?? null,
      assets: doc.assets,
      components,
      referenceAnalysisId,
      referenceGuidance: referenceGuidance ? (referenceGuidance as unknown as JsonObject) : null,
      timeline: finalTimeline as unknown as JsonObject | null,
      previewUrl: `/api/squadia/creative/hyperframes/projects/${row.id}/view/${companyId}/index.html`,
      playerEmbed: `<hyperframes-player src="/api/squadia/creative/hyperframes/projects/${row.id}/view/${companyId}/index.html" width="${doc.width}" height="${doc.height}" controls></hyperframes-player>`,
      security: { ok: true, findings: [] },
      warnings: tl.warnings,
      limitations: [
        "Render local HyperFrames: rede restrita por padrão, telemetria desabilitada, sem credenciais no ambiente de execução.",
        "HTML/CSS/JS/GSAP é a fonte de verdade; timeline/OTIO são derivados das janelas de clipes.",
        ...(referenceAnalysisId ? [`Referência ReaVideo ${referenceAnalysisId} usada apenas como técnica (ritmo/câmera/luz/transições); conteúdo/copy/ativos são originais.`] : []),
      ],
    };
  }

  private async executeHyperframesEdit(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const runtime = await this.requireHyperframesRuntime();
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc, studioDoc } = await this.loadHyperframesProject(companyId, params);
    await report(12, "Planejando edição incremental HyperFrames");
    let operations: HyperframesEditOperation[] = asArray(params.operations).map((entry) => hfRec(entry)).filter((entry) => asString(entry.type)).map((entry) => ({
      type: asString(entry.type) as HyperframesEditOperation["type"],
      ...(asString(entry.target) ? { target: asString(entry.target) } : {}),
      ...(entry.text !== undefined ? { text: String(entry.text) } : {}),
      ...(entry.style && typeof entry.style === "object" ? { style: asRecord(entry.style) as Record<string, string | null> } : {}),
      ...(asNumber(entry.start) !== undefined ? { start: asNumber(entry.start) } : {}),
      ...(asNumber(entry.duration) !== undefined ? { duration: asNumber(entry.duration) } : {}),
      ...(asNumber(entry.trackIndex) !== undefined ? { trackIndex: asNumber(entry.trackIndex) } : {}),
      ...(asString(entry.name) ? { name: asString(entry.name) } : {}),
      ...(entry.value !== undefined ? { value: entry.value as string | number | boolean | null } : {}),
      ...(asString(entry.file) ? { file: asString(entry.file) } : {}),
      ...(entry.scene && typeof entry.scene === "object" ? { scene: hfRec(entry.scene) as HyperframesSceneSpec } : {}),
      ...(asString(entry.sceneId) ? { sceneId: asString(entry.sceneId) } : {}),
      ...(asString(entry.transition) ? { transition: asString(entry.transition) } : {}),
      ...(asString(entry.assetId) ? { assetId: asString(entry.assetId) } : {}),
      ...(asString(entry.assetPath) ? { assetPath: asString(entry.assetPath) } : {}),
    }));
    const instruction = asString(params.instruction);
    if (instruction) operations = [...operations, ...parseHyperframesInstruction(instruction, doc)];
    if (operations.length === 0) {
      throw new CreativeError("hyperframes_edit_noop", "Nenhuma operação de edição reconhecida. Use operations estruturadas (set_text/set_style/set_timing/set_background/set_transition/add_scene/remove_scene) ou uma instrução como 'troque o título para \"...\"' ou 'deixe o fundo #0b1220'.");
    }
    await report(35, "Aplicando edições no HTML via @hyperframes/sdk");
    const applied = await applyHyperframesEdits(doc, operations, runtime);
    const nextDoc = applied.document;
    // If replace_asset added a new asset ref, validate scope now.
    await this.hyperframesAssetFileMap(companyId, nextDoc, { clientId: row.clientId, campaignId: row.campaignId });
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `hf-edit-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    await report(65, "Atualizando timeline e versão do projeto");
    const tl = await this.readHyperframesTimelineForDoc(runtime, companyId, nextDoc, workDir, { clientId: row.clientId, campaignId: row.campaignId }, { projectId: row.id, name: nextDoc.name });
    const palette = resolveHyperframesPaletteFromBrand(await getBrandKit(this.db, companyId), {});
    const nextStudio = this.studioDocumentWithHyperframes({ doc: nextDoc, existing: studioDoc, timeline: tl.timeline, palette });
    const updated = await this.persistStudioProjectRow({
      companyId,
      existing: row,
      document: nextStudio,
      name: nextDoc.name,
      note: `hyperframes:edit:${operations.map((o) => o.type).join(",").slice(0, 120)}`,
    });
    await report(96, "Edição incremental versionada");
    return {
      projectId: row.id,
      studioProjectId: row.id,
      version: updated.version,
      engine: "hyperframes",
      changed: applied.changed,
      preserved: applied.preserved,
      warnings: [...applied.warnings, ...tl.warnings],
      operationCount: operations.length,
      operations: operations.map((o) => ({ type: o.type, target: o.target ?? o.sceneId ?? null })) as unknown as JsonObject[],
      sourceHash: nextDoc.sourceHash ?? null,
      timeline: (tl.timeline ?? (asRecord(asRecord(nextStudio.metadata).hyperframesTimeline) as unknown as HyperframesTimeline)) as unknown as JsonObject | null,
      previewUrl: `/api/squadia/creative/hyperframes/projects/${row.id}/view/${companyId}/index.html`,
      limitations: [
        "Edição aplicada ao HTML/CSS/JS via @hyperframes/sdk; elementos não envolvidos permanecem preservados.",
        "Timeline/OTIO derivados; HTML/GSAP é a fonte de verdade.",
      ],
    };
  }

  private async executeHyperframesSnapshotInternal(input: {
    companyId: string;
    job: JobRow;
    workDir: string;
    row: StudioProjectRow;
    doc: HyperframesDocument;
    params: Record<string, unknown>;
    runtime: HyperframesRuntime;
    report: (p: number, l: string) => Promise<void>;
    signal?: AbortSignal;
  }): Promise<{ outputs: Array<{ path: string; time: number | null; artifact: JsonObject }>; contactSheets: Array<{ path: string; artifact: JsonObject }>; parsed: JsonObject | null; projectDir: string }> {
    const { companyId, job, workDir, row, doc, params, runtime, report, signal } = input;
    assertHyperframesSecurity(doc);
    await report(8, "Materializando projeto HyperFrames isolado");
    const projectDir = path.join(workDir, `hf-project-${newId().slice(0, 8)}`);
    const materialized = await this.materializeHyperframes(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const outDir = path.join(workDir, `hf-snapshots-${newId().slice(0, 6)}`);
    await mkdir(outDir, { recursive: true });
    const args = ["snapshot", projectDir, "--json", "-o", outDir, "--timeout", "90000"];
    const atTimes = asArray(params.at).map((t) => asNumber(t)).filter((n): n is number => n !== undefined && n >= 0).slice(0, 12);
    if (atTimes.length > 0) args.push("--at", atTimes.join(","));
    if (asNumber(params.frames) !== undefined) args.push("--frames", String(Math.max(1, Math.min(12, Math.round(asNumber(params.frames)!)))));
    const rangeArg = asString(params.range); if (rangeArg) args.push("--range", rangeArg);
    const zoomArg = asString(params.zoom); if (zoomArg) args.push("--zoom", zoomArg);
    const angleArg = asString(params.angle); if (angleArg) args.push("--angle", angleArg);
    await report(20, "Capturando frames com Chromium headless (HyperFrames snapshot)");
    const result = await this.runHyperframesCli(runtime, args, {
      cwd: projectDir,
      workspaceDir: workDir,
      timeoutMs: Math.max(60_000, Math.min(10 * 60_000, (asNumber(params.timeoutSeconds) ?? 240) * 1000)),
      signal,
      onProgress: (p, l) => { void report(Math.max(20, Math.min(88, 20 + Math.round(p * 0.65))), l); },
    });
    if (result.exitCode !== 0) throw this.hyperframesCliError(result, "snapshot falhou");
    const parsed = parseJsonOutput<JsonObject>(result.stdout);
    const framesRaw = parsed ? asArray(parsed.frames) : [];
    const sheetRaw = parsed ? asArray(parsed.contactSheets).map(String) : [];
    const outputs: Array<{ path: string; time: number | null; artifact: JsonObject }> = [];
    for (const entry of framesRaw.slice(0, 24)) {
      const frame = hfRec(entry);
      const filePath = asString(frame.path);
      if (!filePath) continue;
      const cleanTime = asNumber(frame.time) ?? null;
      const info = await stat(filePath).catch(() => null);
      if (!info?.isFile()) continue;
      try {
        const artifact = await this.artifacts.registerFile({
          sourcePath: filePath,
          filename: sanitizeFilename(path.basename(filePath), "snapshot", ".png"),
          contentType: filePath.endsWith(".jpg") || filePath.endsWith(".jpeg") ? "image/jpeg" : "image/png",
          context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
          metadata: { tool: TOOLS.hyperframesSnapshot, engine: "hyperframes", projectId: row.id, projectVersion: row.version, timeSeconds: cleanTime, sourceHash: doc.sourceHash ?? null, width: doc.width, height: doc.height },
        });
        outputs.push({ path: filePath, time: cleanTime, artifact: artifactSummary(artifact) });
      } catch (err) {
        this.logger.warn(`Falha ao registrar snapshot HyperFrames: ${errorMessageOf(err)}`);
      }
    }
    const contactSheets: Array<{ path: string; artifact: JsonObject }> = [];
    for (const sheetPath of sheetRaw.slice(0, 3)) {
      const info = await stat(sheetPath).catch(() => null);
      if (!info?.isFile()) continue;
      try {
        const artifact = await this.artifacts.registerFile({
          sourcePath: sheetPath,
          filename: sanitizeFilename(path.basename(sheetPath), "contact-sheet", ".jpg"),
          contentType: "image/jpeg",
          context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
          metadata: { tool: TOOLS.hyperframesSnapshot, engine: "hyperframes", projectId: row.id, projectVersion: row.version, role: "contact-sheet" },
        });
        contactSheets.push({ path: sheetPath, artifact: artifactSummary(artifact) });
      } catch (err) {
        this.logger.warn(`Falha ao registrar contact sheet HyperFrames: ${errorMessageOf(err)}`);
      }
    }
    return { outputs, contactSheets, parsed, projectDir };
  }

  private async compareHyperframesImages(aPath: string, bPath: string): Promise<{ similarityPct: number; meanAbsDiff: number; width: number; height: number; bands: { lumaDiff: number; meanColorDelta: number } } | null> {
    try {
      const size = { width: 256, height: 256 };
      const [a, b] = await Promise.all([
        sharp(aPath).resize(size.width, size.height, { fit: "fill" }).removeAlpha().raw().toBuffer(),
        sharp(bPath).resize(size.width, size.height, { fit: "fill" }).removeAlpha().raw().toBuffer(),
      ]);
      const len = Math.min(a.length, b.length);
      let sum = 0;
      let lumaSum = 0;
      let colorSum = 0;
      for (let i = 0; i + 2 < len; i += 3) {
        const dr = Math.abs(a[i]! - b[i]!);
        const dg = Math.abs(a[i + 1]! - b[i + 1]!);
        const db = Math.abs(a[i + 2]! - b[i + 2]!);
        sum += (dr + dg + db) / 3;
        const la = 0.2126 * a[i]! + 0.7152 * a[i + 1]! + 0.0722 * a[i + 2]!;
        const lb = 0.2126 * b[i]! + 0.7152 * b[i + 1]! + 0.0722 * b[i + 2]!;
        lumaSum += Math.abs(la - lb);
        colorSum += dr + dg + db;
      }
      const pixels = Math.max(1, Math.floor(len / 3));
      const meanAbsDiff = sum / pixels;
      return {
        similarityPct: Math.round(Math.max(0, 1 - meanAbsDiff / 255) * 10000) / 100,
        meanAbsDiff: Math.round(meanAbsDiff * 100) / 100,
        width: size.width,
        height: size.height,
        bands: { lumaDiff: Math.round((lumaSum / pixels) * 100) / 100, meanColorDelta: Math.round((colorSum / (pixels * 3)) * 100) / 100 },
      };
    } catch (err) {
      this.logger.warn(`Comparação snapshot × render falhou: ${errorMessageOf(err)}`);
      return null;
    }
  }

  private async extractVideoFrameForCompare(workDir: string, videoPath: string, timeSeconds: number, filename: string, signal?: AbortSignal): Promise<string | null> {
    const ffmpeg = await this.components.resolveBinary("ffmpeg").catch(() => null);
    if (!ffmpeg?.path) return null;
    const outPath = path.join(workDir, filename);
    const result = await runProcess(ffmpeg.path, ["-y", "-hide_banner", "-loglevel", "error", "-ss", String(Math.max(0, timeSeconds)), "-i", videoPath, "-frames:v", "1", "-update", "1", outPath], { cwd: workDir, timeoutMs: 60_000, signal });
    return result.exitCode === 0 ? outPath : null;
  }

  private summarizeHyperframesCheck(raw: JsonObject | null): JsonObject {
    if (!raw) return { ok: false, errors: 1, warnings: 0, findings: [], rawAvailable: false };
    const findings: JsonObject[] = [];
    let errors = 0;
    let warnings = 0;
    const pushFinding = (entry: unknown) => {
      const f = hfRec(entry);
      const severity = asString(f.severity) || (asString(f.level) === "error" ? "error" : "info");
      if (severity === "error") errors += 1;
      else if (severity === "warning" || severity === "warn") warnings += 1;
      findings.push({
        code: asString(f.code) || null,
        severity,
        message: asString(f.message) || null,
        fix: asString(f.fixHint) || asString(f.fix) || asString(f.hint) || null,
        selector: asString(f.selector) || asString(f.elementId) || null,
        time: asNumber(f.time) ?? null,
        sourceFile: asString(f.sourceFile) || asString(f.file) || null,
      } as JsonObject);
    };
    const visit = (value: unknown, depth = 0) => {
      if (depth > 4 || !value || typeof value !== "object") return;
      if (Array.isArray(value)) { for (const item of value) visit(item, depth + 1); return; }
      const node = value as Record<string, unknown>;
      if (Array.isArray(node.findings)) {
        if (typeof node.errorCount === "number") errors += node.errorCount;
        if (typeof node.warningCount === "number") warnings += node.warningCount;
        for (const f of node.findings) pushFinding(f);
      }
      for (const [key, sub] of Object.entries(node)) {
        if (key === "findings") continue;
        if (sub && typeof sub === "object" && depth < 3) visit(sub, depth + 1);
      }
    };
    visit(raw);
    const hasExplicitOk = typeof raw.ok === "boolean";
    const ok = hasExplicitOk ? raw.ok === true && errors === 0 : errors === 0;
    return { ok, errors, warnings, findings: findings.slice(0, 80), checks: Object.keys(raw).filter((k) => !["_meta", "saved"].includes(k)).slice(0, 20) };
  }

  private async runHyperframesLintAndCheck(runtime: HyperframesRuntime, projectDir: string, workDir: string, params: Record<string, unknown>, signal?: AbortSignal, report?: (p: number, l: string) => Promise<void>, extraCheckArgs: string[] = []): Promise<{ lint: JsonObject | null; check: JsonObject | null; lintSummary: JsonObject; checkSummary: JsonObject }> {
    await report?.(25, "Executando hyperframes lint");
    const lintResult = await this.runHyperframesCli(runtime, ["lint", projectDir, "--json"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 90_000, signal });
    const lint = parseJsonOutput<JsonObject>(lintResult.stdout);
    const lintSummary: JsonObject = {
      ok: lint?.ok === true,
      errorCount: asNumber(lint?.errorCount) ?? (lintResult.exitCode === 0 ? 0 : 1),
      warningCount: asNumber(lint?.warningCount) ?? 0,
      findings: asArray(lint?.findings).slice(0, 40) as unknown as JsonObject[],
      exitCode: lintResult.exitCode,
    };
    await report?.(42, "Executando hyperframes check (runtime, layout, contraste, motion)");
    const checkArgs = ["check", projectDir, "--json", "--no-faces", "--no-cache", ...extraCheckArgs];
    if (asNumber(params.samples) !== undefined) checkArgs.push("--samples", String(Math.max(2, Math.min(24, Math.round(asNumber(params.samples)!)))));
    const checkResult = await this.runHyperframesCli(runtime, checkArgs, {
      cwd: projectDir,
      workspaceDir: workDir,
      timeoutMs: Math.max(90_000, Math.min(15 * 60_000, (asNumber(params.timeoutSeconds) ?? 300) * 1000)),
      signal,
      onProgress: (p, l) => { void report?.(Math.max(42, Math.min(76, 42 + Math.round(p * 0.3))), l); },
    });
    const check = parseJsonOutput<JsonObject>(checkResult.stdout) ?? parseJsonOutput<JsonObject>(checkResult.stderr);
    const checkSummary = { ...this.summarizeHyperframesCheck(check), exitCode: checkResult.exitCode };
    return { lint, check, lintSummary, checkSummary };
  }

  private buildHyperframesSceneGraphForReview(doc: HyperframesDocument, brand: BrandKit): { scene: Record<string, unknown>; audit: Record<string, unknown>; textValues: string[] } {
    const generation = hfRec(doc.generation);
    const scenes = hfArr(generation.scenes).map((entry) => hfRec(entry));
    const short = Math.min(doc.width, doc.height);
    const base = Math.max(12, Math.round(short * 0.04));
    const layers: Array<Record<string, unknown>> = [];
    const boxes: Array<Record<string, unknown>> = [];
    const textValues: string[] = [];
    let index = 0;
    const addText = (text: string, role: string, fontSize: number) => {
      const clean = text.trim();
      if (!clean) return;
      index += 1;
      const id = `hf-${role}-${index}`;
      textValues.push(clean);
      const y = Math.round(doc.height * (0.12 + Math.min(0.7, (index % 8) * 0.085)));
      const box = {
        id, nodeId: id, type: "text", role, text: clean, fontSize, fontFamily: role === "headline" ? "Poppins" : "Inter",
        x: Math.round(doc.width * 0.08), y, width: Math.round(doc.width * 0.84), height: Math.round(fontSize * 1.3),
        textColor: brand.palette.text, backgroundColor: brand.palette.background, contrast: 7,
      };
      layers.push({ ...box, name: `${role}: ${clean.slice(0, 40)}`, type: "text", x: box.x, y: box.y, width: box.width, height: box.height, fontSize, fontFamily: box.fontFamily, color: brand.palette.text, text: clean, role, zIndex: index });
      boxes.push(box);
    };
    for (const scene of scenes) {
      const title = asString(scene.title) || asString(scene.headline) || "";
      const subtitle = asString(scene.subtitle) || "";
      const body = asString(scene.body) || "";
      const cta = asString(scene.cta) || "";
      const eyebrow = asString(scene.eyebrow) || "";
      if (eyebrow) addText(eyebrow, "eyebrow", Math.round(base * 0.9));
      if (title) addText(title, "headline", Math.round(short * 0.085));
      if (subtitle) addText(subtitle, "body", base);
      if (body && body !== subtitle) addText(body, "body", base);
      if (cta) addText(cta, "cta", Math.round(base * 1.45));
      for (const bullet of hfArr(scene.bullets)) { const text = asString(bullet) ?? ""; if (text) addText(text, "body", base); }
      for (const caption of hfArr(scene.captions)) { const text = asString(caption) ?? ""; if (text) addText(text, "caption", Math.round(short * 0.06)); }
      for (const metric of hfArr(scene.metrics)) {
        const m = hfRec(metric);
        if (asString(m.label)) addText(`${asString(m.prefix)}${String(m.value ?? "")}${asString(m.suffix)} ${asString(m.label)}`.trim(), "metric", Math.round(base * 1.2));
      }
      for (const bar of hfArr(scene.data)) {
        const b = hfRec(bar);
        const label = asString(b.label) ?? "";
        if (label) addText(label, "label", Math.round(base * 0.9));
      }
    }
    // Include literal title/body/cta from brief as authored text inventory fallback.
    const brief = hfRec(generation.brief);
    for (const value of [brief.headline, brief.body, brief.callToAction]) { const text = asString(value) ?? ""; if (text && !textValues.includes(text)) addText(text, "brief", base); }
    if (doc.assets.some((a) => a.role === "logo")) {
      boxes.push({ id: "hf-logo", nodeId: "hf-logo", type: "image", role: "logo", x: Math.round(doc.width * 0.08), y: Math.round(doc.height * 0.07), width: Math.round(doc.width * 0.16), height: Math.round(doc.height * 0.08) });
      layers.push({ id: "hf-logo", name: "Logo", type: "image", role: "logo", x: 0, y: 0, width: Math.round(doc.width * 0.16), height: Math.round(doc.height * 0.08), zIndex: 0 });
    }
    const scene = {
      schema: "squadia.scene.v1",
      id: `hyperframes-${doc.sourceHash?.slice(0, 8) ?? "scene"}`,
      name: doc.name,
      width: doc.width,
      height: doc.height,
      background: asString(brand.palette.background) || "#0B101C",
      safeAreaPct: 6,
      layers,
      theme: { palette: brand.palette, fonts: brand.fonts },
      metadata: { source: "hyperframes", sourceHash: doc.sourceHash ?? null, expectedPolicy: "textos/fontes autorais extraídos do documento squadia.hyperframes.v1 para o Visual Review Engine" },
    };
    const audit = {
      ok: true,
      issues: [],
      boxes,
      metrics: { textBoxes: boxes.filter((b) => b.type === "text").length, layers: layers.length, source: "hyperframes-authored-scene-graph" },
    };
    return { scene, audit, textValues };
  }

  private async executeHyperframesValidateInternal(input: {
    companyId: string;
    job: JobRow;
    workDir: string;
    row: StudioProjectRow;
    doc: HyperframesDocument;
    params: Record<string, unknown>;
    runtime: HyperframesRuntime;
    report: (p: number, l: string) => Promise<void>;
    signal?: AbortSignal;
  }): Promise<JsonObject> {
    const { companyId, job, workDir, row, doc, params, runtime, report, signal } = input;
    assertHyperframesSecurity(doc);
    const projectDir = path.join(workDir, `hf-validate-${newId().slice(0, 8)}`);
    const materialized = await this.materializeHyperframes(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const { lint, check, lintSummary, checkSummary } = await this.runHyperframesLintAndCheck(runtime, projectDir, workDir, params, signal, report);
    await report(78, "Capturando frames representativos");
    const sceneDurations = asArray(asRecord(doc.generation).scenes).map((entry) => Number(asRecord(entry).duration)).filter((value) => Number.isFinite(value) && value > 0);
    let reviewTime = Math.max(0.35, Math.round(doc.durationSeconds * 0.45 * 100) / 100);
    if (sceneDurations.length > 0) {
      const midScene = Math.min(sceneDurations.length - 1, Math.floor(sceneDurations.length / 2));
      let sceneStart = 0;
      for (let i = 0; i < midScene; i++) sceneStart += sceneDurations[i]!;
      reviewTime = sceneStart + sceneDurations[midScene]! / 2;
    }
    reviewTime = Math.max(0.2, Math.min(doc.durationSeconds - 0.2, Math.round(reviewTime * 100) / 100));
    const snapshot = await this.executeHyperframesSnapshotInternal({
      companyId, job, workDir, row, doc, runtime, signal, report,
      params: { ...params, at: asArray(params.at).length > 0 ? params.at : [0.35, reviewTime, Math.max(0.5, Math.round((doc.durationSeconds - 0.2) * 100) / 100)] },
    });
    let visualReview: JsonObject | null = null;
    let visualReviewId: string | null = null;
    if (params.visualReview !== false && snapshot.outputs.length > 0) {
      await report(84, "Revisão visual no Visual Review Engine");
      const brand = await getBrandKit(this.db, companyId);
      const config = await this.loadConfig(companyId);
      const pick = snapshot.outputs[Math.min(snapshot.outputs.length - 1, Math.floor(snapshot.outputs.length / 2))]!;
      const expectedText = asArray(params.expectedText).map(String).filter(Boolean);
      const generation = asRecord(doc.generation);
      const briefRec = asRecord(generation.brief);
      const briefText = asString(params.brief) || [asString(briefRec.objective), asString(briefRec.product), asString(briefRec.offer), doc.name].filter(Boolean).join(". ");
      try {
        const authoredGraph = this.buildHyperframesSceneGraphForReview(doc, brand);
        const reviewed = await this.runFileVisualReview({
          companyId,
          jobId: job.id,
          workDir,
          signal,
          filePath: pick.path,
          filename: path.basename(pick.path),
          contentType: "image/png",
          brand,
          scene: authoredGraph.scene as never,
          audit: authoredGraph.audit as never,
          brief: briefText || doc.name,
          expectedText: expectedText.length > 0 ? expectedText : undefined,
          additionalSceneText: authoredGraph.textValues,
          expectedWidth: doc.width,
          expectedHeight: doc.height,
          threshold: asNumber(params.threshold) ?? 85,
          authorizeSpend: params.authorizeSpend === true,
          visionProvider: asString(params.visionProvider) || null,
          config,
          artifactId: asString(hfRec(pick.artifact).id) || null,
        });
        visualReview = {
          score: Math.round(reviewed.report.score),
          passed: reviewed.report.passed,
          threshold: reviewed.report.threshold,
          dimensions: reviewed.report.dimensions as unknown as JsonObject,
          methods: reviewed.report.methods as unknown as JsonObject,
          criticalFailures: reviewed.report.criticalFailures as unknown as JsonObject[],
          suggestions: reviewed.report.suggestions as unknown as JsonObject[],
          limitations: reviewed.report.limitations as unknown as JsonObject[],
          evaluatedFrame: { artifactId: asString(hfRec(pick.artifact).id) || null, timeSeconds: pick.time },
        };
        visualReviewId = reviewed.reviewId;
      } catch (err) {
        visualReview = { error: errorMessageOf(err), evaluatedFrame: { artifactId: asString(hfRec(pick.artifact).id) || null } };
      }
    }
    const security = scanHyperframesSecurity(doc);
    const ok = security.ok && lint?.ok === true && checkSummary.ok === true && (visualReview === null || visualReview.error !== undefined || visualReview.passed === true);
    const reportPayload: JsonObject = {
      schema: "squadia.hyperframes-validation.v1",
      projectId: row.id,
      projectVersion: row.version,
      sourceHash: doc.sourceHash ?? null,
      engine: "hyperframes",
      hyperframesVersion: HYPERFRAMES_VERSION,
      ok,
      security: security as unknown as JsonObject,
      lint: lintSummary,
      check: checkSummary,
      rawCheck: check ?? null,
      snapshots: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      contactSheets: snapshot.contactSheets.map((s) => s.artifact),
      visualReview,
      visualReviewId,
      materializationWarnings: materialized.warnings,
      limitations: [
        "Validação HyperFrames combina sandbox estático, lint, check em Chromium headless (runtime/layout/contraste/motion) e Visual Review Engine no frame representativo.",
        ...(visualReview && visualReview.methods && asString(hfRec(visualReview.methods).multimodal) !== "vision" ? ["Revisão multimodal não aplicada; revisão visual determinística/pixels + scene audit."] : []),
      ],
    };
    let reportArtifact: JsonObject | null = null;
    try {
      const reportPath = path.join(workDir, `hyperframes-validation-${row.id}-v${row.version}.json`);
      await writeFile(reportPath, JSON.stringify(reportPayload, null, 2), "utf8");
      const artifact = await this.artifacts.registerFile({
        sourcePath: reportPath,
        filename: sanitizeFilename(`${slugFromFilename(row.name)}-validation-v${row.version}.json`, "validation.json", ".json"),
        contentType: "application/json",
        context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
        metadata: { tool: TOOLS.hyperframesValidate, engine: "hyperframes", projectId: row.id, projectVersion: row.version, ok },
      });
      reportArtifact = artifactSummary(artifact);
    } catch (err) {
      this.logger.warn(`Falha ao registrar relatório de validação HyperFrames: ${errorMessageOf(err)}`);
    }
    await report(97, "Validação HyperFrames concluída");
    return {
      ...reportPayload,
      reportArtifact,
      snapshots: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      contactSheets: snapshot.contactSheets.map((s) => s.artifact),
      lint: lintSummary,
      check: checkSummary,
    };
  }

  private async executeHyperframesRenderInternal(input: {
    companyId: string;
    job: JobRow;
    workDir: string;
    row: StudioProjectRow;
    doc: HyperframesDocument;
    params: Record<string, unknown>;
    runtime: HyperframesRuntime;
    report: (p: number, l: string) => Promise<void>;
    signal?: AbortSignal;
  }): Promise<JsonObject> {
    const { companyId, job, workDir, row, doc, params, runtime, report, signal } = input;
    assertHyperframesSecurity(doc);
    const formatRaw = asString(params.format) || "mp4";
    const format = (["mp4", "webm", "mov", "gif", "png-sequence"].includes(formatRaw) ? formatRaw : "mp4") as "mp4" | "webm" | "mov" | "gif" | "png-sequence";
    const ext = format === "png-sequence" ? "" : `.${format}`;
    const filename = sanitizeFilename(
      asString(params.filename) || `${slugFromFilename(row.name)}-hyperframes-v${row.version}${ext}`,
      "hyperframes",
      ext || ".png",
    );
    const outputPath = format === "png-sequence" ? path.join(workDir, `${slugFromFilename(row.name)}-frames-v${row.version}`) : path.join(workDir, filename);
    const projectDir = path.join(workDir, `hf-render-${newId().slice(0, 8)}`);
    const materialized = await this.materializeHyperframes(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    await report(8, "Executando pré-validação HyperFrames");
    const lintResult = await this.runHyperframesCli(runtime, ["lint", projectDir, "--json"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 90_000, signal });
    const lint = parseJsonOutput<JsonObject>(lintResult.stdout);
    if (lint && lint.ok === false) {
      throw new CreativeError("hyperframes_lint_failed", `A composição HyperFrames tem erros de lint (${asNumber(lint.errorCount) ?? "?"}); corrija antes de renderizar.`, { findings: asArray(lint.findings).slice(0, 20) as unknown as JsonObject[] });
    }
    const qualityRaw = asString(params.quality) || (asString(hfRec(asRecord(doc.generation).brief).quality) || "standard");
    const quality = (["draft", "standard", "high", "delivery", "looks"].includes(qualityRaw) ? qualityRaw : "standard");
    const fps = Math.max(1, Math.min(60, Math.round(asNumber(params.fps) ?? doc.fps)));
    const resolution = asString(params.resolution);
    const variables = asRecord(params.variables);

    // Optional snapshot for preview×render consistency.
    let snapshotPath: string | null = null;
    const checkConsistency = params.checkPreviewConsistency !== false && format !== "png-sequence";
    const midTime = Math.round(Math.max(0.05, doc.durationSeconds * 0.5) * 100) / 100;
    if (checkConsistency) {
      await report(12, "Capturando frame de prévia para comparação com o render");
      try {
        const snapDir = path.join(workDir, `hf-precheck-${newId().slice(0, 6)}`);
        await mkdir(snapDir, { recursive: true });
        const snapRes = await this.runHyperframesCli(runtime, ["snapshot", projectDir, "--json", "-o", snapDir, "--at", String(midTime), "--no-end", "--timeout", "90000"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 120_000, signal });
        const snapJson = parseJsonOutput<JsonObject>(snapRes.stdout);
        const first = asRecord(asArray(snapJson?.frames)[0]);
        snapshotPath = asString(first.path) || null;
      } catch (err) {
        this.logger.warn(`Snapshot de pré-validação falhou (render continua): ${errorMessageOf(err)}`);
      }
    }
    const args = ["render", projectDir, "--format", format, "--output", outputPath, "--fps", String(fps), "--quality", quality, "--workers", "1", "--no-browser-gpu"];
    if (resolution) args.push("--resolution", resolution);
    if (Object.keys(variables).length > 0) args.push("--variables", JSON.stringify(variables));
    await report(18, `Renderizando ${format.toUpperCase()} com HyperFrames (${doc.width}×${doc.height} @ ${fps} fps)`);
    const result = await this.runHyperframesCli(runtime, args, {
      cwd: projectDir,
      workspaceDir: workDir,
      timeoutMs: Math.max(120_000, Math.min(30 * 60_000, (asNumber(params.timeoutSeconds) ?? 900) * 1000)),
      signal,
      onProgress: (p, l) => { void report(Math.max(18, Math.min(92, 18 + Math.round(p * 0.74))), l); },
    });
    if (result.exitCode !== 0) {
      throw this.hyperframesCliError(result, "render HyperFrames falhou");
    }
    const outputExists = await stat(outputPath).then((s) => s.isFile() || s.isDirectory()).catch(() => false);
    if (!outputExists) throw new CreativeError("hyperframes_render_missing_output", "HyperFrames terminou sem gerar o arquivo solicitado.");
    await report(93, "Sondando vídeo e registrando artefato");
    let widthOut = doc.width;
    let heightOut = doc.height;
    let durationMsOut = Math.round(doc.durationSeconds * 1000);
    let fpsOut = fps;
    let framesOut = Math.max(1, Math.round(doc.durationSeconds * fps));
    let byteSize = 0;
    let contentType = format === "mp4" ? "video/mp4" : format === "webm" ? "video/webm" : format === "mov" ? "video/quicktime" : format === "gif" ? "image/gif" : "image/png";
    if (format === "gif") contentType = "image/gif";
    if (format === "png-sequence") {
      const files = await readdir(outputPath).catch(() => []);
      framesOut = files.filter((f) => /\.png$/i.test(f)).length || framesOut;
      byteSize = (await Promise.all(files.map((f) => stat(path.join(outputPath, f)).then((s) => s.size).catch(() => 0)))).reduce((a, b) => a + b, 0);
      // Archive PNG sequence as zip for artifact delivery while keeping directory available in workdir.
      const zipEntries: Record<string, Uint8Array> = {};
      for (const f of files.filter((n) => /\.png$/i.test(n))) zipEntries[f] = await readFile(path.join(outputPath, f));
      const zipped = zipSync(zipEntries, { level: 1 });
      const zipPath = path.join(workDir, `${slugFromFilename(row.name)}-frames-v${row.version}.zip`);
      await writeFile(zipPath, zipped);
      const artifact = await this.artifacts.registerFile({
        sourcePath: zipPath,
        filename: sanitizeFilename(`${slugFromFilename(row.name)}-frames-v${row.version}.zip`, "frames.zip", ".zip"),
        contentType: "application/zip",
        context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
        metadata: { tool: TOOLS.hyperframesRender, engine: "hyperframes", format: "png-sequence", frames: framesOut, width: doc.width, height: doc.height, fps: fpsOut, hyperframesVersion: HYPERFRAMES_VERSION, sourceHash: doc.sourceHash ?? null, security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled" } },
      });
      await report(98, "Sequência PNG registrada");
      return { projectId: row.id, projectVersion: row.version, engine: "hyperframes", format, artifact: artifactSummary(artifact), artifacts: [artifactSummary(artifact)], width: doc.width, height: doc.height, fps: fpsOut, durationMs: durationMsOut, frames: framesOut, byteSize, filename: artifact.filename, contentType: "application/zip", materializationWarnings: materialized.warnings };
    }
    const probe = await probeMedia(outputPath, this.components, { signal }).catch(() => null);
    if (probe?.video) {
      widthOut = typeof probe.video.width === "number" ? probe.video.width : widthOut;
      heightOut = typeof probe.video.height === "number" ? probe.video.height : heightOut;
      fpsOut = typeof probe.video.fps === "number" ? probe.video.fps : fpsOut;
    }
    if (typeof probe?.durationSeconds === "number" && probe.durationSeconds > 0) durationMsOut = Math.round(probe.durationSeconds * 1000);
    framesOut = Math.max(1, Math.round((durationMsOut / 1000) * fpsOut));
    byteSize = await stat(outputPath).then((s) => s.size).catch(() => 0);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath,
      filename,
      contentType,
      context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
      slug: asString(params.slug) || undefined,
      metadata: {
        tool: TOOLS.hyperframesRender,
        engine: "hyperframes",
        hyperframesVersion: HYPERFRAMES_VERSION,
        projectId: row.id,
        projectVersion: row.version,
        format,
        quality,
        width: widthOut,
        height: heightOut,
        fps: fpsOut,
        durationMs: durationMsOut,
        frames: framesOut,
        byteSize,
        resolution: resolution || null,
        sourceHash: doc.sourceHash ?? null,
        sourceOfTruth: "HyperFrames HTML/CSS/JS/GSAP",
        security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", sandboxedWorkspace: true },
      },
    });
    let assetSummary: JsonObject | null = null;
    if (params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId,
          clientId: row.clientId,
          campaignId: row.campaignId,
          kind: format === "gif" ? "image" : "video",
          name: `${row.name} (HyperFrames ${format.toUpperCase()})`,
          description: `Render HyperFrames do projeto ${row.id} v${row.version}`,
          tags: ["hyperframes", "motion", format, quality],
          bytes: await readFile(outputPath),
          filename,
          contentType,
          provenance: { source: "hyperframes", tool: TOOLS.hyperframesRender, studioProjectId: row.id, projectVersion: row.version, hyperframesVersion: HYPERFRAMES_VERSION, sourceHash: doc.sourceHash ?? null, format, quality, fps: fpsOut },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Fontes HyperFrames embutidas (OFL) e GSAP (Standard no-charge); ativos do cliente mantêm suas licenças." },
          metadata: { studioProjectId: row.id, width: widthOut, height: heightOut, fps: fpsOut, durationMs: durationMsOut, engine: "hyperframes" },
          status: "draft",
          approved: false,
          createdBy: job.agentId ?? null,
        });
        assetSummary = this.assetPayload(saved);
      } catch (err) {
        this.logger.warn(`Falha ao salvar render HyperFrames na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    let previewConsistency: JsonObject | null = null;
    if (checkConsistency && snapshotPath) {
      await report(95, "Comparando snapshot de prévia com o frame renderizado");
      const framePath = await this.extractVideoFrameForCompare(workDir, outputPath, midTime, `hf-render-frame-${newId().slice(0, 6)}.png`, signal);
      if (framePath) {
        const cmp = await this.compareHyperframesImages(snapshotPath, framePath);
        if (cmp) {
          previewConsistency = {
            schema: "squadia.preview-render-consistency.v1",
            timeSeconds: midTime,
            similarityPct: cmp.similarityPct,
            meanAbsDiff: cmp.meanAbsDiff,
            bands: cmp.bands,
            thresholdPct: 85,
            passed: cmp.similarityPct >= 85,
            method: "pixel comparison (256×256 raw RGB) entre snapshot Chromium e frame extraído do MP4 final",
            limitations: ["Diferenças de compressão/codec e captura podem reduzir levemente a similaridade; comparação detecta divergências grandes de preview × render."],
          };
          try {
            const snapArtifact = await this.artifacts.registerFile({
              sourcePath: snapshotPath,
              filename: sanitizeFilename(`preview-snapshot-t${midTime}s.png`, "preview.png", ".png"),
              contentType: "image/png",
              context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
              metadata: { tool: TOOLS.hyperframesRender, engine: "hyperframes", role: "preview-snapshot", projectId: row.id, timeSeconds: midTime },
            });
            const frameArtifact = await this.artifacts.registerFile({
              sourcePath: framePath,
              filename: sanitizeFilename(`render-frame-t${midTime}s.png`, "render-frame.png", ".png"),
              contentType: "image/png",
              context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
              metadata: { tool: TOOLS.hyperframesRender, engine: "hyperframes", role: "render-frame", projectId: row.id, timeSeconds: midTime },
            });
            previewConsistency = { ...previewConsistency, previewSnapshotArtifact: artifactSummary(snapArtifact), renderFrameArtifact: artifactSummary(frameArtifact) };
          } catch (err) {
            this.logger.warn(`Falha ao registrar frames de comparação: ${errorMessageOf(err)}`);
          }
        }
      }
    }
    try {
      await this.db.updateStudioProject(row.id, { status: "rendered", updatedAt: nowIso() });
    } catch { /* status update best effort */ }
    await report(99, "Render HyperFrames concluído");
    return {
      projectId: row.id,
      studioProjectId: row.id,
      projectVersion: row.version,
      engine: "hyperframes",
      format,
      quality,
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset: assetSummary,
      assetId: asString(asRecord(assetSummary).id) || null,
      width: widthOut,
      height: heightOut,
      fps: fpsOut,
      durationMs: durationMsOut,
      frames: framesOut,
      byteSize,
      filename,
      contentType,
      resolution: resolution || null,
      previewConsistency,
      materializationWarnings: materialized.warnings,
      security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", workspaceIsolated: true },
      limitations: [
        "Render local HyperFrames em Chromium headless + FFmpeg; rede restrita por padrão e telemetria desabilitada.",
        "Preview e render usam o mesmo seek determinístico; consistência medida quando checkPreviewConsistency não é false.",
      ],
    };
  }

  private async executeHyperframesExportInternal(input: {
    companyId: string;
    job: JobRow;
    workDir: string;
    row: StudioProjectRow;
    doc: HyperframesDocument;
    params: Record<string, unknown>;
    runtime: HyperframesRuntime;
    report: (p: number, l: string) => Promise<void>;
    signal?: AbortSignal;
  }): Promise<JsonObject> {
    const { companyId, job, workDir, row, doc, params, runtime, report } = input;
    assertHyperframesSecurity(doc);
    await report(15, "Coletando fontes e ativos do projeto HyperFrames");
    const assetBytes = new Map<string, Buffer>();
    const warnings: string[] = [];
    if (params.includeAssets !== false) {
      for (const asset of doc.assets) {
        if (!asset.assetId) continue;
        const assetRow = await this.db.getAsset(asset.assetId).catch(() => null);
        if (!assetRow || assetRow.companyId !== companyId) { warnings.push(`Ativo ${asset.assetId} não encontrado na biblioteca.`); continue; }
        if (assetRow.clientId && assetRow.clientId !== row.clientId) throw new CreativeError("hyperframes_cross_client_forbidden", `Ativo ${asset.assetId} pertence a outro cliente.`);
        if (assetRow.campaignId && assetRow.campaignId !== row.campaignId) throw new CreativeError("hyperframes_cross_campaign_forbidden", `Ativo ${asset.assetId} pertence a outra campanha.`);
        const bytes = await readFile(assetRow.filePath).catch(() => null);
        if (bytes) assetBytes.set(asset.assetId, bytes); else warnings.push(`Não foi possível ler o ativo ${asset.assetId}.`);
      }
    }
    const bundle = await exportHyperframesProjectBundle(doc, runtime, { projectId: row.id, title: asString(params.filename) || row.name, assetBytes });
    const outPath = path.join(workDir, sanitizeFilename(asString(params.filename) || bundle.filename, "hyperframes-editable.zip", ".zip"));
    await writeFile(outPath, bundle.bytes);
    await report(78, "Registrando ZIP editável no Artifact Manager e biblioteca");
    const artifact = await this.artifacts.registerFile({
      sourcePath: outPath,
      filename: path.basename(outPath),
      contentType: "application/zip",
      context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
      metadata: {
        tool: TOOLS.hyperframesExport,
        engine: "hyperframes",
        projectId: row.id,
        projectVersion: row.version,
        sourceHash: doc.sourceHash ?? null,
        editableProject: true,
        includedAssets: bundle.includedAssets,
        sha256: bundle.sha256,
        hyperframesVersion: HYPERFRAMES_VERSION,
      },
    });
    let assetSummary: JsonObject | null = null;
    try {
      const saved = await this.assets.save({
        companyId,
        clientId: row.clientId,
        campaignId: row.campaignId,
        kind: "editable-project",
        name: `${row.name} (projeto HyperFrames editável)`,
        description: `Fonte HTML/CSS/JS/GSAP + assets do projeto HyperFrames ${row.id} v${row.version}`,
        tags: ["hyperframes", "editable-project", "html", "gsap"],
        bytes: Buffer.from(bundle.bytes),
        filename: path.basename(outPath),
        contentType: "application/zip",
        provenance: { source: "hyperframes", tool: TOOLS.hyperframesExport, studioProjectId: row.id, projectVersion: row.version, sourceHash: doc.sourceHash ?? null, sha256: bundle.sha256 },
        license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "HyperFrames Apache-2.0; GSAP Standard no-charge; ativos do cliente mantêm suas licenças." },
        metadata: { studioProjectId: row.id, files: Object.keys(doc.files), includedAssets: bundle.includedAssets },
        status: "approved",
        approved: true,
        createdBy: job.agentId ?? null,
      });
      assetSummary = this.assetPayload(saved);
    } catch (err) {
      this.logger.warn(`Falha ao salvar projeto editável HyperFrames na biblioteca: ${errorMessageOf(err)}`);
    }
    await report(98, "Projeto editável exportado");
    return {
      projectId: row.id,
      projectVersion: row.version,
      engine: "hyperframes",
      artifact: artifactSummary(artifact),
      artifacts: [artifactSummary(artifact)],
      asset: assetSummary,
      assetId: asString(asRecord(assetSummary).id) || null,
      filename: path.basename(outPath),
      byteSize: bundle.bytes.length,
      sha256: bundle.sha256,
      includedAssets: bundle.includedAssets,
      files: Object.keys(doc.files),
      warnings: [...warnings, ...bundle.warnings],
      limitations: [
        "ZIP contém HTML/CSS/JS/GSAP + ativos + hyperframes.json/README/THIRD_PARTY_NOTICES; requer Node >= 22.19, Chrome/Chromium e FFmpeg para render local fora do SquadIA.",
        "Fonte de verdade: HTML/CSS/JS; OTIO/timeline são derivados.",
      ],
    };
  }

  private async executeHyperframesPreviewInternal(input: {
    companyId: string;
    job: JobRow;
    workDir: string;
    row: StudioProjectRow;
    doc: HyperframesDocument;
    params: Record<string, unknown>;
    runtime: HyperframesRuntime;
    report: (p: number, l: string) => Promise<void>;
    signal?: AbortSignal;
  }): Promise<JsonObject> {
    const { companyId, job, workDir, row, doc, params, runtime, report, signal } = input;
    assertHyperframesSecurity(doc);
    const at = asArray(params.at).map((t) => asNumber(t)).filter((n): n is number => n !== undefined && n >= 0);
    const snapshot = await this.executeHyperframesSnapshotInternal({
      companyId, job, workDir, row, doc, runtime, signal, report,
      params: { ...params, ...(at.length > 0 ? { at } : { frames: asNumber(params.frames) ?? 3, at: [0.35, Math.max(0.4, Math.round(doc.durationSeconds * 0.5 * 100) / 100)] }) },
    });
    const previewUrl = `/api/squadia/creative/hyperframes/projects/${row.id}/view/${companyId}/index.html`;
    return {
      projectId: row.id,
      studioProjectId: row.id,
      projectVersion: row.version,
      engine: "hyperframes",
      previewUrl,
      playerEmbed: `<hyperframes-player src="${previewUrl}" width="${doc.width}" height="${doc.height}" controls></hyperframes-player>`,
      playerScript: "/hyperframes-player.js",
      width: doc.width,
      height: doc.height,
      fps: doc.fps,
      durationSeconds: doc.durationSeconds,
      frames: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      snapshots: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      contactSheets: snapshot.contactSheets.map((s) => s.artifact),
      security: { ok: true },
      limitations: [
        "Preview embarcado usa @hyperframes/player no mesmo HTML-fonte do render; snapshots são capturados pelo mesmo motor Chromium headless.",
        "Prévia interativa na UI requer o bundle público do player servido localmente (sem CDN/rede).",
      ],
    };
  }

  // -------------------------------------------------------------------------
  // Three.js real-time 3D production layer integration (fb28)
  // -------------------------------------------------------------------------

  private async threePluginFileCandidates(relParts: string[]): Promise<string[]> {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const cwd = process.cwd();
    const candidates = [
      this.env.SQUADIA_THREE_RUNTIME_PATH && relParts[relParts.length - 1] === THREE_RUNTIME_FILE ? this.env.SQUADIA_THREE_RUNTIME_PATH : null,
      path.join(here, ...relParts),
      path.join(cwd, ...relParts),
      path.join(cwd, "packages", "plugins", "plugin-squadia-creative-engine", ...relParts),
      path.join(cwd, "paperclip", "packages", "plugins", "plugin-squadia-creative-engine", ...relParts),
      path.join(cwd, "..", "packages", "plugins", "plugin-squadia-creative-engine", ...relParts),
    ].filter((value): value is string => Boolean(value));
    const found: string[] = [];
    for (const candidate of candidates) {
      const info = await stat(candidate).catch(() => null);
      if (info?.isFile() || info?.isDirectory()) {
        const resolved = path.resolve(candidate);
        if (!found.includes(resolved)) found.push(resolved);
      }
    }
    return found;
  }

  private async ensureThreeRuntimeFiles(): Promise<{ runtimePath: string; fontsDir: string; fonts: Array<{ file: string; family: string; weight: number }> }> {
    if (!this.threeRuntimeInstall) {
      this.threeRuntimeInstall = (async () => {
        const runtimeCandidates = await this.threePluginFileCandidates(["dist", "three", THREE_RUNTIME_FILE]);
        if (runtimeCandidates.length === 0) {
          throw new CreativeError("three_runtime_missing", "Runtime local Three.js (dist/three/squadia-three-runtime.min.js) não encontrado. Rode o build do plugin SquadIA Creative Engine (pnpm --filter @paperclipai/plugin-squadia-creative-engine build).");
        }
        const fontsDirCandidates = [
          ...(await this.threePluginFileCandidates(["dist", "fonts"])),
          ...(await this.threePluginFileCandidates(["assets", "fonts"])),
        ];
        const fontsDirSource = fontsDirCandidates[0] ?? null;
        const studioThree = path.join(this.layout.studio, "three");
        const fontsDir = path.join(studioThree, "fonts");
        await mkdir(studioThree, { recursive: true });
        await mkdir(fontsDir, { recursive: true });
        const runtimeTarget = path.join(studioThree, THREE_RUNTIME_FILE);
        const runtimeBytes = await readFile(runtimeCandidates[0]!);
        const existing = await stat(runtimeTarget).catch(() => null);
        if (!existing || existing.size !== runtimeBytes.length) {
          await writeFile(runtimeTarget, runtimeBytes);
        }
        const fonts: Array<{ file: string; family: string; weight: number }> = [
          { file: "Poppins-Bold.ttf", family: "Poppins", weight: 700 },
          { file: "Poppins-SemiBold.ttf", family: "Poppins", weight: 600 },
          { file: "Poppins-Regular.ttf", family: "Poppins", weight: 400 },
        ];
        if (fontsDirSource) {
          for (const font of fonts) {
            const src = path.join(fontsDirSource, font.file);
            const bytes = await readFile(src).catch(() => null);
            if (bytes) await writeFile(path.join(fontsDir, font.file), bytes);
          }
        }
        // Local decoder assets for Draco/KTX2 (optional; uncompressed GLB is the default path).
        const decoderCandidates = await this.threePluginFileCandidates(["dist", "three"]);
        for (const sub of ["draco", "basis"]) {
          let resolvedSrc: string | null = null;
          for (const dir of decoderCandidates) {
            const candidate = path.join(dir, sub);
            if (await stat(candidate).then((s) => s.isDirectory()).catch(() => false)) { resolvedSrc = candidate; break; }
          }
          if (resolvedSrc) await cp(resolvedSrc, path.join(studioThree, sub), { recursive: true, force: true }).catch(() => undefined);
        }
        return { runtimePath: runtimeTarget, fontsDir, fonts };
      })().catch((err) => {
        this.threeRuntimeInstall = null;
        throw err;
      });
    }
    return this.threeRuntimeInstall;
  }

  private async threeFontCss(): Promise<{ inline: string; external: string }> {
    if (this.threeFontCssCache) return this.threeFontCssCache;
    const { fontsDir, fonts } = await this.ensureThreeRuntimeFiles();
    const inlineParts: string[] = [];
    const externalParts: string[] = [];
    for (const font of fonts) {
      const bytes = await readFile(path.join(fontsDir, font.file)).catch(() => null);
      if (bytes) {
        inlineParts.push(`@font-face{font-family:'${font.family}';font-weight:${font.weight};font-style:normal;src:url('data:font/ttf;base64,${bytes.toString("base64")}') format('truetype');}`);
      }
      externalParts.push(`@font-face{font-family:'${font.family}';font-weight:${font.weight};font-style:normal;src:url('assets/vendor/fonts/${font.file}') format('truetype');}`);
    }
    this.threeFontCssCache = { inline: inlineParts.join("\n"), external: externalParts.join("\n") };
    return this.threeFontCssCache;
  }

  private threePreviewUrl(projectId: string, companyId: string): string {
    return `/api/squadia/creative/three/projects/${projectId}/view/${companyId}/index.html`;
  }

  private threeEditorUrl(projectId: string): string {
    return `/studio?project=${encodeURIComponent(projectId)}&tab=3d`;
  }

  private async loadThreeProject(companyId: string, params: Record<string, unknown>): Promise<{ row: StudioProjectRow; doc: ThreeSceneDocument; studioDoc: StudioDocument; metaThree: Record<string, unknown> }> {
    const row = await this.loadStudioProject(companyId, params);
    const studioDoc = normalizeStudioDocument(row.document);
    const meta = asRecord(studioDoc.metadata);
    const metaThree = asRecord(meta.three);
    const rawScene = metaThree.scene3d;
    if (!rawScene || typeof rawScene !== "object" || asRecord(rawScene).schema !== THREE_SCENE_SCHEMA) {
      throw new CreativeError("three_project_required", `O projeto ${row.id} não é uma cena 3D Three.js (metadata.three.scene3d ausente/inválido).`);
    }
    if (row.clientId && asString(params.clientId) && row.clientId !== asString(params.clientId)) {
      throw new CreativeError("three_cross_client_forbidden", "Projeto 3D pertence a outro cliente.");
    }
    if (row.campaignId && asString(params.campaignId) && row.campaignId !== asString(params.campaignId)) {
      throw new CreativeError("three_cross_campaign_forbidden", "Projeto 3D pertence a outra campanha.");
    }
    const doc = normalizeThreeScene(rawScene, { name: row.name, width: row.width, height: row.height, fps: row.fps, durationSeconds: roundMsToSeconds(row.durationMs) });
    return { row, doc, studioDoc, metaThree };
  }

  private async threePreviewTemplate(doc: ThreeSceneDocument): Promise<string> {
    const fontCss = await this.threeFontCss();
    return buildThreeCompositionHtml(doc, {}, { fontCss: fontCss.external, assetsPlaceholder: true });
  }

  private studioDocumentWithThree(input: { doc: ThreeSceneDocument; existing?: StudioDocument | null; previewHtml: string; extraMeta?: JsonObject }): StudioDocument {
    const existing = input.existing ? normalizeStudioDocument(input.existing) : null;
    const doc = input.doc;
    const bg = doc.palette.background ?? doc.background ?? existing?.background ?? "#0B101C";
    const prevThree = existing ? asRecord(asRecord(existing.metadata).three) : {};
    const metadata: JsonObject = {
      ...(existing?.metadata ?? {}),
      three: {
        ...prevThree,
        schema: "squadia.three.project.v1",
        scene3dSchema: THREE_SCENE_SCHEMA,
        runtimeVersion: THREE_RUNTIME_VERSION,
        scene3d: doc as unknown as JsonObject,
        previewHtml: input.previewHtml,
        previewMode: "csp-strict-assets-injected-server-side",
        ...(input.extraMeta ?? {}),
      } as JsonObject,
      threeSchema: THREE_SCENE_SCHEMA,
      threeRuntimeVersion: THREE_RUNTIME_VERSION,
      videoMode: "threejs",
      engine: "threejs",
      sourceOfTruth: "squadia.3d.scene.v1 (metadata.three.scene3d) + composição HTML/CSS/GSAP derivada",
    };
    return normalizeStudioDocument({
      ...(existing ?? {}),
      name: doc.name,
      kind: "video",
      width: doc.width,
      height: doc.height,
      fps: doc.fps,
      durationMs: Math.round(doc.durationSeconds * 1000),
      background: bg,
      layers: existing?.layers ?? [],
      tracks: existing?.tracks ?? [],
      audio: existing?.audio ?? [],
      markers: existing?.markers ?? [],
      metadata,
    }, existing ? { name: doc.name, kind: "video", width: doc.width, height: doc.height, fps: doc.fps, durationMs: Math.round(doc.durationSeconds * 1000), background: bg } : { name: doc.name, kind: "video", width: doc.width, height: doc.height, fps: doc.fps, durationMs: Math.round(doc.durationSeconds * 1000), background: bg });
  }

  private async persistThreeProject(input: {
    companyId: string; existing: StudioProjectRow | null; doc: ThreeSceneDocument; studioDoc?: StudioDocument | null;
    clientId?: string | null; campaignId?: string | null; createdBy?: string | null; note?: string | null;
    snapshot?: boolean; extraMeta?: JsonObject; status?: string;
  }): Promise<{ row: StudioProjectRow; doc: ThreeSceneDocument; previewHtml: string }> {
    const doc = normalizeThreeScene(input.doc);
    assertThreeSecurity(doc);
    doc.updatedAt = nowIso();
    doc.sourceHash = hashThreeScene(doc);
    const previewHtml = await this.threePreviewTemplate(doc);
    const studioDoc = this.studioDocumentWithThree({ doc, existing: input.studioDoc ?? (input.existing ? normalizeStudioDocument(input.existing.document) : null), previewHtml, extraMeta: input.extraMeta });
    const row = await this.persistStudioProjectRow({
      companyId: input.companyId,
      existing: input.existing,
      document: studioDoc,
      name: doc.name,
      kind: "video",
      ...(input.existing ? {} : { clientId: input.clientId ?? null, campaignId: input.campaignId ?? null }),
      ...(input.status ? { status: input.status } : {}),
      createdBy: input.createdBy ?? null,
      note: input.note ?? null,
      snapshot: input.snapshot,
    });
    return { row, doc, previewHtml };
  }

  private async resolveThreeAssetRefs(
    companyId: string,
    params: Record<string, unknown>,
    scope: { clientId?: string | null; campaignId?: string | null; createdBy?: string | null },
    options: { autoBrandLogo?: boolean; brand?: BrandKit | null } = {},
  ): Promise<{ refs: ThreeAssetRef[]; warnings: string[] }> {
    const refs: ThreeAssetRef[] = [];
    const warnings: string[] = [];
    const usedPaths = new Set<string>();
    const allowedTypes = (contentType: string, filename: string): boolean => {
      const ct = contentType.toLowerCase();
      const lower = filename.toLowerCase();
      return ct.startsWith("image/") || ct === "model/gltf-binary" || ct === "model/gltf+json" || ct === "image/vnd.radiance" || ct === "application/x-hdr" || /\.(png|jpe?g|webp|svg|gif|glb|gltf|hdr)$/i.test(lower);
    };
    const addRef = async (assetId: string, roleHint?: string, explicitPath?: string, explicitFilename?: string) => {
      const row = await this.db.getAsset(assetId).catch(() => null);
      if (!row || row.companyId !== companyId) throw new CreativeError("three_asset_not_found", `Ativo ${assetId} não encontrado na biblioteca da empresa.`);
      if (row.status === "archived") throw new CreativeError("three_asset_archived", `Ativo ${assetId} está arquivado e não pode ser usado.`);
      if (row.clientId && row.clientId !== (scope.clientId ?? null)) throw new CreativeError("three_cross_client_forbidden", `Ativo ${assetId} pertence a outro cliente e não pode ser usado nesta cena 3D.`, { assetId: row.id, assetClientId: row.clientId });
      if (row.campaignId && row.campaignId !== (scope.campaignId ?? null)) throw new CreativeError("three_cross_campaign_forbidden", `Ativo ${assetId} pertence a outra campanha e não pode ser usado nesta cena 3D.`, { assetId: row.id, assetCampaignId: row.campaignId });
      if (!allowedTypes(row.contentType || "", row.filename || "")) {
        throw new CreativeError("three_asset_unsupported_type", `Ativo ${assetId} (${row.contentType || "tipo desconhecido"}) não é um recurso 3D permitido (imagem, glTF/GLB ou HDRI .hdr).`);
      }
      const ext = path.extname(row.filename || "") || (row.contentType === "model/gltf-binary" ? ".glb" : row.contentType === "model/gltf+json" ? ".gltf" : row.contentType === "image/svg+xml" ? ".svg" : row.contentType === "image/png" ? ".png" : row.contentType === "image/webp" ? ".webp" : row.contentType === "image/jpeg" ? ".jpg" : ".bin");
      const baseName = sanitizeFilename(explicitFilename || row.filename || row.name || "asset", "asset", ext);
      let rel = explicitPath && explicitPath.startsWith("assets/") && !explicitPath.includes("..") ? explicitPath : `assets/media/${slugFromFilename(baseName || "asset")}${ext}`;
      if (usedPaths.has(rel)) rel = `assets/media/${slugFromFilename(baseName || "asset")}-${row.id.slice(0, 8)}${ext}`;
      usedPaths.add(rel);
      const role = roleHint || (row.kind === "logo" ? "logo" : row.kind === "3d-model" ? "model" : row.kind === "product-photo" ? "product" : row.kind === "texture" ? "texture" : row.kind === "moodboard" || row.kind === "style" ? "reference" : row.contentType.startsWith("image/") ? "media" : undefined);
      refs.push({ assetId: row.id, path: rel, filename: row.filename || baseName, contentType: row.contentType, ...(role ? { role } : {}), sha256: row.sha256 });
    };
    for (const entry of asArray(params.assets)) {
      const a = asRecord(entry);
      const assetId = asString(a.assetId) || asString(a.id);
      if (assetId) await addRef(assetId, asString(a.role) || undefined, asString(a.path) || undefined, asString(a.filename) || undefined);
    }
    for (const id of asArray(params.referenceAssetIds)) {
      const idStr = asString(id);
      if (idStr) await addRef(idStr, "reference");
    }
    if (options.autoBrandLogo !== false && !refs.some((r) => r.role === "logo")) {
      const brand = options.brand ?? await getBrandKit(this.db, companyId).catch(() => null);
      const logos = Array.isArray(brand?.logos) ? brand!.logos : [];
      const logo = logos.find((l) => l.role === "primary") ?? logos[0];
      if (logo) {
        try {
          const bytes = await readFile(logo.filePath);
          const ext = path.extname(logo.filename || "") || (logo.contentType === "image/svg+xml" ? ".svg" : ".png");
          const saved = await this.assets.save({
            companyId,
            clientId: scope.clientId ?? null,
            campaignId: scope.campaignId ?? null,
            kind: "logo",
            name: `Logo da marca — ${brand?.name ?? "Marca"}`,
            description: "Logo do brand kit incluído automaticamente em cena 3D para preservar identidade visual.",
            tags: ["threejs", "brand-logo", "auto"],
            bytes,
            filename: logo.filename || `brand-logo${ext}`,
            contentType: logo.contentType || "image/png",
            provenance: { source: "brand-kit", brandId: brand?.id ?? null, logoRole: logo.role, tool: TOOLS.threeSceneCreate },
            license: { type: "original-work", holder: brand?.name ?? "Cliente", commercialUse: true },
            metadata: { brandId: brand?.id ?? null, logoRole: logo.role, autoResolved: true },
            status: "approved",
            approved: true,
            createdBy: scope.createdBy ?? null,
          });
          const rel = `assets/brand/${slugFromFilename(saved.filename || "logo")}${ext}`;
          if (!usedPaths.has(rel)) {
            usedPaths.add(rel);
            refs.push({ assetId: saved.id, path: rel, filename: saved.filename, contentType: saved.contentType, role: "logo", sha256: saved.sha256 });
            warnings.push("Logo do brand kit foi salvo na biblioteca como ativo aprovado para uso na cena 3D.");
          }
        } catch (err) {
          warnings.push(`Não foi possível incluir o logo do brand kit automaticamente: ${errorMessageOf(err)}`);
        }
      }
    }
    return { refs, warnings };
  }

  private async resolveThreeAssets(companyId: string, doc: ThreeSceneDocument, scope: { clientId?: string | null; campaignId?: string | null }): Promise<{
    assetsData: ThreeAssetsDataMap;
    assetBytes: Map<string, { bytes: Buffer; assetId: string; filename: string; contentType: string; filePath: string }>;
    warnings: string[];
  }> {
    const assetsData: ThreeAssetsDataMap = {};
    const assetBytes = new Map<string, { bytes: Buffer; assetId: string; filename: string; contentType: string; filePath: string }>();
    const warnings: string[] = [];
    let totalBytes = 0;
    for (const ref of doc.assets) {
      if (!ref.assetId) { warnings.push(`Ativo ${ref.path} sem assetId na biblioteca; não será embutido.`); continue; }
      const row = await this.db.getAsset(ref.assetId).catch(() => null);
      if (!row || row.companyId !== companyId) throw new CreativeError("three_asset_not_found", `Ativo ${ref.assetId} (${ref.path}) não encontrado na biblioteca da empresa.`);
      if (row.status === "archived") throw new CreativeError("three_asset_archived", `Ativo ${ref.assetId} está arquivado e não pode ser usado.`);
      if (row.clientId && row.clientId !== (scope.clientId ?? null)) throw new CreativeError("three_cross_client_forbidden", `Ativo ${ref.assetId} pertence a outro cliente e não pode ser usado nesta cena 3D.`, { assetId: row.id });
      if (row.campaignId && row.campaignId !== (scope.campaignId ?? null)) throw new CreativeError("three_cross_campaign_forbidden", `Ativo ${ref.assetId} pertence a outra campanha e não pode ser usado nesta cena 3D.`, { assetId: row.id });
      const bytes = await readFile(row.filePath).catch(() => null);
      if (!bytes) { warnings.push(`Arquivo do ativo ${ref.path} (${row.id}) não encontrado no disco.`); continue; }
      if (bytes.length > 64 * 1024 * 1024) throw new CreativeError("three_asset_too_large", `Ativo ${ref.path} excede 64 MB; reduza o modelo/textura para render local determinístico.`);
      totalBytes += bytes.length;
      if (totalBytes > 128 * 1024 * 1024) throw new CreativeError("three_assets_too_large", "Ativos da cena excedem 128 MB no total; reduza modelos/texturas.");
      let contentType = row.contentType || ref.contentType || "application/octet-stream";
      if (contentType === "application/octet-stream") {
        const lower = (row.filename || ref.path).toLowerCase();
        if (lower.endsWith(".glb")) contentType = "model/gltf-binary";
        else if (lower.endsWith(".gltf")) contentType = "model/gltf+json";
        else if (lower.endsWith(".hdr")) contentType = "image/vnd.radiance";
        else if (lower.endsWith(".png")) contentType = "image/png";
        else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) contentType = "image/jpeg";
        else if (lower.endsWith(".webp")) contentType = "image/webp";
        else if (lower.endsWith(".svg")) contentType = "image/svg+xml";
      }
      assetsData[ref.path] = { base64: bytes.toString("base64"), contentType };
      assetBytes.set(ref.path, { bytes, assetId: row.id, filename: row.filename || ref.filename || path.basename(ref.path), contentType, filePath: row.filePath });
    }
    return { assetsData, assetBytes, warnings };
  }

  private async materializeThreeComposition(
    companyId: string,
    docInput: ThreeSceneDocument,
    targetDir: string,
    scope: { clientId?: string | null; campaignId?: string | null },
    options: { inlineAssets?: boolean } = {},
  ): Promise<{
    dir: string; files: string[]; assets: string[]; warnings: string[];
    html: string; assetsData: ThreeAssetsDataMap;
    assetBytes: Map<string, { bytes: Buffer; assetId: string; filename: string; contentType: string; filePath: string }>;
  }> {
    const doc = normalizeThreeScene(docInput);
    assertThreeSecurity(doc);
    const { runtimePath, fontsDir } = await this.ensureThreeRuntimeFiles();
    const fontCss = await this.threeFontCss();
    const resolved = await this.resolveThreeAssets(companyId, doc, scope);
    const warnings = [...resolved.warnings];
    await mkdir(targetDir, { recursive: true });
    const files: string[] = [];
    const html = buildThreeCompositionHtml(doc, resolved.assetsData, { fontCss: fontCss.inline });
    await writeFile(path.join(targetDir, "index.html"), html, "utf8");
    await writeFile(path.join(targetDir, "scene3d.json"), exportThreeSceneJson(doc), "utf8");
    await writeFile(path.join(targetDir, ".hyperframesignore"), "/renders/\n/snapshots/\n.*\nassets/vendor/\n", "utf8");
    files.push("index.html", "scene3d.json");
    const vendorDir = path.join(targetDir, "assets", "vendor");
    await mkdir(path.join(vendorDir, "three"), { recursive: true });
    await writeFile(path.join(vendorDir, "three", THREE_RUNTIME_FILE), await readFile(runtimePath));
    files.push(THREE_RUNTIME_ASSET);
    // Vendor fonts (referenced only in preview template; harmless in render project).
    const vendorFonts = path.join(vendorDir, "fonts");
    await mkdir(vendorFonts, { recursive: true });
    for (const entry of await readdir(fontsDir).catch(() => [])) {
      if (/\.(ttf|otf|woff2?)$/i.test(entry)) {
        await writeFile(path.join(vendorFonts, entry), await readFile(path.join(fontsDir, entry)));
      }
    }
    const studioThree = path.dirname(runtimePath);
    for (const sub of ["draco", "basis"]) {
      const srcDir = path.join(studioThree, sub);
      if (await stat(srcDir).then((s) => s.isDirectory()).catch(() => false)) {
        await cp(srcDir, path.join(vendorDir, "three", sub), { recursive: true, force: true }).catch(() => undefined);
      }
    }
    const runtime = await this.components.resolveHyperframes().catch(() => null);
    if (runtime) {
      await copyFile(runtime.gsapPath, path.join(vendorDir, "gsap.min.js")).catch(() => undefined);
      files.push(THREE_GSAP_ASSET);
    } else {
      warnings.push("Componente HyperFrames ausente: gsap.min.js não foi copiado para o projeto; renderização requer o componente.");
    }
    const assets: string[] = [];
    for (const [rel, entry] of resolved.assetBytes) {
      const target = path.resolve(targetDir, rel);
      if (!target.startsWith(path.resolve(targetDir) + path.sep)) continue;
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, entry.bytes);
      assets.push(rel);
    }
    void options;
    return { dir: targetDir, files, assets, warnings, html, assetsData: resolved.assetsData, assetBytes: resolved.assetBytes };
  }

  private async executeThreeCreate(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const brand = await getBrandKit(this.db, companyId);
    const clientId = asString(params.clientId) || null;
    const campaignId = asString(params.campaignId) || null;
    const brief: Record<string, unknown> = { ...asRecord(params.brief) };
    if (!asString(brief.objective) && asString(params.prompt)) brief.objective = asString(params.prompt);
    const name = (asString(params.name) ?? "").trim().slice(0, 160) || asString(brief.headline) || asString(brief.product) || (asString(params.prompt) ?? "").slice(0, 80) || "Nova cena 3D";
    await report(8, "Resolvendo ativos e marca para a cena 3D");
    const assetResult = await this.resolveThreeAssetRefs(companyId, params, { clientId, campaignId, createdBy: runCtx.agentId ?? null }, { autoBrandLogo: true, brand });
    let referenceAnalysisId: string | null = null;
    let referenceGuidance: Record<string, unknown> | null = null;
    if (asString(params.referenceAnalysisId)) {
      referenceAnalysisId = asString(params.referenceAnalysisId)!;
      const analysis = await this.loadVideoAnalysisRow(companyId, referenceAnalysisId, { checkScope: { clientId, campaignId } });
      if (analysis.status !== "succeeded") throw new CreativeError("reference_analysis_not_ready", `A análise ReaVideo ${referenceAnalysisId} ainda não foi concluída (status ${analysis.status}).`);
      const guidance = buildReferenceGuidance(analysis.knowledge as unknown as ReaVideoKnowledge, asString(brief.objective) || name);
      referenceGuidance = {
        pacing: asString(guidance.pacing) ?? null,
        transitions: asArray(guidance.transitionPlan).map((e) => asString(asRecord(e).transition) || asString(asRecord(e).type) || asString(e)).filter(Boolean),
        cameraGrammar: asArray(guidance.cameraGrammar).map((v) => asString(v)).filter(Boolean),
        lightingGrammar: asArray(guidance.lightingGrammar).map((v) => asString(v)).filter(Boolean),
        styleTokens: asArray(guidance.styleTokens).map((v) => asString(v)).filter(Boolean),
        beatTemplate: asArray(guidance.beatTemplate).map((v) => asString(v)).filter(Boolean),
      };
    }
    await report(28, "Gerando cena 3D original e composição HyperFrames");
    const rawScene = params.scene && typeof params.scene === "object" ? asRecord(params.scene) : null;
    const buildInput: ThreeBuildInput = {
      name,
      prompt: asString(params.prompt) || asString(brief.objective) || "",
      brief,
      brand,
      template: asString(params.template) || undefined,
      style: asString(params.style) || undefined,
      motion: asString(params.motion) || undefined,
      kind: asString(params.kind) || undefined,
      width: asNumber(params.width),
      height: asNumber(params.height),
      fps: asNumber(params.fps),
      durationSeconds: asNumber(params.durationSeconds),
      seed: asNumber(params.seed),
      palette: asRecord(params.palette),
      assets: assetResult.refs,
      data: params.data,
      overlay: params.overlay,
      scene: rawScene,
      referenceAnalysisId,
      referenceGuidance,
    };
    let doc = buildThreeScene(buildInput);
    const lightingPreset = asString(params.lightingPreset);
    if (lightingPreset && THREE_LIGHTING_PRESETS.includes(lightingPreset as never)) {
      doc.lights = buildThreeLightingPreset(lightingPreset, doc.palette, doc.camera.target);
      doc.animations = doc.animations.filter((a) => a.targetType !== "light");
    }
    const effectsPreset = asString(params.effectsPreset);
    if (effectsPreset && THREE_EFFECT_PRESETS.includes(effectsPreset as never)) {
      doc.effects = buildThreeEffectsPreset(effectsPreset);
      doc.animations = doc.animations.filter((a) => a.targetType !== "effect");
    }
    doc = normalizeThreeScene(doc);
    assertThreeSecurity(doc);
    const security = scanThreeSecurity(doc);
    const persisted = await this.persistThreeProject({
      companyId, existing: null, doc,
      clientId, campaignId, createdBy: runCtx.agentId ?? null, note: "three:create",
      extraMeta: { lastAction: "create", template: doc.template, seed: doc.seed, ...(referenceAnalysisId ? { referenceAnalysisId } : {}) },
    });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Projeto 3D versionado no Creative Studio");
    return {
      projectId: persisted.row.id,
      studioProjectId: persisted.row.id,
      name: persisted.doc.name,
      version: persisted.row.version,
      engine: "threejs",
      schema: THREE_SCENE_SCHEMA,
      runtime: { library: "three", version: THREE_RUNTIME_VERSION, webgl: "webgl2", local: true, cdn: false, runtimeUrl: `/api/squadia/creative/three/runtime/${THREE_RUNTIME_FILE}` },
      template: persisted.doc.template,
      width: persisted.doc.width,
      height: persisted.doc.height,
      fps: persisted.doc.fps,
      durationSeconds: persisted.doc.durationSeconds,
      seed: persisted.doc.seed,
      palette: persisted.doc.palette,
      sourceHash: persisted.doc.sourceHash,
      summary,
      counts: summary.counts,
      assets: persisted.doc.assets,
      previewUrl: this.threePreviewUrl(persisted.row.id, companyId),
      editorUrl: this.threeEditorUrl(persisted.row.id),
      viewer: {
        mode: "three-runtime-viewport",
        documentUrl: `/api/squadia/creative/three/projects/${persisted.row.id}/document?companyId=${encodeURIComponent(companyId)}`,
        runtimeUrl: "/three/squadia-three-runtime.min.js",
        previewUrl: this.threePreviewUrl(persisted.row.id, companyId),
      },
      hyperframes: {
        compatible: true,
        mode: "HTML/CSS/GSAP + canvas Three.js sincronizado por seek determinístico",
        renderPipeline: "HyperFrames CLI (Chromium headless WebGL2) + FFmpeg",
        requiresComponent: "hyperframes",
      },
      security: security as unknown as JsonObject,
      warnings: assetResult.warnings,
      ...(referenceAnalysisId ? { referenceAnalysisId, referenceGuidance: referenceGuidance as unknown as JsonObject } : {}),
      nextSteps: [
        "Edite incrementalmente com creative_3d_scene_edit, creative_3d_material_apply, creative_3d_lighting_setup, creative_3d_camera_animate, creative_3d_environment_setup ou creative_3d_effects_apply.",
        "Pré-visualize com creative_3d_scene_preview; valide com creative_3d_scene_validate; renderize vídeo/still com creative_3d_scene_render.",
      ],
      limitations: [
        "Three.js é uma camada opcional de produção 3D em tempo real; o orquestrador escolhe Three.js, Blender ou Studio conforme objetivo/qualidade/interatividade.",
        "Preview e render usam WebGL2 local sem CDN; fontes/ativos são embutidos localmente e o HTML final é autocontido.",
        "Render de vídeo/still requer o componente HyperFrames instalado (Chromium headless/FFmpeg); o viewport interativo da UI usa o runtime Three.js local.",
        ...(referenceAnalysisId ? [`Referência ReaVideo ${referenceAnalysisId} usada apenas como técnica (ritmo/câmera/luz); conteúdo e ativos são originais.`] : []),
      ],
    };
  }

  private async executeThreeEdit(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(12, "Planejando edição incremental da cena 3D");
    let ops = asArray(params.operations).map((entry) => asRecord(entry)).filter((entry) => asString(entry.type));
    const instruction = asString(params.instruction);
    if (instruction) ops = [...ops, ...parseThreeInstruction(instruction, doc)];
    if (ops.length === 0) {
      throw new CreativeError("three_edit_noop", "Nenhuma operação de edição reconhecida. Use operations estruturadas (set_material, apply_lighting_preset, set_environment, animate_camera, set_effects, add_object, update_object, remove_object, add_animation, set_overlay...) ou uma instrução como 'deixe o produto dourado e metálico', 'iluminação cinematográfica', 'fundo #102030', 'gire 360 graus', 'título \"...\"'.");
    }
    const applied = applyThreeEdits(doc, ops);
    const nextDoc = normalizeThreeScene(applied.doc);
    assertThreeSecurity(nextDoc);
    await report(62, "Persistindo nova versão da cena 3D");
    const persisted = await this.persistThreeProject({
      companyId, existing: row, doc: nextDoc,
      note: `three:edit:${ops.map((o) => asString(o.type)).filter(Boolean).join(",").slice(0, 120)}`,
      extraMeta: { lastAction: "edit", lastChanged: applied.changed as unknown as JsonObject[] },
    });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Edição incremental versionada");
    return {
      projectId: row.id,
      studioProjectId: row.id,
      version: persisted.row.version,
      engine: "threejs",
      schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash,
      changed: applied.changed as unknown as JsonObject[],
      preserved: applied.preserved as unknown as JsonObject,
      operationCount: ops.length,
      operations: ops.map((o) => ({ type: asString(o.type) || null, target: asString(o.target) || asString(o.id) || asString(o.materialId) || asString(o.objectId) || null })) as unknown as JsonObject[],
      warnings: applied.warnings,
      summary,
      counts: summary.counts,
      previewUrl: this.threePreviewUrl(row.id, companyId),
      editorUrl: this.threeEditorUrl(row.id),
      limitations: [
        "Edição incremental aplicada somente aos alvos das operações; objetos/materiais/luzes/efeitos/animações não envolvidos permanecem preservados.",
        "Versões anteriores podem ser restauradas pelo histórico do Creative Studio (rollback de versão).",
      ],
    };
  }

  private async executeThreeMaterialApply(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(15, "Aplicando material");
    const patch: Record<string, unknown> = { ...(params.material && typeof params.material === "object" ? asRecord(params.material) : {}) };
    const directKeys = ["type", "color", "metalness", "roughness", "emissive", "emissiveIntensity", "transmission", "thickness", "ior", "clearcoat", "clearcoatRoughness", "sheen", "sheenColor", "iridescence", "opacity", "transparent", "flatShading", "wireframe", "side", "envMapIntensity", "toneMapped", "map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap", "label", "vertexShader", "fragmentShader", "uniforms"];
    for (const key of directKeys) if (params[key] !== undefined && patch[key] === undefined) patch[key] = params[key];
    const explicitMaterialId = asString(params.materialId) || (asString(patch.id) && !asString(params.objectId) ? asString(patch.id) : "") || "";
    const patchMat = asString(patch.id) ? Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "id")) : patch;
    const objectId = asString(params.objectId) || asString(params.target) || "";
    if (Object.keys(patchMat).length === 0 && !explicitMaterialId) throw new CreativeError("three_material_noop", "Informe materialId/objectId e propriedades do material (color, metalness, roughness, emissive, transmission, clearcoat, label, ...).");
    const op: Record<string, unknown> = { type: "set_material", material: patchMat };
    if (explicitMaterialId) op.materialId = explicitMaterialId;
    if (objectId) op.objectId = objectId;
    const applied = applyThreeEdits(doc, [op]);
    const nextDoc = normalizeThreeScene(applied.doc);
    assertThreeSecurity(nextDoc);
    const targetId = explicitMaterialId || (objectId ? (nextDoc.objects.find((o) => o.id === objectId)?.materialId ?? "") : "");
    const persisted = await this.persistThreeProject({ companyId, existing: row, doc: nextDoc, note: `three:material:${targetId}`.slice(0, 120), extraMeta: { lastAction: "material", lastChanged: applied.changed as unknown as JsonObject[] } });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Material aplicado");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash, appliedMaterialId: targetId || null, objectId: objectId || null,
      material: targetId && persisted.doc.materials[targetId] ? persisted.doc.materials[targetId] as unknown as JsonObject : null,
      changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject, warnings: applied.warnings,
      summary, counts: summary.counts, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      limitations: ["Alterações de material são incrementais; se o material era compartilhado por vários objetos, um clone foi criado apenas para o objeto alvo."],
    };
  }

  private async executeThreeEnvironmentSetup(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(20, "Configurando ambiente da cena 3D");
    const ops: Record<string, unknown>[] = [];
    let hdriRef: ThreeAssetRef | null = null;
    if (asString(params.assetId)) {
      const resolved = await this.resolveThreeAssetRefs(companyId, { assets: [{ assetId: params.assetId, role: "hdri", path: asString(params.assetPath) || undefined }] }, { clientId: row.clientId, campaignId: row.campaignId, createdBy: runCtx.agentId ?? null }, { autoBrandLogo: false });
      hdriRef = resolved.refs[0] ?? null;
      if (hdriRef) {
        ops.push({ type: "add_asset", asset: hdriRef as unknown as Record<string, unknown> });
      }
    }
    const envPatch: Record<string, unknown> = params.environment && typeof params.environment === "object" ? { ...asRecord(params.environment) } : {};
    for (const key of ["type", "background", "skyColor", "groundColor", "intensity", "fog"]) {
      if (params[key] !== undefined && envPatch[key] === undefined) envPatch[key] = params[key];
    }
    if (hdriRef) { envPatch.asset = hdriRef.path; if (envPatch.type === undefined && !asString(params.preset)) envPatch.type = "hdri"; }
    if (asString(params.preset)) {
      ops.push({ type: "set_environment", preset: asString(params.preset), ...(Object.keys(envPatch).length > 0 ? { environment: envPatch } : {}) });
    } else if (Object.keys(envPatch).length > 0) {
      ops.push({ type: "set_environment", environment: envPatch });
    } else {
      throw new CreativeError("three_environment_noop", "Informe preset (studio/dark/light/neon/gradient/hdri), environment {type, background, ...} ou assetId de HDRI local.");
    }
    const applied = applyThreeEdits(doc, ops);
    const nextDoc = normalizeThreeScene(applied.doc);
    assertThreeSecurity(nextDoc);
    const persisted = await this.persistThreeProject({ companyId, existing: row, doc: nextDoc, note: "three:environment", extraMeta: { lastAction: "environment", lastChanged: applied.changed as unknown as JsonObject[] } });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Ambiente configurado");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash, environment: persisted.doc.environment as unknown as JsonObject,
      changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject, warnings: applied.warnings,
      summary, counts: summary.counts, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      limitations: ["HDRI deve ser um ativo local da biblioteca (.hdr equirretangular); sem CDNs. Sem HDRI, o ambiente usa gradiente local + RoomEnvironment/PMREM para reflexos PBR."],
    };
  }

  private async executeThreeLightingSetup(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(20, "Configurando iluminação física");
    let ops: Record<string, unknown>[];
    const presetRaw = asString(params.preset);
    const lightsInput = asArray(params.lights);
    if (lightsInput.length > 0) {
      ops = [{ type: "set_lights", lights: lightsInput }];
    } else {
      const preset = presetRaw && THREE_LIGHTING_PRESETS.includes(presetRaw as never) ? presetRaw : presetRaw ? null : "studio";
      if (!preset) throw new CreativeError("three_lighting_preset_invalid", `Preset de iluminação desconhecido: ${presetRaw}. Use ${THREE_LIGHTING_PRESETS.join(", ")}.`);
      const targetRaw = asArray(params.target);
      const targetArr = targetRaw.length >= 3 ? [asNumber(targetRaw[0]) ?? 0, asNumber(targetRaw[1]) ?? 1.4, asNumber(targetRaw[2]) ?? 0] as [number, number, number] : doc.camera.target;
      const lights = buildThreeLightingPreset(preset, doc.palette, targetArr);
      ops = [{ type: "set_lights", lights }];
    }
    const applied = applyThreeEdits(doc, ops);
    const nextDoc = normalizeThreeScene(applied.doc);
    assertThreeSecurity(nextDoc);
    const persisted = await this.persistThreeProject({ companyId, existing: row, doc: nextDoc, note: `three:lighting:${presetRaw || "custom"}`, extraMeta: { lastAction: "lighting", preset: presetRaw || null, lastChanged: applied.changed as unknown as JsonObject[] } });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Iluminação configurada");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash, preset: lightsInput.length > 0 ? null : (presetRaw || "studio"),
      lights: persisted.doc.lights as unknown as JsonObject[], changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject, warnings: applied.warnings,
      summary, counts: summary.counts, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      limitations: ["Sombras físicas PCF habilitadas por luz (mapSize até 4096); iluminação PBR usa também o environment/IBL local."],
    };
  }

  private async executeThreeCameraAnimate(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(20, "Animando câmera");
    const op: Record<string, unknown> = { type: "animate_camera" };
    if (Array.isArray(params.from)) op.from = params.from;
    if (Array.isArray(params.to)) op.to = params.to;
    if (Array.isArray(params.fromTarget)) op.fromTarget = params.fromTarget;
    if (Array.isArray(params.toTarget)) op.toTarget = params.toTarget;
    if (params.fov !== undefined) op.fov = params.fov;
    if (params.fromFov !== undefined) op.fromFov = params.fromFov;
    if (params.duration !== undefined) op.duration = params.duration;
    if (params.durationSeconds !== undefined) op.duration = params.durationSeconds;
    if (asString(params.easing)) op.easing = asString(params.easing);
    if (op.from === undefined && op.to === undefined && op.fromTarget === undefined && op.toTarget === undefined && op.fov === undefined) {
      throw new CreativeError("three_camera_noop", "Informe from/to (posição), fromTarget/toTarget (alvo), fov/fromFov, duration e easing para animar a câmera.");
    }
    const applied = applyThreeEdits(doc, [op]);
    const nextDoc = normalizeThreeScene(applied.doc);
    const persisted = await this.persistThreeProject({ companyId, existing: row, doc: nextDoc, note: "three:camera", extraMeta: { lastAction: "camera", lastChanged: applied.changed as unknown as JsonObject[] } });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Câmera animada");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash, camera: persisted.doc.camera as unknown as JsonObject,
      cameraAnimations: persisted.doc.animations.filter((a) => a.targetType === "camera") as unknown as JsonObject[],
      changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject, warnings: applied.warnings,
      summary, counts: summary.counts, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      limitations: ["Animações de câmera são keyframes determinísticos (posição/alvo/fov) avaliados por seek; não usam relógio real."],
    };
  }

  private async executeThreeEffectsApply(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadThreeProject(companyId, params);
    await report(20, "Aplicando pós-processamento");
    let ops: Record<string, unknown>[];
    const effectsInput = asArray(params.effects);
    const presetRaw = asString(params.preset);
    if (effectsInput.length > 0) {
      ops = [{ type: "set_effects", effects: effectsInput }];
    } else {
      const preset = presetRaw && THREE_EFFECT_PRESETS.includes(presetRaw as never) ? presetRaw : presetRaw ? null : "product";
      if (!preset) throw new CreativeError("three_effects_preset_invalid", `Preset de efeitos desconhecido: ${presetRaw}. Use ${THREE_EFFECT_PRESETS.join(", ")}.`);
      ops = [{ type: "set_effects", effects: buildThreeEffectsPreset(preset) }];
    }
    const applied = applyThreeEdits(doc, ops);
    const nextDoc = normalizeThreeScene(applied.doc);
    const persisted = await this.persistThreeProject({ companyId, existing: row, doc: nextDoc, note: `three:effects:${presetRaw || "custom"}`, extraMeta: { lastAction: "effects", preset: presetRaw || null, lastChanged: applied.changed as unknown as JsonObject[] } });
    const summary = summarizeThreeScene(persisted.doc);
    await report(96, "Efeitos aplicados");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: persisted.doc.sourceHash, preset: effectsInput.length > 0 ? null : (presetRaw || "product"),
      effects: persisted.doc.effects as unknown as JsonObject[], changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject, warnings: applied.warnings,
      summary, counts: summary.counts, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      limitations: ["Pós-processamento real via EffectComposer (bloom UnrealBloomPass, DOF BokehPass, shaders de vinheta/grão/aberração/grade) em WebGL2; determinístico por tempo."],
    };
  }

  private async executeThreeModelImport(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `three-import-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    await report(10, "Lendo modelo 3D importado");
    const assetId = asString(params.assetId);
    let bytes: Buffer;
    let filename: string;
    let contentType: string;
    let assetRef: ThreeAssetRef;
    let existingAssetId: string | null = null;
    if (assetId) {
      const row = await this.db.getAsset(assetId).catch(() => null);
      if (!row || row.companyId !== companyId) throw new CreativeError("three_asset_not_found", `Ativo ${assetId} não encontrado na biblioteca da empresa.`);
      if (row.status === "archived") throw new CreativeError("three_asset_archived", `Ativo ${assetId} está arquivado.`);
      bytes = await readFile(row.filePath).catch(() => { throw new CreativeError("three_asset_file_missing", `Arquivo do ativo ${assetId} não encontrado no disco.`); });
      filename = row.filename || path.basename(row.filePath) || "model.glb";
      contentType = row.contentType || "application/octet-stream";
      existingAssetId = row.id;
      const scopeProject = asString(params.projectId) ? await this.loadThreeProject(companyId, params).catch(() => null) : null;
      const clientScope = scopeProject?.row.clientId ?? (asString(params.clientId) || null);
      const campaignScope = scopeProject?.row.campaignId ?? (asString(params.campaignId) || null);
      if (row.clientId && row.clientId !== clientScope) throw new CreativeError("three_cross_client_forbidden", `Ativo ${assetId} pertence a outro cliente e não pode ser usado nesta cena 3D.`);
      if (row.campaignId && row.campaignId !== campaignScope) throw new CreativeError("three_cross_campaign_forbidden", `Ativo ${assetId} pertence a outra campanha e não pode ser usado nesta cena 3D.`);
      assetRef = { assetId: row.id, path: "", filename, contentType, role: "model", sha256: row.sha256 };
    } else {
      const source = pickSourceInput(params.source);
      if (!source) throw new CreativeError("three_model_source_required", "Informe assetId de um ativo .glb/.gltf da biblioteca ou source {dataBase64|attachmentId|artifactId, filename}.");
      const resolved = await this.resolveSourceFor(companyId, workDir)(source);
      bytes = resolved.bytes ?? await readFile(resolved.filePath);
      filename = sanitizeFilename(asString(params.filename) || resolved.filename || "model.glb", "model", ".glb");
      contentType = resolved.contentType || "application/octet-stream";
      assetRef = { path: "", filename, contentType, role: "model" };
    }
    if (bytes.length < 12) throw new CreativeError("three_model_invalid", "Arquivo de modelo muito pequeno para ser glTF/GLB.");
    if (bytes.length > 100 * 1024 * 1024) throw new CreativeError("three_model_too_large", "Modelo excede 100 MB; reduza malhas/texturas antes de importar.");
    const metadata = parseThreeModelMetadata(bytes, filename);
    const normalizedFilename = metadata.container === "glb" ? `${path.basename(filename, path.extname(filename)) || "model"}.glb` : `${path.basename(filename, path.extname(filename)) || "model"}.gltf`;
    const finalContentType = metadata.container === "glb" ? "model/gltf-binary" : "model/gltf+json";
    if (!assetRef.assetId) {
      const saved = await this.assets.save({
        companyId,
        clientId: asString(params.clientId) || null,
        campaignId: asString(params.campaignId) || null,
        kind: "3d-model",
        name: asString(params.name) || `Modelo 3D — ${normalizedFilename}`,
        description: `Modelo glTF/GLB importado (${metadata.meshes} malhas, ${metadata.materials} materiais, ${metadata.animations} animações) — ${metadata.generator || "origem não informada"}.`,
        tags: ["threejs", "gltf", "glb", "3d-model", metadata.container],
        bytes,
        filename: normalizedFilename,
        contentType: finalContentType,
        provenance: { source: "import", originalFilename: normalizedFilename, container: metadata.container, generator: metadata.generator, tool: TOOLS.threeModelImport, extensionsUsed: metadata.extensionsUsed },
        license: { type: "third-party-or-original", holder: "Cliente/Fornecedor", commercialUse: true, restrictions: "Modelo importado mantém a licença de origem; confirme direitos antes de uso comercial." },
        metadata: { gltf: metadata as unknown as Record<string, unknown>, importedBy: TOOLS.threeModelImport },
        status: "draft",
        approved: false,
        createdBy: runCtx.agentId ?? null,
      });
      assetRef.assetId = saved.id;
      assetRef.sha256 = saved.sha256;
      assetRef.contentType = finalContentType;
      assetRef.filename = normalizedFilename;
    } else {
      assetRef.contentType = finalContentType;
      assetRef.filename = normalizedFilename;
    }
    const slugBase = slugFromFilename(normalizedFilename || "model");
    assetRef.path = `assets/models/${slugBase}${metadata.container === "glb" ? ".glb" : ".gltf"}`;
    await report(45, "Modelo validado; integrando à cena Three.js");
    const modelName = asString(params.objectName) || asString(params.name) || path.basename(normalizedFilename, path.extname(normalizedFilename));
    const objectPosition = Array.isArray(params.position) ? asVec3Safe(params.position, [0, 1.3, 0]) : [0, 1.3, 0] as [number, number, number];
    const objectRotation = Array.isArray(params.rotation) ? asVec3Safe(params.rotation, [0, 0, 0]) : [0, 0, 0] as [number, number, number];
    const objectScale = asNumber(params.scale) ?? 1;
    const materialOverride = asString(params.materialOverride) || undefined;
    let row: StudioProjectRow;
    let doc: ThreeSceneDocument;
    let created = false;
    let warnings: string[] = [...metadata.warnings];
    if (asString(params.projectId)) {
      const loaded = await this.loadThreeProject(companyId, params);
      row = loaded.row;
      doc = loaded.doc;
      if (materialOverride && !doc.materials[materialOverride]) warnings.push(`materialOverride ${materialOverride} não existe na cena; ignorado.`);
      const objectId = asString(params.modelId) || `model-${slugBase}-${doc.objects.length + 1}`;
      const applied = applyThreeEdits(doc, [
        { type: "add_asset", asset: assetRef as unknown as Record<string, unknown> },
        { type: "add_object", object: { id: objectId, name: modelName, type: "model", src: assetRef.path, position: objectPosition, rotation: objectRotation, scale: objectScale, ...(materialOverride && doc.materials[materialOverride] ? { materialOverride } : {}) } },
      ]);
      doc = normalizeThreeScene(applied.doc);
      assertThreeSecurity(doc);
      warnings = [...warnings, ...applied.warnings];
      const persisted = await this.persistThreeProject({ companyId, existing: row, doc, note: `three:model-import:${metadata.container}`, extraMeta: { lastAction: "model-import", lastModelImport: { assetId: assetRef.assetId, filename: normalizedFilename, container: metadata.container } as JsonObject } });
      row = persisted.row;
      doc = persisted.doc;
      void applied;
    } else {
      created = true;
      const brand = await getBrandKit(this.db, companyId).catch(() => null);
      const clientId = asString(params.clientId) || null;
      const campaignId = asString(params.campaignId) || null;
      const base = buildThreeScene({
        name: asString(params.name) || `Modelo 3D — ${path.basename(normalizedFilename, path.extname(normalizedFilename))}`,
        prompt: `modelo 3D importado ${normalizedFilename}`,
        brief: { product: modelName, headline: modelName },
        brand, template: "product", width: asNumber(params.width) ?? 1920, height: asNumber(params.height) ?? 1080, fps: 30,
        durationSeconds: asNumber(params.durationSeconds) ?? 6, seed: 2027, assets: [assetRef], palette: asRecord(params.palette),
      });
      const keepIds = new Set(["floor", "pedestal", "pedestal-ring", "halo", "dust"]);
      const objects = base.objects.filter((o) => keepIds.has(o.id));
      objects.push({ id: asString(params.modelId) || `model-${slugBase}`, name: modelName, type: "model", src: assetRef.path, position: objectPosition, rotation: objectRotation, scale: objectScale, ...(materialOverride && base.materials[materialOverride] ? { materialOverride } : materialOverride ? (() => { warnings.push(`materialOverride ${materialOverride} não existe na cena; ignorado.`); return {}; })() : {}) });
      base.template = "custom";
      base.objects = objects;
      base.animations = base.animations.filter((a) => a.targetType === "object" && a.targetId === "dust" && a.property === "rotation");
      const modelObjectId = objects[objects.length - 1]!.id;
      base.animations.push(
        { id: "camera-model-push", targetType: "camera", targetId: "camera", property: "position", keyframes: [kf(0, [4.9, 2.7, 6.9], "easeOut"), kf(base.durationSeconds, [4.1, 2.3, 5.7], "easeInOut")] },
        { id: "camera-model-target", targetType: "camera", targetId: "camera", property: "target", keyframes: [kf(0, [0, 1.35, 0], "easeInOut"), kf(base.durationSeconds, [0, 1.4, 0], "easeInOut")] },
      );
      if (params.spin !== false) base.animations.push({ id: "model-turn", targetType: "object", targetId: modelObjectId, property: "rotation", keyframes: [kf(0, objectRotation, "easeInOut"), kf(base.durationSeconds * 0.5, [objectRotation[0], round2(objectRotation[1] + 180), objectRotation[2]], "linear"), kf(base.durationSeconds, [objectRotation[0], round2(objectRotation[1] + 360), objectRotation[2]], "linear")] });
      base.camera = { fov: 34, position: [4.9, 2.7, 6.9], target: [0, 1.35, 0], near: 0.05, far: 220 };
      base.lights = buildThreeLightingPreset("product", base.palette, [0, 1.3, 0]);
      base.effects = buildThreeEffectsPreset("product");
      base.overlay = [];
      base.provenance = { ...base.provenance, generator: "squadia-three-model-import", template: "custom", modelImport: { assetId: assetRef.assetId, filename: normalizedFilename, container: metadata.container, metadata: metadata as unknown as JsonObject } };
      doc = normalizeThreeScene(base);
      assertThreeSecurity(doc);
      const persisted = await this.persistThreeProject({ companyId, existing: null, doc, clientId, campaignId, createdBy: runCtx.agentId ?? null, note: `three:model-import:${metadata.container}`, extraMeta: { lastAction: "model-import", lastModelImport: { assetId: assetRef.assetId, filename: normalizedFilename, container: metadata.container } as JsonObject } });
      row = persisted.row;
      doc = persisted.doc;
    }
    const summary = summarizeThreeScene(doc);
    await report(96, "Modelo importado");
    const modelObject = doc.objects.find((o) => o.type === "model" && o.src === assetRef.path);
    return {
      projectId: row.id, studioProjectId: row.id, version: row.version, created, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      sourceHash: doc.sourceHash, previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      model: {
        assetId: assetRef.assetId, assetPath: assetRef.path, filename: normalizedFilename, contentType: finalContentType, byteSize: bytes.length,
        sha256: assetRef.sha256 ?? sha256Hex(bytes), objectId: modelObject?.id ?? null, materialOverride: materialOverride || null,
        metadata: metadata as unknown as JsonObject,
      },
      summary, counts: summary.counts, warnings,
      limitations: [
        ...THREE_INTEROP_LIMITATIONS,
        ...(existingAssetId ? ["Modelo reaproveitado da biblioteca (assetId existente); nenhum novo ativo foi criado."] : ["Modelo salvo na biblioteca como ativo 3d-model com proveniência e SHA-256."]),
        "Animações internas de clipes glTF não são reproduzidas automaticamente pelo runtime determinístico; anime o objeto com creative_3d_scene_edit/add_animation.",
      ],
    };
  }

  private threeJobWorkDir(job: JobRow): string {
    const dir = job.workDir || path.join(this.layout.tmp, `three-${job.id}`);
    return dir;
  }

  private async loadRuntimePuppeteer(runtime: HyperframesRuntime): Promise<{ launch: (options: Record<string, unknown>) => Promise<Record<string, any>> }> {
    const entry = path.join(runtime.installPath, "node_modules", "puppeteer-core", "lib", "puppeteer", "puppeteer-core.js");
    const mod = await import(pathToFileURL(entry).href) as Record<string, unknown>;
    const puppeteer = (mod.default ?? mod) as { launch: (options: Record<string, unknown>) => Promise<Record<string, any>> };
    if (!puppeteer || typeof puppeteer.launch !== "function") {
      throw new CreativeError("three_benchmark_unavailable", "puppeteer-core do componente HyperFrames não está disponível para benchmark/export GLB.");
    }
    return puppeteer;
  }

  private async withThreeBrowser<T>(runtime: HyperframesRuntime, viewport: { width: number; height: number }, fn: (page: Record<string, any>) => Promise<T>): Promise<T> {
    const puppeteer = await this.loadRuntimePuppeteer(runtime);
    const browser = await puppeteer.launch({
      executablePath: runtime.chromePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--allow-file-access-from-files", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-background-timer-throttling"],
    });
    try {
      const page = await browser.newPage({ viewport: { width: Math.max(64, Math.min(7680, viewport.width)), height: Math.max(64, Math.min(7680, viewport.height)), deviceScaleFactor: 1 } });
      return await fn(page);
    } finally {
      await browser.close().catch(() => undefined);
    }
  }

  private async collectThreeBenchmark(projectDir: string, runtime: HyperframesRuntime, doc: ThreeSceneDocument, extra: { renderMs?: number | null; jobTimeoutMs?: number | null } = {}): Promise<JsonObject> {
    const memBefore = process.memoryUsage();
    const cpuBefore = process.cpuUsage();
    const startedAt = Date.now();
    const result = await this.withThreeBrowser(runtime, { width: doc.width, height: doc.height }, async (page) => {
      const fileUrl = pathToFileURL(path.join(projectDir, "index.html")).href;
      await page.goto(fileUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await page.waitForFunction("window.__squadia_three_ready === true || Boolean(window.__squadia_three_error)", { timeout: 180_000, polling: 250 });
      const metrics = await page.metrics().catch(() => null);
      const evalResult = await page.evaluate(async (durationSeconds: number) => {
        const controller = (window as unknown as { __squadia_three_controller?: any }).__squadia_three_controller;
        const error = (window as unknown as { __squadia_three_error?: string }).__squadia_three_error || null;
        const stats = (window as unknown as { __squadia_three_stats?: Record<string, unknown> }).__squadia_three_stats || null;
        const warnings = (window as unknown as { __squadia_three_warnings?: string[] }).__squadia_three_warnings || [];
        if (!controller) return { error, stats, warnings, frameTimesMs: [], renderer: null };
        const gl = controller.renderer.getContext();
        const frames = 12;
        const times: number[] = [];
        for (let i = 0; i < frames; i += 1) {
          const t = durationSeconds * ((i + 0.5) / frames);
          const t0 = performance.now();
          controller.seek(t);
          gl.finish();
          times.push(Math.round((performance.now() - t0) * 1000) / 1000);
        }
        const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number } }).memory;
        return {
          error, stats, warnings, frameTimesMs: times,
          renderer: gl.getParameter(gl.RENDERER),
          heapUsedBytes: perfMem?.usedJSHeapSize ?? null,
          heapTotalBytes: perfMem?.totalJSHeapSize ?? null,
          hardwareConcurrency: navigator.hardwareConcurrency ?? null,
          webgpuAvailable: Boolean((navigator as unknown as { gpu?: unknown }).gpu),
        };
      }, doc.durationSeconds);
      return { evalResult, metrics };
    });
    const cpuAfter = process.cpuUsage(cpuBefore);
    const memAfter = process.memoryUsage();
    const frameTimes = (result.evalResult.frameTimesMs as number[] | undefined) ?? [];
    const sorted = [...frameTimes].sort((a, b) => a - b);
    const avg = frameTimes.length > 0 ? frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length : null;
    const stats = (result.evalResult.stats ?? null) as Record<string, unknown> | null;
    return {
      schema: "squadia.three.benchmark.v1",
      capturedAt: nowIso(),
      engine: "threejs",
      threeVersion: THREE_RUNTIME_VERSION,
      project: { width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: doc.durationSeconds, objects: stats?.meshes ?? null, triangles: stats?.triangles ?? null, textures: stats?.textures ?? null, programs: stats?.programs ?? null, drawCalls: stats?.renderCalls ?? null },
      gpu: { renderer: result.evalResult.renderer ?? stats?.gpu ?? null, webglVersion: stats?.webglVersion ?? null, glslVersion: stats?.glslVersion ?? null, webgpuAvailable: result.evalResult.webgpuAvailable ?? stats?.webgpuAvailable ?? null },
      frameTiming: {
        framesMeasured: frameTimes.length, avgFrameMs: avg !== null ? Math.round(avg * 100) / 100 : null,
        minFrameMs: sorted.length > 0 ? sorted[0] : null, maxFrameMs: sorted.length > 0 ? sorted[sorted.length - 1] : null,
        p95FrameMs: sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null,
        effectiveFps: avg && avg > 0 ? Math.round((1000 / avg) * 10) / 10 : null,
        method: "12 seeks determinísticos com gl.finish() em Chromium headless (inclui upload/compilacão de shaders no primeiro frame)",
      },
      memory: {
        jsHeapUsedBytes: result.evalResult.heapUsedBytes ?? (result.metrics as Record<string, unknown> | null)?.JSHeapUsedSize ?? null,
        jsHeapTotalBytes: result.evalResult.heapTotalBytes ?? (result.metrics as Record<string, unknown> | null)?.JSHeapTotalSize ?? null,
        processRssBeforeBytes: memBefore.rss, processRssAfterBytes: memAfter.rss,
        processHeapUsedBeforeBytes: memBefore.heapUsed, processHeapUsedAfterBytes: memAfter.heapUsed,
        browserProcessRssDeltaBytes: null,
      },
      cpu: {
        cores: os.cpus().length, model: os.cpus()[0]?.model ?? null,
        processUserMs: Math.round(cpuAfter.user / 1000), processSystemMs: Math.round(cpuAfter.system / 1000),
        loadAvg1: Math.round(os.loadavg()[0]! * 100) / 100,
      },
      render: {
        wallMs: Date.now() - startedAt,
        cliRenderMs: extra.renderMs ?? null,
        jobTimeoutMs: extra.jobTimeoutMs ?? null,
      },
      runtimeWarnings: (result.evalResult.warnings as string[] | undefined) ?? [],
      runtimeError: result.evalResult.error ?? null,
      limitations: [
        "Benchmark local em Chromium headless; sem GPU dedicada o Chromium usa SwiftShader (CPU) — o nome do renderer é reportado para transparência.",
        "Tempos variam com carga da máquina, resolução, sombras, efeitos de pós-processamento e complexidade de malhas/texturas.",
        "Memória do processo do navegador não é isolada por CDP; são reportados heap JS da página, RSS do processo Node e tempo de render do CLI.",
      ],
    };
  }

  private async exportThreeGlbViaBrowser(projectDir: string, runtime: HyperframesRuntime, doc: ThreeSceneDocument): Promise<{ bytes: Buffer; stats: Record<string, unknown> | null; warnings: string[] }> {
    const info = await this.withThreeBrowser(runtime, { width: Math.min(1920, doc.width), height: Math.min(1080, doc.height) }, async (page) => {
      const fileUrl = pathToFileURL(path.join(projectDir, "index.html")).href;
      await page.goto(fileUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await page.waitForFunction("window.__squadia_three_ready === true || Boolean(window.__squadia_three_error)", { timeout: 120_000, polling: 250 });
      return await page.evaluate(async () => {
        const controller = (window as unknown as { __squadia_three_controller?: any }).__squadia_three_controller;
        const error = (window as unknown as { __squadia_three_error?: string }).__squadia_three_error || null;
        const warnings = (window as unknown as { __squadia_three_warnings?: string[] }).__squadia_three_warnings || [];
        if (!controller) return { error, warnings, stats: null, base64: null };
        const buffer = await controller.exportGLB();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        return { error, warnings, stats: controller.getStats(), base64: btoa(binary) };
      });
    });
    if (info.error) throw new CreativeError("three_glb_export_failed", `Falha ao exportar GLB no Chromium: ${String(info.error)}`);
    if (!info.base64) throw new CreativeError("three_glb_export_failed", "GLTFExporter não retornou bytes.");
    return { bytes: Buffer.from(String(info.base64), "base64"), stats: info.stats as Record<string, unknown> | null, warnings: (info.warnings as string[]) ?? [] };
  }

  private async captureThreeSnapshots(input: {
    companyId: string; job: JobRow; workDir: string; row: StudioProjectRow; doc: ThreeSceneDocument; runtime: HyperframesRuntime;
    params: Record<string, unknown>; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal;
    projectDir: string; toolName: string; register?: boolean; labelPrefix?: string;
  }): Promise<{ outputs: Array<{ path: string; time: number | null; artifact: JsonObject | null }>; contactSheets: Array<{ path: string; artifact: JsonObject | null }>; parsed: JsonObject | null }> {
    const { companyId, job, workDir, row, doc, runtime, params, report, signal, projectDir, toolName } = input;
    assertThreeSecurity(doc);
    const outDir = path.join(workDir, `${input.labelPrefix || "three-snapshots"}-${newId().slice(0, 6)}`);
    await mkdir(outDir, { recursive: true });
    const args = ["snapshot", projectDir, "--json", "-o", outDir, "--no-browser-gpu", "--timeout", "120000"];
    const atTimes = asArray(params.at).map((t) => asNumber(t)).filter((n): n is number => n !== undefined && n >= 0).slice(0, 12);
    if (atTimes.length > 0) args.push("--at", atTimes.join(","));
    if (asNumber(params.frames) !== undefined) args.push("--frames", String(Math.max(1, Math.min(12, Math.round(asNumber(params.frames)!)))));
    const rangeArg = asString(params.range); if (rangeArg) args.push("--range", rangeArg);
    const zoomArg = asString(params.zoom); if (zoomArg) args.push("--zoom", zoomArg);
    const angleArg = asString(params.angle); if (angleArg) args.push("--angle", angleArg);
    await report(20, "Capturando frames com Chromium headless WebGL2 (Three.js × HyperFrames snapshot)");
    const result = await this.runHyperframesCli(runtime, args, {
      cwd: projectDir, workspaceDir: workDir,
      timeoutMs: Math.max(90_000, Math.min(15 * 60_000, (asNumber(params.timeoutSeconds) ?? 300) * 1000)),
      signal,
      onProgress: (p, l) => { void report(Math.max(20, Math.min(88, 20 + Math.round(p * 0.65))), l); },
    });
    if (result.exitCode !== 0) throw this.hyperframesCliError(result, "snapshot Three.js falhou");
    const parsed = parseJsonOutput<JsonObject>(result.stdout);
    const framesRaw = parsed ? asArray(parsed.frames) : [];
    const sheetRaw = parsed ? asArray(parsed.contactSheets).map(String) : [];
    const outputs: Array<{ path: string; time: number | null; artifact: JsonObject | null }> = [];
    for (const entry of framesRaw.slice(0, 24)) {
      const frame = hfRec(entry);
      const filePath = asString(frame.path);
      if (!filePath) continue;
      const cleanTime = asNumber(frame.time) ?? null;
      const info = await stat(filePath).catch(() => null);
      if (!info?.isFile()) continue;
      let artifact: JsonObject | null = null;
      if (input.register !== false) {
        try {
          const registered = await this.artifacts.registerFile({
            sourcePath: filePath,
            filename: sanitizeFilename(path.basename(filePath), "three-snapshot", ".png"),
            contentType: filePath.endsWith(".jpg") || filePath.endsWith(".jpeg") ? "image/jpeg" : "image/png",
            context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
            metadata: { tool: toolName, engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, projectId: row.id, projectVersion: row.version, timeSeconds: cleanTime, sourceHash: doc.sourceHash ?? null, sceneHash: doc.sourceHash ?? null, width: doc.width, height: doc.height },
          });
          artifact = artifactSummary(registered);
        } catch (err) {
          this.logger.warn(`Falha ao registrar snapshot Three.js: ${errorMessageOf(err)}`);
        }
      }
      outputs.push({ path: filePath, time: cleanTime, artifact });
    }
    const contactSheets: Array<{ path: string; artifact: JsonObject | null }> = [];
    for (const sheetPath of sheetRaw.slice(0, 3)) {
      const info = await stat(sheetPath).catch(() => null);
      if (!info?.isFile()) continue;
      let artifact: JsonObject | null = null;
      if (input.register !== false) {
        try {
          const registered = await this.artifacts.registerFile({
            sourcePath: sheetPath,
            filename: sanitizeFilename(path.basename(sheetPath), "three-contact-sheet", ".jpg"),
            contentType: "image/jpeg",
            context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
            metadata: { tool: toolName, engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, projectId: row.id, projectVersion: row.version, role: "contact-sheet" },
          });
          artifact = artifactSummary(registered);
        } catch (err) {
          this.logger.warn(`Falha ao registrar contact sheet Three.js: ${errorMessageOf(err)}`);
        }
      }
      contactSheets.push({ path: sheetPath, artifact });
    }
    return { outputs, contactSheets, parsed };
  }

  private async executeThreePreview(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { job, workDir, report, signal } = jobCtx;
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc, metaThree } = await this.loadThreeProject(companyId, params);
    assertThreeSecurity(doc);
    await report(8, "Materializando composição Three.js isolada");
    const projectDir = path.join(workDir, `three-preview-${newId().slice(0, 8)}`);
    const materialized = await this.materializeThreeComposition(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const at = asArray(params.at).map((t) => asNumber(t)).filter((n): n is number => n !== undefined && n >= 0);
    const previewParams = { ...params, ...(at.length > 0 ? { at } : { frames: asNumber(params.frames) ?? 3, at: [0.35, Math.max(0.4, Math.round(doc.durationSeconds * 0.5 * 100) / 100)] }) };
    const snapshot = await this.captureThreeSnapshots({ companyId, job, workDir, row, doc, runtime, params: previewParams, report, signal, projectDir, toolName: TOOLS.threeScenePreview });
    const summary = summarizeThreeScene(doc);
    await report(96, "Prévia Three.js capturada");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA,
      runtimeVersion: THREE_RUNTIME_VERSION, sourceHash: doc.sourceHash,
      previewUrl: this.threePreviewUrl(row.id, companyId), editorUrl: this.threeEditorUrl(row.id),
      viewer: { runtimeUrl: "/three/squadia-three-runtime.min.js", documentUrl: `/api/squadia/creative/three/projects/${row.id}/document?companyId=${encodeURIComponent(companyId)}`, interactive: true, webgl: "webgl2" },
      width: doc.width, height: doc.height, fps: doc.fps, durationSeconds: doc.durationSeconds,
      frames: snapshot.outputs.map((o) => ({ timeSeconds: o.time || 0, artifact: o.artifact })) as unknown as JsonObject[],
      snapshots: snapshot.outputs.map((o) => ({ timeSeconds: o.time || 0, artifact: o.artifact })) as unknown as JsonObject[],
      contactSheets: snapshot.contactSheets.map((s) => s.artifact) as unknown as JsonObject[],
      summary, counts: summary.counts,
      previewMode: "HTML autocontido + CSP estrita (connect-src none) + runtime Three.js local",
      security: { ok: true },
      warnings: materialized.warnings,
      limitations: [
        "Preview usa o mesmo HTML/composição e o mesmo seek determinístico do render final; o viewport interativo da UI carrega o runtime Three.js local.",
        "HTML do preview embute ativos em base64 e fontes locais; nenhuma requisição de rede/CDN é feita.",
        "Snapshots e render requerem o componente HyperFrames (Chromium headless/FFmpeg); WebGL2 é obrigatório.",
      ],
    };
  }

  private async executeThreeRender(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { job, workDir, report, signal } = jobCtx;
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadThreeProject(companyId, params);
    assertThreeSecurity(doc);
    const modeRaw = (asString(params.mode) || "").toLowerCase();
    const formatRaw = (asString(params.format) || "").toLowerCase();
    const stillFormats = ["png", "webp", "jpg", "jpeg"];
    const videoFormats = ["mp4", "webm", "mov", "gif"];
    const isStill = modeRaw === "still" || modeRaw === "image" || stillFormats.includes(formatRaw);
    if (isStill) return this.executeThreeRenderStill({ companyId, job, workDir, row, doc, params, runtime, report, signal });
    const format = (videoFormats.includes(formatRaw) ? formatRaw : "mp4") as "mp4" | "webm" | "mov" | "gif";
    const renderDoc = (asNumber(params.width) && asNumber(params.height))
      ? normalizeThreeScene({ ...doc, width: Math.round(Math.max(64, Math.min(7680, asNumber(params.width)!))), height: Math.round(Math.max(64, Math.min(7680, asNumber(params.height)!))) })
      : doc;
    const projectDir = path.join(workDir, `three-render-${newId().slice(0, 8)}`);
    const materialized = await this.materializeThreeComposition(companyId, renderDoc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    await report(8, "Executando pré-validação HyperFrames da composição 3D");
    const lintResult = await this.runHyperframesCli(runtime, ["lint", projectDir, "--json"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 90_000, signal });
    const lint = parseJsonOutput<JsonObject>(lintResult.stdout);
    if (lint && lint.ok === false) {
      throw new CreativeError("three_lint_failed", `A composição Three.js tem erros de lint (${asNumber(lint.errorCount) ?? "?"}); corrija antes de renderizar.`, { findings: asArray(lint.findings).slice(0, 20) as unknown as JsonObject[] });
    }
    const qualityRaw = asString(params.quality) || "standard";
    const quality = ["draft", "standard", "high", "delivery", "looks"].includes(qualityRaw) ? qualityRaw : "standard";
    const fps = Math.max(1, Math.min(60, Math.round(asNumber(params.fps) ?? renderDoc.fps)));
    const resolution = asString(params.resolution);
    const filename = sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}-three-v${row.version}.${format}`, "three-render", `.${format}`);
    const outputPath = path.join(workDir, filename);
    const checkConsistency = params.checkPreviewConsistency !== false;
    const midTime = Math.round(Math.max(0.05, renderDoc.durationSeconds * 0.5) * 100) / 100;
    let snapshotPath: string | null = null;
    if (checkConsistency) {
      await report(12, "Capturando frame de prévia para comparação com o render");
      try {
        const snapDir = path.join(workDir, `three-precheck-${newId().slice(0, 6)}`);
        await mkdir(snapDir, { recursive: true });
        const snapRes = await this.runHyperframesCli(runtime, ["snapshot", projectDir, "--json", "-o", snapDir, "--no-browser-gpu", "--at", String(midTime), "--no-end", "--timeout", "120000"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 180_000, signal });
        const snapJson = parseJsonOutput<JsonObject>(snapRes.stdout);
        const first = asRecord(asArray(snapJson?.frames)[0]);
        snapshotPath = asString(first.path) || null;
      } catch (err) {
        this.logger.warn(`Snapshot de pré-validação Three.js falhou (render continua): ${errorMessageOf(err)}`);
      }
    }
    const args = ["render", projectDir, "--format", format, "--output", outputPath, "--fps", String(fps), "--quality", quality, "--workers", "1", "--no-browser-gpu"];
    if (resolution) args.push("--resolution", resolution);
    await report(18, `Renderizando ${format.toUpperCase()} Three.js (${renderDoc.width}×${renderDoc.height} @ ${fps} fps)`);
    const renderStarted = Date.now();
    const result = await this.runHyperframesCli(runtime, args, {
      cwd: projectDir, workspaceDir: workDir, timeoutMs: 30 * 60_000, signal,
      onProgress: (p, l) => { void report(Math.max(18, Math.min(92, 18 + Math.round(p * 0.74))), l); },
    });
    const renderMs = Date.now() - renderStarted;
    if (result.exitCode !== 0) throw this.hyperframesCliError(result, "render Three.js falhou");
    const outputExists = await stat(outputPath).then((s) => s.isFile()).catch(() => false);
    if (!outputExists) throw new CreativeError("three_render_missing_output", "HyperFrames terminou sem gerar o arquivo de vídeo Three.js.");
    await report(93, "Sondando vídeo e registrando artefato");
    let widthOut = renderDoc.width; let heightOut = renderDoc.height;
    let durationMsOut = Math.round(renderDoc.durationSeconds * 1000);
    let fpsOut = fps;
    let framesOut = Math.max(1, Math.round(renderDoc.durationSeconds * fps));
    let byteSize = 0;
    const contentType = format === "mp4" ? "video/mp4" : format === "webm" ? "video/webm" : format === "mov" ? "video/quicktime" : "image/gif";
    const probe = await probeMedia(outputPath, this.components, { signal }).catch(() => null);
    if (probe?.video) {
      if (typeof probe.video.width === "number") widthOut = probe.video.width;
      if (typeof probe.video.height === "number") heightOut = probe.video.height;
      if (typeof probe.video.fps === "number") fpsOut = probe.video.fps;
    }
    if (typeof probe?.durationSeconds === "number" && probe.durationSeconds > 0) durationMsOut = Math.round(probe.durationSeconds * 1000);
    framesOut = Math.max(1, Math.round((durationMsOut / 1000) * fpsOut));
    byteSize = await stat(outputPath).then((s) => s.size).catch(() => 0);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath, filename, contentType,
      context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
      slug: asString(params.slug) || undefined,
      metadata: {
        tool: TOOLS.threeSceneRender, engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, mode: "video", format, quality,
        projectId: row.id, projectVersion: row.version, width: widthOut, height: heightOut, fps: fpsOut, durationMs: durationMsOut, frames: framesOut, byteSize,
        resolution: resolution || null, sourceHash: renderDoc.sourceHash ?? null, sourceOfTruth: "squadia.3d.scene.v1 (metadata.three.scene3d)",
        renderPipeline: "HyperFrames CLI (Chromium headless WebGL2 + FFmpeg)",
        security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", workspaceIsolated: true },
      },
    });
    let assetSummary: JsonObject | null = null;
    if (params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId, clientId: row.clientId, campaignId: row.campaignId,
          kind: format === "gif" ? "image" : "video",
          name: `${row.name} (Three.js ${format.toUpperCase()})`,
          description: `Render Three.js r${THREE_RUNTIME_VERSION} do projeto ${row.id} v${row.version}`,
          tags: ["threejs", "3d", format, quality],
          bytes: await readFile(outputPath), filename, contentType,
          provenance: { source: "threejs", tool: TOOLS.threeSceneRender, studioProjectId: row.id, projectVersion: row.version, threeVersion: THREE_RUNTIME_VERSION, sourceHash: renderDoc.sourceHash ?? null, format, quality, fps: fpsOut, mode: "video" },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Three.js MIT; fontes Poppins/Inter OFL; GSAP Standard no-charge; ativos do cliente mantêm suas licenças." },
          metadata: { studioProjectId: row.id, width: widthOut, height: heightOut, fps: fpsOut, durationMs: durationMsOut, engine: "threejs" },
          status: "draft", approved: false, createdBy: job.agentId ?? null,
        });
        assetSummary = this.assetPayload(saved);
      } catch (err) {
        this.logger.warn(`Falha ao salvar render Three.js na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    let previewConsistency: JsonObject | null = null;
    if (checkConsistency && snapshotPath) {
      await report(95, "Comparando snapshot de prévia com o frame renderizado");
      const framePath = await this.extractVideoFrameForCompare(workDir, outputPath, midTime, `three-render-frame-${newId().slice(0, 6)}.png`, signal);
      if (framePath) {
        const cmp = await this.compareHyperframesImages(snapshotPath, framePath);
        if (cmp) {
          previewConsistency = {
            schema: "squadia.preview-render-consistency.v1", engine: "threejs", timeSeconds: midTime,
            similarityPct: cmp.similarityPct, meanAbsDiff: cmp.meanAbsDiff, bands: cmp.bands, thresholdPct: 90, passed: cmp.similarityPct >= 90,
            method: "comparação de pixels (256×256 RGB) entre snapshot Chromium/WebGL2 e frame extraído do vídeo final; mesma composição/seek determinístico",
            limitations: ["Compressão de vídeo/codec e captura podem reduzir levemente a similaridade; divergências grandes de preview × render são detectadas."],
          };
          try {
            const snapArtifact = await this.artifacts.registerFile({
              sourcePath: snapshotPath, filename: sanitizeFilename(`three-preview-snapshot-t${midTime}s.png`, "three-preview.png", ".png"), contentType: "image/png",
              context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
              metadata: { tool: TOOLS.threeSceneRender, engine: "threejs", role: "preview-snapshot", projectId: row.id, timeSeconds: midTime },
            });
            const frameArtifact = await this.artifacts.registerFile({
              sourcePath: framePath, filename: sanitizeFilename(`three-render-frame-t${midTime}s.png`, "three-render-frame.png", ".png"), contentType: "image/png",
              context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
              metadata: { tool: TOOLS.threeSceneRender, engine: "threejs", role: "render-frame", projectId: row.id, timeSeconds: midTime },
            });
            previewConsistency = { ...previewConsistency, previewSnapshotArtifact: artifactSummary(snapArtifact), renderFrameArtifact: artifactSummary(frameArtifact) };
          } catch (err) { this.logger.warn(`Falha ao registrar frames de comparação Three.js: ${errorMessageOf(err)}`); }
        }
      }
    }
    try { await this.db.updateStudioProject(row.id, { status: "rendered", updatedAt: nowIso() }); } catch { /* status update best effort */ }
    let benchmark: JsonObject | null = null;
    if (params.benchmark === true) {
      await report(96, "Coletando benchmark de CPU/GPU/memória/tempo");
      try { benchmark = await this.collectThreeBenchmark(projectDir, runtime, renderDoc, { renderMs }); } catch (err) { benchmark = { error: errorMessageOf(err) }; }
    }
    await report(99, "Render Three.js concluído");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA, mode: "video",
      format, quality, artifact: artifactSummary(artifact), artifacts: [artifactSummary(artifact)],
      asset: assetSummary, assetId: asString(asRecord(assetSummary).id) || null,
      width: widthOut, height: heightOut, fps: fpsOut, durationMs: durationMsOut, frames: framesOut, byteSize, filename, contentType,
      resolution: resolution || null, renderMs, previewConsistency, benchmark, materializationWarnings: materialized.warnings,
      security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", workspaceIsolated: true },
      limitations: [
        "Render local Three.js via Chromium headless (WebGL2) + FFmpeg, com rede bloqueada e sem CDN/telemetria.",
        "Preview e render compartilham o mesmo HTML/seek determinístico; a consistência é medida quando checkPreviewConsistency não é false.",
        ...THREE_INTEROP_LIMITATIONS.slice(0, 2),
      ],
    };
  }

  private async executeThreeRenderStill(input: {
    companyId: string; job: JobRow; workDir: string; row: StudioProjectRow; doc: ThreeSceneDocument;
    params: Record<string, unknown>; runtime: HyperframesRuntime; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal;
  }): Promise<JsonObject> {
    const { companyId, job, workDir, row, doc, params, runtime, report, signal } = input;
    const formatRaw = (asString(params.format) || "png").toLowerCase();
    const format = formatRaw === "jpeg" ? "jpg" : (["png", "webp", "jpg"].includes(formatRaw) ? formatRaw : "png");
    const ext = `.${format}`;
    const time = Math.max(0, Math.min(doc.durationSeconds, asNumber(params.time) ?? doc.durationSeconds * 0.5));
    const aspect = doc.width / doc.height;
    let targetW = Math.round(asNumber(params.width) ?? 0);
    let targetH = Math.round(asNumber(params.height) ?? 0);
    const resolutionPreset = (asString(params.resolution) || "").toLowerCase();
    if (!targetW && !targetH) {
      const maxDim = resolutionPreset === "4k" || resolutionPreset === "delivery" ? 4096 : resolutionPreset === "2k" ? 2048 : 4096;
      if (doc.width >= doc.height) { targetW = maxDim; targetH = Math.round(maxDim / aspect); }
      else { targetH = maxDim; targetW = Math.round(maxDim * aspect); }
    } else if (targetW && !targetH) targetH = Math.round(targetW / aspect);
    else if (!targetW && targetH) targetW = Math.round(targetH * aspect);
    targetW = Math.max(64, Math.min(7680, targetW - (targetW % 2)));
    targetH = Math.max(64, Math.min(7680, targetH - (targetH % 2)));
    const renderDoc = normalizeThreeScene({ ...doc, width: targetW, height: targetH });
    assertThreeSecurity(renderDoc);
    await report(10, `Materializando still de alta resolução ${targetW}×${targetH}`);
    const projectDir = path.join(workDir, `three-still-${newId().slice(0, 8)}`);
    const materialized = await this.materializeThreeComposition(companyId, renderDoc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const snapDir = path.join(workDir, `three-still-capture-${newId().slice(0, 6)}`);
    await mkdir(snapDir, { recursive: true });
    await report(28, "Capturando still com Chromium headless WebGL2");
    const result = await this.runHyperframesCli(runtime, ["snapshot", projectDir, "--json", "-o", snapDir, "--no-browser-gpu", "--at", String(Math.round(time * 100) / 100), "--no-end", "--timeout", "180000"], {
      cwd: projectDir, workspaceDir: workDir, timeoutMs: 15 * 60_000, signal,
      onProgress: (p, l) => { void report(Math.max(28, Math.min(82, 28 + Math.round(p * 0.5))), l); },
    });
    if (result.exitCode !== 0) throw this.hyperframesCliError(result, "captura de still Three.js falhou");
    const parsed = parseJsonOutput<JsonObject>(result.stdout);
    const frameRaw = asRecord(asArray(parsed?.frames)[0]);
    const framePath = asString(frameRaw.path);
    if (!framePath || !(await stat(framePath).then((s) => s.isFile()).catch(() => false))) {
      throw new CreativeError("three_still_missing_output", "Snapshot Three.js não gerou a imagem solicitada.");
    }
    const filename = sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}-three-still-v${row.version}${ext}`, "three-still", ext);
    const outputPath = path.join(workDir, filename);
    if (format === "png") await copyFile(framePath, outputPath);
    else if (format === "webp") await sharp(framePath).webp({ quality: 92 }).toFile(outputPath);
    else await sharp(framePath).jpeg({ quality: 92 }).toFile(outputPath);
    const info = await stat(outputPath);
    const bytes = await readFile(outputPath);
    const contentType = format === "png" ? "image/png" : format === "webp" ? "image/webp" : "image/jpeg";
    const artifact = await this.artifacts.registerFile({
      sourcePath: outputPath, filename, contentType,
      context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
      slug: asString(params.slug) || undefined,
      metadata: {
        tool: TOOLS.threeSceneRender, engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, mode: "still", format, quality: "high-res",
        projectId: row.id, projectVersion: row.version, width: targetW, height: targetH, timeSeconds: time, byteSize: info.size,
        sourceHash: renderDoc.sourceHash ?? null, sourceOfTruth: "squadia.3d.scene.v1 (metadata.three.scene3d)",
        sha256: sha256Hex(bytes), security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", workspaceIsolated: true },
      },
    });
    let assetSummary: JsonObject | null = null;
    if (params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId, clientId: row.clientId, campaignId: row.campaignId, kind: "image",
          name: `${row.name} (still 3D ${targetW}×${targetH})`,
          description: `Still de alta resolução Three.js r${THREE_RUNTIME_VERSION} do projeto ${row.id} v${row.version}`,
          tags: ["threejs", "3d", "still", "high-res", format],
          bytes, filename, contentType,
          provenance: { source: "threejs", tool: TOOLS.threeSceneRender, studioProjectId: row.id, projectVersion: row.version, threeVersion: THREE_RUNTIME_VERSION, sourceHash: renderDoc.sourceHash ?? null, format, width: targetW, height: targetH, timeSeconds: time, mode: "still" },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Three.js MIT; fontes Poppins/Inter OFL; ativos do cliente mantêm suas licenças." },
          metadata: { studioProjectId: row.id, width: targetW, height: targetH, mode: "still", engine: "threejs" },
          status: "draft", approved: false, createdBy: job.agentId ?? null,
        });
        assetSummary = this.assetPayload(saved);
      } catch (err) { this.logger.warn(`Falha ao salvar still Three.js na biblioteca: ${errorMessageOf(err)}`); }
    }
    let benchmark: JsonObject | null = null;
    if (params.benchmark === true) {
      await report(90, "Coletando benchmark do still");
      try { benchmark = await this.collectThreeBenchmark(projectDir, runtime, renderDoc, { renderMs: null }); } catch (err) { benchmark = { error: errorMessageOf(err) }; }
    }
    try { await this.db.updateStudioProject(row.id, { status: "rendered", updatedAt: nowIso() }); } catch { /* best effort */ }
    await report(99, "Still Three.js concluído");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA, mode: "still",
      format, artifact: artifactSummary(artifact), artifacts: [artifactSummary(artifact)],
      asset: assetSummary, assetId: asString(asRecord(assetSummary).id) || null,
      width: targetW, height: targetH, timeSeconds: time, byteSize: info.size, filename, contentType, sha256: sha256Hex(bytes), benchmark,
      materializationWarnings: materialized.warnings,
      security: { ok: true, remoteNetwork: "blocked", telemetry: "disabled", workspaceIsolated: true },
      limitations: [
        "Still renderizado no mesmo pipeline determinístico WebGL2/Chromium do vídeo, em resolução nativa (até 7680 px).",
        "Acima de 4096 px o tempo de render e uso de memória crescem significativamente em GPUs integradas/SwiftShader.",
        ...THREE_INTEROP_LIMITATIONS.slice(0, 2),
      ],
    };
  }

  private async executeThreeExport(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { job, workDir, report } = jobCtx;
    const { row, doc } = await this.loadThreeProject(companyId, params);
    assertThreeSecurity(doc);
    const formatRaw = (asString(params.format) || "zip").toLowerCase();
    const format = ["zip", "glb", "json", "html"].includes(formatRaw) ? formatRaw : "zip";
    const projectDir = path.join(workDir, `three-export-${newId().slice(0, 8)}`);
    await report(10, "Materializando projeto Three.js autocontido");
    const materialized = await this.materializeThreeComposition(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const runtime = await this.components.resolveHyperframes().catch(() => null);
    const runtimeBytes = await readFile(path.join(this.layout.studio, "three", THREE_RUNTIME_FILE)).catch(() => null);
    let outPath: string;
    let filename: string;
    let contentType: string;
    let includedAssets: string[] = [];
    const warnings: string[] = [...materialized.warnings];
    if (format === "zip") {
      const gsapBytes = runtime ? await readFile(runtime.gsapPath).catch(() => null) : null;
      const assetsForZip = Array.from(materialized.assetBytes.entries()).map(([rel, entry]) => ({ path: rel, bytes: new Uint8Array(entry.bytes), contentType: entry.contentType }));
      const bundle = exportThreeEditableBundle({
        doc, html: materialized.html, assets: assetsForZip, projectId: row.id, title: asString(params.filename) || row.name,
        runtimeBytes: runtimeBytes ? new Uint8Array(runtimeBytes) : null, gsapBytes: gsapBytes ? new Uint8Array(gsapBytes) : null,
        readmeExtra: "Render de vídeo/still: use o CLI HyperFrames sobre `source/`; o viewport interativo pode abrir `source/index.html` (WebGL2).",
      });
      outPath = path.join(workDir, sanitizeFilename(asString(params.filename) || bundle.filename, "three-editable.zip", ".zip"));
      await writeFile(outPath, bundle.bytes);
      filename = path.basename(outPath);
      contentType = "application/zip";
      includedAssets = bundle.includedAssets;
      warnings.push(...bundle.warnings);
    } else if (format === "json") {
      const bytes = Buffer.from(exportThreeSceneJson(doc), "utf8");
      outPath = path.join(workDir, sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}-scene3d-v${row.version}.json`, "scene3d.json", ".json"));
      await writeFile(outPath, bytes);
      filename = path.basename(outPath);
      contentType = "application/json";
    } else if (format === "html") {
      outPath = path.join(workDir, sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}-three-v${row.version}.html`, "three.html", ".html"));
      await writeFile(outPath, materialized.html, "utf8");
      filename = path.basename(outPath);
      contentType = "text/html";
    } else {
      if (!runtime) throw new CreativeError("component_required", "Export GLB usa GLTFExporter no Chromium headless do componente HyperFrames; instale o componente hyperframes.");
      await report(40, "Exportando GLB real via GLTFExporter no Chromium");
      const glb = await this.exportThreeGlbViaBrowser(projectDir, runtime, doc);
      outPath = path.join(workDir, sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}-three-v${row.version}.glb`, "three-model.glb", ".glb"));
      filename = path.basename(outPath);
      const meta = parseThreeModelMetadata(new Uint8Array(glb.bytes), filename);
      await writeFile(outPath, glb.bytes);
      contentType = "model/gltf-binary";
      warnings.push(...glb.warnings, ...meta.warnings);
    }
    await report(78, "Registrando exportação no Artifact Manager e biblioteca");
    const bytes = await readFile(outPath);
    const artifact = await this.artifacts.registerFile({
      sourcePath: outPath, filename, contentType,
      context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
      metadata: {
        tool: TOOLS.threeSceneExport, engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, projectId: row.id, projectVersion: row.version,
        format, sourceHash: doc.sourceHash ?? null, sha256: sha256Hex(bytes), editableProject: format === "zip" || format === "html" || format === "json",
        includedAssets, byteSize: bytes.length,
      },
    });
    let assetSummary: JsonObject | null = null;
    if (params.registerArtifact !== false) {
      try {
        const saved = await this.assets.save({
          companyId, clientId: row.clientId, campaignId: row.campaignId,
          kind: format === "glb" ? "3d-model" : "editable-project",
          name: format === "glb" ? `${row.name} (GLB Three.js)` : `${row.name} (projeto 3D editável ${format.toUpperCase()})`,
          description: format === "glb" ? `Modelo GLB exportado da cena 3D ${row.id} v${row.version} (Three.js GLTFExporter).` : `Fonte editável Three.js (${format}) do projeto ${row.id} v${row.version}`,
          tags: ["threejs", "3d", format, format === "glb" ? "glb" : "editable-project"],
          bytes, filename, contentType,
          provenance: { source: "threejs", tool: TOOLS.threeSceneExport, studioProjectId: row.id, projectVersion: row.version, threeVersion: THREE_RUNTIME_VERSION, sourceHash: doc.sourceHash ?? null, format, sha256: sha256Hex(bytes) },
          license: { type: "original-work", holder: "Cliente/SquadIA", commercialUse: true, restrictions: "Three.js MIT; fontes Poppins/Inter OFL; GSAP Standard no-charge; ativos do cliente mantêm suas licenças." },
          metadata: { studioProjectId: row.id, format, engine: "threejs", includedAssets },
          status: format === "zip" || format === "json" ? "approved" : "draft", approved: format === "zip" || format === "json",
          createdBy: job.agentId ?? null,
        });
        assetSummary = this.assetPayload(saved);
      } catch (err) { this.logger.warn(`Falha ao salvar export Three.js na biblioteca: ${errorMessageOf(err)}`); }
      try {
        const savedDoc = await this.db.updateStudioProject(row.id, { status: "rendered", updatedAt: nowIso() });
        void savedDoc;
      } catch { /* best effort */ }
    }
    await report(98, "Exportação Three.js concluída");
    return {
      projectId: row.id, projectVersion: row.version, engine: "threejs", schema: THREE_SCENE_SCHEMA, format,
      artifact: artifactSummary(artifact), artifacts: [artifactSummary(artifact)], asset: assetSummary, assetId: asString(asRecord(assetSummary).id) || null,
      filename, byteSize: bytes.length, sha256: sha256Hex(bytes), includedAssets,
      files: materialized.files, warnings,
      limitations: [
        ...(format === "zip" ? [
          "ZIP contém scene3d.json (fonte de verdade), source/index.html autocontido, runtime Three.js local, GSAP local (se componente instalado), ativos originais, fontes, README e licenças.",
          "Render fora do SquadIA requer Node >= 22.19, Chrome/Chromium, FFmpeg e CLI HyperFrames; o HTML pode ser aberto em navegador com WebGL2.",
        ] : []),
        ...(format === "glb" ? ["GLB exportado via GLTFExporter contém cena 3D (objetos malhados, câmeras/luzes suportadas), mas não preserva pós-processamento, shaders GLSL, environment HDRI procedural, partículas Points nem overlay HTML/CSS/GSAP."] : []),
        ...(format === "html" ? ["HTML autocontido embute runtime Three.js local, fontes e ativos em base64; sem rede/CDN. Requer WebGL2."] : []),
        ...THREE_INTEROP_LIMITATIONS,
      ],
    };
  }

  private buildThreeSceneGraphForReview(doc: ThreeSceneDocument, brand: BrandKit): { scene: Record<string, unknown>; audit: Record<string, unknown>; textValues: string[] } {
    const short = Math.min(doc.width, doc.height);
    const base = Math.max(16, Math.round(short * 0.04));
    const layers: Array<Record<string, unknown>> = [];
    const boxes: Array<Record<string, unknown>> = [];
    const textValues: string[] = [];
    doc.overlay.forEach((el, index) => {
      const fontSize = el.role === "headline" ? Math.round(short * 0.085) : el.role === "cta" ? Math.round(base * 1.1) : Math.round(base);
      const x = el.position === "top-right" || el.position === "bottom-right" ? Math.round(doc.width * 0.46) : Math.round(doc.width * 0.065);
      const y = el.position === "top-left" || el.position === "top-right" ? Math.round(doc.height * 0.075) : Math.round(doc.height * 0.78) + index * 8;
      const width = el.position === "top-right" || el.position === "bottom-right" ? Math.round(doc.width * 0.47) : Math.round(doc.width * 0.55);
      const height = Math.round(fontSize * 1.5);
      textValues.push(el.text);
      const box = { id: `sq-ov-${index + 1}`, nodeId: `sq-ov-${index + 1}`, type: "text", role: el.role, text: el.text, fontSize, fontFamily: "Poppins", x, y, width, height, textColor: doc.palette.text, backgroundColor: doc.palette.background, contrast: 7 };
      layers.push({ ...box, name: `${el.role}: ${el.text.slice(0, 40)}`, type: "text", x, y, width, height, fontSize, color: doc.palette.text, text: el.text, zIndex: index });
      boxes.push(box);
    });
    const scene = {
      schema: "squadia.scene.v1", id: `three-${(doc.sourceHash ?? "scene").slice(0, 8)}`, name: doc.name, width: doc.width, height: doc.height,
      background: doc.palette.background, safeAreaPct: 6, layers, theme: { palette: brand.palette, fonts: brand.fonts },
      metadata: { source: "threejs", threeTemplate: doc.template, threeVersion: THREE_RUNTIME_VERSION, sourceHash: doc.sourceHash ?? null, expectedPolicy: "textos do overlay HTML/CSS extraídos de squadia.3d.scene.v1 para o Visual Review Engine; cena 3D avaliada por pixels + revisão visual" },
    };
    const audit = { ok: true, issues: [], boxes, metrics: { textBoxes: boxes.filter((b) => b.type === "text").length, layers: layers.length, source: "threejs-scene-graph", objects: doc.objects.length } };
    return { scene, audit, textValues };
  }

  private async executeThreeValidate(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { job, workDir, report, signal } = jobCtx;
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadThreeProject(companyId, params);
    const security = scanThreeSecurity(doc);
    assertThreeSecurity(doc);
    await report(8, "Materializando composição Three.js para validação");
    const projectDir = path.join(workDir, `three-validate-${newId().slice(0, 8)}`);
    const materialized = await this.materializeThreeComposition(companyId, doc, projectDir, { clientId: row.clientId, campaignId: row.campaignId });
    const { lint, check, lintSummary, checkSummary } = await this.runHyperframesLintAndCheck(runtime, projectDir, workDir, params, signal, report, ["--no-browser-gpu"]);
    await report(76, "Capturando frames representativos");
    const atTimes = asArray(params.at).map((t) => asNumber(t)).filter((n): n is number => n !== undefined && n >= 0);
    const defaultAt = atTimes.length > 0 ? atTimes : [0.35, Math.max(0.4, Math.round(doc.durationSeconds * 0.5 * 100) / 100), Math.max(0.5, Math.round((doc.durationSeconds - 0.2) * 100) / 100)];
    const snapshots = await this.captureThreeSnapshots({ companyId, job, workDir, row, doc, runtime, params: { ...params, at: defaultAt }, report, signal, projectDir, toolName: TOOLS.threeSceneValidate, labelPrefix: "three-validate-snapshots" });
    let visualReview: JsonObject | null = null;
    let visualReviewId: string | null = null;
    if (params.visualReview !== false && snapshots.outputs.length > 0) {
      await report(82, "Revisão visual no Visual Review Engine");
      const brand = await getBrandKit(this.db, companyId);
      const config = await this.loadConfig(companyId);
      const pick = snapshots.outputs[Math.min(snapshots.outputs.length - 1, Math.floor(snapshots.outputs.length / 2))]!;
      const expectedText = asArray(params.expectedText).map(String).filter(Boolean);
      const briefRec = asRecord(asRecord(doc.provenance).brief);
      const briefText = asString(params.brief) || [asString(briefRec.objective), asString(briefRec.product), asString(briefRec.headline), doc.name].filter(Boolean).join(". ");
      try {
        const graph = this.buildThreeSceneGraphForReview(doc, brand);
        const reviewed = await this.runFileVisualReview({
          companyId, jobId: job.id, workDir, signal,
          filePath: pick.path, filename: path.basename(pick.path), contentType: "image/png",
          brand, scene: graph.scene as never, audit: graph.audit as never,
          brief: briefText || doc.name, expectedText: expectedText.length > 0 ? expectedText : undefined,
          additionalSceneText: graph.textValues, expectedWidth: doc.width, expectedHeight: doc.height,
          threshold: asNumber(params.threshold) ?? 82, authorizeSpend: params.authorizeSpend === true, visionProvider: asString(params.visionProvider) || null,
          config, artifactId: asString(hfRec(pick.artifact).id) || null,
        });
        visualReview = {
          score: Math.round(reviewed.report.score), passed: reviewed.report.passed, threshold: reviewed.report.threshold,
          dimensions: reviewed.report.dimensions as unknown as JsonObject, methods: reviewed.report.methods as unknown as JsonObject,
          criticalFailures: reviewed.report.criticalFailures as unknown as JsonObject[], suggestions: reviewed.report.suggestions as unknown as JsonObject[],
          limitations: reviewed.report.limitations as unknown as JsonObject[], evaluatedFrame: { artifactId: asString(hfRec(pick.artifact).id) || null, timeSeconds: pick.time },
        };
        visualReviewId = reviewed.reviewId;
      } catch (err) {
        visualReview = { error: errorMessageOf(err), evaluatedFrame: { artifactId: asString(hfRec(pick.artifact).id) || null } };
      }
    }
    let previewConsistency: JsonObject | null = null;
    if (params.checkPreviewConsistency !== false) {
      await report(88, "Validando equivalência preview × composição de render");
      try {
        const previewTemplate = await this.threePreviewTemplate(doc);
        const resolved = await this.resolveThreeAssets(companyId, doc, { clientId: row.clientId, campaignId: row.campaignId });
        const previewDir = path.join(workDir, `three-validate-preview-${newId().slice(0, 6)}`);
        await mkdir(previewDir, { recursive: true });
        await cp(path.join(projectDir, "assets", "vendor"), path.join(previewDir, "assets", "vendor"), { recursive: true, force: true }).catch(() => undefined);
        await writeFile(path.join(previewDir, "index.html"), injectThreePreviewAssets(previewTemplate, resolved.assetsData), "utf8");
        await writeFile(path.join(previewDir, "scene3d.json"), exportThreeSceneJson(doc), "utf8");
        await writeFile(path.join(previewDir, ".hyperframesignore"), "/renders/\n/snapshots/\n.*\nassets/vendor/\n", "utf8");
        const time = Math.max(0.1, Math.round(doc.durationSeconds * 0.5 * 100) / 100);
        const snapDirPreview = path.join(workDir, `three-consistency-preview-${newId().slice(0, 5)}`);
        const snapDirRender = path.join(workDir, `three-consistency-render-${newId().slice(0, 5)}`);
        await mkdir(snapDirPreview, { recursive: true }); await mkdir(snapDirRender, { recursive: true });
        const resPreview = await this.runHyperframesCli(runtime, ["snapshot", previewDir, "--json", "-o", snapDirPreview, "--no-browser-gpu", "--at", String(time), "--no-end", "--timeout", "120000"], { cwd: previewDir, workspaceDir: workDir, timeoutMs: 180_000, signal });
        const resRender = await this.runHyperframesCli(runtime, ["snapshot", projectDir, "--json", "-o", snapDirRender, "--no-browser-gpu", "--at", String(time), "--no-end", "--timeout", "120000"], { cwd: projectDir, workspaceDir: workDir, timeoutMs: 180_000, signal });
        const p1 = asString(asRecord(asArray(parseJsonOutput<JsonObject>(resPreview.stdout)?.frames)[0]).path);
        const p2 = asString(asRecord(asArray(parseJsonOutput<JsonObject>(resRender.stdout)?.frames)[0]).path);
        if (p1 && p2) {
          const cmp = await this.compareHyperframesImages(p1, p2);
          if (cmp) {
            previewConsistency = {
              schema: "squadia.preview-render-consistency.v1", engine: "threejs", timeSeconds: time,
              similarityPct: cmp.similarityPct, meanAbsDiff: cmp.meanAbsDiff, thresholdPct: 95, passed: cmp.similarityPct >= 95,
              method: "HTML do preview do Studio (template CSP + assets injetados) × HTML materializado do render, ambos capturados pelo mesmo Chromium/WebGL2 no mesmo tempo/seek",
              limitations: ["Variações mínimas de decodificação de imagem/fonte entre execuções podem ocorrer; a composição e o seek são idênticos."],
            };
            try {
              const pvArt = await this.artifacts.registerFile({ sourcePath: p1, filename: sanitizeFilename(`three-preview-equivalence-t${time}s.png`, "three-preview.png", ".png"), contentType: "image/png", context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId }, metadata: { tool: TOOLS.threeSceneValidate, engine: "threejs", role: "preview-consistency", projectId: row.id, timeSeconds: time } });
              const rdArt = await this.artifacts.registerFile({ sourcePath: p2, filename: sanitizeFilename(`three-render-composition-t${time}s.png`, "three-render.png", ".png"), contentType: "image/png", context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId }, metadata: { tool: TOOLS.threeSceneValidate, engine: "threejs", role: "render-consistency", projectId: row.id, timeSeconds: time } });
              previewConsistency = { ...previewConsistency, previewSnapshotArtifact: artifactSummary(pvArt), renderSnapshotArtifact: artifactSummary(rdArt) };
            } catch (err) { this.logger.warn(`Falha ao registrar frames de equivalência Three.js: ${errorMessageOf(err)}`); }
          }
        }
      } catch (err) {
        previewConsistency = { error: errorMessageOf(err) };
      }
    }
    let benchmark: JsonObject | null = null;
    if (params.benchmark === true) {
      await report(90, "Coletando benchmark de CPU/GPU/memória/tempo");
      try { benchmark = await this.collectThreeBenchmark(projectDir, runtime, doc); } catch (err) { benchmark = { error: errorMessageOf(err) }; }
    }
    const summary = summarizeThreeScene(doc);
    const assetWarnings = materialized.warnings;
    const missingAssetRefs = Array.isArray(summary.missingAssetRefs) ? summary.missingAssetRefs : [];
    const ok = security.ok && lint?.ok === true && checkSummary.ok === true && (visualReview === null || visualReview.error !== undefined || visualReview.passed === true) && (previewConsistency === null || previewConsistency.error !== undefined || previewConsistency.passed === true) && missingAssetRefs.length === 0;
    const reportPayload: JsonObject = {
      schema: THREE_VALIDATION_SCHEMA, projectId: row.id, projectVersion: row.version, sourceHash: doc.sourceHash ?? null,
      engine: "threejs", threeVersion: THREE_RUNTIME_VERSION, ok,
      security: security as unknown as JsonObject,
      schemaValidation: { ok: true, missingAssetRefs: summary.missingAssetRefs, summary } as unknown as JsonObject,
      assets: { count: doc.assets.length, materialized: materialized.assets, warnings: assetWarnings } as unknown as JsonObject,
      lint: lintSummary, check: checkSummary, rawCheck: check ?? null,
      snapshots: snapshots.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })) as unknown as JsonObject[],
      contactSheets: snapshots.contactSheets.map((s) => s.artifact) as unknown as JsonObject[],
      visualReview, visualReviewId, previewConsistency, benchmark,
      materializationWarnings: materialized.warnings,
      limitations: [
        "Validação Three.js combina schema/segurança, lint/check HyperFrames em Chromium headless WebGL2, snapshots reais, revisão visual e equivalência preview × composição de render.",
        "Sem provedor multimodal configurado, a revisão visual usa verificações determinísticas de pixels + scene audit do overlay.",
        ...(benchmark ? ["Benchmark executado em Chromium headless local; sem GPU dedicada o renderer é SwiftShader (CPU)."] : []),
      ],
    };
    let reportArtifact: JsonObject | null = null;
    try {
      const reportPath = path.join(workDir, `three-validation-${row.id}-v${row.version}.json`);
      await writeFile(reportPath, JSON.stringify(reportPayload, null, 2), "utf8");
      const artifact = await this.artifacts.registerFile({
        sourcePath: reportPath, filename: sanitizeFilename(`${slugFromFilename(row.name)}-three-validation-v${row.version}.json`, "three-validation.json", ".json"), contentType: "application/json",
        context: { companyId, issueId: job.issueId, jobId: job.id, runId: job.runId, agentId: job.agentId },
        metadata: { tool: TOOLS.threeSceneValidate, engine: "threejs", projectId: row.id, projectVersion: row.version, ok },
      });
      reportArtifact = artifactSummary(artifact);
    } catch (err) { this.logger.warn(`Falha ao registrar relatório de validação Three.js: ${errorMessageOf(err)}`); }
    await report(97, "Validação Three.js concluída");
    return {
      ...reportPayload, reportArtifact,
      snapshots: snapshots.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })) as unknown as JsonObject[],
      contactSheets: snapshots.contactSheets.map((s) => s.artifact) as unknown as JsonObject[],
      lint: lintSummary, check: checkSummary,
    };
  }

  private async execHyperframesCreate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    await ctx.report(5, "Criando composição HyperFrames");
    const result = await this.executeHyperframesCreate(params, { companyId: job.companyId, agentId: job.agentId ?? null, runId: job.runId ?? null, issueId: job.issueId ?? null, projectId: job.projectId ?? null } as unknown as RunCtxLike, { job, workDir, report: ctx.report.bind(ctx) });
    await ctx.report(99, "Composição HyperFrames criada");
    return result;
  }

  private async execHyperframesEdit(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    await ctx.report(5, "Editando composição HyperFrames");
    const result = await this.executeHyperframesEdit(params, { companyId: job.companyId, agentId: job.agentId ?? null, runId: job.runId ?? null, issueId: job.issueId ?? null, projectId: job.projectId ?? null } as unknown as RunCtxLike, { job, workDir, report: ctx.report.bind(ctx) });
    await ctx.report(99, "Edição HyperFrames concluída");
    return result;
  }

  private async execHyperframesPreview(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadHyperframesProject(job.companyId, params);
    return this.executeHyperframesPreviewInternal({ companyId: job.companyId, job, workDir, row, doc, params, runtime, report: ctx.report.bind(ctx), signal: ctx.signal });
  }

  private async execHyperframesRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadHyperframesProject(job.companyId, params);
    return this.executeHyperframesRenderInternal({ companyId: job.companyId, job, workDir, row, doc, params, runtime, report: ctx.report.bind(ctx), signal: ctx.signal });
  }

  private async execHyperframesValidate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadHyperframesProject(job.companyId, params);
    return this.executeHyperframesValidateInternal({ companyId: job.companyId, job, workDir, row, doc, params, runtime, report: ctx.report.bind(ctx), signal: ctx.signal });
  }

  private async execHyperframesSnapshot(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadHyperframesProject(job.companyId, params);
    const snapshot = await this.executeHyperframesSnapshotInternal({ companyId: job.companyId, job, workDir, row, doc, params, runtime, report: ctx.report.bind(ctx), signal: ctx.signal });
    return {
      projectId: row.id,
      studioProjectId: row.id,
      projectVersion: row.version,
      engine: "hyperframes",
      outputDir: snapshot.parsed ? asString(snapshot.parsed.outputDir) || null : null,
      frames: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      snapshots: snapshot.outputs.map((o) => ({ timeSeconds: o.time, artifact: o.artifact })),
      contactSheets: snapshot.contactSheets.map((s) => s.artifact),
      parsed: snapshot.parsed,
      limitations: ["Snapshots capturados com o mesmo seek determinístico do render HyperFrames; caminhos em workspace isolado do job."],
    };
  }

  private async execHyperframesExport(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const workDir = this.hyperframesJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc } = await this.loadHyperframesProject(job.companyId, params);
    return this.executeHyperframesExportInternal({ companyId: job.companyId, job, workDir, row, doc, params, runtime, report: ctx.report.bind(ctx), signal: ctx.signal });
  }

  async hyperframesCreateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.create", TOOLS.hyperframesCreate, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }

  async hyperframesEditTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.edit", TOOLS.hyperframesEdit, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }

  async hyperframesPreviewTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.preview", TOOLS.hyperframesPreview, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }

  async hyperframesRenderTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.render", TOOLS.hyperframesRender, params, runCtx, { issueId, timeoutMs: 30 * 60_000 });
  }

  async hyperframesValidateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.validate", TOOLS.hyperframesValidate, params, runCtx, { issueId, timeoutMs: 20 * 60_000 });
  }

  async hyperframesSnapshotTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.snapshot", TOOLS.hyperframesSnapshot, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }

  async hyperframesExportTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("hyperframes.export", TOOLS.hyperframesExport, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }

  async hyperframesTimelineTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const runtime = await this.requireHyperframesRuntime();
    const { row, doc, studioDoc } = await this.loadHyperframesProject(companyId, params);
    const workDir = path.join(this.layout.tmp, `hf-timeline-tool-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const tl = await this.readHyperframesTimelineForDoc(runtime, companyId, doc, workDir, { clientId: row.clientId, campaignId: row.campaignId }, { projectId: row.id, name: row.name });
    const timeline = tl.timeline;
    if (!timeline) throw new CreativeError("hyperframes_timeline_failed", `Não foi possível ler a timeline HyperFrames: ${tl.warnings.join(" ")}`);
    const palette = resolveHyperframesPaletteFromBrand(await getBrandKit(this.db, companyId), {});
    const nextStudio = this.studioDocumentWithHyperframes({ doc, existing: studioDoc, timeline, palette });
    await this.persistStudioProjectRow({ companyId, existing: row, document: nextStudio, name: row.name, note: "hyperframes:timeline", snapshot: false });
    const exportOtio = params.exportOtio === true || params.registerArtifact === true;
    const otio = exportOtio ? hyperframesTimelineToOtio(timeline, doc) : null;
    let artifact: JsonObject | null = null;
    if (otio) {
      const otioPath = path.join(workDir, sanitizeFilename(asString(params.filename) || `${slugFromFilename(row.name)}.otio`, "timeline.otio", ".otio"));
      await writeFile(otioPath, JSON.stringify(otio, null, 2), "utf8");
      const issueId = await this.resolveIssueId(params.issueId, runCtx);
      const registered = await this.artifacts.registerFile({
        sourcePath: otioPath,
        filename: path.basename(otioPath),
        contentType: "application/json",
        context: { companyId, issueId, agentId: runCtx.agentId ?? null, runId: runCtx.runId ?? null, jobId: null },
        metadata: { tool: TOOLS.hyperframesTimeline, engine: "hyperframes", projectId: row.id, projectVersion: row.version, format: "OpenTimelineIO Timeline.1 (derived from HyperFrames timeline)", sourceOfTruth: "HyperFrames HTML/CSS/JS/GSAP", sourceHash: doc.sourceHash ?? null },
      });
      artifact = artifactSummary(registered);
    }
    return {
      projectId: row.id,
      projectVersion: row.version,
      engine: "hyperframes",
      schema: HYPERFRAMES_TIMELINE_SCHEMA,
      timeline: timeline as unknown as JsonObject,
      ...(otio ? { otio } : {}),
      ...(artifact ? { artifact } : {}),
      rawTimeline: tl.raw,
      warnings: tl.warnings,
      limitations: [
        "Timeline/t OTI são derivados do HTML/CSS/JS/GSAP (fonte de verdade); edições devem ser feitas via creative_hyperframes_edit no HTML.",
        "OTIO representa janelas de clipes e metadados; tweens GSAP internos, máscaras, shaders e efeitos não são convertidos em keyframes OTIO.",
        "Subcomposições aninhadas aparecem como clipes do host (children=unread em profundidade > 1).",
        "Não há round-trip OTIO→HyperFrames; importar um OTIO não reconstitui o HTML/GSAP.",
      ],
    };
  }

  async hyperframesCatalogSearchTool(params: Record<string, unknown>, _runCtx?: RunCtxLike): Promise<JsonObject> {
    const query = (asString(params.query) ?? "").trim();
    const typeFilter = asString(params.type) || "";
    const tagFilter = (asString(params.tag) ?? "").trim().toLowerCase();
    const limit = Math.max(1, Math.min(50, Math.round(asNumber(params.limit) ?? 12)));
    const fallbackCatalog: Array<Record<string, unknown>> = [
      { name: "grain-overlay", type: "component", title: "Grain Overlay", description: "Animated film grain texture overlay using CSS keyframes — adds warmth and analog character.", tags: ["texture", "grain", "overlay", "film"] },
      { name: "bar-chart-race", type: "block", title: "Bar Chart Race", description: "Ranked bars grow and overtake each other as a time series advances with animated axis labels.", tags: ["data", "chart", "statistics", "ranking"] },
      { name: "cinematic-zoom", type: "block", title: "Cinematic Zoom", description: "Cinematic radial zoom transition with blur and slight colour split.", tags: ["transition", "shader", "zoom"] },
      { name: "lt-clean-bar", type: "block", title: "Clean Lower Third", description: "Minimal lower-third bar for name and role overlays.", tags: ["lower-third", "overlay", "podcast"] },
      { name: "whip-pan", type: "block", title: "Whip Pan", description: "Fast whip pan transition between scenes.", tags: ["transition", "whip", "motion"] },
    ];
    const runtime = await this.components.resolveHyperframes().catch(() => null);
    let results: Array<Record<string, unknown>> = [];
    let source: "hyperframes-cli" | "builtin-curated" = "builtin-curated";
    let warnings: string[] = [];
    if (runtime) {
      const workDir = path.join(this.layout.tmp, `hf-catalog-${newId().slice(0, 8)}`);
      await mkdir(workDir, { recursive: true });
      const args = ["catalog", "--json"];
      if (query) args.push(query);
      if (typeFilter === "block" || typeFilter === "component") args.push("--type", typeFilter);
      if (tagFilter) args.push("--tag", tagFilter);
      try {
        const res = await this.runHyperframesCli(runtime, args, { cwd: workDir, workspaceDir: workDir, timeoutMs: 45_000 });
        const parsed = parseJsonOutput<JsonObject>(res.stdout);
        const rawResults = asArray(parsed?.results);
        if (rawResults.length > 0) {
          source = "hyperframes-cli";
          results = rawResults.map((entry) => {
            const r = hfRec(entry);
            return {
              name: asString(r.name), type: asString(r.type), title: asString(r.title) || asString(r.name),
              description: asString(r.description), tags: asArray(r.tags).map(String),
              dimensions: r.dimensions ?? null, duration: r.duration ?? null,
            };
          });
        } else if (parsed) {
          source = "hyperframes-cli";
        } else {
          warnings.push("Saída do catálogo CLI vazia; usando catálogo curado embutido.");
        }
      } catch (err) {
        warnings.push(`Catálogo CLI indisponível (${errorMessageOf(err).slice(0, 160)}); usando catálogo curado embutido.`);
      }
    }
    if (results.length === 0) {
      const q = query.toLowerCase();
      results = fallbackCatalog.filter((item) => {
        if (typeFilter && item.type !== typeFilter) return false;
        if (tagFilter && !(item.tags as string[]).some((t) => t.toLowerCase() === tagFilter)) return false;
        if (!q) return true;
        return `${item.name} ${item.title} ${item.description} ${(item.tags as string[]).join(" ")}`.toLowerCase().includes(q);
      });
    }
    const installedNames = new Set<string>();
    const registryDir = runtime?.registryDir;
    if (registryDir) {
      for (const namespace of ["blocks", "components"]) {
        const entries = await readdir(path.join(registryDir, namespace), { withFileTypes: true }).catch(() => []);
        for (const entry of entries) if (entry.isDirectory()) installedNames.add(entry.name);
      }
    }
    for (const item of HYPERFRAMES_CURATED_REGISTRY) if (item.name === "grain-overlay") installedNames.add(item.name);
    const enriched = results.slice(0, limit).map((item) => {
      const itemName = asString(item.name) ?? "";
      return {
        ...item,
        installed: installedNames.has(itemName),
        offlineAvailable: installedNames.has(itemName),
        curated: HYPERFRAMES_CURATED_REGISTRY.some((c) => c.name === itemName),
      };
    });
    return {
      query,
      type: typeFilter || null,
      tag: tagFilter || null,
      source,
      count: enriched.length,
      results: enriched as unknown as JsonObject[],
      installed: [...installedNames].sort(),
      componentRequired: !runtime,
      warnings,
      limitations: [
        "Catálogo pesquisado localmente; telemetria/update-check desabilitados. Itens curados ficam disponíveis offline para criação (ex.: grain-overlay).",
        "Itens não instalados do Registry exigem download no componente para uso offline; nenhum serviço comercial/HeyGen é consultado.",
      ],
    };
  }

  private threeRunCtx(job: JobRow): RunCtxLike {
    return { companyId: job.companyId, agentId: job.agentId ?? null, runId: job.runId ?? null, issueId: job.issueId ?? null, projectId: job.projectId ?? null } as unknown as RunCtxLike;
  }

  private async threeJobSetup(job: JobRow, ctx: JobExecutionContext, label: string): Promise<{ params: Record<string, unknown>; workDir: string; jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal } }> {
    const params = this.jobParams(job);
    const workDir = this.threeJobWorkDir(job);
    await mkdir(workDir, { recursive: true });
    await ctx.report(4, label);
    return { params, workDir, jobCtx: { job, workDir, report: ctx.report.bind(ctx), signal: ctx.signal } };
  }

  private async execThreeCreate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Criando cena Three.js");
    return this.executeThreeCreate(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeEdit(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Editando cena Three.js");
    return this.executeThreeEdit(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeModelImport(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Importando modelo GLB/glTF");
    return this.executeThreeModelImport(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeMaterialApply(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Aplicando material 3D");
    return this.executeThreeMaterialApply(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeEnvironmentSetup(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Configurando ambiente 3D");
    return this.executeThreeEnvironmentSetup(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeLightingSetup(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Configurando iluminação 3D");
    return this.executeThreeLightingSetup(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeCameraAnimate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Animando câmera 3D");
    return this.executeThreeCameraAnimate(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeEffectsApply(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Aplicando efeitos 3D");
    return this.executeThreeEffectsApply(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreePreview(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Gerando prévia Three.js");
    return this.executeThreePreview(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Renderizando Three.js");
    return this.executeThreeRender(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeExport(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Exportando projeto Three.js");
    return this.executeThreeExport(params, this.threeRunCtx(job), jobCtx);
  }
  private async execThreeValidate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.threeJobSetup(job, ctx, "Validando cena Three.js");
    return this.executeThreeValidate(params, this.threeRunCtx(job), jobCtx);
  }

  async threeSceneCreateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.create", TOOLS.threeSceneCreate, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeSceneEditTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.edit", TOOLS.threeSceneEdit, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeModelImportTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.model-import", TOOLS.threeModelImport, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }
  async threeMaterialApplyTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.material-apply", TOOLS.threeMaterialApply, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeEnvironmentSetupTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.environment-setup", TOOLS.threeEnvironmentSetup, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeLightingSetupTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.lighting-setup", TOOLS.threeLightingSetup, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeCameraAnimateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.camera-animate", TOOLS.threeCameraAnimate, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeEffectsApplyTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.effects-apply", TOOLS.threeEffectsApply, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async threeScenePreviewTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.preview", TOOLS.threeScenePreview, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }
  async threeSceneRenderTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.render", TOOLS.threeSceneRender, params, runCtx, { issueId, timeoutMs: 30 * 60_000 });
  }
  async threeSceneExportTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.export", TOOLS.threeSceneExport, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }
  async threeSceneValidateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("three.validate", TOOLS.threeSceneValidate, params, runCtx, { issueId, timeoutMs: 20 * 60_000 });
  }

  // -------------------------------------------------------------------------
  // Landing Page Intelligence & Website Builder (fb28)
  // -------------------------------------------------------------------------

  private landingEditorUrl(projectId: string): string {
    return `/studio?project=${encodeURIComponent(projectId)}&tab=landing`;
  }

  private landingPreviewUrl(projectId: string, companyId: string): string {
    return `/api/squadia/creative/landing/projects/${projectId}/view/${companyId}/index.html`;
  }

  private landingPreviewFiles(doc: LandingDocument): { html: string; css: string; js: string } {
    const rendered = renderLandingSite(doc, { preview: true, assetsDataMode: "placeholder" });
    return { html: rendered.html, css: rendered.css, js: rendered.js };
  }

  private async loadLandingProject(companyId: string, params: Record<string, unknown>): Promise<{ row: StudioProjectRow; doc: LandingDocument; studioDoc: StudioDocument; metaLanding: Record<string, unknown> }> {
    const row = await this.loadStudioProject(companyId, params);
    const studioDoc = normalizeStudioDocument(row.document);
    const metaLanding = lrec(lrec(studioDoc.metadata).landing);
    const rawDoc = metaLanding.document;
    if (!rawDoc || typeof rawDoc !== "object" || lrec(rawDoc).schema !== LANDING_SCHEMA) {
      throw new CreativeError("landing_project_required", `O projeto ${row.id} não é uma landing page (metadata.landing.document ausente/inválido).`);
    }
    const clientFilter = lstr(params.clientId);
    const campaignFilter = lstr(params.campaignId);
    if (row.clientId && clientFilter && row.clientId !== clientFilter) throw new CreativeError("landing_cross_client_forbidden", "Projeto de landing page pertence a outro cliente.");
    if (row.campaignId && campaignFilter && row.campaignId !== campaignFilter) throw new CreativeError("landing_cross_campaign_forbidden", "Projeto de landing page pertence a outra campanha.");
    const doc = normalizeLandingDocument(rawDoc, { name: row.name, createdAt: row.createdAt });
    return { row, doc, studioDoc, metaLanding };
  }

  private studioDocWithLanding(input: { doc: LandingDocument; existing?: StudioDocument | null; files: { html: string; css: string; js: string }; extraMeta?: Record<string, unknown> }): StudioDocument {
    const existing = input.existing ? normalizeStudioDocument(input.existing) : null;
    const prevLanding = existing ? lrec(lrec(existing.metadata).landing) : {};
    const metadata: JsonObject = {
      ...(existing?.metadata ?? {}),
      landing: {
        ...prevLanding,
        schema: LANDING_PROJECT_SCHEMA,
        landingSchema: LANDING_SCHEMA,
        document: input.doc as unknown as JsonObject,
        files: { "index.html": input.files.html, "styles.css": input.files.css, "app.js": input.files.js },
        previewMode: "csp-strict-assets-injected",
        ...(input.extraMeta ?? {}),
      } as JsonObject,
      landingSchema: LANDING_SCHEMA,
      engine: "landing",
      sourceOfTruth: "squadia.landing.v1 (metadata.landing.document) + HTML/CSS/JS estático derivado",
    };
    const defaults = {
      name: input.doc.name,
      kind: "landing" as const,
      width: 1440,
      height: 900,
      fps: 30,
      durationMs: 1000,
      background: input.doc.theme.palette.background,
    };
    return normalizeStudioDocument({
      ...(existing ?? {}),
      name: input.doc.name,
      kind: "landing",
      width: 1440,
      height: 900,
      fps: 30,
      durationMs: 1000,
      background: input.doc.theme.palette.background,
      layers: existing?.layers ?? [],
      tracks: existing?.tracks ?? [],
      audio: existing?.audio ?? [],
      markers: existing?.markers ?? [],
      metadata,
    }, defaults);
  }

  private async persistLandingProject(input: {
    companyId: string;
    existing: StudioProjectRow | null;
    doc: LandingDocument;
    clientId?: string | null;
    campaignId?: string | null;
    createdBy?: string | null;
    note?: string | null;
    status?: string;
    extraMeta?: Record<string, unknown>;
  }): Promise<{ row: StudioProjectRow; doc: LandingDocument; files: { html: string; css: string; js: string } }> {
    let doc = normalizeLandingDocument(input.doc, input.doc);
    assertLandingSecurity(doc);
    doc.updatedAt = nowIso();
    doc.sourceHash = hashLandingDocument(doc);
    const files = this.landingPreviewFiles(doc);
    const studioDoc = this.studioDocWithLanding({
      doc,
      existing: input.existing ? normalizeStudioDocument(input.existing.document) : null,
      files,
      extraMeta: { ...(input.extraMeta ?? {}), sourceHash: doc.sourceHash },
    });
    const row = await this.persistStudioProjectRow({
      companyId: input.companyId,
      existing: input.existing,
      document: studioDoc,
      name: doc.name,
      kind: "landing",
      ...(input.existing ? {} : { clientId: input.clientId ?? null, campaignId: input.campaignId ?? null }),
      ...(input.status ? { status: input.status } : {}),
      createdBy: input.createdBy ?? null,
      note: input.note ?? null,
    });
    return { row, doc, files };
  }

  private async updateLandingProjectMeta(row: StudioProjectRow, patch: Record<string, unknown>, options: { thumbnailArtifactId?: string | null } = {}): Promise<void> {
    const studioDoc = normalizeStudioDocument(row.document);
    const landing = lrec(lrec(studioDoc.metadata).landing);
    const nextLanding = { ...landing, ...patch };
    const nextDoc = normalizeStudioDocument({
      ...studioDoc,
      metadata: { ...studioDoc.metadata, landing: nextLanding as JsonObject },
    }, {
      name: studioDoc.name, kind: "landing", width: studioDoc.width, height: studioDoc.height, fps: studioDoc.fps, durationMs: studioDoc.durationMs, background: studioDoc.background,
    });
    const dbPatch: Partial<StudioProjectRow> = { document: nextDoc as unknown as JsonObject, updatedAt: nowIso() };
    if (options.thumbnailArtifactId !== undefined) dbPatch.thumbnailArtifactId = options.thumbnailArtifactId;
    await this.db.updateStudioProject(row.id, dbPatch);
  }

  private landingBrandLike(doc: LandingDocument): BrandKit {
    const p = doc.theme.palette;
    return {
      id: `landing:${doc.brandName}`,
      companyId: "",
      name: doc.brandName,
      language: doc.language,
      palette: { primary: p.primary, secondary: p.accent, accent: p.accent, background: p.background, surface: p.surface, text: p.ink, muted: p.muted, gradient: [p.primary, p.accent] },
      fonts: { heading: doc.theme.fonts.heading, body: doc.theme.fonts.body },
      logos: [],
      guidelines: doc.artDirection.mood,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private buildLandingScene(doc: LandingDocument): ThreeSceneDocument {
    const p = doc.theme.palette;
    const hero = doc.sections.find((s) => s.type === "hero");
    const finishes = larr(lrec(lrec(lrec(hero?.props).stage).finishes)).map(lrec);
    const firstFinish = finishes[0] ?? {};
    const scene = buildThreeScene({
      name: `${doc.brandName} — 3D interativo`,
      prompt: "produto interativo em estúdio com luz ambiente",
      brief: { product: doc.strategy.product || doc.brandName, productName: doc.brandName },
      brand: this.landingBrandLike(doc),
      template: "product",
      width: 1080,
      height: 1080,
      fps: 30,
      durationSeconds: 8,
      seed: 2027,
      palette: { primary: p.surfaceAlt, secondary: p.muted, accent: p.accent, background: p.background, surface: p.surface, text: p.ink, muted: p.muted },
    });
    scene.overlay = [];
    scene.width = 1080;
    scene.height = 1080;
    scene.camera = { fov: 32, position: [5.4, 2.8, 7.4], target: [0, 1.5, 0], near: 0.05, far: 200 };
    const finishColor = normalizeHexColor(firstFinish.color);
    const bodyMaterial = scene.materials.productbody ?? scene.materials.productBody;
    if (bodyMaterial) {
      const updated = {
        ...bodyMaterial,
        color: finishColor ?? bodyMaterial.color,
        metalness: lnum(firstFinish.metalness) ?? bodyMaterial.metalness ?? 0.3,
        roughness: lnum(firstFinish.roughness) ?? bodyMaterial.roughness ?? 0.45,
      };
      scene.materials.productbody = updated;
      if (scene.materials.productBody && scene.materials.productBody !== updated) delete scene.materials.productBody;
    }
    const normalized = normalizeThreeScene(scene);
    assertThreeSecurity(normalized);
    return normalized;
  }

  private async generateLandingAssetPlansForDoc(companyId: string, doc: LandingDocument, scope: { clientId?: string | null; campaignId?: string | null; createdBy?: string | null }): Promise<{ doc: LandingDocument; generated: number; warnings: string[] }> {
    const plans = buildLandingAssetPlans({
      archetype: doc.archetype,
      brandName: doc.brandName,
      product: doc.strategy.product,
      headline: doc.strategy.valueProposition,
      palette: doc.theme.palette,
      fonts: doc.theme.fonts,
      content: {},
      material: "alumínio",
    });
    let nextDoc = doc;
    let generated = 0;
    const warnings: string[] = [];
    const assets = doc.assets.map((a) => ({ ...a }));
    for (const plan of plans) {
      const idx = assets.findIndex((a) => a.path === plan.path && a.generated === true);
      if (idx < 0) continue;
      const existing = assets[idx]!;
      if (existing.assetId) continue;
      let png: Buffer;
      try {
        png = renderSvgToPng(plan.svg, { width: plan.width, height: plan.height });
        png = await sharp(png).png({ compressionLevel: 9 }).toBuffer();
      } catch (err) {
        throw new CreativeError("landing_asset_generation_failed", `Falha ao gerar ativo original ${plan.path}: ${errorMessageOf(err)}`);
      }
      const saved = await this.assets.save({
        companyId,
        clientId: scope.clientId ?? null,
        campaignId: scope.campaignId ?? null,
        kind: plan.role === "logo" ? "logo" : plan.role === "background" ? "graphic" : "image",
        name: `${doc.brandName} — ${plan.role === "logo" ? "logotipo" : plan.role === "hero" ? "imagem principal" : "imagem editorial"} (${doc.archetype})`,
        description: `Ativo visual original gerado pelo Landing Page Engine para ${doc.name} (${plan.role}).`,
        tags: ["landing-page", "generated", plan.role, doc.archetype, "original-work"],
        bytes: png,
        filename: plan.filename,
        contentType: "image/png",
        provenance: { source: "original-generation", tool: TOOLS.landingPageCreate, engine: "landing", archetype: doc.archetype, landingRole: plan.role },
        license: { type: "original-work", holder: doc.brandName, commercialUse: true, attributionRequired: false },
        metadata: { landingRole: plan.role, archetype: doc.archetype, width: plan.width, height: plan.height, original: true },
        status: "approved",
        approved: true,
        createdBy: scope.createdBy ?? null,
      });
      assets[idx] = {
        ...existing,
        assetId: saved.id,
        filename: saved.filename,
        contentType: saved.contentType,
        sha256: saved.sha256,
        width: plan.width,
        height: plan.height,
      };
      generated += 1;
    }
    nextDoc = normalizeLandingDocument({ ...doc, assets }, doc);
    return { doc: nextDoc, generated, warnings };
  }

  private replaceLandingImagePath(doc: LandingDocument, oldPath: string, newPath: string): LandingDocument {
    const replaceDeep = (value: unknown, depth = 0): unknown => {
      if (typeof value === "string") return value === oldPath ? newPath : value;
      if (depth > 8 || value === null || value === undefined) return value;
      if (Array.isArray(value)) return value.map((v) => replaceDeep(v, depth + 1));
      if (typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = replaceDeep(v, depth + 1);
        return out;
      }
      return value;
    };
    return normalizeLandingDocument({
      ...doc,
      sections: doc.sections.map((s) => ({ ...s, props: replaceDeep(s.props) as JsonObject })),
    }, doc);
  }

  private async applyLandingExplicitAssets(
    companyId: string,
    doc: LandingDocument,
    params: Record<string, unknown>,
    scope: { clientId?: string | null; campaignId?: string | null; createdBy?: string | null },
    brand: BrandKit | null,
  ): Promise<{ doc: LandingDocument; warnings: string[] }> {
    let next = doc;
    const warnings: string[] = [];
    const explicit: Array<{ assetId: string; role: string; alt?: string }> = [];
    const brief = lrec(params.brief);
    for (const entry of [...larr(params.assets), ...larr(brief.assets)]) {
      const r = lrec(entry);
      const id = lfirst(r.assetId, r.id);
      if (id) explicit.push({ assetId: id, role: lfirst(r.role, "media"), alt: lstr(r.alt) || undefined });
    }
    const logoId = lfirst(params.logoAssetId, brief.logoAssetId);
    if (logoId) explicit.unshift({ assetId: logoId, role: "logo" });
    const heroId = lfirst(params.heroAssetId, brief.heroImageAssetId);
    if (heroId) explicit.unshift({ assetId: heroId, role: "hero" });
    // Real company brand kit logo is reused when the page did not bring its own brand logo.
    if (!explicit.some((e) => e.role === "logo") && brand && !brand.id.startsWith("default:")) {
      const logo = brand.logos.find((l) => l.role === "primary") ?? brand.logos[0];
      if (logo) {
        try {
          const bytes = await readFile(logo.filePath);
          const saved = await this.assets.save({
            companyId, clientId: scope.clientId ?? null, campaignId: scope.campaignId ?? null,
            kind: "logo", name: `Logo da marca — ${brand.name}`, description: "Logo do brand kit incluído automaticamente na landing page.",
            tags: ["landing-page", "brand-logo", "auto"], bytes, filename: logo.filename, contentType: logo.contentType,
            provenance: { source: "brand-kit", brandId: brand.id, logoRole: logo.role, tool: TOOLS.landingPageCreate },
            license: { type: "original-work", holder: brand.name, commercialUse: true },
            metadata: { brandId: brand.id, logoRole: logo.role, autoResolved: true },
            status: "approved", approved: true, createdBy: scope.createdBy ?? null,
          });
          explicit.unshift({ assetId: saved.id, role: "logo", alt: `Logotipo de ${brand.name}` });
          warnings.push("Logo do brand kit salvo na biblioteca como ativo aprovado e aplicado à página.");
        } catch (err) {
          warnings.push(`Não foi possível incluir o logo do brand kit automaticamente: ${errorMessageOf(err)}`);
        }
      }
    }
    const replacedPaths = new Set<string>();
    let index = 0;
    for (const entry of explicit) {
      index += 1;
      const asset = await this.db.getAsset(entry.assetId).catch(() => null);
      if (!asset || asset.companyId !== companyId) throw new CreativeError("landing_asset_not_found", `Ativo ${entry.assetId} não encontrado na biblioteca da empresa.`);
      if (asset.status === "archived") throw new CreativeError("landing_asset_archived", `Ativo ${entry.assetId} está arquivado e não pode ser usado.`);
      if (asset.clientId && asset.clientId !== (scope.clientId ?? null)) throw new CreativeError("landing_cross_client_forbidden", `Ativo ${entry.assetId} pertence a outro cliente.`);
      if (asset.campaignId && asset.campaignId !== (scope.campaignId ?? null)) throw new CreativeError("landing_cross_campaign_forbidden", `Ativo ${entry.assetId} pertence a outra campanha.`);
      if (!/^image\//i.test(asset.contentType || "")) throw new CreativeError("landing_asset_unsupported_type", `Ativo ${entry.assetId} não é uma imagem (${asset.contentType || "tipo desconhecido"}).`);
      const ext = path.extname(asset.filename || "") || (asset.contentType === "image/svg+xml" ? ".svg" : asset.contentType === "image/webp" ? ".webp" : asset.contentType === "image/jpeg" ? ".jpg" : ".png");
      const role = entry.role === "product" ? "hero" : entry.role;
      const target = next.assets.find((a) => a.role === role && !replacedPaths.has(a.path))
        ?? (role === "hero" || role === "media" || role === "background" ? next.assets.find((a) => a.role === "media" && !replacedPaths.has(a.path)) : undefined);
      const newPath = target
        ? target.path.replace(/\.[a-z0-9]+$/i, ext)
        : role === "logo" ? `assets/brand/logo-provided${ext}` : `assets/media/provided-${role}-${index}${ext}`;
      const finalPath = next.assets.some((a) => a.path === newPath && a !== target) ? `assets/media/provided-${role}-${index}-${asset.id.slice(0, 6)}${ext}` : newPath;
      const newRef: LandingAssetRef = {
        path: finalPath,
        assetId: asset.id,
        filename: asset.filename,
        contentType: asset.contentType,
        role: target?.role ?? role,
        alt: entry.alt || target?.alt || `Imagem de ${next.brandName}`,
        ...(asset.width ? { width: asset.width } : {}),
        ...(asset.height ? { height: asset.height } : {}),
        sha256: asset.sha256,
      };
      if (target) {
        replacedPaths.add(finalPath);
        const oldPath = target.path;
        const oldRole = target.role;
        next = normalizeLandingDocument({
          ...next,
          assets: next.assets.map((a) => (a.path === oldPath && a.role === oldRole ? newRef : a)),
        }, next);
        if (oldPath !== finalPath) next = this.replaceLandingImagePath(next, oldPath, finalPath);
      } else {
        next = normalizeLandingDocument({ ...next, assets: [...next.assets, newRef] }, next);
        warnings.push(`Ativo ${asset.id} adicionado à biblioteca da página como ${finalPath}, mas nenhuma seção o referenciava.`);
      }
    }
    return { doc: next, warnings };
  }

  private async buildLandingSiteFiles(companyId: string, docInput: LandingDocument, options: {
    preview?: boolean;
    scope?: { clientId?: string | null; campaignId?: string | null };
    leadEndpoint?: string;
    eventsEndpoint?: string;
    publicSiteId?: string;
    includeSource?: boolean;
    includeReadme?: boolean;
    includeNotice?: boolean;
    version?: number;
  } = {}): Promise<{
    doc: LandingDocument;
    files: LandingPublishFile[];
    html: string;
    css: string;
    js: string;
    assetsData: Record<string, { base64: string; contentType: string }>;
    warnings: string[];
    fontFiles: string[];
    hasThree: boolean;
  }> {
    const doc = normalizeLandingDocument(docInput, docInput);
    assertLandingSecurity(doc);
    const warnings: string[] = [];
    const assetsData: Record<string, { base64: string; contentType: string }> = {};
    const files: LandingPublishFile[] = [];
    let totalBytes = 0;
    for (const ref of doc.assets) {
      if (!ref.assetId) throw new CreativeError("landing_asset_unresolved", `Ativo ${ref.path} sem assetId na biblioteca; gere ou vincule o ativo antes de renderizar/exportar.`);
      const asset = await this.db.getAsset(ref.assetId).catch(() => null);
      if (!asset || asset.companyId !== companyId) throw new CreativeError("landing_asset_not_found", `Ativo ${ref.assetId} (${ref.path}) não encontrado na biblioteca da empresa.`);
      if (asset.status === "archived") throw new CreativeError("landing_asset_archived", `Ativo ${ref.assetId} está arquivado e não pode ser usado.`);
      if (asset.clientId && asset.clientId !== (options.scope?.clientId ?? null)) throw new CreativeError("landing_cross_client_forbidden", `Ativo ${ref.assetId} pertence a outro cliente.`);
      if (asset.campaignId && asset.campaignId !== (options.scope?.campaignId ?? null)) throw new CreativeError("landing_cross_campaign_forbidden", `Ativo ${ref.assetId} pertence a outra campanha.`);
      const bytes = await readFile(asset.filePath).catch(() => null);
      if (!bytes) throw new CreativeError("landing_asset_file_missing", `Arquivo do ativo ${ref.path} (${asset.id}) não encontrado no disco.`);
      if (bytes.length > 64 * 1024 * 1024) throw new CreativeError("landing_asset_too_large", `Ativo ${ref.path} excede 64 MB.`);
      totalBytes += bytes.length;
      if (totalBytes > 128 * 1024 * 1024) throw new CreativeError("landing_assets_too_large", "Ativos da página excedem 128 MB no total.");
      const contentType = asset.contentType || ref.contentType || "application/octet-stream";
      assetsData[ref.path] = { base64: bytes.toString("base64"), contentType };
      files.push({ path: ref.path, bytes: new Uint8Array(bytes), contentType });
    }
    const fontsDir = bundledFontDir();
    const usedFontFiles = landingUsedFontFiles(doc);
    for (const file of usedFontFiles) {
      const bytes = await readFile(path.join(fontsDir, file)).catch(() => null);
      if (!bytes) { warnings.push(`Fonte ${file} não encontrada no pacote; fallback do sistema será usado.`); continue; }
      files.push({ path: `assets/fonts/${file}`, bytes: new Uint8Array(bytes), contentType: "font/ttf" });
    }
    let hasThree = false;
    if (landingUsesThreeRuntime(doc)) {
      const { runtimePath } = await this.ensureThreeRuntimeFiles();
      const runtimeBytes = await readFile(runtimePath);
      files.push({ path: `assets/vendor/three/${THREE_RUNTIME_FILE}`, bytes: new Uint8Array(runtimeBytes), contentType: "application/javascript; charset=utf-8" });
      hasThree = true;
    }
    const rendered = renderLandingSite(doc, {
      preview: options.preview === true,
      assetsDataMode: "external",
      ...(options.leadEndpoint ? { leadEndpoint: options.leadEndpoint } : {}),
      ...(options.eventsEndpoint ? { eventsEndpoint: options.eventsEndpoint } : {}),
      ...(options.publicSiteId ? { publicSiteId: options.publicSiteId } : {}),
    });
    const assetsDataScript = `window.__SQUADIA_LANDING_ASSETS__ = ${landingSafeJsonForScript(assetsData)};\n`;
    files.unshift(
      { path: "index.html", bytes: new TextEncoder().encode(rendered.html), contentType: "text/html; charset=utf-8" },
      { path: "styles.css", bytes: new TextEncoder().encode(rendered.css), contentType: "text/css; charset=utf-8" },
      { path: "app.js", bytes: new TextEncoder().encode(rendered.js), contentType: "application/javascript; charset=utf-8" },
      { path: "assets-data.js", bytes: new TextEncoder().encode(assetsDataScript), contentType: "application/javascript; charset=utf-8" },
    );
    if (options.includeSource) {
      files.push({ path: "landing.json", bytes: new TextEncoder().encode(JSON.stringify(landingExportJson(doc), null, 2)), contentType: "application/json; charset=utf-8" });
    }
    if (options.includeReadme) {
      files.push({ path: "README.md", bytes: new TextEncoder().encode(buildLandingSourceReadme(doc, { version: options.version ?? 1, formats: ["html", "css", "js"] })), contentType: "text/markdown; charset=utf-8" });
    }
    if (options.includeNotice) {
      files.push({ path: "NOTICE.txt", bytes: new TextEncoder().encode(buildLandingNotice(doc)), contentType: "text/plain; charset=utf-8" });
    }
    return { doc, files, html: rendered.html, css: rendered.css, js: rendered.js, assetsData, warnings, fontFiles: usedFontFiles, hasThree };
  }

  private async materializeLandingSite(companyId: string, doc: LandingDocument, targetDir: string, options: {
    preview?: boolean;
    scope?: { clientId?: string | null; campaignId?: string | null };
    leadEndpoint?: string;
    eventsEndpoint?: string;
    publicSiteId?: string;
    includeSource?: boolean;
    includeReadme?: boolean;
    includeNotice?: boolean;
    version?: number;
  } = {}): Promise<Awaited<ReturnType<CreativeEngine["buildLandingSiteFiles"]>> & { dir: string }> {
    const built = await this.buildLandingSiteFiles(companyId, doc, options);
    await mkdir(targetDir, { recursive: true });
    const root = path.resolve(targetDir);
    for (const file of built.files) {
      const target = path.resolve(root, file.path);
      if (!target.startsWith(root + path.sep)) throw new CreativeError("landing_invalid_path", `Caminho inválido no pacote: ${file.path}`);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.bytes);
    }
    return { ...built, dir: targetDir };
  }

  private async withLandingBrowser<T>(runtime: HyperframesRuntime, fn: (browser: Record<string, any>) => Promise<T>): Promise<T> {
    const puppeteer = await this.loadRuntimePuppeteer(runtime);
    const browser = await puppeteer.launch({
      executablePath: runtime.chromePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--allow-file-access-from-files", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
    });
    try {
      return await fn(browser as unknown as Record<string, any>);
    } finally {
      await browser.close().catch(() => undefined);
    }
  }

  private async runLandingBrowserSession(input: {
    runtime: HyperframesRuntime;
    siteDir: string;
    workDir: string;
    doc: LandingDocument;
    viewports: Array<{ name: string; width: number; height: number }>;
    collectMetrics: boolean;
    formTest: boolean;
    pdfPath?: string | null;
    prefix: string;
  }): Promise<{
    pages: Array<{ viewportName: string; screenshotPath: string; buffer: Buffer; metrics?: LandingBrowserMetrics; consoleErrors: number; failedRequests: number }>;
    formTest: Record<string, unknown> | null;
    pdfPath: string | null;
  }> {
    // ?variant=a keeps audit/render deterministic on the canonical page even when A/B tests exist.
    const fileUrl = `${pathToFileURL(path.join(input.siteDir, "index.html")).href}?variant=a`;
    return this.withLandingBrowser(input.runtime, async (browser) => {
      const pages: Array<{ viewportName: string; screenshotPath: string; buffer: Buffer; metrics?: LandingBrowserMetrics; consoleErrors: number; failedRequests: number }> = [];
      for (const vp of input.viewports) {
        const page = await browser.newPage();
        let consoleErrors = 0;
        let failedRequests = 0;
        try {
          await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1 });
          page.on("console", (msg: Record<string, any>) => { try { if (msg.type() === "error") consoleErrors += 1; } catch { /* ignore */ } });
          page.on("pageerror", () => { consoleErrors += 1; });
          page.on("requestfailed", (req: Record<string, any>) => {
            try {
              const url = String(req.url() || "");
              if (!/^https?:/i.test(url)) failedRequests += 1;
            } catch { /* ignore */ }
          });
          if (typeof page.setRequestInterception === "function") {
            await page.setRequestInterception(true).catch(() => undefined);
            page.on("request", (req: Record<string, any>) => {
              try {
                if (/^https?:/i.test(String(req.url() || ""))) req.abort().catch(() => undefined);
                else req.continue().catch(() => undefined);
              } catch { /* ignore */ }
            });
          }
          await page.goto(fileUrl, { waitUntil: "load", timeout: 45_000 });
          await page.evaluate("document.fonts && document.fonts.ready ? document.fonts.ready.then(function(){ return true; }) : true").catch(() => undefined);
          // Scroll through the page so lazy images and scroll-reveal sections are loaded before metrics/screenshot.
          await page.evaluate(`(async () => {
            try { document.documentElement.style.scrollBehavior = "auto"; } catch (e) {}
            await new Promise((resolve) => {
              let y = 0;
              const step = Math.max(320, Math.floor((window.innerHeight || 900) * 0.8));
              const total = Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement ? document.documentElement.scrollHeight : 0);
              const timer = window.setInterval(() => {
                y += step;
                window.scrollTo(0, y);
                if (y >= total + step) { window.clearInterval(timer); resolve(true); }
              }, 35);
            });
            await Promise.all(Array.from(document.images).filter((img) => !img.complete).map((img) => new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
              setTimeout(resolve, 2500);
            })));
            window.scrollTo(0, 0);
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            await new Promise((resolve) => setTimeout(resolve, 160));
            return true;
          })()`).catch(() => undefined);
          if (input.doc.archetype === "three-d" && input.doc.scene3d) {
            await page.waitForFunction("Boolean(window.__SQUADIA_LANDING_CONTROLLER__) || Boolean(window.__SQUADIA_LANDING_PREVIEW__)", { timeout: 25_000, polling: 200 }).catch(() => undefined);
          }
          await new Promise((resolve) => setTimeout(resolve, input.doc.archetype === "three-d" ? 900 : 350));
          const screenshotPath = path.join(input.workDir, `${input.prefix}-${vp.name}.png`);
          const shot = await page.screenshot({ path: screenshotPath, fullPage: true, type: "png" });
          const buffer = Buffer.isBuffer(shot) ? shot : Buffer.from(shot as Uint8Array);
          let metrics: LandingBrowserMetrics | undefined;
          if (input.collectMetrics) {
            const raw = await page.evaluate(LANDING_BROWSER_AUDIT_SCRIPT) as Record<string, unknown>;
            metrics = {
              ...(raw as unknown as LandingBrowserMetrics),
              viewport: { name: vp.name, width: vp.width, height: vp.height },
              consoleErrors,
              failedRequests,
            };
          }
          pages.push({ viewportName: vp.name, screenshotPath, buffer, ...(metrics ? { metrics } : {}), consoleErrors, failedRequests });
        } finally {
          await page.close().catch(() => undefined);
        }
      }
      let formTest: Record<string, unknown> | null = null;
      if (input.formTest) {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
          await page.goto(fileUrl, { waitUntil: "load", timeout: 45_000 });
          await new Promise((resolve) => setTimeout(resolve, 250));
          formTest = await page.evaluate(LANDING_FORM_TEST_SCRIPT) as Record<string, unknown>;
        } catch (err) {
          formTest = { ok: false, error: errorMessageOf(err) };
        } finally {
          await page.close().catch(() => undefined);
        }
      }
      let pdfPath: string | null = null;
      if (input.pdfPath) {
        const page = await browser.newPage();
        try {
          await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
          await page.goto(fileUrl, { waitUntil: "load", timeout: 45_000 });
          await new Promise((resolve) => setTimeout(resolve, 300));
          await page.pdf({ path: input.pdfPath, format: "A4", printBackground: true, margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" } });
          pdfPath = input.pdfPath;
        } catch (err) {
          this.logger.warn(`PDF da landing page falhou (seguindo sem PDF): ${errorMessageOf(err)}`);
        } finally {
          await page.close().catch(() => undefined);
        }
      }
      return { pages, formTest, pdfPath };
    });
  }

  private async buildLandingContactSheet(entries: Array<{ viewportName: string; screenshotPath: string; buffer: Buffer }>, outPath: string): Promise<Buffer | null> {
    try {
      const specs: Array<{ name: string; w: number; h: number; buffer: Buffer }> = [];
      for (const entry of entries) {
        const targetWidth = entry.viewportName === "desktop" ? 760 : entry.viewportName === "tablet" ? 420 : 220;
        const resized = await sharp(entry.buffer).resize({ width: targetWidth, withoutEnlargement: false }).png().toBuffer();
        const meta = await sharp(resized).metadata();
        const w = meta.width ?? targetWidth;
        const h = Math.min(2600, meta.height ?? 900);
        const cropped = (meta.height ?? 0) > h
          ? await sharp(resized).extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer()
          : resized;
        specs.push({ name: entry.viewportName, w, h, buffer: cropped });
      }
      if (specs.length === 0) return null;
      const pad = 24;
      const width = specs.reduce((sum, s) => sum + s.w + pad, pad);
      const height = Math.max(...specs.map((s) => s.h)) + pad * 2;
      const composites: Array<{ input: Buffer; left: number; top: number }> = [];
      let left = pad;
      for (const spec of specs) {
        composites.push({ input: spec.buffer, left, top: pad });
        left += spec.w + pad;
      }
      const sheet = await sharp({ create: { width, height, channels: 3, background: "#e9e6df" } })
        .composite(composites)
        .png({ compressionLevel: 9 })
        .toBuffer();
      await writeFile(outPath, sheet);
      return sheet;
    } catch (err) {
      this.logger.warn(`Folha de contato da landing page falhou: ${errorMessageOf(err)}`);
      return null;
    }
  }

  private async runLandingAuditInternal(input: {
    companyId: string;
    row: StudioProjectRow;
    doc: LandingDocument;
    params: Record<string, unknown>;
    workDir: string;
    job: JobRow;
    issueId: string | null;
    registerArtifacts: boolean;
    toolName: string;
    signal?: AbortSignal;
    reportProgress?: (p: number, l: string) => Promise<void>;
  }): Promise<{
    report: JsonObject;
    checks: LandingAuditCheck[];
    metrics: LandingBrowserMetrics[];
    screenshots: LandingScreenshotMetrics[];
    formTest: Record<string, unknown> | null;
    visual: Record<string, unknown>;
    artifacts: JsonObject[];
    reportArtifact: JsonObject | null;
    desktopArtifactId: string | null;
  }> {
    const { companyId, row, job, params, workDir } = input;
    const reportProg = async (p: number, l: string) => { if (input.reportProgress) await input.reportProgress(p, l).catch(() => undefined); };
    let doc = normalizeLandingDocument(input.doc, input.doc);
    await reportProg(6, "Auditoria estática (SEO, acessibilidade, segurança, anti-slop, copy)");
    const staticRendered = renderLandingSite(doc, { preview: false, assetsDataMode: "placeholder" });
    const staticAudit = auditLandingStatic(doc, { html: staticRendered.html, css: staticRendered.css, js: staticRendered.js });
    const checks: LandingAuditCheck[] = [...staticAudit.checks];
    const metrics: LandingBrowserMetrics[] = [];
    const screenshots: LandingScreenshotMetrics[] = [];
    const artifacts: JsonObject[] = [];
    let formTest: Record<string, unknown> | null = null;
    let visual: Record<string, unknown> = { deterministic: null, multimodal: null };
    const limitations: string[] = [...staticAudit.limitations];
    await reportProg(16, "Materializando página isolada para auditoria em navegador headless");
    const siteDir = path.join(workDir, `landing-audit-site-${newId().slice(0, 6)}`);
    const built = await this.materializeLandingSite(companyId, doc, siteDir, { preview: true, scope: { clientId: row.clientId, campaignId: row.campaignId } });
    const runtime = await this.components.resolveHyperframes().catch(() => null);
    let visionInfo: { available: boolean; summary?: Record<string, unknown>; reason?: string; providerId?: string | null; text?: string } | null = null;
    if (!runtime) {
      checks.push({ id: "browser.audit_unavailable", category: "performance", status: "warn", severity: "minor", message: "Componente HyperFrames/Chromium ausente: auditoria de navegador não executada; apenas verificações estáticas." });
      limitations.push("Navegador headless indisponível porque o componente HyperFrames não está instalado.");
    } else {
      await reportProg(28, "Renderizando em Chromium headless (desktop, tablet, mobile)");
      const session = await this.runLandingBrowserSession({
        runtime, siteDir, workDir, doc, prefix: "landing-audit", collectMetrics: true, formTest: true,
        viewports: [{ name: "desktop", width: 1440, height: 900 }, { name: "tablet", width: 834, height: 1112 }, { name: "mobile", width: 390, height: 844 }],
      });
      for (const entry of session.pages) {
        if (entry.metrics) {
          metrics.push(entry.metrics);
          checks.push(...buildBrowserAuditChecks(entry.metrics));
        }
        const shotMetrics = await analyzeLandingScreenshot(entry.buffer, doc, entry.viewportName, entry.screenshotPath);
        screenshots.push(shotMetrics);
      }
      formTest = session.formTest;
      checks.push(...buildFormFunctionalChecks(formTest));
      // Optional multimodal review (real provider through Provider Gateway).
      const wantsVision = params.visualReview !== false && params.authorizeSpend === true && screenshots.length > 0;
      if (wantsVision) {
        const config = await this.loadConfig(companyId);
        const vision = await this.buildVisionContext(config, companyId, job.id, workDir, input.signal, true, lstr(params.visionProvider) || null);
        if (vision.available && vision.call) {
          const desktopEntry = session.pages.find((p) => p.viewportName === "desktop") ?? session.pages[0];
          if (desktopEntry) {
            try {
              await reportProg(66, "Revisão multimodal da landing page (Provider Gateway)");
              const result = await vision.call({
                systemPrompt: "Você é um diretor de criação e CRO sênior. Avalie a landing page com rigor, sem inventar dados. Responda apenas com JSON válido.",
                prompt: `Avalie a landing page "${doc.name}" (${doc.archetype}) a partir do screenshot desktop. Retorne JSON válido com: {"overall": 0-100, "aesthetic": 0-100, "brandFidelity": 0-100, "hierarchy": 0-100, "legibility": 0-100, "originality": 0-100, "antiSlop": 0-100, "conversionClarity": 0-100, "issues": ["..."], "strengths": ["..."]}. Critérios: identidade visual própria, hierarquia, legibilidade, ausência de clichês/aparência genérica de IA, clareza de CTA e coerência com o segmento.`,
                imageBuffer: desktopEntry.buffer,
                contentType: "image/png",
              });
              const summary = lrec(result.parsed ?? {});
              visionInfo = { available: true, providerId: vision.providerId ?? null, summary, text: result.text.slice(0, 1200) };
              visual = { deterministic: screenshots, multimodal: visionInfo };
            } catch (err) {
              visionInfo = { available: false, reason: `Revisão multimodal falhou: ${errorMessageOf(err)}` };
              visual = { deterministic: screenshots, multimodal: visionInfo };
            }
          }
        } else {
          visionInfo = { available: false, reason: vision.reason ?? "Provedor multimodal indisponível." };
          visual = { deterministic: screenshots, multimodal: visionInfo };
        }
      } else {
        visionInfo = { available: false, reason: params.authorizeSpend === true ? "Revisão multimodal desabilitada." : "Revisão multimodal não autorizada (authorizeSpend=true e provedor de visão configurado são necessários)." };
        visual = { deterministic: screenshots, multimodal: visionInfo };
      }
      checks.push(...buildVisualAuditChecks(screenshots, visionInfo));
      if (input.registerArtifacts) {
        await reportProg(82, "Registrando screenshots da auditoria no Artifact Manager");
        for (const entry of session.pages) {
          try {
            const registered = await this.artifacts.registerFile({
              sourcePath: entry.screenshotPath,
              filename: sanitizeFilename(`${slugFromFilename(row.name)}-audit-${entry.viewportName}.png`, "landing-audit", ".png"),
              contentType: "image/png",
              context: { companyId, issueId: input.issueId, jobId: job.id, runId: job.runId ?? null, agentId: job.agentId ?? null },
              metadata: { tool: input.toolName, engine: "landing", projectId: row.id, projectVersion: row.version, viewport: entry.viewportName, kind: "landing-audit-screenshot", sourceHash: doc.sourceHash ?? null },
            });
            artifacts.push(artifactSummary(registered));
          } catch (err) {
            this.logger.warn(`Falha ao registrar screenshot de auditoria: ${errorMessageOf(err)}`);
          }
        }
      }
    }
    visual = { ...visual, deterministic: screenshots.length > 0 ? screenshots : null, multimodal: visionInfo };
    await reportProg(90, "Consolidando relatório de qualidade");
    const report = buildAuditReport({
      projectId: row.id,
      version: row.version,
      doc,
      checks,
      threshold: lnum(params.threshold) ?? 85,
      visual,
      browser: runtime ? { viewports: metrics.map((m) => ({ viewport: m.viewport, horizontalOverflow: m.horizontalOverflow, documentWidth: m.documentWidth, domNodes: m.domNodes, totalTransferBytes: m.totalTransferBytes, contrastTested: m.contrast.tested, contrastFailures: m.contrast.failures.length, smallTapTargets: m.smallTapTargets.length, consoleErrors: m.consoleErrors, failedRequests: m.failedRequests, domContentLoadedMs: m.domContentLoadedMs, loadMs: m.loadMs, title: m.title, descriptionLength: m.description.length, h1Count: m.h1Count, forms: m.forms, renderedTextLength: m.renderedTextLength })) } : null,
      screenshots: screenshots.map((s) => ({ viewport: s.viewport, width: s.width, height: s.height, mean: s.mean, stddev: s.stddev, nonBlank: s.nonBlank, dominantColors: s.dominantColors, brandColorCoverage: s.brandColorCoverage })),
      formTest,
      artifacts: { screenshots: artifacts },
      limitedTools: !runtime ? ["Chromium/HyperFrames ausente"] : undefined,
    }) as JsonObject;
    let reportArtifact: JsonObject | null = null;
    if (input.registerArtifacts) {
      try {
        const reportPath = path.join(workDir, `landing-audit-report-${row.id.slice(0, 8)}-v${row.version}.json`);
        await writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");
        const registered = await this.artifacts.registerFile({
          sourcePath: reportPath,
          filename: sanitizeFilename(`${slugFromFilename(row.name)}-audit-v${row.version}.json`, "landing-audit", ".json"),
          contentType: "application/json",
          context: { companyId, issueId: input.issueId, jobId: job.id, runId: job.runId ?? null, agentId: job.agentId ?? null },
          metadata: { tool: input.toolName, engine: "landing", projectId: row.id, projectVersion: row.version, kind: "landing-audit-report", passed: lrec(report).passed === true, overall: lrec(lrec(report).scores).overall ?? null, sourceHash: doc.sourceHash ?? null },
        });
        reportArtifact = artifactSummary(registered);
        report.artifacts = { screenshots: artifacts, report: reportArtifact };
        report.reportArtifactId = reportArtifact.artifactId ?? reportArtifact.id ?? null;
      } catch (err) {
        this.logger.warn(`Falha ao registrar relatório de auditoria: ${errorMessageOf(err)}`);
      }
      const desktopArtifact = artifacts.find((a) => lrec(a.metadata).viewport === "desktop");
      const desktopArtifactId = lfirst(lrec(desktopArtifact).artifactId, lrec(desktopArtifact).id) || null;
      await this.updateLandingProjectMeta(row, {
        lastAudit: {
          checkedAt: lstr(lrec(report).checkedAt),
          passed: lrec(report).passed === true,
          threshold: lnum(lrec(report).threshold) ?? 85,
          scores: lrec(report).scores as JsonObject,
          criticalFailures: larr(lrec(report).criticalFailures).slice(0, 8),
          reportArtifactId: report.reportArtifactId ?? null,
        } as JsonObject,
      }, desktopArtifactId ? { thumbnailArtifactId: desktopArtifactId } : {}).catch((err) => this.logger.warn(`Falha ao atualizar metadados de auditoria: ${errorMessageOf(err)}`));
      if (desktopArtifactId) {
        return { report, checks, metrics, screenshots, formTest, visual, artifacts, reportArtifact, desktopArtifactId };
      }
      return { report, checks, metrics, screenshots, formTest, visual, artifacts, reportArtifact, desktopArtifactId: null };
    }
    return { report, checks, metrics, screenshots, formTest, visual, artifacts, reportArtifact, desktopArtifactId: null };
  }

  // --- Landing Page execution methods ---

  private async executeLandingCreate(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const brand = await getBrandKit(this.db, companyId).catch(() => null);
    const clientId = lstr(params.clientId) || null;
    const campaignId = lstr(params.campaignId) || null;
    const brief = lrec(params.brief);
    const archetypeParam = lfirst(params.archetype, params.template);
    const prompt = lfirst(params.prompt, brief.objective, brief.prompt);
    if (!prompt && !lstr(params.name) && Object.keys(brief).length === 0) {
      throw new CreativeError("landing_brief_required", "Descreva o objetivo da página (prompt) ou envie o briefing estruturado (brief).");
    }
    await report(6, "Analisando briefing, marca, público e referências");
    let referenceGuidance: Record<string, unknown> | null = null;
    let referenceAnalysisId: string | null = lstr(params.referenceAnalysisId) || null;
    if (referenceAnalysisId) {
      const mem = await this.memory.get(companyId, referenceAnalysisId).catch(() => null);
      if (mem && this.memory.isVisible(mem, { companyId, clientId, campaignId })) {
        const analysis = lrec(lrec(mem.content).analysis ?? mem.content);
        referenceGuidance = {
          analysisId: referenceAnalysisId,
          summary: lfirst(analysis.name, mem.name),
          learnFrom: larr(analysis.learnFrom),
          recommendedArtDirection: lrec(analysis.recommendedArtDirection),
        };
      } else {
        referenceAnalysisId = null;
      }
    }
    await report(18, "Definindo estratégia, arquitetura de informação e direção de arte");
    let doc = createLandingDocument({
      companyId, brand, archetype: archetypeParam, template: archetypeParam, prompt, name: lstr(params.name),
      brief: { ...brief, ...(lstr(params.objective) ? { objective: lstr(params.objective) } : {}) },
      palette: lrec(params.palette), fonts: lrec(params.fonts), logoAssetId: lstr(params.logoAssetId) || undefined,
      assets: larr(params.assets).map(lrec), referenceAssetIds: larr(params.referenceAssetIds).map(String),
      referenceAnalysisId, referenceGuidance, clientId, campaignId,
    });
    doc = normalizeLandingDocument(doc, doc);
    const scope = { clientId, campaignId, createdBy: runCtx.agentId ?? null };
    await report(34, "Resolvendo ativos fornecidos e gerando ativos visuais originais");
    const explicit = await this.applyLandingExplicitAssets(companyId, doc, params, scope, brand);
    doc = explicit.doc;
    const generatedAssets = await this.generateLandingAssetPlansForDoc(companyId, doc, scope);
    doc = generatedAssets.doc;
    if (doc.archetype === "three-d") {
      await report(50, "Construindo cena Three.js local para o palco 3D interativo");
      const scene = this.buildLandingScene(doc);
      doc = normalizeLandingDocument({ ...doc, scene3d: scene as unknown as JsonObject }, doc);
    }
    await report(68, "Renderizando template HTML/CSS/JS e validando segurança");
    assertLandingSecurity(doc);
    const security = scanLandingSecurity(doc);
    const persisted = await this.persistLandingProject({
      companyId, existing: null, doc, clientId, campaignId, createdBy: runCtx.agentId ?? null,
      note: "landing:create", extraMeta: { lastAction: "create", archetype: doc.archetype, ...(referenceAnalysisId ? { referenceAnalysisId } : {}) },
    });
    doc = persisted.doc;
    const summary = summarizeLandingDocument(doc);
    let memoryId: string | null = null;
    if (params.saveMemory !== false) {
      try {
        const mem = await this.memory.save({
          companyId, clientId, campaignId, kind: "campaign",
          name: `Landing: ${doc.name}`.slice(0, 160),
          description: (doc.strategy.valueProposition || doc.strategy.objective).slice(0, 400),
          tags: ["landing-page", doc.archetype, doc.artDirection.id, "strategy", "art-direction"],
          scope: clientId ? "client" : campaignId ? "campaign" : "company",
          content: {
            schema: LANDING_SCHEMA,
            archetype: doc.archetype,
            brandName: doc.brandName,
            artDirection: doc.artDirection,
            theme: { palette: doc.theme.palette, fonts: doc.theme.fonts, dark: doc.theme.dark },
            strategy: { objective: doc.strategy.objective, audience: doc.strategy.audience, valueProposition: doc.strategy.valueProposition, objections: doc.strategy.objections, conversion: doc.strategy.conversion },
            sections: doc.sections.map((s) => ({ id: s.id, type: s.type, variant: s.variant, purpose: s.purpose })),
            sourceHash: doc.sourceHash,
          } as unknown as JsonObject,
          assetId: doc.assets.find((a) => a.role === "logo")?.assetId ?? null,
          referenceAssetIds: doc.assets.map((a) => a.assetId).filter((id): id is string => Boolean(id)).slice(0, 6),
          approved: true,
          createdBy: runCtx.agentId ?? null,
        });
        memoryId = mem.id;
      } catch (err) {
        this.logger.warn(`Creative Memory da landing não foi salva: ${errorMessageOf(err)}`);
      }
    }
    await report(96, "Landing page versionada no Creative Studio");
    return {
      projectId: persisted.row.id,
      studioProjectId: persisted.row.id,
      name: doc.name,
      version: persisted.row.version,
      engine: "landing",
      schema: LANDING_SCHEMA,
      archetype: doc.archetype,
      brandName: doc.brandName,
      artDirection: doc.artDirection as unknown as JsonObject,
      theme: doc.theme as unknown as JsonObject,
      strategy: doc.strategy as unknown as JsonObject,
      summary,
      sections: doc.sections.map((s) => ({ id: s.id, type: s.type, variant: s.variant, label: s.label, purpose: s.purpose })) as unknown as JsonObject[],
      forms: doc.forms.map((f) => ({ id: f.id, name: f.name, mode: f.mode, steps: f.steps.length })) as unknown as JsonObject[],
      seo: doc.seo as unknown as JsonObject,
      assets: doc.assets as unknown as JsonObject[],
      assetsGenerated: generatedAssets.generated,
      memoryId,
      previewUrl: this.landingPreviewUrl(persisted.row.id, companyId),
      editorUrl: this.landingEditorUrl(persisted.row.id),
      sourceHash: doc.sourceHash,
      security: security as unknown as JsonObject,
      warnings: [...explicit.warnings, ...generatedAssets.warnings],
      nextSteps: [
        "Abra o preview responsivo no Studio (desktop/tablet/mobile) ou chame creative_landing_page_preview.",
        "Audite com creative_landing_page_audit, otimize com creative_landing_page_optimize e edite incrementalmente com creative_landing_page_edit.",
        "Exporte com creative_landing_page_export (ZIP estático/HTML/React/Astro/JSON) e publique com creative_landing_page_publish (local ou provedor autorizado).",
      ],
      limitations: [
        "O código gerado é HTML5/CSS/JS estático sem frameworks de terceiros; React/Astro são exportações de projeto-fonte que exigem npm install/build.",
        "Provas sociais, métricas de clientes, certificações e depoimentos nunca são inventados; só entram quando fornecidos e verificados no briefing.",
        "Publicação externa exige autorização explícita e credenciais via cofre de segredos; o adaptador local funciona sem credenciais.",
      ],
    };
  }

  private async executeLandingEdit(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadLandingProject(companyId, params);
    let ops = larr(params.operations).map((entry) => ({ ...lrec(entry) })).filter((entry) => lstr(entry.type));
    const rollbackRaw = lnum(params.rollbackVersion) ?? lnum(ops.find((o) => lstr(o.type) === "rollback_version")?.version);
    if (rollbackRaw !== undefined) {
      await report(20, `Restaurando versão ${Math.round(rollbackRaw)} da landing page`);
      const versions = await this.db.listStudioVersions(row.id, companyId, 200);
      const target = versions.find((v) => v.version === Math.round(rollbackRaw));
      if (!target) throw new CreativeError("landing_version_not_found", `Versão ${rollbackRaw} não encontrada para o projeto ${row.id}.`);
      const targetStudio = normalizeStudioDocument(target.document);
      const targetLanding = lrec(lrec(targetStudio.metadata).landing);
      if (lrec(targetLanding.document).schema !== LANDING_SCHEMA) throw new CreativeError("landing_version_invalid", `A versão ${target.version} não contém um documento squadia.landing.v1 válido.`);
      const restoredDoc = normalizeLandingDocument(targetLanding.document, { name: row.name, createdAt: row.createdAt });
      const persisted = await this.persistLandingProject({
        companyId, existing: row, doc: restoredDoc, note: `landing:rollback:v${target.version}`,
        extraMeta: { lastAction: "rollback", restoredFrom: target.version },
      });
      const summary = summarizeLandingDocument(persisted.doc);
      await report(96, "Versão restaurada");
      return {
        projectId: row.id, studioProjectId: row.id, version: persisted.row.version, restoredFrom: target.version,
        engine: "landing", schema: LANDING_SCHEMA, sourceHash: persisted.doc.sourceHash, docHash: hashLandingDocument(persisted.doc),
        previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id), summary,
        warnings: ["Rollback cria uma nova versão com o conteúdo da versão escolhida; o histórico anterior permanece intacto."],
      };
    }
    await report(16, "Planejando edição incremental");
    const instruction = lstr(params.instruction);
    if (instruction) {
      const parsed = parseLandingInstruction(instruction, doc);
      if (parsed.length > 0) ops = [...ops, ...parsed];
      else if (ops.length === 0) {
        throw new CreativeError("landing_edit_unrecognized", "Instrução não reconhecida. Use operations estruturadas (update_section, set_cta, set_theme, set_seo, set_integrations, set_form, reorder_sections, move_section, add_section, remove_section) ou instruções como 'troque o título para \"...\"', 'cor primária #0B6B55', 'remova a seção FAQ', 'mova a seção planos para cima'.");
      }
    }
    if (ops.length === 0) throw new CreativeError("landing_edit_noop", "Informe operations ou instruction para editar a landing page.");
    const applied = applyLandingEdits(doc, ops);
    const nextDoc = applied.doc;
    if (hashLandingDocument(nextDoc) === hashLandingDocument(doc)) {
      return { projectId: row.id, studioProjectId: row.id, version: row.version, engine: "landing", schema: LANDING_SCHEMA, changed: [], preserved: applied.preserved, warnings: [...applied.warnings, "Nenhuma alteração efetiva no documento; versão mantida."], sourceHash: doc.sourceHash, previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id), summary: summarizeLandingDocument(doc) };
    }
    await report(58, "Persistindo nova versão da landing page");
    const persisted = await this.persistLandingProject({
      companyId, existing: row, doc: nextDoc, note: lstr(params.note) || `landing:edit:${ops.map((o) => lstr(o.type)).join(",").slice(0, 80)}`,
      extraMeta: { lastAction: "edit", lastChanged: applied.changed.slice(0, 20) },
    });
    const summary = summarizeLandingDocument(persisted.doc);
    await report(96, "Edição incremental versionada");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "landing", schema: LANDING_SCHEMA,
      sourceHash: persisted.doc.sourceHash, changed: applied.changed as unknown as JsonObject[], preserved: applied.preserved as unknown as JsonObject,
      operationCount: ops.length, warnings: applied.warnings, summary,
      previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id),
      limitations: ["A edição é incremental: seções/campos não citados permanecem intactos; versões anteriores podem ser restauradas com rollbackVersion."],
    };
  }

  private async executeLandingPreview(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadLandingProject(companyId, params);
    const runtime = await this.components.resolveHyperframes().catch(() => null);
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `landing-preview-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    await report(12, "Materializando preview isolado (CSP estrita, sem rede)");
    const files = this.landingPreviewFiles(doc);
    await this.updateLandingProjectMeta(row, { files, sourceHash: doc.sourceHash, lastPreviewAt: nowIso() }).catch(() => undefined);
    const siteDir = path.join(workDir, `landing-preview-site-${newId().slice(0, 6)}`);
    await this.materializeLandingSite(companyId, doc, siteDir, { preview: true, scope: { clientId: row.clientId, campaignId: row.campaignId } });
    let screenshotArtifact: JsonObject | null = null;
    let screenshotPath: string | null = null;
    let warnings: string[] = [];
    if (runtime) {
      await report(40, "Capturando screenshot real do preview em Chromium headless");
      const viewportParam = lstr(params.viewport);
      const viewports = viewportParam === "mobile" ? [{ name: "mobile", width: 390, height: 844 }] : viewportParam === "tablet" ? [{ name: "tablet", width: 834, height: 1112 }] : [{ name: "desktop", width: 1440, height: 900 }];
      const session = await this.runLandingBrowserSession({ runtime, siteDir, workDir, doc, viewports, collectMetrics: false, formTest: false, prefix: "landing-preview" });
      const shot = session.pages[0];
      if (shot) {
        screenshotPath = shot.screenshotPath;
        try {
          const registered = await this.artifacts.registerFile({
            sourcePath: shot.screenshotPath,
            filename: sanitizeFilename(`${slugFromFilename(row.name)}-preview.png`, "landing-preview", ".png"),
            contentType: "image/png",
            context: { companyId, issueId: jobCtx?.job.issueId ?? null, jobId: jobCtx?.job.id ?? null, runId: jobCtx?.job.runId ?? null, agentId: jobCtx?.job.agentId ?? null },
            metadata: { tool: TOOLS.landingPagePreview, engine: "landing", projectId: row.id, projectVersion: row.version, kind: "landing-preview", sourceHash: doc.sourceHash ?? null },
          });
          screenshotArtifact = artifactSummary(registered);
        } catch (err) {
          warnings.push(`Screenshot do preview não registrado: ${errorMessageOf(err)}`);
        }
      }
    } else {
      warnings.push("Componente HyperFrames/Chromium ausente: preview URL disponível, screenshot real não capturado.");
    }
    const summary = summarizeLandingDocument(doc);
    await report(96, "Preview da landing page pronto");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
      sourceHash: doc.sourceHash, previewUrl: this.landingPreviewUrl(row.id, companyId),
      editorUrl: this.landingEditorUrl(row.id), previewMode: "iframe CSP estrita (connect-src none / form-action none / sem APIs Tauri), assets injetados server-side",
      viewports: [{ name: "desktop", width: 1440, height: 900 }, { name: "tablet", width: 834, height: 1112 }, { name: "mobile", width: 390, height: 844 }],
      screenshot: screenshotArtifact, screenshotPath, warnings, summary,
      browserAvailable: Boolean(runtime),
      limitations: [
        "No preview, formulários e CTAs de envio operam em modo de prévia (validam e mostram sucesso sem enviar dados/rede) e o runtime não faz requisições externas.",
        "O preview usa o mesmo HTML/CSS/JS e o mesmo documento da versão atual; render/export/publish derivam do mesmo sourceHash.",
      ],
    };
  }

  private async executeLandingRender(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc, metaLanding } = await this.loadLandingProject(companyId, params);
    const runtime = await this.requireHyperframesRuntime();
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `landing-render-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    await report(8, "Materializando site estático para render real");
    const siteDir = path.join(workDir, `landing-render-site-${newId().slice(0, 6)}`);
    const built = await this.materializeLandingSite(companyId, doc, siteDir, { preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId } });
    const wanted = larr(params.viewports).map(String).filter((v) => ["desktop", "tablet", "mobile"].includes(v));
    const allViewports = [{ name: "desktop", width: 1440, height: 900 }, { name: "tablet", width: 834, height: 1112 }, { name: "mobile", width: 390, height: 844 }];
    const viewports = wanted.length > 0 ? allViewports.filter((v) => wanted.includes(v.name)) : allViewports;
    const formats = larr(params.formats).map(String).filter(Boolean);
    const wantsPdf = formats.includes("pdf") || params.pdf === true;
    const pdfPath = wantsPdf ? path.join(workDir, `${slugFromFilename(row.name)}-landing-v${row.version}.pdf`) : null;
    await report(20, "Renderizando screenshots em Chromium headless (desktop/tablet/mobile)");
    const session = await this.runLandingBrowserSession({ runtime, siteDir, workDir, doc, viewports, collectMetrics: false, formTest: false, pdfPath, prefix: `landing-render-v${row.version}` });
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const artifacts: JsonObject[] = [];
    const screenshots: JsonObject[] = [];
    const ctx = { companyId, issueId, jobId: jobCtx?.job.id ?? null, runId: jobCtx?.job.runId ?? null, agentId: jobCtx?.job.agentId ?? null };
    await report(62, "Registrando screenshots e folha de contato no Artifact Manager");
    for (const entry of session.pages) {
      let artifact: JsonObject | null = null;
      try {
        const registered = await this.artifacts.registerFile({
          sourcePath: entry.screenshotPath,
          filename: sanitizeFilename(`${slugFromFilename(row.name)}-v${row.version}-${entry.viewportName}.png`, "landing", ".png"),
          contentType: "image/png",
          context: ctx,
          metadata: { tool: TOOLS.landingPageRender, engine: "landing", projectId: row.id, projectVersion: row.version, viewport: entry.viewportName, kind: "landing-render-screenshot", sourceHash: doc.sourceHash ?? null },
        });
        artifact = artifactSummary(registered);
        artifacts.push(artifact);
      } catch (err) {
        this.logger.warn(`Falha ao registrar screenshot ${entry.viewportName}: ${errorMessageOf(err)}`);
      }
      screenshots.push({ viewport: entry.viewportName, filename: `${slugFromFilename(row.name)}-v${row.version}-${entry.viewportName}.png`, path: entry.screenshotPath, artifact });
    }
    const sheetPath = path.join(workDir, `${slugFromFilename(row.name)}-v${row.version}-contact-sheet.png`);
    const sheetBuffer = await this.buildLandingContactSheet(session.pages, sheetPath);
    let contactSheetArtifact: JsonObject | null = null;
    if (sheetBuffer) {
      try {
        const registered = await this.artifacts.registerFile({
          sourcePath: sheetPath,
          filename: sanitizeFilename(`${slugFromFilename(row.name)}-v${row.version}-contact-sheet.png`, "landing", ".png"),
          contentType: "image/png",
          context: ctx,
          metadata: { tool: TOOLS.landingPageRender, engine: "landing", projectId: row.id, projectVersion: row.version, kind: "landing-contact-sheet", viewports: viewports.map((v) => v.name), sourceHash: doc.sourceHash ?? null },
        });
        contactSheetArtifact = artifactSummary(registered);
        artifacts.push(contactSheetArtifact);
      } catch (err) {
        this.logger.warn(`Falha ao registrar folha de contato: ${errorMessageOf(err)}`);
      }
    }
    let pdfArtifact: JsonObject | null = null;
    if (session.pdfPath) {
      try {
        const registered = await this.artifacts.registerFile({
          sourcePath: session.pdfPath,
          filename: sanitizeFilename(`${slugFromFilename(row.name)}-v${row.version}-landing.pdf`, "landing", ".pdf"),
          contentType: "application/pdf",
          context: ctx,
          metadata: { tool: TOOLS.landingPageRender, engine: "landing", projectId: row.id, projectVersion: row.version, kind: "landing-pdf", sourceHash: doc.sourceHash ?? null },
        });
        pdfArtifact = artifactSummary(registered);
        artifacts.push(pdfArtifact);
      } catch (err) {
        this.logger.warn(`Falha ao registrar PDF: ${errorMessageOf(err)}`);
      }
    }
    let libraryAsset: JsonObject | null = null;
    const desktop = session.pages.find((p) => p.viewportName === "desktop") ?? session.pages[0];
    if (desktop && params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId, clientId: row.clientId, campaignId: row.campaignId,
          kind: "image",
          name: `${doc.name} — render desktop v${row.version}`,
          description: `Screenshot real full-page da landing page (${doc.archetype}) renderizada em Chromium headless.`,
          tags: ["landing-page", "render", "screenshot", doc.archetype],
          bytes: desktop.buffer,
          filename: sanitizeFilename(`${slugFromFilename(row.name)}-v${row.version}-desktop.png`, "landing-render", ".png"),
          contentType: "image/png",
          provenance: { source: "landing-render", tool: TOOLS.landingPageRender, engine: "landing", projectId: row.id, projectVersion: row.version, sourceHash: doc.sourceHash },
          license: { type: "original-work", holder: doc.brandName, commercialUse: true },
          metadata: { viewport: "desktop", width: 1440, height: 900, projectId: row.id, version: row.version, format: "png" },
          status: "approved", approved: true, createdBy: jobCtx?.job.agentId ?? null,
        });
        libraryAsset = { assetId: saved.id, filename: saved.filename, contentType: saved.contentType, byteSize: saved.byteSize, sha256: saved.sha256 };
      } catch (err) {
        this.logger.warn(`Falha ao salvar screenshot na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    const publication = lrec(metaLanding.publication);
    const localPub = lrec(publication.local);
    const consistency = {
      sourceHash: doc.sourceHash,
      previewTemplateMatchesDocument: hashLandingDocument(normalizeLandingDocument(lrec(metaLanding.document), doc)) === hashLandingDocument(doc),
      localPublishedSourceHash: lstr(localPub.sourceHash) || null,
      publishedMatchesDocument: lstr(localPub.sourceHash) ? lstr(localPub.sourceHash) === doc.sourceHash : null,
      renderedFromSameSource: true,
    };
    const desktopArtifactId = lfirst(lrec(screenshots.find((s) => lstr(s.viewport) === "desktop")?.artifact).artifactId, lrec(screenshots.find((s) => lstr(s.viewport) === "desktop")?.artifact).id) || null;
    await this.updateLandingProjectMeta(row, {
      lastRender: { renderedAt: nowIso(), viewports: viewports.map((v) => v.name), artifacts: artifacts.map((a) => a.artifactId ?? a.id), contactSheetArtifactId: contactSheetArtifact?.artifactId ?? null, pdfArtifactId: pdfArtifact?.artifactId ?? null, sourceHash: doc.sourceHash } as JsonObject,
    }, desktopArtifactId ? { thumbnailArtifactId: desktopArtifactId } : {}).catch(() => undefined);
    await report(98, "Render da landing page concluído");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
      sourceHash: doc.sourceHash, renderedAt: nowIso(), browser: "chromium-headless (puppeteer-core local, offline, viewport real)",
      viewports: viewports.map((v) => ({ name: v.name, width: v.width, height: v.height })),
      screenshots, artifacts, contactSheet: contactSheetArtifact, pdf: pdfArtifact, libraryAsset,
      previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id),
      consistency,
      warnings: built.warnings,
      limitations: [
        "Screenshots são full-page em Chromium headless com GPU por software (SwiftShader) quando não há GPU; cores podem variar levemente entre ambientes.",
        "PDF é uma paginação A4 opcional do mesmo HTML; o site publicado independente é o HTML/CSS/JS.",
      ],
    };
  }

  private async executeLandingAudit(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { row, doc } = await this.loadLandingProject(companyId, params);
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const result = await this.runLandingAuditInternal({
      companyId, row, doc, params, workDir: jobCtx.workDir, job: jobCtx.job, issueId,
      registerArtifacts: params.registerArtifacts !== false, toolName: TOOLS.landingPageAudit,
      signal: jobCtx.signal, reportProgress: (p, l) => jobCtx.report(p, l),
    });
    const report = result.report;
    report.projectId = row.id;
    report.version = row.version;
    report.previewUrl = this.landingPreviewUrl(row.id, companyId);
    report.editorUrl = this.landingEditorUrl(row.id);
    report.sourceHash = doc.sourceHash ?? null;
    await jobCtx.report(98, "Auditoria de qualidade concluída");
    return report;
  }

  private async executeLandingOptimize(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const { row, doc } = await this.loadLandingProject(companyId, params);
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const cycles = Math.max(1, Math.min(5, Math.round(lnum(params.cycles) ?? 2)));
    const threshold = Math.max(0, Math.min(100, lnum(params.threshold) ?? 85));
    let currentDoc = doc;
    const beforeSummary = summarizeLandingDocument(doc);
    const cycleHistory: JsonObject[] = [];
    const appliedAll: string[] = [];
    const warnings: string[] = [];
    let lastAudit: Awaited<ReturnType<CreativeEngine["runLandingAuditInternal"]>> | null = null;
    let changed = false;
    const workDir = jobCtx.workDir;
    await mkdir(workDir, { recursive: true });
    for (let cycle = 1; cycle <= cycles; cycle += 1) {
      await jobCtx.report(Math.min(85, 8 + cycle * 14), `Ciclo ${cycle}/${cycles}: auditando a landing page`);
      const audit = await this.runLandingAuditInternal({
        companyId, row, doc: currentDoc, params: { ...params, threshold }, workDir, job: jobCtx.job, issueId,
        registerArtifacts: false, toolName: TOOLS.landingPageOptimize, signal: jobCtx.signal,
        reportProgress: (p, l) => jobCtx.report(Math.min(88, 8 + cycle * 14 + Math.round(p * 0.15)), l),
      });
      lastAudit = audit;
      const scores = lrec(lrec(audit.report).scores);
      const passed = lrec(audit.report).passed === true;
      cycleHistory.push({ cycle, passed, overall: scores.overall ?? null, criticalFailures: larr(lrec(audit.report).criticalFailures).slice(0, 6), changesApplied: [] });
      if (passed) break;
      const optimized = optimizeLandingDocument(currentDoc, {
        ...(cycle === 1 && lstr(params.instruction) ? { instruction: lstr(params.instruction) } : {}),
        ...(cycle === 1 && larr(params.operations).length > 0 ? { operations: larr(params.operations).map(lrec) } : {}),
        checks: audit.checks,
      });
      warnings.push(...optimized.warnings);
      if (hashLandingDocument(optimized.doc) === hashLandingDocument(currentDoc)) {
        warnings.push(`Ciclo ${cycle}: nenhuma correção automática adicional aplicável.`);
        break;
      }
      currentDoc = optimized.doc;
      appliedAll.push(...optimized.applied);
      cycleHistory[cycleHistory.length - 1] = { ...cycleHistory[cycleHistory.length - 1]!, changesApplied: optimized.applied as unknown as JsonObject[] };
      changed = true;
    }
    let rowAfter = row;
    let versionAfter = row.version;
    if (changed) {
      await jobCtx.report(88, "Persistindo versão otimizada da landing page");
      const persisted = await this.persistLandingProject({
        companyId, existing: row, doc: currentDoc, note: "landing:optimize",
        extraMeta: { lastAction: "optimize", applied: Array.from(new Set(appliedAll)).slice(0, 30) },
      });
      rowAfter = persisted.row;
      currentDoc = persisted.doc;
      versionAfter = persisted.row.version;
      await jobCtx.report(92, "Reavaliando versão otimizada");
      lastAudit = await this.runLandingAuditInternal({
        companyId, row: rowAfter, doc: currentDoc, params: { ...params, threshold }, workDir, job: jobCtx.job, issueId,
        registerArtifacts: params.registerArtifacts !== false, toolName: TOOLS.landingPageOptimize, signal: jobCtx.signal,
        reportProgress: (p, l) => jobCtx.report(Math.min(98, 92 + Math.round(p * 0.06)), l),
      });
    }
    const finalReport = lastAudit?.report ?? {};
    const afterSummary = summarizeLandingDocument(currentDoc);
    await jobCtx.report(98, "Otimização concluída");
    return {
      projectId: row.id, studioProjectId: row.id, engine: "landing", schema: LANDING_SCHEMA,
      changed, version: versionAfter, previousVersion: row.version, cycles, threshold,
      before: { version: row.version, summary: beforeSummary } as unknown as JsonObject,
      after: { version: versionAfter, passed: lrec(finalReport).passed === true, scores: lrec(lrec(finalReport).scores), summary: afterSummary } as unknown as JsonObject,
      finalReport,
      cycleHistory,
      applied: Array.from(new Set(appliedAll)),
      warnings: Array.from(new Set(warnings)),
      sourceHash: currentDoc.sourceHash,
      previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id),
      limitations: [
        "Correções automáticas atuam em SEO, contraste de tokens, CTAs genéricos, rótulos/consentimento, textos alternativos, clichês/placeholders e CTA fixo; decisões criativas estruturais devem ser feitas por creative_landing_page_edit.",
        "Otimização nunca inventa provas sociais, métricas, certificações ou resultados para melhorar score.",
      ],
    };
  }

  private extractLandingBodyHtml(html: string): string {
    const match = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    let body = match ? match[1]! : html;
    body = body
      .replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, "")
      .replace(/<script type="application\/json" id="lp-doc-meta">[\s\S]*?<\/script>/gi, "")
      .replace(/<script>window\.__SQUADIA_LANDING_PREVIEW__ = true;<\/script>/gi, "");
    return body.trim();
  }

  private async executeLandingExport(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadLandingProject(companyId, params);
    const formatRaw = lstr(params.format).toLowerCase() || "zip";
    const format = ["zip", "html", "react", "astro", "json"].includes(formatRaw) ? formatRaw : "zip";
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `landing-export-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    const baseSlug = slugFromFilename(row.name || doc.name);
    await report(10, "Preparando arquivos da landing page para exportação");
    let outPath = "";
    let filename = "";
    let contentType = "application/octet-stream";
    let filesCount = 0;
    let warnings: string[] = [];
    let sourceHash = doc.sourceHash ?? hashLandingDocument(doc);
    if (format === "json") {
      filename = sanitizeFilename(lstr(params.filename) || `${baseSlug}-landing-v${row.version}.json`, "landing", ".json");
      outPath = path.join(workDir, filename);
      await writeFile(outPath, JSON.stringify(landingExportJson(doc), null, 2), "utf8");
      contentType = "application/json";
      filesCount = 1;
    } else if (format === "html") {
      await report(24, "Gerando HTML único autocontido (CSS/JS/fontes/ativos/runtime 3D inline)");
      const built = await this.buildLandingSiteFiles(companyId, doc, { preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId } });
      warnings = built.warnings;
      const fontMap = new Map<string, { bytes: Buffer; contentType: string }>();
      const assetsDir = bundledFontDir();
      for (const file of landingUsedFontFiles(doc)) {
        const bytes = await readFile(path.join(assetsDir, file)).catch(() => null);
        if (bytes) fontMap.set(`assets/fonts/${file}`, { bytes, contentType: "font/ttf" });
      }
      const assetMap = new Map<string, { bytes: Buffer; contentType: string }>();
      for (const file of built.files) {
        if (file.path.startsWith("assets/") && !file.path.startsWith("assets/fonts/")) {
          assetMap.set(file.path, { bytes: Buffer.from(file.bytes), contentType: file.contentType || "application/octet-stream" });
        }
      }
      let runtimeCode = "";
      if (landingUsesThreeRuntime(doc)) {
        const { runtimePath } = await this.ensureThreeRuntimeFiles();
        runtimeCode = await readFile(runtimePath, "utf8");
      }
      const assetsDataJson = landingSafeJsonForScript(built.assetsData);
      const rendered = renderLandingSite(doc, {
        preview: false,
        inlineCss: true,
        inlineJs: true,
        inlineThreeRuntime: landingUsesThreeRuntime(doc),
        threeRuntimeCode: runtimeCode,
        assetsDataMode: "actual",
        assetsDataJson,
        assetHref: (assetPath: string) => {
          const entry = fontMap.get(assetPath) ?? assetMap.get(assetPath);
          if (!entry) return assetPath;
          return `data:${entry.contentType};base64,${entry.bytes.toString("base64")}`;
        },
      });
      filename = sanitizeFilename(lstr(params.filename) || `${baseSlug}-landing-v${row.version}.html`, "landing", ".html");
      outPath = path.join(workDir, filename);
      await writeFile(outPath, rendered.html, "utf8");
      contentType = "text/html; charset=utf-8";
      filesCount = 1;
    } else if (format === "react" || format === "astro") {
      await report(24, `Gerando projeto-fonte ${format === "react" ? "React/Vite" : "Astro"} com site estático`);
      const built = await this.buildLandingSiteFiles(companyId, doc, { preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId }, includeNotice: true });
      warnings = built.warnings;
      sourceHash = doc.sourceHash ?? sourceHash;
      const bodyHtml = this.extractLandingBodyHtml(built.html);
      const rendered = { html: built.html, css: built.css, js: built.js };
      const project = format === "react"
        ? buildLandingReactProjectFiles({ doc, rendered, bodyHtml, needsThree: built.hasThree })
        : buildLandingAstroProjectFiles({ doc, rendered, bodyHtml, needsThree: built.hasThree });
      const assetsDataScript = `window.__SQUADIA_LANDING_ASSETS__ = ${landingSafeJsonForScript(built.assetsData)};\n`;
      project["public/assets-data.js"] = assetsDataScript;
      project["public/landing.json"] = JSON.stringify(landingExportJson(doc), null, 2);
      project["public/styles.css"] = built.css;
      project["public/app.js"] = built.js;
      for (const file of built.files) {
        if (file.path.startsWith("assets/")) {
          project[`public/${file.path}`] = Buffer.from(file.bytes).toString("base64");
        }
      }
      const binaryPaths = new Set(Object.keys(project).filter((p) => p.startsWith("public/assets/")));
      const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
      for (const [p, content] of Object.entries(project)) {
        const data = binaryPaths.has(p) ? new Uint8Array(Buffer.from(content, "base64")) : new TextEncoder().encode(content);
        entries[p] = [data, { level: binaryPaths.has(p) && /\.(png|jpe?g|webp|ttf|otf|woff2?)$/i.test(p) ? 0 : 6 }];
      }
      const zip = zipSync(entries);
      filename = sanitizeFilename(lstr(params.filename) || `${baseSlug}-landing-v${row.version}-${format}.zip`, "landing", ".zip");
      outPath = path.join(workDir, filename);
      await writeFile(outPath, zip);
      contentType = "application/zip";
      filesCount = Object.keys(entries).length;
    } else {
      await report(24, "Materializando site estático autocontido (HTML/CSS/JS/ativos/fontes/landing.json)");
      const siteDir = path.join(workDir, `landing-export-site-${newId().slice(0, 6)}`);
      const built = await this.materializeLandingSite(companyId, doc, siteDir, {
        preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId }, includeSource: true, includeReadme: true, includeNotice: true, version: row.version,
      });
      warnings = built.warnings;
      const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
      for (const file of built.files) {
        const binary = /\.(png|jpe?g|webp|gif|ttf|otf|woff2?|zip|wasm)$/i.test(file.path);
        entries[file.path] = [file.bytes, { level: binary ? 0 : 6 }];
      }
      const zip = zipSync(entries);
      filename = sanitizeFilename(lstr(params.filename) || `${baseSlug}-landing-v${row.version}.zip`, "landing", ".zip");
      outPath = path.join(workDir, filename);
      await writeFile(outPath, zip);
      contentType = "application/zip";
      filesCount = Object.keys(entries).length;
    }
    await report(74, "Registrando artefato de exportação");
    const bytes = await stat(outPath).then((s) => s.size).catch(() => 0);
    let artifact: JsonObject | null = null;
    if (params.registerArtifact !== false) {
      const registered = await this.artifacts.registerFile({
        sourcePath: outPath,
        filename,
        contentType,
        context: { companyId, issueId, jobId: jobCtx?.job.id ?? null, runId: jobCtx?.job.runId ?? null, agentId: jobCtx?.job.agentId ?? null },
        metadata: { tool: TOOLS.landingPageExport, engine: "landing", projectId: row.id, projectVersion: row.version, schema: LANDING_SCHEMA, format, sourceHash, files: filesCount, atomicSource: "index.html/styles.css/app.js/landing.json + assets", thirdParty: landingUsesThreeRuntime(doc) ? ["Three.js 0.188.0 (MIT)"] : [], fonts: ["OFL 1.1"] },
      });
      artifact = artifactSummary(registered);
    }
    let assetRef: JsonObject | null = null;
    if (params.saveToLibrary !== false) {
      try {
        const saved = await this.assets.save({
          companyId, clientId: row.clientId, campaignId: row.campaignId,
          kind: format === "json" ? "document" : "editable-project",
          name: `${doc.name} — landing v${row.version} (${format})`,
          description: `Exportação ${format} da landing page ${doc.name} (${doc.archetype}), com código-fonte editável e assets locais.`,
          tags: ["landing-page", "export", format, doc.archetype],
          bytes: await readFile(outPath),
          filename,
          contentType,
          provenance: { source: "landing-export", tool: TOOLS.landingPageExport, engine: "landing", projectId: row.id, projectVersion: row.version, format, sourceHash },
          license: { type: "original-work", holder: doc.brandName, commercialUse: true, attributionRequired: false },
          metadata: { format, projectId: row.id, version: row.version, files: filesCount, sourceHash },
          status: "approved", approved: true, createdBy: jobCtx?.job.agentId ?? null,
        });
        assetRef = { assetId: saved.id, filename: saved.filename, contentType: saved.contentType, byteSize: saved.byteSize, sha256: saved.sha256 };
      } catch (err) {
        warnings.push(`Exportação não salva na biblioteca: ${errorMessageOf(err)}`);
      }
    }
    await report(96, "Exportação da landing page concluída");
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
      format, filename, contentType, byteSize: bytes, files: filesCount, sourceHash, artifact, asset: assetRef,
      previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id),
      formatsAvailable: ["zip", "html", "react", "astro", "json"],
      warnings,
      limitations: [
        "O ZIP estático e o HTML único são autocontidos e independentes do SquadIA; funcionam offline (exceto envio de formulário para endpoint externo configurado).",
        "Projetos React/Astro são projetos-fonte que exigem npm install/build no ambiente do desenvolvedor; o site estático é a saída principal.",
        format === "html" ? "No HTML único, fontes e imagens são embutidas em data URIs, o que aumenta o tamanho do arquivo." : "Ativos e fontes são arquivos locais no pacote, sem CDN.",
      ],
    };
  }

  private async resolveLandingSecret(companyId: string, configPath: string, params: Record<string, unknown>, name: string): Promise<string | undefined> {
    const creds = lrec(params.credentials);
    const ref = lfirst(params[`${name}Ref`], creds[`${name}Ref`]);
    if (ref) {
      try {
        const value = await this.host.resolveSecret(ref, { companyId, configPath });
        return value || undefined;
      } catch (err) {
        throw new CreativeError("landing_publish_secret_unavailable", `Não foi possível resolver o segredo ${name} (${configPath}): ${errorMessageOf(err)}`);
      }
    }
    const direct = lfirst(params[name], creds[name], lrec(params.config)[name]);
    return direct || undefined;
  }

  private async executeLandingPublish(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc, metaLanding } = await this.loadLandingProject(companyId, params);
    const adapter = normalizeAdapterName(params.adapter ?? "local");
    const authorize = params.authorize === true;
    const slug = `${landingSlug(doc.brandName || doc.name, "landing")}-${sha256Hex(`${companyId}:${row.id}`).slice(0, 8)}`;
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `landing-publish-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    if (adapter === "local") {
      await report(15, "Gerando site estático para publicação local");
      const siteDir = path.join(this.layout.root, "landing-published", safeSegment(companyId, "company"), slug);
      await rm(siteDir, { recursive: true, force: true }).catch(() => undefined);
      const leadEndpoint = `/api/squadia/creative/landing/sites/${slug}/leads`;
      const eventsEndpoint = `/api/squadia/creative/landing/sites/${slug}/events`;
      const built = await this.materializeLandingSite(companyId, doc, siteDir, {
        preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId },
        leadEndpoint, eventsEndpoint, publicSiteId: slug, includeSource: false, includeReadme: false, includeNotice: false, version: row.version,
      });
      const forms = doc.forms.map(({ id, webhookUrl, assignSdr }) => ({
        id, webhookUrl, assignSdr: assignSdr !== false,
      }));
      const assignSdr = forms.some((form) => form.assignSdr);
      const siteMeta = {
        schema: "squadia.landing.site.v1",
        slug,
        companyId,
        projectId: row.id,
        projectVersion: row.version,
        name: doc.name,
        brandName: doc.brandName,
        archetype: doc.archetype,
        sourceHash: doc.sourceHash,
        publishedAt: nowIso(),
        leadEndpoint,
        eventsEndpoint,
        assignSdr, forms,
        integrations: {
          ...(doc.integrations.crmWebhookUrl ? { crmWebhookUrl: doc.integrations.crmWebhookUrl } : {}),
          ...(doc.integrations.cdpWebhookUrl ? { cdpWebhookUrl: doc.integrations.cdpWebhookUrl } : {}),
          ...(doc.integrations.webhookUrl ? { webhookUrl: doc.integrations.webhookUrl } : {}),
          ...(doc.integrations.analyticsWebhookUrl ? { analyticsWebhookUrl: doc.integrations.analyticsWebhookUrl } : {}),
        },
        files: built.files.map((f) => f.path),
      };
      await writeFile(path.join(siteDir, "site.json"), JSON.stringify(siteMeta, null, 2), "utf8");
      const bytes = built.files.reduce((sum, f) => sum + f.bytes.length, 0);
      const siteUrl = `/api/squadia/creative/landing/sites/${slug}/`;
      const publishedAt = nowIso();
      await this.updateLandingProjectMeta(row, {
        publication: {
          ...lrec(metaLanding.publication),
          local: { slug, siteUrl, indexUrl: `${siteUrl}index.html`, leadEndpoint, eventsEndpoint, publishedAt, projectVersion: row.version, sourceHash: doc.sourceHash },
          latest: { adapter: "local", url: siteUrl, publishedAt, projectVersion: row.version, sourceHash: doc.sourceHash },
        } as JsonObject,
      }).catch((err) => this.logger.warn(`Falha ao atualizar publicação local: ${errorMessageOf(err)}`));
      await report(96, "Site publicado localmente");
      return {
        projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
        adapter: "local", published: true, status: "published", url: siteUrl, indexUrl: `${siteUrl}index.html`,
        publicSiteId: slug, leadEndpoint, eventsEndpoint, filesUploaded: built.files.length, bytesUploaded: bytes,
        publishedAt, sourceHash: doc.sourceHash, sdrDistribution: assignSdr, artifact: null,
        notes: [
          "Site estático servido pelo servidor local do SquadIA em rota pública com CSP restritiva e sem exigir sessão.",
          "Formulários enviam leads para o endpoint local com consentimento, honeypot, rate limit, UTMs, webhook/CRM/CDP e distribuição ao SDR.",
          "Para publicar em domínio público externo, use um adaptador externo com authorize=true e credenciais no cofre de segredos.",
        ],
        warnings: built.warnings,
      };
    }
    // External adapters require explicit authorization and use secrets from the host vault/refs.
    await report(10, `Preparando publicação em ${adapter}`);
    const missingDestinations = missingLandingDestinations(doc);
    const staticBuilt = await this.buildLandingSiteFiles(companyId, doc, { preview: false, scope: { clientId: row.clientId, campaignId: row.campaignId }, includeNotice: true });
    const publishFiles: LandingPublishFile[] = staticBuilt.files.filter((f) => f.path !== "landing.json" && f.path !== "README.md" && f.path !== "NOTICE.txt");
    if (!authorize) {
      return {
        projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
        adapter, published: false, authorizationRequired: true, status: "authorization_required",
        message: `Publicação externa em ${adapter} exige autorização explícita do usuário. Revise o plano e chame novamente com authorize=true.`,
        plan: {
          missingDestinations,
          adapter, siteName: lfirst(params.siteName, slug), files: publishFiles.map((f) => ({ path: f.path, bytes: f.bytes.length })) as unknown as JsonObject[],
          totalFiles: publishFiles.length, totalBytes: publishFiles.reduce((sum, f) => sum + f.bytes.length, 0),
          credentialsPolicy: "Use tokenRef/accessKeyIdRef/secretAccessKeyRef (cofre de segredos do Paperclip) ou configure as credenciais com segurança; credenciais nunca são gravadas em logs ou resultados.",
          sourceHash: doc.sourceHash,
        },
      };
    }
    if (missingDestinations.length) {
      throw new CreativeError("landing_destination_required",
        "Configure um endpoint HTTPS ou WhatsApp para cada formulário antes de publicar: " + missingDestinations.join(", "),
        { missingDestinations });
    }
    await report(28, "Resolvendo credenciais protegidas e enviando arquivos");
    const configPath = `landing.publish.${adapter}`;
    const siteName = lfirst(params.siteName, slug);
    const token = await this.resolveLandingSecret(companyId, configPath, params, "token");
    const accessKeyId = await this.resolveLandingSecret(companyId, configPath, params, "accessKeyId");
    const secretAccessKey = await this.resolveLandingSecret(companyId, configPath, params, "secretAccessKey");
    const sessionToken = await this.resolveLandingSecret(companyId, configPath, params, "sessionToken");
    const webhookSecret = await this.resolveLandingSecret(companyId, configPath, params, "webhookSecret");
    const config = {
      authorization: true,
      apiBaseUrl: lstr(params.apiBaseUrl) || undefined,
      token, siteName, branch: lstr(params.branch) || undefined, teamId: lstr(params.teamId) || undefined,
      projectName: lfirst(params.projectName, siteName), accountId: lstr(params.accountId) || undefined, siteId: lstr(params.siteId) || undefined,
      endpoint: lfirst(params.endpoint, params.deployHookUrl) || undefined, bucket: lstr(params.bucket) || undefined, region: lstr(params.region) || undefined,
      prefix: lstr(params.prefix) || undefined, accessKeyId, secretAccessKey, sessionToken,
      publicBaseUrl: lstr(params.publicBaseUrl) || undefined, webhookSecret, commitMessage: lstr(params.commitMessage) || undefined,
    };
    const result = await publishToExternalAdapter({ adapter: adapter as Exclude<LandingPublishAdapter, "local">, files: publishFiles, config });
    const publishedAt = nowIso();
    let artifact: JsonObject | null = null;
    try {
      const reportPath = path.join(workDir, `landing-publish-${adapter}-v${row.version}.json`);
      const sanitizedResult = { adapter: result.adapter, url: result.url, deploymentId: result.deploymentId ?? null, filesUploaded: result.filesUploaded, bytesUploaded: result.bytesUploaded, publishedAt, projectId: row.id, projectVersion: row.version, sourceHash: doc.sourceHash, details: result.details, warnings: result.warnings };
      await writeFile(reportPath, JSON.stringify(sanitizedResult, null, 2), "utf8");
      const registered = await this.artifacts.registerFile({
        sourcePath: reportPath,
        filename: sanitizeFilename(`${slugFromFilename(row.name)}-publish-${adapter}-v${row.version}.json`, "landing-publish", ".json"),
        contentType: "application/json",
        context: { companyId, issueId, jobId: jobCtx?.job.id ?? null, runId: jobCtx?.job.runId ?? null, agentId: jobCtx?.job.agentId ?? null },
        metadata: { tool: TOOLS.landingPagePublish, engine: "landing", projectId: row.id, projectVersion: row.version, adapter, kind: "landing-publish-report", sourceHash: doc.sourceHash },
      });
      artifact = artifactSummary(registered);
    } catch (err) {
      this.logger.warn(`Relatório de publicação não registrado: ${errorMessageOf(err)}`);
    }
    await this.updateLandingProjectMeta(row, {
      publication: {
        ...lrec(metaLanding.publication),
        external: { adapter, url: result.url, deploymentId: result.deploymentId ?? null, publishedAt, projectVersion: row.version, sourceHash: doc.sourceHash },
        latest: { adapter, url: result.url, publishedAt, projectVersion: row.version, sourceHash: doc.sourceHash },
      } as JsonObject,
    }).catch(() => undefined);
    await report(96, `Publicado em ${adapter}`);
    return {
      projectId: row.id, studioProjectId: row.id, projectVersion: row.version, engine: "landing", schema: LANDING_SCHEMA,
      adapter, published: true, status: "published", url: result.url, deploymentId: result.deploymentId ?? null,
      filesUploaded: result.filesUploaded, bytesUploaded: result.bytesUploaded, publishedAt, sourceHash: doc.sourceHash,
      artifact, warnings: [...staticBuilt.warnings, ...result.warnings],
      details: result.details as unknown as JsonObject,
      limitations: [
        "Adaptadores externos usam as APIs oficiais dos provedores e exigem credenciais válidas configuradas no cofre de segredos; nenhum provedor é obrigatório.",
        "Credenciais nunca são incluídas na resposta, nos logs ou nos artefatos; apenas o resultado sanitizado do deployment é retornado.",
      ],
    };
  }

  private async executeLandingAbTest(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void> }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const { row, doc } = await this.loadLandingProject(companyId, params);
    const action = lstr(params.action).toLowerCase() || (Array.isArray(params.results) ? "evaluate" : "create");
    if (action === "list") {
      return {
        projectId: row.id, version: row.version, engine: "landing", schema: LANDING_AB_SCHEMA,
        tests: doc.abTests as unknown as JsonObject[],
        previewUrls: doc.abTests.map((t) => ({ testId: t.id, variants: t.variants.map((v) => ({ id: v.id, name: v.name, previewUrl: `${this.landingPreviewUrl(row.id, companyId)}?variant=${encodeURIComponent(v.id)}` })) })) as unknown as JsonObject[],
      };
    }
    if (action === "evaluate") {
      const testId = lstr(params.testId) || doc.abTests[0]?.id;
      const test = doc.abTests.find((t) => t.id === testId);
      if (!test) throw new CreativeError("landing_ab_test_not_found", "Nenhum teste A/B encontrado. Crie um com action=create antes de avaliar.");
      const resultsInput = (larr(params.results).length > 0 ? larr(params.results) : larr(test.results as unknown)).map((entry) => lrec(entry));
      const results = resultsInput.map((r) => ({ variant: lfirst(r.variant, "a"), visitors: Math.max(0, Math.round(lnum(r.visitors) ?? 0)), conversions: Math.max(0, Math.round(lnum(r.conversions) ?? 0)) })).filter((r) => r.visitors > 0);
      if (results.length === 0) {
        return { projectId: row.id, version: row.version, engine: "landing", schema: LANDING_AB_SCHEMA, testId: test.id, evaluated: false, message: "Sem resultados observados. Forneça results [{variant, visitors, conversions}] reais; nenhum vencedor é declarado sem dados.", evaluation: null };
      }
      const evaluation = evaluateAbTest(results);
      const nextTests: LandingAbTest[] = doc.abTests.map((t) => (t.id === test.id ? { ...t, results, evaluation, status: lrec(evaluation).significant === true ? "completed" : t.status, updatedAt: nowIso() } : t));
      const persisted = await this.persistLandingProject({ companyId, existing: row, doc: normalizeLandingDocument({ ...doc, abTests: nextTests }, doc), note: `landing:ab-test:evaluate:${test.id}`, extraMeta: { lastAction: "ab-test-evaluate", testId: test.id } });
      await report(96, "Avaliação estatística concluída");
      return {
        projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "landing", schema: LANDING_AB_SCHEMA,
        testId: test.id, name: test.name, evaluated: true, results, evaluation,
        tests: persisted.doc.abTests as unknown as JsonObject[],
        previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id),
        sourceHash: persisted.doc.sourceHash,
        method: "Teste z de duas proporções (aproximação normal) sobre a taxa de conversão; mínimo de 30 visitantes por variante e ≥5 conversões para significância prática.",
        limitations: ["A avaliação usa apenas resultados reais fornecidos (analytics/eventos do site publicado); não inventa dados nem declara vencedor sem significância."],
      };
    }
    await report(20, "Montando variante B e configurando atribuição");
    const testId = lfirst(params.testId, `hero-test`);
    const baseId = landingSlug(testId, "test").slice(0, 40);
    let name = lfirst(params.name, "Teste A/B do hero");
    let hypothesis = lfirst(params.hypothesis, "Uma variação de headline/CTA aumenta a conversão principal sem prejudicar a clareza.");
    const metric = lfirst(params.metric, "lead_submit");
    let changes: Array<{ op: Record<string, unknown> }> = [];
    const variantInput = lrec(params.variant);
    const variantOps: Array<Record<string, unknown>> = [];
    if (Object.keys(variantInput).length > 0) {
      const hero = doc.sections.find((s) => s.type === "hero") ?? doc.sections[0];
      const props: Record<string, unknown> = {};
      for (const key of ["headline", "subheadline", "eyebrow"]) {
        if (typeof variantInput[key] === "string") props[key] = variantInput[key];
      }
      if (Object.keys(props).length > 0 && hero) variantOps.push({ type: "update_section", sectionId: hero.id, patch: { props } });
      const cta = lfirst(variantInput.primaryCta, variantInput.cta);
      if (cta) variantOps.push({ type: "set_cta", text: cta });
      if (Object.keys(lrec(variantInput.palette)).length > 0) variantOps.push({ type: "set_theme", palette: lrec(variantInput.palette) });
    }
    for (const entry of larr(params.changes)) {
      const r = lrec(entry);
      variantOps.push(r.op && typeof r.op === "object" ? lrec(r.op) : r);
    }
    if (lstr(params.instruction)) variantOps.push(...parseLandingInstruction(lstr(params.instruction), doc));
    changes = variantOps.filter((op) => Object.keys(op).length > 0).map((op) => ({ op }));
    if (changes.length === 0) {
      throw new CreativeError("landing_ab_variant_required", "Informe alterações para a variante B (variant {headline, subheadline, primaryCta, palette}, changes[] ou instruction).");
    }
    const existingTest = doc.abTests.find((t) => t.id === baseId);
    if (existingTest) {
      name = existingTest.name;
      hypothesis = existingTest.hypothesis;
    }
    const previousA = existingTest?.variants.find((v) => v.id === "a") ?? { id: "a", name: "Controle", weight: 50, changes: [] as Array<{ op: Record<string, unknown> }> };
    const test: LandingAbTest = {
      id: baseId,
      name: name.slice(0, 120),
      hypothesis: hypothesis.slice(0, 400),
      metric: metric.slice(0, 60),
      status: "running",
      variants: [
        { id: "a", name: previousA.name || "Controle", weight: 50, changes: previousA.changes ?? [] },
        { id: "b", name: lfirst(variantInput.name, "Variação B").slice(0, 80), weight: 50, changes },
      ],
      createdAt: existingTest?.createdAt ?? nowIso(),
      updatedAt: nowIso(),
    };
    const nextTests = existingTest ? doc.abTests.map((t) => (t.id === test.id ? test : t)) : [...doc.abTests, test];
    const persisted = await this.persistLandingProject({
      companyId, existing: row, doc: normalizeLandingDocument({ ...doc, abTests: nextTests }, doc), note: `landing:ab-test:create:${test.id}`,
      extraMeta: { lastAction: "ab-test-create", testId: test.id },
    });
    await report(96, "Teste A/B configurado e versionado");
    return {
      projectId: row.id, studioProjectId: row.id, version: persisted.row.version, engine: "landing", schema: LANDING_AB_SCHEMA,
      test: test as unknown as JsonObject, tests: persisted.doc.abTests as unknown as JsonObject[],
      previewUrls: test.variants.map((v) => ({ id: v.id, name: v.name, previewUrl: `${this.landingPreviewUrl(row.id, companyId)}?variant=${encodeURIComponent(v.id)}` })) as unknown as JsonObject[],
      previewUrl: this.landingPreviewUrl(row.id, companyId), editorUrl: this.landingEditorUrl(row.id), sourceHash: persisted.doc.sourceHash,
      routing: { assignment: "hash determinístico de visitorId + testId persistido em localStorage; suporta ?variant=b para QA", persistence: "localStorage squadia_landing_ab_<testId>", tracking: "variant e ab_test enviados em leads e eventos (sem PII)" },
      resultsRequired: [{ variant: "a", visitors: 0, conversions: 0 }, { variant: "b", visitors: 0, conversions: 0 }],
      limitations: ["Nenhum resultado ou vencedor é inventado; colete dados reais do site publicado e avalie com action=evaluate e results."],
    };
  }

  private async executeLandingAnalyzeReference(params: Record<string, unknown>, runCtx: RunCtxLike, jobCtx?: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal }): Promise<JsonObject> {
    const companyId = runCtx.companyId;
    const report = async (p: number, l: string) => { if (jobCtx) await jobCtx.report(p, l).catch(() => undefined); };
    const workDir = jobCtx?.workDir ?? path.join(this.layout.tmp, `landing-reference-${newId().slice(0, 8)}`);
    await mkdir(workDir, { recursive: true });
    const clientId = lstr(params.clientId) || null;
    const campaignId = lstr(params.campaignId) || null;
    await report(12, "Coletando referência (imagem, HTML estático ou traços declarados)");
    let assetId: string | null = null;
    let imageBytes: Buffer | null = null;
    let imageContentType = "";
    let filename = "";
    if (lstr(params.assetId)) {
      const asset = await this.db.getAsset(lstr(params.assetId)).catch(() => null);
      if (!asset || asset.companyId !== companyId) throw new CreativeError("landing_reference_asset_not_found", `Ativo ${lstr(params.assetId)} não encontrado na biblioteca da empresa.`);
      if (asset.status === "archived") throw new CreativeError("landing_reference_asset_archived", "Ativo de referência está arquivado.");
      if (asset.clientId && asset.clientId !== clientId) throw new CreativeError("landing_cross_client_forbidden", "Ativo de referência pertence a outro cliente.");
      if (asset.campaignId && asset.campaignId !== campaignId) throw new CreativeError("landing_cross_campaign_forbidden", "Ativo de referência pertence a outra campanha.");
      assetId = asset.id;
      imageBytes = await readFile(asset.filePath).catch(() => null);
      imageContentType = asset.contentType;
      filename = asset.filename;
    } else {
      const source = pickSourceInput(params.source);
      if (source) {
        const resolved = await this.resolveSourceFor(companyId, workDir)(source);
        imageBytes = resolved.bytes ?? await readFile(resolved.filePath);
        imageContentType = resolved.contentType || "application/octet-stream";
        filename = resolved.filename || "reference";
      }
    }
    let imageStats: { width: number; height: number; palette: string[]; brightness: number; saturation: number; contrast: number } | null = null;
    if (imageBytes && /^image\//i.test(imageContentType)) {
      try {
        const meta = await sharp(imageBytes).metadata();
        const { data, info } = await sharp(imageBytes).removeAlpha().resize(48, 48, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
        const pixels = info.width * info.height;
        const channels = info.channels;
        let lumSum = 0; let lumSq = 0; let satSum = 0;
        const buckets = new Map<string, number>();
        for (let i = 0; i < pixels; i += 1) {
          const r = data[i * channels] ?? 0, g = data[i * channels + 1] ?? 0, b = data[i * channels + 2] ?? 0;
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          lumSum += lum; lumSq += lum * lum;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          satSum += mx === 0 ? 0 : (mx - mn) / mx;
          const key = `${Math.round(r / 32) * 32},${Math.round(g / 32) * 32},${Math.round(b / 32) * 32}`;
          buckets.set(key, (buckets.get(key) ?? 0) + 1);
        }
        const mean = lumSum / pixels;
        const std = Math.sqrt(Math.max(0, lumSq / pixels - mean * mean));
        imageStats = {
          width: meta.width ?? 0, height: meta.height ?? 0,
          palette: [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key]) => {
            const [r, g, b] = key.split(",").map(Number);
            return `#${[r ?? 0, g ?? 0, b ?? 0].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")}`;
          }),
          brightness: Math.round(mean * 100) / 100,
          saturation: Math.round((satSum / pixels) * 1000) / 10,
          contrast: Math.round(std * 100) / 100,
        };
      } catch (err) {
        this.logger.warn(`Análise de pixels da referência falhou: ${errorMessageOf(err)}`);
      }
    }
    const html = lstr(params.html);
    const traits: Record<string, unknown> = { ...lrec(params.traits) };
    if (html) {
      const headings = Array.from(html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)).map((m) => m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 12);
      const sections = Array.from(html.matchAll(/<(section|header|footer|main|nav|article)\b/gi)).map((m) => m[1]!.toLowerCase());
      const colors = Array.from(new Set((html.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((c) => c.toUpperCase()))).slice(0, 12);
      traits.htmlAnalysis = {
        headingCount: headings.length, headings: headings.slice(0, 8),
        headingsByTag: { h1: (html.match(/<h1\b/gi) ?? []).length, h2: (html.match(/<h2\b/gi) ?? []).length, h3: (html.match(/<h3\b/gi) ?? []).length },
        landmarks: Array.from(new Set(sections)), images: (html.match(/<img\b/gi) ?? []).length, forms: (html.match(/<form\b/gi) ?? []).length,
        buttons: (html.match(/<button\b/gi) ?? []).length, links: (html.match(/<a\b/gi) ?? []).length,
        colors, usesAnimation: /animation|@keyframes|transition|gsap|scroll-trigger|intersectionobserver/i.test(html),
        externalScripts: (html.match(/<script[^>]+src=["']https?:/gi) ?? []).length,
        note: "HTML analisado estaticamente; nenhum script foi executado e nenhuma URL foi baixada.",
      };
      if (!traits.sections && Array.from(new Set(sections)).length > 0) traits.sections = Array.from(new Set(sections));
      if (!traits.palette && colors.length > 0) traits.palette = colors.slice(0, 8);
    }
    const description = lstr(params.description);
    let visionSummary: Record<string, unknown> | null = null;
    let visionReason: string | null = null;
    if (imageBytes && imageContentType.startsWith("image/") && params.visualReview !== false && params.authorizeSpend === true) {
      const config = await this.loadConfig(companyId);
      const vision = await this.buildVisionContext(config, companyId, jobCtx?.job.id ?? null, workDir, jobCtx?.signal, true, lstr(params.visionProvider) || null);
      if (vision.available && vision.call) {
        try {
          await report(48, "Analisando referência com visão multimodal");
          const result = await vision.call({
            systemPrompt: "Você analisa referências visuais de web design para extrair princípios (não copiar). Responda apenas com JSON válido.",
            prompt: `Analise esta referência visual de landing page (${lstr(params.platform) || "referência"}). Retorne JSON: {"mood": "...", "layoutPatterns": ["..."], "typography": "...", "sections": ["..."], "motion": ["..."], "palette": ["#..."], "strengths": ["..."], "risksToAvoid": ["..."]}. Descreva princípios abstratos; não reproduza conteúdo proprietário.`,
            imageBuffer: imageBytes,
            contentType: imageContentType,
          });
          visionSummary = lrec(result.parsed ?? {});
        } catch (err) {
          visionReason = `Revisão multimodal falhou: ${errorMessageOf(err)}`;
        }
      } else {
        visionReason = vision.reason ?? "Provedor de visão indisponível.";
      }
    } else if (params.visualReview !== false) {
      visionReason = params.authorizeSpend === true ? "Nenhuma imagem fornecida para análise multimodal." : "Revisão multimodal não autorizada (authorizeSpend=true necessário).";
    }
    await report(68, "Consolidando princípios e política de originalidade");
    const analysis = buildLandingReferenceAnalysis({
      name: lfirst(params.name, filename, "Referência visual"),
      platform: lstr(params.platform) || "custom",
      sourceUrl: lstr(params.sourceUrl) || undefined,
      description: description || undefined,
      traits,
      imageStats,
      visionSummary,
    });
    let memoryId: string | null = null;
    try {
      const saved = await this.memory.save({
        companyId, clientId, campaignId, kind: "style-reference",
        name: `Referência: ${analysis.name}`.slice(0, 160),
        description: analysis.learnFrom.join(" ").slice(0, 500),
        tags: ["landing-page", "reference", analysis.platform, "originality"],
        scope: clientId ? "client" : campaignId ? "campaign" : "company",
        assetId,
        content: { analysis, schema: LANDING_REFERENCE_SCHEMA, imageStats, htmlAnalysis: lrec(traits.htmlAnalysis) } as unknown as JsonObject,
        approved: true,
        createdBy: runCtx.agentId ?? null,
      });
      memoryId = saved.id;
    } catch (err) {
      this.logger.warn(`Memória da referência não salva: ${errorMessageOf(err)}`);
    }
    await report(96, "Análise de referência concluída");
    return {
      analysisId: memoryId,
      memoryId,
      engine: "landing",
      schema: LANDING_REFERENCE_SCHEMA,
      analysis: analysis as unknown as JsonObject,
      imageStats: (imageStats ?? null) as unknown as JsonObject,
      htmlAnalysis: lrec(traits.htmlAnalysis) as JsonObject,
      usedVision: Boolean(visionSummary),
      visionSummary: (visionSummary ?? null) as unknown as JsonObject,
      source: { assetId, filename: filename || null, dimensions: imageStats ? { width: imageStats.width, height: imageStats.height } : null },
      limitations: [
        visionReason ?? (visionSummary ? "Análise multimodal executada via Provider Gateway." : "Análise determinística por pixels/estrutura; visão multimodal opcional."),
        "Nenhuma URL externa é baixada automaticamente; sourceUrl é apenas metadado de atribuição.",
        "A referência orienta princípios de composição/ritmo/contraste; nunca copie layout, texto, imagens ou identidade de terceiros.",
      ],
    };
  }

  // --- Landing Page job executors + tool entrypoints ---

  private landingRunCtx(job: JobRow): RunCtxLike {
    return {
      companyId: job.companyId,
      ...(job.agentId ? { agentId: job.agentId } : {}),
      ...(job.runId ? { runId: job.runId } : {}),
      ...(job.projectId ? { projectId: job.projectId } : {}),
    };
  }

  private async landingJobSetup(job: JobRow, ctx: JobExecutionContext, label: string): Promise<{ params: Record<string, unknown>; workDir: string; jobCtx: { job: JobRow; workDir: string; report: (p: number, l: string) => Promise<void>; signal?: AbortSignal } }> {
    const params = this.jobParams(job);
    const workDir = job.workDir || path.join(this.layout.tmp, `landing-${job.id}`);
    await mkdir(workDir, { recursive: true });
    await ctx.report(4, label);
    return { params, workDir, jobCtx: { job, workDir, report: ctx.report.bind(ctx), signal: ctx.signal } };
  }

  private async execLandingCreate(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Criando landing page");
    return this.executeLandingCreate(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingEdit(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Editando landing page");
    return this.executeLandingEdit(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingPreview(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Gerando preview da landing page");
    return this.executeLandingPreview(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingRender(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Renderizando landing page");
    return this.executeLandingRender(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingAudit(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Auditando landing page");
    return this.executeLandingAudit(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingOptimize(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Otimizando landing page");
    return this.executeLandingOptimize(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingExport(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Exportando landing page");
    return this.executeLandingExport(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingPublish(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Publicando landing page");
    return this.executeLandingPublish(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingAbTest(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Configurando teste A/B");
    return this.executeLandingAbTest(params, this.landingRunCtx(job), jobCtx);
  }
  private async execLandingAnalyzeReference(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const { params, jobCtx } = await this.landingJobSetup(job, ctx, "Analisando referência visual");
    return this.executeLandingAnalyzeReference(params, this.landingRunCtx(job), jobCtx);
  }

  async landingPageCreateTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.create", TOOLS.landingPageCreate, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async landingPageEditTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.edit", TOOLS.landingPageEdit, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async landingPagePreviewTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.preview", TOOLS.landingPagePreview, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async landingPageRenderTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.render", TOOLS.landingPageRender, params, runCtx, { issueId, timeoutMs: 20 * 60_000 });
  }
  async landingPageAuditTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.audit", TOOLS.landingPageAudit, params, runCtx, { issueId, timeoutMs: 20 * 60_000 });
  }
  async landingPageOptimizeTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.optimize", TOOLS.landingPageOptimize, params, runCtx, { issueId, timeoutMs: 30 * 60_000 });
  }
  async landingPageExportTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.export", TOOLS.landingPageExport, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async landingPagePublishTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.publish", TOOLS.landingPagePublish, params, runCtx, { issueId, timeoutMs: 15 * 60_000 });
  }
  async landingPageAbTestTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.ab-test", TOOLS.landingPageAbTest, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }
  async landingPageAnalyzeReferenceTool(params: Record<string, unknown>, runCtx: RunCtxLike): Promise<JsonObject> {
    const issueId = await this.resolveIssueId(params.issueId, runCtx);
    return this.enqueueAndWait("landing.analyze-reference", TOOLS.landingPageAnalyzeReference, params, runCtx, { issueId, timeoutMs: 10 * 60_000 });
  }

  async getLandingProjectPayload(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const { row, doc, metaLanding } = await this.loadLandingProject(companyId, params);
    const versions = await this.db.listStudioVersions(row.id, companyId, lnum(params.versionLimit) ?? 30);
    return {
      project: this.studioProjectPayload(row, true),
      document: doc as unknown as JsonObject,
      landing: lrec(lrec(normalizeStudioDocument(row.document).metadata).landing) as JsonObject,
      files: lrec(metaLanding.files) as JsonObject,
      publication: lrec(metaLanding.publication) as JsonObject,
      lastAudit: lrec(metaLanding.lastAudit) as JsonObject,
      lastRender: lrec(metaLanding.lastRender) as JsonObject,
      previewUrl: this.landingPreviewUrl(row.id, companyId),
      editorUrl: this.landingEditorUrl(row.id),
      sourceHash: doc.sourceHash ?? null,
      versions: versions.map((v) => ({
        id: v.id, version: v.version, sha256: v.sha256, summary: v.summary, createdAt: v.createdAt,
        ...(params.includeVersionDocuments === true ? { document: lrec(lrec(normalizeStudioDocument(v.document).metadata).landing).document ?? null } : {}),
      })) as unknown as JsonObject[],
    };
  }

  async getHyperframesProjectPayload(companyId: string, params: Record<string, unknown>): Promise<JsonObject> {
    const { row, doc, studioDoc } = await this.loadHyperframesProject(companyId, params);
    const timeline = (asRecord(studioDoc.metadata).hyperframesTimeline ?? null) as JsonObject | null;
    return {
      project: this.studioProjectPayload(row, true),
      document: row.document,
      hyperframes: doc as unknown as JsonObject,
      timeline,
      versions: (await this.db.listStudioVersions(row.id, companyId, asNumber(params.versionLimit) ?? 30)).map((v) => ({
        id: v.id, version: v.version, sha256: v.sha256, summary: v.summary,
        ...(params.includeVersionDocuments === true ? { document: v.document } : {}),
        createdAt: v.createdAt,
      })),
    };
  }

}

function plannerThemeFallback(brand: BrandKit, plan: ArtDirectionPlan | null): SceneTheme {
  return themeFromBrand(brand, plan);
}

function round2(value: number): number { return Math.round(value * 100) / 100; }
function asVec3Safe(value: unknown[], fallback: [number, number, number]): [number, number, number] {
  return [
    Number.isFinite(Number(value[0])) ? Number(value[0]) : fallback[0],
    Number.isFinite(Number(value[1])) ? Number(value[1]) : fallback[1],
    Number.isFinite(Number(value[2])) ? Number(value[2]) : fallback[2],
  ];
}
function kf(time: number, value: unknown, easing = "easeInOut"): { time: number; value: unknown; easing: string } {
  return { time: Math.round(time * 1000) / 1000, value, easing };
}

function hfRec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function hfArr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function roundMsToSeconds(ms: number): number {
  return Math.max(0.5, Math.round((Number.isFinite(ms) ? ms : 1000) / 10) / 100);
}
function resolveHyperframesPaletteFromBrand(brand: BrandKit | null, overrides: Record<string, unknown>): Record<string, string> {
  const base: Record<string, string> = {
    primary: "#5C94F2", secondary: "#59E4EA", accent: "#A36AF1", background: "#0B101C", surface: "#141D2D",
    text: "#F4F7FC", muted: "#A9B6CA",
    ...(brand?.palette ? Object.fromEntries(Object.entries(brand.palette).filter(([, v]) => typeof v === "string")) as Record<string, string> : {}),
    ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => typeof v === "string")) as Record<string, string>,
  };
  return base;
}

export function formatEngineError(err: unknown): { message: string; code: string; details: Record<string, unknown> } {
  return serializeError(err);
}
