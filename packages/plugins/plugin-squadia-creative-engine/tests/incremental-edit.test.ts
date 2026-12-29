import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { defaultBrandKit } from "../src/brand.js";
import { planForTest } from "./plan-fixture.js";
import { composePipelineDocument, normalizeProductionBrief, normalizeProductionSpec } from "../src/pipeline.js";
import { applyIncrementalEdits, describeEditPlan, planIncrementalEdits } from "../src/incremental-edit.js";
import { createTestEngine, COMPANY_ID, runCtx } from "./helpers.js";

const brand = defaultBrandKit(COMPANY_ID);
const plan = planForTest(brand);

function baseDocument(withProduct = false) {
  return composePipelineDocument({
    brief: normalizeProductionBrief({
      objective: "Anúncio de bolsa feminina com oferta especial",
      product: "Bolsa Sol",
      offer: "20% OFF",
      headline: "Bolsa Sol — estilo para o dia a dia",
      body: "Couro premium e acabamento artesanal.",
      callToAction: "Comprar agora",
    }),
    plan,
    brand,
    width: 1080,
    height: 1080,
    kind: "ad",
    generatedAsset: null,
    references: withProduct ? [{ id: "prod-1", kind: "product-photo", name: "Bolsa Sol", role: "product-photo", assetId: "11111111-1111-4111-8111-111111111111", approved: true }] : [],
    attempt: 1,
    feedback: null,
  });
}

function layerMap(doc: ReturnType<typeof baseDocument>) {
  return new Map(doc.layers.map((layer) => [layer.id, layer]));
}

