import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { runProcess } from "../src/process-runner.js";
import { createTestEngine, FakeHost, MemoryCreativeDb, COMPANY_ID, runCtx } from "./helpers.js";

async function pngBytes(color: string, width = 512, height = 512): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();
}

describe("Creative Engine evolution production flows", () => {
  it("produces a real multi-scene programmatic video with storyboard, temporal review, music and subtitle sidecars", async () => {
    const { findOnPath } = await import("../src/components.js");
    if (!(await findOnPath(["ffmpeg"]))) return;
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Café Aurora",
        palette: { primary: "#7C3AED", secondary: "#A78BFA", accent: "#F59E0B", background: "#1E1B4B", surface: "#312E81", text: "#F5F3FF", muted: "#C4B5FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const result = await engine.productionRun({
        name: "Vídeo multicenas Aurora",
        brief: {
          objective: "Crie um vídeo curto vertical de 2 segundos com trilha sonora e chamada para ação",
          product: "Café Aurora",
          offer: "20% OFF na primeira compra",
          callToAction: "Compre agora",
          script: "Café Aurora chegou. Torra especial para o seu dia. Compre agora com 20% OFF.",
        },
        spec: { kind: "video", width: 320, height: 240, fps: 8, durationMs: 2000, quality: "standard", threshold: 85, maxAttempts: 1, timeoutMs: 120_000 },
      }, runCtx());
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      const runResult = run.result as Record<string, unknown>;
      expect(runResult.videoMode).toBe("programmatic");
      expect(runResult.deliveryEngine).toMatch(/programmatic/);
      const storyboard = runResult.storyboard as { sceneCount: number; scenes: Array<Record<string, unknown>>; durationSeconds: number };
      expect(storyboard.sceneCount).toBeGreaterThanOrEqual(3);
      expect(storyboard.scenes.map((scene) => scene.title).join(" ")).toMatch(/Café Aurora/);
      const delivered = runResult.delivered as Record<string, unknown>;
      expect(delivered.filename).toMatch(/\.mp4$/);
      const artifact = await db.getArtifact(String(delivered.artifactId));
      expect(artifact).toBeTruthy();
      expect(artifact!.contentType).toBe("video/mp4");
      expect((artifact!.metadata.storyboard as { sceneCount?: number }).sceneCount).toBeGreaterThanOrEqual(3);
      expect(artifact!.metadata.videoMode).toBe("programmatic");
      // Narration/music status is explicit; music generated real original WAV track.
      const steps = result.steps as Array<{ stage: string; status: string; details?: Record<string, unknown> }>;
      const orchestration = steps.find((step) => step.stage === "orchestration")!;
      expect(orchestration.status).toBe("succeeded");
      expect((orchestration.details?.planning as { method?: string }).method).toBe("rules");
      const rendering = steps.find((step) => step.stage === "rendering")!;
      expect(rendering.details?.mode).toBe("programmatic");
      expect(Number(rendering.details?.frames)).toBeGreaterThanOrEqual(10);
      expect(rendering.details?.subtitles).toBeTruthy();
      expect(rendering.details?.audioTracks).toMatchObject({ music: true });
      const composition = steps.find((step) => step.stage === "composition")!;
      const doc = await engine.studioProjectGet(COMPANY_ID, { projectId: String(run.projectId) });
      const projectDoc = doc.document as { metadata: { storyboard?: { scenes?: unknown[] }; videoMode?: string } };
      expect(projectDoc.metadata.videoMode).toBe("programmatic");
      expect(projectDoc.metadata.storyboard?.scenes?.length).toBeGreaterThanOrEqual(3);
      expect(composition.details?.storyboard).toBeTruthy();
      // Subtitle sidecar artifacts registered.
      const sidecarArtifacts = [...db.artifacts.values()].filter((entry) => entry.metadata.sidecarRole);
      expect(sidecarArtifacts.map((entry) => entry.metadata.sidecarRole).sort()).toEqual(["subtitles-srt", "subtitles-vtt"]);
      // Visual review included temporal continuity dimension.
      const review = steps.find((step) => step.stage === "visual_review")!;
      const dimensions = review.details?.dimensions as Record<string, number | null> | undefined;
      expect(dimensions?.temporalContinuity).not.toBeNull();
      expect(Number(dimensions?.temporalContinuity)).toBeGreaterThan(0);
    } finally {
      await cleanup();
    }
  }, 120_000);

  it("blocks premium quality without multimodal vision review instead of auto-approving deterministic checks", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Clínica Premium",
        palette: { primary: "#0E7490", secondary: "#22D3EE", accent: "#F59E0B", background: "#082F49", surface: "#0C4A6E", text: "#F0F9FF", muted: "#BAE6FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const result = await engine.productionRun({
        name: "Premium sem visão",
        brief: { objective: "Post premium de clínica", product: "Clínica Premium", headline: "Atendimento excelente", callToAction: "Agende agora" },
        spec: { kind: "ad", quality: "premium", threshold: 91, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const run = result.run as Record<string, unknown>;
      const runResult = run.result as Record<string, unknown>;
      expect(run.status).toBe("needs_revision");
      expect(runResult.outcome).toBe("needs_revision");
      expect(runResult.delivered).toBeNull();
      const issues = runResult.unresolvedIssues as Array<{ code?: string; message?: string }>;
      expect(issues.some((issue) => issue.code === "multimodal_review_unavailable")).toBe(true);
      expect(issues.find((issue) => issue.code === "multimodal_review_unavailable")?.message).toMatch(/premium/i);
      expect([...db.artifacts.values()].filter((artifact) => artifact.metadata.tool === "creative_production_run")).toHaveLength(0);
    } finally {
      await cleanup();
    }
  }, 90_000);

  it("forwards real product reference images + creative memory tokens to a multimodal provider and records provenance", async () => {
    const db = new MemoryCreativeDb();
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const generatedImage = await pngBytes("#1D4ED8", 512, 512);
    const host = new FakeHost();
    host.fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      captured.push({ url: String(url), init });
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [
              { text: "Imagem publicitária gerada" },
              { inlineData: { mimeType: "image/png", data: generatedImage.toString("base64") } },
            ],
          },
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    host.configs[COMPANY_ID] = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      providers: [{
        id: "gemini-img",
        kind: "image",
        type: "gemini",
        baseUrl: "https://mock.gemini.local/v1beta",
        secretRef: "gemini-key",
        model: "gemini-2.5-flash-image",
        models: { image_to_image: "gemini-2.5-flash-image" },
        costPerCallCents: 0,
        enabled: true,
      }],
    };
    host.secrets["gemini-key"] = "test-secret-value";
    const { engine, cleanup } = await createTestEngine({ host, db });
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Loja Sol",
        palette: { primary: "#0E7490", secondary: "#22D3EE", accent: "#F59E0B", background: "#082F49", surface: "#0C4A6E", text: "#F0F9FF", muted: "#BAE6FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const productBytes = await pngBytes("#DC2626", 400, 400);
      const productAsset = await engine.assets.save({
        companyId: COMPANY_ID,
        clientId: "client-sol",
        kind: "product-photo",
        name: "Bolsa Sol oficial",
        bytes: productBytes,
        filename: "bolsa-sol.png",
        contentType: "image/png",
        status: "approved",
        approved: true,
      });
      const memory = await engine.memorySaveTool({
        clientId: "client-sol",
        kind: "product",
        name: "Bolsa Sol — memória de campanha",
        scope: "client",
        assetId: productAsset.id,
        content: {
          promptSuffix: "preservar logotipo dourado e couro caramelo",
          styleTokens: ["luz natural suave", "fundo minimalista"],
          seed: 777,
        },
      }, runCtx());
      const result = await engine.productionRun({
        name: "Anúncio com produto real",
        brief: {
          objective: "Anúncio com a foto real do produto em cena minimalista",
          product: "Bolsa Sol",
          headline: "Bolsa Sol — eleve seu estilo",
          body: "Couro premium com acabamento artesanal.",
          callToAction: "Comprar agora",
        },
        spec: { kind: "ad", width: 512, height: 512, clientId: "client-sol", threshold: 85, maxAttempts: 1, timeoutMs: 60_000 },
      }, runCtx());
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      expect(captured).toHaveLength(1);
      expect(captured[0]!.url).toContain("gemini-2.5-flash-image:generateContent");
      const body = JSON.parse(String(captured[0]!.init?.body)) as { contents?: Array<{ parts?: Array<Record<string, unknown>> }> };
      const parts = body.contents?.[0]?.parts ?? [];
      const promptText = parts.map((part) => typeof part.text === "string" ? part.text : "").join("\n");
      expect(promptText).toMatch(/preservar logotipo dourado e couro caramelo|Bolsa Sol/);
      const inlineImages = parts.filter((part) => Boolean(part.inlineData));
      expect(inlineImages.length).toBeGreaterThanOrEqual(1);

      const steps = result.steps as Array<{ stage: string; details?: Record<string, unknown> }>;
      const assetStep = steps.find((step) => step.stage === "asset_generation")!;
      expect(assetStep.details?.operation).toBe("image_to_image");
      expect((assetStep.details?.asset as { providerId?: string }).providerId).toBe("gemini-img");
      const orchestration = steps.find((step) => step.stage === "orchestration")!;
      expect((orchestration.details?.memory as { referenceAssetIds?: string[] }).referenceAssetIds).toContain(productAsset.id);
      expect((orchestration.details?.memory as { tokens?: string[] }).tokens?.join(" ")).toMatch(/luz natural suave/);

      const generatedAsset = await engine.db.getAsset(String((assetStep.details?.asset as { assetId?: string }).assetId));
      expect(generatedAsset).toBeTruthy();
      expect(generatedAsset!.provenance.operation).toBe("image_to_image");
      expect(Array.isArray(generatedAsset!.provenance.referenceImages)).toBe(true);
      const refImages = generatedAsset!.provenance.referenceImages as Array<{ assetId?: string; version?: number; sha256?: string }>;
      expect(refImages.some((ref) => ref.assetId === productAsset.id && ref.version === 1 && ref.sha256 === productAsset.sha256)).toBe(true);
      expect((generatedAsset!.provenance.memoryIds as string[]).includes(String(memory.memoryId))).toBe(true);
      expect(generatedAsset!.provenance.parameters).toBeTruthy();
      const delivered = (run.result as Record<string, unknown>).delivered as Record<string, unknown>;
      const artifact = await engine.db.getArtifact(String(delivered.artifactId));
      expect(artifact).toBeTruthy();
      expect((artifact!.metadata.orchestrationPlan as { schema?: string }).schema).toBe("squadia.creative-plan.v1");
      expect((artifact!.metadata.visualReview as { dimensions?: Record<string, number | null> }).dimensions?.aesthetics).toBeGreaterThan(0);
      const typedSteps = result.steps as Array<{ stage: string; details?: Record<string, unknown> }>;
      expect(typedSteps.some((step) => step.stage === "visual_review" && step.details?.dimensions)).toBe(true);
    } finally {
      await cleanup();
    }
  }, 90_000);

  it("produces a generative multi-scene video via explicit video provider operations, clips assembly, original music and subtitle sidecars", async () => {
    const { findOnPath } = await import("../src/components.js");
    const ffmpegPath = await findOnPath(["ffmpeg"]);
    if (!ffmpegPath) return;
    const frameSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C3AED"/><stop offset="0.6" stop-color="#1E1B4B"/><stop offset="1" stop-color="#F59E0B"/></linearGradient></defs><rect width="320" height="240" fill="#1E1B4B"/><circle cx="250" cy="60" r="70" fill="#7C3AED" opacity="0.85"/><circle cx="70" cy="180" r="55" fill="#F59E0B" opacity="0.8"/><rect x="20" y="20" width="280" height="200" rx="20" fill="url(#g)" opacity="0.65"/></svg>`;
    const framePng = await sharp(Buffer.from(frameSvg)).png().toBuffer();
    const db = new MemoryCreativeDb();
    const host = new FakeHost({ secrets: { "google-key": "google-secret" } });
    const dir = await (await import("node:fs/promises")).mkdtemp(path.join((await import("node:os")).tmpdir(), "squadia-genvideo-"));
    const framePath = path.join(dir, "frame.png");
    const clipPath = path.join(dir, "clip.mp4");
    await writeFile(framePath, framePng);
    const clipRun = await runProcess(ffmpegPath, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-loop", "1", "-i", framePath,
      "-t", "2", "-r", "8",
      "-vf", "scale=320:240,format=yuv420p",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      clipPath,
    ], { timeoutMs: 30_000 });
    if (clipRun.exitCode !== 0) return;
    const clipBytes = await (await import("node:fs/promises")).readFile(clipPath);
    const clipB64 = clipBytes.toString("base64");
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    host.fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      calls.push({ url: target, body });
      if (target.includes(":generateContent")) {
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: "still" }, { inlineData: { mimeType: "image/png", data: framePng.toString("base64") } }] } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (target.includes(":predictLongRunning")) {
        return new Response(JSON.stringify({
          name: "operations/veo-mock-1",
          done: true,
          response: {
            generateVideoResponse: {
              generatedSamples: [{ video: { bytesBase64Encoded: clipB64, mimeType: "video/mp4" } }],
            },
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`unexpected URL ${target}`);
    }) as typeof fetch;
    host.configs[COMPANY_ID] = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      maxExternalCallsPerJob: 16,
      providers: [{
        id: "google-veo",
        kind: "video",
        type: "google",
        baseUrl: "https://veo-mock.local/v1beta",
        secretRef: "google-key",
        model: "veo-3.0-generate-preview",
        costPerCallCents: 0,
        enabled: true,
      }],
    };
    const { engine, cleanup } = await createTestEngine({ host, db });
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Café Aurora",
        palette: { primary: "#7C3AED", secondary: "#A78BFA", accent: "#F59E0B", background: "#1E1B4B", surface: "#312E81", text: "#F5F3FF", muted: "#C4B5FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const result = await engine.productionRun({
        name: "Vídeo generativo Aurora",
        brief: {
          objective: "Crie um vídeo generativo vertical de 3 segundos com trilha sonora e chamada para ação",
          product: "Café Aurora",
          offer: "20% OFF",
          callToAction: "Compre agora",
          script: "Café Aurora chegou. Torra especial para o seu dia. Compre agora.",
        },
        spec: { kind: "video", width: 320, height: 240, fps: 8, durationMs: 3000, videoMode: "generative", quality: "standard", threshold: 85, maxAttempts: 1, timeoutMs: 120_000 },
      }, runCtx());
      const run = result.run as Record<string, unknown>;
      expect(run.status).toBe("succeeded");
      const runResult = run.result as Record<string, unknown>;
      expect(runResult.videoMode).toBe("generative");
      expect(runResult.deliveryEngine).toMatch(/generative/);
      const storyboard = runResult.storyboard as { sceneCount: number };
      expect(storyboard.sceneCount).toBeGreaterThanOrEqual(3);
      const steps = result.steps as Array<{ stage: string; status: string; attempt?: number; details?: Record<string, unknown> }>;
      const assetStep = steps.find((step) => step.stage === "asset_generation" && step.attempt === 1)!;
      expect(assetStep.details?.mode).toBe("generative_video");
      expect(Number(assetStep.details?.clipCount)).toBeGreaterThanOrEqual(3);
      expect(calls.filter((call) => call.url.includes(":predictLongRunning")).length).toBeGreaterThanOrEqual(3);
      expect(calls.filter((call) => call.url.includes(":generateContent")).length).toBeGreaterThanOrEqual(3);
      const predictBodies = calls.filter((call) => call.url.includes(":predictLongRunning")).map((call) => call.body);
      expect(predictBodies.every((body) => Array.isArray(body.instances) && (body.instances as Array<Record<string, unknown>>).length > 0)).toBe(true);
      const videoAssets = [...db.assets.values()].filter((asset) => asset.kind === "video" && asset.metadata.operation === "image_to_video");
      expect(videoAssets.length).toBeGreaterThanOrEqual(3);
      expect(videoAssets[0]!.provenance.seed).toBeTypeOf("number");
      expect(videoAssets[0]!.provenance.keyframe).toBeTruthy();
      const delivered = runResult.delivered as Record<string, unknown>;
      expect(delivered.filename).toMatch(/\.mp4$/);
      const artifact = await db.getArtifact(String(delivered.artifactId));
      expect(artifact).toBeTruthy();
      expect(artifact!.contentType).toBe("video/mp4");
      expect(artifact!.metadata.videoMode).toBe("generative");
      expect((artifact!.metadata.music as { providerId?: string } | null)?.providerId).toBe("ffmpeg-lavfi");
      const sidecars = [...db.artifacts.values()].filter((entry) => entry.metadata.sidecarRole);
      expect(sidecars.map((entry) => entry.metadata.sidecarRole).sort()).toEqual(["subtitles-srt", "subtitles-vtt"]);
      const review = steps.find((step) => step.stage === "visual_review")!;
      expect(Number((review.details?.dimensions as Record<string, number | null>).temporalContinuity)).toBeGreaterThan(0);
      expect((runResult.limitations as string[]).join(" ")).toMatch(/Narração|legendas/i);
    } finally {
      await cleanup();
      await (await import("node:fs/promises")).rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 120_000);
});
