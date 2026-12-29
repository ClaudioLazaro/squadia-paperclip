import { execFile } from "node:child_process";
import sharp from "sharp";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ArtifactService, type ArtifactWithDelivery } from "./artifact-service.js";
import { buildArtDirection, normalizeArtDirectionPlan, artDirectionSummary, normalizeBrief, type ArtDirectionPlan } from "./art-direction.js";
import { getBrandKit, setBrandKit } from "./brand.js";
import { ComponentManager, probeBinaryVersion, resolvePlatformKey, type BinaryName, type ComponentCatalogEntry, type InstallProgress, type PlatformKey } from "./components.js";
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
  TERMINAL_JOB_STATUSES,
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
import { ensureLayout, layoutFor, newId, nowIso, resolveDataDir, sanitizeFilename, sha256Hex, slugFromFilename, type DataLayout } from "./paths.js";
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
  CreativeDb,
  HostBridge,
  JsonObject,
  JobRow,
  RuntimeConfig,
  TemplateRow,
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
  if (raw.openaiTtsModel !== undefined) config.openaiTtsModel = String(raw.openaiTtsModel);
  if (raw.openaiTtsVoice !== undefined) config.openaiTtsVoice = String(raw.openaiTtsVoice);
  if (raw.openaiSttModel !== undefined) config.openaiSttModel = String(raw.openaiSttModel);
  if (raw.openaiVisionModel !== undefined) config.openaiVisionModel = String(raw.openaiVisionModel);
  if (raw.comfyuiUrl !== undefined) config.comfyuiUrl = String(raw.comfyuiUrl);
  if (raw.comfyuiApiKey !== undefined) config.comfyuiApiKey = raw.comfyuiApiKey as RuntimeConfig["comfyuiApiKey"];
  if (raw.comfyuiWorkflow && typeof raw.comfyuiWorkflow === "object") config.comfyuiWorkflow = raw.comfyuiWorkflow as JsonObject;
  if (raw.comfyuiCheckpoint !== undefined) config.comfyuiCheckpoint = String(raw.comfyuiCheckpoint);
  if (Array.isArray(raw.providers)) {
    config.providers = raw.providers
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)))
      .map((entry) => ({
        id: String(entry.id ?? ""),
        kind: String(entry.kind ?? "") as RuntimeConfig["providers"] extends Array<infer P> ? (P extends { kind: infer K } ? K : never) : never,
        type: entry.type === "comfyui" ? "comfyui" : entry.type === "openai" ? "openai" : undefined,
        baseUrl: typeof entry.baseUrl === "string" ? entry.baseUrl : undefined,
        secretRef: entry.secretRef as RuntimeConfig["openaiApiKey"],
        model: typeof entry.model === "string" ? entry.model : undefined,
        voice: typeof entry.voice === "string" ? entry.voice : undefined,
        workflow: entry.workflow && typeof entry.workflow === "object" ? entry.workflow as JsonObject : undefined,
        checkpoint: typeof entry.checkpoint === "string" ? entry.checkpoint : undefined,
        enabled: entry.enabled !== false,
        costPerCallCents: asNumber(entry.costPerCallCents),
        timeoutMs: asNumber(entry.timeoutMs),
      }))
      .filter((entry) => entry.id && ["image", "video", "tts", "stt", "vision"].includes(entry.kind)) as RuntimeConfig["providers"];
  }
  return config;
}

export class CreativeEngine {
  readonly host: HostBridge;
  readonly db: CreativeDb;
  readonly layout: DataLayout;
  readonly components: ComponentManager;
  readonly providers: ProviderService;
  readonly artifacts: ArtifactService;
  readonly queue: JobQueue;
  readonly env: NodeJS.ProcessEnv;
  readonly logger: HostBridge["logger"];
  private pollTimer: NodeJS.Timeout | null = null;
  private initialized = false;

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
    this.pollTimer = setInterval(() => this.queue.kick(), 15_000);
    this.pollTimer.unref?.();
  }

  dispose(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.queue.dispose();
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
        const record = source as SceneImageSource;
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

  async systemInfo(companyId: string): Promise<JsonObject> {
    const binaries: JsonObject = {};
    const names: BinaryName[] = ["ffmpeg", "ffprobe", "piper", "whisper-cli", "chromium"];
    const resolved = await Promise.all(names.map(async (name) => ({ name, result: await this.components.resolveBinary(name) })));
    for (const { name, result } of resolved) {
      if (!result) {
        binaries[name] = { available: false };
        continue;
      }
      const version = await probeBinaryVersion(
        result.path,
        name === "chromium" ? ["--version"] : name === "piper" ? ["--help"] : ["-version"],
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
      engineVersion: "0.2.0",
      bundledFonts: (await import("./fonts.js")).bundledFontCatalog(),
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
    return this.enqueueAndWait(
      "components.install",
      "creative_components_install",
      { componentId, authorize: asBool(params.authorize), waitMs: params.waitMs },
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

  private async execInstallComponent(job: JobRow, ctx: JobExecutionContext): Promise<JsonObject> {
    const params = this.jobParams(job);
    const componentId = asString(params.componentId);
    if (!componentId) throw new CreativeError("component_id_required", "componentId é obrigatório");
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
