import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { squadiaRoutes } from "../routes/squadia/index.js";

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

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

function appFor(companyIds: string[]) {
  const app = express();
  app.use(express.json());
  app.use("/api/squadia", squadiaRoutes(fakeDb(companyIds)));
  return app;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("agency HTTP routes", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agency-routes-"));
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    vi.stubEnv("SQUADIA_CONTEXT_DIR", path.join(tmpDir, "legacy-context"));
    vi.stubEnv("SQUADIA_DISABLE_SCHEDULER", "1");
    vi.stubEnv("SQUADIA_DISABLE_PLUGIN_SYNC", "1");
    delete process.env.SQUADIA_SESSION_TOKEN;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("persists projects, deliverables, approvals and memory inside the authenticated company", async () => {
    const app = appFor([COMPANY_A, COMPANY_B]);
    const headers = { "x-squadia-company-id": COMPANY_A };
    const project = await request(app)
      .post("/api/squadia/agency/projects")
      .set(headers)
      .send({
        name: "Pizzaria", objective: "sales", offer: "Combo", audience: "Famílias",
        investmentCents: 150000, days: 30, status: "awaiting_approval",
      })
      .expect(201);
    const projectId = project.body.project.id;
    const deliverable = await request(app)
      .post("/api/squadia/agency/deliverables")
      .set(headers)
      .send({
        projectId,
        title: "Copy",
        type: "copy",
        brief: "Escrever oferta do combo de pizza.",
        acceptanceCriteria: ["CTA"],
        content: { fields: { headline: "Combo", body: "Corpo completo da oferta com promessa real e benefícios.", cta: "Pedir" } },
      })
      .expect(201);
    const validated = await request(app)
      .post(`/api/squadia/agency/deliverables/${deliverable.body.deliverable.id}/validate`)
      .set(headers)
      .send({ notes: "ok" })
      .expect(200);
    expect(validated.body.deliverable.validation.status).toBe("passed");
    await request(app)
      .post(`/api/squadia/agency/deliverables/${deliverable.body.deliverable.id}/approve`)
      .set(headers)
      .expect(200);

    const projectAfter = await request(app)
      .get(`/api/squadia/agency/projects/${projectId}`)
      .set(headers)
      .expect(200);
    expect(projectAfter.body.project.progress.percent).toBe(100);

    const approval = await request(app)
      .post("/api/squadia/agency/approvals")
      .set(headers)
      .send({
        type: "strategy", title: "Aprovar plano", resourceType: "project", resourceId: projectId,
        conditions: { mode: "plan", projectId }, preview: { objetivo: "Vender mais" },
      })
      .expect(201);
    await request(app)
      .post(`/api/squadia/agency/approvals/${approval.body.approval.id}/decide`)
      .set(headers)
      .send({ decision: "approve" })
      .expect(200);
    const planned = await request(app).get(`/api/squadia/agency/projects/${projectId}`).set(headers).expect(200);
    expect(planned.body.project.status).toBe("planned");

    await request(app)
      .post("/api/squadia/agency/memory")
      .set(headers)
      .send({ kind: "identity", title: "Pizzaria X", content: "Massa artesanal" })
      .expect(201);

    const overview = await request(app).get("/api/squadia/agency/overview").set(headers).expect(200);
    expect(overview.body.projects.total).toBe(1);
    expect(overview.body.memory.total).toBe(1);
    expect(overview.body.deliverables.pending).toBe(0);

    const otherCompanyMemory = await request(app)
      .get("/api/squadia/agency/memory")
      .set("x-squadia-company-id", COMPANY_B)
      .expect(200);
    expect(otherCompanyMemory.body.entries).toEqual([]);
    await request(app).get("/api/squadia/agency/overview").expect(400);
  });

  it("rejects external effects without an approved authorization and replays idempotent campaign creation", async () => {
    const app = appFor([COMPANY_A]);
    await request(app)
      .post("/api/squadia/integrations")
      .set("x-squadia-company-id", COMPANY_A)
      .send({ provider: "meta", values: { accessToken: "fixture", adAccountId: "act_123", pageId: "55" } })
      .expect(200);
    let createCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/act_123/campaigns")) {
        createCalls += 1;
        return jsonResponse({ id: "9001" });
      }
      if (url.includes("/act_123?fields=currency,timezone_name")) {
        return jsonResponse({ currency: "BRL", timezone_name: "America/Sao_Paulo" });
      }
      if (url.includes("/9001?fields=account_id,lifetime_budget,daily_budget,ads.limit")) {
        return jsonResponse({
          account_id: "123",
          lifetime_budget: "5000",
          daily_budget: "5000",
          ads: { data: [{ id: "44", status: "ACTIVE", effective_status: "ACTIVE" }] },
        });
      }
      return jsonResponse({ error: { message: url } }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const headers = { "x-squadia-company-id": COMPANY_A };
    const payload = { name: "Pausada idempotente", objective: "whatsapp", dailyBudgetBrl: 50 };
    const first = await request(app)
      .post("/api/squadia/meta/campaigns")
      .set(headers)
      .send({ ...payload, idempotencyKey: "create-1" })
      .expect(200);
    expect(first.body.id).toBe("9001");
    const replay = await request(app)
      .post("/api/squadia/meta/campaigns")
      .set(headers)
      .send({ ...payload, idempotencyKey: "create-1" })
      .expect(200);
    expect(replay.body.id).toBe("9001");
    expect(createCalls).toBe(1);
    await request(app)
      .post("/api/squadia/meta/campaigns")
      .set(headers)
      .send({ ...payload, name: "Outro nome", idempotencyKey: "create-1" })
      .expect(409);

    // Activation requires an approved record whose conditions match the request.
    await request(app)
      .post("/api/squadia/meta/campaigns/9001/status")
      .set(headers)
      .send({ active: true, approvedCents: 5000 })
      .expect(409);
    const operations = await request(app).get("/api/squadia/agency/operations").set(headers).expect(200);
    expect(operations.body.operations.some((operation: { state: string }) => operation.state === "failed")).toBe(true);
  });

  it("reports provider ambiguity as unknown operation instead of confirmed", async () => {
    const app = appFor([COMPANY_A]);
    await request(app)
      .post("/api/squadia/integrations")
      .set("x-squadia-company-id", COMPANY_A)
      .send({ provider: "meta", values: { accessToken: "fixture", adAccountId: "act_123", pageId: "55" } })
      .expect(200);
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("fetch failed: timeout");
    }));
    const headers = { "x-squadia-company-id": COMPANY_A };
    const failed = await request(app)
      .post("/api/squadia/meta/campaigns")
      .set(headers)
      .send({ name: "Timeout", objective: "whatsapp", idempotencyKey: "timeout-1" });
    expect(failed.status).toBeGreaterThanOrEqual(500);
    const operations = await request(app).get("/api/squadia/agency/operations?state=unknown").set(headers).expect(200);
    expect(operations.body.operations).toHaveLength(1);
    const report = await request(app).get("/api/squadia/agency/operations/pending-report").set(headers).expect(200);
    expect(report.body.unknown).toHaveLength(1);
  });
});
