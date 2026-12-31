import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { squadiaRoutes } from "../routes/squadia.js";
import { loadBusinessContext, loadIntegrations } from "../routes/squadia/storage.js";
import { resetOAuthStates } from "../routes/squadia/oauth.js";
import { pluginAppGalleryKey, pluginGalleryKey } from "../routes/squadia/plugin-sync.js";

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/squadia", squadiaRoutes());
  return app;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function writeIntegrationsFile(partial: Record<string, unknown>) {
  fs.writeFileSync(
    path.join(process.env.SQUADIA_DATA_DIR as string, "squadia-integrations.json"),
    JSON.stringify(partial),
  );
}

type FetchCall = { url: string; init?: RequestInit };
function stubFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call);
  });
  vi.stubGlobal("fetch", mock);
  return calls;
}


async function approvedAction(
  app: express.Express,
  input: {
    type: string;
    title: string;
    resourceType: string;
    resourceId: string;
    conditions: Record<string, unknown>;
    costCents?: number;
  },
): Promise<string> {
  const created = await request(app)
    .post("/api/squadia/agency/approvals")
    .send(input)
    .expect(201);
  const id = created.body.approval.id as string;
  await request(app)
    .post(`/api/squadia/agency/approvals/${id}/decide`)
    .send({ decision: "approve", note: "aprovação de teste" })
    .expect(200);
  return id;
}

