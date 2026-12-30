import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { defaultBrandKit } from "../src/brand.js";
import { buildArtDirection } from "../src/art-direction.js";
import { ComponentManager, getCatalogEntry, type PlatformKey } from "../src/components.js";
import { CreativeError } from "../src/errors.js";
import { MultimodalProviderGateway } from "../src/provider-gateway.js";
import {
  buildCameraReport,
  buildOriginalStoryboard,
  buildStudioDocumentFromStoryboard,
  compareKnowledge,
  extractVideoMdSections,
  mergeSemanticIntoKnowledge,
  normalizeSemanticAnalysis,
  parseBreakdownToKnowledge,
  semanticToReviewAnswers,
} from "../src/reavideo.js";
import { orchestrateCreativePlan } from "../src/orchestrator.js";
import { layoutFor } from "../src/paths.js";
import { MemoryCreativeDb, FakeHost, COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";
import { runProcess } from "../src/process-runner.js";

function sampleBreakdown() {
  const shots = [0, 1, 2].map((i) => ({
    id: `shot_${String(i + 1).padStart(3, "0")}`,
    index: i + 1,
    start: i * 2,
    end: (i + 1) * 2,
    duration: 2,
    start_frame: i * 60,
    end_frame: (i + 1) * 60,
    transition_in: i === 0 ? "start" : i === 1 ? "cut" : "fade",
    keyframes: [{ t: i * 2, frame: i * 60, role: "first", by: "tool" }, { t: i * 2 + 1, frame: i * 60 + 30, role: "change", by: "tool" }],
    features: { camera: i === 1 ? "pan" : "static" },
    aspects: {
      framing: { measured: { shot_size: i === 0 ? "medium shot" : "close-up", subject_share: 0.4, center_x: 0.5, center_y: 0.5 } },
      camera: { measured: { support: "fixed", move: i === 1 ? "pan" : "static" } },
      lighting: { measured: { ratio: 1.4, direction: "front", warmth: 2.1 } },
    },
    deterministic: { probs: { code_render: 0.7, screen_capture: 0.15, ai_video: 0.1 }, evidence: ["rendered flat color blocks", "static background"] },
    base: {
      label: "code_render", label_zh: "code render", confidence: 0.78,
      probs: { code_render: 0.7, screen_capture: 0.15, ai_video: 0.1 }, decided_by: "deterministic",
      measured: ["rendered flat color blocks", "static background"], seen: [], uncertain: i === 2, disputed: null,
    },
    assets: { sheet: `shots/shot_00${i + 1}.jpg`, first_frame: `shots/shot_00${i + 1}_first.jpg`, last_frame: `shots/shot_00${i + 1}_last.jpg` },
    material: { origin: "rendered", has_real_material: false },
  }));
  return {
    schema: "rea-video.breakdown.v1",
    lang: "en",
    source: { path: "reference.mp4", filename: "reference.mp4", duration: 6, width: 1080, height: 1920, fps: 30, aspect_ratio: "9:16", sha256: "a".repeat(64) },
    summary: { verdict: "code / template render 100%", confidence: 0.78, shots: 3, production_mix: [{ label: "code_render", seconds: 6, ratio: 1 }], overlay_kinds: ["subtitle"], transitions: { cut: 1, fade: 1 }, packaging: ["3 subtitle lines"] },
    shots,
    audio: { has_audio: true, duration: 6, rms_dbfs: -22, peak_dbfs: -4, voice: false, music: true, sfx: 1, tempo_bpm: 110, beat_synced_edit: true },
    stems: { ok: true, original: "original.wav", vocals: "vocals.wav", music: "music.wav", effects: "effects.wav", model: "UVR-MDX-NET-Inst_HQ_3.onnx", effects_model: "bandit-v2-multi.onnx" },
    packaging: {
      counts: { text: 3 },
      text_cues: [
        { id: "text_001", kind: "subtitle", t0: 0, t1: 2, text: "REFERENCE COPY ONE", style: { fill: "#ffffff", stroke: "#000000" }, conf: 0.9 },
        { id: "text_002", kind: "subtitle", t0: 2, t1: 4, text: "REFERENCE COPY TWO", style: { fill: "#e8c477" }, conf: 0.9 },
      ],
      stickers: [],
      files: { srt: "packaging/subtitles.srt" },
    },
    aspects: {}, narrative: {}, analysis: {}, review_cast: {}, review_story: {}, moments: {},
    engine: "minimax-h3", video_context: {}, intent: {}, audio_plan: {}, sound_sources: {},
  };
}

describe("ReaVideo component & knowledge integration", () => {
  it("registra o componente opcional reavideo para todas as plataformas com integridade, licença e autorização", async () => {
    const entry = getCatalogEntry("reavideo");
    expect(entry).toBeTruthy();
    expect(entry!.kind).toBe("runtime");
    expect(entry!.installer).toBe("reavideo");
    expect(entry!.requiresAuthorization).toBe(true);
    expect(entry!.license).toMatch(/Apache-2\.0/);
    for (const platform of ["linux-x64", "linux-arm64", "win32-x64", "win32-arm64", "darwin-arm64", "darwin-x64"] as PlatformKey[]) {
      const download = entry!.platforms[platform];
      expect(download, platform).toBeTruthy();
      expect(download!.runtime?.kind).toBe("reavideo");
      if (download!.runtime?.kind !== "reavideo") continue;
      expect(download!.runtime.source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(download!.runtime.source.commit).toBe("fc2879f92e7392311aa312bbba2fe5c1a7c30362");
      expect(download!.runtime.uv.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(download!.runtime.models?.length).toBeGreaterThanOrEqual(4);
      for (const model of download!.runtime.models ?? []) expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    const tmp = await mkdtemp(path.join(os.tmpdir(), "reavideo-catalog-"));
    try {
      const manager = new ComponentManager({ layout: layoutFor(tmp), platform: "linux-x64", autoInstallEssential: false });
      await expect(manager.installComponent("reavideo", { authorize: false })).rejects.toMatchObject({ code: "authorization_required" });
      const status = await manager.status();
      expect(status.find((component) => component.id === "reavideo")?.platformSupported).toBe(true);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("normaliza breakdown em conhecimento com evidências medidas vs inferências e confiança", () => {
    const knowledge = parseBreakdownToKnowledge(sampleBreakdown() as never, { analysisId: "analysis-1" });
    expect(knowledge.schema).toBe("squadia.video-knowledge.v1");
    expect(knowledge.shots).toHaveLength(3);
    expect(knowledge.verdict.summary).toContain("code / template render");
    expect(knowledge.shots[0]!.productionMethod.evidenceType).toBe("inferred");
    expect(knowledge.shots[0]!.evidence.some((item) => item.kind === "measured" && item.source === "tools")).toBe(true);
    expect(knowledge.shots[2]!.productionMethod.uncertain).toBe(true);
    expect(knowledge.limitations.join(" ")).toMatch(/incerto|Análise determinística/);
    expect(knowledge.audio.metrics.tempoBpm).toBe(110);
    expect(knowledge.packaging.textCues).toHaveLength(2);
    expect(knowledge.creativeGuidance.doNotCopy.join(" ")).toMatch(/Não reutilizar footage/);
    expect(knowledge.creativeGuidance.beatTemplate).toHaveLength(3);
    expect(knowledge.creativeGuidance.palette).toContain("#ffffff");
    const camera = buildCameraReport(knowledge);
    expect((camera.shots as Array<Record<string, unknown>>).length).toBe(3);
    const framing = (camera.shots as Array<Record<string, unknown>>)[0]!.framing as Record<string, unknown>;
    expect(framing.evidenceType).toBe("observed");
  });

  it("gera storyboard original (sem copiar conteúdo da referência) e documento Studio/OTIO", () => {
    const knowledge = parseBreakdownToKnowledge(sampleBreakdown() as never, { analysisId: "analysis-1" });
    const brand = defaultBrandKit(COMPANY_ID);
    const storyboard = buildOriginalStoryboard(knowledge, {
      brief: {
        objective: "Anúncio original de café especial",
        product: "Café Serra Alta 250g",
        headline: "Nova colheita",
        body: "Torra média com notas de chocolate.",
        callToAction: "Compre agora",
      },
      brand,
      width: 1080,
      height: 1920,
      fps: 30,
      targetDurationSeconds: 6,
      maxScenes: 4,
      referenceAnalysisId: "analysis-1",
    });
    expect(storyboard.schema).toBe("squadia.storyboard.v1");
    expect(storyboard.scenes).toHaveLength(3);
    expect(storyboard.durationSeconds).toBeCloseTo(6, 1);
    const allText = storyboard.scenes.map((scene) => `${scene.title} ${scene.onScreen.title ?? ""} ${scene.onScreen.body ?? ""} ${scene.narration}`).join(" ");
    expect(allText).not.toMatch(/REFERENCE COPY/);
    expect(allText).toMatch(/Nova colheita|Café Serra Alta/);
    expect(storyboard.scenes[0]!.imagePrompt).toMatch(/ORIGINAL|não copiar|Não copiar/i);
    expect(storyboard.metadata?.referenceAnalysisId).toBe("analysis-1");
    expect(storyboard.metadata?.ipPolicy).toBe("techniques_and_structure_only_no_content_copy");
    const doc = buildStudioDocumentFromStoryboard(storyboard, brand, { name: "Storyboard Teste", referenceAnalysisId: "analysis-1" });
    expect(doc.kind).toBe("video");
    expect((doc.metadata?.storyboard as { schema?: string }).schema).toBe("squadia.storyboard.v1");
    expect(doc.layers.length).toBeGreaterThan(3);
  });

  it("compara referência e resultado com métricas determinísticas e sugestões", () => {
    const reference = parseBreakdownToKnowledge(sampleBreakdown() as never, { analysisId: "ref" });
    const modified = sampleBreakdown();
    modified.shots = modified.shots.slice(0, 2);
    modified.shots[1]!.end = 4;
    modified.source.width = 1920;
    modified.source.height = 1080;
    modified.source.duration = 4;
    modified.summary.verdict = "live action";
    const target = parseBreakdownToKnowledge(modified as never, { analysisId: "target" });
    const comparison = compareKnowledge(reference, target);
    expect(comparison.schema).toBe("squadia.video-compare.v1");
    expect(Number(comparison.score)).toBeGreaterThanOrEqual(0);
    expect(Number(comparison.score)).toBeLessThanOrEqual(100);
    expect((comparison.dimensions as Record<string, number>).aspectRatio).toBeLessThan(100);
    expect((comparison.suggestions as string[]).length).toBeGreaterThan(0);
    expect(String(comparison.ipNotice)).toMatch(/não reutilize/i);
  });

  it("integra orientação de referência ao orquestrador mantendo copy original e limitações explícitas", async () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({
      companyId: COMPANY_ID,
      brand,
      brief: { objective: "Criar vídeo original de café", product: "Café Serra Alta", headline: "Colheita 2026", callToAction: "Compre agora", format: "9:16" },
      segment: "food",
      format: "9:16",
      createdAt: new Date().toISOString(),
    });
    const orchestrated = await orchestrateCreativePlan({
      companyId: COMPANY_ID,
      brief: { objective: "Criar vídeo original de café", product: "Café Serra Alta", headline: "Colheita 2026", callToAction: "Compre agora", language: "pt-BR" },
      spec: { kind: "video", width: 1080, height: 1920, fps: 30, durationMs: 6000, videoMode: "programmatic" },
      brand,
      artDirection: plan,
      capabilities: {
        hardware: { tier: "standard", gpuDetected: false, summary: "test" },
        engines: { studio: true, ffmpeg: true, blender: false, comfyui: false, piper: false, whisper: false },
        providers: [],
        externalProvidersEnabled: false,
        allowPaidProviders: false,
      },
      referenceVideo: {
        analysisId: "ref-analysis",
        sourceSha256: "b".repeat(64),
        shots: [
          { index: 1, durationSeconds: 2, purpose: "hook", camera: "push-in", framing: "medium shot", lighting: "soft key", transitionIn: "start", productionMethod: "code_render", evidenceType: "inferred", confidence: 0.8 },
          { index: 2, durationSeconds: 2, purpose: "value", camera: "static", framing: "close-up", lighting: "warm rim", transitionIn: "cut", productionMethod: "code_render", evidenceType: "inferred", confidence: 0.7 },
          { index: 3, durationSeconds: 2, purpose: "cta", camera: "zoom", framing: "wide", lighting: "soft key", transitionIn: "fade", productionMethod: "code_render", evidenceType: "inferred", confidence: 0.75 },
        ],
        styleTokens: ["referência: ritmo 3 cenas"],
        doNotCopy: ["Não copiar conteúdo protegido."],
      },
    });
    expect(orchestrated.video?.scenes).toHaveLength(3);
    expect(orchestrated.video?.scenes.map((scene) => scene.durationSeconds)).toEqual([2, 2, 2]);
    expect(orchestrated.video?.scenes[1]!.imagePrompt).toMatch(/ORIGINAL|não copiar/i);
    expect(orchestrated.limitations.join(" ")).toMatch(/referência audiovisual/);
    expect(orchestrated.referenceVideo?.analysisId).toBe("ref-analysis");
    expect(orchestrated.referenceVideo?.doNotCopy).toContain("Não copiar conteúdo protegido.");
    expect(orchestrated.video?.scenes[0]!.title).toBe("Colheita 2026");
    expect(orchestrated.video?.scenes[2]!.onScreen.cta).toBe("Compre agora");
  });

  it("lê VIDEO.md seletivamente por seções e mescla revisão semântica com proveniência", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "reavideo-package-"));
    try {
      await mkdir(path.join(tmp, "video"), { recursive: true });
      await writeFile(path.join(tmp, "VIDEO.md"), "---\nname: ref\n---\n# Ref\n\nResumo do vídeo.\n", "utf8");
      await writeFile(path.join(tmp, "video", "timeline.md"), "# Timeline\n\n#01 0-2 | made~ code render\n", "utf8");
      await writeFile(path.join(tmp, "video", "sound.md"), "# Sound\n\nMúsica em 110 BPM.\n", "utf8");
      const selected = await extractVideoMdSections(tmp, ["video", "timeline"]);
      expect(selected.availableSections).toContain("packaging");
      expect((selected.sections as Array<Record<string, unknown>>).map((entry) => entry.section)).toEqual(["video", "timeline"]);
      expect(String((selected.sections as Array<Record<string, unknown>>)[0]!.content)).toContain("Resumo do vídeo");
      expect(Number(selected.approxTokens)).toBeGreaterThan(0);
      const knowledge = parseBreakdownToKnowledge(sampleBreakdown() as never, { analysisId: "analysis-1" });
      const semantic = {
        schema: "squadia.video-semantic.v1", status: "available",
        overview: { summary: "Vídeo demonstrando café.", hook: "Abre com close no produto.", visualStyle: "editorial quente", observed: ["embalagem visível"], inferred: ["ritmo pensado para retenção"], limitations: [] },
        shots: [{ shotId: "shot_001", description: "Close na embalagem", evidenceType: "observed", confidence: 0.82, evidence: ["produto centralizado"], camera: { movement: "push-in", framing: "close-up" }, lighting: "luz suave", label_probs: { code_render: 0.8, screen_capture: 0.2 }, scenePrompt: { image: "Prompt original de cena de café" } }],
        cast: { style: "editorial quente", characters: [], scenes: [], props: [{ name: "Embalagem de café" }] },
        techniques: [{ name: "motion gráfico 2D", description: "camadas vetoriais animadas", shotIds: ["shot_001"], confidence: 0.7, evidence: "formas planas" }],
        originalScenePrompts: [{ sceneIndex: 1, imagePrompt: "Prompt original de cena de café", confidence: 0.7 }],
      };
      const normalizedSemantic = normalizeSemanticAnalysis(semantic as unknown as Record<string, unknown>, knowledge);
      const merged = mergeSemanticIntoKnowledge(knowledge, normalizedSemantic);
      expect(merged.shots[0]!.evidence.some((item) => item.source === "gateway" && item.kind === "observed")).toBe(true);
      expect(merged.shots[0]!.description).toBe("Close na embalagem");
      expect(merged.evidence.some((item) => item.source === "gateway")).toBe(true);
      expect(merged.inferences.some((item) => item.source === "gateway")).toBe(true);
      expect(merged.creativeGuidance.styleTokens.join(" ")).toMatch(/editorial quente/);
      const answers = semanticToReviewAnswers(semantic, knowledge);
      expect(answers).toBeTruthy();
      expect((answers!.shots as Array<Record<string, unknown>>)[0]!.id).toBe("shot_001");
      expect((answers!.story as Record<string, unknown>).summary).toContain("Vídeo demonstrando");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("Provider Gateway executa análise multimodal real por HTTP local com custo, autorização e uso registrado", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += String(chunk); });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
        requests.push({ url: req.url, headers: req.headers, body: parsed });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ overview: { summary: "ok local multimodal" } }) } }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const db = new MemoryCreativeDb();
      const host = new FakeHost({ secrets: { visionSecret: "unit-test-token-not-real" } });
      const gateway = new MultimodalProviderGateway({ host, db });
      const config = {
        externalProvidersEnabled: true,
        allowPaidProviders: true,
        maxExternalCallsPerJob: 4,
        maxCostCentsPerJob: 30,
        providers: [{
          id: "local-vlm", kind: "vision" as const, type: "openai" as const, baseUrl: `http://127.0.0.1:${port}/v1`,
          secretRef: "visionSecret", model: "local-vl", costPerCallCents: 10,
        }],
      };
      const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#22c55e" } }).png().toBuffer();
      const result = await gateway.analyzeImages(config, {
        prompt: "Descreva a cena", systemPrompt: "Responda JSON", images: [{ bytes: png, filename: "frame.png", contentType: "image/png" }], authorizeSpend: true,
      }, { companyId: COMPANY_ID, jobId: "job-1", workDir: "/tmp", authorizeSpend: true });
      expect(result.providerId).toBe("local-vlm");
      expect(result.text).toContain("ok local multimodal");
      expect(requests).toHaveLength(1);
      const body = requests[0]!.body as { messages: Array<{ content: unknown }> };
      const content = body.messages[1]!.content as Array<Record<string, unknown>>;
      expect(content.some((part) => part.type === "image_url")).toBe(true);
      const usage = db.usage.filter((row) => row.jobId === "job-1" && (row.metadata as Record<string, unknown>).operation === "vision_analyze");
      expect(usage).toHaveLength(1);
      expect(usage[0]!.costCents).toBe(10);
      await expect(gateway.analyzeImages(config, {
        prompt: "Sem autorização", images: [{ bytes: png, filename: "frame.png", contentType: "image/png" }],
      }, { companyId: COMPANY_ID, jobId: "job-2", workDir: "/tmp", authorizeSpend: false })).rejects.toMatchObject({ code: "spend_authorization_required" });
      await expect(gateway.analyzeImages({ ...config, externalProvidersEnabled: false }, {
        prompt: "Desligado", images: [{ bytes: png, filename: "frame.png", contentType: "image/png" }], authorizeSpend: true,
      }, { companyId: COMPANY_ID, jobId: "job-3", workDir: "/tmp", authorizeSpend: true })).rejects.toMatchObject({ code: "external_providers_disabled" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("importa referência audiovisual autorizada com isolamento e memória, rejeitando uso sem autorização/cross-client", async () => {
    const ffmpeg = await runProcess("ffmpeg", ["-version"], { timeoutMs: 5000 }).catch(() => null);
    if (!ffmpeg || ffmpeg.exitCode !== 0) return;
    const { engine, db, cleanup } = await createTestEngine();
    const tmp = await mkdtemp(path.join(os.tmpdir(), "reavideo-import-"));
    try {
      const videoPath = path.join(tmp, "ref.mp4");
      const made = await runProcess("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x173b2b:s=160x284:d=1:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", videoPath], { timeoutMs: 30_000 });
      if (made.exitCode !== 0) return;
      const videoB64 = (await import("node:fs/promises")).readFile(videoPath).then((bytes) => bytes.toString("base64"));
      const dataBase64 = await videoB64;
      await expect(engine.videoReferenceImportTool({ source: { dataBase64, filename: "ref.mp4" }, clientId: "client-a" }, runCtx())).rejects.toMatchObject({ code: "reference_authorization_required" });
      const imported = await engine.videoReferenceImportTool({
        source: { dataBase64, filename: "ref.mp4" }, clientId: "client-a", campaignId: "campaign-a",
        authorizedUse: true, rightsHolder: "SquadIA Demo", authorizationNote: "Vídeo original de teste",
        license: { type: "original-work", commercialUse: true },
      }, runCtx());
      expect(imported.assetId).toBeTruthy();
      expect(imported.memoryId).toBeTruthy();
      const memory = await db.getMemoryItem(String(imported.memoryId));
      expect(memory?.kind).toBe("video-reference");
      expect(memory?.clientId).toBe("client-a");
      expect(memory?.content.referenceAuthorized).toBe(true);
      await expect(engine.videoReferenceImportTool({
        assetId: String(imported.assetId), clientId: "client-b", campaignId: "campaign-a", authorizedUse: true,
      }, runCtx())).rejects.toMatchObject({ code: "reference_cross_client_forbidden" });
      await expect(engine.videoAnalyzeTool({ analysisId: String(imported.analysisId ?? "00000000-0000-4000-8000-000000000000") }, runCtx())).rejects.toBeInstanceOf(CreativeError);
      // Sem componente ReaVideo instalado, a análise falha com instrução explícita, não com mock.
      await expect(engine.videoAnalyzeTool({
        assetId: String(imported.assetId), clientId: "client-a", campaignId: "campaign-a", authorizedUse: true, waitMs: 0,
      }, runCtx())).rejects.toMatchObject({ code: "component_required" });
    } finally {
      await rm(tmp, { recursive: true, force: true });
      await cleanup();
    }
  }, 60_000);
});
