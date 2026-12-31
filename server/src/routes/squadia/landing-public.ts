import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { agents } from "@paperclipai/db";
import type { NextFunction, Request, Response, Router } from "express";
import { issueService } from "../../services/issues.js";
import { SquadiaError, sendError } from "./errors.js";
import { appendAudit, createLead, currentSquadiaCompanyId, runWithSquadiaCompany } from "./storage.js";
import { countLandingLeads, finishLandingLead, reserveLandingLead } from "./landing-lead-store.js";

/**
 * Public routes for locally published Landing Pages.
 *
 * These routes are registered BEFORE the SquadIA session guard because the
 * published site is meant to be opened by visitors (and embedded in an iframe).
 * They only expose files materialized under `<creativeDataDir>/landing-published/<slug>`,
 * accept consent-based leads (honeypot + rate limit) and allowlisted analytics events.
 * No session token, secret or credential is ever returned by these endpoints.
 */

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;
const MAX_LEAD_BYTES = 32 * 1024;
const MAX_EVENT_BYTES = 8 * 1024;
const MAX_EVENTS_FILE_BYTES = 5 * 1024 * 1024;

const EVENT_ALLOWLIST = new Set([
  "page_view",
  "section_view",
  "cta_click",
  "form_start",
  "form_step",
  "form_submit",
  "lead_submit",
  "form_error",
  "whatsapp_click",
  "outbound_click",
  "variant_assigned",
  "ab_variant_assigned",
  "scroll_depth",
  "calculator_use",
  "menu_tab",
  "menu_filter",
  "faq_open",
  "tab_click",
  "video_play",
  "product_rotate",
  "three_ready",
  "three_finish_change",
  "finish_select",
  "checkout_click",
]);

const FORBIDDEN_EVENT_KEYS = /^(email|e-?mail|phone|telefone|whatsapp|name|nome|message|mensagem|cpf|cnpj|password|senha|token|secret)$/i;

function resolveCreativeDataDir(): string {
  const custom = process.env.SQUADIA_CREATIVE_DATA_DIR?.trim();
  if (custom) return path.resolve(custom);
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "com.squadia.desktop", "creative-engine");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "com.squadia.desktop", "creative-engine");
  }
  const xdg = process.env.XDG_DATA_HOME?.trim() ? process.env.XDG_DATA_HOME.trim() : path.join(os.homedir(), ".local", "share");
  return path.join(xdg, "com.squadia.desktop", "creative-engine");
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function publishedDir(slug: string, companyId?: string | null): string {
  if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
  const base = path.join(resolveCreativeDataDir(), "landing-published");
  const root = companyId
    ? path.join(base, /^[0-9a-f-]{8,64}$/i.test(companyId) ? companyId : "_unassigned")
    : base;
  const dir = path.resolve(root, slug);
  if (!dir.startsWith(path.resolve(base) + path.sep)) throw new SquadiaError(400, "Identificador de site inválido.");
  return dir;
}

async function readSiteMetaFromDir(dir: string): Promise<SiteMeta | null> {
  const raw = await readFile(path.join(dir, "site.json"), "utf8").catch(() => null);
  if (!raw) return null;
  try {
    const parsed = asRecord(JSON.parse(raw));
    if (parsed.schema !== "squadia.landing.site.v1") return null;
    return parsed as unknown as SiteMeta;
  } catch {
    return null;
  }
}

/**
 * Finds a published site in the new per-company layout first and falls back to
 * the legacy instance-wide slug directory, verifying that a nested directory
 * matches the company declared in its metadata.
 */
