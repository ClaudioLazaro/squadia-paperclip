import type { Lead } from "./types.js";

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
export function performance(rows: MediaRow[], leads: Lead[], timeZone: string) {
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const start = rows[0]?.date_start;
  const end = rows[0]?.date_stop;
  const cohort = leads.filter((l) => {
    const t = Date.parse(l.createdAt);
    if (!Number.isFinite(t) || !start || !end) return false;
    const d = date.format(t);
    return d >= start && d <= end;
  });
  const ids = new Set(rows.map((r) => r.campaign_id));
  const matched = cohort.filter((l) => ids.has(l.attribution?.campaignId ?? ""));
  function summarize(group: Lead[]) {
    const won = group.filter((l) => l.status === "ganho");
    const confirmed = won.filter((l) => l.sale && !l.sale.voidedAt);
    const sales = confirmed.length;
    const revenue = confirmed.reduce((n, l) => n + l.sale!.cents, 0);
    return {
      contacts: group.length,
      qualified: group.filter((l) => l.qualifiedAt || l.status === "qualificado").length,
      sales,
      missing: won.length - sales,
      revenue,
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
      const contacts = matched.filter(
        (l) =>
          l.attribution?.campaignId === first.campaign_id &&
          (key === "campaign_id" || l.attribution?.adId === id),
      );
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
    const a = l.attribution;
    if (!a?.variant) continue;
    const key = JSON.stringify([a.campaignId, a.page, a.variant]);
    const list = grouped.get(key) ?? [];
    list.push(l);
    grouped.set(key, list);
  }
  const variants = Array.from(grouped, ([key, list]) => {
    const a = list[0]!.attribution!;
    return { key, page: a.page, campaignId: a.campaignId, variant: a.variant, ...summarize(list) };
  });
  const ads = by("ad_id");
  return {
    start,
    end,
    timeZone,
    refreshedAt: new Date().toISOString(),
    campaigns,
    ads,
    missingAds: matched.length - ads.reduce((n, r) => n + r.contacts, 0),
    variants,
    totals: {
      ...summarize(matched),
      spend: campaigns.reduce((n, c) => n + c.spend, 0),
      unmatched: cohort.length - matched.length,
    },
  };
}
