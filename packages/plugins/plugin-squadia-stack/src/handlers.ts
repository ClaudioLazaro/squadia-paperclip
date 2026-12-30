import type { ConnectorToolRunContext, ToolResult } from "@paperclipai/plugin-sdk";

export const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";
const META_DATE_PRESETS = ["last_7d", "last_14d", "last_30d", "today", "yesterday", "this_month"] as const;

type FetchLike = typeof fetch;
type Handler = (params: Record<string, unknown>, runCtx: ConnectorToolRunContext) => Promise<ToolResult>;

function ok(data: unknown, content?: string): ToolResult {
  return { content: content ?? JSON.stringify(data, null, 2), data };
}

async function fetchJson<T = Record<string, unknown>>(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let resp: Response;
  try {
    resp = await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new Error(
      aborted
        ? "Tempo esgotado ao falar com o provedor."
        : `Falha de rede: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  let text: string;
  try {
    text = await resp.text();
  } finally {
    clearTimeout(timer);
  }
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!resp.ok) {
    const obj = parsed as {
      error?: { message?: string; error_user_msg?: string };
      message?: string;
      error_description?: string;
      raw?: string;
    };
    const detail =
      obj.error?.error_user_msg ||
      obj.error?.message ||
      obj.message ||
      obj.error_description ||
      (typeof obj.raw === "string" ? obj.raw.slice(0, 240) : "") ||
      `HTTP ${resp.status}`;
    throw new Error(`Erro HTTP ${resp.status}: ${detail}`);
  }
  return parsed as T;
}

function normalizeAdAccountId(raw: unknown): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  if (trimmed.startsWith("act_")) return trimmed;
  const digits = trimmed.replace(/\D+/g, "");
  return digits ? `act_${digits}` : trimmed;
}

function normalizePhone(raw: unknown): string {
  const digits = typeof raw === "string" ? raw.replace(/\D+/g, "") : "";
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function requireString(value: unknown, message: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw new Error(message);
  return trimmed;
}

function requireHttpUrl(raw: unknown, label: string): string {
  const value = requireString(raw, `Informe ${label}.`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} não é uma URL válida.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} deve começar com http:// ou https://.`);
  }
  return value;
}

function mapMetaObjective(friendly: unknown): string {
  switch (
    String(friendly ?? "")
      .trim()
      .toLowerCase()
  ) {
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

function requireCredential(runCtx: ConnectorToolRunContext): string {
  const value = runCtx.connection.credential?.value?.trim();
  if (!value) throw new Error("Credencial ausente: reconecte esta integração em Conexões.");
  return value;
}

function settingsOf(runCtx: ConnectorToolRunContext): Record<string, unknown> {
  return runCtx.connection.settings ?? {};
}

function metaHeaders(init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined) },
  };
}

/**
 * Builds the handlers for every tool declared by the plugin's connector apps.
 * Exported for tests; the worker registers each one with `ctx.connectors.register`.
 */
