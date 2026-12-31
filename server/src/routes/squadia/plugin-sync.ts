import fs from "node:fs";
import path from "node:path";
import { fetchJson } from "./errors.js";
import { normalizeAdAccountId } from "./providers.js";
import { appendAudit, loadIntegrations, recordError, resolveSquadiaBaseDataDir } from "./storage.js";
import type { IntegrationsConfig } from "./types.js";

/**
 * Turns the Wizard / Connections configuration into native Paperclip tool
 * connections backed by the `squadia.meta-stack` plugin (Meta Ads, Instagram
 * and WhatsApp connectors served by a plugin worker).
 */
export const STACK_PLUGIN_KEY = "squadia.meta-stack";
export const CREATIVE_PLUGIN_KEY = "squadia.creative-engine";

export interface CreativeSyncResult {
  status: "synced" | "unchanged" | "plugin-not-ready" | "disabled" | "error";
  connectionId?: string;
  configCreated?: boolean;
  toolCount?: number;
  error?: string;
}

export interface StackSyncEntry {
  connectionId: string;
  appSlug: string;
  methodKey: string;
  action: "created" | "updated" | "unchanged";
}

export interface StackSyncResult {
  ok: boolean;
  skipped?: string;
  synced: StackSyncEntry[];
  errors: string[];
  creative?: CreativeSyncResult;
}

interface ConnectionSpec {
  appSlug: string;
  methodKey: string;
  name: string;
  settings: Record<string, string>;
  credentialValues: Record<string, string>;
}

/** Paperclip namespaces plugin connector app slugs as `plugin-<hex(pluginKey)>-<appSlug>`. */
export function pluginGalleryKey(pluginKey: string, appSlug: string): string {
  const hex = Array.from(pluginKey, (character) =>
    character.charCodeAt(0).toString(16).padStart(2, "0"),
  ).join("");
  return `plugin-${hex}-${appSlug}`;
}

export function pluginAppGalleryKey(appSlug: string): string {
  return pluginGalleryKey(STACK_PLUGIN_KEY, appSlug);
}

function localBaseUrl(): string | null {
  if (process.env.SQUADIA_DISABLE_PLUGIN_SYNC === "1") return null;
  const port = process.env.PORT?.trim();
  if (!port) return null;
  return `http://127.0.0.1:${port}`;
}

