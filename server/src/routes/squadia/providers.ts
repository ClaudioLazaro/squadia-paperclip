import {
  SquadiaError,
  UpstreamHttpError,
  fetchJson,
  requireHttpUrl,
} from "./errors.js";
import {
  appendAudit,
  loadIntegrations,
  recordError,
  saveIntegrations,
} from "./storage.js";
import {
  GA4_API_BASE,
  GOOGLE_ADS_API_BASE,
  GOOGLE_OAUTH_TOKEN_URL,
  META_GRAPH_BASE,
  META_OAUTH_TOKEN_URL,
  type GoogleService,
  type IntegrationsConfig,
} from "./types.js";

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

export function normalizeAdAccountId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("act_")) return trimmed;
  const digits = trimmed.replace(/\D+/g, "");
  return digits ? `act_${digits}` : trimmed;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function cleanDigits(raw: string): string {
  return raw.replace(/\D+/g, "");
}

export function mapMetaObjective(friendly: string): string {
  switch ((friendly || "").trim().toLowerCase()) {
    case "whatsapp":
    case "leads":
    case "lead":
    case "conversas":
    case "outcome_leads":
      return "OUTCOME_LEADS";
    case "traffic":
    case "trafego":
    case "tráfego":
    case "outcome_traffic":
      return "OUTCOME_TRAFFIC";
    case "sales":
    case "vendas":
    case "outcome_sales":
      return "OUTCOME_SALES";
    case "engagement":
    case "engajamento":
    case "outcome_engagement":
      return "OUTCOME_ENGAGEMENT";
    case "awareness":
    case "reconhecimento":
    case "outcome_awareness":
      return "OUTCOME_AWARENESS";
    default:
      return "OUTCOME_LEADS";
  }
}

// ---------------------------------------------------------------------------
// Status + masking
// ---------------------------------------------------------------------------

export function isMetaConfigured(cfg: IntegrationsConfig): boolean {
  return Boolean(cfg.meta.accessToken.trim() && cfg.meta.adAccountId.trim());
}

export function isWhatsAppConfigured(cfg: IntegrationsConfig): boolean {
  return cfg.whatsapp.provider === "evolution"
    ? Boolean(
        cfg.whatsapp.evolutionUrl.trim() &&
          cfg.whatsapp.evolutionApiKey.trim() &&
          cfg.whatsapp.evolutionInstance.trim(),
      )
    : Boolean(cfg.whatsapp.accessToken.trim() && cfg.whatsapp.phoneNumberId.trim());
}

export function isGoogleAdsConfigured(cfg: IntegrationsConfig): boolean {
  const hasToken = Boolean(cfg.googleAds.accessToken.trim() || cfg.googleAds.refreshToken.trim());
  return Boolean(cfg.googleAds.customerId.trim() && cfg.googleAds.developerToken.trim() && hasToken);
}

export function isGa4Configured(cfg: IntegrationsConfig): boolean {
  const hasToken = Boolean(cfg.ga4.accessToken.trim() || cfg.ga4.refreshToken.trim());
  return Boolean(cfg.ga4.propertyId.trim() && hasToken);
}

export function isCrmConfigured(cfg: IntegrationsConfig): boolean {
  return cfg.crm.provider === "webhook"
    ? Boolean(cfg.crm.webhookUrl.trim())
    : Boolean(cfg.crm.apiKey.trim());
}

export function summarizeStatus(cfg: IntegrationsConfig) {
  const metaConfigured = isMetaConfigured(cfg);
  const instagramConfigured = metaConfigured && Boolean(cfg.meta.instagramAccountId.trim());
  const whatsappConfigured = isWhatsAppConfigured(cfg);
  const googleAdsConfigured = isGoogleAdsConfigured(cfg);
  const ga4Configured = isGa4Configured(cfg);
  const crmConfigured = isCrmConfigured(cfg);
  const connectedCount = [
    metaConfigured,
    whatsappConfigured,
    googleAdsConfigured,
    ga4Configured,
    crmConfigured,
  ].filter(Boolean).length;

  return {
    metaConfigured,
    instagramConfigured,
    whatsappConfigured,
    whatsappProvider: cfg.whatsapp.provider,
    googleAdsConfigured,
    ga4Configured,
    crmConfigured,
    crmProvider: cfg.crm.provider,
    connectedCount,
    totalCount: 5,
  };
}

