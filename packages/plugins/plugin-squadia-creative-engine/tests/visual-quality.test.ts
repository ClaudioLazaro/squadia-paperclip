import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { setBrandKit } from "../src/brand.js";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit } from "../src/brand.js";
import { ProviderService } from "../src/providers.js";
import { buildStarterScene } from "../src/scene-builder.js";
import { prepareScene, renderSceneToImage } from "../src/scene-graph.js";
import { reviewVisual, VISUAL_REVIEW_THRESHOLD, visualReviewRubricDescription } from "../src/visual-review.js";
import { COMPANY_ID, FakeHost, MemoryCreativeDb, createTestEngine, runCtx } from "./helpers.js";

const HEALTH_PALETTE = { primary: "#1F4E4A", secondary: "#A7C7B8", accent: "#E0A96D", background: "#F7F4EE", surface: "#FFFFFF", text: "#16302D", muted: "#5E736F" };

async function setupHealthEngine() {
  const ctx = await createTestEngine();
  await setBrandKit(ctx.db, ctx.engine.layout, COMPANY_ID, {
    name: "Clínica Sorriso", language: "pt-BR", palette: HEALTH_PALETTE,
    fonts: { heading: "DM Serif Display", body: "Inter" },
  });
  const ad = await ctx.engine.artDirectionTool({ brief: { objective: "Avaliação gratuita para clínica odontológica", product: "Clínica odontológica", format: "1:1", audience: "Famílias do bairro" }, segment: "health" }, runCtx());
  const saved = await ctx.engine.sceneSaveTool({
    artDirectionId: ad.artDirectionId, name: "Hero Sorriso", width: 1080, height: 1080,
    content: { title: "Seu sorriso novo começa aqui", subtitle: "Avaliação gratuita esta semana", body: "Atendimento humanizado com tecnologia digital.", eyebrow: "Odontologia estética", cta: "Agende agora", footer: "Clínica Sorriso" },
  }, runCtx());
  return { ...ctx, ad, saved };
}

