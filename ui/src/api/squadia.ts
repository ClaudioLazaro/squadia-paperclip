/**
 * SquadIA API client.
 *
 * The SquadIA desktop shell passes a per-session token to the webview as a
 * query parameter when it navigates to /squadia. The token is captured once,
 * removed from the URL and sent as `x-squadia-token` on every request. In
 * browser-only dev (no Tauri shell, no SQUADIA_SESSION_TOKEN) the header is
 * simply omitted.
 */

const TOKEN_QUERY_PARAM = "__squadia_token";
const TOKEN_STORAGE_KEY = "squadia.sessionToken";

let memoryToken = "";
let currentCompanyId = "";

/** Sets the company scope sent on every SquadIA request (isolated per company). */
export function setSquadiaCompanyId(companyId: string | null | undefined): void {
  currentCompanyId = (companyId ?? "").trim();
}

/**
 * Reads the per-launch token from the URL on every call. Tauri can navigate to
 * `/squadia?__squadia_token=...` after the first module evaluation (or reload
 * the webview), so capturing only once leaves the UI stuck with a stale/empty
 * token and every `/api/squadia` call fails with 401.
 */
function captureTokenFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get(TOKEN_QUERY_PARAM);
    if (!token) return;
    memoryToken = token;
    try {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } catch {
      // sessionStorage may be unavailable; localStorage/memory are fallbacks.
    }
    try {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } catch {
      // localStorage may be unavailable (private mode/webview policy).
    }
    url.searchParams.delete(TOKEN_QUERY_PARAM);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore malformed URLs.
  }
}

export function getSquadiaSessionToken(): string {
  captureTokenFromUrl();
  if (memoryToken) return memoryToken;
  try {
    const stored = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
  } catch {
    // Fall through to localStorage.
  }
  try {
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      memoryToken = stored;
      return stored;
    }
  } catch {
    // No storage available; requests rely on the server session cookie.
  }
  return "";
}

export async function squadiaRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getSquadiaSessionToken();
  if (token) headers["x-squadia-token"] = token;
  if (currentCompanyId) headers["x-squadia-company-id"] = currentCompanyId;

  let res: Response;
  try {
    res = await fetch(`/api/squadia${path}`, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Não foi possível falar com o servidor local do SquadIA. Ele ainda está rodando?");
  }
  const text = await res.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!res.ok) {
    const obj = parsed as { error?: string; raw?: string };
    throw new Error(obj.error || obj.raw || `Erro HTTP ${res.status}`);
  }
  return parsed as T;
}

export interface SquadiaBusinessContext {
  isConfigured: boolean;
  businessName: string;
  segment: string;
  description: string;
  differential: string;
  toneOfVoice: string;
  avoidInCommunication: string;
  goal90Days: string;
  idealCustomer: string;
  location: string;
  painPoints: string;
  mainDesire: string;
  mainOfferName: string;
  mainOfferPromise: string;
  mainOfferDeliverables: string;
  mainOfferPrice: string;
  mainOfferGuarantee: string;
  salesProcess: string;
  objections: string;
  socialProof: string;
  ctaDefault: string;
}

export interface SquadiaIntegrationsStatus {
  metaConfigured: boolean;
  instagramConfigured: boolean;
  whatsappConfigured: boolean;
  whatsappProvider: "cloud_api" | "evolution";
  googleAdsConfigured: boolean;
  ga4Configured: boolean;
  crmConfigured: boolean;
  crmProvider: "webhook" | "hubspot" | "rdstation";
  connectedCount: number;
  totalCount: number;
}

export interface SquadiaMaskedConfig {
  metaHasToken: boolean;
  metaAdAccountId: string;
  metaPageId: string;
  metaPixelId: string;
  metaInstagramAccountId: string;
  metaTokenExpiresAt: number;
  whatsappProvider: "cloud_api" | "evolution";
  whatsappHasToken: boolean;
  whatsappPhoneNumberId: string;
  whatsappWabaId: string;
  evolutionUrl: string;
  evolutionHasKey: boolean;
  evolutionInstance: string;
  googleAdsCustomerId: string;
  googleAdsHasDevToken: boolean;
  googleAdsHasAccessToken: boolean;
  googleAdsHasRefreshToken: boolean;
  googleAdsLoginCustomerId: string;
  googleAdsTokenExpiresAt: number;
  ga4PropertyId: string;
  ga4MeasurementId: string;
  ga4HasToken: boolean;
  ga4HasRefreshToken: boolean;
  ga4TokenExpiresAt: number;
  crmProvider: "webhook" | "hubspot" | "rdstation";
  crmHasApiKey: boolean;
  crmWebhookUrl: string;
  oauthGoogleClientId: string;
  oauthGoogleHasSecret: boolean;
  oauthMetaAppId: string;
  oauthMetaHasSecret: boolean;
  leadWebhookKey: string;
}