export function maskConfig(cfg: IntegrationsConfig) {
  return {
    metaHasToken: Boolean(cfg.meta.accessToken.trim()),
    metaAdAccountId: cfg.meta.adAccountId,
    metaPageId: cfg.meta.pageId,
    metaPixelId: cfg.meta.pixelId,
    metaInstagramAccountId: cfg.meta.instagramAccountId,
    metaTokenExpiresAt: cfg.meta.tokenExpiresAt || 0,
    whatsappProvider: cfg.whatsapp.provider,
    whatsappHasToken: Boolean(cfg.whatsapp.accessToken.trim()),
    whatsappPhoneNumberId: cfg.whatsapp.phoneNumberId,
    whatsappWabaId: cfg.whatsapp.wabaId,
    evolutionUrl: cfg.whatsapp.evolutionUrl,
    evolutionHasKey: Boolean(cfg.whatsapp.evolutionApiKey.trim()),
    evolutionInstance: cfg.whatsapp.evolutionInstance,
    googleAdsCustomerId: cfg.googleAds.customerId,
    googleAdsHasDevToken: Boolean(cfg.googleAds.developerToken.trim()),
    googleAdsHasAccessToken: Boolean(cfg.googleAds.accessToken.trim()),
    googleAdsHasRefreshToken: Boolean(cfg.googleAds.refreshToken.trim()),
    googleAdsLoginCustomerId: cfg.googleAds.loginCustomerId,
    googleAdsTokenExpiresAt: cfg.googleAds.tokenExpiresAt || 0,
    ga4PropertyId: cfg.ga4.propertyId,
    ga4MeasurementId: cfg.ga4.measurementId,
    ga4HasToken: Boolean(cfg.ga4.accessToken.trim()),
    ga4HasRefreshToken: Boolean(cfg.ga4.refreshToken.trim()),
    ga4TokenExpiresAt: cfg.ga4.tokenExpiresAt || 0,
    crmProvider: cfg.crm.provider,
    crmHasApiKey: Boolean(cfg.crm.apiKey.trim()),
    crmWebhookUrl: cfg.crm.webhookUrl,
    oauthGoogleClientId: cfg.oauth.googleClientId,
    oauthGoogleHasSecret: Boolean(cfg.oauth.googleClientSecret.trim()),
    oauthMetaAppId: cfg.oauth.metaAppId,
    oauthMetaHasSecret: Boolean(cfg.oauth.metaAppSecret.trim()),
    leadWebhookKey: cfg.webhooks.leadKey,
  };
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

export function requireMeta(cfg: IntegrationsConfig): { token: string; accountId: string } {
  const token = cfg.meta.accessToken.trim();
  const accountId = normalizeAdAccountId(cfg.meta.adAccountId);
  if (!token || !accountId) {
    throw new SquadiaError(
      400,
      "Conecte sua conta Meta Ads na aba Conexões (Token e ID da Conta de Anúncios).",
    );
  }
  return { token, accountId };
}

export async function refreshMetaLongLivedToken(): Promise<string> {
  const cfg = loadIntegrations();
  const appId = cfg.oauth.metaAppId.trim();
  const appSecret = cfg.oauth.metaAppSecret.trim();
  const current = cfg.meta.accessToken.trim();
  if (!appId || !appSecret || !current) return "";
  const url =
    `${META_OAUTH_TOKEN_URL}?grant_type=fb_exchange_token` +
    `&client_id=${encodeURIComponent(appId)}` +
    `&client_secret=${encodeURIComponent(appSecret)}` +
    `&fb_exchange_token=${encodeURIComponent(current)}`;
  const data = await fetchJson<{ access_token?: string; expires_in?: number }>(url, {}, { retries: 1, label: "Meta" });
  const token = String(data.access_token ?? "");
  if (!token) return "";
  const fresh = loadIntegrations();
  fresh.meta.accessToken = token;
  if (data.expires_in) fresh.meta.tokenExpiresAt = Date.now() + Number(data.expires_in) * 1000;
  saveIntegrations(fresh);
  return token;
}

export async function metaFetchJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  cfg: IntegrationsConfig = loadIntegrations(),
): Promise<T> {
  const headers = { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${cfg.meta.accessToken.trim()}` };
  try {
    return await fetchJson<T>(url, { ...init, headers }, { label: "Meta" });
  } catch (err) {
    if (err instanceof UpstreamHttpError && err.upstreamStatus === 401) {
      const refreshed = await refreshMetaLongLivedToken().catch(() => "");
      if (refreshed) {
        return fetchJson<T>(
          url,
          { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${refreshed}` } },
          { label: "Meta" },
        );
      }
    }
    throw err;
  }
}