async function findPublishedSite(slug: string): Promise<{ dir: string; meta: SiteMeta } | null> {
  if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
  const base = path.join(resolveCreativeDataDir(), "landing-published");
  const candidates: Array<{ dir: string; companyId: string | null }> = [];
  try {
    for (const entry of await readdir(base, { withFileTypes: true })) {
      if (entry.isDirectory() && /^[0-9a-f-]{8,64}$/i.test(entry.name)) {
        candidates.push({ dir: path.join(base, entry.name, slug), companyId: entry.name });
      }
    }
  } catch {
    // Legacy directory may not exist yet.
  }
  candidates.push({ dir: path.join(base, slug), companyId: null });
  for (const candidate of candidates) {
    const meta = await readSiteMetaFromDir(candidate.dir);
    if (!meta) continue;
    if (candidate.companyId && meta.companyId !== candidate.companyId) continue;
    if (!SLUG_RE.test(meta.slug)) continue;
    return { dir: candidate.dir, meta };
  }
  return null;
}

function contentTypeForStatic(rel: string): string | null {
  const lower = rel.toLowerCase();
  if (lower === "index.html") return "text/html; charset=utf-8";
  if (lower === "styles.css") return "text/css; charset=utf-8";
  if (lower === "app.js" || lower === "assets-data.js") return "application/javascript; charset=utf-8";
  if (!lower.startsWith("assets/")) return null;
  if (/\.(png)$/.test(lower)) return "image/png";
  if (/\.(jpe?g)$/.test(lower)) return "image/jpeg";
  if (/\.(webp)$/.test(lower)) return "image/webp";
  if (/\.(svg)$/.test(lower)) return "image/svg+xml";
  if (/\.(gif)$/.test(lower)) return "image/gif";
  if (/\.(ttf)$/.test(lower)) return "font/ttf";
  if (/\.(otf)$/.test(lower)) return "font/otf";
  if (/\.(woff2?)$/.test(lower)) return "font/woff2".replace("woff2", lower.endsWith(".woff") ? "woff" : "woff2");
  if (/\.(js)$/.test(lower)) return "application/javascript; charset=utf-8";
  if (/\.(json)$/.test(lower)) return "application/json; charset=utf-8";
  if (/\.(txt|md)$/.test(lower)) return "text/plain; charset=utf-8";
  return null;
}

const SITE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'";

// ---------------------------------------------------------------------------
// Rate limiting (in-memory, per site + client IP, fixed window)
// ---------------------------------------------------------------------------

interface WindowCounter { count: number; resetAt: number }
const rateBuckets = new Map<string, WindowCounter>();

function clientIp(req: Request): string {
  const forwarded = asString(req.get("x-forwarded-for")).split(",")[0]?.trim();
  return forwarded || req.socket?.remoteAddress || "unknown";
}

function checkRateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
  existing.count += 1;
  if (existing.count > limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

// ---------------------------------------------------------------------------
// Site metadata + storage
// ---------------------------------------------------------------------------

interface SiteMeta {
  schema?: string;
  slug: string;
  companyId: string;
  projectId: string;
  projectVersion?: number;
  name: string;
  brandName?: string;
  archetype?: string;
  publishedAt?: string;
  sourceHash?: string;
  leadEndpoint?: string;
  eventsEndpoint?: string;
  assignSdr?: boolean;
  forms?: Array<{ id: string; webhookUrl?: string; assignSdr: boolean }>;
  integrations?: Record<string, string>;
}

async function loadSiteMeta(slug: string): Promise<SiteMeta | null> {
  return (await findPublishedSite(slug))?.meta ?? null;
}

function safeCompanySegment(companyId: string): string {
  return /^[0-9a-f-]{8,64}$/i.test(companyId) ? companyId : "_unassigned";
}

/**
 * Rich lead/event files are stored per owning company. The previous global
 * layout is migrated lazily for the site's declared company only, so legacy
 * data is never blindly assigned when a slug history could be ambiguous.
 */
function leadsFileScoped(companyId: string, slug: string): string {
  const dir = path.join(resolveCreativeDataDir(), "companies", safeCompanySegment(companyId), "landing-leads");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, `${slug}.json`);
  const legacy = path.join(resolveCreativeDataDir(), "landing-leads", `${slug}.json`);
  if (!existsSync(target) && existsSync(legacy)) {
    try {
      copyFileSync(legacy, target);
      if (existsSync(legacy + ".sqlite")) copyFileSync(legacy + ".sqlite", target + ".sqlite");
    } catch { /* lazy copy is best-effort */ }
  }
  return target;
}