export function createStackHandlers(fetchImpl: FetchLike = fetch): Record<string, Handler> {
  return {
    // -----------------------------------------------------------------------
    // Meta Ads
    // -----------------------------------------------------------------------
    "meta-ads:meta_list_campaigns": async (_params, runCtx) => {
      const token = requireCredential(runCtx);
      const accountId = normalizeAdAccountId(settingsOf(runCtx).adAccountId);
      if (!accountId) throw new Error("Ad Account ID não configurado em Conexões > Meta Ads.");
      const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${accountId}/campaigns?fields=id,name,objective,status,effective_status,daily_budget,lifetime_budget,created_time&limit=50`,
        metaHeaders({ headers: { Authorization: `Bearer ${token}` } }),
      );
      const campaigns = (data.data ?? []).map((item) => ({
        id: String(item.id ?? ""),
        name: String(item.name ?? "Campanha sem nome"),
        objective: String(item.objective ?? "OUTCOME_LEADS"),
        status: String(item.status ?? "PAUSED"),
        effectiveStatus: String(item.effective_status ?? "PAUSED"),
        dailyBudgetCents: item.daily_budget ? Number(item.daily_budget) : null,
        lifetimeBudgetCents: item.lifetime_budget ? Number(item.lifetime_budget) : null,
        createdTime: String(item.created_time ?? ""),
      }));
      return ok({ campaigns });
    },

    "meta-ads:meta_get_insights": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const accountId = normalizeAdAccountId(settingsOf(runCtx).adAccountId);
      if (!accountId) throw new Error("Ad Account ID não configurado em Conexões > Meta Ads.");
      const rawPreset = String(params.datePreset ?? "last_7d");
      const preset = (META_DATE_PRESETS as readonly string[]).includes(rawPreset) ? rawPreset : "last_7d";
      const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${accountId}/insights?fields=spend,impressions,clicks,ctr,cpc,actions&date_preset=${preset}`,
        metaHeaders({ headers: { Authorization: `Bearer ${token}` } }),
      );
      const row = (data.data ?? [])[0];
      if (!row) {
        return ok({
          available: false,
          conversations: 0,
          purchases: 0,
          datePreset: preset,
          spend: 0,
          impressions: 0,
          clicks: 0,
          ctr: 0,
          cpc: 0,
          leads: 0,
          cpl: null,
        });
      }
      const spend = Number(row.spend ?? 0);
      const impressions = Number(row.impressions ?? 0);
      const clicks = Number(row.clicks ?? 0);
      const ctr = Number(row.ctr ?? 0);
      const cpc = Number(row.cpc ?? 0);
      const actions = (row.actions as Array<{ action_type?: string; value?: string }>) ?? [];
      const count = (type: string) =>
        actions.reduce((sum, act) => (act.action_type === type ? sum + Number(act.value ?? 0) : sum), 0);
      const leads = count("lead");
      const conversations = count("onsite_conversion.messaging_conversation_started_7d");
      const purchases = count("omni_purchase");
      return ok({
        available: true,
        conversations,
        purchases,
        datePreset: preset,
        spend,
        impressions,
        clicks,
        ctr,
        cpc,
        leads,
        cpl: leads > 0 ? spend / leads : null,
      });
    },

    "meta-ads:meta_create_campaign": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const accountId = normalizeAdAccountId(settingsOf(runCtx).adAccountId);
      if (!accountId) throw new Error("Ad Account ID não configurado em Conexões > Meta Ads.");
      const name = requireString(params.name, "Informe um nome para a campanha.");
      const objective = mapMetaObjective(params.objective ?? "whatsapp");
      const payload: Record<string, unknown> = {
        name,
        objective,
        status: "PAUSED",
        special_ad_categories: [],
      };
      const budget = Number(params.dailyBudgetBrl ?? 0);
      if (Number.isFinite(budget) && budget > 0) {
        payload.daily_budget = String(Math.round(budget * 100));
      }
      const created = await fetchJson<{ id?: string }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${accountId}/campaigns`,
        metaHeaders({
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
      );
      return ok({ id: String(created.id ?? ""), name, objective, status: "PAUSED" });
    },

    "meta-ads:meta_set_campaign_status": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const campaignId = requireString(params.campaignId, "Informe o ID da campanha.");
      if (params.active === true) throw new Error("Confirme a ativação na tela Campanhas.");
      const status = "PAUSED";
      await fetchJson(
        fetchImpl,
        `${META_GRAPH_BASE}/${encodeURIComponent(campaignId)}`,
        metaHeaders({
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }),
      );
      return ok({ campaignId, status });
    },

    "meta-ads:meta_set_campaign_budget": async (params) => {
      const campaignId = requireString(params.campaignId, "Informe o ID da campanha.");
      const proposedCents = Math.round(Number(params.dailyBudgetBrl) * 100);
      if (!Number.isSafeInteger(proposedCents) || proposedCents < 500)
        throw new Error("O orçamento diário mínimo sugerido é R$ 5,00.");
      return ok({
        campaignId,
        proposedCents,
        approved: false,
        next: "Aprove a alteração em Campanhas. Nenhum gasto foi alterado.",
      });
    },

    // -----------------------------------------------------------------------
    // Instagram
    // -----------------------------------------------------------------------
    "instagram:instagram_publish_post": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const igId = requireString(
        settingsOf(runCtx).instagramAccountId,
        "Instagram Business ID não configurado.",
      );
      const imageUrl = requireHttpUrl(params.imageUrl, "uma URL pública válida para a imagem");
      const caption = typeof params.caption === "string" ? params.caption.trim() : "";
      const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
      const container = await fetchJson<{ id?: string }>(fetchImpl, `${META_GRAPH_BASE}/${igId}/media`, {
        method: "POST",
        headers,
        body: JSON.stringify({ image_url: imageUrl, caption }),
      });
      const creationId = String(container.id ?? "");
      if (!creationId) throw new Error("A Meta não retornou o ID da mídia.");
      const published = await fetchJson<{ id?: string }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${igId}/media_publish`,
        { method: "POST", headers, body: JSON.stringify({ creation_id: creationId }) },
      );
      return ok({ id: String(published.id ?? creationId), creationId });
    },

    "instagram:instagram_get_recent_media": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const igId = requireString(
        settingsOf(runCtx).instagramAccountId,
        "Instagram Business ID não configurado.",
      );
      const limit = Math.min(Math.max(Math.trunc(Number(params.limit ?? 10)) || 10, 1), 25);
      const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${igId}/media?fields=id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count&limit=${limit}`,
        metaHeaders({ headers: { Authorization: `Bearer ${token}` } }),
      );
      return ok({ media: data.data ?? [] });
    },

    "instagram:instagram_get_account": async (_params, runCtx) => {
      const token = requireCredential(runCtx);
      const igId = requireString(
        settingsOf(runCtx).instagramAccountId,
        "Instagram Business ID não configurado.",
      );
      const data = await fetchJson<Record<string, unknown>>(
        fetchImpl,
        `${META_GRAPH_BASE}/${igId}?fields=id,username,name,followers_count,follows_count,media_count,biography,profile_picture_url`,
        metaHeaders({ headers: { Authorization: `Bearer ${token}` } }),
      );
      return ok(data);
    },

    // -----------------------------------------------------------------------
    // WhatsApp — Cloud API
    // -----------------------------------------------------------------------
    "whatsapp:whatsapp_send_text": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const phoneId = requireString(settingsOf(runCtx).phoneNumberId, "Phone Number ID não configurado.");
      const to = normalizePhone(params.to);
      if (to.length < 10) throw new Error("Informe um número de WhatsApp válido com DDD.");
      const text = requireString(params.message, "Digite a mensagem antes de enviar.");
      const data = await fetchJson<{ messages?: Array<{ id?: string }> }>(
        fetchImpl,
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
      );
      return ok({ provider: "cloud_api", to, messageId: String(data.messages?.[0]?.id ?? "sent") });
    },

    "whatsapp:whatsapp_send_template": async (params, runCtx) => {
      const token = requireCredential(runCtx);
      const phoneId = requireString(settingsOf(runCtx).phoneNumberId, "Phone Number ID não configurado.");
      const to = normalizePhone(params.to);
      if (to.length < 10) throw new Error("Informe um número de WhatsApp válido com DDD.");
      const templateName = requireString(params.templateName, "Informe o nome do template.");
      const languageCode =
        typeof params.languageCode === "string" && params.languageCode.trim()
          ? params.languageCode.trim()
          : "pt_BR";
      const data = await fetchJson<{ messages?: Array<{ id?: string }> }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${phoneId}/messages`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to,
            type: "template",
            template: { name: templateName, language: { code: languageCode } },
          }),
        },
      );
      return ok({
        provider: "cloud_api",
        to,
        templateName,
        messageId: String(data.messages?.[0]?.id ?? "sent"),
      });
    },

    "whatsapp:whatsapp_list_templates": async (_params, runCtx) => {
      const token = requireCredential(runCtx);
      const wabaId = requireString(
        settingsOf(runCtx).wabaId,
        "WABA ID não configurado nas settings da conexão.",
      );
      const data = await fetchJson<{ data?: Array<Record<string, unknown>> }>(
        fetchImpl,
        `${META_GRAPH_BASE}/${wabaId}/message_templates?limit=50`,
        metaHeaders({ headers: { Authorization: `Bearer ${token}` } }),
      );
      const templates = (data.data ?? []).map((item) => ({
        name: String(item.name ?? ""),
        language: String(item.language ?? "pt_BR"),
        status: String(item.status ?? "PENDING"),
        category: String(item.category ?? "UTILITY"),
      }));
      return ok({ templates });
    },

    // -----------------------------------------------------------------------
    // WhatsApp — Evolution API
    // -----------------------------------------------------------------------
    "whatsapp:whatsapp_evolution_send_text": async (params, runCtx) => {
      const apiKey = requireCredential(runCtx);
      const settings = settingsOf(runCtx);
      const base = requireHttpUrl(settings.evolutionUrl, "a URL da Evolution API").replace(/\/+$/, "");
      const instance = requireString(
        settings.evolutionInstance,
        "Instância da Evolution API não configurada.",
      );
      const to = normalizePhone(params.to);
      if (to.length < 10) throw new Error("Informe um número de WhatsApp válido com DDD.");
      const text = requireString(params.message, "Digite a mensagem antes de enviar.");
      const data = await fetchJson<{ key?: { id?: string } }>(
        fetchImpl,
        `${base}/message/sendText/${encodeURIComponent(instance)}`,
        {
          method: "POST",
          headers: { apikey: apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({ number: to, text }),
        },
      );
      return ok({ provider: "evolution", to, messageId: String(data.key?.id ?? "sent") });
    },

    "whatsapp:whatsapp_evolution_connection_state": async (_params, runCtx) => {
      const apiKey = requireCredential(runCtx);
      const settings = settingsOf(runCtx);
      const base = requireHttpUrl(settings.evolutionUrl, "a URL da Evolution API").replace(/\/+$/, "");
      const instance = requireString(
        settings.evolutionInstance,
        "Instância da Evolution API não configurada.",
      );
      const data = await fetchJson<Record<string, unknown>>(
        fetchImpl,
        `${base}/instance/connectionState/${encodeURIComponent(instance)}`,
        { headers: { apikey: apiKey } },
      );
      const inst = (data.instance as Record<string, unknown> | undefined) ?? {};
      return ok({ instance, state: String(inst.state ?? data.state ?? "unknown") });
    },
  };
}