function readCompanyIdFromMarker(): string | null {
  try {
    const raw = fs.readFileSync(path.join(resolveSquadiaBaseDataDir(), ".squadia-seeded-v1"), "utf-8");
    const parsed = JSON.parse(raw) as { company?: { id?: string } };
    const id = parsed?.company?.id;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function extractList(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  const record = value as Record<string, unknown> | null;
  for (const key of ["connections", "plugins", "catalog", "apps", "data"]) {
    const list = record?.[key];
    if (Array.isArray(list)) return list as Array<Record<string, unknown>>;
  }
  return [];
}

async function resolveCompanyId(base: string): Promise<string | null> {
  const fromMarker = readCompanyIdFromMarker();
  if (fromMarker) return fromMarker;
  try {
    const companies = extractList(await fetchJson(`${base}/api/companies`, {}, { label: "Paperclip" }));
    const match = companies.find((company) => company.name === "SquadIA") ?? companies[0];
    const id = typeof match?.id === "string" ? match.id : "";
    return id || null;
  } catch {
    return null;
  }
}

function canonicalSettings(settings: Record<string, unknown> | undefined): string {
  const entries = Object.entries(settings ?? {})
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "")
    .map(([key, value]) => [key, String(value).trim()] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

function buildConnectionSpecs(cfg: IntegrationsConfig): ConnectionSpec[] {
  const specs: ConnectionSpec[] = [];
  const metaToken = cfg.meta.accessToken.trim();

  if (metaToken && cfg.meta.adAccountId.trim()) {
    specs.push({
      appSlug: "meta-ads",
      methodKey: "access_token",
      name: "Meta Ads — SquadIA",
      settings: {
        adAccountId: normalizeAdAccountId(cfg.meta.adAccountId),
        pageId: cfg.meta.pageId.trim(),
        pixelId: cfg.meta.pixelId.trim(),
        instagramAccountId: cfg.meta.instagramAccountId.trim(),
      },
      credentialValues: { "credentials.accessToken": metaToken },
    });
  }

  if (metaToken && cfg.meta.instagramAccountId.trim()) {
    specs.push({
      appSlug: "instagram",
      methodKey: "access_token",
      name: "Instagram — SquadIA",
      settings: { instagramAccountId: cfg.meta.instagramAccountId.trim() },
      credentialValues: { "credentials.accessToken": metaToken },
    });
  }

  if (cfg.whatsapp.provider === "cloud_api") {
    const token = cfg.whatsapp.accessToken.trim();
    const phoneNumberId = cfg.whatsapp.phoneNumberId.trim();
    if (token && phoneNumberId) {
      specs.push({
        appSlug: "whatsapp",
        methodKey: "cloud_api",
        name: "WhatsApp — SquadIA",
        settings: {
          phoneNumberId,
          wabaId: cfg.whatsapp.wabaId.trim(),
        },
        credentialValues: { "credentials.accessToken": token },
      });
    }
  } else if (cfg.whatsapp.provider === "evolution") {
    const evolutionUrl = cfg.whatsapp.evolutionUrl.trim();
    const evolutionInstance = cfg.whatsapp.evolutionInstance.trim();
    const apiKey = cfg.whatsapp.evolutionApiKey.trim();
    if (evolutionUrl && evolutionInstance && apiKey) {
      specs.push({
        appSlug: "whatsapp",
        methodKey: "evolution",
        name: "WhatsApp (Evolution) — SquadIA",
        settings: { evolutionUrl, evolutionInstance },
        credentialValues: { "credentials.evolutionApiKey": apiKey },
      });
    }
  }

  return specs;
}

async function ensureConnection(
  base: string,
  companyId: string,
  spec: ConnectionSpec,
  existingConnections: Array<Record<string, unknown>>,
  force: boolean,
): Promise<StackSyncEntry> {
  const galleryKey = pluginAppGalleryKey(spec.appSlug);
  const existing = existingConnections.find((connection) => {
    const config = (connection.config ?? {}) as Record<string, unknown>;
    return (
      config.sourceTemplateKey === galleryKey && config.connectionMethodKey === spec.methodKey
    );
  });
  const existingId = typeof existing?.id === "string" ? existing.id : null;
  const existingConfig = (existing?.config ?? {}) as Record<string, unknown>;

  if (
    existing &&
    existingId &&
    existing.status === "active" &&
    !force &&
    canonicalSettings(existingConfig.settings as Record<string, unknown> | undefined) ===
      canonicalSettings(spec.settings)
  ) {
    return { connectionId: existingId, appSlug: spec.appSlug, methodKey: spec.methodKey, action: "unchanged" };
  }

  const connectBody: Record<string, unknown> = {
    galleryKey,
    connectionMethodKey: spec.methodKey,
    name: spec.name,
    settings: spec.settings,
    credentialValues: spec.credentialValues,
  };
  if (existingId) connectBody.reconnectConnectionId = existingId;

  const connected = await fetchJson<Record<string, unknown>>(
    `${base}/api/companies/${companyId}/tools/apps/connect`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(connectBody),
    },
    { label: "Paperclip" },
  );
  const connectionId =
    (typeof connected.connectionId === "string" && connected.connectionId) ||
    (typeof (connected.connection as Record<string, unknown> | undefined)?.id === "string"
      ? String((connected.connection as Record<string, unknown>).id)
      : "");
  if (!connectionId) throw new Error("Paperclip não retornou o id da conexão criada.");

  const catalogResponse = await fetchJson<Record<string, unknown>>(
    `${base}/api/tool-connections/${connectionId}/catalog`,
    {},
    { label: "Paperclip" },
  );
  const catalog = extractList(catalogResponse.catalog ?? catalogResponse);
  const readIds: string[] = [];
  const askFirstIds: string[] = [];
  for (const entry of catalog) {
    const id = typeof entry.id === "string" ? entry.id : "";
    if (!id) continue;
    const risk = String(entry.riskLevel ?? entry.risk ?? "write");
    if (risk === "read") readIds.push(id);
    else askFirstIds.push(id);
  }

  await fetchJson(
    `${base}/api/companies/${companyId}/tools/apps/${connectionId}/finish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // Agents may only inspect Meta/WhatsApp/Instagram data through the
        // connector. Every external effect (spend, publish, send) must go
        // through the central SquadIA approvals API and its UI.
        enabledCatalogEntryIds: readIds,
        askFirstCatalogEntryIds: [],
        access: "all_agents",
      }),
    },
    { label: "Paperclip" },
  );

  return {
    connectionId,
    appSlug: spec.appSlug,
    methodKey: spec.methodKey,
    action: existingId ? "updated" : "created",
  };
}

/**
 * Gives every agent access to the Creative Engine tools and makes sure the
 * plugin has a company config row. Paperclip scopes proactive (background)
 * worker→host calls to configured companies, and a plugin's top-level tools
 * are exposed to agents through a company-wide connection of its implicit
 * connector. Both are created here idempotently.
 */
async function syncCreativeEngineAccess(
  base: string,
  companyId: string,
  plugins: Array<Record<string, unknown>>,
): Promise<CreativeSyncResult> {
  const plugin = plugins.find((entry) => entry.pluginKey === CREATIVE_PLUGIN_KEY);
  if (!plugin || plugin.status !== "ready") {
    return { status: "plugin-not-ready" };
  }
  const pluginRef =
    (typeof plugin.id === "string" && plugin.id) ||
    (typeof plugin.pluginKey === "string" && plugin.pluginKey) ||
    CREATIVE_PLUGIN_KEY;

  let configCreated = false;
  const existingConfig = await fetchJson<Record<string, unknown> | null>(
    `${base}/api/plugins/${pluginRef}/config?companyId=${encodeURIComponent(companyId)}`,
    {},
    { label: "Paperclip" },
  ).catch(() => null);
  if (!existingConfig || typeof existingConfig !== "object" || Array.isArray(existingConfig)) {
    await fetchJson(
      `${base}/api/plugins/${pluginRef}/config`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, configJson: {} }),
      },
      { label: "Paperclip" },
    );
    configCreated = true;
  }

  const galleryKey = pluginGalleryKey(CREATIVE_PLUGIN_KEY, "default");
  const connectionsResponse = await fetchJson<Record<string, unknown>>(
    `${base}/api/companies/${companyId}/tools/connections`,
    {},
    { label: "Paperclip" },
  );
  const connections = extractList(connectionsResponse);
  const existing = connections.find((connection) => {
    const config = (connection.config ?? {}) as Record<string, unknown>;
    return config.sourceTemplateKey === galleryKey && config.connectionMethodKey === "default";
  });
  if (existing && existing.status === "active" && existing.enabled !== false && !configCreated) {
    return { status: "unchanged", connectionId: String(existing.id ?? "") };
  }

  let connectionId = typeof existing?.id === "string" ? existing.id : "";
  if (!connectionId) {
    const connectBody: Record<string, unknown> = {
      galleryKey,
      connectionMethodKey: "default",
      name: "SquadIA Creative Engine (agentes)",
    };
    const connected = await fetchJson<Record<string, unknown>>(
      `${base}/api/companies/${companyId}/tools/apps/connect`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(connectBody),
      },
      { label: "Paperclip" },
    );
    connectionId =
      (typeof connected.connectionId === "string" && connected.connectionId) ||
      (typeof (connected.connection as Record<string, unknown> | undefined)?.id === "string"
        ? String((connected.connection as Record<string, unknown>).id)
        : "");
    if (!connectionId) throw new Error("Paperclip não retornou o id da conexão do Creative Engine.");
  }

  const catalogResponse = await fetchJson<Record<string, unknown>>(
    `${base}/api/tool-connections/${connectionId}/catalog`,
    {},
    { label: "Paperclip" },
  );
  const catalog = extractList(catalogResponse.catalog ?? catalogResponse);
  const enabledIds: string[] = [];
  for (const entry of catalog) {
    const id = typeof entry.id === "string" ? entry.id : "";
    if (id) enabledIds.push(id);
  }
  await fetchJson(
    `${base}/api/companies/${companyId}/tools/apps/${connectionId}/finish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabledCatalogEntryIds: enabledIds,
        askFirstCatalogEntryIds: [],
        access: "all_agents",
      }),
    },
    { label: "Paperclip" },
  );
  return {
    status: existing ? "unchanged" : "synced",
    connectionId,
    configCreated,
    toolCount: enabledIds.length,
  };
}