describe("Incremental edit engine", () => {
  it("changes only the headline and preserves every other layer byte-for-byte", () => {
    const document = baseDocument();
    const editPlan = planIncrementalEdits({
      instruction: 'Altere apenas a headline para "Oferta Relâmpago de Verão"',
      document,
      brief: { headline: document.layers.find((layer) => layer.id === "headline")?.text },
    });
    expect(editPlan.operations).toEqual([{ type: "set_headline", text: "Oferta Relâmpago de Verão" }]);
    expect(editPlan.requiresAssetRegeneration).toBe(false);
    const result = applyIncrementalEdits({ document, brief: { headline: "Antigo" }, operations: editPlan.operations, instruction: editPlan.instruction });
    const before = layerMap(document);
    const after = layerMap(result.document);
    expect(after.get("headline")!.text).toBe("Oferta Relâmpago de Verão");
    expect(result.brief.headline).toBe("Oferta Relâmpago de Verão");
    expect(result.changedLayers).toEqual(["headline"]);
    for (const [id, original] of before.entries()) {
      if (id === "headline") continue;
      expect(JSON.stringify(after.get(id))).toBe(JSON.stringify(original));
      expect(result.preservedLayers).toContain(id);
    }
    expect(result.document.background).toBe(document.background);
    expect(Array.isArray(result.document.metadata.editHistory)).toBe(true);
  });

  it("replaces only the product photo source while preserving geometry, text, logo and CTA", () => {
    const document = baseDocument(true);
    const productBefore = layerMap(document).get("product-photo")!;
    expect(productBefore.source?.assetId).toBe("11111111-1111-4111-8111-111111111111");
    const editPlan = planIncrementalEdits({
      instruction: "Troque o produto pela foto aprovada [Bolsa Nova]",
      document,
      references: [{ id: "prod-2", name: "Bolsa Nova", role: "product-photo", assetId: "22222222-2222-4222-8222-222222222222", kind: "product-photo" }],
    });
    expect(editPlan.operations).toEqual([{ type: "replace_layer_source", target: "product-photo", assetId: "22222222-2222-4222-8222-222222222222", instructions: "Troque o produto pela foto aprovada [Bolsa Nova]" }]);
    const result = applyIncrementalEdits({ document, brief: {}, operations: editPlan.operations });
    const productAfter = layerMap(result.document).get("product-photo")!;
    expect(productAfter.source?.assetId).toBe("22222222-2222-4222-8222-222222222222");
    expect(productAfter.x).toBe(productBefore.x);
    expect(productAfter.y).toBe(productBefore.y);
    expect(productAfter.width).toBe(productBefore.width);
    expect(productAfter.fit).toBe(productBefore.fit);
    const before = layerMap(document);
    for (const [id, original] of before.entries()) {
      if (id === "product-photo") continue;
      expect(JSON.stringify(layerMap(result.document).get(id))).toBe(JSON.stringify(original));
    }
  });

  it("adapts format to 9:16 preserving content and keeping all layers inside canvas", () => {
    const document = baseDocument(true);
    const editPlan = planIncrementalEdits({ instruction: "Adapte para story 9:16", document });
    expect(editPlan.operations[0]!.type).toBe("adapt_format");
    const result = applyIncrementalEdits({ document, brief: {}, operations: editPlan.operations });
    expect(result.document.width).toBe(1080);
    expect(result.document.height).toBe(1920);
    expect(result.document.kind).toBe("story");
    expect(result.document.layers.find((layer) => layer.id === "headline")?.text).toBe(document.layers.find((layer) => layer.id === "headline")?.text);
    for (const layer of result.document.layers) {
      expect(layer.x).toBeGreaterThanOrEqual(0);
      expect(layer.y).toBeGreaterThanOrEqual(0);
      expect(layer.x + layer.width).toBeLessThanOrEqual(1080);
      expect(layer.y + layer.height).toBeLessThanOrEqual(1920);
    }
    expect((result.document.metadata.adaptedFrom as { width: number }).width).toBe(1080);
  });

  it("adjusts lighting without touching typography/logo layers", () => {
    const document = baseDocument();
    const editPlan = planIncrementalEdits({ instruction: "Corrija a iluminação deixando mais claro", document });
    expect(editPlan.operations.some((op) => op.type === "adjust_lighting")).toBe(true);
    const result = applyIncrementalEdits({ document, brief: {}, operations: editPlan.operations });
    for (const id of ["headline", "cta-text", "brand-wordmark"]) {
      if (!layerMap(document).has(id)) continue;
      expect(JSON.stringify(layerMap(result.document).get(id))).toBe(JSON.stringify(layerMap(document).get(id)));
    }
    expect(result.document.metadata.lightingAdjustment).toBe("brighter");
  });

  it("removes the offer badge together with its label and applies deterministic background colors", () => {
    const document = baseDocument();
    expect(layerMap(document).has("offer-badge")).toBe(true);
    expect(layerMap(document).has("offer-badge-text")).toBe(true);
    const removal = planIncrementalEdits({ instruction: "Remova o selo de oferta", document });
    const removed = applyIncrementalEdits({ document, brief: {}, operations: removal.operations });
    expect(layerMap(removed.document).has("offer-badge")).toBe(false);
    expect(layerMap(removed.document).has("offer-badge-text")).toBe(false);
    const colorPlan = planIncrementalEdits({ instruction: "Mude o fundo para #0B1220", document });
    expect(colorPlan.operations).toEqual([{ type: "set_background", value: "#0B1220" }]);
    const recolored = applyIncrementalEdits({ document, brief: {}, operations: colorPlan.operations });
    expect(recolored.document.background).toBe("#0B1220");
    expect(layerMap(recolored.document).get("headline")!.text).toBe(layerMap(document).get("headline")!.text);
  });

  it("handles vibrant style, scene regeneration metadata and ambiguous requests honestly", () => {
    const document = baseDocument();
    const vibrantPlan = planIncrementalEdits({ instruction: "Deixe as cores mais vibrantes e alegres", document });
    expect(vibrantPlan.operations.some((op) => op.type === "apply_style")).toBe(true);
    const vibrant = applyIncrementalEdits({ document, brief: {}, operations: vibrantPlan.operations });
    expect(layerMap(vibrant.document).get("headline")!.fontFamily).toBe(layerMap(document).get("headline")!.fontFamily);
    const regenPlan = planIncrementalEdits({ instruction: "Regenere a cena 2 mantendo as outras", document });
    expect(regenPlan.operations.filter((op) => op.type === "regenerate_scene")).toEqual([{ type: "regenerate_scene", sceneId: "scene-2" }]);
    expect(regenPlan.requiresAssetRegeneration).toBe(true);
    const regen = applyIncrementalEdits({ document, brief: {}, operations: regenPlan.operations });
    expect(regen.document.metadata.regenerateScenes).toEqual(["scene-2"]);
    const ambiguousPlan = planIncrementalEdits({ instruction: "Deixe tudo diferente", document });
    expect(ambiguousPlan.operations).toHaveLength(0);
    expect(ambiguousPlan.ambiguities.length).toBeGreaterThan(0);
    expect(describeEditPlan(ambiguousPlan)).toMatch(/Nenhuma operação/);
    const noop = applyIncrementalEdits({ document, brief: {}, operations: [] });
    expect(noop.changedLayers).toHaveLength(0);
    expect(noop.preservedLayers.length).toBe(document.layers.length);
  });
});

