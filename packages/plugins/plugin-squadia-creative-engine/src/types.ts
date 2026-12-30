import type { JobStatus } from "./constants.js";

export type JsonObject = Record<string, unknown>;

export type SecretRefLike =
  | string
  | { type: "secret_ref"; secretId: string; version?: number | "latest" };

export interface RuntimeConfig {
  dataDir?: string;
  concurrency?: number;
  externalProvidersEnabled?: boolean;
  allowPaidProviders?: boolean;
  maxExternalCallsPerJob?: number;
  maxCostCentsPerJob?: number;
  /** OpenAI-compatible provider shorthand. */
  openaiBaseUrl?: string;
  openaiApiKey?: SecretRefLike;
  openaiImageModel?: string;
  openaiTextModel?: string;
  openaiTtsModel?: string;
  openaiTtsVoice?: string;
  openaiSttModel?: string;
  openaiVisionModel?: string;
  /** ComfyUI shorthand (local workflow server). */
  comfyuiUrl?: string;
  comfyuiApiKey?: SecretRefLike;
  comfyuiWorkflow?: JsonObject;
  comfyuiCheckpoint?: string;
  /** Extensible provider list. */
  providers?: ExternalProviderConfig[];
}

export type ProviderKind = "image" | "video" | "tts" | "stt" | "vision" | "text" | "design" | "multimodal";

export type ProviderType =
  | "openai"
  | "comfyui"
  | "gemini"
  | "google"
  | "fal"
  | "replicate"
  | "runway"
  | "canva"
  | "penpot";

export type MediaOperation =
  | "text_to_image"
  | "image_to_image"
  | "image_to_video"
  | "text_to_video"
  | "video_to_video"
  | "inpainting"
  | "outpainting"
  | "upscaling"
  | "segmentation"
  | "vision_analyze"
  | "design_list"
  | "design_import"
  | "design_export";

export interface ExternalProviderConfig {
  id: string;
  kind: ProviderKind;
  type?: ProviderType;
  baseUrl?: string;
  secretRef?: SecretRefLike;
  /** Optional secondary secret (e.g. Canva OAuth refresh/access token pair). */
  secretRefSecondary?: SecretRefLike;
  model?: string;
  /** Optional per-operation model overrides configured without code changes. */
  models?: Record<string, string>;
  /** Ordered provider ids to try if this provider fails with a retryable error. */
  fallbackProviderIds?: string[];
  voice?: string;
  workflow?: JsonObject;
  checkpoint?: string;
  enabled?: boolean;
  /** Estimated price in cents per call; 0/missing means unpriced (blocked unless free). */
  costPerCallCents?: number;
  timeoutMs?: number;
  /** Overrides declared operations/formats/limits for providers with custom deployments. */
  capabilities?: MediaOperation[];
  formats?: string[];
  limits?: JsonObject;
  pricingNote?: string;
  extra?: JsonObject;
}

export interface HostLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  debug?(message: string, meta?: Record<string, unknown>): void;
}

export interface UploadedAttachment {
  attachmentId: string;
  artifactWorkProductId: string | null;
  contentType: string;
  byteSize: number;
  sha256: string;
  originalFilename: string | null;
}

/**
 * Host bridge: every Paperclip-host interaction the engine needs. Production
 * wires this to `ctx`; tests use an in-memory implementation.
 */
