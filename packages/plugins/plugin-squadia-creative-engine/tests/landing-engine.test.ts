import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

describe("Landing Page Engine — CreativeEngine integration", () => {
  it("creates, edits incrementally, rolls back, exports, publishes locally and configures A/B tests", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const created = await engine.landingPageCreateTool({
        archetype: "restaurant",
        prompt: "Landing page para restaurante de fogo de chão com cardápio e reserva por WhatsApp",
        waitMs: 30_000,
        brief: {
          brandName: "Casa do Fogo",
          product: "Cozinha de fogo de chão",
          offer: "Menu executivo no almoço",
          audience: "Moradores da região",
          valueProposition: "Fogo, produto local e mesa longa",
          contact: { whatsapp: "5511999990102", address: "Rua das Chamas, 120" },
        },
      }, runCtx());
      const projectId = String(created.projectId);
      expect(projectId).toMatch(/^[0-9a-f-]{36}$/);
      expect(created.version).toBe(1);
      expect(created.archetype).toBe("restaurant");
      expect(created.engine).toBe("landing");
      expect(created.schema).toBe("squadia.landing.v1");
      expect(Number(created.assetsGenerated)).toBeGreaterThanOrEqual(3);
      expect(created.previewUrl).toBe(`/api/squadia/creative/landing/projects/${projectId}/view/${COMPANY_ID}/index.html`);
      expect(created.memoryId).toBeTruthy();
      const assets = created.assets as Array<Record<string, unknown>>;
      expect(assets.length).toBeGreaterThanOrEqual(3);
      expect(assets.every((a) => typeof a.assetId === "string" && /^[0-9a-f-]{36}$/.test(String(a.assetId)))).toBe(true);
      // Assets were really persisted in the library with original-generation provenance.
      const storedAssets = [...db.assets.values()];
      expect(storedAssets.length).toBeGreaterThanOrEqual(3);
      expect(storedAssets.every((a) => a.status === "approved" && a.approved === true)).toBe(true);
      expect(storedAssets[0]!.provenance.source).toBe("original-generation");

      const payload = await engine.getLandingProjectPayload(COMPANY_ID, { projectId });
      expect((payload.versions as unknown[]).length).toBe(1);
      expect((payload.project as Record<string, unknown>).kind).toBe("landing");
      const doc = payload.document as Record<string, any>;
      expect(doc.sections[0].type).toBe("hero");
      const headlineBefore = doc.sections[0].props.headline as string;
      const themeBefore = JSON.stringify(doc.theme.palette);

      const edited = await engine.landingPageEditTool({
        projectId,
        instruction: 'Troque o título para "Casa do Fogo — cozinha de brasa e encontro" · cor primária #7A2E1D',
        waitMs: 30_000,
      }, runCtx());
      expect(edited.version).toBe(2);
      expect(edited.changed).toBeTruthy();
      const payload2 = await engine.getLandingProjectPayload(COMPANY_ID, { projectId });
      const doc2 = payload2.document as Record<string, any>;
      expect(doc2.sections[0].props.headline).toBe("Casa do Fogo — cozinha de brasa e encontro");
      expect(doc2.theme.palette.primary).toBe("#7A2E1D");
      expect(headlineBefore).not.toBe(doc2.sections[0].props.headline);
      expect(themeBefore).not.toBe(JSON.stringify(doc2.theme.palette));

      const rolled = await engine.landingPageEditTool({ projectId, rollbackVersion: 1, waitMs: 30_000 }, runCtx());
      expect(rolled.version).toBe(3);
      expect(rolled.restoredFrom).toBe(1);
      const payload3 = await engine.getLandingProjectPayload(COMPANY_ID, { projectId });
      const doc3 = payload3.document as Record<string, any>;
      expect(doc3.sections[0].props.headline).toBe(headlineBefore);
      expect((payload3.versions as unknown[]).length).toBe(3);

      // Export formats
      const zipExport = await engine.landingPageExportTool({ projectId, format: "zip", waitMs: 30_000 }, runCtx());
      expect(zipExport.format).toBe("zip");
      expect(String(zipExport.filename)).toMatch(/\.zip$/);
      expect(Number(zipExport.byteSize)).toBeGreaterThan(1000);
      expect(zipExport.artifact).toBeTruthy();
      expect((zipExport.asset as Record<string, unknown>).assetId).toBeTruthy();

      const htmlExport = await engine.landingPageExportTool({ projectId, format: "html", waitMs: 30_000, registerArtifact: false, saveToLibrary: false }, runCtx());
      expect(htmlExport.format).toBe("html");
      expect(String(htmlExport.filename)).toMatch(/\.html$/);
      expect(Number(htmlExport.files)).toBe(1);

      const reactExport = await engine.landingPageExportTool({ projectId, format: "react", waitMs: 30_000, registerArtifact: false, saveToLibrary: false }, runCtx());
      expect(String(reactExport.filename)).toMatch(/-react\.zip$/);
      expect(Number(reactExport.files)).toBeGreaterThan(8);

      const astroExport = await engine.landingPageExportTool({ projectId, format: "astro", waitMs: 30_000, registerArtifact: false, saveToLibrary: false }, runCtx());
      expect(String(astroExport.filename)).toMatch(/-astro\.zip$/);

      const jsonExport = await engine.landingPageExportTool({ projectId, format: "json", waitMs: 30_000, registerArtifact: false, saveToLibrary: false }, runCtx());
      expect(jsonExport.format).toBe("json");

      // Publish locally (real files on disk)
      const published = await engine.landingPagePublishTool({ projectId, adapter: "local", waitMs: 30_000 }, runCtx());
      expect(published.published).toBe(true);
      expect(published.adapter).toBe("local");
      const slug = String(published.publicSiteId);
      expect(slug).toMatch(/^[a-z0-9-]+$/);
      expect(published.url).toBe(`/api/squadia/creative/landing/sites/${slug}/`);
      const siteDir = path.join(dataDir, "landing-published", COMPANY_ID, slug);
      const indexHtml = await readFile(path.join(siteDir, "index.html"), "utf8");
      expect(indexHtml).toContain(`/api/squadia/creative/landing/sites/${slug}/leads`);
      expect(indexHtml).toContain("assets-data.js");
      const siteMeta = JSON.parse(await readFile(path.join(siteDir, "site.json"), "utf8")) as Record<string, unknown>;
      expect(siteMeta.schema).toBe("squadia.landing.site.v1");
      expect(siteMeta.projectId).toBe(projectId);
      expect((await stat(path.join(siteDir, "styles.css"))).isFile()).toBe(true);
      expect((await stat(path.join(siteDir, "app.js"))).isFile()).toBe(true);
      expect((await stat(path.join(siteDir, "assets-data.js"))).isFile()).toBe(true);
      expect((await stat(path.join(siteDir, "assets", "brand", "logo.png"))).isFile()).toBe(true);
      // site.json must not be listed in public files? it is metadata; ensure index does not reference it.
      expect(indexHtml).not.toContain("site.json");
      const payloadAfterPublish = await engine.getLandingProjectPayload(COMPANY_ID, { projectId });
      const publication = (payloadAfterPublish.landing as Record<string, any>).publication;
      expect(publication.local.siteUrl).toBe(published.url);

      // External publish without authorization returns a plan and uploads nothing.
      const planned = await engine.landingPagePublishTool({ projectId, adapter: "vercel", waitMs: 30_000 }, runCtx());
      expect(planned.published).toBe(false);
      expect(planned.authorizationRequired).toBe(true);
      expect((planned.plan as Record<string, unknown>).totalFiles).toBeGreaterThan(4);

      // External publish with authorization using secret refs against a local stub endpoint (custom_server).
      const received: Array<{ method: string; url: string; auth: string | undefined; contentType: string | undefined; bytes: number }> = [];
      const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          received.push({ method: req.method ?? "", url: req.url ?? "", auth: req.headers.authorization, contentType: String(req.headers["content-type"] ?? ""), bytes: Buffer.concat(chunks).length });
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ url: "https://sites.example.com/casa-do-fogo/", deploymentId: "ext-1" }));
        });
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/deploy`;
      try {
        const hostWithSecret = (engine as unknown as { host: { secrets: Record<string, string> } }).host;
        hostWithSecret.secrets["secret://publish-token"] = "super-secret-token-value";
        const external = await engine.landingPagePublishTool({ projectId, adapter: "custom_server", authorize: true, endpoint, tokenRef: "secret://publish-token", waitMs: 30_000 }, runCtx());
        expect(external.published).toBe(true);
        expect(external.adapter).toBe("custom_server");
        expect(external.url).toBe("https://sites.example.com/casa-do-fogo/");
        expect(JSON.stringify(external)).not.toContain("super-secret-token-value");
        expect(received).toHaveLength(1);
        expect(received[0]!.auth).toBe("Bearer super-secret-token-value");
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }

      // A/B test creation + evaluation with real observed data
      const ab = await engine.landingPageAbTestTool({
        projectId, action: "create", name: "Headline fogo", hypothesis: "Headline sensorial converte mais",
        variant: { headline: "O fogo encontra o produto local", primaryCta: "Reservar mesa" },
        waitMs: 30_000,
      }, runCtx());
      const testId = String((ab.test as Record<string, unknown>).id);
      expect(ab.version).toBe(4);
      expect((ab.previewUrls as Array<Record<string, unknown>>).some((v) => String(v.previewUrl).includes("variant=b"))).toBe(true);

      const evalNoData = await engine.landingPageAbTestTool({ projectId, action: "evaluate", testId, results: [{ variant: "a", visitors: 4, conversions: 0 }], waitMs: 30_000 }, runCtx());
      expect(evalNoData.evaluated).toBe(true);
      expect((evalNoData.evaluation as Record<string, unknown>).winner).toBeNull();

      const evaluated = await engine.landingPageAbTestTool({
        projectId, action: "evaluate", testId,
        results: [{ variant: "a", visitors: 220, conversions: 12 }, { variant: "b", visitors: 220, conversions: 38 }],
        waitMs: 30_000,
      }, runCtx());
      expect((evaluated.evaluation as Record<string, unknown>).winner).toBe("b");
      expect((evaluated.evaluation as Record<string, unknown>).significant).toBe(true);
      expect(evaluated.version).toBe(6);

      const listed = await engine.landingPageAbTestTool({ projectId, action: "list", waitMs: 30_000 }, runCtx());
      expect((listed.tests as unknown[]).length).toBe(1);

      // Preview works without Chromium too (reports honest warning, returns preview URL and stored files).
      const preview = await engine.landingPagePreviewTool({ projectId, waitMs: 30_000 }, runCtx());
      expect(preview.previewUrl).toContain(`/projects/${projectId}/view/${COMPANY_ID}/index.html`);
      expect(preview.sourceHash).toBeTruthy();
      expect(preview.previewMode).toContain("CSP estrita");
      if ((preview.warnings as string[]).some((w) => w.includes("HyperFrames"))) {
        expect(preview.browserAvailable).toBe(false);
      } else {
        expect(preview.screenshot).toBeTruthy();
      }

      // Static audit works even when headless browser component is not installed in the test dataDir.
      const audit = await engine.landingPageAuditTool({ projectId, registerArtifacts: false, threshold: 80, waitMs: 30_000 }, runCtx());
      expect(audit.schema).toBe("squadia.landing.audit.v1");
      expect(typeof (audit.scores as Record<string, unknown>).overall).toBe("number");
      expect(Number((audit.scores as Record<string, unknown>).overall)).toBeGreaterThan(50);
      expect(Array.isArray(audit.checks)).toBe(true);
      expect((audit.checks as Array<Record<string, unknown>>).some((c) => c.category === "seo")).toBe(true);
      expect(audit.tooling).toBeTruthy();
      const browserChecks = (audit.checks as Array<Record<string, unknown>>).filter((c) => c.id === "browser.audit_unavailable");
      if (browserChecks.length > 0) {
        expect((audit.limitations as string[]).some((l) => l.includes("HyperFrames") || l.includes("Chromium"))).toBe(true);
      }
    } finally {
      await cleanup();
    }
  }, 120_000);

  it("analyzes references (traits + HTML) into principles and rejects unsafe asset paths", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const result = await engine.landingPageAnalyzeReferenceTool({
        name: "Editorial escuro", platform: "awwwards",
        description: "Ritmo editorial com tipografia condensada e grid assimétrico",
        traits: { sections: ["hero", "manifesto", "trabalhos"], motion: ["reveal no scroll"], palette: ["#0E0E10", "#D9FF3F"] },
        html: '<html><body><h1>Estúdio</h1><h2>Projetos</h2><section><img src="a.png"><form><button>Contato</button></form></section><script src="https://cdn.example.com/x.js"></script></body></html>',
        waitMs: 30_000,
      }, runCtx());
      expect(result.schema).toBe("squadia.landing.reference.v1");
      expect(result.analysisId).toBeTruthy();
      const analysis = result.analysis as Record<string, any>;
      expect(analysis.learnFrom.length).toBeGreaterThan(1);
      expect(analysis.doNotCopy.length).toBeGreaterThan(2);
      expect(analysis.recommendedArtDirection.imagery).toMatch(/originais/i);
      const htmlAnalysis = result.htmlAnalysis as Record<string, any>;
      expect(htmlAnalysis.headingCount).toBeGreaterThanOrEqual(2);
      expect(htmlAnalysis.externalScripts).toBe(1);
      expect(result.usedVision).toBe(false);
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("optimizes a weak landing document through the audit→fix cycle in a new version", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const created = await engine.landingPageCreateTool({ archetype: "saas", prompt: "SaaS de gestão", waitMs: 30_000, brief: { brandName: "GestorX", product: "Gestão para clínicas", audience: "Clínicas", valueProposition: "Agenda e prontuário", contact: { whatsapp: "5511999990101" } } }, runCtx());
      const projectId = String(created.projectId);
      const edited = await engine.landingPageEditTool({
        projectId,
        operations: [
          { type: "update_section", sectionId: "hero", patch: { props: { primaryCta: "Saiba mais" } } },
          { type: "set_theme", palette: { ink: "#EEEEEE", background: "#FFFFFF" } },
          { type: "set_seo", seo: { title: "Curto", description: "curta" } },
        ],
        waitMs: 30_000,
      }, runCtx());
      expect(edited.version).toBe(2);
      const optimized = await engine.landingPageOptimizeTool({ projectId, threshold: 85, cycles: 2, registerArtifacts: false, waitMs: 60_000 }, runCtx());
      expect(optimized.engine).toBe("landing");
      expect(optimized.changed).toBe(true);
      expect(Number(optimized.version)).toBeGreaterThan(2);
      expect((optimized.applied as string[]).length).toBeGreaterThan(0);
      const payload = await engine.getLandingProjectPayload(COMPANY_ID, { projectId });
      const doc = payload.document as Record<string, any>;
      expect(doc.seo.title.length).toBeGreaterThanOrEqual(25);
      expect(doc.seo.description.length).toBeGreaterThanOrEqual(80);
      expect(doc.sections.find((s: any) => s.type === "hero").props.primaryCta).not.toBe("Saiba mais");
      expect(doc.theme.palette.ink.toUpperCase()).not.toBe("#EEEEEE");
    } finally {
      await cleanup();
    }
  }, 120_000);
});