export interface SquadiaState {
  businessContext: SquadiaBusinessContext;
  integrationsStatus: SquadiaIntegrationsStatus;
  maskedConfig: SquadiaMaskedConfig;
  wizardCompleted: boolean;
}

export interface MetaCampaign {
  id: string;
  name: string;
  objective: string;
  status: string;
  effectiveStatus: string;
  dailyBudgetCents: number | null;
  lifetimeBudgetCents: number | null;
  createdTime: string;
}

export interface MetaInsights {
  datePreset: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  leads: number;
  conversations?: number;
  purchases?: number;
  available?: boolean;
  cpl: number | null;
}

export interface WhatsAppTemplate {
  name: string;
  language: string;
  status: string;
  category: string;
}

export interface GoogleCampaign {
  id: string;
  name: string;
  status: string;
  channelType: string;
  cost: number;
  clicks: number;
  impressions: number;
}

export interface Ga4Summary {
  propertyId: string;
  sessions: number;
  activeUsers: number;
  conversions: number;
}

export type LeadStatus = "novo" | "em_atendimento" | "qualificado" | "ganho" | "perdido";

export interface Lead {
  attribution?: { campaignId?: string; adSetId?: string; adId?: string; creativeId?: string; variant?: string; channel?: string; page?: string };
  qualifiedAt?: string;
  sale?: { cents: number; at: string; voidedAt?: string };
  id: string;
  name: string;
  phone: string;
  email: string;
  source: string;
  message: string;
  status: LeadStatus;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleStatus = "pendente" | "publicado" | "erro" | "cancelado";

export interface ScheduledPost {
  id: string;
  imageUrl: string;
  caption: string;
  scheduledAt: string;
  status: ScheduleStatus;
  createdAt: string;
  processedAt: string | null;
  resultId: string | null;
  error: string | null;
}

export interface ReportSnapshot {
  id: string;
  createdAt: string;
  datePreset: string;
  meta: MetaInsights | null;
  ga4: Ga4Summary | null;
  errors: string[];
  summary: string;
}

export interface AuditEntry {
  ts: string;
  action: string;
  detail: Record<string, unknown>;
}

export interface RecentError {
  ts: string;
  context: string;
  message: string;
}

export interface SquadiaDiagnostics {
  app: {
    version: string;
    node: string;
    platform: string;
    pid: number;
    uptimeSeconds: number;
    dataDir: string;
    contextDir: string;
    encryptionEnabled: boolean;
    envSyncEnabled: boolean;
  };
  integrations: SquadiaIntegrationsStatus;
  counts: { leads: number; schedules: number; reports: number };
  recentErrors: RecentError[];
  recentAudit: AuditEntry[];
  runs?: {
    total: number;
    succeeded: number;
    failed: number;
    interrupted: number;
    timedOut: number;
    cancelled: number;
    active: number;
    failureRate: number | null;
    avgDurationSeconds: number | null;
    latestRunAt: string | null;
  } | null;
}

export interface LeadInput {
  name?: string;
  phone?: string;
  email?: string;
  source?: string;
  message?: string;
}

export function buildLeadWebhookUrl(key: string): string {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://127.0.0.1";
  return `${origin}/api/squadia/webhooks/lead?key=${encodeURIComponent(key)}`;
}

export const squadiaApi = {
  getState: () => squadiaRequest<SquadiaState>("GET", "/state"),
  saveContext: (form: Partial<SquadiaBusinessContext>) =>
    squadiaRequest<{ businessContext: SquadiaBusinessContext; wizardCompleted: boolean }>(
      "POST",
      "/context",
      form,
    ),
  saveIntegration: (provider: string, values: Record<string, string>) =>
    squadiaRequest<{
      integrationsStatus: SquadiaIntegrationsStatus;
      maskedConfig: SquadiaMaskedConfig;
    }>("POST", "/integrations", { provider, values }),
  testIntegration: (provider: string) =>
    squadiaRequest<{ ok: boolean; message: string }>("POST", "/integrations/test", { provider }),

  listMetaCampaigns: () => squadiaRequest<{ campaigns: MetaCampaign[] }>("GET", "/meta/campaigns"),
  getMetaInsights: (datePreset: string) =>
    squadiaRequest<MetaInsights>("GET", `/meta/insights?datePreset=${encodeURIComponent(datePreset)}`),
  createMetaCampaign: (payload: { name: string; objective: string; dailyBudgetBrl?: number }) =>
    squadiaRequest<{ id: string; name: string; objective: string; status: string }>(
      "POST",
      "/meta/campaigns",
      payload,
    ),
  toggleMetaCampaign: (id: string, active: boolean, approvedCents?: number) =>
    squadiaRequest<{ status: string }>("POST", `/meta/campaigns/${encodeURIComponent(id)}/status`, {
      active, approvedCents,
    }),
  updateMetaBudget: (id: string, dailyBudgetBrl: number) =>
    squadiaRequest<{ ok: boolean; dailyBudgetCents: number }>(
      "POST",
      `/meta/campaigns/${encodeURIComponent(id)}/budget`,
      { dailyBudgetBrl, approvedCents:Math.round(dailyBudgetBrl*100) },
    ),

  publishInstagram: (imageUrl: string, caption: string) =>
    squadiaRequest<{ id: string }>("POST", "/instagram/publish", { imageUrl, caption }),
  listSchedules: () => squadiaRequest<{ schedules: ScheduledPost[] }>("GET", "/instagram/schedules"),
  createSchedule: (payload: { imageUrl: string; caption: string; scheduledAt: string }) =>
    squadiaRequest<{ schedule: ScheduledPost }>("POST", "/instagram/schedules", payload),
  cancelSchedule: (id: string) =>
    squadiaRequest<{ schedule: ScheduledPost }>("DELETE", `/instagram/schedules/${encodeURIComponent(id)}`),
  runDueSchedules: () => squadiaRequest<{ processed: number }>("POST", "/instagram/schedules/run-due"),

  sendWhatsApp: (payload: {
    to: string;
    message?: string;
    templateName?: string | null;
    languageCode?: string;
  }) =>
    squadiaRequest<{ provider: string; to: string; messageId: string }>(
      "POST",
      "/whatsapp/send",
      payload,
    ),
  listWhatsAppTemplates: () =>
    squadiaRequest<{ templates: WhatsAppTemplate[] }>("GET", "/whatsapp/templates"),

  listGoogleCampaigns: () => squadiaRequest<{ campaigns: GoogleCampaign[] }>("GET", "/google-ads/campaigns"),
  getGa4Summary: () => squadiaRequest<Ga4Summary>("GET", "/ga4/summary"),

  listLeads: () => squadiaRequest<{ leads: Lead[] }>("GET", "/leads"),
  createLead: (payload: LeadInput) =>
    squadiaRequest<{ lead: Lead }>("POST", "/leads", payload),
  updateLeadStatus: (id: string, status: LeadStatus, saleCents?: number, campaignId?: string) =>
    squadiaRequest<{ lead: Lead }>("PATCH", `/leads/${encodeURIComponent(id)}`, { status, saleCents, campaignId }),

  listReports: () => squadiaRequest<{ reports: ReportSnapshot[] }>("GET", "/reports"),
  generateReport: (datePreset: string) =>
    squadiaRequest<{ report: ReportSnapshot }>("POST", "/reports/generate", { datePreset }),

  getDiagnostics: () => squadiaRequest<SquadiaDiagnostics>("GET", "/diagnostics"),
  getAudit: (limit = 50) => squadiaRequest<{ entries: AuditEntry[] }>("GET", `/audit?limit=${limit}`),

  startGoogleOAuth: (service: "google_ads" | "ga4") =>
    squadiaRequest<{ url: string; state: string }>("POST", "/oauth/google/start", { service }),
  startMetaOAuth: () => squadiaRequest<{ url: string; state: string }>("POST", "/oauth/meta/start", {}),
  openExternalUrl: (url: string) =>
    squadiaRequest<{ ok: boolean }>("POST", "/system/open-url", { url }),
};

// ---------------------------------------------------------------------------
// Creative Studio & Advanced Media Engine (fb28)
// ---------------------------------------------------------------------------

export interface CreativeStudioKeyframe {
  property: string;
  timeMs: number;
  value: number | number[] | string;
  easing?: string;
}

export interface CreativeStudioSource {
  assetId?: string;
  artifactId?: string;
  attachmentId?: string;
  filePath?: string;
  dataBase64?: string;
  dataUrl?: string;
  filename?: string;
  mediaType?: string;
}

export interface CreativeStudioLayer {
  id: string;
  name?: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  startMs?: number;
  endMs?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  points?: number[][];
  sides?: number;
  innerRadiusRatio?: number;
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  align?: "left" | "center" | "right" | "justify";
  verticalAlign?: "top" | "middle" | "bottom";
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: string;
  maxLines?: number;
  source?: CreativeStudioSource;
  fit?: "cover" | "contain" | "fill" | "none";
  crop?: { x: number; y: number; width: number; height: number };
  paths?: Array<{ d: string; fill?: string; stroke?: string; strokeWidth?: number }>;
  viewBox?: [number, number, number, number];
  children?: CreativeStudioLayer[];
  mask?: Record<string, unknown>;
  effects?: Record<string, unknown>;
  keyframes?: CreativeStudioKeyframe[];
  transitionIn?: Record<string, unknown>;
  transitionOut?: Record<string, unknown>;
  zIndex?: number;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CreativeStudioDocument {
  schema: "squadia.studio.v1" | string;
  name: string;
  kind: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  background: string;
  layers: CreativeStudioLayer[];
  tracks?: Array<Record<string, unknown>>;
  audio?: Array<Record<string, unknown>>;
  markers?: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
}

export interface CreativeStudioProject {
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
  thumbnailArtifactId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  layerCount?: number;
  document?: CreativeStudioDocument;
  summary?: Record<string, unknown>;
}

export interface CreativeStudioVersion {
  id: string;
  version: number;
  sha256: string;
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface CreativeAsset {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  kind: string;
  name: string;
  description: string | null;
  tags: string[];
  status: string;
  filename: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  metadata: Record<string, unknown>;
  provenance: Record<string, unknown>;
  license: Record<string, unknown>;
  version: number;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
  contentUrl?: string;
}

export interface CreativeMemory {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  kind: string;
  name: string;
  description: string | null;
  tags: string[];
  scope: "company" | "client" | "campaign";
  sharedWith: string[];
  assetId: string | null;
  referenceAssetIds: string[];
  content: Record<string, unknown>;
  status: string;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeVideoAnalysisShot {
  id: string;
  index: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  productionMethod?: { label?: string; confidence?: number; evidenceType?: string; decidedBy?: string; uncertain?: boolean };
  description?: string | null;
  narrative?: { role?: string | null; point?: string | null } | null;
  camera?: { movement?: string | null; shotSize?: string | null; angle?: string | null; lens?: string | null };
  lighting?: { summary?: string | null; ratio?: number | null; direction?: string | null };
  onScreenText?: string[];
  keyframes?: Array<{ timeSeconds: number; role: string }>;
  assets?: Record<string, unknown>;
  productionTechniques?: string[];
  prompts?: { imagePrompt?: string | null; videoPrompt?: string | null; motionPrompt?: string | null };
  evidence?: Array<{ kind: string; source: string; text: string; confidence?: number | null }>;
}

export interface CreativeVideoAnalysis {
  analysisId: string;
  id?: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  sourceAssetId?: string | null;
  sourceSha256?: string;
  sourceFilename: string;
  sourceContentType?: string;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  kind: string;
  status: string;
  language?: string;
  summary?: Record<string, unknown>;
  verdict?: { summary?: string; confidence?: number | null; productionMix?: unknown[] } | null;
  shots?: CreativeVideoAnalysisShot[];
  narrative?: Record<string, unknown> | null;
  cast?: Record<string, unknown> | null;
  audio?: Record<string, unknown> | null;
  creativeGuidance?: Record<string, unknown> | null;
  evidence?: Array<{ kind: string; source: string; text: string; confidence?: number | null }>;
  inferences?: Array<{ text: string; source: string; confidence?: number | null }>;
  semantic?: { status?: string; providerId?: string | null; model?: string | null; overview?: Record<string, unknown> | null; techniques?: unknown[]; originalScenePrompts?: unknown[] };
  limitations?: string[];
  videoMdAssetId?: string | null;
  breakdownAssetId?: string | null;
  reportAssetId?: string | null;
  storyboardAssetId?: string | null;
  timelineAssetId?: string | null;
  keyframes?: Array<Record<string, unknown>>;
  artifacts?: Record<string, unknown>;
  memoryId?: string | null;
  providerIds?: string[];
  costCents?: number;
  error?: string | null;
  errorCode?: string | null;
  createdAt?: string;
  updatedAt?: string;
  completedAt?: string | null;
}

export interface CreativeVideoAnalysisDetail {
  analysis: CreativeVideoAnalysis;
  videoMd: Record<string, string>;
  availableVideoMdSections?: string[];
}

export interface CreativeRenderJob {
  jobId: string;
  companyId: string;
  projectId: string | null;
  toolName: string;
  kind: string;
  status: string;
  progress: number;
  progressLabel: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  errorCode: string | null;
  attempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CreativeProductionRun {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  issueId: string | null;
  projectId: string | null;
  name: string;
  brief: Record<string, unknown>;
  spec: Record<string, unknown>;
  status: string;
  currentStage: string | null;
  attempts: number;
  maxAttempts: number;
  costCents: number;
  maxCostCents: number;
  result: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CreativeProductionStep {
  id: string;
  runId: string;
  stage: string;
  attempt: number;
  status: string;
  score: number | null;
  details: Record<string, unknown>;
  startedAt: string;
  finishedAt: string | null;
}

export interface CreativeVisualReview {
  id: string;
  artifactId: string | null;
  sceneId: string | null;
  score: number;
  passed: boolean;
  threshold: number;
  rubric: Record<string, unknown>;
  criticalFailures: unknown;
  methods: Record<string, unknown>;
  createdAt: string;
}

async function squadiaFetchBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  const token = getSquadiaSessionToken();
  if (token) headers["x-squadia-token"] = token;
  let res: Response;
  try {
    res = await fetch(`/api/squadia${path}`, { headers, credentials: "include", cache: "no-store" });
  } catch {
    throw new Error("Não foi possível carregar o arquivo do servidor local do SquadIA.");
  }
  if (!res.ok) {
    let message = `Erro HTTP ${res.status}`;
    try {
      const parsed = (await res.json()) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(message);
  }
  return res.blob();
}

function queryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const creativeStudioApi = {
  listProjects: (companyId: string, filters: Record<string, string | number | undefined> = {}) =>
    squadiaRequest<{ projects: CreativeStudioProject[] }>(
      "GET",
      `/creative/projects${queryString({ companyId, ...filters })}`,
    ),
  getProject: (companyId: string, projectId: string) =>
    squadiaRequest<{ project: CreativeStudioProject; versions: CreativeStudioVersion[] }>(
      "GET",
      `/creative/projects/${encodeURIComponent(projectId)}${queryString({ companyId })}`,
    ),
  createProject: (
    companyId: string,
    payload: {
      name: string;
      kind: string;
      width?: number;
      height?: number;
      fps?: number;
      durationMs?: number;
      clientId?: string;
      campaignId?: string;
      document?: CreativeStudioDocument;
    },
  ) =>
    squadiaRequest<{ project: CreativeStudioProject }>("POST", "/creative/projects", {
      companyId,
      ...payload,
    }),
  saveProject: (
    companyId: string,
    projectId: string,
    payload: {
      name?: string;
      kind?: string;
      document?: CreativeStudioDocument;
      clientId?: string | null;
      campaignId?: string | null;
      status?: string;
      note?: string;
      snapshot?: boolean;
    },
  ) =>
    squadiaRequest<{ project: CreativeStudioProject }>(
      "PUT",
      `/creative/projects/${encodeURIComponent(projectId)}`,
      { companyId, ...payload },
    ),
  deleteProject: (companyId: string, projectId: string, archive = false) =>
    squadiaRequest<{ projectId: string; deleted?: boolean; archived?: boolean }>(
      "DELETE",
      `/creative/projects/${encodeURIComponent(projectId)}${queryString({ companyId, archive: archive ? "true" : undefined })}`,
    ),
  duplicateProject: (companyId: string, projectId: string) =>
    squadiaRequest<{ project: CreativeStudioProject }>(
      "POST",
      `/creative/projects/${encodeURIComponent(projectId)}/duplicate`,
      { companyId },
    ),
  renderProject: (
    companyId: string,
    projectId: string,
    payload: {
      exportVideo?: boolean;
      format?: string;
      timeMs?: number;
      scale?: number;
      width?: number;
      height?: number;
      quality?: number;
      fps?: number;
      durationMs?: number;
      filename?: string;
      saveToLibrary?: boolean;
    } = {},
  ) =>
    squadiaRequest<{ jobId: string; status: string; projectId: string }>(
      "POST",
      `/creative/projects/${encodeURIComponent(projectId)}/render`,
      { companyId, ...payload },
    ),
  getJob: (companyId: string, jobId: string) =>
    squadiaRequest<{ job: CreativeRenderJob }>(
      "GET",
      `/creative/jobs/${encodeURIComponent(jobId)}${queryString({ companyId })}`,
    ),
  cancelJob: (companyId: string, jobId: string) =>
    squadiaRequest<{ jobId: string; cancelRequested: boolean }>(
      "POST",
      `/creative/jobs/${encodeURIComponent(jobId)}/cancel`,
      { companyId },
    ),
  listAssets: (companyId: string, filters: Record<string, string | number | boolean | undefined> = {}) =>
    squadiaRequest<{ assets: CreativeAsset[] }>(
      "GET",
      `/creative/assets${queryString({ companyId, ...filters })}`,
    ),
  getAsset: (companyId: string, assetId: string) =>
    squadiaRequest<{ asset: CreativeAsset; versions: Array<Record<string, unknown>> }>(
      "GET",
      `/creative/assets/${encodeURIComponent(assetId)}${queryString({ companyId })}`,
    ),
  updateAsset: (
    companyId: string,
    assetId: string,
    payload: {
      action?: "approve" | "archive" | "update";
      name?: string;
      description?: string | null;
      tags?: string[];
      status?: string;
      approved?: boolean;
      license?: Record<string, unknown>;
      metadata?: Record<string, unknown>;
    },
  ) =>
    squadiaRequest<{ asset: CreativeAsset }>(
      "PATCH",
      `/creative/assets/${encodeURIComponent(assetId)}`,
      { companyId, ...payload },
    ),
  uploadAsset: (
    companyId: string,
    payload: {
      kind: string;
      name?: string;
      description?: string;
      filename: string;
      contentType?: string;
      dataBase64: string;
      tags?: string[];
      clientId?: string;
      campaignId?: string;
      approved?: boolean;
      status?: string;
      metadata?: Record<string, unknown>;
    },
  ) =>
    squadiaRequest<{ asset: CreativeAsset }>("POST", "/creative/assets", { companyId, ...payload }),
  listMemories: (companyId: string, filters: Record<string, string | number | undefined> = {}) =>
    squadiaRequest<{ memories: CreativeMemory[] }>(
      "GET",
      `/creative/memories${queryString({ companyId, ...filters })}`,
    ),
  createMemory: (
    companyId: string,
    payload: {
      kind: string;
      name: string;
      description?: string;
      tags?: string[];
      scope?: "company" | "client" | "campaign";
      clientId?: string;
      campaignId?: string;
      sharedWith?: string[];
      assetId?: string;
      referenceAssetIds?: string[];
      content?: Record<string, unknown>;
      approved?: boolean;
      shareExistingAsset?: boolean;
    },
  ) =>
    squadiaRequest<{ memory: CreativeMemory }>("POST", "/creative/memories", { companyId, ...payload }),
  updateMemory: (
    companyId: string,
    memoryId: string,
    payload: Record<string, unknown>,
  ) =>
    squadiaRequest<{ memory: CreativeMemory }>("PATCH", `/creative/memories/${encodeURIComponent(memoryId)}`, { companyId, ...payload }),
  restoreProject: (companyId: string, projectId: string, version: number) =>
    squadiaRequest<{ project: CreativeStudioProject; restoredFromVersion: number }>(
      "POST",
      `/creative/projects/${encodeURIComponent(projectId)}/restore`,
      { companyId, version },
    ),
  listComponents: (companyId: string) =>
    squadiaRequest<{ components: Array<{ componentId: string; version: string | null; status: string; license?: unknown; installPath?: string | null; installedAt?: string | null; metadata?: Record<string, unknown> }>; catalog: Array<{ id: string; title: string; requiresAuthorization: boolean; approxBytes: number }> }>(
      "GET",
      `/creative/components${queryString({ companyId })}`,
    ),
  installComponent: (companyId: string, componentId: string, authorize: boolean, action: "install" | "uninstall" = "install") =>
    squadiaRequest<{ jobId: string; componentId: string; action: string; status: string }>(
      "POST",
      "/creative/components/install",
      { companyId, componentId, authorize, action },
    ),
  listVideoAnalyses: (companyId: string, filters: Record<string, string | number | undefined> = {}) =>
    squadiaRequest<{ analyses: CreativeVideoAnalysis[] }>(
      "GET",
      `/creative/video/analyses${queryString({ companyId, ...filters })}`,
    ),
  getVideoAnalysis: (companyId: string, analysisId: string, sections?: string[]) =>
    squadiaRequest<CreativeVideoAnalysisDetail>(
      "GET",
      `/creative/video/analyses/${encodeURIComponent(analysisId)}${queryString({ companyId, sections: sections?.join(",") })}`,
    ),
  createVideoAnalysis: (
    companyId: string,
    payload: {
      assetId?: string;
      source?: Record<string, unknown>;
      clientId?: string;
      campaignId?: string;
      language?: string;
      kind?: "analysis" | "decompose";
      useGateway?: boolean;
      providerId?: string;
      model?: string;
      authorizeSpend?: boolean;
      authorizedUse: boolean;
      question?: string;
      options?: Record<string, unknown>;
    },
  ) =>
    squadiaRequest<{ analysisId: string; jobId: string; status: string; kind: string }>(
      "POST",
      "/creative/video/analyses",
      { companyId, ...payload },
    ),
  extractVideoStoryboard: (
    companyId: string,
    analysisId: string,
    payload: { brief?: Record<string, unknown>; headline?: string; body?: string; callToAction?: string; width?: number; height?: number; fps?: number; durationSeconds?: number; maxScenes?: number; createProject?: boolean; name?: string } = {},
  ) =>
    squadiaRequest<{ jobId: string; analysisId: string; status: string }>(
      "POST",
      `/creative/video/analyses/${encodeURIComponent(analysisId)}/storyboard`,
      { companyId, ...payload },
    ),
  compareVideoAnalysis: (
    companyId: string,
    analysisId: string,
    payload: { targetAnalysisId?: string; targetAssetId?: string; targetArtifactId?: string; authorizedUse?: boolean },
  ) =>
    squadiaRequest<{ jobId: string; analysisId: string; status: string }>(
      "POST",
      `/creative/video/analyses/${encodeURIComponent(analysisId)}/compare`,
      { companyId, ...payload },
    ),
  hyperframesCreate: (companyId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; status: string; kind: string }>("POST", "/creative/hyperframes/create", { companyId, ...payload }),
  hyperframesEdit: (companyId: string, projectId: string, payload: { instruction?: string; operations?: Array<Record<string, unknown>>; note?: string }) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/edit`,
      { companyId, ...payload },
    ),
  hyperframesRender: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/render`,
      { companyId, ...payload },
    ),
  hyperframesValidate: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/validate`,
      { companyId, ...payload },
    ),
  hyperframesSnapshot: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/snapshot`,
      { companyId, ...payload },
    ),
  hyperframesPreview: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/preview`,
      { companyId, ...payload },
    ),
  hyperframesExport: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/export`,
      { companyId, ...payload },
    ),
  hyperframesTimeline: (companyId: string, projectId: string) =>
    squadiaRequest<{ projectId: string; version: number; timeline: Record<string, unknown> | null; notes: string[] }>(
      "GET",
      `/creative/hyperframes/projects/${encodeURIComponent(projectId)}/timeline${queryString({ companyId })}`,
    ),
  threeCreate: (companyId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; status: string; kind: string }>("POST", "/creative/three/create", { companyId, ...payload }),
  threeEdit: (companyId: string, projectId: string, payload: { instruction?: string; operations?: Array<Record<string, unknown>>; note?: string }) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/edit`,
      { companyId, ...payload },
    ),
  threeMaterial: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/material`,
      { companyId, ...payload },
    ),
  threeEnvironment: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/environment`,
      { companyId, ...payload },
    ),
  threeLighting: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/lighting`,
      { companyId, ...payload },
    ),
  threeCamera: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/camera`,
      { companyId, ...payload },
    ),
  threeEffects: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/effects`,
      { companyId, ...payload },
    ),
  threeModelImport: (companyId: string, payload: Record<string, unknown>) =>
    squadiaRequest<{ jobId: string; projectId?: string; status: string; kind: string }>("POST", "/creative/three/model-import", { companyId, ...payload }),
  threePreview: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/preview`,
      { companyId, ...payload },
    ),
  threeRender: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/render`,
      { companyId, ...payload },
    ),
  threeExport: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/export`,
      { companyId, ...payload },
    ),
  threeValidate: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<{ jobId: string; projectId: string; status: string; kind: string }>(
      "POST",
      `/creative/three/projects/${encodeURIComponent(projectId)}/validate`,
      { companyId, ...payload },
    ),
  getThreeProjectDocument: (companyId: string, projectId: string) =>
    squadiaRequest<{
      projectId: string; companyId: string; name: string; version: number;
      scene3d: Record<string, unknown>; assets: Record<string, { base64: string; contentType: string }>;
      warnings: string[]; runtimeVersion: string | null; previewUrl: string; editorUrl: string; runtimeUrl: string;
    }>("GET", `/creative/three/projects/${encodeURIComponent(projectId)}/document${queryString({ companyId })}`),
  fetchAssetBlob: (companyId: string, assetId: string) =>
    squadiaFetchBlob(`/creative/assets/${encodeURIComponent(assetId)}/content${queryString({ companyId })}`),
  fetchArtifactBlob: (companyId: string, artifactId: string) =>
    squadiaFetchBlob(`/creative/artifacts/${encodeURIComponent(artifactId)}/content${queryString({ companyId })}`),
  fetchArtifactThumbnailBlob: (companyId: string, artifactId: string, size = 640) =>
    squadiaFetchBlob(`/creative/artifacts/${encodeURIComponent(artifactId)}/thumbnail${queryString({ companyId, size })}`),
  listRuns: (companyId: string, filters: Record<string, string | number | undefined> = {}) =>
    squadiaRequest<{ runs: CreativeProductionRun[] }>(
      "GET",
      `/creative/runs${queryString({ companyId, ...filters })}`,
    ),
  getRun: (companyId: string, runId: string) =>
    squadiaRequest<{ run: CreativeProductionRun; steps: CreativeProductionStep[] }>(
      "GET",
      `/creative/runs/${encodeURIComponent(runId)}${queryString({ companyId })}`,
    ),
  deleteRun: (companyId: string, runId: string) =>
    squadiaRequest<{ runId: string; deleted: boolean }>(
      "DELETE",
      `/creative/runs/${encodeURIComponent(runId)}${queryString({ companyId })}`,
    ),
  listReviews: (companyId: string, limit = 30) =>
    squadiaRequest<{ reviews: CreativeVisualReview[] }>(
      "GET",
      `/creative/reviews${queryString({ companyId, limit })}`,
    ),
  /**
   * AI-first creation: a lay user describes the goal in natural language and
   * the autonomous production pipeline (art direction → approved assets →
   * generation when authorized → composition → render → visual review →
   * refinement → delivery) decides the rest.
   */
  produce: (
    companyId: string,
    payload: {
      prompt: string;
      kind?: string;
      quality?: "draft" | "standard" | "high" | "premium";
      name?: string;
      product?: string;
      offer?: string;
      audience?: string;
      callToAction?: string;
      headline?: string;
      body?: string;
      tone?: string;
      mandatoryText?: string[] | string;
      forbiddenText?: string[] | string;
      requiresPhotorealism?: boolean;
      authorizeSpend?: boolean;
      providerId?: string;
      model?: string;
      videoMode?: "auto" | "generative" | "programmatic" | "hybrid";
      requireGenerative?: boolean;
      maxCostCents?: number;
      budgetCents?: number;
      referenceAssetIds?: string[];
      memoryIds?: string[];
      script?: string;
      narrationScript?: string;
      referenceAnalysisId?: string;
      clientId?: string;
      campaignId?: string;
      adjustmentOfRunId?: string;
    },
  ) =>
    squadiaRequest<{ runId: string; jobId: string; name: string; kind: string; quality: string; brief: Record<string, unknown>; spec: Record<string, unknown> }>(
      "POST",
      "/creative/produce",
      { companyId, ...payload },
    ),
};

// ---------------------------------------------------------------------------
// Landing Page Intelligence & Website Builder (fb28)
// ---------------------------------------------------------------------------

export interface CreativeLandingVersion {
  id: string;
  version: number;
  sha256: string;
  summary: Record<string, unknown>;
  createdAt: string;
  document?: Record<string, unknown> | null;
}

export interface CreativeLandingPayload {
  project: CreativeStudioProject;
  document: Record<string, any>;
  landing: {
    schema?: string;
    landingSchema?: string;
    archetype?: string | null;
    sourceHash?: string | null;
    previewMode?: string | null;
    publication?: Record<string, any>;
    lastAudit?: Record<string, any>;
    lastRender?: Record<string, any>;
    files?: Record<string, number> | null;
  };
  sourceHash?: string | null;
  previewUrl: string;
  editorUrl: string;
  versions: CreativeLandingVersion[];
}

export interface CreativeLandingVersionDetail {
  id: string;
  version: number;
  sha256: string;
  createdAt: string;
  summary: Record<string, unknown>;
  landing: Record<string, any>;
  files: Record<string, string>;
}

export interface CreativeLandingSummary {
  id: string;
  companyId: string;
  clientId: string | null;
  campaignId: string | null;
  name: string;
  version: number;
  status: string;
  archetype: string | null;
  brandName: string | null;
  sourceHash: string | null;
  sectionCount: number;
  updatedAt: string;
  createdAt: string;
  previewUrl: string;
  editorUrl: string;
  openUrl: string | null;
  openUrlKind: "local" | "external" | null;
  publication: {
    localUrl: string | null;
    externalUrl: string | null;
    externalAdapter: string | null;
    latestAdapter: string | null;
    publishedAt: string | null;
    projectVersion: number | null;
  };
  lastAudit: {
    passed: boolean;
    overall: number | null;
    checkedAt: string | null;
  };
  palette: {
    primary: string | null;
    background: string | null;
    accent: string | null;
    ink: string | null;
  };
  thumbnailArtifactId: string | null;
}

type LandingJobAccepted = { jobId: string; projectId?: string; status: string; kind: string };

export const creativeLandingApi = {
  list: (companyId: string) =>
    squadiaRequest<{ projects: CreativeLandingSummary[] }>("GET", `/creative/landing/projects${queryString({ companyId })}`),
  create: (companyId: string, payload: Record<string, unknown>) =>
    squadiaRequest<LandingJobAccepted>("POST", "/creative/landing/create", { companyId, ...payload }),
  analyzeReference: (companyId: string, payload: Record<string, unknown>) =>
    squadiaRequest<LandingJobAccepted>("POST", "/creative/landing/analyze-reference", { companyId, ...payload }),
  getProject: (companyId: string, projectId: string, includeVersionDocuments = false) =>
    squadiaRequest<CreativeLandingPayload>(
      "GET",
      `/creative/landing/projects/${encodeURIComponent(projectId)}${queryString({ companyId, includeVersionDocuments: includeVersionDocuments ? "1" : undefined })}`,
    ),
  getVersion: (companyId: string, projectId: string, version: number) =>
    squadiaRequest<CreativeLandingVersionDetail>(
      "GET",
      `/creative/landing/projects/${encodeURIComponent(projectId)}/versions/${encodeURIComponent(String(version))}${queryString({ companyId })}`,
    ),
  edit: (companyId: string, projectId: string, payload: Record<string, unknown>) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/edit`, { companyId, ...payload }),
  preview: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/preview`, { companyId, ...payload }),
  render: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/render`, { companyId, ...payload }),
  audit: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/audit`, { companyId, ...payload }),
  optimize: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/optimize`, { companyId, ...payload }),
  exportPage: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/export`, { companyId, ...payload }),
  publish: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/publish`, { companyId, ...payload }),
  abTest: (companyId: string, projectId: string, payload: Record<string, unknown> = {}) =>
    squadiaRequest<LandingJobAccepted>("POST", `/creative/landing/projects/${encodeURIComponent(projectId)}/ab-test`, { companyId, ...payload }),
};
