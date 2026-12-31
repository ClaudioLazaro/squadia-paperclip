import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolvePaperclipInstanceRoot } from "../../home-paths.js";
import {
  defaultIntegrations,
  type AuditEntry,
  type BusinessContextForm,
  type IntegrationsConfig,
  type Lead,
  type LeadStatus,
  type ReportSnapshot,
  type ScheduledPost,
} from "./types.js";

export const INTEGRATIONS_FILE = "squadia-integrations.json";
export const CONTEXT_JSON_FILE = "squadia-context.json";
export const AUDIT_FILE = "squadia-audit.log";
export const LEADS_FILE = "squadia-leads.json";
export const SCHEDULES_FILE = "squadia-instagram-schedules.json";
export const REPORTS_FILE = "squadia-reports.json";

const ENC_PREFIX = "enc:v1:";
const MAX_AUDIT_BYTES = 1_000_000;

const MAX_SCHEDULES = 500;
const MAX_REPORTS = 50;
const MAX_RECENT_ERRORS = 50;

export const LEGACY_DATA_FILES = [
  INTEGRATIONS_FILE,
  CONTEXT_JSON_FILE,
  AUDIT_FILE,
  LEADS_FILE,
  SCHEDULES_FILE,
  REPORTS_FILE,
] as const;
const LEGACY_MIGRATION_MARKER = ".legacy-migration-v1";

interface SquadiaCompanyContext {
  companyId: string;
  singleCompany: boolean;
}

const companyStorage = new AsyncLocalStorage<SquadiaCompanyContext>();

/** Runs synchronous/async storage operations under one company scope. */
export function runWithSquadiaCompany<T>(
  companyId: string,
  fn: () => T,
  options: { singleCompany?: boolean } = {},
): T {
  return companyStorage.run(
    { companyId, singleCompany: options.singleCompany ?? false },
    fn,
  );
}

export function currentSquadiaCompanyId(): string | null {
  return companyStorage.getStore()?.companyId ?? null;
}

export function currentSquadiaCompanyContext(): SquadiaCompanyContext | null {
  return companyStorage.getStore() ?? null;
}

export function resolveSquadiaBaseDataDir(): string {
  const custom = process.env.SQUADIA_DATA_DIR?.trim();
  if (custom) return path.resolve(custom);
  return resolvePaperclipInstanceRoot();
}

export function companySquadiaDataDir(companyId: string, baseDataDir = resolveSquadiaBaseDataDir()): string {
  if (!/^[0-9a-f-]{8,64}$/i.test(companyId)) throw new Error("companyId inválido");
  return path.join(baseDataDir, "squadia", "companies", companyId);
}

/** Base data dir in legacy/unscoped calls; company-scoped dir inside a request. */
export function resolveSquadiaDataDir(): string {
  const companyId = currentSquadiaCompanyId();
  if (companyId) return companySquadiaDataDir(companyId);
  return resolveSquadiaBaseDataDir();
}

function legacyContextDir(): string {
  const custom = process.env.SQUADIA_CONTEXT_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.join(resolveSquadiaBaseDataDir(), "squadia-bundle", "context");
}

export function resolveSquadiaContextDir(): string {
  const companyId = currentSquadiaCompanyId();
  if (companyId) return path.join(companySquadiaDataDir(companyId), "context");
  return legacyContextDir();
}
/** Mirrors a context file for already-running agents only on single-company installs. */
export function mirrorContextFileForSingleCompany(name: string, content: string): void {
  const context = currentSquadiaCompanyContext();
  if (!context?.singleCompany) return;
  if (!/^[a-z0-9._-]+$/i.test(name)) return;
  const legacyDir = legacyContextDir();
  try {
    fs.mkdirSync(legacyDir, { recursive: true });
    writeFileAtomic(path.join(legacyDir, name), content, 0o600);
  } catch {
    // Mirror is best-effort; the company-scoped copy is authoritative.
  }
}

/** Ensures every company has its own context directory with baseline files. */
export function ensureCompanyContextDir(companyId: string): string {
  const dir = path.join(companySquadiaDataDir(companyId), "context");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}
