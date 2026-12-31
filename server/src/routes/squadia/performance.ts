import type { Lead, LeadAttribution } from "./types.js";

export type MediaRow = {
  campaign_id: string;
  campaign_name: string;
  objective: string;
  ad_id: string;
  ad_name: string;
  date_start: string;
  date_stop: string;
  spend: string;
  clicks: string;
  impressions: string;
};

export interface PerformanceOptions {
  /** Attribution model across recorded touchpoints. Defaults to last touch. */
  touchModel?: "first" | "last";
  /** Touchpoints older than this many days before the lead are ignored. */
  attributionWindowDays?: number;
}

function resolveLeadAttribution(lead: Lead, options: PerformanceOptions): LeadAttribution {
  const touchModel = options.touchModel === "first" ? "first" : "last";
  const windowDays = options.attributionWindowDays;
  const leadTime = Date.parse(lead.createdAt);
  const touchpoints = Array.isArray(lead.touchpoints) ? lead.touchpoints : [];
  if (touchpoints.length === 0) return lead.attribution ?? {};
  const eligible = touchpoints.filter((touch) => {
    if (!Number.isFinite(windowDays) || !windowDays || windowDays <= 0) return true;
    if (!touch.at || !Number.isFinite(leadTime)) return true;
    const at = Date.parse(touch.at);
    if (!Number.isFinite(at)) return true;
    return at <= leadTime && leadTime - at <= windowDays * 86_400_000;
  });
  const ordered = eligible
    .map((touch, index) => ({ touch, index, at: touch.at ? Date.parse(touch.at) : Number.NaN }))
    .sort((a, b) => {
      if (Number.isFinite(a.at) && Number.isFinite(b.at) && a.at !== b.at) return a.at - b.at;
      return a.index - b.index;
    })
    .map((entry) => entry.touch);
  const selected = touchModel === "first" ? ordered[0] : ordered[ordered.length - 1];
  if (!selected) return {};
  return { ...(lead.attribution ?? {}), ...selected };
}

function confirmedSale(lead: Lead): boolean {
  return Boolean(lead.sale && !lead.sale.voidedAt && !lead.sale.canceledAt);
}

function saleNetCents(lead: Lead): number {
  if (!lead.sale || !confirmedSale(lead)) return 0;
  const refunded = Math.max(0, Math.min(lead.sale.cents, Math.round(lead.sale.refundedCents ?? 0)));
  return lead.sale.cents - refunded;
}

