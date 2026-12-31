import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { squadiaRoutes } from "../routes/squadia/index.js";
import {
  INTEGRATIONS_FILE,
  LEGACY_DATA_FILES,
  createLead,
  findCompanyIdByLeadKey,
  getRecentErrors,
  loadBusinessContext,
  loadIntegrations,
  loadLeads,
  migrateLegacySquadiaData,
  recordError,
  runWithSquadiaCompany,
  saveBusinessContext,
  saveIntegrations,
} from "../routes/squadia/storage.js";

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COMPANY_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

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
              return {
                limit: async () => [],
              };
            },
          };
        },
      };
    },
  } as any;
}

describe("SquadIA company-isolated storage", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "squadia-isolation-"));
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    vi.stubEnv("SQUADIA_CONTEXT_DIR", path.join(tmpDir, "legacy-context"));
    vi.stubEnv("SQUADIA_DISABLE_SCHEDULER", "1");
    vi.stubEnv("SQUADIA_DISABLE_PLUGIN_SYNC", "1");
    delete process.env.SQUADIA_SESSION_TOKEN;
    delete process.env.SQUADIA_SYNC_ENV;
    delete process.env.META_ACCESS_TOKEN;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("keeps context, integrations, leads, and audit files separated by company", () => {
    runWithSquadiaCompany(COMPANY_A, () => {
      saveBusinessContext({ businessName: "Pizzaria A", mainOfferName: "Pizza grande" });
      const cfg = loadIntegrations();
      cfg.meta.adAccountId = "act_a";
      cfg.meta.accessToken = "secret-a";
      cfg.webhooks.leadKey = "lead-key-a";
      saveIntegrations(cfg);
      createLead({ name: "Cliente A", phone: "11999990000" });
    });
    runWithSquadiaCompany(COMPANY_B, () => {
      saveBusinessContext({ businessName: "Clínica B" });
      const cfg = loadIntegrations();
      cfg.meta.adAccountId = "act_b";
      cfg.webhooks.leadKey = "lead-key-b";
      saveIntegrations(cfg);
      createLead({ name: "Cliente B" });
    });

    expect(runWithSquadiaCompany(COMPANY_A, () => loadBusinessContext().businessName)).toBe("Pizzaria A");
    expect(runWithSquadiaCompany(COMPANY_B, () => loadBusinessContext().businessName)).toBe("Clínica B");
    expect(runWithSquadiaCompany(COMPANY_A, () => loadLeads().map((lead) => lead.name))).toEqual(["Cliente A"]);
    expect(runWithSquadiaCompany(COMPANY_B, () => loadLeads().map((lead) => lead.name))).toEqual(["Cliente B"]);
    expect(runWithSquadiaCompany(COMPANY_A, () => loadIntegrations().meta.adAccountId)).toBe("act_a");
    expect(runWithSquadiaCompany(COMPANY_B, () => loadIntegrations().meta.adAccountId)).toBe("act_b");
    expect(fs.existsSync(path.join(tmpDir, "squadia", "companies", COMPANY_A, INTEGRATIONS_FILE))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, "squadia", "companies", COMPANY_B, INTEGRATIONS_FILE))).toBe(true);
    // No legacy instance-wide file is written by scoped operations.
    for (const name of LEGACY_DATA_FILES) {
      expect(fs.existsSync(path.join(tmpDir, name))).toBe(false);
    }
    expect(findCompanyIdByLeadKey("lead-key-a")).toBe(COMPANY_A);
    expect(findCompanyIdByLeadKey("lead-key-b")).toBe(COMPANY_B);
    expect(findCompanyIdByLeadKey("unknown")).toBeNull();
  });

  it("does not leak credentials into process.env from a scoped company save", () => {
    runWithSquadiaCompany(COMPANY_A, () => {
      const cfg = loadIntegrations();
      cfg.meta.accessToken = "scoped-secret";
      cfg.meta.adAccountId = "act_scoped";
      saveIntegrations(cfg);
    });
    expect(process.env.META_ACCESS_TOKEN).toBeUndefined();
    expect(process.env.META_AD_ACCOUNT_ID).toBeUndefined();
  });

  it("migrates legacy data only when the company is unambiguous and is idempotent", () => {
    const legacyCtx = path.join(tmpDir, "legacy-context");
    fs.mkdirSync(legacyCtx, { recursive: true });
    fs.writeFileSync(path.join(legacyCtx, "business.md"), "- **Nome do negócio:** Legado\n");
    fs.writeFileSync(
      path.join(tmpDir, INTEGRATIONS_FILE),
      JSON.stringify({ meta: { adAccountId: "act_legacy" }, webhooks: { leadKey: "legacy-key" } }),
    );
    const first = migrateLegacySquadiaData({ baseDataDir: tmpDir, companyId: COMPANY_A });
    expect(first.alreadyMigrated).toBe(false);
    expect(first.migrated).toContain(INTEGRATIONS_FILE);
    expect(first.migrated).toContain("context/business.md");
    // Legacy context markdown stays for the bundle sync manifest.
    expect(fs.existsSync(path.join(legacyCtx, "business.md"))).toBe(true);
    expect(runWithSquadiaCompany(COMPANY_A, () => loadIntegrations().meta.adAccountId)).toBe("act_legacy");
    expect(runWithSquadiaCompany(COMPANY_A, () => loadBusinessContext().businessName)).toBe("Legado");
    expect(findCompanyIdByLeadKey("legacy-key")).toBe(COMPANY_A);
    const second = migrateLegacySquadiaData({ baseDataDir: tmpDir, companyId: COMPANY_A });
    expect(second.alreadyMigrated).toBe(true);
  });

  it("keeps diagnostics isolated per company", () => {
    runWithSquadiaCompany(COMPANY_A, () => recordError("meta.sync", new Error("falha A")));
    runWithSquadiaCompany(COMPANY_B, () => recordError("instagram.publish", new Error("falha B")));
    expect(runWithSquadiaCompany(COMPANY_A, () => getRecentErrors().map((e) => e.message))).toEqual(["falha A"]);
    expect(runWithSquadiaCompany(COMPANY_B, () => getRecentErrors().map((e) => e.message))).toEqual(["falha B"]);
    expect(getRecentErrors()).toEqual([]);
  });

  it("mirrors context markdown to the legacy path only for single-company scopes", () => {
    const ctxDir = path.join(tmpDir, "legacy-context");
    runWithSquadiaCompany(COMPANY_A, () => {
      saveBusinessContext({ businessName: "Única" });
    }, { singleCompany: true });
    expect(fs.readFileSync(path.join(ctxDir, "business.md"), "utf8")).toContain("Única");

    const ctxDirMulti = path.join(tmpDir, "legacy-context-multi");
    vi.stubEnv("SQUADIA_CONTEXT_DIR", ctxDirMulti);
    runWithSquadiaCompany(COMPANY_A, () => {
      saveBusinessContext({ businessName: "Multi A" });
    }, { singleCompany: false });
    expect(fs.existsSync(path.join(ctxDirMulti, "business.md"))).toBe(false);
  });
});