/** Creates baseline context files for a company without copying another workspace. */
export function initializeCompanyContextDir(companyId: string): void {
  const dir = ensureCompanyContextDir(companyId);
  const businessFile = path.join(dir, "business.md");
  if (fs.existsSync(businessFile)) return;
  const form = normalizeBusinessContext({});
  const { businessMd, audienceMd, offersMd } = renderContextMarkdown(form);
  const companyDir = companySquadiaDataDir(companyId);
  fs.mkdirSync(companyDir, { recursive: true, mode: 0o700 });
  const jsonFile = path.join(companyDir, CONTEXT_JSON_FILE);
  if (!fs.existsSync(jsonFile)) {
    writeFileAtomic(jsonFile, JSON.stringify(form, null, 2), 0o600);
  }
  writeFileAtomic(businessFile, businessMd, 0o600);
  writeFileAtomic(path.join(dir, "audience.md"), audienceMd, 0o600);
  writeFileAtomic(path.join(dir, "offers.md"), offersMd, 0o600);
}

function dataFile(name: string): string {
  return path.join(resolveSquadiaDataDir(), name);
}

/**
 * Safely moves legacy instance-wide JSON/context files into a company scope.
 * The caller must only invoke this when the database has a single company, so
 * ambiguous installs are never assigned to an arbitrary company. Copies are
 * atomic (temp + rename) and the legacy context markdown is copied (not moved)
 * because the bundle sync treats it as a user-owned source file.
 */
export function migrateLegacySquadiaData(input: {
  baseDataDir?: string;
  companyId: string;
  legacyContextDir?: string;
}): { migrated: string[]; skipped: string[]; alreadyMigrated: boolean } {
  const baseDataDir = input.baseDataDir ?? resolveSquadiaBaseDataDir();
  const targetDir = companySquadiaDataDir(input.companyId, baseDataDir);
  const marker = path.join(targetDir, LEGACY_MIGRATION_MARKER);
  if (fs.existsSync(marker)) {
    return { migrated: [], skipped: [], alreadyMigrated: true };
  }
  const migrated: string[] = [];
  const skipped: string[] = [];
  for (const name of LEGACY_DATA_FILES) {
    const source = path.join(baseDataDir, name);
    const target = path.join(targetDir, name);
    if (!fs.existsSync(source)) continue;
    if (fs.existsSync(target)) {
      skipped.push(name);
      continue;
    }
    try {
      const content = fs.readFileSync(source, "utf-8");
      writeFileAtomic(target, content, 0o600);
      migrated.push(name);
    } catch {
      skipped.push(name);
    }
  }
  const contextSource = input.legacyContextDir ?? legacyContextDir();
  const contextTarget = path.join(targetDir, "context");
  for (const name of ["business.md", "audience.md", "offers.md"]) {
    const source = path.join(contextSource, name);
    const target = path.join(contextTarget, name);
    if (!fs.existsSync(source)) continue;
    if (fs.existsSync(target)) {
      skipped.push(`context/${name}`);
      continue;
    }
    try {
      const content = fs.readFileSync(source, "utf-8");
      writeFileAtomic(target, content, 0o600);
      migrated.push(`context/${name}`);
    } catch {
      skipped.push(`context/${name}`);
    }
  }
  try {
    writeFileAtomic(marker, JSON.stringify({ companyId: input.companyId, migrated, at: new Date().toISOString() }), 0o600);
  } catch {
    // Marker failure must not lose already-copied company data.
  }
  return { migrated, skipped, alreadyMigrated: false };
}

export function setProcessEnvFromIntegrations(cfg: IntegrationsConfig): void {
  for (const [k, v] of collectEnvPairs(cfg)) {
    process.env[k] = v;
  }
}

/** Finds the company whose scoped lead webhook key matches a presented key. */
export function findCompanyIdByLeadKey(
  providedKey: string,
  baseDataDir = resolveSquadiaBaseDataDir(),
): string | null {
  const trimmed = providedKey.trim();
  if (!trimmed) return null;
  const root = path.join(baseDataDir, "squadia", "companies");
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    entries = [];
  }
  const matches: string[] = [];
  for (const companyId of entries) {
    try {
      const raw = readJsonFile<Partial<IntegrationsConfig>>(
        path.join(root, companyId, INTEGRATIONS_FILE),
        {},
      );
      const stored = raw.webhooks?.leadKey;
      if (typeof stored === "string" && stored.trim()) {
        const left = Buffer.from(trimmed);
        const right = Buffer.from(stored.trim());
        if (left.length === right.length && crypto.timingSafeEqual(left, right)) {
          matches.push(companyId);
        }
      }
    } catch {
      // skip unreadable company files
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

export function writeFileAtomic(filePath: string, content: string, mode = 0o600): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: "utf-8", mode });
  fs.renameSync(tmp, filePath);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Secret encryption at rest (AES-256-GCM)
// ---------------------------------------------------------------------------