function eventsFileScoped(companyId: string, slug: string): string {
  const dir = path.join(resolveCreativeDataDir(), "companies", safeCompanySegment(companyId), "landing-events");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, `${slug}.jsonl`);
  const legacy = path.join(resolveCreativeDataDir(), "landing-events", `${slug}.jsonl`);
  if (!existsSync(target) && existsSync(legacy)) {
    try {
      copyFileSync(legacy, target);
    } catch { /* lazy copy is best-effort */ }
  }
  return target;
}

// ---------------------------------------------------------------------------
// Webhook forwarding (outbound, short timeout, no redirects, metadata blocked)
// ---------------------------------------------------------------------------

function isBlockedForwardHost(hostnameRaw: string): boolean {
  const host = hostnameRaw.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "metadata.google.internal" || host === "metadata" || host === "instance-data") return true;
  if (host === "169.254.169.254" || host === "100.100.100.200" || host === "fd00:ec2::254") return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^fe80:/.test(host)) return true;
  return false;
}

function validateForwardUrl(value: string): { url: string | null; reason?: string } {
  const raw = value.trim();
  if (!raw) return { url: null, reason: "empty" };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, reason: "invalid_url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { url: null, reason: "protocol_not_allowed" };
  if (isBlockedForwardHost(parsed.hostname)) return { url: null, reason: "host_blocked" };
  if (parsed.username || parsed.password) return { url: null, reason: "credentials_in_url" };
  return { url: parsed.toString() };
}

