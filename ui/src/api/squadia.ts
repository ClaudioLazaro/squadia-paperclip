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

let tokenCaptured = false;
let memoryToken = "";

function captureTokenFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get(TOKEN_QUERY_PARAM);
    if (token) {
      memoryToken = token;
      try {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      } catch {
        // sessionStorage may be unavailable; keep the in-memory copy.
      }
      url.searchParams.delete(TOKEN_QUERY_PARAM);
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore malformed URLs.
  }
}

export function getSquadiaSessionToken(): string {
  if (!tokenCaptured) {
    captureTokenFromUrl();
    tokenCaptured = true;
  }
  if (memoryToken) return memoryToken;
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

async function squadiaRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getSquadiaSessionToken();
  if (token) headers["x-squadia-token"] = token;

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
  cpl: number;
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
  toggleMetaCampaign: (id: string, active: boolean) =>
    squadiaRequest<{ status: string }>("POST", `/meta/campaigns/${encodeURIComponent(id)}/status`, {
      active,
    }),
  updateMetaBudget: (id: string, dailyBudgetBrl: number) =>
    squadiaRequest<{ ok: boolean; dailyBudgetCents: number }>(
      "POST",
      `/meta/campaigns/${encodeURIComponent(id)}/budget`,
      { dailyBudgetBrl },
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
  updateLeadStatus: (id: string, status: LeadStatus) =>
    squadiaRequest<{ lead: Lead }>("PATCH", `/leads/${encodeURIComponent(id)}`, { status }),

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