export interface MetaCampaignDto {
  id: string;
  name: string;
  objective: string;
  status: string;
  effectiveStatus: string;
  dailyBudgetCents: number | null;
  lifetimeBudgetCents: number | null;
  createdTime: string;
}

export interface MetaInsightsDto {
  datePreset: string;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpc: number;
  leads: number;
  available: boolean;
  conversations: number;
  purchases: number;
  cpl: number | null;
}

export const META_DATE_PRESETS = [
  "last_7d",
  "last_14d",
  "last_30d",
  "today",
  "yesterday",
  "this_month",
] as const;

export async function listMetaCampaigns(): Promise<MetaCampaignDto[]> {
  const cfg = loadIntegrations();
  const { accountId } = requireMeta(cfg);
  const data = await metaFetchJson(
    `${META_GRAPH_BASE}/${accountId}/campaigns?fields=id,name,objective,status,effective_status,daily_budget,lifetime_budget,created_time&limit=50`,
    {},
    cfg,
  );
  return ((data.data as Array<Record<string, unknown>>) ?? []).map((item) => ({
    id: String(item.id ?? ""),
    name: String(item.name ?? "Campanha sem nome"),
    objective: String(item.objective ?? "OUTCOME_LEADS"),
    status: String(item.status ?? "PAUSED"),
    effectiveStatus: String(item.effective_status ?? "PAUSED"),
    dailyBudgetCents: item.daily_budget ? Number(item.daily_budget) : null,
    lifetimeBudgetCents: item.lifetime_budget ? Number(item.lifetime_budget) : null,
    createdTime: String(item.created_time ?? ""),
  }));
}

export async function fetchMetaInsights(rawPreset: string): Promise<MetaInsightsDto> {
  const cfg = loadIntegrations();
  const { accountId } = requireMeta(cfg);
  const preset = (META_DATE_PRESETS as readonly string[]).includes(rawPreset) ? rawPreset : "last_7d";
  const data = await metaFetchJson(
    `${META_GRAPH_BASE}/${accountId}/insights?fields=account_currency,spend,impressions,clicks,ctr,cpc,actions&date_preset=${preset}`,
    {},
    cfg,
  );
  const row = ((data.data as Array<Record<string, unknown>>) ?? [])[0];
  if (!row) {
    return { available: false, conversations: 0, purchases: 0, datePreset: preset, spend: 0, impressions: 0, clicks: 0, ctr: 0, cpc: 0, leads: 0, cpl: null };
  }
  if(row.account_currency && row.account_currency !== "BRL") throw new SquadiaError(400,"Relatórios em reais exigem conta BRL.");
  const spend = Number(row.spend ?? 0);
  const impressions = Number(row.impressions ?? 0);
  const clicks = Number(row.clicks ?? 0);
  const ctr = Number(row.ctr ?? 0);
  const cpc = Number(row.cpc ?? 0);
  const actions = (row.actions as Array<{ action_type?: string; value?: string }>) ?? [];
  const count = (type: string) => actions.reduce((sum, act) =>
      act.action_type === type ? sum + Number(act.value ?? 0) : sum, 0);
    const leads = count("lead");
    const conversations = count("onsite_conversion.messaging_conversation_started_7d");
    const purchases = count("omni_purchase");
  return { available: true, conversations, purchases,
    datePreset: preset,
    spend,
    impressions,
    clicks,
    ctr,
    cpc,
    leads,
    cpl: leads > 0 ? spend / leads : null,
  };
}

