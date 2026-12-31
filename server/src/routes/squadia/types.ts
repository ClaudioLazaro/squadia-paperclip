export const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";
export const GOOGLE_ADS_API_BASE = "https://googleads.googleapis.com/v18";
export const GA4_API_BASE = "https://analyticsdata.googleapis.com/v1beta";
export const GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const META_OAUTH_DIALOG_URL = "https://www.facebook.com/v21.0/dialog/oauth";
export const META_OAUTH_TOKEN_URL = "https://graph.facebook.com/v21.0/oauth/access_token";
export const META_OAUTH_SCOPES = [
  "ads_management",
  "ads_read",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
  "whatsapp_business_messaging",
  "whatsapp_business_management",
].join(",");

export interface MetaConfig {
  accessToken: string;
  adAccountId: string;
  pageId: string;
  pixelId: string;
  instagramAccountId: string;
  /** Epoch ms when the current access token expires (0 = unknown). */
  tokenExpiresAt: number;
}

export interface WhatsAppConfig {
  provider: "cloud_api" | "evolution";
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  evolutionUrl: string;
  evolutionApiKey: string;
  evolutionInstance: string;
}

export interface GoogleAdsConfig {
  customerId: string;
  developerToken: string;
  accessToken: string;
  loginCustomerId: string;
  refreshToken: string;
  /** Epoch ms when the current access token expires (0 = unknown). */
  tokenExpiresAt: number;
}

export interface Ga4Config {
  propertyId: string;
  measurementId: string;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: number;
}

export interface CrmConfig {
  provider: "webhook" | "hubspot" | "rdstation";
  apiKey: string;
  webhookUrl: string;
}

export interface OAuthConfig {
  googleClientId: string;
  googleClientSecret: string;
  metaAppId: string;
  metaAppSecret: string;
}

export interface WebhooksConfig {
  /** Shared secret accepted by the public lead intake webhook. */
  leadKey: string;
}

export interface IntegrationsConfig {
  meta: MetaConfig;
  whatsapp: WhatsAppConfig;
  googleAds: GoogleAdsConfig;
  ga4: Ga4Config;
  crm: CrmConfig;
  oauth: OAuthConfig;
  webhooks: WebhooksConfig;
}

export interface BusinessContextForm {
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

export type LeadStatus = "novo" | "em_atendimento" | "qualificado" | "ganho" | "perdido";

export interface LeadAttribution {
  campaignId?: string;
  adSetId?: string;
  adId?: string;
  creativeId?: string;
  variant?: string;
  channel?: string;
  page?: string;
  projectId?: string;
  siteSlug?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  gclid?: string;
  fbclid?: string;
}

export interface LeadTouchpoint extends LeadAttribution {
  at?: string;
}

export interface Lead {
  attribution?: LeadAttribution;
  touchpoints?: LeadTouchpoint[];
  qualifiedAt?: string;
  sale?: {
    cents: number;
    at: string;
    voidedAt?: string;
    canceledAt?: string;
    refundedCents?: number;
    refundedAt?: string;
  };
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
  attempts?: number;
  nextAttemptAt?: string | null;
  approvalId?: string | null;
  operationId?: string | null;
}

export interface ReportSnapshot {
  id: string;
  createdAt: string;
  datePreset: string;
  meta: {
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
  } | null;
  ga4: {
    propertyId: string;
    sessions: number;
    activeUsers: number;
    conversions: number;
  } | null;
  errors: string[];
  summary: string;
}

export interface AuditEntry {
  ts: string;
  action: string;
  detail: Record<string, unknown>;
}

export type GoogleService = "google_ads" | "ga4";

export function defaultIntegrations(): IntegrationsConfig {
  return {
    meta: {
      accessToken: "",
      adAccountId: "",
      pageId: "",
      pixelId: "",
      instagramAccountId: "",
      tokenExpiresAt: 0,
    },
    whatsapp: {
      provider: "cloud_api",
      accessToken: "",
      phoneNumberId: "",
      wabaId: "",
      evolutionUrl: "",
      evolutionApiKey: "",
      evolutionInstance: "",
    },
    googleAds: {
      customerId: "",
      developerToken: "",
      accessToken: "",
      loginCustomerId: "",
      refreshToken: "",
      tokenExpiresAt: 0,
    },
    ga4: {
      propertyId: "",
      measurementId: "",
      accessToken: "",
      refreshToken: "",
      tokenExpiresAt: 0,
    },
    crm: { provider: "webhook", apiKey: "", webhookUrl: "" },
    oauth: {
      googleClientId: "",
      googleClientSecret: "",
      metaAppId: "",
      metaAppSecret: "",
    },
    webhooks: { leadKey: "" },
  };
}
