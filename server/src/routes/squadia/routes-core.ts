import { executive } from "./monitor.js";
import {fetchPerformance} from "./media-plan.js";
import { spawn } from "node:child_process";
import type { Request, Response, Router } from "express";
import { desc, eq, sql } from "drizzle-orm";
import { accessSync, constants as fsConstants, statfsSync } from "node:fs";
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
import { listAgencyDeliverables, pendingDeliverablesReport } from "./deliverables.js";
import { listAgencyProjectsRaw } from "./projects.js";
import { listAgencyApprovals } from "./approvals.js";
import { listAgencyMemory } from "./memory.js";
import { listAgencyExperiments } from "./experiments.js";
import { listAgencyOperations, operationPendingReport } from "./operations.js";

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

function sqlRows(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  const record = value as { rows?: unknown } | null;
  return Array.isArray(record?.rows) ? (record!.rows as Array<Record<string, unknown>>) : [];
}

function numberOrZero(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface CreativeObservability {
  jobs: {
    total: number;
    queued: number;
    running: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    timedOut: number;
    failureRate: number | null;
    avgDurationSeconds: number | null;
  };
  artifacts: { total: number; totalBytes: number; reviewStates: Record<string, number> };
  costs: { providerUsageCents: number; productionRunCents: number; totalCents: number };
  productionRuns: { total: number; succeeded: number; failed: number; running: number; avgDurationSeconds: number | null };
  recentJobs: Array<{
    id: string;
    toolName: string;
    kind: string;
    status: string;
    projectId: string | null;
    durationSeconds: number | null;
    createdAt: string | null;
  }>;
}

async function summarizeCreativeObservability(db: Db, companyId: string): Promise<CreativeObservability | null> {
  try {
    const jobRows = sqlRows(await db.execute(sql`
      select id, tool_name, kind, status, project_id, started_at, finished_at, created_at
      from plugin_squadia_creative_55108a1ae6.creative_jobs
      where company_id = ${companyId}::uuid
      order by created_at desc
      limit 200
    `));
    const artifactRows = sqlRows(await db.execute(sql`
      select count(*)::int as total, coalesce(sum(byte_size), 0)::bigint as total_bytes
      from plugin_squadia_creative_55108a1ae6.creative_artifacts
      where company_id = ${companyId}::uuid
    `));
    const reviewRows = sqlRows(await db.execute(sql`
      select review_state, count(*)::int as total
      from plugin_squadia_creative_55108a1ae6.creative_artifacts
      where company_id = ${companyId}::uuid
      group by review_state
    `));
    const usageRows = sqlRows(await db.execute(sql`
      select coalesce(sum(cost_cents), 0)::bigint as total
      from plugin_squadia_creative_55108a1ae6.creative_provider_usage
      where company_id = ${companyId}::uuid
    `));
    const productionRows = sqlRows(await db.execute(sql`
      select status, cost_cents, started_at, finished_at
      from plugin_squadia_creative_55108a1ae6.creative_production_runs
      where company_id = ${companyId}::uuid
      order by created_at desc
      limit 200
    `));
    const jobs = {
      total: jobRows.length,
      queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0, timedOut: 0,
      failureRate: null as number | null,
      avgDurationSeconds: null as number | null,
    };
    let durationSamples = 0;
    let durationSeconds = 0;
    const recentJobs: CreativeObservability["recentJobs"] = [];
    for (const row of jobRows.slice(0, 20)) {
      const started = row.started_at ? Date.parse(String(row.started_at)) : Number.NaN;
      const finished = row.finished_at ? Date.parse(String(row.finished_at)) : Number.NaN;
      recentJobs.push({
        id: String(row.id),
        toolName: String(row.tool_name ?? ""),
        kind: String(row.kind ?? ""),
        status: String(row.status ?? "unknown"),
        projectId: row.project_id ? String(row.project_id) : null,
        durationSeconds: Number.isFinite(started) && Number.isFinite(finished) && finished >= started ? Math.round((finished - started) / 1000) : null,
        createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : null,
      });
    }
    for (const row of jobRows) {
      const status = String(row.status ?? "");
      if (status === "queued") jobs.queued += 1;
      else if (status === "running") jobs.running += 1;
      else if (status === "succeeded") jobs.succeeded += 1;
      else if (status === "failed") jobs.failed += 1;
      else if (status === "cancelled") jobs.cancelled += 1;
      else if (status === "timed_out") jobs.timedOut += 1;
      const started = row.started_at ? Date.parse(String(row.started_at)) : Number.NaN;
      const finished = row.finished_at ? Date.parse(String(row.finished_at)) : Number.NaN;
      if (Number.isFinite(started) && Number.isFinite(finished) && finished >= started) {
        durationSeconds += (finished - started) / 1000;
        durationSamples += 1;
      }
    }
    const terminal = jobs.succeeded + jobs.failed + jobs.cancelled + jobs.timedOut;
    jobs.failureRate = terminal > 0 ? (jobs.failed + jobs.timedOut) / terminal : null;
    jobs.avgDurationSeconds = durationSamples > 0 ? Math.round(durationSeconds / durationSamples) : null;
    const artifact = artifactRows[0] ?? {};
    const reviewStates: Record<string, number> = {};
    for (const row of reviewRows) reviewStates[String(row.review_state ?? "unknown")] = numberOrZero(row.total);
    const providerUsageCents = numberOrZero(usageRows[0]?.total);
    let productionRunCents = 0;
    let productionDuration = 0;
    let productionSamples = 0;
    const productionRuns = { total: productionRows.length, succeeded: 0, failed: 0, running: 0, avgDurationSeconds: null as number | null };
    for (const row of productionRows) {
      productionRunCents += numberOrZero(row.cost_cents);
      const status = String(row.status ?? "");
      if (status === "succeeded" || status === "completed") productionRuns.succeeded += 1;
      else if (status === "failed" || status === "timed_out") productionRuns.failed += 1;
      else if (status === "running" || status === "queued") productionRuns.running += 1;
      const started = row.started_at ? Date.parse(String(row.started_at)) : Number.NaN;
      const finished = row.finished_at ? Date.parse(String(row.finished_at)) : Number.NaN;
      if (Number.isFinite(started) && Number.isFinite(finished) && finished >= started) {
        productionDuration += (finished - started) / 1000;
        productionSamples += 1;
      }
    }
    productionRuns.avgDurationSeconds = productionSamples > 0 ? Math.round(productionDuration / productionSamples) : null;
    return {
      jobs,
      artifacts: {
        total: numberOrZero(artifact.total),
        totalBytes: numberOrZero(artifact.total_bytes),
        reviewStates,
      },
      costs: { providerUsageCents, productionRunCents, totalCents: providerUsageCents + productionRunCents },
      productionRuns,
      recentJobs,
    };
  } catch {
    // Plugin schema may be absent on a fresh/host-only install.
    return null;
  }
}

function systemResources(dataDir: string) {
  const memory = process.memoryUsage();
  let diskFreeBytes: number | null = null;
  let diskTotalBytes: number | null = null;
  try {
    const stats = statfsSync(dataDir);
    diskFreeBytes = Number(stats.bavail) * Number(stats.bsize);
    diskTotalBytes = Number(stats.blocks) * Number(stats.bsize);
  } catch {
    // Statfs is not available on every platform/filesystem.
  }
  let dataDirWritable = false;
  try {
    accessSync(dataDir, fsConstants.W_OK);
    dataDirWritable = true;
  } catch {
    dataDirWritable = false;
  }
  return {
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
    heapTotalBytes: memory.heapTotal,
    diskFreeBytes,
    diskTotalBytes,
    dataDirWritable,
  };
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
  p50DurationSeconds?: number | null;
  p95DurationSeconds?: number | null;
  p99DurationSeconds?: number | null;
  avgQueueSeconds?: number | null;
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalCachedInputTokens?: number;
  totalCostUsd?: number | null;
  avgCostUsdPerTask?: number | null;
  costKnownTasks?: number;
  activeProcessCount?: number;
  pendingDependencies?: number | null;
  topFailureReasons?: Array<{ code: string; count: number }>;
  activeRuns?: Array<{
    id: string;
    agentId: string;
    issueId: string | null;
    status: string;
    stage: string;
    startedAt: string | null;
    lastActivityAt: string | null;
    elapsedSeconds: number | null;
    failureReason: string | null;
  }>;
}

function finiteNonNegative(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function percentile(sorted: readonly number[], rank: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(rank * sorted.length) - 1));
  return Math.round(sorted[index]!);
}

