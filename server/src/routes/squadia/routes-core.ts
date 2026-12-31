import { executive } from "./monitor.js";
import {fetchPerformance} from "./media-plan.js";
import { spawn } from "node:child_process";
import type { Request, Response, Router } from "express";
import { desc, eq } from "drizzle-orm";
import { heartbeatRuns, type Db } from "@paperclipai/db";
import { SquadiaError, asSquadiaError, requireHttpUrl, sendError } from "./errors.js";
import {
  fetchGa4Summary,
  fetchMetaInsights,
  isGa4Configured,
  isMetaConfigured,
  maskConfig,
  summarizeStatus,
  testProvider,
} from "./providers.js";
import { timingSafeEquals } from "./routes-oauth.js";
import { pluginAppGalleryKey, syncStackPluginConnections } from "./plugin-sync.js";
import {
  crmValuesSchema,
  ga4ValuesSchema,
  googleAdsValuesSchema,
  integrationPayloadSchema,
  leadInputSchema,
  leadStatusSchema,
  metaValuesSchema,
  oauthGoogleValuesSchema,
  openUrlSchema,
  oauthMetaValuesSchema,
  parseBody,
  parseBusinessContext,
  providerTestSchema,
  reportGenerateSchema,
  whatsappValuesSchema,
} from "./schemas.js";
import {
  appendAudit,
  createLead,
  getOrCreateLeadKey,
  getRecentErrors,
  isEncryptionEnabled,
  loadBusinessContext,
  loadIntegrations,
  loadLeads,
  loadReports,
  loadSchedules,
  currentSquadiaCompanyId,
  findCompanyIdByLeadKey,
  newId,
  readRecentAudit,
  recordError,
  resolveSquadiaContextDir,
  resolveSquadiaBaseDataDir,
  resolveSquadiaDataDir,
  runWithSquadiaCompany,
  saveBusinessContext,
  saveIntegrations,
  saveReport,
  updateLeadStatus,
  updatePlain,
  updateSecret,
} from "./storage.js";
import type { IntegrationsConfig, ReportSnapshot } from "./types.js";

function applyGoogleValues(
  target: { accessToken: string; refreshToken: string; tokenExpiresAt: number },
  values: { accessToken?: string; refreshToken?: string },
): void {
  const accessToken = typeof values.accessToken === "string" ? values.accessToken.trim() : "";
  if (accessToken) {
    target.accessToken = accessToken;
    target.tokenExpiresAt = 0;
  }
  const refreshToken = typeof values.refreshToken === "string" ? values.refreshToken.trim() : "";
  if (refreshToken) target.refreshToken = refreshToken;
}

