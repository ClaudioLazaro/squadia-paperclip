import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CreativeEngine } from "../src/engine.js";
import type {
  ArtDirectionRow,
  ArtifactRow,
  BrandKit,
  ComponentStateRow,
  CreativeDb,
  HostBridge,
  JobEventRow,
  JobPatch,
  JobRow,
  JsonObject,
  ProviderUsageRow,
  SceneFilter,
  SceneRow,
  TemplateRow,
  UploadedAttachment,
  VisualReviewFilter,
  VisualReviewRow,
  StudioProjectRow,
  StudioProjectFilter,
  StudioVersionRow,
  CreativeAssetRow,
  CreativeAssetFilter,
  CreativeAssetVersionRow,
  CreativeMemoryFilter,
  CreativeMemoryRow,
  ProviderUsageFilter,
  VideoAnalysisRow,
  VideoAnalysisFilter,
  ProductionRunRow,
  ProductionRunFilter,
  ProductionRunPatch,
  ProductionStepRow,
} from "../src/types.js";
import type { ComponentCatalogEntry, PlatformKey } from "../src/components.js";

export class MemoryCreativeDb implements CreativeDb {
  brands = new Map<string, BrandKit>();
  templates = new Map<string, TemplateRow>();
  jobs = new Map<string, JobRow>();
  events: JobEventRow[] = [];
  artifacts = new Map<string, ArtifactRow>();
  components = new Map<string, ComponentStateRow>();
  usage: ProviderUsageRow[] = [];
  artDirections = new Map<string, ArtDirectionRow>();
  scenes = new Map<string, SceneRow>();
  visualReviews = new Map<string, VisualReviewRow>();
  studioProjects = new Map<string, StudioProjectRow>();
  studioVersions: StudioVersionRow[] = [];
  assets = new Map<string, CreativeAssetRow>();
  assetVersions: CreativeAssetVersionRow[] = [];
  productionRuns = new Map<string, ProductionRunRow>();
  productionSteps: ProductionStepRow[] = [];
  memoryItems = new Map<string, CreativeMemoryRow>();
  videoAnalyses = new Map<string, VideoAnalysisRow>();