export async function createMetaCampaign(input: {
  name: string;
  objective: string;
  dailyBudgetBrl?: number;
}): Promise<{ id: string; name: string; objective: string; status: string }> {
  const cfg = loadIntegrations();
  const { accountId } = requireMeta(cfg);
  const name = input.name.trim();
  if (!name) throw new SquadiaError(400, "Informe um nome para a campanha.");
  const objective = mapMetaObjective(input.objective);
  const payload: Record<string, unknown> = {
    name,
    objective,
    status: "PAUSED",
    special_ad_categories: [],
  };
  if (input.dailyBudgetBrl && Number(input.dailyBudgetBrl) > 0) {
    payload.daily_budget = String(Math.round(Number(input.dailyBudgetBrl) * 100));
  }
  const created = await metaFetchJson(
    `${META_GRAPH_BASE}/${accountId}/campaigns`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    cfg,
  );
  return { id: String(created.id ?? ""), name, objective, status: "PAUSED" };
}

export async function setMetaCampaignStatus(id: string, active: boolean): Promise<{ status: string }> {
  const cfg = loadIntegrations();
  requireMeta(cfg);
  const status = active ? "ACTIVE" : "PAUSED";
  await metaFetchJson(
    `${META_GRAPH_BASE}/${encodeURIComponent(id)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    },
    cfg,
  );
  return { status };
}

export async function setMetaCampaignBudget(id: string, dailyBudgetBrl: number): Promise<{ ok: true; dailyBudgetCents: number }> {
  const cfg = loadIntegrations();
  requireMeta(cfg);
  const info=await metaFetchJson(META_GRAPH_BASE+"/"+encodeURIComponent(id)+"?fields=account_id,lifetime_budget",{},cfg);
  const {accountId}=requireMeta(cfg);
  const account=await metaFetchJson(META_GRAPH_BASE+"/"+accountId+"?fields=currency",{},cfg);
  if("act_"+info.account_id!==accountId || account.currency!=="BRL" || Number(info.lifetime_budget)>0) throw new SquadiaError(409,"Verifique a conta, a moeda e o tipo de orçamento.");
  const cents = Math.round(Number(dailyBudgetBrl) * 100);
  if (!Number.isFinite(cents) || cents < 500) {
    throw new SquadiaError(400, "O orçamento diário mínimo sugerido é R$ 5,00.");
  }
  await metaFetchJson(
    `${META_GRAPH_BASE}/${encodeURIComponent(id)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ daily_budget: String(cents) }),
    },
    cfg,
  );
  return { ok: true, dailyBudgetCents: cents };
}

export async function publishInstagramPost(imageUrlRaw: string, caption: string): Promise<{ id: string }> {
  const cfg = loadIntegrations();
  const token = cfg.meta.accessToken.trim();
  const igId = cfg.meta.instagramAccountId.trim();
  if (!token || !igId) {
    throw new SquadiaError(
      400,
      "Configure o Token da Meta e o ID da Conta Instagram Business em Conexões.",
    );
  }
  const imageUrl = requireHttpUrl(imageUrlRaw, "uma URL pública válida para a imagem");
  const headers = { "Content-Type": "application/json" };

  const container = await metaFetchJson(
    `${META_GRAPH_BASE}/${igId}/media`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ image_url: imageUrl, caption: (caption ?? "").trim() }),
    },
    cfg,
  );
  const creationId = String(container.id ?? "");
  if (!creationId) throw new SquadiaError(502, "A Meta não retornou o ID da mídia.");
  const published = await metaFetchJson(
    `${META_GRAPH_BASE}/${igId}/media_publish`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ creation_id: creationId }),
    },
    cfg,
  );
  return { id: String(published.id ?? creationId) };
}

