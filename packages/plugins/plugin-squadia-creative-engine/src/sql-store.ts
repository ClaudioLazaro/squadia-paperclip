import { DB_NAMESPACE } from "./constants.js";
import type {
  ArtDirectionRow,
  ArtifactRow,
  BrandKit,
  ComponentStateRow,
  CreativeAssetFilter,
  CreativeAssetRow,
  CreativeAssetVersionRow,
  CreativeDb,
  CreativeMemoryFilter,
  CreativeMemoryRow,
  JobEventRow,
  JsonObject,
  JobPatch,
  JobRow,
  ProductionRunFilter,
  ProductionRunPatch,
  ProductionRunRow,
  ProductionStepRow,
  ProviderUsageRow,
  ProviderUsageFilter,
  VideoAnalysisRow,
  VideoAnalysisFilter,
  SceneFilter,
  SceneRow,
  StudioProjectFilter,
  StudioProjectRow,
  StudioVersionRow,
  TemplateRow,
  VisualReviewFilter,
  VisualReviewRow,
} from "./types.js";
import type { HostBridge } from "./types.js";
import { DB_NAMESPACE as _NS } from "./constants.js";

const T = {
  brands: `${DB_NAMESPACE}.creative_brand_kits`,
  templates: `${DB_NAMESPACE}.creative_templates`,
  jobs: `${DB_NAMESPACE}.creative_jobs`,
  jobEvents: `${DB_NAMESPACE}.creative_job_events`,
  artifacts: `${DB_NAMESPACE}.creative_artifacts`,
  components: `${DB_NAMESPACE}.creative_components`,
  usage: `${DB_NAMESPACE}.creative_provider_usage`,
  artDirections: `${DB_NAMESPACE}.creative_art_directions`,
  scenes: `${DB_NAMESPACE}.creative_scenes`,
  visualReviews: `${DB_NAMESPACE}.creative_visual_reviews`,
  studioProjects: `${DB_NAMESPACE}.creative_studio_projects`,
  studioVersions: `${DB_NAMESPACE}.creative_studio_versions`,
  assets: `${DB_NAMESPACE}.creative_assets`,
  assetVersions: `${DB_NAMESPACE}.creative_asset_versions`,
  productionRuns: `${DB_NAMESPACE}.creative_production_runs`,
  productionSteps: `${DB_NAMESPACE}.creative_production_steps`,
  memory: `${DB_NAMESPACE}.creative_memory_items`,
  videoAnalyses: `${DB_NAMESPACE}.creative_video_analyses`,
};

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toISOString();
  }
  return new Date().toISOString();
}

function asIsoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : asIso(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function rowToBrand(row: Record<string, unknown>): BrandKit {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    name: String(row.name ?? "SquadIA"),
    language: String(row.language ?? "pt-BR"),
    palette: asJson(row.palette, {} as BrandKit["palette"]),
    fonts: asJson(row.fonts, {} as BrandKit["fonts"]),
    logos: asJson(row.logos, []),
    guidelines: row.guidelines === null || row.guidelines === undefined ? null : String(row.guidelines),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToTemplate(row: Record<string, unknown>): TemplateRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    slug: String(row.slug),
    name: String(row.name),
    kind: String(row.kind) as TemplateRow["kind"],
    description: row.description === null || row.description === undefined ? null : String(row.description),
    spec: asJson(row.spec, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToJob(row: Record<string, unknown>): JobRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    projectId: row.project_id === null || row.project_id === undefined ? null : String(row.project_id),
    runId: row.run_id === null || row.run_id === undefined ? null : String(row.run_id),
    agentId: row.agent_id === null || row.agent_id === undefined ? null : String(row.agent_id),
    toolName: String(row.tool_name),
    kind: String(row.kind),
    status: String(row.status) as JobRow["status"],
    progress: asNumber(row.progress),
    progressLabel: row.progress_label === null || row.progress_label === undefined ? null : String(row.progress_label),
    params: asJson(row.params, {}),
    result: row.result === null || row.result === undefined ? null : asJson(row.result, {}),
    error: row.error === null || row.error === undefined ? null : String(row.error),
    errorCode: row.error_code === null || row.error_code === undefined ? null : String(row.error_code),
    attempts: asNumber(row.attempts),
    maxAttempts: asNumber(row.max_attempts, 2),
    timeoutMs: asNumber(row.timeout_ms, 600000),
    cancelRequested: Boolean(row.cancel_requested),
    workDir: row.work_dir === null || row.work_dir === undefined ? null : String(row.work_dir),
    createdAt: asIso(row.created_at),
    startedAt: asIsoOrNull(row.started_at),
    finishedAt: asIsoOrNull(row.finished_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToEvent(row: Record<string, unknown>): JobEventRow {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    level: (String(row.level ?? "info") as JobEventRow["level"]),
    message: String(row.message ?? ""),
    data: row.data === null || row.data === undefined ? null : asJson(row.data, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToArtifact(row: Record<string, unknown>): ArtifactRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    jobId: row.job_id === null || row.job_id === undefined ? null : String(row.job_id),
    filename: String(row.filename),
    slug: String(row.slug),
    version: asNumber(row.version, 1),
    contentType: String(row.content_type),
    byteSize: asNumber(row.byte_size),
    sha256: String(row.sha256),
    filePath: String(row.file_path),
    attachmentId: row.attachment_id === null || row.attachment_id === undefined ? null : String(row.attachment_id),
    workProductId: row.work_product_id === null || row.work_product_id === undefined ? null : String(row.work_product_id),
    reviewState: String(row.review_state ?? "unreviewed") as ArtifactRow["reviewState"],
    metadata: asJson(row.metadata, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToComponent(row: Record<string, unknown>): ComponentStateRow {
  return {
    componentId: String(row.component_id),
    version: String(row.version),
    installPath: String(row.install_path),
    installSource: String(row.install_source),
    sha256: row.sha256 === null || row.sha256 === undefined ? null : String(row.sha256),
    license: String(row.license),
    status: String(row.status ?? "installed") as ComponentStateRow["status"],
    metadata: asJson(row.metadata, {}),
    installedAt: asIso(row.installed_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToUsage(row: Record<string, unknown>): ProviderUsageRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    jobId: row.job_id === null || row.job_id === undefined ? null : String(row.job_id),
    providerId: String(row.provider_id),
    kind: String(row.kind),
    costCents: asNumber(row.cost_cents),
    status: String(row.status ?? "succeeded"),
    metadata: asJson(row.metadata, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToMemoryItem(row: Record<string, unknown>): CreativeMemoryRow {
  const scopeRaw = String(row.scope ?? "campaign");
  const scope: CreativeMemoryRow["scope"] = scopeRaw === "company" || scopeRaw === "client" ? scopeRaw : "campaign";
  const tagsRaw = asJson<unknown>(row.tags, []);
  const sharedRaw = asJson<unknown>(row.shared_with, []);
  const refsRaw = asJson<unknown>(row.reference_asset_ids, []);
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id === null || row.client_id === undefined ? null : String(row.client_id),
    campaignId: row.campaign_id === null || row.campaign_id === undefined ? null : String(row.campaign_id),
    kind: String(row.kind ?? "reference"),
    name: String(row.name ?? ""),
    description: row.description === null || row.description === undefined ? null : String(row.description),
    tags: Array.isArray(tagsRaw) ? tagsRaw.map(String).filter(Boolean) : [],
    scope,
    sharedWith: Array.isArray(sharedRaw) ? sharedRaw.map(String).filter(Boolean) : [],
    assetId: row.asset_id === null || row.asset_id === undefined ? null : String(row.asset_id),
    referenceAssetIds: Array.isArray(refsRaw) ? refsRaw.map(String).filter(Boolean) : [],
    content: asJson(row.content, {}),
    status: String(row.status ?? "active") === "archived" ? "archived" : "active",
    approved: row.approved !== false,
    createdBy: row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToVideoAnalysis(row: Record<string, unknown>): VideoAnalysisRow {
  const asStringArray = (value: unknown): string[] => {
    const parsed = asJson<unknown>(value, []);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  };
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id === null || row.client_id === undefined ? null : String(row.client_id),
    campaignId: row.campaign_id === null || row.campaign_id === undefined ? null : String(row.campaign_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    sourceAssetId: row.source_asset_id === null || row.source_asset_id === undefined ? null : String(row.source_asset_id),
    sourceArtifactId: row.source_artifact_id === null || row.source_artifact_id === undefined ? null : String(row.source_artifact_id),
    sourceSha256: String(row.source_sha256 ?? ""),
    sourceFilename: String(row.source_filename ?? ""),
    sourceContentType: String(row.source_content_type ?? "video/mp4"),
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : asNumber(row.duration_ms),
    width: row.width === null || row.width === undefined ? null : asNumber(row.width),
    height: row.height === null || row.height === undefined ? null : asNumber(row.height),
    fps: row.fps === null || row.fps === undefined ? null : asNumber(row.fps),
    kind: String(row.kind ?? "analysis"),
    status: String(row.status ?? "queued"),
    language: String(row.language ?? "en"),
    options: asJson(row.options, {}),
    summary: asJson(row.summary, {}),
    knowledge: asJson(row.knowledge, {}),
    semantic: asJson(row.semantic, {}),
    limitations: asStringArray(row.limitations),
    packageDir: String(row.package_dir ?? ""),
    videoMdAssetId: row.video_md_asset_id === null || row.video_md_asset_id === undefined ? null : String(row.video_md_asset_id),
    breakdownAssetId: row.breakdown_asset_id === null || row.breakdown_asset_id === undefined ? null : String(row.breakdown_asset_id),
    reportAssetId: row.report_asset_id === null || row.report_asset_id === undefined ? null : String(row.report_asset_id),
    storyboardAssetId: row.storyboard_asset_id === null || row.storyboard_asset_id === undefined ? null : String(row.storyboard_asset_id),
    timelineAssetId: row.timeline_asset_id === null || row.timeline_asset_id === undefined ? null : String(row.timeline_asset_id),
    keyframes: Array.isArray(asJson<unknown>(row.keyframes, [])) ? asJson<JsonObject[]>(row.keyframes, []) : [],
    artifacts: asJson(row.artifacts, {}),
    providerIds: asStringArray(row.provider_ids),
    costCents: asNumber(row.cost_cents),
    error: row.error === null || row.error === undefined ? null : String(row.error),
    errorCode: row.error_code === null || row.error_code === undefined ? null : String(row.error_code),
    createdBy: row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
    completedAt: asIsoOrNull(row.completed_at),
  };
}

function rowToArtDirection(row: Record<string, unknown>): ArtDirectionRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    name: String(row.name ?? ""),
    segment: String(row.segment ?? "generic"),
    brief: asJson(row.brief, {}),
    plan: asJson(row.plan, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToScene(row: Record<string, unknown>): SceneRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    artDirectionId: row.art_direction_id === null || row.art_direction_id === undefined ? null : String(row.art_direction_id),
    sceneKey: String(row.scene_key ?? ""),
    version: asNumber(row.version, 1),
    parentSceneId: row.parent_scene_id === null || row.parent_scene_id === undefined ? null : String(row.parent_scene_id),
    name: String(row.name ?? ""),
    kind: String(row.kind ?? "image") as SceneRow["kind"],
    width: asNumber(row.width),
    height: asNumber(row.height),
    scene: asJson(row.scene, {}),
    layoutAudit: row.layout_audit === null || row.layout_audit === undefined ? null : asJson(row.layout_audit, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToVisualReview(row: Record<string, unknown>): VisualReviewRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    artifactId: row.artifact_id === null || row.artifact_id === undefined ? null : String(row.artifact_id),
    sceneId: row.scene_id === null || row.scene_id === undefined ? null : String(row.scene_id),
    score: asNumber(row.score),
    passed: Boolean(row.passed),
    threshold: asNumber(row.threshold, 85),
    rubric: asJson(row.rubric, {}),
    criticalFailures: asJson(row.critical_failures, []),
    evidence: asJson(row.evidence, {}),
    methods: asJson(row.methods, {}),
    createdAt: asIso(row.created_at),
  };
}

const JOB_COLUMNS = `id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at`;
const ARTIFACT_COLUMNS = `id, company_id, issue_id, job_id, filename, slug, version, content_type, byte_size, sha256, file_path, attachment_id, work_product_id, review_state, metadata, created_at, updated_at`;


function asStrOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function asNumOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function rowToStudioProject(row: Record<string, unknown>): StudioProjectRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: asStrOrNull(row.client_id),
    campaignId: asStrOrNull(row.campaign_id),
    name: String(row.name),
    kind: String(row.kind ?? "image"),
    width: asNumber(row.width, 1080),
    height: asNumber(row.height, 1080),
    fps: asNumber(row.fps, 30),
    durationMs: asNumber(row.duration_ms, 1000),
    version: asNumber(row.version, 1),
    status: String(row.status ?? "draft"),
    document: asJson<Record<string, unknown>>(row.document, {}),
    thumbnailArtifactId: asStrOrNull(row.thumbnail_artifact_id),
    createdBy: asStrOrNull(row.created_by),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToStudioVersion(row: Record<string, unknown>): StudioVersionRow {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    companyId: String(row.company_id),
    version: asNumber(row.version, 1),
    document: asJson<Record<string, unknown>>(row.document, {}),
    sha256: String(row.sha256 ?? ""),
    summary: asJson<Record<string, unknown>>(row.summary, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToAsset(row: Record<string, unknown>): CreativeAssetRow {
  const status = ["draft", "approved", "archived"].includes(String(row.status)) ? String(row.status) as CreativeAssetRow["status"] : "draft";
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: asStrOrNull(row.client_id),
    campaignId: asStrOrNull(row.campaign_id),
    kind: String(row.kind ?? "reference"),
    name: String(row.name),
    description: asStrOrNull(row.description),
    tags: asJson<string[]>(row.tags, []).filter((tag) => typeof tag === "string"),
    status,
    filename: String(row.filename),
    contentType: String(row.content_type ?? "application/octet-stream"),
    byteSize: asNumber(row.byte_size, 0),
    sha256: String(row.sha256 ?? ""),
    filePath: String(row.file_path),
    width: asNumOrNull(row.width),
    height: asNumOrNull(row.height),
    durationMs: asNumOrNull(row.duration_ms),
    metadata: asJson<Record<string, unknown>>(row.metadata, {}),
    provenance: asJson<Record<string, unknown>>(row.provenance, {}),
    license: asJson<Record<string, unknown>>(row.license, {}),
    version: asNumber(row.version, 1),
    parentId: asStrOrNull(row.parent_id),
    approved: row.approved === true || row.approved === "true",
    createdBy: asStrOrNull(row.created_by),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToAssetVersion(row: Record<string, unknown>): CreativeAssetVersionRow {
  return {
    id: String(row.id),
    assetId: String(row.asset_id),
    companyId: String(row.company_id),
    version: asNumber(row.version, 1),
    filePath: String(row.file_path),
    sha256: String(row.sha256 ?? ""),
    byteSize: asNumber(row.byte_size, 0),
    provenance: asJson<Record<string, unknown>>(row.provenance, {}),
    license: asJson<Record<string, unknown>>(row.license, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToProductionRun(row: Record<string, unknown>): ProductionRunRow {
  const statuses = ["queued", "running", "succeeded", "needs_revision", "failed", "canceled"];
  const status = statuses.includes(String(row.status)) ? String(row.status) as ProductionRunRow["status"] : "queued";
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: asStrOrNull(row.client_id),
    campaignId: asStrOrNull(row.campaign_id),
    issueId: asStrOrNull(row.issue_id),
    projectId: asStrOrNull(row.project_id),
    name: String(row.name),
    brief: asJson<Record<string, unknown>>(row.brief, {}),
    spec: asJson<Record<string, unknown>>(row.spec, {}),
    status,
    currentStage: asStrOrNull(row.current_stage),
    attempts: asNumber(row.attempts, 0),
    maxAttempts: asNumber(row.max_attempts, 3),
    costCents: asNumber(row.cost_cents, 0),
    maxCostCents: asNumber(row.max_cost_cents, 0),
    deadlineAt: asStrOrNull(row.deadline_at),
    result: row.result === null || row.result === undefined ? null : asJson<Record<string, unknown>>(row.result, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
    startedAt: asStrOrNull(row.started_at),
    finishedAt: asStrOrNull(row.finished_at),
  };
}

function rowToProductionStep(row: Record<string, unknown>): ProductionStepRow {
  const statuses = ["running", "succeeded", "failed", "skipped", "needs_revision"];
  const status = statuses.includes(String(row.status)) ? String(row.status) as ProductionStepRow["status"] : "running";
  return {
    id: String(row.id),
    runId: String(row.run_id),
    companyId: String(row.company_id),
    stage: String(row.stage),
    attempt: asNumber(row.attempt, 1),
    status,
    score: asNumOrNull(row.score),
    details: asJson<Record<string, unknown>>(row.details, {}),
    startedAt: asIso(row.started_at),
    finishedAt: asStrOrNull(row.finished_at),
  };
}

const STUDIO_PROJECT_COLUMNS = "id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status, document, thumbnail_artifact_id, created_by, created_at, updated_at";
const STUDIO_VERSION_COLUMNS = "id, project_id, company_id, version, document, sha256, summary, created_at";
const ASSET_COLUMNS = "id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type, byte_size, sha256, file_path, width, height, duration_ms, metadata, provenance, license, version, parent_id, approved, created_by, created_at, updated_at";
const ASSET_VERSION_COLUMNS = "id, asset_id, company_id, version, file_path, sha256, byte_size, provenance, license, created_at";
const PRODUCTION_RUN_COLUMNS = "id, company_id, client_id, campaign_id, issue_id, project_id, name, brief, spec, status, current_stage, attempts, max_attempts, cost_cents, max_cost_cents, deadline_at, result, created_at, updated_at, started_at, finished_at";
const PRODUCTION_STEP_COLUMNS = "id, run_id, company_id, stage, attempt, status, score, details, started_at, finished_at";

export class SqlCreativeDb implements CreativeDb {
  private readonly host: HostBridge;

  constructor(host: HostBridge) {
    this.host = host;
  }

  async getBrandKit(companyId: string): Promise<BrandKit | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, name, language, palette, fonts, logos, guidelines, created_at, updated_at from ${T.brands} where company_id = $1 limit 1`,
      [companyId],
    );
    return rows[0] ? rowToBrand(rows[0]) : null;
  }

  async upsertBrandKit(brand: BrandKit): Promise<void> {
    await this.host.execute(
      `insert into ${T.brands} (id, company_id, name, language, palette, fonts, logos, guidelines, created_at, updated_at) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10) on conflict (company_id) do update set name = $3, language = $4, palette = $5::jsonb, fonts = $6::jsonb, logos = $7::jsonb, guidelines = $8, updated_at = $10`,
      [
        brand.id,
        brand.companyId,
        brand.name,
        brand.language,
        JSON.stringify(brand.palette),
        JSON.stringify(brand.fonts),
        JSON.stringify(brand.logos),
        brand.guidelines,
        brand.createdAt,
        brand.updatedAt,
      ],
    );
  }

  async listTemplates(companyId: string): Promise<TemplateRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, slug, name, kind, description, spec, created_at, updated_at from ${T.templates} where company_id = $1 order by slug asc`,
      [companyId],
    );
    return rows.map(rowToTemplate);
  }

  async upsertTemplate(template: TemplateRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.templates} (id, company_id, slug, name, kind, description, spec, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) on conflict (company_id, slug) do update set name = $4, kind = $5, description = $6, spec = $7::jsonb, updated_at = $9`,
      [
        template.id,
        template.companyId,
        template.slug,
        template.name,
        template.kind,
        template.description,
        JSON.stringify(template.spec),
        template.createdAt,
        template.updatedAt,
      ],
    );
  }

  async insertJob(job: JobRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.jobs} (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
      [
        job.id,
        job.companyId,
        job.issueId,
        job.projectId,
        job.runId,
        job.agentId,
        job.toolName,
        job.kind,
        job.status,
        job.progress,
        job.progressLabel,
        JSON.stringify(job.params),
        job.result === null ? null : JSON.stringify(job.result),
        job.error,
        job.errorCode,
        job.attempts,
        job.maxAttempts,
        job.timeoutMs,
        job.cancelRequested,
        job.workDir,
        job.createdAt,
        job.startedAt,
        job.finishedAt,
        job.updatedAt,
      ],
    );
  }

  async getJob(id: string): Promise<JobRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToJob(rows[0]) : null;
  }

  async listJobs(filter: {
    companyId?: string;
    issueId?: string;
    statuses?: JobRow["status"][];
    limit?: number;
  }): Promise<JobRow[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.companyId) {
      params.push(filter.companyId);
      where.push(`company_id = $${params.length}`);
    }
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map((status) => {
        params.push(status);
        return `$${params.length}`;
      });
      where.push(`status in (${placeholders.join(", ")})`);
    }
    const limit = Math.max(1, Math.min(filter.limit ?? 50, 200));
    params.push(limit);
    const clause = where.length > 0 ? ` where ${where.join(" and ")}` : "";
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs}${clause} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToJob);
  }

  async updateJob(id: string, patch: JobPatch): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.progress !== undefined) add("progress", patch.progress);
    if (patch.progressLabel !== undefined) add("progress_label", patch.progressLabel);
    if (patch.result !== undefined) add("result", patch.result === null ? null : JSON.stringify(patch.result), "::jsonb");
    if (patch.error !== undefined) add("error", patch.error);
    if (patch.errorCode !== undefined) add("error_code", patch.errorCode);
    if (patch.attempts !== undefined) add("attempts", patch.attempts);
    if (patch.cancelRequested !== undefined) add("cancel_requested", patch.cancelRequested);
    if (patch.workDir !== undefined) add("work_dir", patch.workDir);
    if (patch.startedAt !== undefined) add("started_at", patch.startedAt);
    if (patch.finishedAt !== undefined) add("finished_at", patch.finishedAt);
    if (patch.params !== undefined) add("params", JSON.stringify(patch.params), "::jsonb");
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(
      `update ${T.jobs} set ${sets.join(", ")} where id = $1`,
      params,
    );
    return result.rowCount > 0;
  }

  async claimJob(id: string, startedAt: string, workDir: string | null): Promise<JobRow | null> {
    const result = await this.host.execute(
      `update ${T.jobs} set status = 'running', attempts = attempts + 1, started_at = $2, work_dir = $3, updated_at = $2, progress = 0, error = null, error_code = null where id = $1 and status = 'queued' and cancel_requested = false`,
      [id, startedAt, workDir],
    );
    if (result.rowCount <= 0) return null;
    return this.getJob(id);
  }

  async listRunningJobs(): Promise<JobRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs} where status = 'running' order by created_at asc limit 200`,
    );
    return rows.map(rowToJob);
  }

  async addJobEvent(event: JobEventRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.jobEvents} (id, job_id, level, message, data, created_at) values ($1, $2, $3, $4, $5::jsonb, $6)`,
      [event.id, event.jobId, event.level, event.message, event.data === null ? null : JSON.stringify(event.data), event.createdAt],
    );
  }

  async listJobEvents(jobId: string, limit = 100): Promise<JobEventRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, job_id, level, message, data, created_at from ${T.jobEvents} where job_id = $1 order by created_at asc limit $2`,
      [jobId, Math.max(1, Math.min(limit, 500))],
    );
    return rows.map(rowToEvent);
  }

  async insertArtifact(artifact: ArtifactRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.artifacts} (id, company_id, issue_id, job_id, filename, slug, version, content_type, byte_size, sha256, file_path, attachment_id, work_product_id, review_state, metadata, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17)`,
      [
        artifact.id,
        artifact.companyId,
        artifact.issueId,
        artifact.jobId,
        artifact.filename,
        artifact.slug,
        artifact.version,
        artifact.contentType,
        artifact.byteSize,
        artifact.sha256,
        artifact.filePath,
        artifact.attachmentId,
        artifact.workProductId,
        artifact.reviewState,
        JSON.stringify(artifact.metadata),
        artifact.createdAt,
        artifact.updatedAt,
      ],
    );
  }

  async nextArtifactVersion(companyId: string, issueId: string | null, slug: string): Promise<number> {
    const rows = issueId
      ? await this.host.query<Record<string, unknown>>(
          `select coalesce(max(version), 0) as max_version from ${T.artifacts} where company_id = $1 and issue_id = $2 and slug = $3`,
          [companyId, issueId, slug],
        )
      : await this.host.query<Record<string, unknown>>(
          `select coalesce(max(version), 0) as max_version from ${T.artifacts} where company_id = $1 and issue_id is null and slug = $2`,
          [companyId, slug],
        );
    return asNumber(rows[0]?.max_version) + 1;
  }

  async getArtifact(id: string): Promise<ArtifactRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ARTIFACT_COLUMNS} from ${T.artifacts} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToArtifact(rows[0]) : null;
  }

  async listArtifacts(filter: {
    companyId: string;
    issueId?: string | null;
    ids?: string[];
    missingDelivery?: boolean;
    limit?: number;
  }): Promise<ArtifactRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = [`company_id = $1`];
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.ids && filter.ids.length > 0) {
      const placeholders = filter.ids.map((id) => {
        params.push(id);
        return `$${params.length}`;
      });
      where.push(`id in (${placeholders.join(", ")})`);
    }
    if (filter.missingDelivery) where.push("attachment_id is null and work_product_id is null");
    params.push(Math.max(1, Math.min(filter.limit ?? 50, 500)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ARTIFACT_COLUMNS} from ${T.artifacts} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToArtifact);
  }

  async updateArtifact(id: string, patch: Partial<ArtifactRow>): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.reviewState !== undefined) add("review_state", patch.reviewState);
    if (patch.issueId !== undefined) add("issue_id", patch.issueId);
    if (patch.attachmentId !== undefined) add("attachment_id", patch.attachmentId);
    if (patch.workProductId !== undefined) add("work_product_id", patch.workProductId);
    if (patch.metadata !== undefined) add("metadata", JSON.stringify(patch.metadata), "::jsonb");
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return;
    await this.host.execute(`update ${T.artifacts} set ${sets.join(", ")} where id = $1`, params);
  }

  async getComponent(componentId: string): Promise<ComponentStateRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at from ${T.components} where component_id = $1 limit 1`,
      [componentId],
    );
    return rows[0] ? rowToComponent(rows[0]) : null;
  }

  async listComponents(): Promise<ComponentStateRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at from ${T.components} order by component_id asc`,
    );
    return rows.map(rowToComponent);
  }

  async upsertComponent(row: ComponentStateRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.components} (component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) on conflict (component_id) do update set version = $2, install_path = $3, install_source = $4, sha256 = $5, license = $6, status = $7, metadata = $8::jsonb, installed_at = $9, updated_at = $10`,
      [
        row.componentId,
        row.version,
        row.installPath,
        row.installSource,
        row.sha256,
        row.license,
        row.status,
        JSON.stringify(row.metadata),
        row.installedAt,
        row.updatedAt,
      ],
    );
  }

  async removeComponent(componentId: string): Promise<void> {
    await this.host.execute(`delete from ${T.components} where component_id = $1`, [componentId]);
  }

  async recordProviderUsage(row: ProviderUsageRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.usage} (id, company_id, job_id, provider_id, kind, cost_cents, status, metadata, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        row.id,
        row.companyId,
        row.jobId,
        row.providerId,
        row.kind,
        row.costCents,
        row.status,
        JSON.stringify(row.metadata),
        row.createdAt,
      ],
    );
  }

  async listProviderUsage(jobId: string): Promise<ProviderUsageRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, job_id, provider_id, kind, cost_cents, status, metadata, created_at from ${T.usage} where job_id = $1 order by created_at asc limit 100`,
      [jobId],
    );
    return rows.map(rowToUsage);
  }

  async insertArtDirection(row: ArtDirectionRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.artDirections} (id, company_id, issue_id, name, segment, brief, plan, created_at, updated_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
      [row.id, row.companyId, row.issueId, row.name, row.segment, JSON.stringify(row.brief), JSON.stringify(row.plan), row.createdAt, row.updatedAt],
    );
  }

  async getArtDirection(id: string): Promise<ArtDirectionRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, issue_id, name, segment, brief, plan, created_at, updated_at from ${T.artDirections} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToArtDirection(rows[0]) : null;
  }

  async listArtDirections(filter: { companyId: string; issueId?: string | null; limit?: number }): Promise<ArtDirectionRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 20, 100)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, issue_id, name, segment, brief, plan, created_at, updated_at from ${T.artDirections} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToArtDirection);
  }

  async insertScene(row: SceneRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.scenes} (id, company_id, issue_id, art_direction_id, scene_key, version, parent_scene_id, name, kind, width, height, scene, layout_audit, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14)`,
      [row.id, row.companyId, row.issueId, row.artDirectionId, row.sceneKey, row.version, row.parentSceneId, row.name, row.kind, row.width, row.height, JSON.stringify(row.scene), row.layoutAudit === null ? null : JSON.stringify(row.layoutAudit), row.createdAt],
    );
  }

  async getScene(id: string): Promise<SceneRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, issue_id, art_direction_id, scene_key, version, parent_scene_id, name, kind, width, height, scene, layout_audit, created_at from ${T.scenes} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToScene(rows[0]) : null;
  }

  async listScenes(filter: SceneFilter): Promise<SceneRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.sceneKey) {
      params.push(filter.sceneKey);
      where.push(`scene_key = $${params.length}`);
    }
    if (filter.kind) {
      params.push(filter.kind);
      where.push(`kind = $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 30, 200)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, issue_id, art_direction_id, scene_key, version, parent_scene_id, name, kind, width, height, scene, layout_audit, created_at from ${T.scenes} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToScene);
  }

  async nextSceneVersion(companyId: string, sceneKey: string): Promise<number> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select coalesce(max(version), 0) as max_version from ${T.scenes} where company_id = $1 and scene_key = $2`,
      [companyId, sceneKey],
    );
    return asNumber(rows[0]?.max_version) + 1;
  }

  async insertVisualReview(row: VisualReviewRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.visualReviews} (id, company_id, artifact_id, scene_id, score, passed, threshold, rubric, critical_failures, evidence, methods, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12)`,
      [row.id, row.companyId, row.artifactId, row.sceneId, row.score, row.passed, row.threshold, JSON.stringify(row.rubric), JSON.stringify(row.criticalFailures), JSON.stringify(row.evidence), JSON.stringify(row.methods), row.createdAt],
    );
  }

  async listVisualReviews(filter: VisualReviewFilter): Promise<VisualReviewRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.artifactId) {
      params.push(filter.artifactId);
      where.push(`artifact_id = $${params.length}`);
    }
    if (filter.sceneId) {
      params.push(filter.sceneId);
      where.push(`scene_id = $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 20, 100)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, artifact_id, scene_id, score, passed, threshold, rubric, critical_failures, evidence, methods, created_at from ${T.visualReviews} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToVisualReview);
  }

  async insertStudioProject(row: StudioProjectRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.studioProjects} (${STUDIO_PROJECT_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17)`,
      [row.id, row.companyId, row.clientId, row.campaignId, row.name, row.kind, row.width, row.height, row.fps, row.durationMs, row.version, row.status, JSON.stringify(row.document), row.thumbnailArtifactId, row.createdBy, row.createdAt, row.updatedAt],
    );
  }

  async updateStudioProject(id: string, patch: Partial<StudioProjectRow>): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.clientId !== undefined) add("client_id", patch.clientId);
    if (patch.campaignId !== undefined) add("campaign_id", patch.campaignId);
    if (patch.name !== undefined) add("name", patch.name);
    if (patch.kind !== undefined) add("kind", patch.kind);
    if (patch.width !== undefined) add("width", patch.width);
    if (patch.height !== undefined) add("height", patch.height);
    if (patch.fps !== undefined) add("fps", patch.fps);
    if (patch.durationMs !== undefined) add("duration_ms", patch.durationMs);
    if (patch.version !== undefined) add("version", patch.version);
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.document !== undefined) add("document", JSON.stringify(patch.document), "::jsonb");
    if (patch.thumbnailArtifactId !== undefined) add("thumbnail_artifact_id", patch.thumbnailArtifactId);
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(`update ${T.studioProjects} set ${sets.join(", ")} where id = $1`, params);
    return result.rowCount > 0;
  }

  async getStudioProject(id: string): Promise<StudioProjectRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${STUDIO_PROJECT_COLUMNS} from ${T.studioProjects} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToStudioProject(rows[0]) : null;
  }

  async listStudioProjects(filter: StudioProjectFilter): Promise<StudioProjectRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.clientId) {
      params.push(filter.clientId);
      where.push(`client_id = $${params.length}`);
    }
    if (filter.campaignId) {
      params.push(filter.campaignId);
      where.push(`campaign_id = $${params.length}`);
    }
    if (filter.kind) {
      params.push(filter.kind);
      where.push(`kind = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`status = $${params.length}`);
    }
    if (filter.search) {
      params.push(`%${filter.search}%`);
      where.push(`name ilike $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 50, 200)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${STUDIO_PROJECT_COLUMNS} from ${T.studioProjects} where ${where.join(" and ")} order by updated_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToStudioProject);
  }

  async deleteStudioProject(id: string, companyId: string): Promise<boolean> {
    const result = await this.host.execute(
      `delete from ${T.studioProjects} where id = $1 and company_id = $2`,
      [id, companyId],
    );
    return result.rowCount > 0;
  }

  async insertStudioVersion(row: StudioVersionRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.studioVersions} (${STUDIO_VERSION_COLUMNS}) values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8)`,
      [row.id, row.projectId, row.companyId, row.version, JSON.stringify(row.document), row.sha256, JSON.stringify(row.summary), row.createdAt],
    );
  }

  async listStudioVersions(projectId: string, companyId: string, limit = 30): Promise<StudioVersionRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${STUDIO_VERSION_COLUMNS} from ${T.studioVersions} where project_id = $1 and company_id = $2 order by version desc limit $3`,
      [projectId, companyId, Math.max(1, Math.min(limit, 200))],
    );
    return rows.map(rowToStudioVersion);
  }

  async insertAsset(row: CreativeAssetRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.assets} (${ASSET_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19::jsonb, $20::jsonb, $21, $22, $23, $24, $25, $26)`,
      [row.id, row.companyId, row.clientId, row.campaignId, row.kind, row.name, row.description, JSON.stringify(row.tags), row.status, row.filename, row.contentType, row.byteSize, row.sha256, row.filePath, row.width, row.height, row.durationMs, JSON.stringify(row.metadata), JSON.stringify(row.provenance), JSON.stringify(row.license), row.version, row.parentId, row.approved, row.createdBy, row.createdAt, row.updatedAt],
    );
  }

  async updateAsset(id: string, patch: Partial<CreativeAssetRow>): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.clientId !== undefined) add("client_id", patch.clientId);
    if (patch.campaignId !== undefined) add("campaign_id", patch.campaignId);
    if (patch.kind !== undefined) add("kind", patch.kind);
    if (patch.name !== undefined) add("name", patch.name);
    if (patch.description !== undefined) add("description", patch.description);
    if (patch.tags !== undefined) add("tags", JSON.stringify(patch.tags), "::jsonb");
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.filename !== undefined) add("filename", patch.filename);
    if (patch.contentType !== undefined) add("content_type", patch.contentType);
    if (patch.byteSize !== undefined) add("byte_size", patch.byteSize);
    if (patch.sha256 !== undefined) add("sha256", patch.sha256);
    if (patch.filePath !== undefined) add("file_path", patch.filePath);
    if (patch.width !== undefined) add("width", patch.width);
    if (patch.height !== undefined) add("height", patch.height);
    if (patch.durationMs !== undefined) add("duration_ms", patch.durationMs);
    if (patch.metadata !== undefined) add("metadata", JSON.stringify(patch.metadata), "::jsonb");
    if (patch.provenance !== undefined) add("provenance", JSON.stringify(patch.provenance), "::jsonb");
    if (patch.license !== undefined) add("license", JSON.stringify(patch.license), "::jsonb");
    if (patch.version !== undefined) add("version", patch.version);
    if (patch.parentId !== undefined) add("parent_id", patch.parentId);
    if (patch.approved !== undefined) add("approved", patch.approved);
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(`update ${T.assets} set ${sets.join(", ")} where id = $1`, params);
    return result.rowCount > 0;
  }

  async getAsset(id: string): Promise<CreativeAssetRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ASSET_COLUMNS} from ${T.assets} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToAsset(rows[0]) : null;
  }

  async listAssets(filter: CreativeAssetFilter): Promise<CreativeAssetRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.clientId) {
      params.push(filter.clientId);
      where.push(`client_id = $${params.length}`);
    }
    if (filter.campaignId) {
      params.push(filter.campaignId);
      where.push(`campaign_id = $${params.length}`);
    }
    if (filter.kinds && filter.kinds.length > 0) {
      const placeholders = filter.kinds.map((kind) => {
        params.push(kind);
        return `$${params.length}`;
      });
      where.push(`kind in (${placeholders.join(", ")})`);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map((status) => {
        params.push(status);
        return `$${params.length}`;
      });
      where.push(`status in (${placeholders.join(", ")})`);
    }
    if (filter.approved !== undefined && filter.approved !== null) {
      params.push(filter.approved);
      where.push(`approved = $${params.length}`);
    }
    if (filter.search) {
      params.push(`%${filter.search}%`);
      where.push(`(name ilike $${params.length} or description ilike $${params.length})`);
    }
    if (filter.tags && filter.tags.length > 0) {
      const placeholders = filter.tags.map((tag) => {
        params.push(tag);
        return `$${params.length}`;
      });
      where.push(`(${placeholders.map((placeholder) => `tags ? ${placeholder}`).join(" or ")})`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 100, 500)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ASSET_COLUMNS} from ${T.assets} where ${where.join(" and ")} order by updated_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToAsset);
  }

  async insertAssetVersion(row: CreativeAssetVersionRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.assetVersions} (${ASSET_VERSION_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)`,
      [row.id, row.assetId, row.companyId, row.version, row.filePath, row.sha256, row.byteSize, JSON.stringify(row.provenance), JSON.stringify(row.license), row.createdAt],
    );
  }

  async listAssetVersions(assetId: string, companyId: string, limit = 30): Promise<CreativeAssetVersionRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ASSET_VERSION_COLUMNS} from ${T.assetVersions} where asset_id = $1 and company_id = $2 order by version desc limit $3`,
      [assetId, companyId, Math.max(1, Math.min(limit, 200))],
    );
    return rows.map(rowToAssetVersion);
  }

  async insertProductionRun(row: ProductionRunRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.productionRuns} (${PRODUCTION_RUN_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19, $20, $21)`,
      [row.id, row.companyId, row.clientId, row.campaignId, row.issueId, row.projectId, row.name, JSON.stringify(row.brief), JSON.stringify(row.spec), row.status, row.currentStage, row.attempts, row.maxAttempts, row.costCents, row.maxCostCents, row.deadlineAt, row.result === null ? null : JSON.stringify(row.result), row.createdAt, row.updatedAt, row.startedAt, row.finishedAt],
    );
  }

  async updateProductionRun(id: string, patch: ProductionRunPatch): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.currentStage !== undefined) add("current_stage", patch.currentStage);
    if (patch.attempts !== undefined) add("attempts", patch.attempts);
    if (patch.costCents !== undefined) add("cost_cents", patch.costCents);
    if (patch.maxCostCents !== undefined) add("max_cost_cents", patch.maxCostCents);
    if (patch.projectId !== undefined) add("project_id", patch.projectId);
    if (patch.deadlineAt !== undefined) add("deadline_at", patch.deadlineAt);
    if (patch.result !== undefined) add("result", patch.result === null ? null : JSON.stringify(patch.result), "::jsonb");
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (patch.startedAt !== undefined) add("started_at", patch.startedAt);
    if (patch.finishedAt !== undefined) add("finished_at", patch.finishedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(`update ${T.productionRuns} set ${sets.join(", ")} where id = $1`, params);
    return result.rowCount > 0;
  }

  async getProductionRun(id: string): Promise<ProductionRunRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${PRODUCTION_RUN_COLUMNS} from ${T.productionRuns} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToProductionRun(rows[0]) : null;
  }

  async listProductionRuns(filter: ProductionRunFilter): Promise<ProductionRunRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`status = $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 50, 200)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${PRODUCTION_RUN_COLUMNS} from ${T.productionRuns} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToProductionRun);
  }

  async insertProductionStep(row: ProductionStepRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.productionSteps} (${PRODUCTION_STEP_COLUMNS}) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
      [row.id, row.runId, row.companyId, row.stage, row.attempt, row.status, row.score, JSON.stringify(row.details), row.startedAt, row.finishedAt],
    );
  }

  async listProductionSteps(runId: string, companyId: string, limit = 200): Promise<ProductionStepRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${PRODUCTION_STEP_COLUMNS} from ${T.productionSteps} where run_id = $1 and company_id = $2 order by started_at asc limit $3`,
      [runId, companyId, Math.max(1, Math.min(limit, 500))],
    );
    return rows.map(rowToProductionStep);
  }

  async insertMemoryItem(row: CreativeMemoryRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.memory} (id, company_id, client_id, campaign_id, kind, name, description, tags, scope, shared_with, asset_id, reference_asset_ids, content, status, approved, created_by, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::jsonb, $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $18)`,
      [row.id, row.companyId, row.clientId, row.campaignId, row.kind, row.name, row.description, JSON.stringify(row.tags), row.scope, JSON.stringify(row.sharedWith), row.assetId, JSON.stringify(row.referenceAssetIds), JSON.stringify(row.content), row.status, row.approved, row.createdBy, row.createdAt, row.updatedAt],
    );
  }

  async updateMemoryItem(id: string, patch: Partial<CreativeMemoryRow>): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.clientId !== undefined) add("client_id", patch.clientId);
    if (patch.campaignId !== undefined) add("campaign_id", patch.campaignId);
    if (patch.kind !== undefined) add("kind", patch.kind);
    if (patch.name !== undefined) add("name", patch.name);
    if (patch.description !== undefined) add("description", patch.description);
    if (patch.tags !== undefined) add("tags", JSON.stringify(patch.tags), "::jsonb");
    if (patch.scope !== undefined) add("scope", patch.scope);
    if (patch.sharedWith !== undefined) add("shared_with", JSON.stringify(patch.sharedWith), "::jsonb");
    if (patch.assetId !== undefined) add("asset_id", patch.assetId);
    if (patch.referenceAssetIds !== undefined) add("reference_asset_ids", JSON.stringify(patch.referenceAssetIds), "::jsonb");
    if (patch.content !== undefined) add("content", JSON.stringify(patch.content), "::jsonb");
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.approved !== undefined) add("approved", patch.approved);
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(`update ${T.memory} set ${sets.join(", ")} where id = $1`, params);
    return result.rowCount > 0;
  }

  async getMemoryItem(id: string): Promise<CreativeMemoryRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select * from ${T.memory} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToMemoryItem(rows[0]) : null;
  }

  async listMemoryItems(filter: CreativeMemoryFilter): Promise<CreativeMemoryRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.kinds && filter.kinds.length > 0) {
      const placeholders = filter.kinds.map((kind) => {
        params.push(kind);
        return `$${params.length}`;
      });
      where.push(`kind in (${placeholders.join(", ")})`);
    }
    if (filter.activeOnly !== false) where.push("status = 'active'");
    if (filter.tags && filter.tags.length > 0) {
      const placeholders = filter.tags.map((tag) => {
        params.push(tag);
        return `$${params.length}`;
      });
      where.push(`(${placeholders.map((placeholder) => `tags ? ${placeholder}`).join(" or ")})`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 200, 500)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select * from ${T.memory} where ${where.join(" and ")} order by updated_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToMemoryItem);
  }

  async listProviderUsageByCompany(filter: ProviderUsageFilter): Promise<ProviderUsageRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    if (filter.jobId) {
      params.push(filter.jobId);
      where.push(`job_id = $${params.length}`);
    }
    if (filter.providerId) {
      params.push(filter.providerId);
      where.push(`provider_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`status = $${params.length}`);
    }
    if (filter.since) {
      params.push(filter.since);
      where.push(`created_at >= $${params.length}`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 500, 2000)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, job_id, provider_id, kind, cost_cents, status, metadata, created_at from ${T.usage} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToUsage);
  }


  async insertVideoAnalysis(row: VideoAnalysisRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.videoAnalyses} (id, company_id, client_id, campaign_id, issue_id, source_asset_id, source_artifact_id, source_sha256, source_filename, source_content_type, duration_ms, width, height, fps, kind, status, language, options, summary, knowledge, semantic, limitations, package_dir, video_md_asset_id, breakdown_asset_id, report_asset_id, storyboard_asset_id, timeline_asset_id, keyframes, artifacts, provider_ids, cost_cents, error, error_code, created_by, created_at, updated_at, completed_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb, $22::jsonb, $23, $24, $25, $26, $27, $28, $29::jsonb, $30::jsonb, $31::jsonb, $32, $33, $34, $35, $36, $37, $38)`,
      [
        row.id, row.companyId, row.clientId, row.campaignId, row.issueId, row.sourceAssetId, row.sourceArtifactId,
        row.sourceSha256, row.sourceFilename, row.sourceContentType, row.durationMs, row.width, row.height, row.fps,
        row.kind, row.status, row.language, JSON.stringify(row.options), JSON.stringify(row.summary), JSON.stringify(row.knowledge),
        JSON.stringify(row.semantic), JSON.stringify(row.limitations), row.packageDir, row.videoMdAssetId, row.breakdownAssetId,
        row.reportAssetId, row.storyboardAssetId, row.timelineAssetId, JSON.stringify(row.keyframes), JSON.stringify(row.artifacts),
        JSON.stringify(row.providerIds), row.costCents, row.error, row.errorCode, row.createdBy, row.createdAt, row.updatedAt, row.completedAt,
      ],
    );
  }

  async updateVideoAnalysis(id: string, patch: Partial<VideoAnalysisRow>): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    const jsonColumns: Array<[keyof VideoAnalysisRow, string]> = [
      ["options", "options"], ["summary", "summary"], ["knowledge", "knowledge"], ["semantic", "semantic"],
      ["limitations", "limitations"], ["keyframes", "keyframes"], ["artifacts", "artifacts"], ["providerIds", "provider_ids"],
    ];
    for (const [key, column] of jsonColumns) {
      if (patch[key] !== undefined) add(column, JSON.stringify(patch[key]), "::jsonb");
    }
    const plainColumns: Array<[keyof VideoAnalysisRow, string]> = [
      ["clientId", "client_id"], ["campaignId", "campaign_id"], ["sourceAssetId", "source_asset_id"],
      ["sourceArtifactId", "source_artifact_id"], ["sourceSha256", "source_sha256"], ["sourceFilename", "source_filename"],
      ["sourceContentType", "source_content_type"], ["durationMs", "duration_ms"], ["width", "width"], ["height", "height"],
      ["fps", "fps"], ["kind", "kind"], ["status", "status"], ["language", "language"], ["packageDir", "package_dir"],
      ["videoMdAssetId", "video_md_asset_id"], ["breakdownAssetId", "breakdown_asset_id"], ["reportAssetId", "report_asset_id"],
      ["storyboardAssetId", "storyboard_asset_id"], ["timelineAssetId", "timeline_asset_id"], ["costCents", "cost_cents"],
      ["error", "error"], ["errorCode", "error_code"], ["updatedAt", "updated_at"], ["completedAt", "completed_at"],
    ];
    for (const [key, column] of plainColumns) {
      if (patch[key] !== undefined) add(column, patch[key]);
    }
    if (sets.length === 0) return true;
    const result = await this.host.execute(`update ${T.videoAnalyses} set ${sets.join(", ")} where id = $1`, params);
    return result.rowCount > 0;
  }

  async getVideoAnalysis(id: string): Promise<VideoAnalysisRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(`select * from ${T.videoAnalyses} where id = $1 limit 1`, [id]);
    return rows[0] ? rowToVideoAnalysis(rows[0]) : null;
  }

  async listVideoAnalyses(filter: VideoAnalysisFilter): Promise<VideoAnalysisRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = ["company_id = $1"];
    for (const [key, column] of [["clientId", "client_id"], ["campaignId", "campaign_id"], ["sourceSha256", "source_sha256"]] as const) {
      const value = filter[key];
      if (value) {
        params.push(value);
        where.push(`${column} = $${params.length}`);
      }
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map((status) => {
        params.push(status);
        return `$${params.length}`;
      });
      where.push(`status in (${placeholders.join(", ")})`);
    }
    if (filter.kinds && filter.kinds.length > 0) {
      const placeholders = filter.kinds.map((kind) => {
        params.push(kind);
        return `$${params.length}`;
      });
      where.push(`kind in (${placeholders.join(", ")})`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 100, 300)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select * from ${T.videoAnalyses} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToVideoAnalysis);
  }
}

// Keep a reference so a future rename of DB_NAMESPACE fails at type-check.
export const CREATIVE_DATABASE_NAMESPACE: string = _NS;