export interface HostBridge {
  companyConfig(companyId: string): Promise<Record<string, unknown>>;
  resolveSecret(
    ref: SecretRefLike,
    options: { companyId: string; configPath: string },
  ): Promise<string>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }>;
  uploadAttachment(input: {
    companyId: string;
    issueId: string;
    originalFilename: string;
    contentType: string;
    filePath?: string;
    contentBase64?: string;
    createdByAgentId?: string | null;
    createdByRunId?: string | null;
  }): Promise<UploadedAttachment>;
  /** Returns the issue that stores company-wide Creative Studio artifacts (created on demand). */
  ensureCompanyArtifactsIssue?(companyId: string): Promise<string>;
  getAttachmentContent(
    attachmentId: string,
    companyId: string,
    options?: { maxBytes?: number | null },
  ): Promise<{
    attachmentId: string;
    contentType: string;
    byteSize: number;
    sha256: string;
    originalFilename: string | null;
    contentBase64: string;
  } | null>;
  requestConfirmation?(
    issueId: string,
    interaction: {
      title?: string | null;
      summary?: string | null;
      payload: {
        version: 1;
        prompt: string;
        acceptLabel?: string | null;
        rejectLabel?: string | null;
        detailsMarkdown?: string | null;
        allowDeclineReason?: boolean;
      };
      continuationPolicy?: "none" | "wake_assignee";
    },
    companyId: string,
    options?: { authorAgentId?: string },
  ): Promise<{ id: string }>;
  logActivity?(entry: {
    companyId: string;
    message: string;
    entityType?: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
  fetch?(url: string, init?: RequestInit): Promise<Response>;
  resolveIssueForRun(runId: string, companyId: string): Promise<string | null>;
  logger: HostLogger;
}

// ---------------------------------------------------------------------------
// Brand kit & templates
// ---------------------------------------------------------------------------

export interface BrandPalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  gradient?: string[];
}

export interface BrandLogo {
  id: string;
  role: "primary" | "symbol" | "monochrome" | "light" | "dark";
  filename: string;
  filePath: string;
  contentType: string;
  width?: number | null;
  height?: number | null;
}

export interface BrandFonts {
  heading: string;
  body: string;
}