function masterKey(): Buffer | null {
  const raw = process.env.SQUADIA_MASTER_KEY?.trim();
  if (!raw) return null;
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) return null;
  return Buffer.from(raw, "hex");
}

export function isEncryptionEnabled(): boolean {
  return masterKey() !== null;
}

export function encryptSecret(plain: string): string {
  if (!plain || plain.startsWith(ENC_PREFIX)) return plain;
  const key = masterKey();
  if (!key) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${data.toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored || !stored.startsWith(ENC_PREFIX)) return stored;
  const key = masterKey();
  if (!key) return "";
  const parts = stored.slice(ENC_PREFIX.length).split(":");
  if (parts.length !== 3) return "";
  try {
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const data = Buffer.from(parts[2], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf-8");
  } catch {
    return "";
  }
}

type SecretSlot = {
  get: (cfg: IntegrationsConfig) => string;
  set: (cfg: IntegrationsConfig, value: string) => void;
};

const SECRET_SLOTS: SecretSlot[] = [
  {
    get: (c) => c.meta.accessToken,
    set: (c, v) => {
      c.meta.accessToken = v;
    },
  },
  {
    get: (c) => c.whatsapp.accessToken,
    set: (c, v) => {
      c.whatsapp.accessToken = v;
    },
  },
  {
    get: (c) => c.whatsapp.evolutionApiKey,
    set: (c, v) => {
      c.whatsapp.evolutionApiKey = v;
    },
  },
  {
    get: (c) => c.googleAds.developerToken,
    set: (c, v) => {
      c.googleAds.developerToken = v;
    },
  },
  {
    get: (c) => c.googleAds.accessToken,
    set: (c, v) => {
      c.googleAds.accessToken = v;
    },
  },
  {
    get: (c) => c.googleAds.refreshToken,
    set: (c, v) => {
      c.googleAds.refreshToken = v;
    },
  },
  {
    get: (c) => c.ga4.accessToken,
    set: (c, v) => {
      c.ga4.accessToken = v;
    },
  },
  {
    get: (c) => c.ga4.refreshToken,
    set: (c, v) => {
      c.ga4.refreshToken = v;
    },
  },
  {
    get: (c) => c.crm.apiKey,
    set: (c, v) => {
      c.crm.apiKey = v;
    },
  },
  {
    get: (c) => c.oauth.googleClientSecret,
    set: (c, v) => {
      c.oauth.googleClientSecret = v;
    },
  },
  {
    get: (c) => c.oauth.metaAppSecret,
    set: (c, v) => {
      c.oauth.metaAppSecret = v;
    },
  },
];

// ---------------------------------------------------------------------------
// Integrations config
// ---------------------------------------------------------------------------

export function loadIntegrations(): IntegrationsConfig {
  const defaults = defaultIntegrations();
  const parsed = readJsonFile<Partial<IntegrationsConfig>>(dataFile(INTEGRATIONS_FILE), {});
  const cfg: IntegrationsConfig = {
    meta: { ...defaults.meta, ...(parsed.meta ?? {}) },
    whatsapp: { ...defaults.whatsapp, ...(parsed.whatsapp ?? {}) },
    googleAds: { ...defaults.googleAds, ...(parsed.googleAds ?? {}) },
    ga4: { ...defaults.ga4, ...(parsed.ga4 ?? {}) },
    crm: { ...defaults.crm, ...(parsed.crm ?? {}) },
    oauth: { ...defaults.oauth, ...(parsed.oauth ?? {}) },
    webhooks: { ...defaults.webhooks, ...(parsed.webhooks ?? {}) },
  };
  for (const slot of SECRET_SLOTS) {
    slot.set(cfg, decryptSecret(slot.get(cfg)));
  }
  if (cfg.meta.tokenExpiresAt === undefined || !Number.isFinite(cfg.meta.tokenExpiresAt)) {
    cfg.meta.tokenExpiresAt = 0;
  }
  if (cfg.googleAds.tokenExpiresAt === undefined || !Number.isFinite(cfg.googleAds.tokenExpiresAt)) {
    cfg.googleAds.tokenExpiresAt = 0;
  }
  if (cfg.ga4.tokenExpiresAt === undefined || !Number.isFinite(cfg.ga4.tokenExpiresAt)) {
    cfg.ga4.tokenExpiresAt = 0;
  }
  return cfg;
}

export function collectEnvPairs(cfg: IntegrationsConfig): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const push = (key: string, val: string | undefined) => {
    const trimmed = (val ?? "").trim();
    if (trimmed) pairs.push([key, trimmed]);
  };
  push("META_ACCESS_TOKEN", cfg.meta.accessToken);
  push("META_AD_ACCOUNT_ID", cfg.meta.adAccountId);
  push("META_PAGE_ID", cfg.meta.pageId);
  push("META_PIXEL_ID", cfg.meta.pixelId);
  push("META_INSTAGRAM_ACCOUNT_ID", cfg.meta.instagramAccountId);
  push("WHATSAPP_PROVIDER", cfg.whatsapp.provider);
  push("WHATSAPP_ACCESS_TOKEN", cfg.whatsapp.accessToken);
  push("WHATSAPP_PHONE_NUMBER_ID", cfg.whatsapp.phoneNumberId);
  push("WHATSAPP_WABA_ID", cfg.whatsapp.wabaId);
  push("EVOLUTION_API_URL", cfg.whatsapp.evolutionUrl);
  push("EVOLUTION_API_KEY", cfg.whatsapp.evolutionApiKey);
  push("EVOLUTION_INSTANCE", cfg.whatsapp.evolutionInstance);
  push("GOOGLE_ADS_CUSTOMER_ID", cfg.googleAds.customerId);
  push("GOOGLE_ADS_DEVELOPER_TOKEN", cfg.googleAds.developerToken);
  push("GOOGLE_ADS_ACCESS_TOKEN", cfg.googleAds.accessToken);
  push("GOOGLE_ADS_REFRESH_TOKEN", cfg.googleAds.refreshToken);
  push("GOOGLE_ADS_LOGIN_CUSTOMER_ID", cfg.googleAds.loginCustomerId);
  push("GA4_PROPERTY_ID", cfg.ga4.propertyId);
  push("GA4_MEASUREMENT_ID", cfg.ga4.measurementId);
  push("GA4_ACCESS_TOKEN", cfg.ga4.accessToken);
  push("GA4_REFRESH_TOKEN", cfg.ga4.refreshToken);
  push("CRM_PROVIDER", cfg.crm.provider);
  push("CRM_API_KEY", cfg.crm.apiKey);
  push("CRM_WEBHOOK_URL", cfg.crm.webhookUrl);
  return pairs;
}