describe("SquadIA request company scoping", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "squadia-routes-scope-"));
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    vi.stubEnv("SQUADIA_CONTEXT_DIR", path.join(tmpDir, "legacy-context"));
    vi.stubEnv("SQUADIA_DISABLE_SCHEDULER", "1");
    vi.stubEnv("SQUADIA_DISABLE_PLUGIN_SYNC", "1");
    delete process.env.SQUADIA_SESSION_TOKEN;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function appFor(companyIds: string[]) {
    const app = express();
    app.use(express.json());
    app.use("/api/squadia", squadiaRoutes(fakeDb(companyIds)));
    return app;
  }

  it("requires an explicit company when multiple companies exist", async () => {
    const app = appFor([COMPANY_A, COMPANY_B]);
    const missing = await request(app).get("/api/squadia/state").expect(400);
    expect(missing.body.error).toMatch(/empresa/i);
    const unknown = await request(app)
      .get("/api/squadia/state")
      .set("x-squadia-company-id", COMPANY_C)
      .expect(404);
    expect(unknown.body.error).toMatch(/não encontrada/i);
  });

  it("serves and mutates state only inside the authenticated company scope", async () => {
    const app = appFor([COMPANY_A, COMPANY_B]);
    await request(app)
      .post("/api/squadia/context")
      .set("x-squadia-company-id", COMPANY_A)
      .send({ businessName: "Empresa A" })
      .expect(200);
    await request(app)
      .post("/api/squadia/leads")
      .set("x-squadia-company-id", COMPANY_A)
      .send({ name: "Lead A", phone: "11999999999" })
      .expect(201);

    const stateB = await request(app)
      .get("/api/squadia/state")
      .set("x-squadia-company-id", COMPANY_B)
      .expect(200);
    expect(stateB.body.businessContext.businessName).toBe("");
    expect(stateB.body.wizardCompleted).toBe(false);
    const leadsB = await request(app)
      .get("/api/squadia/leads")
      .set("x-squadia-company-id", COMPANY_B)
      .expect(200);
    expect(leadsB.body.leads).toEqual([]);

    const stateA = await request(app)
      .get("/api/squadia/state")
      .set("x-squadia-company-id", COMPANY_A)
      .expect(200);
    expect(stateA.body.businessContext.businessName).toBe("Empresa A");
  });

  it("protects and company-scopes published landing summaries", async () => {
    const creativeDir = path.join(tmpDir, "creative");
    vi.stubEnv("SQUADIA_CREATIVE_DATA_DIR", creativeDir);
    vi.stubEnv("SQUADIA_SESSION_TOKEN", "local-session-token");
    const siteDir = path.join(creativeDir, "landing-published", "pizzaria-site");
    fs.mkdirSync(siteDir, { recursive: true });
    fs.writeFileSync(
      path.join(siteDir, "site.json"),
      JSON.stringify({
        schema: "squadia.landing.site.v1",
        slug: "pizzaria-site",
        companyId: COMPANY_A,
        projectId: "proj-1",
        name: "Pizzaria",
      }),
    );
    const app = appFor([COMPANY_A, COMPANY_B]);
    await request(app).get("/api/squadia/creative/landing/sites/pizzaria-site/summary").expect(401);
    await request(app)
      .get("/api/squadia/creative/landing/sites/pizzaria-site/summary")
      .set("x-squadia-token", "local-session-token")
      .set("x-squadia-company-id", COMPANY_B)
      .expect(404);
    const ok = await request(app)
      .get("/api/squadia/creative/landing/sites/pizzaria-site/summary")
      .set("x-squadia-token", "local-session-token")
      .set("x-squadia-company-id", COMPANY_A)
      .expect(200);
    expect(ok.body.site.companyId).toBe(COMPANY_A);
    expect(ok.body.leads).toBe(0);
    // Public lead intake stores the lead under the owning company only.
    const created = await request(app)
      .post("/api/squadia/creative/landing/sites/pizzaria-site/leads")
      .send({ consent: true, fields: { name: "Cliente Pizzaria", phone: "11999998888" }, submissionId: "11111111-1111-4111-8111-111111111111" })
      .expect(201);
    expect(created.body.ok).toBe(true);
    expect(fs.existsSync(path.join(creativeDir, "companies", COMPANY_A, "landing-leads", "pizzaria-site.json.sqlite"))).toBe(true);
    expect(fs.existsSync(path.join(creativeDir, "landing-leads", "pizzaria-site.json.sqlite"))).toBe(false);
    const after = await request(app)
      .get("/api/squadia/creative/landing/sites/pizzaria-site/summary")
      .set("x-squadia-token", "local-session-token")
      .set("x-squadia-company-id", COMPANY_A)
      .expect(200);
    expect(after.body.leads).toBe(1);

    // New per-company published layout is found only for its owning company.
    const nestedDir = path.join(creativeDir, "landing-published", COMPANY_B, "clinica-site");
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(
      path.join(nestedDir, "site.json"),
      JSON.stringify({
        schema: "squadia.landing.site.v1",
        slug: "clinica-site",
        companyId: COMPANY_B,
        projectId: "proj-2",
        name: "Clínica",
      }),
    );
    await request(app)
      .get("/api/squadia/creative/landing/sites/clinica-site/summary")
      .set("x-squadia-token", "local-session-token")
      .set("x-squadia-company-id", COMPANY_A)
      .expect(404);
    const nestedOk = await request(app)
      .get("/api/squadia/creative/landing/sites/clinica-site/summary")
      .set("x-squadia-token", "local-session-token")
      .set("x-squadia-company-id", COMPANY_B)
      .expect(200);
    expect(nestedOk.body.site.companyId).toBe(COMPANY_B);
  });

  it("auto-selects the sole company for legacy single-company installs", async () => {
    const app = appFor([COMPANY_A]);
    const res = await request(app).get("/api/squadia/state").expect(200);
    expect(res.body.wizardCompleted).toBe(false);
  });
});