async function forwardJson(url: string, payload: Record<string, unknown>, headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number | null; error?: string }> {
  const checked = validateForwardUrl(url);
  if (!checked.url) return { ok: false, status: null, error: checked.reason ?? "invalid_url" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(checked.url, {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "User-Agent": "SquadIA-Landing/1.0", "X-Squadia-Event": asString(headers["X-Squadia-Event"]) || "landing.event", ...headers },
      body: JSON.stringify(payload),
    });
    // Body intentionally not read or logged (could contain sensitive data).
    try { await response.body?.cancel(); } catch { /* ignore */ }
    return { ok: response.status >= 200 && response.status < 300, status: response.status };
  } catch (err) {
    const aborted = (err as { name?: string })?.name === "AbortError";
    return { ok: false, status: null, error: aborted ? "timeout" : "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

function sanitizeFieldValue(value: unknown): string | number | boolean | null {
  if (typeof value === "string") return value.trim().slice(0, 2000);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value;
  return null;
}

function pickField(fields: Record<string, unknown>, candidates: string[]): string {
  for (const key of candidates) {
    const value = fields[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value) && value.length > 0) return value.map(String).join(", ").slice(0, 500);
  }
  const lowerMap = new Map(Object.keys(fields).map((k) => [k.toLowerCase(), k]));
  for (const key of candidates) {
    const actual = lowerMap.get(key.toLowerCase());
    if (actual) {
      const value = fields[actual];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return "";
}

async function findSdrAgent(db: Db, companyId: string): Promise<{ id: string; name: string } | null> {
  const rows = await db
    .select({ id: agents.id, name: agents.name, role: agents.role, title: agents.title })
    .from(agents)
    .where(eq(agents.companyId, companyId))
    .catch(() => [] as Array<{ id: string; name: string; role: string; title: string | null }>);
  const match = rows.find((row) => /sdr|sales|comercial|vendas|closer|inside sales/i.test(`${row.role ?? ""} ${row.title ?? ""} ${row.name ?? ""}`));
  return match ? { id: match.id, name: match.name } : null;
}

function resolveFormRoute(meta: Pick<SiteMeta, "forms" | "assignSdr">, id: string | null) {
  if (!meta.forms) return { assignSdr: meta.assignSdr !== false, webhookUrl: undefined };
  const form = meta.forms.find((entry) => entry.id === id);
  if (!form) throw new SquadiaError(400, "Formulário inválido para esta publicação.");
  return form;
}

async function handleLead(req: Request, res: Response, db?: Db): Promise<void> {
  const slug = String(req.params.slug ?? "");
  if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
  const meta = await loadSiteMeta(slug);
  if (!meta) throw new SquadiaError(404, "Site publicado não encontrado.");
  const ip = clientIp(req);
  const limit = checkRateLimit(`lead:${slug}:${ip}`, 8, 60_000);
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(limit.retryAfterSeconds));
    throw new SquadiaError(429, "Muitos envios em pouco tempo. Aguarde antes de tentar novamente.");
  }
  const rawBody = asRecord(req.body);
  const bodySize = Buffer.byteLength(JSON.stringify(rawBody), "utf8");
  if (bodySize > MAX_LEAD_BYTES) throw new SquadiaError(413, "Envio de lead excede o limite permitido.");

  // Honeypot: silently accept & discard bot submissions (no lead stored, no side effects).
  const honeypot = asString(rawBody._gotcha) || asString(rawBody.website) || asString(rawBody.hp);
  if (honeypot) {
    res.status(200).json({ ok: true, id: null, discarded: true });
    return;
  }

  if (rawBody.consent !== true && asString(rawBody.consent).toLowerCase() !== "true") {
    throw new SquadiaError(400, "Consentimento explícito é obrigatório para enviar o formulário (LGPD).");
  }

  const fields: Record<string, string | number | boolean | null> = {};
  const rawFields = asRecord(rawBody.fields);
  const mergeSource = Object.keys(rawFields).length > 0 ? rawFields : rawBody;
  let storedFieldCount = 0;
  for (const [key, value] of Object.entries(mergeSource)) {
    if (["submissionId", "consent", "utm", "attribution", "variant", "siteId", "formId", "pageUrl", "referrer", "formStartedAt", "abTestId", "_gotcha", "website", "hp"].includes(key)) continue;
    const cleanKey = key.replace(/[^\w.-]/g, "").slice(0, 60);
    if (!cleanKey) continue;
    const cleanValue = sanitizeFieldValue(value);
    if (cleanValue === null || cleanValue === "") continue;
    if (!(cleanKey in fields)) storedFieldCount += 1;
    fields[cleanKey] = cleanValue;
    if (storedFieldCount > 60) break;
  }

  const name = pickField(fields, ["name", "nome", "fullName", "nomeCompleto", "first_name", "contact_name"]).slice(0, 160);
  const email = pickField(fields, ["email", "e-mail", "emailAddress"]).toLowerCase().slice(0, 180);
  const phone = pickField(fields, ["phone", "telefone", "whatsapp", "tel", "celular", "mobile"]).slice(0, 60);
  const company = pickField(fields, ["company", "empresa", "organization", "negocio", "restaurant", "clinica"]).slice(0, 160);
  const message = pickField(fields, ["message", "mensagem", "notes", "observacoes", "observacoes", "comments", "duvida", "descricao"]).slice(0, 1000);
  if (!name && !email && !phone) throw new SquadiaError(400, "Informe ao menos nome, e-mail ou telefone para contato.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new SquadiaError(400, "E-mail inválido.");
  if (phone && !/^[+\d][\d\s().-]{5,30}$/.test(phone)) throw new SquadiaError(400, "Telefone inválido.");

  const utmRaw = asRecord(rawBody.utm ?? rawBody.attribution);
  const utm: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "referrer", "landing_path", "first_touch", "last_touch"]) {
    if (typeof utmRaw[key] === "string") {
      const value = asString(utmRaw[key]).slice(0, 300);
      if (value) utm[key] = value;
    }
  }
  const variant = asString(rawBody.variant).slice(0, 40) || null;
  const formId = asString(rawBody.formId).slice(0, 80) || null;
  const route = resolveFormRoute(meta, formId);
  const requestId = asString(rawBody.submissionId);
  if (requestId && !/^[a-f0-9-]{36}$/i.test(requestId)) throw new SquadiaError(400, "Identificador de envio inválido.");
  const leadId = "lead_" + createHash("sha256").update(JSON.stringify([slug, formId, requestId || randomUUID()])).digest("hex").slice(0, 32);
  const createdAt = new Date().toISOString();

  const record: Record<string, unknown> = {
    id: leadId,
    siteSlug: slug,
    companyId: meta.companyId,
    projectId: meta.projectId,
    projectVersion: meta.projectVersion ?? null,
    siteName: meta.name,
    formId,
    variant,
    name,
    email,
    phone,
    company,
    message,
    fields,
    utm,
    consent: true,
    consentAt: createdAt,
    privacyAccepted: true,
    status: "novo",
    createdAt,
    webhooks: [] as Array<{ target: string; ok: boolean; status: number | null; error?: string }>,
    sdr: null as Record<string, unknown> | null,
    crmLeadId: null as string | null,
  };

  const file = leadsFileScoped(meta.companyId, slug);
  if (!reserveLandingLead(file, record)) {
    res.status(200).json({ ok: true, id: leadId, duplicate: true });
    return;
  }

  // 1) SquadIA CRM inbox, scoped to the owning company.
  let crmLeadId: string | null = null;
  const companyId = asString(meta.companyId);
  if (companyId) {
    try {
      const summaryParts = [
        message,
        utm.utm_source ? `origem: ${utm.utm_source}${utm.utm_medium ? `/${utm.utm_medium}` : ""}` : "",
        utm.utm_campaign ? `campanha: ${utm.utm_campaign}` : "",
        variant ? `variante A/B: ${variant}` : "",
      ].filter(Boolean);
      crmLeadId = runWithSquadiaCompany(companyId, () => {
        const crmLead = createLead({
          name,
          email,
          phone,
          attribution: {
            channel: utm.utm_source, page: slug, campaignId: utm.utm_campaign,
            adSetId: utm.utm_term, adId: utm.utm_content, creativeId: utm.utm_content,
            variant: variant ?? undefined,
            projectId: meta.projectId,
            siteSlug: slug,
            utmSource: utm.utm_source,
            utmMedium: utm.utm_medium,
            utmCampaign: utm.utm_campaign,
            utmContent: utm.utm_content,
            utmTerm: utm.utm_term,
            gclid: utm.gclid,
            fbclid: utm.fbclid,
          },
          source: `landing:${slug}`,
          message: summaryParts.join(" · ").slice(0, 1000),
        });
        appendAudit("landing.lead", { id: leadId, siteSlug: slug, source: `landing:${slug}`, crmLeadId: crmLead.id });
        return crmLead.id;
      });
      record.crmLeadId = crmLeadId;
    } catch {
      // CRM inbox write failure must not lose the lead: it is still stored in the rich lead log.
    }
  }

  // 2) Webhook / CRM / CDP forwarding (from site metadata configured on the landing doc)
  const integrations = asRecord(meta.integrations);
  const targets: Array<{ label: string; url: string }> = [];
  if (route.webhookUrl) targets.push({ label: "form", url: route.webhookUrl });
  for (const [label, key] of [["webhook", "webhookUrl"], ["crm", "crmWebhookUrl"], ["cdp", "cdpWebhookUrl"]] as const) {
    const url = asString(integrations[key]);
    if (url && !targets.some((target) => target.url === url)) targets.push({ label, url });
  }
  const webhookPayload = {
    event: "landing.lead",
    site: { slug, name: meta.name, archetype: meta.archetype ?? null, projectId: meta.projectId, version: meta.projectVersion ?? null },
    lead: record,
  };
  const deliveries: Array<{ target: string; ok: boolean; status: number | null; error?: string }> = [];
  for (const target of targets) {
    const result = await forwardJson(target.url, webhookPayload, { "X-Squadia-Event": "landing.lead" });
    deliveries.push({ target: target.label, ok: result.ok, status: result.status, ...(result.error ? { error: result.error } : {}) });
  }
  record.webhooks = deliveries;

  // 3) SDR distribution: create an issue assigned to the company's SDR/sales agent (when available).
  if (db && route.assignSdr) {
    try {
      const sdr = await findSdrAgent(db, meta.companyId);
      if (sdr) {
        const contactLines = [
          name ? `- **Nome:** ${name}` : "",
          email ? `- **E-mail:** ${email}` : "",
          phone ? `- **Telefone/WhatsApp:** ${phone}` : "",
          company ? `- **Empresa:** ${company}` : "",
          message ? `- **Mensagem:** ${message}` : "",
          formId ? `- **Formulário:** ${formId}` : "",
          variant ? `- **Variante A/B:** ${variant}` : "",
        ].filter(Boolean);
        const utmLines = Object.entries(utm).map(([k, v]) => `- **${k}:** ${v}`);
        const description = [
          `Novo lead recebido pela landing page publicada **${meta.name}** (${slug}).`,
          "",
          "## Contato",
          ...contactLines,
          "",
          "## Origem e atribuição",
          ...(utmLines.length > 0 ? utmLines : ["- Sem UTMs registradas"]),
          "",
          `Lead interno: ${crmLeadId ?? leadId}. Site: ${slug} · versão ${meta.projectVersion ?? "?"}.`,
          "",
          "Ação sugerida: entrar em contato com o lead, qualificar a oportunidade e atualizar o status no CRM.",
        ].join("\n");
        const issue = await issueService(db).create(meta.companyId, {
          title: `Novo lead — ${name || email || phone} · ${meta.name}`.slice(0, 140),
          description,
          assigneeAgentId: sdr.id,
          priority: "medium",
          status: "todo",
        } as never);
        const created = asRecord(asRecord(issue).issue ?? issue);
        record.sdr = { distributed: true, agentId: sdr.id, agentName: sdr.name, issueId: created.id ?? null, issueIdentifier: created.identifier ?? null };
      } else {
        record.sdr = { distributed: false, reason: "no_sdr_agent" };
      }
    } catch (err) {
      record.sdr = { distributed: false, reason: "issue_create_failed", message: err instanceof Error ? err.message.slice(0, 160) : "erro" };
    }
  } else {
    record.sdr = { distributed: false, reason: route.assignSdr ? "no_db" : "disabled" };
  }

  finishLandingLead(file, record);
  res.status(201).json({
    ok: true,
    id: leadId,
    siteSlug: slug,
    receivedAt: createdAt,
    crmLeadId,
    sdr: record.sdr,
    webhooks: deliveries.map((d) => ({ target: d.target, ok: d.ok, status: d.status })),
  });
}