export function saveIntegrations(cfg: IntegrationsConfig): void {
  const dataDir = resolveSquadiaDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  const encrypted: IntegrationsConfig = JSON.parse(JSON.stringify(cfg)) as IntegrationsConfig;
  for (const slot of SECRET_SLOTS) {
    slot.set(encrypted, encryptSecret(slot.get(encrypted)));
  }
  writeFileAtomic(dataFile(INTEGRATIONS_FILE), JSON.stringify(encrypted, null, 2), 0o600);

  const pairs = collectEnvPairs(cfg);
  const context = currentSquadiaCompanyContext();
  // Legacy unscoped mode (tests/CLI) keeps in-memory env sync. Inside a
  // company-scoped request, credentials stay in the company's encrypted store
  // and are synchronized to that company's native Paperclip connections.
  if (!context) {
    for (const [k, v] of pairs) {
      process.env[k] = v;
    }
  }

  // Legacy plaintext mirror to the Paperclip instance `.env`. Disabled by
  // default and never written for company-scoped requests.
  if (context || process.env.SQUADIA_SYNC_ENV !== "1") return;
  try {
    const instanceRoot = resolvePaperclipInstanceRoot();
    fs.mkdirSync(instanceRoot, { recursive: true });
    const envPath = path.join(instanceRoot, ".env");
    const lines = [
      "# Gerado automaticamente pelo SquadIA",
      ...pairs.map(([k, v]) => `${k}=${v.replace(/[\r\n]+/g, " ")}`),
      "",
    ];
    fs.writeFileSync(envPath, lines.join("\n"), { encoding: "utf-8", mode: 0o600 });
  } catch {
    // Sincronização opcional do .env não deve bloquear o salvamento.
  }
}

/**
 * Loads the persisted integrations into the server process environment so
 * Paperclip agents spawned by this process inherit the variables without any
 * plaintext `.env` file on disk. Called once when the router is created.
 */
export function syncProcessEnvFromIntegrations(): void {
  if (currentSquadiaCompanyContext()) return;
  try {
    const cfg = loadIntegrations();
    for (const [k, v] of collectEnvPairs(cfg)) {
      process.env[k] = v;
    }
  } catch (err) {
    recordError("env-sync", err);
  }
}

export function updateSecret(current: string, incoming: unknown): string {
  if (typeof incoming === "string" && incoming.trim().length > 0) return incoming.trim();
  return current;
}

