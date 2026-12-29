import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createTestEngine, MemoryCreativeDb, runCtx, COMPANY_ID, ISSUE_ID } from "./helpers.js";
import {
  composePipelineDocument,
  executeProductionPipeline,
  normalizeProductionBrief,
  normalizeProductionSpec,
  type ProductionPipelineRuntime,
} from "../src/pipeline.js";
import { defaultBrandKit } from "../src/brand.js";
import { normalizeStudioDocument } from "../src/studio.js";
import type { ArtDirectionPlan } from "../src/art-direction.js";

function planFor(brand: ReturnType<typeof defaultBrandKit>): ArtDirectionPlan {
  return {
    schema: "squadia.art-direction.v1",
    id: "ad-test",
    segment: "health",
    segmentLabel: "Saúde",
    name: "Direção teste",
    conceptName: "Cuidado próximo",
    creativeConcept: "Cuidado próximo e confiável",
    rationale: "teste",
    visualLanguage: { style: "clean", keywords: ["clínica"], moodboard: [], doList: [], avoidList: [] },
    photography: { subject: "sorriso", lighting: "suave", framing: "close", lens: "50mm", depthOfField: "média", colorTreatment: "natural" },
    composition: { layoutStyle: "editorial-left", grid: "4 colunas", hierarchy: "título > apoio > CTA", balance: "assimétrico", focalPoint: "título", density: "airy", safeAreaPct: 6, whitespaceRatio: 0.35, alignment: "left", imageTreatment: "cover" },
    typography: { headingFont: brand.fonts.heading, bodyFont: brand.fonts.body, headingWeight: 700, headingCase: "original", scaleRatio: 2, tracking: 0, maxTitleLines: 3, bodyLineHeight: 1.3, pairingRationale: "teste" },
    color: { palette: brand.palette, derivedFromBrand: true, mode: "dark", backgroundStyle: "tonal", accentUsage: "CTA", contrastStrategy: "alto contraste", gradientPolicy: "subtle" },
    imagery: { mode: "typographic", assetPrompts: [], productPhotoGuidance: "", backgroundTreatment: "", overlayStrategy: "" },
    motion: { pacing: "measured", transitions: ["fade"], easing: "ease-out", camera: "fixa", typographyAnimation: "fade" },
    avoidPatterns: [],
    moodboardPalette: [brand.palette.primary, brand.palette.accent],
    brief: { objective: "teste", product: "Clínica Vida", segment: "health" },
    seed: "test",
  } as ArtDirectionPlan;
}