export function performance(rows: MediaRow[], leads: Lead[], timeZone: string, options: PerformanceOptions = {}) {
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const start = rows[0]?.date_start;
  const end = rows[0]?.date_stop;
  const touchModel = options.touchModel === "first" ? "first" : "last";
  const attributionWindowDays = Number.isFinite(options.attributionWindowDays) && (options.attributionWindowDays ?? 0) > 0
    ? Math.trunc(options.attributionWindowDays!)
    : null;
  const attributed = new Map<Lead, LeadAttribution>();
  const attributionOf = (lead: Lead) => {
    let value = attributed.get(lead);
    if (!value) {
      value = resolveLeadAttribution(lead, { touchModel, attributionWindowDays: attributionWindowDays ?? undefined });
      attributed.set(lead, value);
    }
    return value;
  };
  const cohort = leads.filter((l) => {
    const t = Date.parse(l.createdAt);
    if (!Number.isFinite(t) || !start || !end) return false;
    const d = date.format(t);
    return d >= start && d <= end;
  });
  const ids = new Set(rows.map((r) => r.campaign_id));
  const matched = cohort.filter((l) => ids.has(attributionOf(l).campaignId ?? ""));
  function summarize(group: Lead[]) {
    const won = group.filter((l) => l.status === "ganho");
    const confirmed = won.filter((l) => confirmedSale(l));
    const sales = confirmed.length;
    const grossRevenue = confirmed.reduce((n, l) => n + l.sale!.cents, 0);
    const refundedCents = confirmed.reduce((n, l) => n + Math.max(0, Math.min(l.sale!.cents, Math.round(l.sale!.refundedCents ?? 0))), 0);
    const revenue = confirmed.reduce((n, l) => n + saleNetCents(l), 0);
    const refunds = confirmed.filter((l) => (l.sale!.refundedCents ?? 0) > 0).length;
    const canceled = won.filter((l) => Boolean(l.sale?.canceledAt)).length;
    return {
      contacts: group.length,
      qualified: group.filter((l) => l.qualifiedAt || l.status === "qualificado").length,
      sales,
      missing: won.length - sales,
      canceled,
      refunds,
      refundedCents,
      grossRevenue,
      revenue,
      netRevenue: revenue,
      conversion: group.length ? sales / group.length : null,
    };
  }
  function by(key: "campaign_id" | "ad_id") {
    const groups = new Map<string, MediaRow[]>();
    for (const row of rows) {
      if (
        !row[key] ||
        !row.campaign_id ||
        row.date_start !== start ||
        row.date_stop !== end ||
        !Number.isFinite(Number(row.spend)) ||
        Number(row.spend) < 0
      )
        throw new Error("Dados da Meta incompletos.");
      const group = groups.get(row[key]) ?? [];
      group.push(row);
      groups.set(row[key], group);
    }
    return Array.from(groups, ([id, items]) => {
      const first = items[0]!;
      const contacts = matched.filter((l) => {
        const attribution = attributionOf(l);
        return attribution.campaignId === first.campaign_id && (key === "campaign_id" || attribution.adId === id);
      });
      const stats = summarize(contacts);
      const spend = items.reduce((n, r) => n + Math.round(Number(r.spend) * 100), 0);
      const clicks = items.reduce((n, r) => n + Number(r.clicks || 0), 0);
      return {
        id,
        name: key === "campaign_id" ? first.campaign_name : first.ad_name,
        objective: first.objective,
        campaign: first.campaign_name,
        spend,
        clicks,
        ...stats,
        cpa: stats.sales && !stats.missing ? spend / stats.sales : null,
        roas: spend && !stats.missing && stats.contacts ? stats.revenue / spend : null,
      };
    }).sort((a, b) => (b.roas ?? -1) - (a.roas ?? -1));
  }
  const campaigns = by("campaign_id");
  const grouped = new Map<string, Lead[]>();
  for (const l of matched) {
    const a = attributionOf(l);
    if (!a.variant) continue;
    const key = JSON.stringify([a.campaignId, a.page, a.variant]);
    const list = grouped.get(key) ?? [];
    list.push(l);
    grouped.set(key, list);
  }
  const variants = Array.from(grouped, ([key, list]) => {
    const a = attributionOf(list[0]!);
    return { key, page: a.page, campaignId: a.campaignId, variant: a.variant, ...summarize(list) };
  });
  const ads = by("ad_id");
  const unmatchedLeads = cohort.filter((lead) => !ids.has(attributionOf(lead).campaignId ?? ""));
  return {
    start,
    end,
    timeZone,
    currency: "BRL",
    attribution: { touchModel, windowDays: attributionWindowDays },
    refreshedAt: new Date().toISOString(),
    campaigns,
    ads,
    missingAds: matched.length - ads.reduce((n, r) => n + r.contacts, 0),
    variants,
    unknownOrigin: {
      leadCount: unmatchedLeads.length,
      leadIds: unmatchedLeads.slice(0, 50).map((lead) => lead.id),
      fullyUnknown: unmatchedLeads.filter((lead) => {
        const a = attributionOf(lead);
        return !a.campaignId && !a.channel && !a.utmSource && !a.page;
      }).length,
    },
    totals: {
      ...summarize(matched),
      spend: campaigns.reduce((n, c) => n + c.spend, 0),
      unmatched: cohort.length - matched.length,
    },
  };
}