export function updatePlain(current: string, incoming: unknown): string {
  if (typeof incoming === "string") return incoming.trim();
  return current;
}

/** Returns a stable shared secret for the public lead webhook, creating one if needed. */
export function getOrCreateLeadKey(cfg: IntegrationsConfig): string {
  if (cfg.webhooks.leadKey.trim()) return cfg.webhooks.leadKey.trim();
  cfg.webhooks.leadKey = crypto.randomBytes(18).toString("hex");
  saveIntegrations(cfg);
  return cfg.webhooks.leadKey;
}

export function newId(): string {
  return crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Business context (JSON is the source of truth; markdown files are derived)
// ---------------------------------------------------------------------------

export const EMPTY_BUSINESS_CONTEXT: BusinessContextForm = {
  isConfigured: false,
  businessName: "",
  segment: "",
  description: "",
  differential: "",
  toneOfVoice: "",
  avoidInCommunication: "",
  goal90Days: "",
  idealCustomer: "",
  location: "",
  painPoints: "",
  mainDesire: "",
  mainOfferName: "",
  mainOfferPromise: "",
  mainOfferDeliverables: "",
  mainOfferPrice: "",
  mainOfferGuarantee: "",
  salesProcess: "",
  objections: "",
  socialProof: "",
  ctaDefault: "",
};

const BUSINESS_FIELDS = Object.keys(EMPTY_BUSINESS_CONTEXT).filter(
  (key) => key !== "isConfigured",
) as Array<Exclude<keyof BusinessContextForm, "isConfigured">>;

export function normalizeBusinessContext(input: unknown): BusinessContextForm {
  const raw = (input ?? {}) as Record<string, unknown>;
  const form: BusinessContextForm = { ...EMPTY_BUSINESS_CONTEXT };
  for (const field of BUSINESS_FIELDS) {
    const value = raw[field];
    form[field] = typeof value === "string" ? value.trim() : "";
  }
  form.isConfigured = form.businessName.length > 0;
  return form;
}

export function extractMdField(content: string, label: string): string {
  const prefix = `- **${label}:**`;
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length).trim();
      if (value.startsWith("{{") && value.endsWith("}}")) return "";
      if (value === "Não informado ainda") return "";
      return value;
    }
  }
  return "";
}

function readTextSafe(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}

/** Legacy parser used only when a pre-existing install has markdown but no JSON yet. */
function loadBusinessContextFromMarkdown(dir: string): BusinessContextForm {
  const business = readTextSafe(path.join(dir, "business.md"));
  const audience = readTextSafe(path.join(dir, "audience.md"));
  const offers = readTextSafe(path.join(dir, "offers.md"));

  const businessName = extractMdField(business, "Nome do negócio");
  const hasPlaceholders =
    business.includes("{{") || audience.includes("{{") || offers.includes("{{");
  const isConfigured = !hasPlaceholders && businessName.length > 0;

  const painPoints = [
    extractMdField(audience, "Dor principal 1"),
    extractMdField(audience, "Dor principal 2"),
    extractMdField(audience, "Dor principal 3"),
  ]
    .filter(Boolean)
    .join("; ");

  return {
    isConfigured,
    businessName,
    segment: extractMdField(business, "Segmento / nicho"),
    description: extractMdField(business, "O que faz"),
    differential: extractMdField(business, "Principal diferencial"),
    toneOfVoice: extractMdField(business, "Tom de voz"),
    avoidInCommunication: extractMdField(business, "Palavras ou estilos a evitar"),
    goal90Days: extractMdField(business, "Objetivo principal nos próximos 90 dias"),
    idealCustomer: extractMdField(audience, "Quem é o cliente ideal"),
    location: extractMdField(audience, "Localização / alcance"),
    painPoints,
    mainDesire: extractMdField(audience, "Principal desejo / resultado buscado"),
    mainOfferName: extractMdField(offers, "Nome da oferta"),
    mainOfferPromise: extractMdField(offers, "Promessa central"),
    mainOfferDeliverables: extractMdField(offers, "O que está incluso / entregáveis"),
    mainOfferPrice: extractMdField(offers, "Preço / faixa de investimento"),
    mainOfferGuarantee: extractMdField(offers, "Garantia ou reversão de risco"),
    salesProcess: extractMdField(offers, "Como o cliente compra hoje"),
    objections: extractMdField(audience, "Principais objeções"),
    socialProof: extractMdField(business, "Principais resultados ou números"),
    ctaDefault: extractMdField(offers, "Próximo passo padrão / CTA"),
  };
}