describe("production quality pipeline", () => {
  it("runs the full local deterministic pipeline and delivers only after visual review + Artifact Manager", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Clínica Vida",
        palette: {
          primary: "#0E7490",
          secondary: "#22D3EE",
          accent: "#F59E0B",
          background: "#082F49",
          surface: "#0C4A6E",
          text: "#F0F9FF",
          muted: "#BAE6FD",
        },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const result = await engine.productionRun(
        {
          name: "Campanha clínica",
          brief: {
            objective: "Anúncio para agendar avaliação odontológica",
            product: "Clínica Vida",
            audience: "Adultos 30-55 anos",
            channel: "Instagram feed",
            format: "1:1",
            segment: "health",
            headline: "Seu sorriso nas mãos certas",
            body: "Avaliação completa com equipe especializada e atendimento humanizado.",
            callToAction: "Agende agora",
            offer: "Avaliação gratuita",
            mandatoryText: ["Agende agora", "CRO 12x sem juros"],
          },
          spec: { kind: "ad", threshold: 85, maxAttempts: 2, timeoutMs: 60_000 },
        },
        runCtx(),
      );
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      const delivered = (run.result as Record<string, unknown>).delivered as Record<string, unknown>;
      expect(delivered.artifactId).toBeTruthy();
      const artifact = await db.getArtifact(String(delivered.artifactId));
      expect(artifact).toBeTruthy();
      expect(artifact!.contentType).toBe("image/png");
      expect(artifact!.reviewState).toBe("pending_approval");
      expect(artifact!.attachmentId).toBeTruthy();
      expect(artifact!.issueId).toBe(ISSUE_ID);
      expect((artifact!.metadata as Record<string, unknown>).pipelineRunId).toBe(run.id);
      expect((artifact!.metadata as Record<string, unknown>).score).toBeGreaterThanOrEqual(85);
      const meta = await sharp(await readFile(artifact!.filePath)).metadata();
      expect(meta.format).toBe("png");
      expect(meta.width).toBe(1080);
      expect(meta.height).toBe(1080);

      const steps = result.steps as Array<{ stage: string; status: string; score?: number }>;
      const stageNames = steps.map((step) => step.stage);
      for (const stage of ["briefing", "art_direction", "reference_selection", "composition", "rendering", "visual_review", "delivery"]) {
        expect(stageNames).toContain(stage);
      }
      expect(steps.find((step) => step.stage === "visual_review" && step.status === "succeeded")!.score).toBeGreaterThanOrEqual(85);

      const runId = String(run.id);
      const projectId = String(run.projectId);
      const project = await db.getStudioProject(projectId);
      expect(project).toBeTruthy();
      expect(project!.version).toBe(1);
      const doc = await engine.studioProjectGet(COMPANY_ID, { projectId });
      const document = doc.document as { layers: Array<{ id: string; text?: string }> };
      expect(document.layers.some((layer) => layer.id === "headline" && layer.text === "Seu sorriso nas mãos certas")).toBe(true);
      expect(document.layers.some((layer) => layer.id === "mandatory-text-1" && layer.text === "CRO 12x sem juros")).toBe(true);
      expect(await db.listVisualReviews({ companyId: COMPANY_ID, artifactId: artifact!.id })).toHaveLength(0);

      const fetched = await engine.productionGet(COMPANY_ID, { runId });
      expect((fetched.run as Record<string, unknown>).status).toBe("succeeded");
      const listed = await engine.productionList(COMPANY_ID, { status: "succeeded" });
      expect((listed.runs as Array<{ runId: string }>).some((entry) => entry.runId === runId)).toBe(true);
    } finally {
      await cleanup();
    }
  }, 90_000);

  it("preserves approved product photos deterministically when composing", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const photo = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 240, g: 240, b: 245, alpha: 1 } } }).png().toBuffer();
      const saved = await engine.assetLibrarySave(
        {
          kind: "product-photo",
          name: "Embalagem oficial",
          clientId: "cliente-a",
          campaignId: "campanha-1",
          bytesBase64: photo.toString("base64"),
          filename: "produto.png",
          contentType: "image/png",
          license: { type: "owned", holder: "Cliente", commercialUse: true },
          provenance: { source: "manual", originalPhoto: true },
        },
        runCtx(),
      );
      const assetId = String(saved.assetId);
      await engine.assetLibraryUpdate({ assetId, action: "approve" }, runCtx());
      const result = await engine.productionRun(
        {
          name: "Campanha com produto",
          brief: {
            objective: "Anúncio de produto com fidelidade de embalagem",
            product: "Embalagem oficial",
            headline: "Novo sabor",
            callToAction: "Compre agora",
            mandatoryText: ["Compre agora"],
          },
          spec: { kind: "ad", clientId: "cliente-a", campaignId: "campanha-1", threshold: 85, maxAttempts: 2, timeoutMs: 60_000 },
        },
        runCtx(),
      );
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      const project = await db.getStudioProject(String(run.projectId));
      const document = project!.document as { layers: Array<{ id: string; source?: { assetId?: string }; metadata?: Record<string, unknown> }>; metadata: Record<string, unknown> };
      const productLayer = document.layers.find((layer) => layer.id === "product-photo");
      expect(productLayer).toBeTruthy();
      expect(productLayer!.source?.assetId).toBe(assetId);
      expect(productLayer!.metadata?.exactFidelity).toBe(true);
      expect((document.metadata.pipeline as Record<string, unknown>).productPhotoPreserved).toBe(true);
    } finally {
      await cleanup();
    }
  }, 90_000);

  it("creates a real AI-directed video (MP4) when kind=video and FFmpeg is available", async () => {
    const { findOnPath } = await import("../src/components.js");
    if (!(await findOnPath(["ffmpeg"]))) return;
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.productionRun(
        {
          name: "Vídeo criado pela IA",
          brief: { objective: "Crie um vídeo curto promocional para a clínica com oferta de avaliação gratuita", product: "Clínica Vida" },
          spec: { kind: "video", width: 320, height: 240, fps: 8, durationMs: 1000, threshold: 85, maxAttempts: 2, timeoutMs: 60_000 },
        },
        runCtx(),
      );
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      const delivered = (run.result as Record<string, unknown>).delivered as Record<string, unknown>;
      const artifact = await db.getArtifact(String(delivered.artifactId));
      expect(artifact).toBeTruthy();
      expect(artifact!.contentType).toBe("video/mp4");
      expect(artifact!.filename.endsWith(".mp4")).toBe(true);
      const renderingStep = (result.steps as Array<{ stage: string; details?: Record<string, unknown> }>).find((step) => step.stage === "rendering");
      expect(renderingStep?.details).toMatchObject({ contentType: "video/mp4", fps: 8, frames: 8 });
      const bytes = await readFile(artifact!.filePath);
      expect(bytes.length).toBeGreaterThan(500);
      expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
    } finally {
      await cleanup();
    }
  }, 120_000);

  it("refuses to approve material requiring photorealism without OCR/multimodal review", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.productionRun(
        {
          name: "Foto realista sem provedor",
          brief: {
            objective: "Fotografia publicitária ultrarrealista de produto",
            product: "Produto X",
            headline: "Realismo total",
            requiresPhotorealism: true,
            callToAction: "Conheça",
          },
          spec: { kind: "image", threshold: 85, maxAttempts: 2, timeoutMs: 60_000 },
        },
        runCtx(),
      );
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("needs_revision");
      const runResult = run.result as Record<string, unknown>;
      expect(runResult.delivered).toBeNull();
      expect(runResult.reason).toBe("quality_threshold_not_met");
      expect(runResult.attempts).toBe(2);
      const issues = runResult.unresolvedIssues as Array<{ code?: string }>;
      expect(issues.some((issue) => issue.code === "multimodal_review_unavailable")).toBe(true);
      expect([...db.artifacts.values()].filter((artifact) => (artifact.metadata as Record<string, unknown>).tool === "creative_production_run")).toHaveLength(0);
      const steps = result.steps as Array<{ stage: string; status: string; details?: Record<string, unknown> }>;
      expect(steps.filter((step) => step.stage === "refinement").length).toBeGreaterThanOrEqual(1);
      expect(steps.find((step) => step.stage === "delivery")!.status).toBe("failed");
    } finally {
      await cleanup();
    }
  }, 90_000);
});