function applyIntegrationUpdate(
  cfg: IntegrationsConfig,
  provider: string,
  rawValues: Record<string, unknown>,
): void {
  if (provider === "meta") {
    const v = parseBody(metaValuesSchema, rawValues);
    const token = typeof v.accessToken === "string" ? v.accessToken.trim() : "";
    if (token) {
      cfg.meta.accessToken = token;
      cfg.meta.tokenExpiresAt = 0;
    }
    if (typeof v.adAccountId === "string") {
      const trimmed = v.adAccountId.trim();
      cfg.meta.adAccountId = trimmed ? normalizeAdAccount(trimmed) : "";
    }
    cfg.meta.pageId = updatePlain(cfg.meta.pageId, v.pageId);
    cfg.meta.pixelId = updatePlain(cfg.meta.pixelId, v.pixelId);
    cfg.meta.instagramAccountId = updatePlain(cfg.meta.instagramAccountId, v.instagramAccountId);
    return;
  }
  if (provider === "whatsapp") {
    const v = parseBody(whatsappValuesSchema, rawValues);
    if (v.provider === "evolution" || v.provider === "cloud_api") {
      cfg.whatsapp.provider = v.provider;
    }
    cfg.whatsapp.accessToken = updateSecret(cfg.whatsapp.accessToken, v.accessToken);
    cfg.whatsapp.phoneNumberId = updatePlain(cfg.whatsapp.phoneNumberId, v.phoneNumberId);
    cfg.whatsapp.wabaId = updatePlain(cfg.whatsapp.wabaId, v.wabaId);
    const evolutionUrl = requireHttpUrl(v.evolutionUrl, "a URL da Evolution API", false);
    cfg.whatsapp.evolutionUrl = updatePlain(cfg.whatsapp.evolutionUrl, evolutionUrl);
    cfg.whatsapp.evolutionApiKey = updateSecret(cfg.whatsapp.evolutionApiKey, v.evolutionApiKey);
    cfg.whatsapp.evolutionInstance = updatePlain(cfg.whatsapp.evolutionInstance, v.evolutionInstance);
    return;
  }
  if (provider === "google_ads") {
    const v = parseBody(googleAdsValuesSchema, rawValues);
    cfg.googleAds.customerId = updatePlain(cfg.googleAds.customerId, v.customerId);
    cfg.googleAds.developerToken = updateSecret(cfg.googleAds.developerToken, v.developerToken);
    cfg.googleAds.loginCustomerId = updatePlain(cfg.googleAds.loginCustomerId, v.loginCustomerId);
    applyGoogleValues(cfg.googleAds, v);
    return;
  }
  if (provider === "ga4") {
    const v = parseBody(ga4ValuesSchema, rawValues);
    cfg.ga4.propertyId = updatePlain(cfg.ga4.propertyId, v.propertyId);
    cfg.ga4.measurementId = updatePlain(cfg.ga4.measurementId, v.measurementId);
    applyGoogleValues(cfg.ga4, v);
    return;
  }
  if (provider === "crm") {
    const v = parseBody(crmValuesSchema, rawValues);
    if (v.provider === "webhook" || v.provider === "hubspot" || v.provider === "rdstation") {
      cfg.crm.provider = v.provider;
    }
    cfg.crm.apiKey = updateSecret(cfg.crm.apiKey, v.apiKey);
    const webhookUrl = requireHttpUrl(v.webhookUrl, "a URL do Webhook", false);
    cfg.crm.webhookUrl = updatePlain(cfg.crm.webhookUrl, webhookUrl);
    return;
  }
  if (provider === "oauth_google") {
    const v = parseBody(oauthGoogleValuesSchema, rawValues);
    cfg.oauth.googleClientId = updatePlain(cfg.oauth.googleClientId, v.clientId);
    cfg.oauth.googleClientSecret = updateSecret(cfg.oauth.googleClientSecret, v.clientSecret);
    return;
  }
  if (provider === "oauth_meta") {
    const v = parseBody(oauthMetaValuesSchema, rawValues);
    cfg.oauth.metaAppId = updatePlain(cfg.oauth.metaAppId, v.appId);
    cfg.oauth.metaAppSecret = updateSecret(cfg.oauth.metaAppSecret, v.appSecret);
    return;
  }
  throw new SquadiaError(400, `Provedor desconhecido: ${provider}`);
}

function normalizeAdAccount(raw: string): string {
  if (raw.startsWith("act_")) return raw;
  const digits = raw.replace(/\D+/g, "");
  return digits ? `act_${digits}` : raw;
}

function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0),
  );
}

interface CompanyRunSummary {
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
}