export function loadBusinessContext(): BusinessContextForm {
  const dir = resolveSquadiaContextDir();
  try {
    const raw = fs.readFileSync(dataFile(CONTEXT_JSON_FILE), "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizeBusinessContext(parsed);
  } catch {
    return loadBusinessContextFromMarkdown(dir);
  }
}

function orFallback(val: string): string {
  const s = typeof val === "string" ? val.trim() : "";
  return s || "Não informado ainda";
}

export function renderContextMarkdown(form: BusinessContextForm): {
  businessMd: string;
  audienceMd: string;
  offersMd: string;
} {
  const pains = form.painPoints
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  const businessMd = [
    "# Contexto do Negócio",
    "",
    "## Identidade",
    "",
    `- **Nome do negócio:** ${orFallback(form.businessName)}`,
    `- **Segmento / nicho:** ${orFallback(form.segment)}`,
    `- **O que faz:** ${orFallback(form.description)}`,
    `- **Principal diferencial:** ${orFallback(form.differential)}`,
    "",
    "## Posicionamento e Comunicação",
    "",
    `- **Tom de voz:** ${orFallback(form.toneOfVoice)}`,
    `- **Palavras ou estilos a evitar:** ${orFallback(form.avoidInCommunication)}`,
    `- **Objetivo principal nos próximos 90 dias:** ${orFallback(form.goal90Days)}`,
    "",
    "## Provas e Autoridade",
    "",
    `- **Principais resultados ou números:** ${orFallback(form.socialProof)}`,
    "- **Clientes atendidos ou cases:** Não informado ainda",
    "- **Canais ativos:** Meta Ads, Instagram, WhatsApp",
    "",
  ].join("\n");

  const audienceMd = [
    "# Público-Alvo (Cliente Ideal)",
    "",
    "## Perfil",
    "",
    `- **Quem é o cliente ideal:** ${orFallback(form.idealCustomer)}`,
    `- **Cargo / momento de vida ou porte da empresa:** ${orFallback(form.segment)}`,
    `- **Localização / alcance:** ${orFallback(form.location)}`,
    "",
    "## Dores e Desejos",
    "",
    `- **Dor principal 1:** ${pains[0] ?? "Não informado ainda"}`,
    `- **Dor principal 2:** ${pains[1] ?? "Não informado ainda"}`,
    `- **Dor principal 3:** ${pains[2] ?? "Não informado ainda"}`,
    `- **Principal desejo / resultado buscado:** ${orFallback(form.mainDesire)}`,
    "",
    "## Comportamento de Compra",
    "",
    `- **Como busca solução hoje:** ${orFallback(form.salesProcess)}`,
    `- **Principais objeções:** ${orFallback(form.objections)}`,
    `- **O que faz decidir pela compra:** ${orFallback(form.differential)}`,
    "",
  ].join("\n");

  const offersMd = [
    "# Ofertas, Produtos e Serviços",
    "",
    "## Oferta Principal",
    "",
    `- **Nome da oferta:** ${orFallback(form.mainOfferName)}`,
    `- **Promessa central:** ${orFallback(form.mainOfferPromise)}`,
    `- **O que está incluso / entregáveis:** ${orFallback(form.mainOfferDeliverables)}`,
    "- **Prazo de entrega ou duração:** Não informado ainda",
    `- **Preço / faixa de investimento:** ${orFallback(form.mainOfferPrice)}`,
    "- **Condições de pagamento:** Não informado ainda",
    `- **Garantia ou reversão de risco:** ${orFallback(form.mainOfferGuarantee)}`,
    "",
    "## Outras Ofertas (Opcional)",
    "",
    "- **Oferta de entrada:** Não informado ainda",
    "- **Oferta avançada / upsell:** Não informado ainda",
    "",
    "## Processo Comercial",
    "",
    `- **Como o cliente compra hoje:** ${orFallback(form.salesProcess)}`,
    "- **Próximo passo padrão / CTA:** " + orFallback(form.ctaDefault),
    "",
  ].join("\n");

  return { businessMd, audienceMd, offersMd };
}

export function saveBusinessContext(input: Partial<BusinessContextForm>): BusinessContextForm {
  const dir = resolveSquadiaContextDir();
  fs.mkdirSync(dir, { recursive: true });
  const form = normalizeBusinessContext(input);
  const { businessMd, audienceMd, offersMd } = renderContextMarkdown(form);

  writeFileAtomic(dataFile(CONTEXT_JSON_FILE), JSON.stringify(form, null, 2), 0o600);
  writeFileAtomic(path.join(dir, "business.md"), businessMd, 0o600);
  writeFileAtomic(path.join(dir, "audience.md"), audienceMd, 0o600);
  writeFileAtomic(path.join(dir, "offers.md"), offersMd, 0o600);

  // In single-company installs, keep the legacy context path in sync so
  // already-running agents that read SQUADIA_CONTEXT_DIR see the new context.
  // Multi-company installs never mirror into a shared location.
  const context = currentSquadiaCompanyContext();
  if (context?.singleCompany) {
    const legacyDir = legacyContextDir();
    if (path.resolve(legacyDir) !== path.resolve(dir)) {
      try {
        fs.mkdirSync(legacyDir, { recursive: true });
        writeFileAtomic(path.join(legacyDir, "business.md"), businessMd, 0o600);
        writeFileAtomic(path.join(legacyDir, "audience.md"), audienceMd, 0o600);
        writeFileAtomic(path.join(legacyDir, "offers.md"), offersMd, 0o600);
      } catch {
        // Mirror is best-effort; the company-scoped copy is authoritative.
      }
    }
  }

  return loadBusinessContext();
}

// ---------------------------------------------------------------------------
// Audit log + recent errors (diagnostics)
// ---------------------------------------------------------------------------

export interface RecentError {
  ts: string;
  context: string;
  message: string;
}

// Diagnostics are scoped per company so an error from one workspace never
// appears in another workspace's UI/API. Unscoped/legacy calls keep their
// own bucket.
const recentErrorsByCompany = new Map<string, RecentError[]>();

function recentErrorsBucket(): RecentError[] {
  const key = currentSquadiaCompanyId() ?? "__legacy__";
  let bucket = recentErrorsByCompany.get(key);
  if (!bucket) {
    bucket = [];
    recentErrorsByCompany.set(key, bucket);
  }
  return bucket;
}

export function recordError(context: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const bucket = recentErrorsBucket();
  bucket.push({ ts: new Date().toISOString(), context, message });
  if (bucket.length > MAX_RECENT_ERRORS) bucket.splice(0, bucket.length - MAX_RECENT_ERRORS);
}

export function getRecentErrors(): RecentError[] {
  return [...recentErrorsBucket()];
}

export function appendAudit(action: string, detail: Record<string, unknown> = {}): void {
  const entry: AuditEntry = { ts: new Date().toISOString(), action, detail };
  try {
    const file = dataFile(AUDIT_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      const stat = fs.statSync(file);
      if (stat.size > MAX_AUDIT_BYTES) {
        fs.renameSync(file, `${file}.1`);
      }
    } catch {
      // file does not exist yet
    }
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { encoding: "utf-8", mode: 0o600 });
  } catch (err) {
    recordError("audit", err);
  }
}