// ---------------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------------

export interface WhatsAppTemplateDto {
  name: string;
  language: string;
  status: string;
  category: string;
}

export async function sendWhatsApp(input: {
  to: string;
  message?: string;
  templateName?: string | null;
  languageCode?: string;
}): Promise<{ provider: string; to: string; messageId: string }> {
  const cfg = loadIntegrations();
  const to = normalizePhone(String(input.to ?? ""));
  if (to.length < 10) throw new SquadiaError(400, "Informe um número de WhatsApp válido com DDD.");

  if (input.templateName?.trim()) {
    const token = cfg.whatsapp.accessToken.trim();
    const phoneId = cfg.whatsapp.phoneNumberId.trim();
    if (!token || !phoneId) {
      throw new SquadiaError(400, "Templates exigem WhatsApp Business Cloud API configurado.");
    }
    const data = await fetchJson<{ messages?: Array<{ id?: string }> }>(
      `${META_GRAPH_BASE}/${phoneId}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: input.templateName.trim(),
            language: { code: input.languageCode?.trim() || "pt_BR" },
          },
        }),
      },
      { label: "WhatsApp" },
    );
    const msgs = data.messages ?? [];
    return { provider: "cloud_api", to, messageId: String(msgs[0]?.id ?? "sent") };
  }

  const text = String(input.message ?? "").trim();
  if (!text) throw new SquadiaError(400, "Digite a mensagem antes de enviar.");

  if (cfg.whatsapp.provider === "evolution") {
    const base = requireHttpUrl(cfg.whatsapp.evolutionUrl, "a URL da Evolution API").replace(/\/+$/, "");
    const key = cfg.whatsapp.evolutionApiKey.trim();
    const instance = cfg.whatsapp.evolutionInstance.trim();
    if (!key || !instance) throw new SquadiaError(400, "Configure a Evolution API na aba Conexões.");
    const data = await fetchJson<{ key?: { id?: string } }>(
      `${base}/message/sendText/${encodeURIComponent(instance)}`,
      {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify({ number: to, text }),
      },
      { label: "Evolution API" },
    );
    return { provider: "evolution", to, messageId: String(data.key?.id ?? "sent") };
  }

  const token = cfg.whatsapp.accessToken.trim();
  const phoneId = cfg.whatsapp.phoneNumberId.trim();
  if (!token || !phoneId) {
    throw new SquadiaError(400, "Configure o WhatsApp Business Cloud API na aba Conexões.");
  }
  const data = await fetchJson<{ messages?: Array<{ id?: string }> }>(
    `${META_GRAPH_BASE}/${phoneId}/messages`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { body: text },
      }),
    },
    { label: "WhatsApp" },
  );
  const msgs = data.messages ?? [];
  return { provider: "cloud_api", to, messageId: String(msgs[0]?.id ?? "sent") };
}

export async function listWhatsAppTemplates(): Promise<WhatsAppTemplateDto[]> {
  const cfg = loadIntegrations();
  const token = cfg.whatsapp.accessToken.trim();
  const wabaId = cfg.whatsapp.wabaId.trim();
  if (!token || !wabaId) {
    throw new SquadiaError(400, "Preencha o Token e o WABA ID na aba Conexões para listar templates.");
  }
  const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
    `${META_GRAPH_BASE}/${wabaId}/message_templates?limit=50`,
    { headers: { Authorization: `Bearer ${token}` } },
    { label: "WhatsApp" },
  );
  return (data.data ?? []).map((item) => ({
    name: String(item.name ?? ""),
    language: String(item.language ?? "pt_BR"),
    status: String(item.status ?? "PENDING"),
    category: String(item.category ?? "UTILITY"),
  }));
}

// ---------------------------------------------------------------------------
// Google OAuth token lifecycle
// ---------------------------------------------------------------------------

function googleConfigFor(cfg: IntegrationsConfig, service: GoogleService) {
  return service === "google_ads" ? cfg.googleAds : cfg.ga4;
}

export async function refreshGoogleAccessToken(service: GoogleService): Promise<string> {
  const cfg = loadIntegrations();
  const target = googleConfigFor(cfg, service);
  const clientId = cfg.oauth.googleClientId.trim();
  const clientSecret = cfg.oauth.googleClientSecret.trim();
  const refreshToken = target.refreshToken.trim();
  if (!refreshToken) return "";
  if (!clientId || !clientSecret) {
    throw new SquadiaError(
      400,
      "Configure o Client ID e o Client Secret do Google em Conexões para renovar o acesso.",
    );
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const data = await fetchJson<{ access_token?: string; expires_in?: number }>(
    GOOGLE_OAUTH_TOKEN_URL,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    },
    { retries: 1, label: "Google OAuth" },
  );
  const token = String(data.access_token ?? "");
  if (!token) throw new SquadiaError(502, "O Google não retornou um novo access token.");
  const fresh = loadIntegrations();
  const freshTarget = googleConfigFor(fresh, service);
  freshTarget.accessToken = token;
  freshTarget.tokenExpiresAt = data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : 0;
  saveIntegrations(fresh);
  appendAudit("oauth.google.refresh", { service });
  return token;
}

export async function getGoogleAccessToken(service: GoogleService): Promise<string> {
  const cfg = loadIntegrations();
  const target = googleConfigFor(cfg, service);
  const expiresSoon =
    target.tokenExpiresAt > 0 && target.tokenExpiresAt - Date.now() < 60_000;
  if ((!target.accessToken.trim() || expiresSoon) && target.refreshToken.trim()) {
    return refreshGoogleAccessToken(service);
  }
  return target.accessToken.trim();
}

async function googleFetchJson<T>(
  service: GoogleService,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await getGoogleAccessToken(service);
  if (!token) {
    throw new SquadiaError(
      400,
      service === "google_ads"
        ? "Configure o Google Ads na aba Conexões."
        : "Configure o GA4 na aba Conexões.",
    );
  }
  const headers = {
    ...(init.headers as Record<string, string> | undefined),
    Authorization: `Bearer ${token}`,
  };
  try {
    return await fetchJson<T>(url, { ...init, headers }, { label: service === "google_ads" ? "Google Ads" : "GA4" });
  } catch (err) {
    if (err instanceof UpstreamHttpError && err.upstreamStatus === 401) {
      const refreshed = await refreshGoogleAccessToken(service).catch(() => "");
      if (refreshed) {
        return fetchJson<T>(
          url,
          { ...init, headers: { ...headers, Authorization: `Bearer ${refreshed}` } },
          { label: service === "google_ads" ? "Google Ads" : "GA4" },
        );
      }
    }
    throw err;
  }
}

export interface GoogleCampaignDto {
  id: string;
  name: string;
  status: string;
  channelType: string;
  cost: number;
  clicks: number;
  impressions: number;
}

export async function listGoogleAdsCampaigns(): Promise<GoogleCampaignDto[]> {
  const cfg = loadIntegrations();
  const customerId = cleanDigits(cfg.googleAds.customerId);
  if (!customerId || !cfg.googleAds.developerToken.trim()) {
    throw new SquadiaError(400, "Configure o Google Ads na aba Conexões.");
  }
  const headers: Record<string, string> = {
    "developer-token": cfg.googleAds.developerToken.trim(),
    "Content-Type": "application/json",
  };
  const mcc = cleanDigits(cfg.googleAds.loginCustomerId);
  if (mcc) headers["login-customer-id"] = mcc;
  const payload = await googleFetchJson<unknown>(
    "google_ads",
    `${GOOGLE_ADS_API_BASE}/customers/${customerId}/googleAds:searchStream`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        query:
          "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, metrics.cost_micros, metrics.clicks, metrics.impressions FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 25",
      }),
    },
  );
  const batches = Array.isArray(payload) ? payload : [payload];
  const campaigns: GoogleCampaignDto[] = [];
  for (const batch of batches) {
    const results =
      ((batch as Record<string, unknown>)?.results as Array<Record<string, unknown>>) ?? [];
    for (const row of results) {
      const camp = (row.campaign as Record<string, unknown>) ?? {};
      const metrics = (row.metrics as Record<string, unknown>) ?? {};
      campaigns.push({
        id: String(camp.id ?? ""),
        name: String(camp.name ?? "Campanha Google"),
        status: String(camp.status ?? "UNKNOWN"),
        channelType: String(camp.advertisingChannelType ?? "SEARCH"),
        cost: Number(metrics.costMicros ?? 0) / 1_000_000,
        clicks: Number(metrics.clicks ?? 0),
        impressions: Number(metrics.impressions ?? 0),
      });
    }
  }
  return campaigns;
}

export interface Ga4SummaryDto {
  propertyId: string;
  sessions: number;
  activeUsers: number;
  conversions: number;
}

export async function fetchGa4Summary(): Promise<Ga4SummaryDto> {
  const cfg = loadIntegrations();
  const propertyId = cleanDigits(cfg.ga4.propertyId);
  if (!propertyId) throw new SquadiaError(400, "Configure o GA4 na aba Conexões.");
  const data = await googleFetchJson<{
    rows?: Array<{ metricValues?: Array<{ value?: string }> }>;
  }>("ga4", `${GA4_API_BASE}/properties/${propertyId}:runReport`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      dateRanges: [{ startDate: "30daysAgo", endDate: "today" }],
      metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "conversions" }],
    }),
  });
  const vals = data.rows?.[0]?.metricValues ?? [];
  return {
    propertyId,
    sessions: Number(vals[0]?.value ?? 0),
    activeUsers: Number(vals[1]?.value ?? 0),
    conversions: Number(vals[2]?.value ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Connection tests
// ---------------------------------------------------------------------------

export async function testProvider(provider: string): Promise<{ ok: true; message: string }> {
  const cfg = loadIntegrations();

  if (provider === "meta") {
    const { accountId } = requireMeta(cfg);
    const me = await metaFetchJson(`${META_GRAPH_BASE}/me?fields=id,name`, {}, cfg);
    const acct = await metaFetchJson(
      `${META_GRAPH_BASE}/${accountId}?fields=id,name,currency,account_status`,
      {},
      cfg,
    );
    return {
      ok: true,
      message: `Conectado: ${String(me.name ?? "Conta Meta")} — ${String(acct.name ?? accountId)} (${String(acct.id ?? accountId)})`,
    };
  }

  if (provider === "whatsapp") {
    if (cfg.whatsapp.provider === "evolution") {
      const base = requireHttpUrl(cfg.whatsapp.evolutionUrl, "a URL da Evolution API").replace(/\/+$/, "");
      const key = cfg.whatsapp.evolutionApiKey.trim();
      const instance = cfg.whatsapp.evolutionInstance.trim();
      if (!key || !instance) {
        throw new SquadiaError(400, "Preencha URL, API Key e Instância da Evolution API.");
      }
      const data = await fetchJson<Record<string, unknown>>(
        `${base}/instance/connectionState/${encodeURIComponent(instance)}`,
        { headers: { apikey: key } },
        { label: "Evolution API" },
      );
      const inst = (data.instance as Record<string, unknown> | undefined) ?? {};
      return {
        ok: true,
        message: `Evolution API (${instance}): ${String(inst.state ?? data.state ?? "conectado")}`,
      };
    }
    const token = cfg.whatsapp.accessToken.trim();
    const phoneId = cfg.whatsapp.phoneNumberId.trim();
    if (!token || !phoneId) {
      throw new SquadiaError(400, "Preencha Token e Phone Number ID da Meta Cloud API.");
    }
    const data = await fetchJson<Record<string, unknown>>(
      `${META_GRAPH_BASE}/${phoneId}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${token}` } },
      { label: "WhatsApp" },
    );
    return {
      ok: true,
      message: `${String(data.verified_name ?? "WhatsApp Business")} (${String(data.display_phone_number ?? phoneId)})`,
    };
  }

  if (provider === "google_ads") {
    const customerId = cleanDigits(cfg.googleAds.customerId);
    if (!customerId || !cfg.googleAds.developerToken.trim()) {
      throw new SquadiaError(400, "Preencha Customer ID e Developer Token do Google Ads.");
    }
    const headers: Record<string, string> = {
      "developer-token": cfg.googleAds.developerToken.trim(),
      "Content-Type": "application/json",
    };
    const mcc = cleanDigits(cfg.googleAds.loginCustomerId);
    if (mcc) headers["login-customer-id"] = mcc;
    await googleFetchJson("google_ads", `${GOOGLE_ADS_API_BASE}/customers/${customerId}/googleAds:searchStream`, {
      method: "POST",
      headers,
      body: JSON.stringify({ query: "SELECT campaign.id FROM campaign LIMIT 5" }),
    });
    return { ok: true, message: "Google Ads conectado com sucesso!" };
  }

  if (provider === "ga4") {
    const propertyId = cleanDigits(cfg.ga4.propertyId);
    if (!propertyId) throw new SquadiaError(400, "Configure o GA4 na aba Conexões.");
    const data = await googleFetchJson<{
      rows?: Array<{ metricValues?: Array<{ value?: string }> }>;
    }>("ga4", `${GA4_API_BASE}/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate: "30daysAgo", endDate: "today" }],
        metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "conversions" }],
      }),
    });
    const vals = data.rows?.[0]?.metricValues ?? [];
    return {
      ok: true,
      message: `GA4 conectado (30d): ${vals[0]?.value ?? "0"} sessões, ${vals[1]?.value ?? "0"} usuários ativos, ${vals[2]?.value ?? "0"} conversões.`,
    };
  }

  if (provider === "crm") {
    if (cfg.crm.provider === "hubspot") {
      if (!cfg.crm.apiKey.trim()) throw new SquadiaError(400, "Informe o token do HubSpot.");
      await fetchJson("https://api.hubapi.com/crm/v3/objects/contacts?limit=1", {
        headers: { Authorization: `Bearer ${cfg.crm.apiKey.trim()}` },
      }, { label: "HubSpot" });
      return { ok: true, message: "HubSpot CRM conectado com sucesso!" };
    }
    if (cfg.crm.provider === "rdstation") {
      if (!cfg.crm.apiKey.trim()) throw new SquadiaError(400, "Informe a API Key do RD Station.");
      await fetchJson(
        `https://api.rd.services/platform/conversions?api_key=${encodeURIComponent(cfg.crm.apiKey.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            event_type: "CONVERSION",
            event_family: "CDP",
            payload: {
              conversion_identifier: "squadia_test_connection",
              email: "teste@squadia.local",
              name: "Teste SquadIA",
            },
          }),
        },
        { label: "RD Station" },
      );
      return { ok: true, message: "RD Station conectado com sucesso!" };
    }
    const webhookUrl = requireHttpUrl(cfg.crm.webhookUrl, "a URL do Webhook");
    await fetchJson(
      webhookUrl,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "squadia",
          event: "squadia_test_connection",
          message: "Teste de conexão do SquadIA",
        }),
      },
      { label: "Webhook" },
    );
    return { ok: true, message: "Webhook testado com sucesso!" };
  }

  throw new SquadiaError(400, `Provedor desconhecido: ${provider}`);
}

/** Best-effort wrapper used by diagnostics/reports: records the error without throwing. */
export async function tryOrRecord<T>(context: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    recordError(context, err);
    return null;
  }
}