describe("Visual Quality Engine", () => {
  it("approves a well-composed scene at >=85 with rubric evidence and never claims multimodal without a vision provider", async () => {
    const { engine, db, saved, cleanup } = await setupHealthEngine();
    try {
      const rendered = await engine.sceneRenderTool({ sceneId: saved.sceneId, format: "png", review: true, brief: "Avaliação gratuita para clínica odontológica", expectedText: ["Seu sorriso novo começa aqui", "Agende agora"] }, runCtx());
      expect(rendered.jobStatus).toBe("succeeded");
      const review = rendered.visualReview as Record<string, unknown>;
      expect(review.passed).toBe(true);
      expect(Number(review.score)).toBeGreaterThanOrEqual(VISUAL_REVIEW_THRESHOLD);
      expect(review.threshold).toBe(85);
      const rubric = review.rubric as Record<string, { score: number; max: number }>;
      expect(rubric.composition.max).toBe(25);
      expect(rubric.visualElements.max).toBe(20);
      expect(rubric.typography.max).toBe(15);
      expect(rubric.brand.max).toBe(15);
      expect(rubric.briefing.max).toBe(15);
      expect(rubric.technical.max).toBe(10);
      expect(review.criticalFailures).toEqual([]);
      const methods = review.methods as Record<string, unknown>;
      expect(methods.deterministic).toBe(true);
      expect(methods.sceneGraph).toBe(true);
      expect(methods.multimodal).toBe("unavailable");
      expect(methods.ocr).toBe("unavailable");
      expect(methods.visionProvider).toBeNull();
      expect((review.limitations as string[]).join(" ")).toMatch(/multimodal|determinísticas/i);
      expect(db.visualReviews.size).toBe(1);
      const stored = [...db.visualReviews.values()][0]!;
      expect(stored.passed).toBe(true);
      expect(stored.evidence).toBeTruthy();
      const artifact = await db.getArtifact(String((rendered.artifact as Record<string, unknown>).id));
      expect((artifact!.metadata.visualReview as Record<string, unknown>).score).toBe(review.score);
    } finally {
      await cleanup();
    }
  });

  it("rejects blank images with a critical failure regardless of technical validity", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const blankPath = path.join(dataDir, "blank.png");
      await writeFile(blankPath, await sharp({ create: { width: 600, height: 600, channels: 4, background: "#FFFFFF" } }).png().toBuffer());
      const registered = await engine.registerArtifactTool({ source: { filePath: blankPath }, filename: "blank.png", contentType: "image/png" }, runCtx());
      const artifactId = (registered.artifact as Record<string, unknown>).id as string;
      const reviewed = await engine.visualReviewTool({ source: { artifactId }, brief: "Anúncio de clínica odontológica" }, runCtx());
      expect(reviewed.jobStatus).toBe("succeeded");
      const report = reviewed as unknown as { passed: boolean; score: number; criticalFailures: Array<{ code: string }>; methods: Record<string, unknown>; rubric: Record<string, { score: number; max: number }> };
      expect(report.passed).toBe(false);
      expect(report.criticalFailures.map((f) => f.code)).toContain("blank_image");
      expect(report.methods.multimodal).toBe("unavailable");
      expect(report.methods.ocr).toBe("unavailable");
      expect(db.listVisualReviews && (await db.listVisualReviews({ companyId: COMPANY_ID, artifactId, limit: 5 })).length).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it("forces rejection on critical layout failures and missing required text even with high partial scores", async () => {
    const { engine, cleanup } = await setupHealthEngine();
    try {
      const rendered = await engine.sceneRenderTool({ sceneId: "missing", format: "png" }, runCtx()).catch((err) => err);
      void rendered;
      const good = await engine.sceneListTool({}, runCtx());
      const sceneId = (good.scenes as Array<Record<string, unknown>>)[0]!.sceneId as string;
      const render = await engine.sceneRenderTool({ sceneId, format: "png", review: false }, runCtx());
      const artifactId = (render.artifact as Record<string, unknown>).id as string;
      const missingText = await engine.visualReviewTool({
        source: { artifactId },
        sceneId,
        brief: "Avaliação gratuita para clínica odontológica",
        expectedText: ["Promoção relâmpago imperdível"],
      }, runCtx());
      const report = missingText as unknown as { passed: boolean; criticalFailures: Array<{ code: string; message: string }>; suggestions: string[] };
      expect(report.passed).toBe(false);
      expect(report.criticalFailures.some((f) => f.code === "required_text_missing")).toBe(true);
      expect(report.suggestions.join(" ")).toMatch(/Promoção relâmpago/);

      const invalidScene = {
        schema: "squadia.scene.v1", width: 700, height: 700, background: "#F7F4EE",
        theme: { palette: HEALTH_PALETTE, fonts: { heading: "DM Serif Display", body: "Inter" } },
        layers: [
          { id: "a", type: "text", text: "Primeiro bloco sobreposto", x: 80, y: 120, width: 420, fontFamily: "Inter", fontSize: 46, fontWeight: 700, color: "#16302D", allowOverlap: false },
          { id: "b", type: "text", text: "Segundo bloco sobreposto", x: 100, y: 130, width: 420, fontFamily: "Inter", fontSize: 46, fontWeight: 700, color: "#16302D", allowOverlap: false },
          { id: "over", type: "text", text: "Texto que transborda da caixa sem autoFit", x: 40, y: 300, width: 8, height: 24, fontFamily: "Inter", fontSize: 32, color: "#16302D", autoFit: false, maxLines: 2 },
        ],
      };
      const savedInvalid = await engine.sceneSaveTool({ scene: invalidScene, name: "Sobreposta" }, runCtx());
      expect(savedInvalid.layoutOk).toBe(false);
      const forced = await engine.sceneRenderTool({ sceneId: savedInvalid.sceneId, format: "png", review: true, allowLayoutErrors: true, expectedText: ["Primeiro bloco sobreposto"] }, runCtx());
      const review = forced.visualReview as Record<string, unknown>;
      expect(review.passed).toBe(false);
      const criticalCodes = (review.criticalFailures as Array<{ code: string }>).map((f) => f.code);
      expect(criticalCodes).toContain("text_overlap");
      expect(criticalCodes).toContain("text_overflow_width");
      expect((review.methods as Record<string, unknown>).multimodal).toBe("unavailable");
    } finally {
      await cleanup();
    }
  });

  it("blends multimodal review + OCR when a vision provider is available and degrades honestly when it fails", async () => {
    const { engine, db, cleanup } = await setupHealthEngine();
    try {
      const scenes = await engine.sceneListTool({}, runCtx());
      const sceneId = (scenes.scenes as Array<Record<string, unknown>>)[0]!.sceneId as string;
      const render = await engine.sceneRenderTool({ sceneId, format: "png", review: false }, runCtx());
      const artifact = await db.getArtifact(String((render.artifact as Record<string, unknown>).id));
      const brand = defaultBrandKit(COMPANY_ID);
      void brand;
      const visionPayload = {
        scores: { composition: 23, visualElements: 18, typography: 14, brand: 14, briefing: 14 },
        criticalIssues: [],
        suggestions: ["Aumentar levemente o respiro entre subtítulo e CTA"],
        ocrText: "Seu sorriso novo começa aqui Agende agora Odontologia estética",
        evidence: [{ criterion: "typography", finding: "Hierarquia clara entre título e CTA" }],
      };
      let called = 0;
      const withVision = await reviewVisual({
        sourcePath: artifact!.filePath,
        filename: artifact!.filename,
        contentType: artifact!.contentType,
        brand: await engine.brandGet(COMPANY_ID).then((r) => r.brand as never),
        scene: (await engine.sceneGetTool({ sceneId }, runCtx())).scene as never,
        sceneAudit: undefined,
        brief: "Avaliação gratuita para clínica odontológica",
        expectedText: ["Seu sorriso novo começa aqui", "Agende agora"],
        components: engine.components,
        vision: {
          available: true,
          providerId: "mock-vision",
          call: async () => {
            called += 1;
            return { providerId: "mock-vision", model: "vision-test", text: JSON.stringify(visionPayload), parsed: visionPayload };
          },
        },
      });
      expect(called).toBe(1);
      expect(withVision.methods.multimodal).toBe("vision");
      expect(withVision.methods.ocr).toBe("vision");
      expect(withVision.methods.visionProvider).toBe("mock-vision");
      expect(withVision.methods.visionModel).toBe("vision-test");
      expect(withVision.criticalFailures).toEqual([]);
      expect(withVision.score).toBeGreaterThanOrEqual(VISUAL_REVIEW_THRESHOLD);
      expect(withVision.rubric.composition.score).toBeGreaterThan(0);
      expect(withVision.evidence.some((e) => e.method === "vision")).toBe(true);
      expect(withVision.evidence.some((e) => e.method === "ocr" && e.check === "required_text")).toBe(true);
      expect(withVision.suggestions.join(" ")).toContain("respiro");
      expect(withVision.limitations.join(" ")).not.toMatch(/Nenhum provedor|indisponível/i);

      const failing = await reviewVisual({
        sourcePath: artifact!.filePath,
        filename: artifact!.filename,
        contentType: artifact!.contentType,
        brand: await engine.brandGet(COMPANY_ID).then((r) => r.brand as never),
        brief: "Avaliação gratuita",
        components: engine.components,
        vision: {
          available: true,
          providerId: "mock-vision",
          call: async () => { throw new Error("provider offline"); },
        },
      });
      expect(failing.methods.multimodal).toBe("unavailable");
      expect(failing.methods.ocr).toBe("unavailable");
      expect(failing.methods.visionProvider).toBeNull();
      expect(failing.limitations.join(" ")).toMatch(/indisponível|offline/i);
      expect(visualReviewRubricDescription().reduce((sum, entry) => sum + entry.max, 0)).toBe(100);
    } finally {
      await cleanup();
    }
  });

  it("calls OpenAI-compatible vision endpoint with bearer secret, image data URL, spend/usage tracking", async () => {
    const host = new FakeHost({ secrets: { "vision-key": "secret-token-xyz" } });
    const db = new MemoryCreativeDb();
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    host.fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      captured.push({ url: String(url), init });
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ scores: { composition: 20 } } ) } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const service = new ProviderService({ host, db });
    const config = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      openaiBaseUrl: "https://mock.openai.local/v1",
      openaiApiKey: "vision-key",
      openaiVisionModel: "vision-model-x",
    };
    const result = await service.reviewImage(config, {
      prompt: "Avalie a peça",
      imageBytes: Buffer.from([1, 2, 3]),
      contentType: "image/png",
    }, { companyId: COMPANY_ID, jobId: "job-vision", workDir: "/tmp", authorizeSpend: false });
    expect(result.providerId).toBe("openai");
    expect(result.model).toBe("vision-model-x");
    expect(captured).toHaveLength(1);
    expect(captured[0]!.url).toBe("https://mock.openai.local/v1/chat/completions");
    const headers = new Headers(captured[0]!.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer secret-token-xyz");
    const body = JSON.parse(String(captured[0]!.init?.body));
    expect(body.model).toBe("vision-model-x");
    const userContent = body.messages[1].content as Array<Record<string, unknown>>;
    expect(String((userContent[1]!.image_url as { url: string }).url)).toMatch(/^data:image\/png;base64,/);
    const usage = await db.listProviderUsage("job-vision");
    expect(usage).toHaveLength(1);
    expect(usage[0]!.kind).toBe("vision");
    // Paid vision providers require explicit spend authorization.
    const paid = new ProviderService({ host, db });
    await expect(paid.reviewImage({
      externalProvidersEnabled: true,
      allowPaidProviders: true,
      maxCostCentsPerJob: 100,
      providers: [{ id: "paid-vision", kind: "vision", type: "openai", baseUrl: "https://mock.openai.local/v1", model: "v", costPerCallCents: 25 }],
    }, { prompt: "x", imageBytes: Buffer.from([1]), contentType: "image/png" }, { companyId: COMPANY_ID, jobId: "job-vision", workDir: "/tmp", authorizeSpend: false })).rejects.toMatchObject({ code: "spend_authorization_required" });
  });

  it("keeps visual review honest for a scene without metadata: typography is capped, not invented", async () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand, segment: "tech", brief: { objective: "Lançar plataforma", format: "1:1" } });
    const built = await buildStarterScene({ plan, brand, width: 900, height: 900, content: { title: "Plataforma que escala", subtitle: "Automação para operações", cta: "Começar agora" } });
    const prep = await prepareScene(built.scene, { theme: built.scene.theme });
    const image = await renderSceneToImage(prep, "png");
    const tempPath = path.join("/tmp", `sq-review-${Date.now()}.png`);
    await writeFile(tempPath, image.buffer);
    const { rm } = await import("node:fs/promises");
    try {
      const report = await reviewVisual({
        sourcePath: tempPath,
        filename: "review.png",
        contentType: "image/png",
        brand,
        artDirection: plan,
        brief: "Lançar plataforma de automação",
        components: { resolveBinary: async () => null } as never,
      });
      expect(report.rubric.typography.score).toBeLessThanOrEqual(15 * 0.65 + 0.1);
      expect(report.limitations.join(" ")).toMatch(/Tipografia sem scene graph|multimodal/i);
      expect(report.methods.multimodal).toBe("unavailable");
      expect(report.methods.ocr).toBe("unavailable");
      const file = await readFile(tempPath);
      expect(file.length).toBeGreaterThan(0);
    } finally {
      await rm(tempPath, { force: true });
    }
  });
});
