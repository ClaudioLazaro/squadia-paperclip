import { execFile } from "node:child_process";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { ArtifactService, type ArtifactWithDelivery } from "./artifact-service.js";
import { getBrandKit, setBrandKit } from "./brand.js";
import { ComponentManager, probeBinaryVersion, resolvePlatformKey, type BinaryName, type ComponentCatalogEntry, type InstallProgress, type PlatformKey } from "./components.js";
import { buildSlidesPdf, composeLocalImage, type ImageOutputFormat } from "./composer.js";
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
import { listConfiguredProviders, localProviderCatalog, ProviderService } from "./providers.js";
import { renderHtmlDocument, renderSvgDocument } from "./render.js";
import { pickSourceInput, resolveSource, type SourceRefInput } from "./source-resolver.js";
import { SqlCreativeDb } from "./sql-store.js";
import { estimateCuesFromScript, formatSrt, formatVtt, normalizeCues, parseSrt, type SubtitleCue } from "./subtitles.js";
import { getTemplate, listTemplates, saveTemplate } from "./templates.js";
import type {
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
      .filter((entry) => entry.id && ["image", "video", "tts", "stt"].includes(entry.kind)) as RuntimeConfig["providers"];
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
      engineVersion: "0.1.0",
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

export function formatEngineError(err: unknown): { message: string; code: string; details: Record<string, unknown> } {
  return serializeError(err);
}