describe("production pipeline orchestrator with injected runtime", () => {
  function mockRuntime(overrides: Partial<ProductionPipelineRuntime> = {}) {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = planFor(brand);
    const delivered: Array<Record<string, unknown>> = [];
    const reviews: Array<Record<string, unknown>> = [];
    const runtime: ProductionPipelineRuntime = {
      companyId: COMPANY_ID,
      jobId: null,
      runId: "run-1",
      issueId: ISSUE_ID,
      workDir: require("node:os").tmpdir(),
      config: { externalProvidersEnabled: false },
      brand,
      resolveArtDirection: async () => ({ plan, rowId: "ad-1", summary: {} }),
      selectReferences: async () => [],
      generateVisual: async () => [],
      persistStudioProject: async ({ document }) => ({ projectId: "project-1", version: 1 + document.layers.length * 0 }),
      review: async (input) => {
        reviews.push({ attempt: input.attempt, threshold: input.threshold });
        if (input.attempt === 1) {
          return {
            passed: false,
            score: 71,
            threshold: input.threshold,
            criticalFailures: [{ code: "text_overlap", message: 'Sobreposição indevida "Título"' }],
            suggestions: ["Reduzir sobreposição e aumentar contraste"],
            methods: { deterministic: true, sceneGraph: true, ocr: "unavailable", multimodal: "unavailable" },
            visualReviewId: "vr-1",
          };
        }
        return {
          passed: true,
          score: 91,
          threshold: input.threshold,
          criticalFailures: [],
          suggestions: [],
          methods: { deterministic: true, sceneGraph: true, ocr: "unavailable", multimodal: "unavailable" },
          visualReviewId: "vr-2",
        };
      },
      deliver: async (input) => {
        delivered.push({ filename: input.filename, attempt: input.attempt, score: input.review.score });
        return { artifactId: "artifact-1", filename: input.filename };
      },
      resolveStudioSource: async () => null,
      remainingCostCents: async () => 100,
      usedCostCents: async () => 0,
      ...overrides,
    };
    return { runtime, delivered, reviews, brand, plan };
  }

  it("refines up to maxAttempts, records every stage and delivers once after passing", async () => {
    const db = new MemoryCreativeDb();
    const { runtime, delivered, reviews } = mockRuntime({
      resolveStudioSource: async (source) => {
        if (source.assetId) return null;
        return null;
      },
    });
    // Review doesn't need image assets because compose falls back to typography.
    const result = await executeProductionPipeline(runtime, {
      runId: "run-1",
      name: "Teste",
      brief: { objective: "Peça", product: "Produto", headline: "Título", callToAction: "Comprar" },
      spec: { threshold: 85, maxAttempts: 3, timeoutMs: 60_000 },
      issueId: ISSUE_ID,
      db,
    });
    expect(result.run.status).toBe("succeeded");
    expect(result.run.attempts).toBe(2);
    expect(reviews).toHaveLength(2);
    expect(delivered).toEqual([{ filename: expect.stringContaining("v2"), attempt: 2, score: 91 }]);
    expect(result.steps.filter((step) => step.stage === "visual_review").map((step) => step.status)).toEqual(["needs_revision", "succeeded"]);
    expect(result.steps.filter((step) => step.stage === "refinement")).toHaveLength(1);
    expect(result.steps.find((step) => step.stage === "refinement")!.status).toBe("succeeded");
    expect(result.steps.find((step) => step.stage === "delivery")!.status).toBe("succeeded");
  });

  it("stops refinement when budget is exhausted and never delivers rejected material", async () => {
    const db = new MemoryCreativeDb();
    let remaining = 50;
    let reviewCalls = 0;
    const { runtime, delivered } = mockRuntime({
      remainingCostCents: async () => remaining,
      review: async (input) => {
        reviewCalls += 1;
        remaining = 0;
        return {
          passed: false,
          score: 60,
          threshold: input.threshold,
          criticalFailures: [{ code: "low_quality", message: "Qualidade insuficiente" }],
          suggestions: ["Refazer"],
          methods: { deterministic: true, sceneGraph: true },
          visualReviewId: "vr-x",
        };
      },
      usedCostCents: async () => 10,
    });
    const result = await executeProductionPipeline(runtime, {
      runId: "run-1",
      name: "Budget",
      brief: { objective: "Peça", product: "Produto", headline: "Título", callToAction: "Comprar" },
      spec: { threshold: 90, maxAttempts: 4, timeoutMs: 60_000, maxCostCents: 50 },
      issueId: ISSUE_ID,
      db,
    });
    expect(result.run.status).toBe("needs_revision");
    expect(result.run.attempts).toBe(1);
    expect(reviewCalls).toBe(1);
    expect(delivered).toHaveLength(0);
    expect((result.run.result as Record<string, unknown>).reason).toBe("budget_exhausted");
    expect(result.run.costCents).toBe(10);
    expect(result.steps.find((step) => step.stage === "delivery")!.status).toBe("failed");
  });

  it("derives lay-friendly headline/body/CTA from a natural-language objective", () => {
    const brief = normalizeProductionBrief({
      objective: "Quero um post para Instagram anunciando promoção de 30% em bolsas femininas até domingo",
    });
    expect(brief.headline).toBeTruthy();
    expect(brief.headline!.toLowerCase()).toContain("promoção de 30%");
    expect(brief.callToAction).toBe("Comprar agora");
    expect(brief.headline).not.toContain("Crie");
    const clinic = normalizeProductionBrief({ objective: "Crie um anúncio para agendar avaliação odontológica" });
    expect(clinic.callToAction).toBe("Agende agora");
    expect(clinic.headline!.toLowerCase()).toContain("avaliação");
  });

  it("refinement adds missing mandatory texts and decorative accents deterministically", () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = planFor(brand);
    const brief = normalizeProductionBrief({
      objective: "Peça",
      product: "Produto",
      headline: "Título",
      callToAction: "Comprar",
      forbiddenText: ["promoção ilegal"],
    });
    const spec = normalizeProductionSpec({ kind: "image" });
    const base = composePipelineDocument({
      brief: { ...brief, headline: "Título promoção ilegal" },
      plan,
      brand,
      width: spec.width ?? 1080,
      height: spec.height ?? 1080,
      kind: "image",
      generatedAsset: null,
      references: [],
      attempt: 1,
      feedback: null,
    });
    const headline = base.layers.find((layer) => layer.id === "headline")!;
    expect(headline.text!.toLowerCase()).not.toContain("promoção ilegal");
    const refined = composePipelineDocument({
      brief,
      plan,
      brand,
      width: 1080,
      height: 1080,
      kind: "image",
      generatedAsset: null,
      references: [],
      attempt: 2,
      feedback: {
        attempt: 1,
        score: 70,
        passed: false,
        criticalFailures: [{ code: "required_text_missing", message: 'Texto obrigatório ausente: "Registro profissional 12345"' }],
        suggestions: ["Incluir texto"],
      },
    });
    expect(refined.layers.some((layer) => layer.id === "mandatory-text-1" && layer.text === "Registro profissional 12345")).toBe(true);
    expect(refined.layers.some((layer) => layer.id === "refinement-accent-ring")).toBe(true);
    expect(refined.layers.some((layer) => layer.id === "refinement-glow")).toBe(true);
    const normalized = normalizeStudioDocument(refined);
    expect(normalized.layers.every((layer) => layer.x >= 0 && layer.y >= 0 && layer.x + layer.width <= 1080 && layer.y + layer.height <= 1080)).toBe(true);
  });
});
