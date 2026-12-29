import { describe, expect, it } from "vitest";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit } from "../src/brand.js";
import { orchestrateCreativePlan, scenesToStoryboard, type OrchestrationCapabilities } from "../src/orchestrator.js";

const brand = defaultBrandKit("11111111-1111-4111-8111-111111111111");

function capabilities(overrides: Partial<OrchestrationCapabilities> = {}): OrchestrationCapabilities {
  return {
    hardware: { tier: "workstation", gpuDetected: false },
    engines: { studio: true, ffmpeg: true, blender: false, comfyui: false, piper: false, whisper: false },
    providers: [],
    externalProvidersEnabled: false,
    allowPaidProviders: false,
    textProviders: [],
    ...overrides,
  };
}

function planFor(brief: Record<string, unknown>, format = "1:1", segment = "retail") {
  return buildArtDirection({ companyId: brand.companyId, brand, brief: { ...brief, format } as never, segment });
}

describe("Creative Orchestration Engine", () => {
  it("builds a structured rules plan for a photorealistic image without silently substituting local composition", async () => {
    const brief = {
      objective: "Fotografia publicitária fotorrealista de tênis de corrida em estúdio",
      product: "Tênis Run Pro",
      headline: "Corra mais leve",
      callToAction: "Compre agora",
      requiresPhotorealism: true,
    };
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "ad", width: 1080, height: 1080, quality: "high", maxCostCents: 500 },
      brand,
      artDirection: planFor(brief, "1:1", "retail"),
      capabilities: capabilities(),
    });
    expect(plan.schema).toBe("squadia.creative-plan.v1");
    expect(plan.planning.method).toBe("rules");
    expect(plan.format.kind).toBe("ad");
    expect(plan.copy.headline).toBe("Corra mais leve");
    expect(plan.copy.callToAction).toBe("Compre agora");
    expect(plan.visual).toBeTruthy();
    expect(plan.visual!.requiresGenerative).toBe(true);
    expect(plan.visual!.operation).toBe("local_compose");
    expect(plan.engineBudget.requiresGenerative).toBe(true);
    expect(plan.limitations.join(" ")).toMatch(/fotorrealismo|provedor/i);
    expect(plan.tasks.some((task) => task.type === "generate_image" && task.availability === "unavailable")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "review")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "export")).toBe(true);
    expect(plan.reviewCriteria.length).toBeGreaterThanOrEqual(4);
  });

  it("creates a multi-scene vertical video plan with exact duration, continuity, narration/music/subtitles", async () => {
    const brief = {
      objective: "Crie um vídeo curto vertical de 5 segundos com uma mensagem promocional animada e chamada para ação, com trilha sonora",
      product: "Café Aurora",
      offer: "20% OFF na primeira compra",
      callToAction: "Compre agora",
    };
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1080, height: 1920, fps: 30, durationMs: 5000, quality: "standard" },
      brand,
      artDirection: planFor(brief, "9:16", "food"),
      capabilities: capabilities(),
    });
    expect(plan.video).toBeTruthy();
    expect(plan.video!.mode).toBe("programmatic");
    expect(plan.video!.requestedMode).toBe("auto");
    expect(plan.video!.aspectRatio).toBe("9:16");
    expect(plan.video!.scenes.length).toBeGreaterThanOrEqual(3);
    const total = plan.video!.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
    expect(Math.abs(total - 5)).toBeLessThan(0.05);
    expect(plan.video!.scenes[0]!.onScreen.title).toBeTruthy();
    expect(plan.video!.scenes.some((scene) => scene.onScreen.cta)).toBe(true);
    expect(plan.video!.scenes.every((scene) => scene.camera && scene.imagePrompt && scene.continuity?.seed !== undefined)).toBe(true);
    expect(plan.video!.continuity.seedBase).toBeGreaterThan(0);
    expect(plan.video!.audio.musicEnabled).toBe(true);
    expect(plan.video!.audio.musicSource).toBe("procedural-original");
    expect(plan.video!.audio.narrationEnabled).toBe(true);
    expect(plan.video!.subtitles.enabled).toBe(true);
    expect(plan.tasks.some((task) => task.type === "storyboard")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "render_video")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "music" && task.engine === "ffmpeg")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "review_video")).toBe(true);
    expect(plan.limitations.join(" ")).toMatch(/programático/i);
    const storyboard = scenesToStoryboard(plan);
    expect(storyboard.schema).toBe("squadia.storyboard.v1");
    expect(storyboard.width).toBe(1080);
    expect(storyboard.height).toBe(1920);
    expect(storyboard.durationSeconds).toBeCloseTo(5, 1);
  });

  it("keeps generative video explicit and marks provider authorization/budget requirements", async () => {
    const brief = {
      objective: "Crie um vídeo generativo cinematográfico com um ator real apresentando o produto",
      product: "Relógio Atlas",
      callToAction: "Saiba mais",
    };
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1080, height: 1920, fps: 30, durationMs: 6000, maxCostCents: 100 },
      brand,
      artDirection: planFor(brief, "9:16", "retail"),
      capabilities: capabilities({
        externalProvidersEnabled: true,
        allowPaidProviders: true,
        providers: [{
          id: "veo",
          type: "google",
          kind: "video",
          title: "Google Veo",
          available: true,
          operations: ["text_to_video", "image_to_video"],
          costPerCallCents: 250,
          model: "veo-3.0-generate-preview",
        }],
      }),
    });
    expect(plan.video!.mode).toBe("generative");
    expect(plan.engineBudget.requiresGenerative).toBe(true);
    const videoTasks = plan.tasks.filter((task) => task.type === "generate_video");
    expect(videoTasks.length).toBe(plan.video!.scenes.length);
    expect(videoTasks.every((task) => task.providerId === "veo" && task.availability === "requires_authorization")).toBe(true);
    expect(plan.limitations.join(" ")).not.toMatch(/Nenhum provedor/);
  });

  it("uses an LLM planner for concept/copy/storyboard when configured and validates engines against capabilities", async () => {
    const brief = {
      objective: "Lançamento de uma linha de cosméticos veganos para pele sensível",
      product: "Linha Pura",
      callToAction: "Conheça a linha",
    };
    let capturedPrompt = "";
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1080, height: 1920, fps: 30, durationMs: 4000, quality: "standard" },
      brand,
      artDirection: planFor(brief, "9:16", "beauty"),
      capabilities: capabilities({ externalProvidersEnabled: true, textProviders: [{ id: "text-mock", type: "openai", model: "director-model" }] }),
      llm: {
        providerId: "text-mock",
        model: "director-model",
        generate: async ({ prompt, systemPrompt }) => {
          capturedPrompt = `${systemPrompt}\n${prompt}`;
          return {
            providerId: "text-mock",
            model: "director-model",
            text: JSON.stringify({
              concept: {
                name: "Pele que respira",
                bigIdea: "Pureza botânica com ciência gentil",
                narrative: "Da dúvida à confiança",
                tone: "Acolhedor e sofisticado",
                visualStyle: "Minimal editorial botânico",
                composition: "simetria suave com respiro",
                photography: { subject: "textura do sérum", lighting: "luz difusa", framing: "close macro", lens: "100mm", colorTreatment: "pastel quente" },
                cinematography: { cameraStyle: "push-in lento", movement: "pan suave", pacing: "calm", colorGrading: "film soft" },
              },
              copy: { headline: "Sua pele merece leveza", body: "Fórmula vegana para pele sensível.", callToAction: "Descubra a linha" },
              video: {
                musicMood: "calm",
                scenes: [
                  { id: "scene-1", title: "Sua pele merece leveza", purpose: "hook", narration: "Sua pele merece leveza.", imagePrompt: "close da textura do sérum em luz difusa", durationSeconds: 1.2, transition: "cut", motion: "zoom", onScreen: { title: "Sua pele merece leveza" } },
                  { id: "scene-2", title: "Fórmula vegana", purpose: "value", narration: "Fórmula vegana para pele sensível.", imagePrompt: "folhas botânicas e frasco minimalista", durationSeconds: 2.0, transition: "fade", motion: "slide-up", onScreen: { title: "Fórmula vegana", body: "Para pele sensível" } },
                  { id: "scene-3", title: "Descubra a linha", purpose: "cta", narration: "Descubra a linha.", imagePrompt: "composição final da marca com respiro", durationSeconds: 1.0, transition: "fade", motion: "zoom", onScreen: { title: "Descubra a linha", cta: "Descubra a linha" } },
                ],
              },
              reviewCriteria: ["Estética minimalista", "Legibilidade mobile"],
            }),
          };
        },
      },
    });
    expect(capturedPrompt).toContain("Lançamento de uma linha de cosméticos veganos");
    expect(plan.planning.method).toBe("llm");
    expect(plan.planning.providerId).toBe("text-mock");
    expect(plan.planning.model).toBe("director-model");
    expect(plan.concept.name).toBe("Pele que respira");
    expect(plan.concept.bigIdea).toBe("Pureza botânica com ciência gentil");
    expect(plan.copy.headline).toBe("Sua pele merece leveza");
    expect(plan.video!.scenes).toHaveLength(3);
    expect(plan.video!.scenes.map((scene) => scene.title)).toEqual(["Sua pele merece leveza", "Fórmula vegana", "Descubra a linha"]);
    expect(plan.reviewCriteria).toContain("Estética minimalista");
    // Durations scaled to the requested 4s total.
    const total = plan.video!.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
    expect(Math.abs(total - 4)).toBeLessThan(0.05);
    // Engines/operations stay validated against capabilities (no fictional provider added by LLM).
    expect(plan.tasks.every((task) => task.providerId === null || task.providerId === "veo" || task.providerId === undefined)).toBe(true);
    expect(plan.tasks.some((task) => task.type === "review_video")).toBe(true);
  });

  it("falls back deterministically when the LLM returns invalid JSON and records the reason", async () => {
    const brief = { objective: "Post de promoção de padaria", product: "Pão da Casa", callToAction: "Compre agora" };
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "ad", quality: "standard" },
      brand,
      artDirection: planFor(brief),
      capabilities: capabilities({ externalProvidersEnabled: true, textProviders: [{ id: "text-mock", type: "openai", model: "m" }] }),
      llm: {
        providerId: "text-mock",
        model: "m",
        generate: async () => ({ providerId: "text-mock", model: "m", text: "não é json" }),
      },
    });
    expect(plan.planning.method).toBe("rules");
    expect(plan.planning.fallbackReason).toMatch(/JSON/i);
    expect(plan.copy.headline).toBeTruthy();
    expect(plan.tasks.length).toBeGreaterThan(0);
  });

  it("selects Blender 3D task when requested and available, and flags its absence explicitly", async () => {
    const brief = { objective: "Render 3D isométrico do produto com giro 360 e animação", product: "Caixa Premium", callToAction: "Comprar" };
    const art = planFor(brief, "1:1", "retail");
    const withBlender = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1080, height: 1080, fps: 24, durationMs: 3000 },
      brand,
      artDirection: art,
      capabilities: capabilities({ engines: { studio: true, ffmpeg: true, blender: true, comfyui: false, piper: false } }),
    });
    expect(withBlender.visual!.mode).toBe("3d_hybrid");
    expect(withBlender.tasks.some((task) => task.type === "generate_3d" && task.engine === "blender" && task.availability === "available")).toBe(true);
    const withoutBlender = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "ad", width: 1080, height: 1080 },
      brand,
      artDirection: art,
      capabilities: capabilities(),
    });
    expect(withoutBlender.limitations.join(" ")).toMatch(/Blender não está instalado/i);
    expect(withoutBlender.tasks.some((task) => task.type === "generate_3d" && task.availability === "requires_component")).toBe(true);
  });

  it("chooses image_to_image with reference conditioning when product references exist", async () => {
    const brief = { objective: "Anúncio com a foto real do produto", product: "Bolsa Sol", callToAction: "Comprar", requiresPhotorealism: false };
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "ad", width: 1080, height: 1080, authorizeSpend: true, maxCostCents: 200 },
      brand,
      artDirection: planFor(brief),
      capabilities: capabilities({
        externalProvidersEnabled: true,
        allowPaidProviders: true,
        providers: [{
          id: "img",
          type: "gemini",
          kind: "image",
          available: true,
          operations: ["text_to_image", "image_to_image", "inpainting"],
          costPerCallCents: 10,
          models: { image_to_image: "gemini-2.5-flash-image" },
        }],
      }),
      memory: { referenceAssetIds: ["asset-product"], styleTokens: ["luz natural suave"] },
    });
    expect(plan.visual!.operation).toBe("image_to_image");
    expect(plan.visual!.referenceAssetIds).toContain("asset-product");
    const task = plan.tasks.find((entry) => entry.type === "generate_image");
    expect(task?.providerId).toBe("img");
    expect(task?.operation).toBe("image_to_image");
    expect(task?.model).toBe("gemini-2.5-flash-image");
    expect(task?.availability).toBe("available");
    expect(plan.engineBudget.estimatedCostCents).toBeGreaterThan(0);
  });
});