export function readRecentAudit(limit = 100): AuditEntry[] {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
  try {
    const raw = fs.readFileSync(dataFile(AUDIT_FILE), "utf-8");
    const lines = raw.split(/\r?\n/).filter(Boolean).slice(-safeLimit);
    const entries: AuditEntry[] = [];
    for (const line of lines) {
      try {
        entries.push(JSON.parse(line) as AuditEntry);
      } catch {
        // skip corrupted line
      }
    }
    return entries.reverse();
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

export function loadLeads(): Lead[] {
  const file=dataFile(LEADS_FILE);
  if(!fs.existsSync(file)) return [];
  const list:unknown=JSON.parse(fs.readFileSync(file,"utf8"));
  if(!Array.isArray(list))throw new Error("Arquivo de contatos inválido.");
  return list as Lead[];
}

export function saveLeads(leads: Lead[]): void {
  writeFileAtomic(dataFile(LEADS_FILE), JSON.stringify(leads, null, 2), 0o600);
}

export function createLead(
  input: {
    attribution?: Lead["attribution"];
    touchpoints?: Lead["touchpoints"];
    name?: string;
    phone?: string;
    email?: string;
    source?: string;
    message?: string;
  },
): Lead {
  const leads = loadLeads();
  const now = new Date().toISOString();
  const lead: Lead = {
    id: newId(),
    name: (input.name ?? "").trim(),
    phone: (input.phone ?? "").trim(),
    email: (input.email ?? "").trim(),
    source: (input.source ?? "manual").trim() || "manual",
    message: (input.message ?? "").trim(),
    attribution: input.attribution,
    ...(input.touchpoints && input.touchpoints.length > 0 ? { touchpoints: input.touchpoints } : {}),
    status: "novo",
    createdAt: now,
    updatedAt: now,
  };
  leads.push(lead);
  saveLeads(leads);
  return lead;
}

export function updateLeadStatus(
  id: string,
  status: LeadStatus,
  saleCents?: number,
  campaignId?: string,
  options: { refundedCents?: number; canceled?: boolean } = {},
): Lead | null {
  const leads = loadLeads();
  const lead = leads.find((item) => item.id === id);
  if (!lead) return null;
  const now = new Date().toISOString();
  if (campaignId !== undefined && campaignId !== (lead.attribution?.campaignId ?? "")) {
    // Preserve remaining attribution fields (ad, creative, variant, UTMs) while
    // recording that the campaign origin was set/corrected manually.
    lead.attribution = { ...(lead.attribution ?? {}), channel: lead.attribution?.channel ?? "manual", campaignId };
  }
  if (status === "qualificado") lead.qualifiedAt ??= now;
  if (status === "ganho" && saleCents !== undefined) {
    const existing = lead.sale && !lead.sale.voidedAt && !lead.sale.canceledAt ? lead.sale : null;
    lead.sale = {
      cents: saleCents,
      at: existing ? existing.at : now,
      ...(existing?.refundedCents ? { refundedCents: Math.min(existing.refundedCents, saleCents), refundedAt: existing.refundedAt } : {}),
    };
  }
  if (lead.sale) {
    if (options.refundedCents !== undefined) {
      const clamped = Math.max(0, Math.min(lead.sale.cents, Math.round(options.refundedCents)));
      if (clamped > 0) {
        lead.sale.refundedCents = clamped;
        lead.sale.refundedAt = now;
      } else {
        delete lead.sale.refundedCents;
        delete lead.sale.refundedAt;
      }
    }
    if (options.canceled === true) {
      lead.sale.canceledAt = now;
    } else if (options.canceled === false) {
      delete lead.sale.canceledAt;
    }
  }
  if (status !== "ganho" && lead.sale && !lead.sale.voidedAt) lead.sale.voidedAt = now;
  if (status === "ganho" && lead.sale?.voidedAt) {
    // Reopening a previously voided sale requires a fresh confirmation via saleCents.
    if (saleCents === undefined) delete lead.sale.voidedAt;
  }
  lead.status = status;
  lead.updatedAt = now;
  saveLeads(leads);
  return lead;
}

// ---------------------------------------------------------------------------
// Scheduled Instagram posts
// ---------------------------------------------------------------------------

export function loadSchedules(): ScheduledPost[] {
  const list = readJsonFile<ScheduledPost[]>(dataFile(SCHEDULES_FILE), []);
  return Array.isArray(list) ? list : [];
}

export function saveSchedules(list: ScheduledPost[]): void {
  writeFileAtomic(dataFile(SCHEDULES_FILE), JSON.stringify(list.slice(-MAX_SCHEDULES), null, 2), 0o600);
}

export function createSchedule(input: {
  imageUrl: string;
  caption: string;
  scheduledAt: string;
  approvalId?: string | null;
}): ScheduledPost {
  const list = loadSchedules();
  const post: ScheduledPost = {
    id: newId(),
    imageUrl: input.imageUrl,
    caption: input.caption,
    scheduledAt: input.scheduledAt,
    status: "pendente",
    createdAt: new Date().toISOString(),
    processedAt: null,
    resultId: null,
    error: null,
    attempts: 0,
    nextAttemptAt: null,
    approvalId: input.approvalId ?? null,
    operationId: null,
  };
  list.push(post);
  saveSchedules(list);
  return post;
}

export function cancelSchedule(id: string): ScheduledPost | null {
  const list = loadSchedules();
  const post = list.find((item) => item.id === id);
  if (!post || (post.status !== "pendente" && post.status !== "erro")) return null;
  post.status = "cancelado";
  post.processedAt = new Date().toISOString();
  saveSchedules(list);
  return post;
}

// ---------------------------------------------------------------------------
// Report snapshots
// ---------------------------------------------------------------------------

export function loadReports(): ReportSnapshot[] {
  const list = readJsonFile<ReportSnapshot[]>(dataFile(REPORTS_FILE), []);
  return Array.isArray(list) ? list : [];
}

export function saveReport(report: ReportSnapshot): void {
  const list = loadReports();
  list.push(report);
  const trimmed = list.slice(-MAX_REPORTS);
  writeFileAtomic(dataFile(REPORTS_FILE), JSON.stringify(trimmed, null, 2), 0o600);
}
