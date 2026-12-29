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

export interface ExternalProviderConfig {
  id: string;
  kind: "image" | "video" | "tts" | "stt" | "vision";
  type?: "openai" | "comfyui";
  baseUrl?: string;
  secretRef?: SecretRefLike;
  model?: string;
  voice?: string;
  workflow?: JsonObject;
  checkpoint?: string;
  enabled?: boolean;
  /** Estimated price in cents per call; 0/missing means unpriced (blocked unless free). */
  costPerCallCents?: number;
  timeoutMs?: number;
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
    limit?: number;
  }): Promise<ArtifactRow[]>;
  updateArtifact(id: string, patch: Partial<ArtifactRow>): Promise<void>;
  getComponent(componentId: string): Promise<ComponentStateRow | null>;
  listComponents(): Promise<ComponentStateRow[]>;
  upsertComponent(row: ComponentStateRow): Promise<void>;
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