async function summarizeCompanyRuns(db: Db, companyId: string): Promise<CompanyRunSummary | null> {
  try {
    const rows = await db
      .select({
        status: heartbeatRuns.status,
        startedAt: heartbeatRuns.startedAt,
        finishedAt: heartbeatRuns.finishedAt,
      })
      .from(heartbeatRuns)
      .where(eq(heartbeatRuns.companyId, companyId))
      .orderBy(desc(heartbeatRuns.startedAt))
      .limit(200);
    const summary: CompanyRunSummary = {
      total: rows.length,
      succeeded: 0,
      failed: 0,
      interrupted: 0,
      timedOut: 0,
      cancelled: 0,
      active: 0,
      failureRate: null,
      avgDurationSeconds: null,
      latestRunAt: null,
    };
    let durationSamples = 0;
    let durationSeconds = 0;
    for (const row of rows) {
      const started = row.startedAt ? new Date(row.startedAt).getTime() : null;
      if (started && Number.isFinite(started) && !summary.latestRunAt) {
        summary.latestRunAt = new Date(started).toISOString();
      }
      switch (row.status) {
        case "succeeded": summary.succeeded += 1; break;
        case "failed": summary.failed += 1; break;
        case "interrupted": summary.interrupted += 1; break;
        case "timed_out": summary.timedOut += 1; break;
        case "cancelled": summary.cancelled += 1; break;
        case "running":
        case "queued":
        case "scheduled_retry": summary.active += 1; break;
        default: break;
      }
      if (started && row.finishedAt) {
        const finished = new Date(row.finishedAt).getTime();
        if (Number.isFinite(finished) && finished >= started) {
          durationSeconds += (finished - started) / 1000;
          durationSamples += 1;
        }
      }
    }
    const terminal = summary.succeeded + summary.failed + summary.interrupted + summary.timedOut + summary.cancelled;
    const unsuccessful = summary.failed + summary.interrupted + summary.timedOut;
    summary.failureRate = terminal > 0 ? unsuccessful / terminal : null;
    summary.avgDurationSeconds = durationSamples > 0 ? Math.round(durationSeconds / durationSamples) : null;
    return summary;
  } catch {
    // Diagnostics must stay available even if a partial schema/host cannot query runs.
    return null;
  }
}