export interface BrandKit {
  id: string;
  companyId: string;
  name: string;
  language: string;
  palette: BrandPalette;
  fonts: BrandFonts;
  logos: BrandLogo[];
  guidelines: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TemplateKind =
  | "image"
  | "carousel"
  | "video"
  | "story"
  | "document"
  | "presentation";

export interface TemplateRow {
  id: string;
  companyId: string;
  slug: string;
  name: string;
  kind: TemplateKind;
  description: string | null;
  spec: JsonObject;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export interface JobRow {
  id: string;
  companyId: string;
  issueId: string | null;
  projectId: string | null;
  runId: string | null;
  agentId: string | null;
  toolName: string;
  kind: string;
  status: JobStatus;
  progress: number;
  progressLabel: string | null;
  params: JsonObject;
  result: JsonObject | null;
  error: string | null;
  errorCode: string | null;
  attempts: number;
  maxAttempts: number;
  timeoutMs: number;
  cancelRequested: boolean;
  workDir: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface JobEventRow {
  id: string;
  jobId: string;
  level: "info" | "warn" | "error";
  message: string;
  data: JsonObject | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------

export type ArtifactReviewState =
  | "unreviewed"
  | "pending_approval"
  | "approved"
  | "changes_requested";

export interface ArtifactRow {
  id: string;
  companyId: string;
  issueId: string | null;
  jobId: string | null;
  filename: string;
  slug: string;
  version: number;
  contentType: string;
  byteSize: number;
  sha256: string;
  filePath: string;
  attachmentId: string | null;
  workProductId: string | null;
  reviewState: ArtifactReviewState;
  metadata: JsonObject;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Components & provider usage
// ---------------------------------------------------------------------------

export interface ComponentStateRow {
  componentId: string;
  version: string;
  installPath: string;
  installSource: string;
  sha256: string | null;
  license: string;
  status: "installed" | "failed";
  metadata: JsonObject;
  installedAt: string;
  updatedAt: string;
}

export interface ProviderUsageRow {
  id: string;
  companyId: string;
  jobId: string | null;
  providerId: string;
  kind: string;
  costCents: number;
  status: string;
  metadata: JsonObject;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Art direction, scene graph & visual review (Creative Engine 2.0)
// ---------------------------------------------------------------------------

export interface ArtDirectionRow {
  id: string;
  companyId: string;
  issueId: string | null;
  name: string;
  segment: string;
  brief: JsonObject;
  plan: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export interface SceneRow {
  id: string;
  companyId: string;
  issueId: string | null;
  artDirectionId: string | null;
  sceneKey: string;
  version: number;
  parentSceneId: string | null;
  name: string;
  kind: "image" | "timeline" | "carousel";
  width: number;
  height: number;
  scene: JsonObject;
  layoutAudit: JsonObject | null;
  createdAt: string;
}

export interface VisualReviewRow {
  id: string;
  companyId: string;
  artifactId: string | null;
  sceneId: string | null;
  score: number;
  passed: boolean;
  threshold: number;
  rubric: JsonObject;
  criticalFailures: string[];
  evidence: JsonObject;
  methods: JsonObject;
  createdAt: string;
}

export interface SceneFilter {
  companyId: string;
  issueId?: string | null;
  sceneKey?: string;
  kind?: string;
  limit?: number;
}

export interface VisualReviewFilter {
  companyId: string;
  artifactId?: string | null;
  sceneId?: string | null;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Creative DB adapter
// ---------------------------------------------------------------------------

export interface JobPatch {
  status?: JobStatus;
  progress?: number;
  progressLabel?: string | null;
  result?: JsonObject | null;
  error?: string | null;
  errorCode?: string | null;
  attempts?: number;
  cancelRequested?: boolean;
  workDir?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  params?: JsonObject;
  updatedAt?: string;
}

export interface CreativeDb {
  getBrandKit(companyId: string): Promise<BrandKit | null>;
  upsertBrandKit(brand: BrandKit): Promise<void>;
  listTemplates(companyId: string): Promise<TemplateRow[]>;
  upsertTemplate(template: TemplateRow): Promise<void>;
  insertJob(job: JobRow): Promise<void>;
  getJob(id: string): Promise<JobRow | null>;
  listJobs(filter: {
    companyId?: string;
    issueId?: string;
    statuses?: JobStatus[];
    limit?: number;
  }): Promise<JobRow[]>;
  updateJob(id: string, patch: JobPatch): Promise<boolean>;
  claimJob(id: string, startedAt: string, workDir: string | null): Promise<JobRow | null>;
  listRunningJobs(): Promise<JobRow[]>;
  addJobEvent(event: JobEventRow): Promise<void>;
  listJobEvents(jobId: string, limit?: number): Promise<JobEventRow[]>;
  insertArtifact(artifact: ArtifactRow): Promise<void>;
  nextArtifactVersion(companyId: string, issueId: string | null, slug: string): Promise<number>;
  getArtifact(id: string): Promise<ArtifactRow | null>;
  listArtifacts(filter: {
    companyId: string;
    issueId?: string | null;
    ids?: string[];
    missingDelivery?: boolean;
    limit?: number;
  }): Promise<ArtifactRow[]>;
  updateArtifact(id: string, patch: Partial<ArtifactRow>): Promise<void>;
  getComponent(componentId: string): Promise<ComponentStateRow | null>;
  listComponents(): Promise<ComponentStateRow[]>;
  upsertComponent(row: ComponentStateRow): Promise<void>;
  removeComponent(componentId: string): Promise<void>;
  recordProviderUsage(row: ProviderUsageRow): Promise<void>;
  listProviderUsage(jobId: string): Promise<ProviderUsageRow[]>;
  insertArtDirection(row: ArtDirectionRow): Promise<void>;
  getArtDirection(id: string): Promise<ArtDirectionRow | null>;
  listArtDirections(filter: { companyId: string; issueId?: string | null; limit?: number }): Promise<ArtDirectionRow[]>;
  insertScene(row: SceneRow): Promise<void>;
  getScene(id: string): Promise<SceneRow | null>;
  listScenes(filter: SceneFilter): Promise<SceneRow[]>;
  nextSceneVersion(companyId: string, sceneKey: string): Promise<number>;
  insertVisualReview(row: VisualReviewRow): Promise<void>;
  listVisualReviews(filter: VisualReviewFilter): Promise<VisualReviewRow[]>;
}

// ---------------------------------------------------------------------------
// Creative Studio, Asset Library & Production Pipeline (fb28)
// ---------------------------------------------------------------------------

export interface StudioProjectRow {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  name: string;
  kind: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  version: number;
  status: string;
  document: JsonObject;
  thumbnailArtifactId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioProjectFilter {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  kind?: string | null;
  status?: string | null;
  search?: string | null;
  limit?: number;
}

export interface StudioVersionRow {
  id: string;
  projectId: string;
  companyId: string;
  version: number;
  document: JsonObject;
  sha256: string;
  summary: JsonObject;
  createdAt: string;
}

export interface CreativeAssetRow {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  kind: string;
  name: string;
  description: string | null;
  tags: string[];
  status: "draft" | "approved" | "archived";
  filename: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  filePath: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  metadata: JsonObject;
  provenance: JsonObject;
  license: JsonObject;
  version: number;
  parentId: string | null;
  approved: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeAssetFilter {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  kinds?: string[];
  statuses?: string[];
  tags?: string[];
  approved?: boolean | null;
  search?: string | null;
  limit?: number;
}

export interface CreativeAssetVersionRow {
  id: string;
  assetId: string;
  companyId: string;
  version: number;
  filePath: string;
  sha256: string;
  byteSize: number;
  provenance: JsonObject;
  license: JsonObject;
  createdAt: string;
}

export interface ProductionRunRow {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  issueId: string | null;
  projectId: string | null;
  name: string;
  brief: JsonObject;
  spec: JsonObject;
  status: "queued" | "running" | "succeeded" | "needs_revision" | "failed" | "canceled";
  currentStage: string | null;
  attempts: number;
  maxAttempts: number;
  costCents: number;
  maxCostCents: number;
  deadlineAt: string | null;
  result: JsonObject | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ProductionRunFilter {
  companyId: string;
  issueId?: string | null;
  status?: string | null;
  limit?: number;
}

export interface ProductionRunPatch {
  status?: ProductionRunRow["status"];
  currentStage?: string | null;
  attempts?: number;
  costCents?: number;
  maxCostCents?: number;
  result?: JsonObject | null;
  projectId?: string | null;
  deadlineAt?: string | null;
  updatedAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface ProductionStepRow {
  id: string;
  runId: string;
  companyId: string;
  stage: string;
  attempt: number;
  status: "running" | "succeeded" | "failed" | "skipped" | "needs_revision";
  score: number | null;
  details: JsonObject;
  startedAt: string;
  finishedAt: string | null;
}

export interface CreativeDb {
  insertStudioProject(row: StudioProjectRow): Promise<void>;
  updateStudioProject(id: string, patch: Partial<StudioProjectRow>): Promise<boolean>;
  getStudioProject(id: string): Promise<StudioProjectRow | null>;
  listStudioProjects(filter: StudioProjectFilter): Promise<StudioProjectRow[]>;
  deleteStudioProject(id: string, companyId: string): Promise<boolean>;
  insertStudioVersion(row: StudioVersionRow): Promise<void>;
  listStudioVersions(projectId: string, companyId: string, limit?: number): Promise<StudioVersionRow[]>;
  insertAsset(row: CreativeAssetRow): Promise<void>;
  updateAsset(id: string, patch: Partial<CreativeAssetRow>): Promise<boolean>;
  getAsset(id: string): Promise<CreativeAssetRow | null>;
  listAssets(filter: CreativeAssetFilter): Promise<CreativeAssetRow[]>;
  insertAssetVersion(row: CreativeAssetVersionRow): Promise<void>;
  listAssetVersions(assetId: string, companyId: string, limit?: number): Promise<CreativeAssetVersionRow[]>;
  insertProductionRun(row: ProductionRunRow): Promise<void>;
  updateProductionRun(id: string, patch: ProductionRunPatch): Promise<boolean>;
  getProductionRun(id: string): Promise<ProductionRunRow | null>;
  listProductionRuns(filter: ProductionRunFilter): Promise<ProductionRunRow[]>;
  insertProductionStep(row: ProductionStepRow): Promise<void>;
  listProductionSteps(runId: string, companyId: string, limit?: number): Promise<ProductionStepRow[]>;
}

// ---------------------------------------------------------------------------
// Creative Memory & governance (Creative Engine evolution)
// ---------------------------------------------------------------------------

export type CreativeMemoryKind =
  | "brand-identity"
  | "logo"
  | "typography"
  | "character"
  | "product"
  | "packaging"
  | "scenery"
  | "photo-style"
  | "palette"
  | "scene-continuity"
  | "campaign"
  | "style-reference"
  | "video-reference"
  | "video-analysis"
  | "storyboard"
  | "camera-style"
  | "negative"
  | "other";

export type CreativeMemoryScope = "company" | "client" | "campaign";

export interface CreativeMemoryRow {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  kind: string;
  name: string;
  description: string | null;
  tags: string[];
  scope: CreativeMemoryScope;
  /** Client IDs explicitly granted access when scope is not "company". */
  sharedWith: string[];
  assetId: string | null;
  referenceAssetIds: string[];
  content: JsonObject;
  status: "active" | "archived";
  approved: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeMemoryFilter {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  kinds?: string[];
  tags?: string[];
  activeOnly?: boolean;
  limit?: number;
}

export interface ProviderUsageFilter {
  companyId: string;
  jobId?: string | null;
  providerId?: string | null;
  status?: string | null;
  since?: string | null;
  limit?: number;
}

export interface CreativeDb {
  insertMemoryItem(row: CreativeMemoryRow): Promise<void>;
  updateMemoryItem(id: string, patch: Partial<CreativeMemoryRow>): Promise<boolean>;
  getMemoryItem(id: string): Promise<CreativeMemoryRow | null>;
  listMemoryItems(filter: CreativeMemoryFilter): Promise<CreativeMemoryRow[]>;
  listProviderUsageByCompany(filter: ProviderUsageFilter): Promise<ProviderUsageRow[]>;
  insertVideoAnalysis(row: VideoAnalysisRow): Promise<void>;
  updateVideoAnalysis(id: string, patch: Partial<VideoAnalysisRow>): Promise<boolean>;
  getVideoAnalysis(id: string): Promise<VideoAnalysisRow | null>;
  listVideoAnalyses(filter: VideoAnalysisFilter): Promise<VideoAnalysisRow[]>;
}

// ---------------------------------------------------------------------------
// ReaVideo audiovisual intelligence (fb28 integration)
// ---------------------------------------------------------------------------

export interface VideoAnalysisRow {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  issueId: string | null;
  sourceAssetId: string | null;
  sourceArtifactId: string | null;
  sourceSha256: string;
  sourceFilename: string;
  sourceContentType: string;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  kind: string;
  status: string;
  language: string;
  options: JsonObject;
  summary: JsonObject;
  knowledge: JsonObject;
  semantic: JsonObject;
  limitations: string[];
  packageDir: string;
  videoMdAssetId: string | null;
  breakdownAssetId: string | null;
  reportAssetId: string | null;
  storyboardAssetId: string | null;
  timelineAssetId: string | null;
  keyframes: JsonObject[];
  artifacts: JsonObject;
  providerIds: string[];
  costCents: number;
  error: string | null;
  errorCode: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface VideoAnalysisFilter {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  sourceSha256?: string;
  statuses?: string[];
  kinds?: string[];
  limit?: number;
}
