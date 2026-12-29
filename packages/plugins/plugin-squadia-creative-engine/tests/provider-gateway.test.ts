import { createServer, type Server } from "node:http";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMPANY_ID, FakeHost, createTestEngine, runCtx } from "./helpers.js";

function secret(secretId: string) {
  return { type: "secret_ref" as const, secretId };
}

describe("multimodal provider gateway", () => {
  let server: Server;
  let baseUrl = "";
  let pngBuffer: Buffer;
  const videoBuffer = Buffer.from("SQUADIA-FAKE-MP4-VIDEO-BYTES");
  const penpotBuffer = Buffer.from("SQUADIA-FAKE-PENPOT-BINFILE");
  const requests: Array<{ method: string; url: string; headers: Record<string, string | string[] | undefined>; body: Buffer }> = [];

  beforeAll(async () => {
    pngBuffer = await sharp({ create: { width: 96, height: 96, channels: 4, background: { r: 34, g: 197, b: 94, alpha: 1 } } }).png().toBuffer();
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        const url = req.url ?? "";
        const method = req.method ?? "";
        requests.push({ method, url, headers: req.headers, body });
        const sendJson = (status: number, payload: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(payload));
        };
        const sendBytes = (status: number, bytes: Buffer, contentType: string) => {
          res.statusCode = status;
          res.setHeader("content-type", contentType);
          res.end(bytes);
        };
        // OpenAI
        if (method === "POST" && url === "/openai/v1/images/generations") {
          if (req.headers.authorization !== "Bearer openai-secret") return sendJson(401, { error: "unauthorized" });
          return sendJson(200, { data: [{ b64_json: pngBuffer.toString("base64") }] });
        }
        if (method === "POST" && url === "/openai/v1/images/edits") {
          if (req.headers.authorization !== "Bearer openai-secret") return sendJson(401, { error: "unauthorized" });
          const text = body.toString("utf8");
          if (!text.includes('name="image"') || !text.includes('name="mask"') || !text.includes("gpt-image-1")) return sendJson(400, { error: "bad multipart" });
          return sendJson(200, { data: [{ b64_json: pngBuffer.toString("base64") }] });
        }
        // Google Gemini / Nano Banana / Veo
        if (method === "POST" && url === "/gemini/v1beta/models/gemini-2.5-flash-image:generateContent") {
          if (req.headers["x-goog-api-key"] !== "google-secret") return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { contents?: Array<{ parts?: unknown[] }> };
          const hasImage = JSON.stringify(parsed).includes("inlineData");
          return sendJson(200, {
            candidates: [{ content: { parts: [
              { text: hasImage ? "edited with reference" : "generated image" },
              { inlineData: { mimeType: "image/png", data: pngBuffer.toString("base64") } },
            ] } }],
          });
        }
        if (method === "POST" && url === "/gemini-video/v1beta/models/veo-3.0-generate-preview:predictLongRunning") {
          if (req.headers["x-goog-api-key"] !== "google-secret") return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { instances?: Array<{ image?: unknown }> };
          if (!parsed.instances?.[0]?.image) return sendJson(400, { error: "missing image" });
          return sendJson(200, { name: "operations/op-veo-1" });
        }
        if (method === "GET" && url === "/gemini-video/v1beta/operations/op-veo-1") {
          if (req.headers["x-goog-api-key"] !== "google-secret") return sendJson(401, { error: "unauthorized" });
          return sendJson(200, { done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: "files/veo-out.mp4", mimeType: "video/mp4" } }] } } });
        }
        if (method === "GET" && url === "/gemini-video/v1beta/files/veo-out.mp4") {
          return sendBytes(200, videoBuffer, "video/mp4");
        }
        // fal.ai
        if (method === "POST" && url === "/fal/fal-ai/flux/schnell") {
          if (req.headers.authorization !== "Key fal-secret") return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { prompt?: string; image_url?: string };
          if (!parsed.prompt) return sendJson(400, { error: "prompt required" });
          return sendJson(200, {
            request_id: "req-1",
            status_url: `${baseUrl}/fal/status/req-1`,
            response_url: `${baseUrl}/fal/result/req-1`,
          });
        }
        if (method === "GET" && url === "/fal/status/req-1") return sendJson(200, { status: "COMPLETED" });
        if (method === "GET" && url === "/fal/result/req-1") return sendJson(200, { images: [{ url: `${baseUrl}/files/fal.png` }] });
        if (method === "GET" && url === "/files/fal.png") return sendBytes(200, pngBuffer, "image/png");
        // Replicate
        if (method === "POST" && url === "/replicate/v1/models/black-forest-labs/flux-schnell/predictions") {
          if (req.headers.authorization !== "Bearer replicate-secret") return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { prompt?: string; image?: string };
          if (!parsed.prompt || !parsed.image?.startsWith("data:image/")) return sendJson(400, { error: "image required" });
          return sendJson(201, { id: "pred-1", status: "succeeded", output: [`${baseUrl}/files/rep.png`] });
        }
        if (method === "GET" && url === "/files/rep.png") return sendBytes(200, pngBuffer, "image/png");
        // Runway
        if (method === "POST" && url === "/runway/v1/image_to_video") {
          if (req.headers.authorization !== "Bearer runway-secret" || !req.headers["x-runway-version"]) return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { promptImage?: string; model?: string };
          if (!parsed.promptImage?.startsWith("data:image/") || parsed.model !== "gen4_turbo") return sendJson(400, { error: "bad input" });
          return sendJson(200, { id: "task-1", status: "PENDING" });
        }
        if (method === "GET" && url === "/runway/v1/tasks/task-1") {
          return sendJson(200, { id: "task-1", status: "SUCCEEDED", output: [`${baseUrl}/files/runway.mp4`] });
        }
        if (method === "GET" && url === "/files/runway.mp4") return sendBytes(200, videoBuffer, "video/mp4");
        // ComfyUI
        if (method === "POST" && url === "/comfy/prompt") {
          const parsed = JSON.parse(body.toString("utf8")) as { prompt?: Record<string, unknown> };
          if (!parsed.prompt) return sendJson(400, { error: "workflow required" });
          return sendJson(200, { prompt_id: "prompt-1" });
        }
        if (method === "POST" && url === "/comfy/upload/image") return sendJson(200, { name: "uploaded-input.png", subfolder: "" });
        if (method === "GET" && url === "/comfy/history/prompt-1") {
          return sendJson(200, { "prompt-1": { outputs: { "7": { images: [{ filename: "comfy-out.png", subfolder: "", type: "output" }] } } } });
        }
        if (method === "GET" && url.startsWith("/comfy/view")) return sendBytes(200, pngBuffer, "image/png");
        // Canva
        if (method === "GET" && url === "/canva/v1/designs?limit=50") {
          if (req.headers.authorization !== "Bearer canva-secret") return sendJson(401, { error: "unauthorized" });
          return sendJson(200, { items: [{ id: "d1", title: "Template verão", urls: { edit_url: "https://canva.example/d1" }, thumbnail: { url: "https://canva.example/t.png" }, page_count: 2, updated_at: "2026-01-01T00:00:00Z" }] });
        }
        if (method === "POST" && url === "/canva/v1/designs/d1/exports") {
          if (req.headers.authorization !== "Bearer canva-secret") return sendJson(401, { error: "unauthorized" });
          const parsed = JSON.parse(body.toString("utf8")) as { format?: { type?: string } };
          if (parsed.format?.type !== "PNG") return sendJson(400, { error: "format" });
          return sendJson(200, { job: { id: "exp-1", status: "in_progress" } });
        }
        if (method === "GET" && url === "/canva/v1/designs/d1/exports/exp-1") {
          return sendJson(200, { job: { id: "exp-1", status: "success", urls: [`${baseUrl}/files/canva-export.png`] } });
        }
        if (method === "GET" && url === "/files/canva-export.png") return sendBytes(200, pngBuffer, "image/png");
        // Penpot
        if (method === "POST" && url === "/penpot/api/rpc/command/get-projects") {
          if (req.headers.authorization !== "Token penpot-secret") return sendJson(401, { error: "unauthorized" });
          return sendJson(200, [{ id: "proj-1", name: "Marca" }]);
        }
        if (method === "POST" && url === "/penpot/api/rpc/command/get-project-files") {
          const parsed = JSON.parse(body.toString("utf8")) as { projectId?: string };
          if (parsed.projectId !== "proj-1") return sendJson(400, { error: "projectId" });
          return sendJson(200, [{ id: "file-1", name: "Identidade", modifiedAt: "2026-01-02T00:00:00Z" }]);
        }
        if (method === "POST" && url === "/penpot/api/rpc/command/export-binfile") {
          const parsed = JSON.parse(body.toString("utf8")) as { fileId?: string };
          if (parsed.fileId !== "file-1") return sendJson(400, { error: "fileId" });
          return sendBytes(200, penpotBuffer, "application/octet-stream");
        }
        sendJson(404, { error: "not found", url, method });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function providerConfig(extra: Record<string, unknown> = {}) {
    return {
      externalProvidersEnabled: true,
      allowPaidProviders: true,
      maxExternalCallsPerJob: 10,
      maxCostCentsPerJob: 100,
      providers: [
        { id: "openai-img", kind: "image", type: "openai", baseUrl: `${baseUrl}/openai/v1`, secretRef: secret("openai-secret"), model: "gpt-image-1" },
        { id: "google-img", kind: "image", type: "gemini", baseUrl: `${baseUrl}/gemini/v1beta`, secretRef: secret("google-secret"), model: "gemini-2.5-flash-image" },
        { id: "google-video", kind: "video", type: "google", baseUrl: `${baseUrl}/gemini-video/v1beta`, secretRef: secret("google-secret"), model: "veo-3.0-generate-preview" },
        { id: "fal-img", kind: "image", type: "fal", baseUrl: `${baseUrl}/fal`, secretRef: secret("fal-secret"), model: "fal-ai/flux/schnell" },
        { id: "replicate-img", kind: "image", type: "replicate", baseUrl: `${baseUrl}/replicate/v1`, secretRef: secret("replicate-secret"), model: "black-forest-labs/flux-schnell" },
        { id: "runway-video", kind: "video", type: "runway", baseUrl: `${baseUrl}/runway/v1`, secretRef: secret("runway-secret") },
        {
          id: "comfy-local",
          kind: "image",
          type: "comfyui",
          baseUrl: `${baseUrl}/comfy`,
          workflow: {
            "1": { class_type: "LoadImage", inputs: { image: "{{input_image}}" } },
            "2": { class_type: "SaveImage", inputs: { filename_prefix: "squadia-{{operation}}-{{seed}}", images: ["1", 0] } },
          },
        },
        { id: "canva", kind: "design", type: "canva", baseUrl: `${baseUrl}/canva/v1`, secretRef: secret("canva-secret") },
        { id: "penpot", kind: "design", type: "penpot", baseUrl: `${baseUrl}/penpot`, secretRef: secret("penpot-secret") },
      ],
      ...extra,
    };
  }

  const secrets = {
    "openai-secret": "openai-secret",
    "google-secret": "google-secret",
    "fal-secret": "fal-secret",
    "replicate-secret": "replicate-secret",
    "runway-secret": "runway-secret",
    "canva-secret": "canva-secret",
    "penpot-secret": "penpot-secret",
  };

  async function setupWithConfig(config: Record<string, unknown>) {
    const host = new FakeHost({ configs: { [COMPANY_ID]: config }, secrets });
    return createTestEngine({ host });
  }

  async function setup(extraConfig: Record<string, unknown> = {}) {
    return setupWithConfig(providerConfig(extraConfig));
  }

  it("declares capabilities, formats, limits, costs and visual-reference support per provider", async () => {
    const { engine, cleanup } = await setup();
    try {
      const caps = await engine.providerCapabilities(COMPANY_ID);
      const adapters = caps.adapters as Array<Record<string, unknown>>;
      expect(adapters.map((adapter) => adapter.type)).toEqual(expect.arrayContaining(["openai", "comfyui", "gemini", "google", "fal", "replicate", "runway", "canva", "penpot"]));
      for (const adapter of adapters) {
        expect(adapter.operations as string[]).not.toHaveLength(0);
        expect(adapter.inputFormats).toBeTruthy();
        expect(adapter.outputFormats).toBeTruthy();
        expect(adapter.limits).toBeTruthy();
        expect(String(adapter.licenseNote).length).toBeGreaterThan(5);
        expect(typeof adapter.supportsVisualReference).toBe("boolean");
      }
      const configured = caps.configured as Array<Record<string, unknown>>;
      const fal = configured.find((entry) => entry.id === "fal-img")!;
      expect(fal.available).toBe(true);
      expect(fal.operations).toEqual(expect.arrayContaining(["text_to_image", "image_to_video", "inpainting", "upscaling", "segmentation"]));
      expect(fal.supportsVisualReference).toBe(true);
      expect(fal.cost).toMatchObject({ perCallCents: 0 });
      const canva = configured.find((entry) => entry.id === "canva")!;
      expect(canva.operations).toEqual(["design_list", "design_export"]);
      const googleVideo = configured.find((entry) => entry.id === "google-video")!;
      expect(googleVideo.operations).toEqual(expect.arrayContaining(["text_to_video", "image_to_video"]));
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("routes OpenAI image generation and masked editing", async () => {
    const { engine, cleanup, dataDir } = await setup();
    try {
      const config = await engine.loadConfig(COMPANY_ID);
      const ctx = { companyId: COMPANY_ID, jobId: null, workDir: dataDir, authorizeSpend: true };
      const generated = await engine.gateway.executeOperation(config, { operation: "text_to_image", providerId: "openai-img", prompt: "produto em fundo claro", width: 1024, height: 1024 }, ctx);
      expect(generated.contentType).toBe("image/png");
      expect(generated.bytes!.length).toBe(pngBuffer.length);
      expect(generated.metadata).toMatchObject({ model: "gpt-image-1", size: "1024x1024" });
      const request = requests.find((entry) => entry.url === "/openai/v1/images/generations")!;
      expect(request.headers.authorization).toBe("Bearer openai-secret");
      expect(JSON.parse(request.body.toString("utf8"))).toMatchObject({ model: "gpt-image-1", prompt: "produto em fundo claro" });

      const edited = await engine.gateway.executeOperation(config, {
        operation: "inpainting",
        providerId: "openai-img",
        prompt: "trocar fundo",
        inputImages: [{ bytes: pngBuffer, filename: "base.png", contentType: "image/png" }],
        mask: { bytes: pngBuffer, filename: "mask.png", contentType: "image/png" },
      }, ctx);
      expect(edited.bytes!.length).toBe(pngBuffer.length);
      expect(edited.metadata).toMatchObject({ mode: "edit", hasMask: true });
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("routes Gemini/Nano Banana image generation with visual reference and Veo image-to-video", async () => {
    const { engine, cleanup, dataDir } = await setup();
    try {
      const config = await engine.loadConfig(COMPANY_ID);
      const ctx = { companyId: COMPANY_ID, jobId: null, workDir: dataDir, authorizeSpend: true };
      const image = await engine.gateway.executeOperation(config, {
        operation: "image_to_image",
        providerId: "google-img",
        prompt: "mesma cena, outra luz",
        inputImages: [{ bytes: pngBuffer, filename: "ref.png", contentType: "image/png" }],
      }, ctx);
      expect(image.contentType).toBe("image/png");
      expect(image.bytes!.length).toBe(pngBuffer.length);
      expect(image.text).toContain("reference");
      expect(requests.some((entry) => entry.url === "/gemini/v1beta/models/gemini-2.5-flash-image:generateContent" && entry.headers["x-goog-api-key"] === "google-secret")).toBe(true);

      const video = await engine.gateway.executeOperation(config, {
        operation: "image_to_video",
        providerId: "google-video",
        prompt: "câmera aproximando lentamente",
        durationSeconds: 5,
        inputImages: [{ bytes: pngBuffer, filename: "frame.png", contentType: "image/png" }],
      }, ctx);
      expect(video.contentType).toBe("video/mp4");
      expect(video.bytes!.equals(videoBuffer)).toBe(true);
      expect(video.metadata).toMatchObject({ model: "veo-3.0-generate-preview", durationSeconds: 5, operationName: "operations/op-veo-1" });
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("routes fal.ai queue, Replicate predictions, Runway tasks and ComfyUI workflows", async () => {
    const { engine, cleanup, dataDir } = await setup();
    try {
      const config = await engine.loadConfig(COMPANY_ID);
      const ctx = { companyId: COMPANY_ID, jobId: null, workDir: dataDir, authorizeSpend: true };
      const ref = { bytes: pngBuffer, filename: "ref.png", contentType: "image/png" };

      const fal = await engine.gateway.executeOperation(config, {
        operation: "inpainting",
        providerId: "fal-img",
        prompt: "remover objeto",
        inputImages: [ref],
        mask: ref,
        seed: 7,
      }, ctx);
      expect(fal.bytes!.length).toBe(pngBuffer.length);
      expect(fal.metadata).toMatchObject({ model: "fal-ai/flux/schnell", requestId: "req-1" });
      const falReq = requests.find((entry) => entry.url === "/fal/fal-ai/flux/schnell")!;
      expect(falReq.headers.authorization).toBe("Key fal-secret");
      const falBody = JSON.parse(falReq.body.toString("utf8")) as Record<string, unknown>;
      expect(String(falBody.image_url)).toMatch(/^data:image\/png;base64,/);
      expect(String(falBody.mask_url)).toMatch(/^data:image\/png;base64,/);
      expect(falBody.seed).toBe(7);

      const replicate = await engine.gateway.executeOperation(config, {
        operation: "image_to_image",
        providerId: "replicate-img",
        prompt: "estilo aquarela",
        inputImages: [ref],
      }, ctx);
      expect(replicate.bytes!.length).toBe(pngBuffer.length);
      expect(replicate.metadata).toMatchObject({ predictionId: "pred-1" });

      const runway = await engine.gateway.executeOperation(config, {
        operation: "image_to_video",
        providerId: "runway-video",
        prompt: "movimento suave",
        inputImages: [ref],
        width: 1280,
        height: 720,
        durationSeconds: 5,
      }, ctx);
      expect(runway.bytes!.equals(videoBuffer)).toBe(true);
      expect(runway.metadata).toMatchObject({ model: "gen4_turbo", taskId: "task-1" });

      const comfy = await engine.gateway.executeOperation(config, {
        operation: "inpainting",
        providerId: "comfy-local",
        prompt: "editar com máscara",
        inputImages: [ref],
        mask: ref,
        seed: 123,
      }, ctx);
      expect(comfy.bytes!.length).toBe(pngBuffer.length);
      expect(comfy.metadata).toMatchObject({ promptId: "prompt-1", filename: "comfy-out.png" });
      expect(requests.some((entry) => entry.url === "/comfy/upload/image")).toBe(true);
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("executes media operations through the agent tool saving artifact + draft asset with provenance/license", async () => {
    const { engine, db, cleanup } = await setup();
    try {
      // Add an approved reference image asset that will be sent to the provider.
      const savedRef = await engine.assetLibrarySave(
        { kind: "product-photo", name: "Ref", bytesBase64: pngBuffer.toString("base64"), filename: "ref.png", contentType: "image/png" },
        runCtx(),
      );
      await engine.assetLibraryUpdate({ assetId: savedRef.assetId, action: "approve" }, runCtx());
      const result = await engine.mediaGenerate(
        {
          operation: "image_to_image",
          providerId: "replicate-img",
          prompt: "fundo de estúdio",
          inputImages: [{ assetId: savedRef.assetId }],
          clientId: "cliente-x",
          campaignId: "campanha-y",
          seed: 99,
          authorizeSpend: true,
        },
        runCtx(),
      );
      expect(result.providerId).toBe("replicate-img");
      expect(result.operation).toBe("image_to_image");
      expect(result.contentType).toBe("image/png");
      const artifact = result.artifact as Record<string, unknown>;
      expect(artifact.id).toBeTruthy();
      expect(artifact.contentType).toBe("image/png");
      const asset = result.asset as Record<string, unknown>;
      expect(asset.kind).toBe("image");
      expect(asset.clientId).toBe("cliente-x");
      expect(asset.campaignId).toBe("campanha-y");
      expect(asset.status).toBe("draft");
      expect(asset.approved).toBe(false);
      expect(asset.provenance).toMatchObject({
        source: "provider",
        providerId: "replicate-img",
        providerType: "replicate",
        model: "black-forest-labs/flux-schnell",
        operation: "image_to_image",
        prompt: "fundo de estúdio",
        seed: 99,
      });
      expect(asset.license).toMatchObject({ type: "provider-terms", holder: "replicate" });
      expect(db.usage.some((row) => row.providerId === "replicate-img" && row.status === "succeeded")).toBe(true);
      expect(db.artifacts.get(String(artifact.id))).toBeTruthy();

      await expect(
        engine.mediaGenerate({ operation: "text_to_video", providerId: "openai-img", prompt: "x", authorizeSpend: true }, runCtx()),
      ).rejects.toThrow(/não declara a operação|não suporta/i);
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("bridges Canva Connect API and Penpot design listing/export", async () => {
    const { engine, db, cleanup } = await setup();
    try {
      const canvaList = await engine.designBridge({ operation: "design_list", providerId: "canva" }, runCtx());
      expect(canvaList.operation).toBe("design_list");
      expect(canvaList.items).toEqual([
        expect.objectContaining({ id: "d1", title: "Template verão", providerId: "canva", type: "canva", pageCount: 2 }),
      ]);

      const canvaExport = await engine.designBridge({ operation: "design_export", providerId: "canva", designId: "d1", format: "PNG", name: "Template Canva" }, runCtx());
      const canvaAsset = canvaExport.asset as Record<string, unknown>;
      expect(canvaExport.contentType).toBe("image/png");
      expect(canvaAsset.kind).toBe("template");
      expect(canvaAsset.provenance).toMatchObject({ providerId: "canva", providerType: "canva", operation: "design_export", designId: "d1" });

      const penpotList = await engine.designBridge({ operation: "design_list", providerId: "penpot" }, runCtx());
      expect(penpotList.items).toEqual([
        expect.objectContaining({ id: "file-1", title: "Identidade", providerId: "penpot", type: "penpot" }),
      ]);
      const penpotExport = await engine.designBridge({ operation: "design_export", providerId: "penpot", designId: "file-1", name: "Arquivo Penpot" }, runCtx());
      expect(penpotExport.contentType).toBe("application/octet-stream");
      expect((penpotExport.asset as Record<string, unknown>).kind).toBe("template");
      const artifacts = [...db.artifacts.values()];
      expect(artifacts.length).toBeGreaterThanOrEqual(2);
      expect(artifacts.some((artifact) => artifact.filename.endsWith(".penpot")) || artifacts.some((artifact) => artifact.contentType === "application/octet-stream")).toBe(true);
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("enforces externalProvidersEnabled, paid authorization, call limits and cost budgets", async () => {
    // Disabled providers
    const disabled = await setupWithConfig(providerConfig({ externalProvidersEnabled: false }));
    try {
      const caps = await disabled.engine.providerCapabilities(COMPANY_ID);
      expect(caps.externalProvidersEnabled).toBe(false);
      expect((caps.configured as Array<Record<string, unknown>>).every((entry) => entry.available === false)).toBe(true);
      const config = await disabled.engine.loadConfig(COMPANY_ID);
      await expect(disabled.engine.gateway.executeOperation(config, { operation: "text_to_image", providerId: "fal-img", prompt: "x" }, {
        companyId: COMPANY_ID, jobId: null, workDir: disabled.dataDir,
      })).rejects.toThrow(/desativados/i);
    } finally {
      await disabled.cleanup();
    }

    // Paid provider with authorization + cost/call limits.
    const paidConfig = providerConfig({
      allowPaidProviders: true,
      maxExternalCallsPerJob: 5,
      maxCostCentsPerJob: 10,
      providers: [
        { id: "openai-paid", kind: "image", type: "openai", baseUrl: `${baseUrl}/openai/v1`, secretRef: secret("openai-secret"), model: "gpt-image-1", costPerCallCents: 7 },
      ],
    });
    const paid = await setupWithConfig(paidConfig);
    try {
      const config = await paid.engine.loadConfig(COMPANY_ID);
      const baseCtx = { companyId: COMPANY_ID, jobId: "pay-job-1", workDir: paid.dataDir };
      await expect(paid.engine.gateway.executeOperation(config, { operation: "text_to_image", providerId: "openai-paid", prompt: "x" }, baseCtx))
        .rejects.toMatchObject({ code: "spend_authorization_required" });
      expect(paid.db.usage).toHaveLength(0);
      const first = await paid.engine.gateway.executeOperation(config, { operation: "text_to_image", providerId: "openai-paid", prompt: "x" }, { ...baseCtx, authorizeSpend: true });
      expect(first.providerId).toBe("openai-paid");
      expect(paid.db.usage.filter((row) => row.jobId === "pay-job-1" && row.status === "succeeded")).toHaveLength(1);
      expect(paid.db.usage[0]!.costCents).toBe(7);
      await expect(paid.engine.gateway.executeOperation(config, { operation: "text_to_image", providerId: "openai-paid", prompt: "y" }, { ...baseCtx, authorizeSpend: true }))
        .rejects.toMatchObject({ code: "spend_limit_exceeded" });

      // Call limit takes effect before another paid call would exceed it.
      const callLimitedConfig = providerConfig({
        allowPaidProviders: false,
        maxExternalCallsPerJob: 1,
        maxCostCentsPerJob: 0,
        providers: [{ id: "openai-free", kind: "image", type: "openai", baseUrl: `${baseUrl}/openai/v1`, secretRef: secret("openai-secret"), model: "gpt-image-1", costPerCallCents: 0 }],
      });
      const callLimited = await setupWithConfig(callLimitedConfig);
      try {
        const cfg2 = await callLimited.engine.loadConfig(COMPANY_ID);
        const ctx2 = { companyId: COMPANY_ID, jobId: "calls-job", workDir: callLimited.dataDir };
        await callLimited.engine.gateway.executeOperation(cfg2, { operation: "text_to_image", providerId: "openai-free", prompt: "a" }, ctx2);
        await expect(callLimited.engine.gateway.executeOperation(cfg2, { operation: "text_to_image", providerId: "openai-free", prompt: "b" }, ctx2))
          .rejects.toMatchObject({ code: "provider_call_limit_exceeded" });
      } finally {
        await callLimited.cleanup();
      }
    } finally {
      await paid.cleanup();
    }
  }, 60_000);
});