export function registerCoreRoutes(
  router: Router,
  options: { allowLegacyWebhook?: boolean; db?: Db } = {},
): void {
  router.get("/state", (_req: Request, res: Response) => {
    try {
      const cfg = loadIntegrations();
      getOrCreateLeadKey(cfg);
      const businessContext = loadBusinessContext();
      res.json({
        businessContext,
        integrationsStatus: summarizeStatus(cfg),
        maskedConfig: maskConfig(cfg),
        wizardCompleted: businessContext.isConfigured,
      });
    } catch (err) {
      recordError("state", err);
      sendError(res, err);
    }
  });

  router.post("/context", (req: Request, res: Response) => {
    try {
      const form = parseBusinessContext(req.body);
      const businessContext = saveBusinessContext(form);
      appendAudit("context.save", { businessName: businessContext.businessName });
      res.json({ businessContext, wizardCompleted: businessContext.isConfigured });
    } catch (err) {
      recordError("context", err);
      sendError(res, err);
    }
  });

  router.post("/integrations", async (req: Request, res: Response) => {
    try {
      const payload = parseBody(integrationPayloadSchema, req.body);
      const cfg = loadIntegrations();
      applyIntegrationUpdate(cfg, payload.provider, payload.values ?? {});
      saveIntegrations(cfg);
      appendAudit("integrations.save", { provider: payload.provider });
      if (payload.provider === "meta" || payload.provider === "whatsapp") {
        // Keep the Paperclip plugin connections (Meta Ads/Instagram/WhatsApp) in
        // sync with what the Wizard/Connections tab just saved.
        try {
          await syncStackPluginConnections({ force: true, companyId: currentSquadiaCompanyId() });
        } catch (err) {
          recordError("plugin-sync", err);
        }
      }
      res.json({
        integrationsStatus: summarizeStatus(cfg),
        maskedConfig: maskConfig(cfg),
      });
    } catch (err) {
      recordError("integrations.save", err);
      sendError(res, err);
    }
  });

  router.post("/plugin/sync", async (req: Request, res: Response) => {
    try {
      const force = Boolean((req.body ?? {}).force);
      const result = await syncStackPluginConnections({ force, companyId: currentSquadiaCompanyId() });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/plugin/apps", (_req: Request, res: Response) => {
    res.json({
      pluginKey: "squadia.meta-stack",
      apps: [
        { slug: "meta-ads", galleryKey: pluginAppGalleryKey("meta-ads") },
        { slug: "instagram", galleryKey: pluginAppGalleryKey("instagram") },
        { slug: "whatsapp", galleryKey: pluginAppGalleryKey("whatsapp") },
      ],
    });
  });

  router.post("/integrations/test", async (req: Request, res: Response) => {
    try {
      const { provider } = parseBody(providerTestSchema, req.body);
      const result = await testProvider(provider);
      appendAudit("integrations.test", { provider, ok: true });
      res.json(result);
    } catch (err) {
      const error = asSquadiaError(err, 400);
      recordError(`integrations.test`, error);
      appendAudit("integrations.test", { provider: String((req.body ?? {}).provider ?? ""), ok: false });
      sendError(res, error, 400);
    }
  });

  router.get("/diagnostics", async (_req: Request, res: Response) => {
    try {
      const cfg = loadIntegrations();
      const companyId = currentSquadiaCompanyId();
      const runs = options.db && companyId
        ? await summarizeCompanyRuns(options.db, companyId)
        : null;
      res.json({
        app: {
          version: process.env.SQUADIA_APP_VERSION?.trim() || "1.0.0",
          node: process.version,
          platform: process.platform,
          pid: process.pid,
          uptimeSeconds: Math.round(process.uptime()),
          dataDir: resolveSquadiaDataDir(),
          contextDir: resolveSquadiaContextDir(),
          encryptionEnabled: isEncryptionEnabled(),
          envSyncEnabled: process.env.SQUADIA_SYNC_ENV === "1",
        },
        integrations: summarizeStatus(cfg),
        counts: {
          leads: loadLeads().length,
          schedules: loadSchedules().length,
          reports: loadReports().length,
        },
        recentErrors: getRecentErrors(),
        recentAudit: readRecentAudit(15),
        runs,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/audit", (req: Request, res: Response) => {
    try {
      const limit = Number(req.query.limit ?? 100);
      res.json({ entries: readRecentAudit(limit) });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/system/open-url", (req: Request, res: Response) => {
    try {
      const { url } = parseBody(openUrlSchema, req.body);
      const safeUrl = requireHttpUrl(url, "a URL");
      const [command, args] =
        process.platform === "darwin"
          ? ["open", [safeUrl]]
          : process.platform === "win32"
            ? ["cmd", ["/c", "start", "", safeUrl]]
            : ["xdg-open", [safeUrl]];
      try {
        const child = spawn(command, args, { detached: true, stdio: "ignore" });
        child.on("error", (err) => recordError("system.open-url", err));
        child.unref();
      } catch (err) {
        recordError("system.open-url", err);
        throw new SquadiaError(500, "Não foi possível abrir o navegador nesta máquina.");
      }
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Leads (CRM inbox)
  // -------------------------------------------------------------------------

  router.get("/leads", (_req: Request, res: Response) => {
    res.json({ leads: loadLeads().slice().reverse() });
  });

  router.post("/leads", (req: Request, res: Response) => {
    try {
      const input = parseBody(leadInputSchema, req.body);
      const lead = createLead({ ...input, source: input.source || "manual" });
      appendAudit("lead.create", { id: lead.id, source: lead.source });
      res.status(201).json({ lead });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.patch("/leads/:id", (req: Request, res: Response) => {
    try {
      const { status, saleCents, campaignId } = parseBody(leadStatusSchema, req.body);
      const lead = updateLeadStatus(String(req.params.id), status, saleCents, campaignId);
      if (!lead) throw new SquadiaError(404, "Lead não encontrado.");
      appendAudit("lead.status", { id: lead.id, status, saleCents, campaignId });
      res.json({ lead });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Public intake webhook — authenticated by the company's shared key, not the session token.
  router.post("/webhooks/lead", (req: Request, res: Response) => {
    const handle = () => {
      try {
        const cfg = loadIntegrations();
        const expected = cfg.webhooks.leadKey.trim();
        if (!expected) throw new SquadiaError(400, "Webhook de leads não configurado.");
        const provided = String(req.query.key ?? req.get("x-squadia-key") ?? "").trim();
        if (!provided || !timingSafeEquals(provided, expected)) {
          throw new SquadiaError(401, "Chave de webhook inválida.");
        }
        const input = parseBody(leadInputSchema, req.body);
        const lead = createLead({ ...input, source: input.source || "webhook" });
        appendAudit("lead.webhook", { id: lead.id, source: lead.source });
        res.status(201).json({ ok: true, id: lead.id });
      } catch (err) {
        sendError(res, err);
      }
    };
    const provided = String(req.query.key ?? req.get("x-squadia-key") ?? "").trim();
    const companyId = provided ? findCompanyIdByLeadKey(provided, resolveSquadiaBaseDataDir()) : null;
    if (companyId) {
      runWithSquadiaCompany(companyId, handle, { singleCompany: false });
      return;
    }
    if (options.allowLegacyWebhook) {
      handle();
      return;
    }
    res.status(401).json({ error: "Chave de webhook inválida." });
  });

  // -------------------------------------------------------------------------
  // Report snapshots
  // -------------------------------------------------------------------------

  router.get("/reports", (_req: Request, res: Response) => {
    res.json({ reports: loadReports().slice().reverse() });
  });

  router.post("/reports/generate", async (req: Request, res: Response) => {
    try {
      const { datePreset } = parseBody(reportGenerateSchema, req.body);
      const preset = datePreset?.trim() || "last_7d";
      const cfg = loadIntegrations();
      const errors: string[] = [];

      let meta: ReportSnapshot["meta"] = null;
      if (isMetaConfigured(cfg)) {
        try {
          const insights = await fetchMetaInsights(preset);
          if (!insights.available) throw new Error("Sem dados no período.");
          meta = {
            conversations: insights.conversations, purchases: insights.purchases, available: true,
            spend: insights.spend,
            impressions: insights.impressions,
            clicks: insights.clicks,
            ctr: insights.ctr,
            cpc: insights.cpc,
            leads: insights.leads,
            cpl: insights.cpl,
          };
        } catch (err) {
          errors.push(`Meta: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      let ga4: ReportSnapshot["ga4"] = null;
      if (isGa4Configured(cfg)) {
        try {
          ga4 = await fetchGa4Summary();
        } catch (err) {
          errors.push(`GA4: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (!meta && !ga4 && errors.length === 0) {
        throw new SquadiaError(400, "Conecte Meta Ads ou GA4 em Conexões para gerar um relatório.");
      }

      const parts: string[] = [];
      if (meta) {
        try { parts.push(executive(await fetchPerformance(preset))); }
        catch { errors.push("Comparação por campanha indisponível."); }
        parts.push(
          `Meta Ads (${preset}): investimento ${formatBRL(meta.spend)}, ${meta.impressions} impressões, ` +
            `${meta.clicks} cliques, CTR ${meta.ctr.toFixed(2)}%, ${meta.leads} leads, ${meta.conversations} conversas, ${meta.purchases} compras reportadas pela Meta, CPL ${meta.cpl == null ? "indisponível" : formatBRL(meta.cpl)}.`,
        );
      }
      if (ga4) {
        parts.push(
          `GA4 (30 dias): ${ga4.sessions} sessões, ${ga4.activeUsers} usuários ativos, ${ga4.conversions} conversões.`,
        );
      }
      if (errors.length > 0) {
        parts.push(`Não foi possível carregar: ${errors.join("; ")}.`);
      }

      const report: ReportSnapshot = {
        id: newId(),
        createdAt: new Date().toISOString(),
        datePreset: preset,
        meta,
        ga4,
        errors,
        summary: parts.join(" "),
      };
      saveReport(report);
      appendAudit("report.generate", { id: report.id, datePreset: preset, errors: errors.length });
      res.status(201).json({ report });
    } catch (err) {
      recordError("reports.generate", err);
      sendError(res, err);
    }
  });
}