// ---------------------------------------------------------------------------
// Events (allowlisted, no PII)
// ---------------------------------------------------------------------------

function sanitizeEventProps(value: unknown, depth = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 2) return out;
  let count = 0;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_EVENT_KEYS.test(key.trim())) continue;
    const cleanKey = key.replace(/[^\w.:-]/g, "").slice(0, 50);
    if (!cleanKey) continue;
    if (typeof raw === "string") out[cleanKey] = raw.slice(0, 200);
    else if (typeof raw === "number" && Number.isFinite(raw)) out[cleanKey] = raw;
    else if (typeof raw === "boolean") out[cleanKey] = raw;
    else if (raw && typeof raw === "object" && depth < 2 && !Array.isArray(raw)) out[cleanKey] = sanitizeEventProps(raw, depth + 1);
    count += 1;
    if (count > 30) break;
  }
  return out;
}

async function handleEvent(req: Request, res: Response): Promise<void> {
  const slug = String(req.params.slug ?? "");
  if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
  const meta = await loadSiteMeta(slug);
  if (!meta) throw new SquadiaError(404, "Site publicado não encontrado.");
  const ip = clientIp(req);
  const limit = checkRateLimit(`event:${slug}:${ip}`, 120, 60_000);
  if (!limit.allowed) throw new SquadiaError(429, "Muitos eventos em pouco tempo.");
  const rawBody = asRecord(req.body);
  if (Buffer.byteLength(JSON.stringify(rawBody), "utf8") > MAX_EVENT_BYTES) throw new SquadiaError(413, "Evento excede o limite permitido.");
  const eventName = asString(rawBody.event || rawBody.name).toLowerCase().slice(0, 60);
  if (!eventName || !EVENT_ALLOWLIST.has(eventName)) throw new SquadiaError(400, "Evento não permitido.");
  const props = sanitizeEventProps(rawBody.props ?? rawBody.properties);
  const variant = asString(rawBody.variant).slice(0, 40) || null;
  const abTestId = asString(rawBody.abTestId || rawBody.testId).slice(0, 60) || null;
  const pathValue = asString(rawBody.path || rawBody.page).slice(0, 200);
  const utm = sanitizeEventProps(rawBody.utm ?? rawBody.attribution);
  const record = {
    ts: new Date().toISOString(),
    site: slug,
    event: eventName,
    variant,
    abTestId,
    path: pathValue,
    props,
    utm,
    sessionId: asString(rawBody.sessionId).slice(0, 64) || null,
  };
  const file = eventsFileScoped(meta.companyId, slug);
  await mkdir(path.dirname(file), { recursive: true });
  const info = await stat(file).catch(() => null);
  if (info && info.size > MAX_EVENTS_FILE_BYTES) {
    // Rotate events file (keep previous as .1, bounded).
    const previous = await readFile(file, "utf8").catch(() => "");
    const lines = previous.split(/\r?\n/).filter(Boolean);
    const kept = `${lines.slice(-Math.floor(lines.length / 2)).join("\n")}\n`;
    await writeFile(file, kept, { encoding: "utf8", mode: 0o600 });
  }
  await appendFile(file, `${JSON.stringify(record)}\n`, { encoding: "utf8", mode: 0o600 });
  const analyticsUrl = asString(asRecord(meta.integrations).analyticsWebhookUrl);
  let forwarded: { ok: boolean; status: number | null } | null = null;
  if (analyticsUrl) {
    const result = await forwardJson(analyticsUrl, { ...record, event: "landing.event", site: { slug, name: meta.name } }, { "X-Squadia-Event": "landing.event" });
    forwarded = { ok: result.ok, status: result.status };
  }
  res.status(202).json({ ok: true, accepted: eventName, ...(forwarded ? { forwarded } : {}) });
}