async function countPendingDependencies(db: Db, companyId: string): Promise<number | null> {
  try {
    const result = await db.execute(sql`
      select count(*)::int as count
      from issue_relations relation
      inner join issues blocked on blocked.id = relation.related_issue_id
      inner join issues blocker on blocker.id = relation.issue_id
      where relation.company_id = ${companyId}::uuid
        and relation.type = 'blocks'
        and blocked.status not in ('done', 'cancelled')
        and blocker.status not in ('done', 'cancelled')
    `);
    const row = (Array.isArray(result) ? result[0] : (result as { rows?: unknown[] }).rows?.[0]) as { count?: unknown } | undefined;
    return finiteNonNegative(row?.count) ?? 0;
  } catch {
    return null;
  }
}

async function summarizeCompanyRuns(db: Db, companyId: string): Promise<CompanyRunSummary | null> {
  try {
    const rows = await db
      .select({
        id: heartbeatRuns.id,
        agentId: heartbeatRuns.agentId,
        issueId: heartbeatRuns.issueId,
        status: heartbeatRuns.status,
        errorCode: heartbeatRuns.errorCode,
        startedAt: heartbeatRuns.startedAt,
        finishedAt: heartbeatRuns.finishedAt,
        createdAt: heartbeatRuns.createdAt,
        updatedAt: heartbeatRuns.updatedAt,
        lastOutputAt: heartbeatRuns.lastOutputAt,
        executionStage: heartbeatRuns.executionStage,
        nativePhase: heartbeatRuns.nativePhase,
        processPid: heartbeatRuns.processPid,
        usageJson: heartbeatRuns.usageJson,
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
      p50DurationSeconds: null,
      p95DurationSeconds: null,
      p99DurationSeconds: null,
      avgQueueSeconds: null,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCachedInputTokens: 0,
      totalCostUsd: null,
      avgCostUsdPerTask: null,
      costKnownTasks: 0,
      activeProcessCount: 0,
      topFailureReasons: [],
      activeRuns: [],
    };
    let durationSamples = 0;
    let durationSeconds = 0;
    const durations: number[] = [];
    const queueDurations: number[] = [];
    const failureCounts = new Map<string, number>();
    let totalCostUsd = 0;
    let costKnownTasks = 0;
    const activeRuns: NonNullable<CompanyRunSummary["activeRuns"]> = [];
    for (const row of rows) {
      const started = row.startedAt ? new Date(row.startedAt).getTime() : null;
      const createdAt = row.createdAt ? new Date(row.createdAt).getTime() : null;
      if (started && Number.isFinite(started) && !summary.latestRunAt) {
        summary.latestRunAt = new Date(started).toISOString();
      }
      if (started && createdAt && Number.isFinite(started) && Number.isFinite(createdAt) && started >= createdAt) {
        queueDurations.push((started - createdAt) / 1000);
      }
      const usage = row.usageJson && typeof row.usageJson === "object" ? row.usageJson as Record<string, unknown> : {};
      summary.totalInputTokens = (summary.totalInputTokens ?? 0) + (finiteNonNegative(usage.inputTokens) ?? 0);
      summary.totalOutputTokens = (summary.totalOutputTokens ?? 0) + (finiteNonNegative(usage.outputTokens) ?? 0);
      summary.totalCachedInputTokens = (summary.totalCachedInputTokens ?? 0) + (finiteNonNegative(usage.cachedInputTokens) ?? 0);
      const costUsd = finiteNonNegative(usage.costUsd) ?? finiteNonNegative(usage.costUsdExact) ?? finiteNonNegative(usage.cost);
      if (costUsd !== null) {
        totalCostUsd += costUsd;
        costKnownTasks += 1;
      }
      switch (row.status) {
        case "succeeded": summary.succeeded += 1; break;
        case "failed": summary.failed += 1; break;
        case "interrupted": summary.interrupted += 1; break;
        case "timed_out": summary.timedOut += 1; break;
        case "cancelled": summary.cancelled += 1; break;
        case "running":
        case "queued":
        case "scheduled_retry": {
          summary.active += 1;
          if (row.processPid) summary.activeProcessCount = (summary.activeProcessCount ?? 0) + 1;
          const now = Date.now();
          activeRuns.push({
            id: row.id,
            agentId: row.agentId,
            issueId: row.issueId ?? null,
            status: row.status,
            stage: row.executionStage ?? row.nativePhase ?? row.status,
            startedAt: row.startedAt ? new Date(row.startedAt).toISOString() : null,
            lastActivityAt: row.lastOutputAt
              ? new Date(row.lastOutputAt).toISOString()
              : row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
            elapsedSeconds: started && Number.isFinite(started)
              ? Math.max(0, Math.round((now - started) / 1000))
              : null,
            failureReason: row.errorCode ?? null,
          });
          break;
        }
        default: break;
      }
      if (["failed", "interrupted", "timed_out"].includes(row.status)) {
        const code = (row.errorCode || "unclassified").slice(0, 100);
        failureCounts.set(code, (failureCounts.get(code) ?? 0) + 1);
      }
      if (started && row.finishedAt) {
        const finished = new Date(row.finishedAt).getTime();
        if (Number.isFinite(finished) && finished >= started) {
          const seconds = (finished - started) / 1000;
          durationSeconds += seconds;
          durations.push(seconds);
          durationSamples += 1;
        }
      }
    }
    const terminal = summary.succeeded + summary.failed + summary.interrupted + summary.timedOut + summary.cancelled;
    const unsuccessful = summary.failed + summary.interrupted + summary.timedOut;
    summary.failureRate = terminal > 0 ? unsuccessful / terminal : null;
    summary.avgDurationSeconds = durationSamples > 0 ? Math.round(durationSeconds / durationSamples) : null;
    durations.sort((a, b) => a - b);
    summary.p50DurationSeconds = percentile(durations, 0.5);
    summary.p95DurationSeconds = percentile(durations, 0.95);
    summary.p99DurationSeconds = percentile(durations, 0.99);
    summary.avgQueueSeconds = queueDurations.length > 0
      ? Math.round(queueDurations.reduce((sum, value) => sum + value, 0) / queueDurations.length)
      : null;
    summary.totalCostUsd = costKnownTasks > 0 ? Number(totalCostUsd.toFixed(4)) : null;
    summary.avgCostUsdPerTask = costKnownTasks > 0 ? Number((totalCostUsd / costKnownTasks).toFixed(4)) : null;
    summary.costKnownTasks = costKnownTasks;
    summary.topFailureReasons = [...failureCounts.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
      .slice(0, 5);
    summary.activeRuns = activeRuns.slice(0, 10);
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
      const [runs, creative, pendingDependencies] = await Promise.all([
        options.db && companyId ? summarizeCompanyRuns(options.db, companyId) : Promise.resolve(null),
        options.db && companyId ? summarizeCreativeObservability(options.db, companyId) : Promise.resolve(null),
        options.db && companyId ? countPendingDependencies(options.db, companyId) : Promise.resolve(null),
      ]);
      if (runs) runs.pendingDependencies = pendingDependencies;
      const deliverables = listAgencyDeliverables();
      const pendingDeliverables = pendingDeliverablesReport();
      const projects = listAgencyProjectsRaw();
      const approvals = listAgencyApprovals();
      const operations = listAgencyOperations();
      const operationSummary = operationPendingReport();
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
        resources: systemResources(resolveSquadiaDataDir()),
        counts: {
          leads: loadLeads().length,
          schedules: loadSchedules().length,
          reports: loadReports().length,
          projects: projects.length,
          activeProjects: projects.filter((project) => project.status === "active").length,
          deliverables: deliverables.length,
          pendingDeliverables: pendingDeliverables.total,
          approvalsPending: approvals.filter((approval) => approval.status === "pending").length,
          memoryEntries: listAgencyMemory().length,
          experimentsRunning: listAgencyExperiments().filter((experiment) => experiment.status === "running").length,
          operations: operations.length,
        },
        operations: {
          requested: operationSummary.pending.length,
          unknown: operationSummary.unknown.length,
          failed: operationSummary.failed.length,
        },
        creative,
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
      const { status, saleCents, campaignId, refundedCents, canceled } = parseBody(leadStatusSchema, req.body);
      const lead = updateLeadStatus(String(req.params.id), status, saleCents, campaignId, { refundedCents, canceled });
      if (!lead) throw new SquadiaError(404, "Lead não encontrado.");
      appendAudit("lead.status", { id: lead.id, status, saleCents, campaignId, refundedCents, canceled });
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