describe("SquadIA API", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "squadia-test-"));
    process.env.SQUADIA_DATA_DIR = tmpDir;
    process.env.SQUADIA_CONTEXT_DIR = path.join(tmpDir, "context");
    delete process.env.SQUADIA_SYNC_ENV;
    process.env.SQUADIA_DISABLE_SCHEDULER = "1";
    process.env.SQUADIA_DISABLE_PLUGIN_SYNC = "1";
    delete process.env.SQUADIA_SESSION_TOKEN;
    delete process.env.SQUADIA_MASTER_KEY;
    for (const key of [
      "META_ACCESS_TOKEN",
      "META_AD_ACCOUNT_ID",
      "WHATSAPP_ACCESS_TOKEN",
      "CRM_API_KEY",
      "CRM_WEBHOOK_URL",
      "GOOGLE_ADS_ACCESS_TOKEN",
      "GA4_ACCESS_TOKEN",
    ]) {
      delete process.env[key];
    }
    resetOAuthStates();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe("plugin sync helpers", () => {
    it("namespaces plugin connector gallery keys like Paperclip does", () => {
      expect(pluginAppGalleryKey("meta-ads")).toBe(
        "plugin-737175616469612e6d6574612d737461636b-meta-ads",
      );
      expect(pluginAppGalleryKey("instagram")).toBe(
        "plugin-737175616469612e6d6574612d737461636b-instagram",
      );
      expect(pluginAppGalleryKey("whatsapp")).toBe(
        "plugin-737175616469612e6d6574612d737461636b-whatsapp",
      );
      expect(pluginGalleryKey("squadia.creative-engine", "default")).toBe(
        "plugin-737175616469612e63726561746976652d656e67696e65-default",
      );
    });
  });

  describe("context and wizard", () => {
    it("starts empty and saves business context to JSON + markdown", async () => {
      const app = makeApp();
      const initial = await request(app).get("/api/squadia/state").expect(200);
      expect(initial.body.wizardCompleted).toBe(false);
      expect(initial.body.businessContext.businessName).toBe("");

      const saved = await request(app)
        .post("/api/squadia/context")
        .send({
          businessName: "Clínica Sorriso",
          segment: "Odontologia",
          goal90Days: "Dobrar agendamentos",
          painPoints: "Medo de dor; Pouco tempo; Preço confuso",
          mainOfferName: "Avaliação 3D",
        })
        .expect(200);
      expect(saved.body.wizardCompleted).toBe(true);
      expect(saved.body.businessContext.painPoints).toBe("Medo de dor; Pouco tempo; Preço confuso");

      const ctxDir = process.env.SQUADIA_CONTEXT_DIR as string;
      expect(fs.existsSync(path.join(ctxDir, "business.md"))).toBe(true);
      expect(fs.readFileSync(path.join(ctxDir, "business.md"), "utf-8")).toContain(
        "**Nome do negócio:** Clínica Sorriso",
      );
      const audience = fs.readFileSync(path.join(ctxDir, "audience.md"), "utf-8");
      expect(audience).toContain("**Dor principal 1:** Medo de dor");
      expect(audience).toContain("**Dor principal 3:** Preço confuso");
      expect(fs.existsSync(path.join(tmpDir, "squadia-context.json"))).toBe(true);

      const state = await request(app).get("/api/squadia/state").expect(200);
      expect(state.body.wizardCompleted).toBe(true);
      expect(state.body.businessContext.mainOfferName).toBe("Avaliação 3D");
    });

    it("falls back to parsing legacy markdown files when no context JSON exists", async () => {
      const ctxDir = process.env.SQUADIA_CONTEXT_DIR as string;
      fs.mkdirSync(ctxDir, { recursive: true });
      fs.writeFileSync(
        path.join(ctxDir, "business.md"),
        "- **Nome do negócio:** Loja Antiga\n- **Segmento / nicho:** Varejo\n",
      );
      fs.writeFileSync(path.join(ctxDir, "audience.md"), "- **Dor principal 1:** Preço alto\n");
      fs.writeFileSync(path.join(ctxDir, "offers.md"), "- **Nome da oferta:** Plano X\n");

      const ctx = loadBusinessContext();
      expect(ctx.isConfigured).toBe(true);
      expect(ctx.businessName).toBe("Loja Antiga");
      expect(ctx.segment).toBe("Varejo");
      expect(ctx.painPoints).toBe("Preço alto");
      expect(ctx.mainOfferName).toBe("Plano X");
    });

    it("treats placeholder markdown as not configured", async () => {
      const ctxDir = process.env.SQUADIA_CONTEXT_DIR as string;
      fs.mkdirSync(ctxDir, { recursive: true });
      fs.writeFileSync(
        path.join(ctxDir, "business.md"),
        "- **Nome do negócio:** {{nome_negocio}}\n",
      );
      expect(loadBusinessContext().isConfigured).toBe(false);
    });
  });

  describe("integrations", () => {
    it("normalizes ad account, keeps secrets when blank and never returns them", async () => {
      const app = makeApp();
      const saved = await request(app)
        .post("/api/squadia/integrations")
        .send({
          provider: "meta",
          values: { accessToken: "EAA-secret-token", adAccountId: "123-456", instagramAccountId: "ig1" },
        })
        .expect(200);
      expect(saved.body.integrationsStatus.metaConfigured).toBe(true);
      expect(saved.body.integrationsStatus.instagramConfigured).toBe(true);
      expect(saved.body.maskedConfig.metaAdAccountId).toBe("act_123456");
      expect(saved.body.maskedConfig.metaHasToken).toBe(true);
      expect(JSON.stringify(saved.body)).not.toContain("EAA-secret-token");

      // Blank token on a later save must keep the stored secret.
      const updated = await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "meta", values: { accessToken: "", adAccountId: "act_999" } })
        .expect(200);
      expect(updated.body.maskedConfig.metaAdAccountId).toBe("act_999");
      expect(updated.body.maskedConfig.metaHasToken).toBe(true);
      expect(loadIntegrations().meta.accessToken).toBe("EAA-secret-token");
    });

    it("encrypts secrets at rest when SQUADIA_MASTER_KEY is set", async () => {
      process.env.SQUADIA_MASTER_KEY = "a".repeat(64);
      const app = makeApp();
      await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "meta", values: { accessToken: "super-secret", adAccountId: "1" } })
        .expect(200);

      const raw = fs.readFileSync(path.join(tmpDir, "squadia-integrations.json"), "utf-8");
      expect(raw).not.toContain("super-secret");
      expect(raw).toContain("enc:v1:");
      expect(loadIntegrations().meta.accessToken).toBe("super-secret");

      // Without the master key the encrypted secret decrypts to empty (not leaked).
      delete process.env.SQUADIA_MASTER_KEY;
      expect(loadIntegrations().meta.accessToken).toBe("");
    });

    it("rejects invalid URLs and unknown providers", async () => {
      const app = makeApp();
      const badUrl = await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "crm", values: { provider: "webhook", webhookUrl: "javascript:alert(1)" } })
        .expect(400);
      expect(badUrl.body.error).toMatch(/http/i);

      const badProvider = await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "nope", values: {} })
        .expect(400);
      expect(badProvider.body.error).toContain("Provedor desconhecido");
    });

    it("saves OAuth app credentials without marking providers as connected", async () => {
      const app = makeApp();
      const res = await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "oauth_google", values: { clientId: "cid", clientSecret: "csecret" } })
        .expect(200);
      expect(res.body.integrationsStatus.connectedCount).toBe(0);
      expect(res.body.maskedConfig.oauthGoogleClientId).toBe("cid");
      expect(res.body.maskedConfig.oauthGoogleHasSecret).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain("csecret");
    });

    it("generates and persists a lead webhook key", async () => {
      const app = makeApp();
      const state = await request(app).get("/api/squadia/state").expect(200);
      const key = state.body.maskedConfig.leadWebhookKey as string;
      expect(key.length).toBeGreaterThanOrEqual(16);
      const state2 = await request(app).get("/api/squadia/state").expect(200);
      expect(state2.body.maskedConfig.leadWebhookKey).toBe(key);
    });
  });

  describe("process environment and .env", () => {
    it("exposes persisted secrets to agent processes in memory without writing plaintext .env", async () => {
      process.env.PAPERCLIP_HOME = path.join(tmpDir, "paperclip-home");
      process.env.PAPERCLIP_CONFIG = path.join(tmpDir, "paperclip-home", "config.json");
      writeIntegrationsFile({
        meta: { accessToken: "secret-in-memory", adAccountId: "act_1" },
      });

      const app = makeApp();
      expect(process.env.META_ACCESS_TOKEN).toBe("secret-in-memory");
      expect(process.env.META_AD_ACCOUNT_ID).toBe("act_1");

      // Saving again updates the process env but must not create any .env file.
      await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "meta", values: { accessToken: "rotated-secret", adAccountId: "act_2" } })
        .expect(200);
      expect(process.env.META_ACCESS_TOKEN).toBe("rotated-secret");

      const envFiles: string[] = [];
      const stack = [tmpDir];
      while (stack.length) {
        const current = stack.pop() as string;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) stack.push(full);
          else if (entry.name === ".env") envFiles.push(full);
        }
      }
      expect(envFiles).toEqual([]);
    });

    it("writes the legacy .env mirror only when explicitly opted in", async () => {
      process.env.PAPERCLIP_HOME = path.join(tmpDir, "paperclip-home");
      process.env.PAPERCLIP_CONFIG = path.join(tmpDir, "paperclip-home", "config.json");
      process.env.SQUADIA_SYNC_ENV = "1";
      const app = makeApp();
      await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "meta", values: { accessToken: "mirror-secret", adAccountId: "act_1" } })
        .expect(200);

      const envFiles: string[] = [];
      const stack = [tmpDir];
      while (stack.length) {
        const current = stack.pop() as string;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) stack.push(full);
          else if (entry.name === ".env") envFiles.push(full);
        }
      }
      expect(envFiles).toHaveLength(1);
      expect(fs.readFileSync(envFiles[0], "utf-8")).toContain("META_ACCESS_TOKEN=mirror-secret");
    });
  });

  describe("session token guard", () => {
    it("requires the session token except for public callback/webhook paths", async () => {
      process.env.SQUADIA_SESSION_TOKEN = "tok-123";
      const app = makeApp();

      await request(app).get("/api/squadia/state").expect(401);
      await request(app).get("/api/squadia/state").set("x-squadia-token", "wrong").expect(401);
      await request(app).get("/api/squadia/state").set("x-squadia-token", "tok-123").expect(200);
      await request(app).get("/api/squadia/state?token=tok-123").expect(200);
      await request(app).get("/api/squadia/state").set("Cookie", "squadia_session=tok-123").expect(200);
      await request(app).get("/api/squadia/state").set("Cookie", "squadia_session=wrong").expect(401);

      // Webhook path skips the session guard but still enforces its own key.
      await request(app)
        .post("/api/squadia/webhooks/lead")
        .send({ name: "X" })
        .expect(401);
    });
  });

  describe("leads", () => {
    it("creates, lists and updates leads; webhook requires the shared key", async () => {
      const app = makeApp();
      const state = await request(app).get("/api/squadia/state").expect(200);
      const key = state.body.maskedConfig.leadWebhookKey as string;

      const created = await request(app)
        .post("/api/squadia/leads")
        .send({ name: "Maria", phone: "(11) 99999-8888", message: "Quero orçamento" })
        .expect(201);
      expect(created.body.lead.status).toBe("novo");
      expect(created.body.lead.source).toBe("manual");

      await request(app).post("/api/squadia/leads").send({ message: "sem contato" }).expect(400);

      const viaWebhook = await request(app)
        .post(`/api/squadia/webhooks/lead?key=${key}`)
        .send({ name: "João", email: "joao@example.com", source: "meta-forms" })
        .expect(201);
      expect(viaWebhook.body.ok).toBe(true);

      await request(app)
        .post("/api/squadia/webhooks/lead?key=wrong")
        .send({ name: "Intruso", email: "x@example.com" })
        .expect(401);

      const list = await request(app).get("/api/squadia/leads").expect(200);
      expect(list.body.leads).toHaveLength(2);
      expect(list.body.leads[0].name).toBe("João");

      const patched = await request(app)
        .patch(`/api/squadia/leads/${created.body.lead.id}`)
        .send({ status: "qualificado" })
        .expect(200);
      expect(patched.body.lead.status).toBe("qualificado");

      await request(app).patch("/api/squadia/leads/missing").send({ status: "ganho" }).expect(404);
      await request(app)
        .patch(`/api/squadia/leads/${created.body.lead.id}`)
        .send({ status: "invalido" })
        .expect(400);
    });
  });

  describe("Meta Ads", () => {
    beforeEach(() => {
      writeIntegrationsFile({
        meta: { accessToken: "EAA-token", adAccountId: "act_123", instagramAccountId: "ig_1" },
      });
    });

    it("lists campaigns, insights (with retry on 429) and creates paused campaigns", async () => {
      let insightAttempts = 0;
      const calls = stubFetch(({ url, init }) => {
        if (url.includes("/act_123/campaigns") && (!init?.method || init.method === "GET")) {
          return jsonResponse({
            data: [
              {
                id: "4401",
                name: "Campanha 1",
                objective: "OUTCOME_LEADS",
                status: "PAUSED",
                effective_status: "PAUSED",
                daily_budget: "5000",
                created_time: "2026-01-01T00:00:00+0000",
              },
            ],
          });
        }
        if (url.includes("/insights")) {
          insightAttempts += 1;
          if (insightAttempts === 1) {
            return jsonResponse({ error: { message: "rate limit" } }, 429, { "retry-after": "0" });
          }
          return jsonResponse({
            data: [
              {
                spend: "100.50",
                impressions: "1000",
                clicks: "50",
                ctr: "5",
                cpc: "2.01",
                actions: [
                  { action_type: "lead", value: "10" },
                  { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "5" },
                ],
              },
            ],
          });
        }
        if (url.includes("/act_123/campaigns") && init?.method === "POST") {
          return jsonResponse({ id: "new-campaign" });
        }
        if (url.includes("/act_123?fields=currency")) {
          return jsonResponse({ currency: "BRL", timezone_name: "America/Sao_Paulo" });
        }
        if (url.includes("/act_123?fields=currency,timezone_name")) {
          return jsonResponse({ currency: "BRL", timezone_name: "America/Sao_Paulo" });
        }
        if (url.includes("/4401?fields=account_id,lifetime_budget,daily_budget,ads.limit")) {
          return jsonResponse({
            account_id: "123",
            lifetime_budget: "5000",
            daily_budget: "5000",
            ads: { data: [{ id: "44", status: "ACTIVE", effective_status: "ACTIVE" }] },
          });
        }
        if (url.includes("/4401?fields=account_id,lifetime_budget")) {
          return jsonResponse({ account_id: "123", lifetime_budget: "0", daily_budget: "5000" });
        }
        if (url.includes("/4401") && init?.method === "POST") {
          return jsonResponse({ success: true });
        }
        return jsonResponse({ error: { message: `unexpected ${url}` } }, 500);
      });

      const app = makeApp();
      const campaigns = await request(app).get("/api/squadia/meta/campaigns").expect(200);
      expect(campaigns.body.campaigns[0]).toMatchObject({
        id: "4401",
        name: "Campanha 1",
        dailyBudgetCents: 5000,
      });

      const insights = await request(app)
        .get("/api/squadia/meta/insights?datePreset=last_30d")
        .expect(200);
      expect(insightAttempts).toBe(2);
      expect(insights.body).toMatchObject({
        datePreset: "last_30d",
        spend: 100.5,
        leads: 10,
        conversations: 5,
        cpl: 100.5 / 10,
      });

      const created = await request(app)
        .post("/api/squadia/meta/campaigns")
        .send({ name: "Leads WhatsApp", objective: "whatsapp", dailyBudgetBrl: 50 })
        .expect(200);
      expect(created.body).toMatchObject({ id: "new-campaign", status: "PAUSED", objective: "OUTCOME_LEADS" });
      const createCall = calls.find((c) => c.url.includes("/act_123/campaigns") && c.init?.method === "POST");
      expect(JSON.parse(String(createCall?.init?.body))).toMatchObject({
        status: "PAUSED",
        daily_budget: "5000",
        objective: "OUTCOME_LEADS",
      });

      const activationApproval = await approvedAction(app, {
        type: "campaign_activation",
        title: "Ativar campanha 4401",
        resourceType: "meta_campaign",
        resourceId: "4401",
        costCents: 5000,
        conditions: { mode: "activate", campaignId: "4401", active: true, approvedCents: 5000 },
      });
      await request(app)
        .post("/api/squadia/meta/campaigns/4401/status")
        .send({ active: true, approvedCents: 5000, approvalId: activationApproval })
        .expect(200)
        .expect({ status: "ACTIVE" });

      await request(app)
        .post("/api/squadia/meta/campaigns/4401/budget")
        .send({ dailyBudgetBrl: 1, approvedCents: 100 })
        .expect(400);
      const budgetApproval = await approvedAction(app, {
        type: "spend_change",
        title: "Orçamento 4401",
        resourceType: "meta_campaign",
        resourceId: "4401",
        costCents: 8000,
        conditions: { mode: "budget", campaignId: "4401", approvedCents: 8000, dailyBudgetBrl: 80 },
      });
      await request(app)
        .post("/api/squadia/meta/campaigns/4401/budget")
        .send({ dailyBudgetBrl: 80, approvedCents: 8000, approvalId: budgetApproval })
        .expect(200)
        .expect({ ok: true, dailyBudgetCents: 8000 });
    });

    it("reports missing configuration as 400", async () => {
      fs.rmSync(path.join(tmpDir, "squadia-integrations.json"));
      const app = makeApp();
      const res = await request(app).get("/api/squadia/meta/campaigns").expect(400);
      expect(res.body.error).toContain("Meta Ads");
    });

    it("maps upstream 401 to 401 and retries nothing for mutations", async () => {
      const calls = stubFetch(() => jsonResponse({ error: { message: "Invalid OAuth access token" } }, 401));
      const app = makeApp();
      const res = await request(app).get("/api/squadia/meta/campaigns").expect(401);
      expect(res.body.error).toContain("Invalid OAuth access token");
      expect(calls.length).toBe(1);
    });
  });

  describe("WhatsApp", () => {
    it("normalizes phone numbers and sends through Cloud API", async () => {
      writeIntegrationsFile({
        whatsapp: { provider: "cloud_api", accessToken: "wa-token", phoneNumberId: "pn1" },
      });
      const calls = stubFetch(() => jsonResponse({ messages: [{ id: "wamid.1" }] }));
      const app = makeApp();
      const approvalId = await approvedAction(app, {
        type: "publication",
        title: "Mensagem WhatsApp",
        resourceType: "whatsapp_message",
        resourceId: "send",
        conditions: { mode: "send", to: "(11) 99999-8888", message: "Olá!", templateName: null, languageCode: "" },
      });
      const res = await request(app)
        .post("/api/squadia/whatsapp/send")
        .send({ to: "(11) 99999-8888", message: "Olá!", approvalId })
        .expect(200);
      expect(res.body).toEqual({ provider: "cloud_api", to: "5511999998888", messageId: "wamid.1" });
      const body = JSON.parse(String(calls[0].init?.body));
      expect(body).toMatchObject({
        messaging_product: "whatsapp",
        to: "5511999998888",
        type: "text",
        text: { body: "Olá!" },
      });
    });

    it("sends through Evolution API and validates its URL", async () => {
      writeIntegrationsFile({
        whatsapp: {
          provider: "evolution",
          evolutionUrl: "https://evo.example.com",
          evolutionApiKey: "k",
          evolutionInstance: "inst",
        },
      });
      const calls = stubFetch(() => jsonResponse({ key: { id: "EVO1" } }));
      const app = makeApp();
      const approvalId = await approvedAction(app, {
        type: "publication",
        title: "Mensagem Evolution",
        resourceType: "whatsapp_message",
        resourceId: "send",
        conditions: { mode: "send", to: "11999998888", message: "Oi", templateName: null, languageCode: "" },
      });
      const res = await request(app)
        .post("/api/squadia/whatsapp/send")
        .send({ to: "11999998888", message: "Oi", approvalId })
        .expect(200);
      expect(res.body).toEqual({ provider: "evolution", to: "5511999998888", messageId: "EVO1" });
      expect(calls[0].url).toBe("https://evo.example.com/message/sendText/inst");
      expect((calls[0].init?.headers as Record<string, string>).apikey).toBe("k");
    });
  });

  describe("Instagram publishing and scheduling", () => {
    beforeEach(() => {
      writeIntegrationsFile({
        meta: { accessToken: "EAA-token", adAccountId: "act_1", instagramAccountId: "ig_1" },
      });
    });

    it("publishes a post and processes due scheduled posts", async () => {
      const calls = stubFetch(({ url }) => {
        if (url.endsWith("/ig_1/media")) return jsonResponse({ id: "container-1" });
        if (url.endsWith("/ig_1/media_publish")) return jsonResponse({ id: "media-1" });
        return jsonResponse({ error: { message: url } }, 404);
      });
      const app = makeApp();

      const publishApproval = await approvedAction(app, {
        type: "publication",
        title: "Publicar post",
        resourceType: "instagram_post",
        resourceId: "feed",
        conditions: { mode: "publish", imageUrl: "https://cdn.example.com/a.jpg", caption: "Novo post" },
      });
      const published = await request(app)
        .post("/api/squadia/instagram/publish")
        .send({ imageUrl: "https://cdn.example.com/a.jpg", caption: "Novo post", approvalId: publishApproval })
        .expect(200);
      expect(published.body).toEqual({ id: "media-1" });

      const bad = await request(app)
        .post("/api/squadia/instagram/publish")
        .send({ imageUrl: "ftp://cdn.example.com/a.jpg" })
        .expect(400);
      expect(bad.body.error).toMatch(/http/i);

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const futureApproval = await approvedAction(app, {
        type: "publication",
        title: "Agendar post futuro",
        resourceType: "instagram_schedule",
        resourceId: "schedule",
        conditions: { mode: "schedule", imageUrl: "https://cdn.example.com/later.jpg", caption: "Depois", scheduledAt: futureAt },
      });
      const future = await request(app)
        .post("/api/squadia/instagram/schedules")
        .send({
          imageUrl: "https://cdn.example.com/later.jpg",
          caption: "Depois",
          scheduledAt: futureAt,
          approvalId: futureApproval,
        })
        .expect(201);
      expect(future.body.schedule.status).toBe("pendente");

      const dueAt = new Date(Date.now() - 1000).toISOString();
      const dueApproval = await approvedAction(app, {
        type: "publication",
        title: "Agendar post imediato",
        resourceType: "instagram_schedule",
        resourceId: "schedule",
        conditions: { mode: "schedule", imageUrl: "https://cdn.example.com/due.jpg", caption: "Agora", scheduledAt: dueAt },
      });
      const due = await request(app)
        .post("/api/squadia/instagram/schedules")
        .send({
          imageUrl: "https://cdn.example.com/due.jpg",
          caption: "Agora",
          scheduledAt: dueAt,
          approvalId: dueApproval,
        })
        .expect(201);

      const run = await request(app).post("/api/squadia/instagram/schedules/run-due").expect(200);
      expect(run.body.processed).toBe(1);

      const list = await request(app).get("/api/squadia/instagram/schedules").expect(200);
      const byId = new Map<string, { status: string; resultId?: string }>(
        list.body.schedules.map((s: { id: string; status: string; resultId?: string }) => [s.id, s]),
      );
      expect(byId.get(due.body.schedule.id)?.status).toBe("publicado");
      expect(byId.get(due.body.schedule.id)?.resultId).toBe("media-1");
      expect(byId.get(future.body.schedule.id)?.status).toBe("pendente");

      const cancelled = await request(app)
        .delete(`/api/squadia/instagram/schedules/${future.body.schedule.id}`)
        .expect(200);
      expect(cancelled.body.schedule.status).toBe("cancelado");
      await request(app).delete(`/api/squadia/instagram/schedules/${future.body.schedule.id}`).expect(404);

      expect(calls.some((c) => c.url.endsWith("/ig_1/media_publish"))).toBe(true);
    });

    it("marks scheduled posts as erro when publishing fails", async () => {
      stubFetch(() => jsonResponse({ error: { message: "image unavailable" } }, 400));
      const app = makeApp();
      const brokenAt = new Date(Date.now() - 1000).toISOString();
      const brokenApproval = await approvedAction(app, {
        type: "publication",
        title: "Agendar post com falha",
        resourceType: "instagram_schedule",
        resourceId: "schedule",
        conditions: { mode: "schedule", imageUrl: "https://cdn.example.com/broken.jpg", caption: "", scheduledAt: brokenAt },
      });
      const due = await request(app)
        .post("/api/squadia/instagram/schedules")
        .send({
          imageUrl: "https://cdn.example.com/broken.jpg",
          scheduledAt: brokenAt,
          approvalId: brokenApproval,
        })
        .expect(201);
      await request(app).post("/api/squadia/instagram/schedules/run-due").expect(200);
      const list = await request(app).get("/api/squadia/instagram/schedules").expect(200);
      const post = list.body.schedules.find((s: { id: string }) => s.id === due.body.schedule.id);
      expect(post.status).toBe("erro");
      expect(post.error).toContain("image unavailable");
    });
  });

  describe("Google OAuth and token refresh", () => {
    it("builds a PKCE authorization URL and stores tokens on callback", async () => {
      const app = makeApp();
      await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "oauth_google", values: { clientId: "cid", clientSecret: "csecret" } })
        .expect(200);

      const start = await request(app)
        .post("/api/squadia/oauth/google/start")
        .send({ service: "ga4" })
        .expect(200);
      const authUrl = new URL(start.body.url);
      expect(authUrl.origin).toBe("https://accounts.google.com");
      expect(authUrl.searchParams.get("client_id")).toBe("cid");
      expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
      expect(authUrl.searchParams.get("access_type")).toBe("offline");
      expect(authUrl.searchParams.get("scope")).toBe(
        "https://www.googleapis.com/auth/analytics.readonly",
      );
      expect(authUrl.searchParams.get("redirect_uri")).toMatch(
        /\/api\/squadia\/oauth\/google\/callback$/,
      );
      const state = authUrl.searchParams.get("state") as string;

      const calls = stubFetch(() =>
        jsonResponse({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600 }),
      );
      const callback = await request(app)
        .get(`/api/squadia/oauth/google/callback?code=abc&state=${state}`)
        .expect(200);
      expect(callback.text).toContain("Google conectado");
      const tokenBody = String(calls[0].init?.body);
      expect(tokenBody).toContain("code_verifier=");
      expect(tokenBody).toContain("grant_type=authorization_code");

      const cfg = loadIntegrations();
      expect(cfg.ga4.accessToken).toBe("at-1");
      expect(cfg.ga4.refreshToken).toBe("rt-1");
      expect(cfg.ga4.tokenExpiresAt).toBeGreaterThan(Date.now());

      // State is single-use.
      await request(app)
        .get(`/api/squadia/oauth/google/callback?code=abc&state=${state}`)
        .expect(400);
    });

    it("refreshes an expired Google access token using the refresh token", async () => {
      writeIntegrationsFile({
        googleAds: {
          customerId: "123-456-7890",
          developerToken: "dev-token",
          accessToken: "old-token",
          refreshToken: "refresh-1",
          tokenExpiresAt: 1,
        },
        oauth: { googleClientId: "cid", googleClientSecret: "csecret" },
      });
      const authHeaders: string[] = [];
      stubFetch(({ url, init }) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return jsonResponse({ access_token: "new-token", expires_in: 3600 });
        }
        if (url.includes("googleAds:searchStream")) {
          authHeaders.push(String((init?.headers as Record<string, string>)?.Authorization));
          return jsonResponse([
            {
              results: [
                {
                  campaign: { id: "1", name: "Search BR", status: "ENABLED", advertisingChannelType: "SEARCH" },
                  metrics: { costMicros: "1000000", clicks: "10", impressions: "100" },
                },
              ],
            },
          ]);
        }
        return jsonResponse({}, 404);
      });

      const app = makeApp();
      const res = await request(app).get("/api/squadia/google-ads/campaigns").expect(200);
      expect(authHeaders).toEqual(["Bearer new-token"]);
      expect(res.body.campaigns[0]).toMatchObject({ id: "1", name: "Search BR", cost: 1, clicks: 10 });
      const cfg = loadIntegrations();
      expect(cfg.googleAds.accessToken).toBe("new-token");
      expect(cfg.googleAds.tokenExpiresAt).toBeGreaterThan(Date.now());
    });

    it("tests GA4 and refreshes on upstream 401", async () => {
      writeIntegrationsFile({
        ga4: { propertyId: "properties/987", accessToken: "stale", refreshToken: "r1", tokenExpiresAt: Date.now() + 3600_000 },
        oauth: { googleClientId: "cid", googleClientSecret: "csecret" },
      });
      let reportCalls = 0;
      stubFetch(({ url }) => {
        if (url === "https://oauth2.googleapis.com/token") {
          return jsonResponse({ access_token: "fresh", expires_in: 3600 });
        }
        if (url.includes(":runReport")) {
          reportCalls += 1;
          if (reportCalls === 1) return jsonResponse({ error: { message: "expired" } }, 401);
          return jsonResponse({
            rows: [{ metricValues: [{ value: "120" }, { value: "90" }, { value: "8" }] }],
          });
        }
        return jsonResponse({}, 404);
      });
      const app = makeApp();
      const res = await request(app).get("/api/squadia/ga4/summary").expect(200);
      expect(res.body).toEqual({ propertyId: "987", sessions: 120, activeUsers: 90, conversions: 8 });
      expect(reportCalls).toBe(2);
    });
  });

  describe("reports, audit and diagnostics", () => {
    it("generates a report snapshot using Meta Ads data and lists it", async () => {
      writeIntegrationsFile({ meta: { accessToken: "t", adAccountId: "act_1" } });
      stubFetch(({ url }) => {
        if (url.includes("/insights")) {
          return jsonResponse({
            data: [{ spend: "250", impressions: "5000", clicks: "200", ctr: "4", cpc: "1.25", actions: [{ action_type: "lead", value: "25" }] }],
          });
        }
        return jsonResponse({}, 404);
      });
      const app = makeApp();
      const res = await request(app)
        .post("/api/squadia/reports/generate")
        .send({ datePreset: "last_7d" })
        .expect(201);
      expect(res.body.report.meta).toMatchObject({ spend: 250, leads: 25 });
      expect(res.body.report.summary).toContain("Meta Ads");
      const list = await request(app).get("/api/squadia/reports").expect(200);
      expect(list.body.reports).toHaveLength(1);
    });

    it("rejects report generation when nothing is connected", async () => {
      const app = makeApp();
      await request(app).post("/api/squadia/reports/generate").send({}).expect(400);
    });

    it("records audit entries for mutations and exposes diagnostics", async () => {
      const app = makeApp();
      await request(app)
        .post("/api/squadia/context")
        .send({ businessName: "Negócio X" })
        .expect(200);
      await request(app)
        .post("/api/squadia/integrations")
        .send({ provider: "crm", values: { provider: "webhook", webhookUrl: "https://hooks.example.com/x" } })
        .expect(200);

      const audit = await request(app).get("/api/squadia/audit").expect(200);
      const actions = audit.body.entries.map((e: { action: string }) => e.action);
      expect(actions).toContain("context.save");
      expect(actions).toContain("integrations.save");
      expect(JSON.stringify(audit.body.entries)).not.toContain("hooks.example.com");

      const diag = await request(app).get("/api/squadia/diagnostics").expect(200);
      expect(diag.body.app.dataDir).toBe(tmpDir);
      expect(diag.body.integrations.crmConfigured).toBe(true);
      expect(diag.body.counts.leads).toBe(0);
      expect(Array.isArray(diag.body.recentErrors)).toBe(true);
    });
  });
});
