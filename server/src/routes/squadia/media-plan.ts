import fs from "node:fs";
import path from "node:path";
import { resolveSquadiaDataDir, writeFileAtomic } from "./storage.js";
import { z } from "zod";
import { SquadiaError } from "./errors.js";
import { META_GRAPH_BASE } from "./types.js";
import { loadIntegrations, loadLeads, appendAudit } from "./storage.js";
import { metaFetchJson, requireMeta, META_DATE_PRESETS } from "./providers.js";
import { performance, type MediaRow } from "./performance.js";

const publicUrl = z
  .string()
  .url()
  .max(2048)
  .refine((s) => {
    const u = new URL(s);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.hostname.includes(".") &&
      !/(^localhost$|\.local$|\.localhost$|^\d+\.\d+\.\d+\.\d+$)/i.test(
        u.hostname,
      )
    );
  }, "Use uma URL HTTPS pública.");
export const planSchema = z.object({
  name: z.string().trim().min(2).max(150),
  copy: z.string().trim().min(3).max(2000),
  destination: publicUrl,
  images: z.array(publicUrl).min(1).max(2),
  days: z.number().int().min(1).max(90),
  cents: z.number().int().min(500).max(100000000),
  country: z.string().regex(/^[A-Z]{2}$/),
  approved: z.literal(true),
});
async function account() {
  const cfg = loadIntegrations();
  const { accountId } = requireMeta(cfg);
  const base = META_GRAPH_BASE + "/" + accountId;
  const info = await metaFetchJson(
    base + "?fields=currency,timezone_name",
    {},
    cfg,
  );
  if (info.currency !== "BRL")
    throw new SquadiaError(
      400,
      "Selecione uma conta em reais para comparar ou investir em BRL.",
    );
  return { cfg, base, zone: String(info.timezone_name || "") };
}

export async function fetchPerformance(
  preset: string,
  options: { touchModel?: "first" | "last"; attributionWindowDays?: number } = {},
) {
  if (!(META_DATE_PRESETS as readonly string[]).includes(preset))
    throw new SquadiaError(400, "Período inválido.");
  const touchModel = options.touchModel === "first" ? "first" : "last";
  const attributionWindowDays = options.attributionWindowDays && Number.isFinite(options.attributionWindowDays)
    ? Math.max(1, Math.min(180, Math.trunc(options.attributionWindowDays)))
    : undefined;
  const { cfg, base, zone } = await account();
  if (!zone) throw new SquadiaError(502, "Fuso da conta indisponível.");
  const url =
    base +
    "/insights?level=ad&fields=campaign_id,campaign_name,objective,ad_id,ad_name,date_start,date_stop,spend,clicks,impressions&limit=500&date_preset=" +
    preset;
  const rows: MediaRow[] = [];
  let cursor = "";
  for (let i = 0; i < 50; i++) {
    const page = await metaFetchJson<{
      data: MediaRow[];
      paging?: { next?: string; cursors?: { after?: string } };
    }>(url + cursor, {}, cfg);
    rows.push(...page.data);
    if (!page.paging?.next) return performance(rows, loadLeads(), zone, { touchModel, attributionWindowDays });
    if (!page.paging.cursors?.after) break;
    cursor = "&after=" + encodeURIComponent(page.paging.cursors.after);
  }
  throw new SquadiaError(
    502,
    "Consulta incompleta. Selecione um período menor.",
  );
}