describe("Incremental edit integration with production pipeline", () => {
  it("delivers a new project version and artifact lineage with untouched layers preserved", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Bolsa & Cia",
        palette: { primary: "#7C3AED", secondary: "#A78BFA", accent: "#F59E0B", background: "#1E1B4B", surface: "#312E81", text: "#F5F3FF", muted: "#C4B5FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const base = await engine.productionRun({
        name: "Bolsa Sol",
        brief: {
          objective: "Anúncio de bolsa feminina com oferta",
          product: "Bolsa Sol",
          offer: "20% OFF",
          headline: "Bolsa Sol — estilo para o dia a dia",
          body: "Couro premium e acabamento artesanal.",
          callToAction: "Comprar agora",
        },
        spec: { kind: "ad", width: 1080, height: 1080, threshold: 85, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const baseRun = base.run as Record<string, unknown>;
      expect(baseRun.status).toBe("succeeded");
      const baseProjectId = String(baseRun.projectId);
      const baseDoc = (await engine.studioProjectGet(COMPANY_ID, { projectId: baseProjectId })).document as { layers: Array<{ id: string; text?: string }>; metadata: Record<string, unknown> };
      const baseHeadline = baseDoc.layers.find((layer) => layer.id === "headline")!.text;
      const baseBackground = JSON.stringify(baseDoc.layers.find((layer) => layer.id === "background"));

      const edited = await engine.incrementalEditTool({
        runId: String(baseRun.id),
        instruction: 'Altere apenas a headline para "Oferta de Verão Imperdível"',
        spec: { threshold: 85, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const editRun = edited.run as Record<string, unknown>;
      expect(editRun.status).toBe("succeeded");
      const editResult = editRun.result as Record<string, unknown>;
      expect((editResult.delivered as Record<string, unknown>).artifactId).toBeTruthy();
      expect(editResult.editPlan).toBeTruthy();
      expect((editResult.editPlan as Record<string, unknown>).instruction).toContain("headline");
      expect(editResult.lineage).toMatchObject({ baseRunId: baseRun.id, baseProjectId });
      const editArtifact = await db.getArtifact(String((editResult.delivered as Record<string, unknown>).artifactId));
      expect(editArtifact).toBeTruthy();
      expect((editArtifact!.metadata.editPlan as Record<string, unknown>).instruction).toBeTruthy();
      expect((editArtifact!.metadata.lineage as Record<string, unknown>).baseRunId).toBe(baseRun.id);
      expect(editArtifact!.metadata.studioProjectId).toBe(baseProjectId);

      const projectAfter = await db.getStudioProject(baseProjectId);
      expect(projectAfter!.version).toBeGreaterThan(1);
      const docAfter = (await engine.studioProjectGet(COMPANY_ID, { projectId: baseProjectId })).document as { layers: Array<{ id: string; text?: string }>; metadata: Record<string, unknown> };
      const headlineAfter = docAfter.layers.find((layer) => layer.id === "headline")!;
      expect(headlineAfter.text).toBe("Oferta de Verão Imperdível");
      expect(headlineAfter.text).not.toBe(baseHeadline);
      expect(JSON.stringify(docAfter.layers.find((layer) => layer.id === "background"))).toBe(baseBackground);
      expect(docAfter.layers.find((layer) => layer.id === "cta-text")?.text).toBe("Comprar agora");
      expect(docAfter.layers.find((layer) => layer.id === "body")?.text).toBe("Couro premium e acabamento artesanal.");
      expect(Array.isArray(docAfter.metadata.editHistory)).toBe(true);
      const versions = await db.listStudioVersions(baseProjectId, COMPANY_ID, 10);
      expect(versions.length).toBeGreaterThanOrEqual(2);
    } finally {
      await cleanup();
    }
  }, 90_000);

  it("replaces a product photo by assetId during incremental edit and preserves all other layers", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Loja Sol",
        palette: { primary: "#0E7490", secondary: "#22D3EE", accent: "#F59E0B", background: "#082F49", surface: "#0C4A6E", text: "#F0F9FF", muted: "#BAE6FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const oldBytes = await sharp({ create: { width: 400, height: 400, channels: 4, background: "#DC2626" } }).png().toBuffer();
      const newBytes = await sharp({ create: { width: 400, height: 400, channels: 4, background: "#2563EB" } }).png().toBuffer();
      const oldAsset = await engine.assets.save({ companyId: COMPANY_ID, kind: "product-photo", name: "Bolsa Antiga", bytes: oldBytes, filename: "bolsa-antiga.png", contentType: "image/png", status: "approved", approved: true });
      const base = await engine.productionRun({
        name: "Bolsa com produto",
        brief: {
          objective: "Anúncio com a foto real do produto",
          product: "Bolsa Sol",
          headline: "Bolsa Sol original",
          body: "Produto em destaque.",
          callToAction: "Comprar agora",
        },
        spec: { kind: "ad", width: 1080, height: 1080, threshold: 85, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const baseRun = base.run as Record<string, unknown>;
      expect(baseRun.status).toBe("succeeded");
      const newAsset = await engine.assets.save({ companyId: COMPANY_ID, kind: "product-photo", name: "Bolsa Nova", bytes: newBytes, filename: "bolsa-nova.png", contentType: "image/png", status: "approved", approved: true });
      const projectId = String(baseRun.projectId);
      const baseDoc = (await engine.studioProjectGet(COMPANY_ID, { projectId })).document as { layers: Array<{ id: string; source?: { assetId?: string }; text?: string }> };
      const baseProduct = baseDoc.layers.find((layer) => layer.id === "product-photo" || layer.id === "product-photo-overlay" || layer.id === "product-card");
      expect(baseProduct).toBeTruthy();
      const originalProductLayer = baseDoc.layers.find((layer) => layer.id === "product-photo");
      if (originalProductLayer) expect(originalProductLayer.source?.assetId).toBe(oldAsset.id);

      const edited = await engine.incrementalEditTool({
        runId: String(baseRun.id),
        instruction: "Troque o produto pela foto aprovada [Bolsa Nova]",
        operations: [{ type: "replace_layer_source", target: "product-photo", assetId: newAsset.id }],
        spec: { threshold: 85, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const editRun = edited.run as Record<string, unknown>;
      expect(editRun.status).toBe("succeeded");
      const docAfter = (await engine.studioProjectGet(COMPANY_ID, { projectId })).document as { layers: Array<{ id: string; source?: { assetId?: string }; text?: string }> };
      const productAfter = docAfter.layers.find((layer) => layer.id === "product-photo");
      expect(productAfter?.source?.assetId).toBe(newAsset.id);
      expect(docAfter.layers.find((layer) => layer.id === "headline")?.text).toBe("Bolsa Sol original");
      expect(docAfter.layers.find((layer) => layer.id === "cta-text")?.text).toBe("Comprar agora");
      const editArtifact = await db.getArtifact(String((((editRun.result as Record<string, unknown>).delivered) as Record<string, unknown>).artifactId));
      expect((editArtifact!.metadata.editPlan as Record<string, unknown>).operations).toBeTruthy();
      expect((editArtifact!.metadata.editPlan as { preservedLayers: string[] }).preservedLayers).toContain("headline");
    } finally {
      await cleanup();
    }
  }, 90_000);
});
