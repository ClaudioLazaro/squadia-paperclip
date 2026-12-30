import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchMetaInsights } from "./providers.js";
import {
  createLead,
  loadLeads,
  updateLeadStatus,
  loadReports,
} from "./storage.js";
import {
  fetchPerformance,
  planSchema,
  prepareMedia,
  verifyActivation,
} from "./media-plan.js";
import { performance, type MediaRow } from "./performance.js";
import { configure, monitor } from "./monitor.js";
import { leadStatusSchema } from "./schemas.js";

vi.mock("../../home-paths.js", () => ({
  resolvePaperclipInstanceRoot: () => {
    throw Error("No global data");
  },
}));
let dir: string;
const http = vi.fn();
const row: MediaRow = {
  campaign_id: "11",
  campaign_name: "A",
  ad_id: "44",
  ad_name: "Criativo",
  date_start: "2026-12-01",
  date_stop: "2026-12-31",
  objective: "TRAFFIC",
  spend: "45.25",
  clicks: "90",
  impressions: "1000",
};
const input = {
  name: "Demo",
  destination: "https://example.org/form",
  images: ["https://example.org/a.png"],
  copy: "Teste",
  country: "BR",
  days: 7,
  cents: 10000,
  approved: true as const,
};
function respond(...values: unknown[]) {
  for (const v of values) http.mockResolvedValueOnce(Response.json(v));
}
const account = { currency: "BRL", timezone_name: "America/Sao_Paulo" };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "squadia-growth-"));
  vi.stubEnv("SQUADIA_DATA_DIR", dir);
  writeFileSync(
    join(dir, "squadia-integrations.json"),
    JSON.stringify({
      meta: { accessToken: "fixture", adAccountId: "123", pageId: "55" },
    }),
  );
  vi.stubGlobal("fetch", http.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it("separa compras, conversas e leads", async () => {
  respond(
    {
      data: [
        {
          spend: "90",
          actions: [
            { action_type: "lead", value: "3" },
            { action_type: "omni_purchase", value: "2" },
            {
              action_type:
                "onsite_conversion.messaging_conversation_started_7d",
              value: "9",
            },
          ],
        },
      ],
    },
    { data: [] },
    { data: [{ spend: 50 }] },
  );
  expect(await fetchMetaInsights("today")).toMatchObject({
    available: true,
    cpl: 30,
    leads: 3,
    purchases: 2,
    conversations: 9,
  });
  expect(await fetchMetaInsights("today")).toMatchObject({
    available: false,
    cpl: null,
  });
  expect(await fetchMetaInsights("today")).toMatchObject({
    available: true,
    cpl: null,
  });
});
it("mantém a origem, corrige o valor sem duplicar e reverte a venda", () => {
  const l = createLead({
    name: "Teste",
    attribution: { campaignId: "11", adId: "44", variant: "A" },
  });
  updateLeadStatus(l.id, "qualificado");
  updateLeadStatus(l.id, "ganho");
  const analyze = () =>
    performance(
      [row],
      loadLeads().map((x) => ({ ...x, createdAt: "2026-12-08T12:00:00Z" })),
      "UTC",
    );
  expect(analyze().campaigns[0]).toMatchObject({ missing: 1, roas: null });
  updateLeadStatus(l.id, "ganho", 999);
  updateLeadStatus(l.id, "ganho", 9050);
  expect(analyze().ads[0]).toMatchObject({
    sales: 1,
    qualified: 1,
    roas: 2,
    spend: 4525,
    revenue: 9050,
  });
  expect(analyze().variants[0]?.sales).toBe(1);
  updateLeadStatus(l.id, "perdido");
  expect(analyze().totals.revenue).toBe(0);
  expect(loadLeads()[0]?.sale?.voidedAt).toBeTruthy();
});
it("aplica o fuso da conta e separa os contatos não atribuídos", () => {
  const lead = createLead({ name: "Teste" });
  const result = performance(
    [row],
    [
      { ...lead, createdAt: "2026-12-01T01:00:00Z" },
      { ...lead, createdAt: "2027-01-01T01:00:00Z" },
    ],
    account.timezone_name,
  );
  expect(result.totals.unmatched).toBe(1);
  expect(result.campaigns[0]?.roas).toBeNull();
});
it("rejeita centavos fracionados, link local e autorização ausente", () => {
  expect(
    leadStatusSchema.safeParse({ status: "ganho", saleCents: 1.4 }).success,
  ).toBe(false);
  expect(planSchema.safeParse({ ...input, approved: false }).success).toBe(
    false,
  );
  expect(
    planSchema.safeParse({ ...input, destination: "http://localhost" }).success,
  ).toBe(false);
});
it("percorre páginas sem seguir URLs externas", async () => {
  respond(
    account,
    {
      data: [row],
      paging: { next: "https://example.org", cursors: { after: "next" } },
    },
    { data: [{ ...row, ad_id: "45" }] },
  );
  const result = await fetchPerformance("today");
  expect(result.totals.spend).toBe(9050);
  expect(http.mock.calls[2]?.[0]).toMatch(
    /^https:\/\/graph.facebook.com\/.*after=next/,
  );
});
it("cria campanha pausada e verifica o orçamento antes da ativação", async () => {
  respond(account, { id: "11" }, { id: "22" }, { id: "33" }, { id: "44" });
  expect(await prepareMedia(input)).toMatchObject({
    campaignId: "11",
    status: "PAUSED",
    ads: ["44"],
  });
  expect(JSON.parse(http.mock.calls[1]![1].body)).toMatchObject({
    status: "PAUSED",
    lifetime_budget: "10000",
  });
  expect(JSON.parse(http.mock.calls[3]![1].body).url_tags).toContain(
    "{{ad.id}}",
  );
  const remote = {
    account_id: "123",
    lifetime_budget: "10000",
    ads: {
      data: [
        { id: "44", status: "ACTIVE", effective_status: "CAMPAIGN_PAUSED" },
      ],
    },
  };
  respond(account, remote, account, remote);
  await expect(verifyActivation("11", 10000)).resolves.toBeUndefined();
  await expect(verifyActivation("11", 500)).rejects.toThrow(/orçamento/);
});
it("bloqueia ativação de uma preparação parcial", async () => {
  respond(account, { id: "11" }, { id: "22" }, {});
  await expect(prepareMedia(input)).rejects.toThrow(/incompleta/);
  await expect(verifyActivation("11", 10000)).rejects.toThrow(/incompleta/);
});
it("não envia orçamento em outra moeda", async () => {
  respond({ currency: "USD" });
  await expect(prepareMedia(input)).rejects.toThrow(/reais/);
  expect(http).toHaveBeenCalledTimes(1);
});
it("limita a pausa às regras aprovadas e evita relatório duplicado", async () => {
  configure({ weekly: true, limits: [{ id: "11", cents: 4500 }] });
  respond(
    account,
    { data: [row] },
    { account_id: "123", status: "ACTIVE" },
    { success: true },
    account,
    { data: [row] },
  );
  const now = Date.now();
  await monitor(now);
  expect(JSON.parse(http.mock.calls[3]![1].body)).toEqual({ status: "PAUSED" });
  expect(loadReports()).toHaveLength(1);
  configure({ weekly: true, limits: [] });
  await monitor(now + 400000);
  expect(loadReports()).toHaveLength(1);
  expect(http).toHaveBeenCalledTimes(6);
});