function receipt(id: string) {
  if (!/^\d+$/.test(id)) throw new SquadiaError(400, "ID inválido.");
  return path.join(resolveSquadiaDataDir(), "media-" + id + ".json");
}
export async function verifyActivation(id: string, expected: number) {
  const file = receipt(id);
  const saved = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : null;
  if (saved && !saved.ready)
    throw new SquadiaError(
      409,
      "Preparação incompleta. Revise os anúncios na Meta.",
    );
  const { cfg } = await account();
  const campaign = await metaFetchJson(
    META_GRAPH_BASE +
      "/" +
      id +
      "?fields=account_id,lifetime_budget,daily_budget,ads.limit(100){id,status,effective_status}",
    {},
    cfg,
  );
  const ads = campaign.ads as
    | {
        data?: Array<{ id: string; status: string; effective_status: string }>;
        paging?: { next?: string };
      }
    | undefined;
  if (
    "act_" + campaign.account_id !== requireMeta(cfg).accountId ||
    Number(campaign.lifetime_budget || campaign.daily_budget) !== expected ||
    (saved && saved.cents !== expected)
  ) {
    throw new SquadiaError(
      409,
      "Verifique a conta e o orçamento na Meta antes de ativar.",
    );
  }
  const eligible =
    ads?.data?.filter(
      (ad) =>
        ad.status === "ACTIVE" &&
        !["DISAPPROVED", "WITH_ISSUES", "ARCHIVED", "DELETED"].includes(
          ad.effective_status,
        ),
    ) ?? [];
  if (
    !eligible.length ||
    ads?.paging?.next ||
    (saved &&
      (saved.ads.length !== eligible.length ||
        eligible.some((ad) => !saved.ads.includes(ad.id))))
  )
    throw new SquadiaError(
      409,
      "Confira os anúncios ativos e as pendências na Meta.",
    );
}
const pending = new Set<string>();
export async function prepareMedia(input: z.infer<typeof planSchema>) {
  const { cfg, base } = await account();
  const page = cfg.meta.pageId.trim();
  if (!page)
    throw new SquadiaError(400, "Conecte a página do Facebook em Conexões.");
  if (pending.has(base))
    throw new SquadiaError(409, "Já existe uma campanha em preparação.");
  pending.add(base);
  let campaignId = "";
  async function create(resource: string, payload: Record<string, unknown>) {
    const result = await metaFetchJson(
      base + "/" + resource,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      cfg,
    );
    if (typeof result.id !== "string" || !result.id)
      throw new SquadiaError(502, "A Meta não confirmou a criação.");
    appendAudit("media." + resource, { id: result.id, campaignId });
    return result.id;
  }
  try {
    campaignId = await create("campaigns", {
      name: input.name,
      objective: "OUTCOME_TRAFFIC",
      status: "PAUSED",
      special_ad_categories: [],
      buying_type: "AUCTION",
      lifetime_budget: String(input.cents),
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    });
    writeFileAtomic(receipt(campaignId), JSON.stringify({ ready: false }));
    const start = Date.now() + 10 * 60_000;
    const adset = await create("adsets", {
      campaign_id: campaignId,
      name: input.name,
      billing_event: "IMPRESSIONS",
      optimization_goal: "LINK_CLICKS",
      status: "ACTIVE",
      start_time: new Date(start).toISOString(),
      end_time: new Date(start + input.days * 86400000).toISOString(),
      targeting: {
        geo_locations: { countries: [input.country] },
        targeting_automation: { advantage_audience: 0 },
      },
    });
    const ads: string[] = [];
    for (const [index, image] of input.images.entries()) {
      const name = input.name + " · " + (index === 0 ? "A" : "B");
      const dest = new URL(input.destination);
      for (const key of [
        "utm_campaign",
        "utm_term",
        "utm_content",
        "utm_medium",
        "utm_source",
      ])
        dest.searchParams.delete(key);
      const creative = await create("adcreatives", {
        name,
        url_tags:
          "utm_source=meta&utm_medium=paid_social&utm_campaign={{campaign.id}}&utm_term={{adset.id}}&utm_content={{ad.id}}",
        object_story_spec: {
          page_id: page,
          link_data: {
            link: dest.href,
            message: input.copy,
            picture: image,
            call_to_action: { type: "LEARN_MORE" },
          },
        },
      });
      ads.push(
        await create("ads", {
          name,
          adset_id: adset,
          creative: { creative_id: creative },
          status: "ACTIVE",
        }),
      );
    }
    writeFileAtomic(
      receipt(campaignId),
      JSON.stringify({ ready: true, cents: input.cents, ads }),
    );
    appendAudit("media.prepared", { campaignId, ads, cents: input.cents });
    return { campaignId, ads, status: "PAUSED" };
  } catch (e) {
    if (campaignId) {
      appendAudit("media.incomplete", { campaignId });
      throw new SquadiaError(
        502,
        "Campanha " +
          campaignId +
          " incompleta e pausada. Revise na Meta antes de repetir. " +
          (e instanceof Error ? e.message : ""),
      );
    }
    throw e;
  } finally {
    pending.delete(base);
  }
}