/**
 * Syncs the persisted Wizard/Connections configuration into Paperclip tool
 * connections. Safe to call on boot (`force: false` skips unchanged active
 * connections) and after a Wizard save (`force: true` rotates credentials and
 * settings on the existing connection).
 */
export async function syncStackPluginConnections(
  options: { force?: boolean; companyId?: string | null } = {},
): Promise<StackSyncResult> {
  const result: StackSyncResult = { ok: true, synced: [], errors: [] };
  const base = localBaseUrl();
  if (!base) {
    result.skipped = "disabled";
    return result;
  }

  try {
    const plugins = extractList(
      await fetchJson(`${base}/api/plugins`, {}, { label: "Paperclip" }),
    );
    const companyId = options.companyId?.trim() || await resolveCompanyId(base);
    if (companyId) {
      try {
        result.creative = await syncCreativeEngineAccess(base, companyId, plugins);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        result.creative = { status: "error", error: message };
        result.errors.push(`creative-engine: ${message}`);
        recordError("plugin-sync", err);
      }
    }
    const plugin = plugins.find((entry) => entry.pluginKey === STACK_PLUGIN_KEY);
    if (!plugin || plugin.status !== "ready") {
      result.ok = false;
      result.skipped = "plugin-not-ready";
      result.errors.push("Plugin de conectores SquadIA ainda não está pronto.");
      return result;
    }
    if (!companyId) {
      result.ok = false;
      result.skipped = "company-not-found";
      result.errors.push("Empresa SquadIA ainda não foi criada no Paperclip.");
      return result;
    }

    const cfg = loadIntegrations();
    const specs = buildConnectionSpecs(cfg);
    if (specs.length === 0) {
      result.skipped = "no-integrations";
      result.ok = result.errors.length === 0;
      return result;
    }

    const connectionsResponse = await fetchJson<Record<string, unknown>>(
      `${base}/api/companies/${companyId}/tools/connections`,
      {},
      { label: "Paperclip" },
    );
    const existingConnections = extractList(connectionsResponse);

    for (const spec of specs) {
      try {
        const entry = await ensureConnection(
          base,
          companyId,
          spec,
          existingConnections,
          Boolean(options.force),
        );
        result.synced.push(entry);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        result.errors.push(`${spec.appSlug}: ${message}`);
        recordError("plugin-sync", err);
      }
    }

    result.ok = result.errors.length === 0;
    if (result.synced.some((entry) => entry.action !== "unchanged") || result.errors.length > 0) {
      appendAudit("plugin.sync", {
        force: Boolean(options.force),
        synced: result.synced.map((entry) => `${entry.appSlug}:${entry.action}`),
        errors: result.errors.length,
      });
    }
  } catch (err) {
    result.ok = false;
    const message = err instanceof Error ? err.message : String(err);
    result.errors.push(message);
    recordError("plugin-sync", err);
  }

  return result;
}
