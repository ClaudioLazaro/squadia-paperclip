import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { squadiaRoutes } from "../routes/squadia/index.js";

const COMPANY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function fakeDb(companyIds: string[]) {
  return {
    select() {
      return {
        from() {
          const rows = companyIds.map((id) => ({ id }));
          return {
            then(resolve: (value: unknown) => unknown) {
              return Promise.resolve(rows).then(resolve);
            },
            where() {
              return { limit: async () => [] };
            },
          };
        },
      };
    },
    execute: async () => [],
  } as any;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

describe("SquadIA acceptance scenario: pizzeria owner with R$ 1.500 / 30 days", () => {
  let tmpDir: string;
  let app: express.Express;
  const headers = { "x-squadia-company-id": COMPANY };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "squadia-pizzaria-"));
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    vi.stubEnv("SQUADIA_CONTEXT_DIR", path.join(tmpDir, "legacy-context"));
    vi.stubEnv("SQUADIA_DISABLE_SCHEDULER", "1");
    vi.stubEnv("SQUADIA_DISABLE_PLUGIN_SYNC", "1");
    delete process.env.SQUADIA_SESSION_TOKEN;
    app = express();
    app.use(express.json());
    app.use("/api/squadia", squadiaRoutes(fakeDb([COMPANY])));

    const day = todayUtc();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/act_123?fields=currency,timezone_name") || url.includes("/act_123?fields=currency")) {
        return jsonResponse({ currency: "BRL", timezone_name: "America/Sao_Paulo" });
      }
      if (url.includes("/act_123/campaigns") && method === "POST") {
        return jsonResponse({ id: "5001" });
      }
      if (url.includes("/5001?fields=account_id,lifetime_budget,daily_budget,ads.limit")) {
        return jsonResponse({
          account_id: "123",
          lifetime_budget: "150000",
          daily_budget: "5000",
          ads: { data: [{ id: "70", status: "ACTIVE", effective_status: "ACTIVE" }] },
        });
      }
      if (url.includes("/5001") && method === "POST") {
        return jsonResponse({ success: true });
      }
      if (url.includes("/insights") && url.includes("level=ad")) {
        return jsonResponse({
          data: [
            {
              campaign_id: "5001", campaign_name: "Combo Família", objective: "OUTCOME_SALES",
              ad_id: "70", ad_name: "Anúncio Família", date_start: day, date_stop: day,
              spend: "60.00", clicks: "30", impressions: "1000",
            },
            {
              campaign_id: "5002", campaign_name: "Combo Variante", objective: "OUTCOME_SALES",
              ad_id: "71", ad_name: "Anúncio Variante", date_start: day, date_stop: day,
              spend: "90.00", clicks: "25", impressions: "1200",
            },
          ],
        });
      }
      if (url.includes("/insights")) {
        return jsonResponse({
          data: [{ spend: "150.00", impressions: "2200", clicks: "55", ctr: "2.5", cpc: "2.73", actions: [{ action_type: "lead", value: "16" }, { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "6" }, { action_type: "omni_purchase", value: "13" }] }],
        });
      }
      return jsonResponse({ error: { message: `unexpected ${method} ${url}` } }, 404);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function createApprovedApproval(input: {
    type: string; title: string; resourceType: string; resourceId: string;
    conditions: Record<string, unknown>; costCents?: number; preview?: Record<string, unknown>;
  }): Promise<string> {
    const created = await request(app).post("/api/squadia/agency/approvals").set(headers).send(input).expect(201);
    const id = created.body.approval.id as string;
    await request(app).post(`/api/squadia/agency/approvals/${id}/decide`).set(headers).send({ decision: "approve", note: "Aprovado no cenário de aceite" }).expect(200);
    return id;
  }

  it("walks the complete 23-step journey using mocks and test data without real spend", async () => {
    // 1) Business setup: nontechnical pizzeria owner fills the wizard context.
    await request(app).post("/api/squadia/context").set(headers).send({
      businessName: "Pizzaria do Bairro",
      segment: "Alimentação / delivery",
      description: "Pizzaria artesanal com entrega em 30 minutos",
      idealCustomer: "Famílias que pedem delivery à noite",
      location: "Morumbi, São Paulo",
      mainOfferName: "Combo Família",
      mainOfferPromise: "Pizza grande artesanal + borda grátis em 30 minutos",
      mainOfferPrice: "R$ 79",
      mainOfferGuarantee: "Se chegar fria, refazemos",
      toneOfVoice: "Direto, caloroso e informal",
    }).expect(200);
    await request(app).post("/api/squadia/integrations").set(headers).send({
      provider: "meta",
      values: { accessToken: "EAA-fixture", adAccountId: "act_123", pageId: "55", pixelId: "999", instagramAccountId: "ig_1" },
    }).expect(200);

    // 2) Diagnosis & strategy deliverable from the CEO/specialists.
    const strategy = await request(app).post("/api/squadia/agency/deliverables").set(headers).send({
      title: "Estratégia de aquisição 30 dias",
      type: "strategy",
      brief: "Definir posicionamento, canais e oferta para R$ 1.500 em 30 dias.",
      acceptanceCriteria: ["Posicionamento claro", "Canais definidos", "Meta mensurável"],
      content: { fields: { objective: "Vender combos para famílias", positioning: "Pizza artesanal quentinha em 30 minutos com borda grátis", channels: ["Meta Ads", "WhatsApp", "Landing"] } },
    }).expect(201);
    const strategyId = strategy.body.deliverable.id as string;

    // 3) Objective-driven project (R$ 1.500 / 30 days).
    const projectResponse = await request(app).post("/api/squadia/agency/projects").set(headers).send({
      name: "Combo Família — 30 dias",
      objective: "sales",
      offer: "Combo Família",
      audience: "Famílias que pedem delivery",
      location: "Morumbi, São Paulo",
      investmentCents: 150000,
      days: 30,
      planSummary: "Vender 40 combos em 30 dias com criativos, landing e acompanhamento de vendas confirmadas.",
      status: "awaiting_approval",
    }).expect(201);
    const projectId = projectResponse.body.project.id as string;

    // 4) Validate and approve the strategy through typed QA.
    const strategyValidated = await request(app).post(`/api/squadia/agency/deliverables/${strategyId}/validate`).set(headers).send({}).expect(200);
    expect(strategyValidated.body.deliverable.validation.status).toBe("passed");
    await request(app).post(`/api/squadia/agency/deliverables/${strategyId}/approve`).set(headers).send({}).expect(200);

    // 5) Final plan approval.
    const planApprovalId = await createApprovedApproval({
      type: "strategy",
      title: "Aprovar plano de 30 dias",
      resourceType: "project",
      resourceId: projectId,
      costCents: 150000,
      conditions: { mode: "plan", projectId, name: "Combo Família — 30 dias", objective: "sales", investmentCents: 150000, days: 30 },
      preview: { oferta: "Combo Família", investimento: "R$ 1.500", dias: 30 },
    });
    expect(planApprovalId).toBeTruthy();
    const projectPlanned = await request(app).get(`/api/squadia/agency/projects/${projectId}`).set(headers).expect(200);
    expect(projectPlanned.body.project.status).toBe("planned");

    // 6) Start execution.
    await request(app).post(`/api/squadia/agency/projects/${projectId}/transition`).set(headers).send({ action: "start" }).expect(200);

    // 7) Specialists produce copy, creative, video, landing, tracking and media plan.
    async function createDeliverable(payload: Record<string, unknown>) {
      const response = await request(app).post("/api/squadia/agency/deliverables").set(headers).send({ projectId, ...payload }).expect(201);
      return response.body.deliverable.id as string;
    }
    const copyId = await createDeliverable({
      title: "Copy da oferta", type: "copy",
      brief: "Copy do Combo Família para Meta Ads e landing.",
      acceptanceCriteria: ["Promessa", "Prova real", "CTA"],
      content: { fields: { headline: "Pizza artesanal quentinha em 30 minutos", body: "Combo Família com pizza grande artesanal, borda grátis e entrega rápida. Se chegar fria, refazemos.", cta: "Pedir meu combo agora" } },
    });
    const creativeId = await createDeliverable({
      title: "Criativo principal 1:1", type: "creative",
      brief: "Criativo com a família compartilhando a pizza na mesa.",
      acceptanceCriteria: ["Conceito", "Arquivo 1:1", "Revisão visual"],
      dependsOn: [copyId],
      content: { artifactIds: ["asset-creative-1"], fields: { concept: "Família reunida em volta da mesa com pizza quente", aspectRatio: "1:1" } },
      validationEvidence: { visualReview: true },
    });
    const videoId = await createDeliverable({
      title: "Vídeo 15s vertical", type: "video",
      brief: "Vídeo curto mostrando a borda e a entrega em 30 minutos.",
      acceptanceCriteria: ["Storyboard", "9:16", "Reprodução revisada"],
      dependsOn: [copyId],
      content: { artifactIds: ["asset-video-1"], fields: { durationSeconds: 15, storyboard: "0-3s pizza saindo do forno; 3-9s entrega na porta; 9-15s família comendo e CTA", aspectRatio: "9:16" } },
      validationEvidence: { playbackReviewed: true },
    });
    const landingId = await createDeliverable({
      title: "Landing do Combo Família", type: "landing",
      brief: "Landing com oferta, prova, formulário e rastreamento UTM.",
      acceptanceCriteria: ["CTA", "Mobile", "Rastreamento", "Acessibilidade"],
      dependsOn: [copyId, creativeId],
      content: { urls: ["https://pizzaria.example.com/combo"], fields: { url: "https://pizzaria.example.com/combo", cta: "Pedir meu combo", sections: ["Oferta", "Prova", "Formulário", "FAQ"] } },
      validationEvidence: { mobileChecked: true, trackingReady: true, accessibilityChecked: true },
    });
    const trackingId = await createDeliverable({
      title: "Plano de rastreamento", type: "tracking",
      brief: "UTMs, Pixel e eventos de conversão da landing e WhatsApp.",
      acceptanceCriteria: ["UTMs", "Eventos", "Verificação"],
      content: { fields: { events: ["page_view", "lead_submit", "whatsapp_click", "purchase"], utmSource: "meta", utmMedium: "paid_social", utmCampaign: "combo-familia" } },
      validationEvidence: { verified: true },
    });
    const mediaPlanId = await createDeliverable({
      title: "Plano de mídia", type: "media_plan",
      brief: "Distribuição de R$ 1.500 em 30 dias, público e mensuração.",
      acceptanceCriteria: ["Canais", "Orçamento", "Mensuração"],
      content: { fields: { channels: ["Meta Ads"], budgetCents: 150000, audience: "Famílias em Morumbi", measurement: "Custo por venda confirmada e receita atribuída" } },
    });

    // 8) Review images, video and landing (some start blocked by dependencies).
    expect((await request(app).get(`/api/squadia/agency/deliverables/${landingId}`).set(headers).expect(200)).body.deliverable.status).toBe("blocked");

    // 9) Request changes on the copy; impacted dependents (creative, video, landing) are flagged.
    await request(app).post(`/api/squadia/agency/deliverables/${copyId}/validate`).set(headers).send({}).expect(200);
    await request(app).post(`/api/squadia/agency/deliverables/${copyId}/approve`).set(headers).send({}).expect(200);
    const changes = await request(app).post(`/api/squadia/agency/deliverables/${copyId}/request-changes`).set(headers).send({ reason: "Destacar borda grátis já na primeira linha" }).expect(200);
    expect(changes.body.impactedDependents).toEqual(expect.arrayContaining([creativeId, videoId, landingId]));
    await request(app).post(`/api/squadia/agency/deliverables/${copyId}/patch`).set(headers).send({}).expect(404);
    await request(app).patch(`/api/squadia/agency/deliverables/${copyId}`).set(headers).send({
      content: { fields: { headline: "Pizza artesanal quentinha em 30 minutos + borda grátis", body: "Combo Família com pizza grande artesanal, borda grátis e entrega rápida. Se chegar fria, refazemos.", cta: "Pedir meu combo agora" } },
    }).expect(200);
    expect((await request(app).post(`/api/squadia/agency/deliverables/${copyId}/validate`).set(headers).send({}).expect(200)).body.deliverable.validation.status).toBe("passed");
    await request(app).post(`/api/squadia/agency/deliverables/${copyId}/approve`).set(headers).send({}).expect(200);

    // 10) Approve materials only after QA passes for each one.
    for (const id of [creativeId, videoId, landingId, trackingId, mediaPlanId]) {
      const validate = await request(app).post(`/api/squadia/agency/deliverables/${id}/validate`).set(headers).send({}).expect(200);
      expect(validate.body.deliverable.validation.status).toBe("passed");
      const approve = await request(app).post(`/api/squadia/agency/deliverables/${id}/approve`).set(headers).send({}).expect(200);
      expect(approve.body.deliverable.status).toBe("approved");
    }
    const projectBeforeCampaign = await request(app).get(`/api/squadia/agency/projects/${projectId}`).set(headers).expect(200);
    expect(projectBeforeCampaign.body.project.progress.percent).toBe(100);

    // 11) Configure campaign on Meta — created PAUSED and linked to the project.
    const campaign = await request(app).post("/api/squadia/meta/campaigns").set(headers).send({
      name: "Combo Família — Meta", objective: "whatsapp", dailyBudgetBrl: 50, projectId, idempotencyKey: "pizzaria-campaign-1",
    }).expect(200);
    expect(campaign.body.status).toBe("PAUSED");

    // 12) Validate tracking before activation.
    const tracking = await request(app).get(`/api/squadia/agency/deliverables/${trackingId}`).set(headers).expect(200);
    expect(tracking.body.deliverable.validation.status).toBe("passed");
    expect(tracking.body.deliverable.content.fields.utmCampaign).toBe("combo-familia");

    // 13) Approve budget/activation.
    const activationApproval = await createApprovedApproval({
      type: "campaign_activation",
      title: "Ativar campanha Combo Família",
      resourceType: "meta_campaign",
      resourceId: "5001",
      costCents: 150000,
      conditions: { mode: "activate", campaignId: "5001", active: true, approvedCents: 150000 },
      preview: { campanha: "Combo Família — Meta", orcamento: "R$ 1.500 total" },
    });

    // 14) Simulated publication/activation against mocked Meta (no real spend).
    await request(app).post("/api/squadia/meta/campaigns/5001/status").set(headers).send({
      active: true, approvedCents: 150000, approvalId: activationApproval, idempotencyKey: "pizzaria-activate-1",
    }).expect(200).expect({ status: "ACTIVE" });

    // 15) Receive and qualify leads.
    const createdLeads: Array<{ id: string; campaignId: string; variant: string }> = [];
    for (let i = 0; i < 8; i += 1) {
      const response = await request(app).post("/api/squadia/leads").set(headers).send({
        name: `Família Controle ${i}`,
        phone: `1199999000${i}`,
        attribution: { campaignId: "5001", adId: "70", variant: "controle", utmSource: "meta", utmCampaign: "combo-familia" },
      }).expect(201);
      createdLeads.push({ id: response.body.lead.id, campaignId: "5001", variant: "controle" });
    }
    for (let i = 0; i < 8; i += 1) {
      const response = await request(app).post("/api/squadia/leads").set(headers).send({
        name: `Família Variante ${i}`,
        phone: `1198888000${i}`,
        attribution: { campaignId: "5002", adId: "71", variant: "variante", utmSource: "meta", utmCampaign: "combo-familia" },
      }).expect(201);
      createdLeads.push({ id: response.body.lead.id, campaignId: "5002", variant: "variante" });
    }
    for (const lead of createdLeads.slice(0, 5)) {
      await request(app).patch(`/api/squadia/leads/${lead.id}`).set(headers).send({ status: "qualificado" }).expect(200);
    }

    // 16) Register confirmed sales (and one refunded sale to validate net revenue).
    const controlSales = createdLeads.filter((lead) => lead.variant === "controle").slice(0, 5);
    const variantSales = createdLeads.filter((lead) => lead.variant === "variante").slice(0, 8);
    for (const lead of controlSales) {
      await request(app).patch(`/api/squadia/leads/${lead.id}`).set(headers).send({ status: "ganho", saleCents: 7900 }).expect(200);
    }
    for (const [index, lead] of variantSales.entries()) {
      await request(app).patch(`/api/squadia/leads/${lead.id}`).set(headers).send({ status: "ganho", saleCents: 8900 }).expect(200);
      if (index === 0) {
        await request(app).patch(`/api/squadia/leads/${lead.id}`).set(headers).send({ status: "ganho", refundedCents: 900 }).expect(200);
      }
    }

    // 17) View conversions with deterministic attribution.
    const performanceView = await request(app).get("/api/squadia/meta/performance?datePreset=last_30d&touchModel=last&attributionWindowDays=30").set(headers).expect(200);
    expect(performanceView.body.totals).toMatchObject({ sales: 13, refundedCents: 900 });
    expect(performanceView.body.currency).toBe("BRL");
    expect(performanceView.body.attribution).toEqual({ touchModel: "last", windowDays: 30 });
    expect(performanceView.body.unknownOrigin.leadCount).toBe(0);

    // 18) Compare campaigns — only comparable rows with enough confirmed sales are ranked.
    expect(performanceView.body.campaigns).toHaveLength(2);
    expect(performanceView.body.campaigns.every((row: { sales: number; roas: number | null }) => row.sales >= 5 && row.roas !== null)).toBe(true);
    const best = performanceView.body.campaigns[0];
    expect(best.name).toBe("Combo Variante");

    // 19) Create and evaluate a controlled experiment for the best offer.
    const experimentResponse = await request(app).post("/api/squadia/agency/experiments").set(headers).send({
      name: "Oferta Combo: controle vs variante",
      hypothesis: "Combo com borda grátis destacada converte mais vendas.",
      primaryMetric: "sale_rate",
      variants: [
        { key: "controle", label: "Controle", isControl: true, weightPercent: 50 },
        { key: "variante", label: "Variante", isControl: false, weightPercent: 50 },
      ],
      minimumSamplePerVariant: 8,
      minimumDays: 1,
      maximumDays: 10,
      confidenceThreshold: 0.9,
      minimumRelativeLift: 0.1,
    }).expect(201);
    const experimentId = experimentResponse.body.experiment.id as string;
    await request(app).post(`/api/squadia/agency/experiments/${experimentId}/start`).set(headers).send({}).expect(200);
    const experimentFile = path.join(tmpDir, "squadia", "companies", COMPANY, "agency-experiments.json");
    const experimentRows = JSON.parse(fs.readFileSync(experimentFile, "utf8"));
    experimentRows[0].startAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    fs.writeFileSync(experimentFile, JSON.stringify(experimentRows));
    const evaluation = await request(app).get(`/api/squadia/agency/experiments/${experimentId}/evaluate`).set(headers).expect(200);
    expect(evaluation.body.evaluation.minimumSampleReached).toBe(true);
    expect(evaluation.body.evaluation.minimumDaysReached).toBe(true);
    expect(evaluation.body.evaluation.decision).toBe("winner");
    expect(evaluation.body.evaluation.winnerKey).toBe("variante");

    // 20) Recommendation carries evidence, risk and confidence.
    expect(evaluation.body.evaluation.recommendation.action).toBe("stop_winner");
    expect(evaluation.body.evaluation.recommendation.evidence.length).toBeGreaterThan(0);
    expect(evaluation.body.evaluation.recommendation.risk.length).toBeGreaterThan(10);
    expect(evaluation.body.evaluation.recommendation.confidence).toBeGreaterThanOrEqual(0.9);
    await request(app).post(`/api/squadia/agency/experiments/${experimentId}/complete`).set(headers).send({}).expect(200);

    // 21) Approve the simulated optimization (no real budget/campaign change is made).
    const optimizationApproval = await createApprovedApproval({
      type: "automation",
      title: "Aprovar otimização simulada: ampliar variante vencedora com borda grátis",
      resourceType: "experiment",
      resourceId: experimentId,
      conditions: { mode: "simulate", experimentId, variant: "variante", action: "duplicate_offer_copy" },
      preview: { recomendacao: evaluation.body.evaluation.recommendation.reason, risco: evaluation.body.evaluation.recommendation.risk },
    });
    const optimization = await request(app).get(`/api/squadia/agency/approvals/${optimizationApproval}`).set(headers).expect(200);
    expect(optimization.body.approval.status).toBe("approved");

    // 22) Executive report snapshot.
    const report = await request(app).post("/api/squadia/reports/generate").set(headers).send({ datePreset: "last_30d" }).expect(201);
    expect(report.body.report.meta).toMatchObject({ leads: 16, spend: 150 });
    const reports = await request(app).get("/api/squadia/reports").set(headers).expect(200);
    expect(reports.body.reports).toHaveLength(1);

    // 23) Save the learnings in company memory and confirm the consolidated agency overview.
    await request(app).post("/api/squadia/agency/memory").set(headers).send({
      kind: "result", title: "Melhor oferta validada — Combo Variante",
      content: "Variante com borda grátis destacada vendeu mais que o controle; manter como oferta principal e testar novo ângulo.",
      tags: ["combo-familia", "experimento", "resultado"],
    }).expect(201);
    const overview = await request(app).get("/api/squadia/agency/overview").set(headers).expect(200);
    expect(overview.body.projects.total).toBe(1);
    expect(overview.body.projects.active).toBe(1);
    expect(overview.body.deliverables.pending).toBe(0);
    expect(overview.body.memory.total).toBe(1);
    expect(overview.body.operations.unknown).toBe(0);
    const diagnostics = await request(app).get("/api/squadia/diagnostics").set(headers).expect(200);
    expect(diagnostics.body.resources.dataDirWritable).toBe(true);
    expect(diagnostics.body.counts).toMatchObject({ projects: 1, deliverables: 7, memoryEntries: 1 });
    expect(fs.existsSync(path.join(tmpDir, "squadia", "companies", COMPANY, "context", "memory.md"))).toBe(true);
  });
});