// ---------------------------------------------------------------------------
// Public static site + endpoints
// ---------------------------------------------------------------------------

export function registerLandingPublicRoutes(router: Router, db?: Db): void {
  // GET /creative/landing/sites/:slug and /:slug/<file>
  router.get(/^\/creative\/landing\/sites\/([a-z0-9][a-z0-9-]{1,80})(?:\/(.*))?$/i, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = req.params as unknown as Record<string, string>;
      const slug = String(params["0"] ?? "").toLowerCase();
      if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
      let rel = params["1"] ?? "";
      try { rel = decodeURIComponent(rel); } catch { /* keep raw */ }
      // `/summary` belongs to the protected Studio route registered after the
      // session guard, never to the public static file handler.
      if (rel === "summary") {
        next();
        return;
      }
      // Directory URL without trailing slash: redirect so relative assets resolve.
      const rawUrl = req.originalUrl.split("?")[0] ?? "";
      if (!rel && !rawUrl.endsWith("/")) {
        res.redirect(302, `/api/squadia/creative/landing/sites/${slug}/${req.originalUrl.includes("?") ? `?${req.originalUrl.split("?")[1]}` : ""}`);
        return;
      }
      rel = rel.replace(/^\/+/, "") || "index.html";
      if (rel.includes("..") || rel.includes("\0") || rel.includes("\\")) throw new SquadiaError(400, "Caminho inválido.");
      const contentType = contentTypeForStatic(rel);
      if (!contentType) throw new SquadiaError(404, "Arquivo não encontrado no site publicado.");
      const published = await findPublishedSite(slug);
      if (!published) throw new SquadiaError(404, "Site publicado não encontrado.");
      const dir = published.dir;
      const filePath = path.resolve(dir, rel);
      if (!filePath.startsWith(dir + path.sep)) throw new SquadiaError(400, "Caminho inválido.");
      const info = await stat(filePath).catch(() => null);
      if (!info?.isFile()) throw new SquadiaError(404, "Arquivo não encontrado no site publicado.");
      res.setHeader("Content-Security-Policy", SITE_CSP);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
      res.setHeader("Cache-Control", rel === "index.html" ? "no-cache" : "public, max-age=60");
      res.setHeader("Content-Type", contentType);
      if (req.method === "HEAD") { res.status(200).end(); return; }
      await new Promise<void>((resolve, reject) => {
        res.sendFile(filePath, { dotfiles: "allow" }, (err) => (err ? reject(err) : resolve()));
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/creative/landing/sites/:slug/leads", async (req: Request, res: Response) => {
    try {
      await handleLead(req, res, db);
    } catch (err) {
      if (!res.headersSent) sendError(res, err);
    }
  });

  router.post("/creative/landing/sites/:slug/events", async (req: Request, res: Response) => {
    try {
      await handleEvent(req, res);
    } catch (err) {
      if (!res.headersSent) sendError(res, err);
    }
  });

}


/**
 * Protected summary endpoint. Must be registered after the SquadIA session
 * guard and company context middleware so counts/owner metadata cannot be read
 * anonymously or across companies.
 */
export function registerLandingSummaryRoutes(router: Router): void {
  router.get("/creative/landing/sites/:slug/summary", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug ?? "").toLowerCase();
      if (!SLUG_RE.test(slug)) throw new SquadiaError(400, "Identificador de site inválido.");
      const meta = await loadSiteMeta(slug);
      if (!meta) throw new SquadiaError(404, "Site publicado não encontrado.");
      const scopedCompanyId = currentSquadiaCompanyId();
      if (scopedCompanyId && meta.companyId !== scopedCompanyId) {
        throw new SquadiaError(404, "Site publicado não encontrado.");
      }
      const leadCount = countLandingLeads(leadsFileScoped(meta.companyId, slug));
      const eventsRaw = await readFile(eventsFileScoped(meta.companyId, slug), "utf8").catch(() => "");
      const eventLines = eventsRaw.split(/\r?\n/).filter(Boolean);
      const eventCounts: Record<string, number> = {};
      for (const line of eventLines) {
        try {
          const parsed = asRecord(JSON.parse(line));
          const name = asString(parsed.event);
          if (name) eventCounts[name] = (eventCounts[name] ?? 0) + 1;
        } catch { /* skip */ }
      }
      res.json({
        site: { slug: meta.slug, name: meta.name, companyId: meta.companyId, projectId: meta.projectId, projectVersion: meta.projectVersion ?? null, publishedAt: meta.publishedAt ?? null, sourceHash: meta.sourceHash ?? null, url: `/api/squadia/creative/landing/sites/${slug}/` },
        leads: leadCount,
        events: { total: eventLines.length, counts: eventCounts },
      });
    } catch (err) {
      sendError(res, err);
    }
  });
}

// Expose helpers for tests (read-only helpers, no route side effects).
export const __landingPublicTestHelpers = {
  resolveFormRoute,
  validateForwardUrl,
  EVENT_ALLOWLIST,
  FORBIDDEN_EVENT_KEYS,
  sanitizeEventProps,
  contentTypeForStatic,
};