  async getBrandKit(companyId: string): Promise<BrandKit | null> {
    return this.brands.get(companyId) ?? null;
  }
  async upsertBrandKit(brand: BrandKit): Promise<void> {
    this.brands.set(brand.companyId, { ...brand });
  }
  async listTemplates(companyId: string): Promise<TemplateRow[]> {
    return [...this.templates.values()].filter((t) => t.companyId === companyId);
  }
  async upsertTemplate(template: TemplateRow): Promise<void> {
    this.templates.set(`${template.companyId}:${template.slug}`, { ...template });
  }
  async insertJob(job: JobRow): Promise<void> {
    this.jobs.set(job.id, { ...job });
  }
  async getJob(id: string): Promise<JobRow | null> {
    const job = this.jobs.get(id);
    return job ? { ...job } : null;
  }
  async listJobs(filter: {
    companyId?: string;
    issueId?: string;
    statuses?: JobRow["status"][];
    limit?: number;
  }): Promise<JobRow[]> {
    let rows = [...this.jobs.values()];
    if (filter.companyId) rows = rows.filter((j) => j.companyId === filter.companyId);
    if (filter.issueId) rows = rows.filter((j) => j.issueId === filter.issueId);
    if (filter.statuses && filter.statuses.length > 0) rows = rows.filter((j) => filter.statuses!.includes(j.status));
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 50).map((j) => ({ ...j }));
  }
  async updateJob(id: string, patch: JobPatch): Promise<boolean> {
    const job = this.jobs.get(id);
    if (!job) return false;
    Object.assign(job, patch);
    return true;
  }
  async claimJob(id: string, startedAt: string, workDir: string | null): Promise<JobRow | null> {
    const job = this.jobs.get(id);
    if (!job || job.status !== "queued" || job.cancelRequested) return null;
    job.status = "running";
    job.attempts += 1;
    job.startedAt = startedAt;
    job.workDir = workDir;
    job.updatedAt = startedAt;
    job.progress = 0;
    job.error = null;
    job.errorCode = null;
    return { ...job };
  }
  async listRunningJobs(): Promise<JobRow[]> {
    return [...this.jobs.values()].filter((j) => j.status === "running").map((j) => ({ ...j }));
  }
  async addJobEvent(event: JobEventRow): Promise<void> {
    this.events.push({ ...event });
  }
  async listJobEvents(jobId: string, limit = 100): Promise<JobEventRow[]> {
    return this.events.filter((e) => e.jobId === jobId).slice(0, limit);
  }
  async insertArtifact(artifact: ArtifactRow): Promise<void> {
    this.artifacts.set(artifact.id, { ...artifact });
  }
  async nextArtifactVersion(companyId: string, issueId: string | null, slug: string): Promise<number> {
    const versions = [...this.artifacts.values()]
      .filter((a) => a.companyId === companyId && a.issueId === issueId && a.slug === slug)
      .map((a) => a.version);
    return (versions.length ? Math.max(...versions) : 0) + 1;
  }
  async getArtifact(id: string): Promise<ArtifactRow | null> {
    const artifact = this.artifacts.get(id);
    return artifact ? { ...artifact } : null;
  }
  async listArtifacts(filter: { companyId: string; issueId?: string | null; ids?: string[]; missingDelivery?: boolean; limit?: number }): Promise<ArtifactRow[]> {
    let rows = [...this.artifacts.values()].filter((a) => a.companyId === filter.companyId);
    if (filter.issueId) rows = rows.filter((a) => a.issueId === filter.issueId);
    if (filter.ids && filter.ids.length > 0) rows = rows.filter((a) => filter.ids!.includes(a.id));
    if (filter.missingDelivery) rows = rows.filter((a) => !a.attachmentId && !a.workProductId);
    return rows.slice(0, filter.limit ?? 50).map((a) => ({ ...a }));
  }
  async updateArtifact(id: string, patch: Partial<ArtifactRow>): Promise<void> {
    const artifact = this.artifacts.get(id);
    if (!artifact) return;
    Object.assign(artifact, patch);
  }
  async getComponent(componentId: string): Promise<ComponentStateRow | null> {
    const row = this.components.get(componentId);
    return row ? { ...row } : null;
  }
  async listComponents(): Promise<ComponentStateRow[]> {
    return [...this.components.values()];
  }
  async upsertComponent(row: ComponentStateRow): Promise<void> {
    this.components.set(row.componentId, { ...row });
  }
  async removeComponent(componentId: string): Promise<void> {
    this.components.delete(componentId);
  }
  async recordProviderUsage(row: ProviderUsageRow): Promise<void> {
    this.usage.push({ ...row });
  }
  async listProviderUsage(jobId: string): Promise<ProviderUsageRow[]> {
    return this.usage.filter((u) => u.jobId === jobId);
  }
  async insertArtDirection(row: ArtDirectionRow): Promise<void> {
    this.artDirections.set(row.id, { ...row });
  }
  async getArtDirection(id: string): Promise<ArtDirectionRow | null> {
    const row = this.artDirections.get(id);
    return row ? { ...row } : null;
  }
  async listArtDirections(filter: { companyId: string; issueId?: string | null; limit?: number }): Promise<ArtDirectionRow[]> {
    let rows = [...this.artDirections.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.issueId) rows = rows.filter((row) => row.issueId === filter.issueId);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 20).map((row) => ({ ...row }));
  }
  async insertScene(row: SceneRow): Promise<void> {
    this.scenes.set(row.id, { ...row });
  }
  async getScene(id: string): Promise<SceneRow | null> {
    const row = this.scenes.get(id);
    return row ? { ...row } : null;
  }
  async listScenes(filter: SceneFilter): Promise<SceneRow[]> {
    let rows = [...this.scenes.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.issueId) rows = rows.filter((row) => row.issueId === filter.issueId);
    if (filter.sceneKey) rows = rows.filter((row) => row.sceneKey === filter.sceneKey);
    if (filter.kind) rows = rows.filter((row) => row.kind === filter.kind);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version);
    return rows.slice(0, filter.limit ?? 30).map((row) => ({ ...row }));
  }
  async nextSceneVersion(companyId: string, sceneKey: string): Promise<number> {
    const versions = [...this.scenes.values()]
      .filter((row) => row.companyId === companyId && row.sceneKey === sceneKey)
      .map((row) => row.version);
    return (versions.length ? Math.max(...versions) : 0) + 1;
  }
  async insertVisualReview(row: VisualReviewRow): Promise<void> {
    this.visualReviews.set(row.id, { ...row });
  }
  async listVisualReviews(filter: VisualReviewFilter): Promise<VisualReviewRow[]> {
    let rows = [...this.visualReviews.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.artifactId) rows = rows.filter((row) => row.artifactId === filter.artifactId);
    if (filter.sceneId) rows = rows.filter((row) => row.sceneId === filter.sceneId);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 20).map((row) => ({ ...row }));
  }

  async insertStudioProject(row: StudioProjectRow): Promise<void> {
    this.studioProjects.set(row.id, { ...row });
  }
  async updateStudioProject(id: string, patch: Partial<StudioProjectRow>): Promise<boolean> {
    const row = this.studioProjects.get(id);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
  async getStudioProject(id: string): Promise<StudioProjectRow | null> {
    const row = this.studioProjects.get(id);
    return row ? { ...row } : null;
  }
  async listStudioProjects(filter: StudioProjectFilter): Promise<StudioProjectRow[]> {
    let rows = [...this.studioProjects.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.clientId) rows = rows.filter((row) => row.clientId === filter.clientId);
    if (filter.campaignId) rows = rows.filter((row) => row.campaignId === filter.campaignId);
    if (filter.kind) rows = rows.filter((row) => row.kind === filter.kind);
    if (filter.status) rows = rows.filter((row) => row.status === filter.status);
    if (filter.search) rows = rows.filter((row) => row.name.toLowerCase().includes(filter.search!.toLowerCase()));
    rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return rows.slice(0, filter.limit ?? 50).map((row) => ({ ...row }));
  }
  async deleteStudioProject(id: string, companyId: string): Promise<boolean> {
    const row = this.studioProjects.get(id);
    if (!row || row.companyId !== companyId) return false;
    this.studioProjects.delete(id);
    this.studioVersions = this.studioVersions.filter((version) => version.projectId !== id);
    return true;
  }
  async insertStudioVersion(row: StudioVersionRow): Promise<void> {
    this.studioVersions.push({ ...row });
  }
  async listStudioVersions(projectId: string, companyId: string, limit = 30): Promise<StudioVersionRow[]> {
    return this.studioVersions
      .filter((row) => row.projectId === projectId && row.companyId === companyId)
      .sort((a, b) => b.version - a.version)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
  async insertAsset(row: CreativeAssetRow): Promise<void> {
    this.assets.set(row.id, { ...row });
  }
  async updateAsset(id: string, patch: Partial<CreativeAssetRow>): Promise<boolean> {
    const row = this.assets.get(id);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
  async getAsset(id: string): Promise<CreativeAssetRow | null> {
    const row = this.assets.get(id);
    return row ? { ...row } : null;
  }
  async listAssets(filter: CreativeAssetFilter): Promise<CreativeAssetRow[]> {
    let rows = [...this.assets.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.clientId) rows = rows.filter((row) => row.clientId === filter.clientId);
    if (filter.campaignId) rows = rows.filter((row) => row.campaignId === filter.campaignId);
    if (filter.kinds && filter.kinds.length > 0) rows = rows.filter((row) => filter.kinds!.includes(row.kind));
    if (filter.statuses && filter.statuses.length > 0) rows = rows.filter((row) => filter.statuses!.includes(row.status));
    if (filter.approved !== undefined && filter.approved !== null) rows = rows.filter((row) => row.approved === filter.approved);
    if (filter.search) rows = rows.filter((row) => row.name.toLowerCase().includes(filter.search!.toLowerCase()) || (row.description ?? "").toLowerCase().includes(filter.search!.toLowerCase()));
    if (filter.tags && filter.tags.length > 0) rows = rows.filter((row) => filter.tags!.every((tag) => row.tags.includes(tag)));
    rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return rows.slice(0, filter.limit ?? 100).map((row) => ({ ...row }));
  }
  async insertAssetVersion(row: CreativeAssetVersionRow): Promise<void> {
    this.assetVersions.push({ ...row });
  }
  async listAssetVersions(assetId: string, companyId: string, limit = 30): Promise<CreativeAssetVersionRow[]> {
    return this.assetVersions
      .filter((row) => row.assetId === assetId && row.companyId === companyId)
      .sort((a, b) => b.version - a.version)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
  async insertProductionRun(row: ProductionRunRow): Promise<void> {
    this.productionRuns.set(row.id, { ...row });
  }
  async updateProductionRun(id: string, patch: ProductionRunPatch): Promise<boolean> {
    const row = this.productionRuns.get(id);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
  async getProductionRun(id: string): Promise<ProductionRunRow | null> {
    const row = this.productionRuns.get(id);
    return row ? { ...row } : null;
  }
  async listProductionRuns(filter: ProductionRunFilter): Promise<ProductionRunRow[]> {
    let rows = [...this.productionRuns.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.issueId) rows = rows.filter((row) => row.issueId === filter.issueId);
    if (filter.status) rows = rows.filter((row) => row.status === filter.status);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 50).map((row) => ({ ...row }));
  }
  async insertProductionStep(row: ProductionStepRow): Promise<void> {
    this.productionSteps.push({ ...row });
  }
  async listProductionSteps(runId: string, companyId: string, limit = 200): Promise<ProductionStepRow[]> {
    return this.productionSteps
      .filter((row) => row.runId === runId && row.companyId === companyId)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }
  async insertMemoryItem(row: CreativeMemoryRow): Promise<void> {
    this.memoryItems.set(row.id, { ...row });
  }
  async updateMemoryItem(id: string, patch: Partial<CreativeMemoryRow>): Promise<boolean> {
    const row = this.memoryItems.get(id);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
  async getMemoryItem(id: string): Promise<CreativeMemoryRow | null> {
    const row = this.memoryItems.get(id);
    return row ? { ...row } : null;
  }
  async listMemoryItems(filter: CreativeMemoryFilter): Promise<CreativeMemoryRow[]> {
    let rows = [...this.memoryItems.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.kinds && filter.kinds.length > 0) rows = rows.filter((row) => filter.kinds!.includes(row.kind));
    if (filter.activeOnly !== false) rows = rows.filter((row) => row.status === "active");
    if (filter.tags && filter.tags.length > 0) rows = rows.filter((row) => filter.tags!.some((tag) => row.tags.includes(tag)));
    rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return rows.slice(0, filter.limit ?? 200).map((row) => ({ ...row }));
  }
  async insertVideoAnalysis(row: VideoAnalysisRow): Promise<void> {
    this.videoAnalyses.set(row.id, { ...row });
  }
  async updateVideoAnalysis(id: string, patch: Partial<VideoAnalysisRow>): Promise<boolean> {
    const row = this.videoAnalyses.get(id);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
  async getVideoAnalysis(id: string): Promise<VideoAnalysisRow | null> {
    const row = this.videoAnalyses.get(id);
    return row ? { ...row } : null;
  }
  async listVideoAnalyses(filter: VideoAnalysisFilter): Promise<VideoAnalysisRow[]> {
    let rows = [...this.videoAnalyses.values()].filter((row) => row.companyId === filter.companyId);
    if (filter.clientId) rows = rows.filter((row) => row.clientId === filter.clientId);
    if (filter.campaignId) rows = rows.filter((row) => row.campaignId === filter.campaignId);
    if (filter.sourceSha256) rows = rows.filter((row) => row.sourceSha256 === filter.sourceSha256);
    if (filter.statuses?.length) rows = rows.filter((row) => filter.statuses!.includes(row.status));
    if (filter.kinds?.length) rows = rows.filter((row) => filter.kinds!.includes(row.kind));
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 100).map((row) => ({ ...row }));
  }
  async listProviderUsageByCompany(filter: ProviderUsageFilter): Promise<ProviderUsageRow[]> {
    let rows = this.usage.filter((row) => row.companyId === filter.companyId);
    if (filter.jobId) rows = rows.filter((row) => row.jobId === filter.jobId);
    if (filter.providerId) rows = rows.filter((row) => row.providerId === filter.providerId);
    if (filter.status) rows = rows.filter((row) => row.status === filter.status);
    if (filter.since) rows = rows.filter((row) => row.createdAt >= filter.since!);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return rows.slice(0, filter.limit ?? 500).map((row) => ({ ...row }));
  }
}

export interface FakeHostOptions {
  configs?: Record<string, Record<string, unknown>>;
  secrets?: Record<string, string>;
  runIssues?: Record<string, string>;
}

export class FakeHost implements HostBridge {
  configs: Record<string, Record<string, unknown>>;
  secrets: Record<string, string>;
  runIssues: Record<string, string>;
  uploads = new Map<string, { input: Parameters<HostBridge["uploadAttachment"]>[0]; bytes: Buffer }>();
  confirmations: Array<{ issueId: string; interaction: unknown; companyId: string; options: unknown }> = [];
  activities: Array<Record<string, unknown>> = [];
  logs: Array<{ level: string; message: string; meta?: Record<string, unknown> }> = [];
  fetchImpl: typeof fetch;

  constructor(options: FakeHostOptions = {}) {
    this.configs = options.configs ?? {};
    this.secrets = options.secrets ?? {};
    this.runIssues = options.runIssues ?? {};
    this.fetchImpl = fetch;
  }

  async companyConfig(companyId: string): Promise<Record<string, unknown>> {
    return this.configs[companyId] ?? {};
  }
  async resolveSecret(ref: unknown, options: { companyId: string; configPath: string }): Promise<string> {
    const secretId = typeof ref === "string" ? ref : (ref as { secretId?: string })?.secretId;
    if (!secretId || !(secretId in this.secrets)) {
      throw new Error(`Secret not found at ${options.configPath}`);
    }
    return this.secrets[secretId]!;
  }
  async query<T = Record<string, unknown>>(_sql: string, _params?: unknown[]): Promise<T[]> {
    return [] as T[];
  }
  async execute(_sql: string, _params?: unknown[]): Promise<{ rowCount: number }> {
    return { rowCount: 0 };
  }
  async uploadAttachment(input: Parameters<HostBridge["uploadAttachment"]>[0]): Promise<UploadedAttachment> {
    const bytes = input.filePath ? await readFile(input.filePath) : Buffer.from(input.contentBase64 ?? "", "base64");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const attachmentId = randomUUID();
    this.uploads.set(attachmentId, { input, bytes });
    return {
      attachmentId,
      artifactWorkProductId: input.createdByRunId ? randomUUID() : null,
      contentType: input.contentType,
      byteSize: bytes.length,
      sha256,
      originalFilename: input.originalFilename,
    };
  }
  async getAttachmentContent(attachmentId: string, companyId: string, _options?: { maxBytes?: number | null }) {
    const upload = this.uploads.get(attachmentId);
    if (!upload) return null;
    if (upload.input.companyId !== companyId) return null;
    return {
      attachmentId,
      contentType: upload.input.contentType,
      byteSize: upload.bytes.length,
      sha256: createHash("sha256").update(upload.bytes).digest("hex"),
      originalFilename: upload.input.originalFilename,
      contentBase64: upload.bytes.toString("base64"),
    };
  }
  async requestConfirmation(
    issueId: string,
    interaction: Parameters<NonNullable<HostBridge["requestConfirmation"]>>[1],
    companyId: string,
    options?: { authorAgentId?: string },
  ): Promise<{ id: string }> {
    this.confirmations.push({ issueId, interaction, companyId, options });
    return { id: randomUUID() };
  }
  async logActivity(entry: Record<string, unknown>): Promise<void> {
    this.activities.push(entry);
  }
  async fetch(url: string, init?: RequestInit): Promise<Response> {
    return this.fetchImpl(url, init);
  }
  async resolveIssueForRun(runId: string, _companyId: string): Promise<string | null> {
    return this.runIssues[runId] ?? null;
  }
  logger = {
    info: (message: string, meta?: Record<string, unknown>) => {
      this.logs.push({ level: "info", message, meta });
    },
    warn: (message: string, meta?: Record<string, unknown>) => {
      this.logs.push({ level: "warn", message, meta });
    },
    error: (message: string, meta?: Record<string, unknown>) => {
      this.logs.push({ level: "error", message, meta });
    },
    debug: (message: string, meta?: Record<string, unknown>) => {
      this.logs.push({ level: "debug", message, meta });
    },
  };
}

export const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
export const ISSUE_ID = "22222222-2222-4222-8222-222222222222";
export const RUN_ID = "33333333-3333-4333-8333-333333333333";
export const AGENT_ID = "44444444-4444-4444-8444-444444444444";

export function runCtx(overrides: Partial<{ companyId: string; agentId: string; runId: string; projectId: string }> = {}) {
  return {
    companyId: COMPANY_ID,
    agentId: AGENT_ID,
    runId: RUN_ID,
    projectId: undefined,
    ...overrides,
  };
}

export async function createTestEngine(options: {
  host?: FakeHost;
  db?: MemoryCreativeDb;
  configs?: Record<string, Record<string, unknown>>;
  catalog?: readonly ComponentCatalogEntry[];
  platform?: PlatformKey | null;
  autoInstallEssential?: boolean;
  dataDir?: string;
  env?: Record<string, string | undefined>;
} = {}): Promise<{
  engine: CreativeEngine;
  host: FakeHost;
  db: MemoryCreativeDb;
  dataDir: string;
  cleanup: () => Promise<void>;
}> {
  const tmp = options.dataDir ? null : await mkdtemp(path.join(os.tmpdir(), "creative-engine-test-"));
  const dataDir = options.dataDir ?? tmp!;
  const db = options.db ?? new MemoryCreativeDb();
  const host = options.host ?? new FakeHost({
    configs: options.configs,
    runIssues: { [RUN_ID]: ISSUE_ID },
  });
  if (!host.runIssues[RUN_ID] && !options.host) host.runIssues[RUN_ID] = ISSUE_ID;
  const engine = await CreativeEngine.create({
    host,
    db,
    dataDir,
    concurrency: 2,
    autoInstallEssential: options.autoInstallEssential ?? false,
    allowLoopbackHttp: true,
    pollIntervalMs: 20,
    catalog: options.catalog,
    platform: options.platform,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return {
    engine,
    host,
    db,
    dataDir,
    cleanup: async () => {
      engine.dispose();
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

export function makeRunResultData(result: JsonObject): JsonObject {
  return result;
}

export function nowForTest(): string {
  return new Date().toISOString();
}
