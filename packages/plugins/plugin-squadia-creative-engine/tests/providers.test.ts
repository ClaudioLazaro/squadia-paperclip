import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

function makeWav(seconds = 0.2, sampleRate = 8000): Buffer {
  const samples = Math.floor(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

describe("external provider architecture", () => {
  let server: Server;
  let baseUrl = "";
  let pngBuffer: Buffer;
  let wavBuffer: Buffer;
  const requests: Array<{ method: string; url: string; auth: string | undefined; body: string }> = [];
  let lastComfyWorkflow: Record<string, unknown> | null = null;

  beforeAll(async () => {
    pngBuffer = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 200, g: 40, b: 60 } } }).png().toBuffer();
    wavBuffer = makeWav();
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        requests.push({ method: req.method ?? "", url: req.url ?? "", auth: req.headers.authorization, body });
        const url = req.url ?? "";
        if (req.method === "POST" && url === "/v1/images/generations") {
          if (req.headers.authorization !== "Bearer sk-test") {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: "unauthorized" }));
            return;
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ data: [{ b64_json: pngBuffer.toString("base64") }] }));
          return;
        }
        if (req.method === "POST" && url === "/v1/audio/speech") {
          if (req.headers.authorization !== "Bearer sk-test" && req.headers.authorization !== "Bearer secret-tts-value") {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: "unauthorized" }));
            return;
          }
          res.setHeader("content-type", "audio/wav");
          res.end(wavBuffer);
          return;
        }
        if (req.method === "POST" && url === "/v1/audio/transcriptions") {
          if (req.headers.authorization !== "Bearer sk-test") {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: "unauthorized" }));
            return;
          }
          if (!body.includes("whisper-1") || !body.includes("verbose_json")) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "bad multipart" }));
            return;
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({
            text: "Olá mundo",
            language: "pt",
            duration: 0.4,
            segments: [
              { start: 0, end: 0.2, text: "Olá" },
              { start: 0.2, end: 0.4, text: "mundo" },
            ],
          }));
          return;
        }
        if (req.method === "POST" && url === "/comfy/prompt") {
          try {
            const parsed = JSON.parse(body) as { prompt?: Record<string, unknown> };
            lastComfyWorkflow = parsed.prompt ?? null;
          } catch {
            lastComfyWorkflow = null;
          }
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ prompt_id: "prompt-1" }));
          return;
        }
        if (req.method === "GET" && url === "/comfy/history/prompt-1") {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({
            "prompt-1": {
              outputs: { "7": { images: [{ filename: "comfy-out.png", subfolder: "", type: "output" }] } },
            },
          }));
          return;
        }
        if (req.method === "GET" && url.startsWith("/comfy/view")) {
          res.setHeader("content-type", "image/png");
          res.end(pngBuffer);
          return;
        }
        res.statusCode = 404;
        res.end("not found");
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
      maxExternalCallsPerJob: 5,
      maxCostCentsPerJob: 25,
      openaiBaseUrl: `${baseUrl}/v1`,
      openaiApiKey: { type: "secret_ref", secretId: "openai-key" },
      openaiImageModel: "img-model",
      openaiTtsModel: "tts-model",
      openaiSttModel: "whisper-1",
      comfyuiUrl: `${baseUrl}/comfy`,
      comfyuiCheckpoint: "sd15.safetensors",
      providers: [
        {
          id: "mytts",
          kind: "tts",
          type: "openai",
          baseUrl: `${baseUrl}/v1`,
          secretRef: { type: "secret_ref", secretId: "tts-key" },
          model: "tts-custom",
          voice: "voz-x",
          costPerCallCents: 10,
        },
        {
          id: "paid-image",
          kind: "image",
          type: "openai",
          baseUrl: `${baseUrl}/v1`,
          secretRef: { type: "secret_ref", secretId: "openai-key" },
          model: "img-1",
          costPerCallCents: 10,
        },
      ],
      ...extra,
    };
  }

  async function engineWith(extra: Record<string, unknown> = {}) {
    const hostConfigs = {
      [COMPANY_ID]: providerConfig(extra),
    };
    return createTestEngine({
      configs: hostConfigs,
      host: undefined,
    }).then(async (ctx) => {
      ctx.host.secrets["openai-key"] = "sk-test";
      ctx.host.secrets["tts-key"] = "secret-tts-value";
      return ctx;
    });
  }

  it("blocks external providers unless explicitly enabled", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      await expect(
        engine.generateImage({ provider: "openai", prompt: "gato", width: 512, height: 512 }, runCtx()),
      ).rejects.toMatchObject({ code: "external_providers_disabled" });
    } finally {
      await cleanup();
    }
  });

  it("generates an image through an OpenAI-compatible endpoint using resolved secret refs", async () => {
    requests.length = 0;
    const { engine, db, host, cleanup } = await engineWith();
    try {
      const result = await engine.generateImage(
        { provider: "openai", prompt: "produto sobre mesa", width: 512, height: 512, format: "png" },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("image/png");
      expect(artifact!.metadata.provider).toBe("openai");
      const request = requests.find((r) => r.url === "/v1/images/generations")!;
      expect(request.auth).toBe("Bearer sk-test");
      const body = JSON.parse(request.body);
      expect(body.prompt).toBe("produto sobre mesa");
      expect(body.model).toBe("img-model");
      expect(body.size).toBe("512x512");
      // The resolved secret must never be persisted in artifacts or logs.
      expect(JSON.stringify(artifact!.metadata)).not.toContain("sk-test");
      expect(JSON.stringify(host.logs)).not.toContain("sk-test");
    } finally {
      await cleanup();
    }
  });

  it("enforces spend authorization and per-job cost limits, recording provider usage", async () => {
    requests.length = 0;
    const { engine, db, host, cleanup } = await engineWith({ maxCostCentsPerJob: 15 });
    try {
      await expect(
        engine.generateImage({ provider: "paid-image", prompt: "anúncio", width: 512, height: 512 }, runCtx()),
      ).rejects.toMatchObject({ code: "spend_authorization_required" });
      expect(requests.filter((r) => r.url === "/v1/images/generations").length).toBe(0);

      const first = await engine.generateImage(
        { provider: "paid-image", prompt: "anúncio", width: 512, height: 512, authorizeSpend: true },
        runCtx(),
      );
      expect(first.jobStatus).toBe("succeeded");
      const usage = await db.listProviderUsage((first.jobId as string));
      expect(usage.length).toBe(1);
      expect(usage[0]!.costCents).toBe(10);
      expect(usage[0]!.providerId).toBe("paid-image");

      // With a per-job ceiling below the provider's cost, an authorized call is still refused.
      host.configs[COMPANY_ID]!.maxCostCentsPerJob = 5;
      await expect(
        engine.generateImage({ provider: "paid-image", prompt: "anúncio 2", width: 512, height: 512, authorizeSpend: true }, runCtx()),
      ).rejects.toMatchObject({ code: "spend_limit_exceeded" });

      // Paid providers require allowPaidProviders in plugin config.
      host.configs[COMPANY_ID]!.maxCostCentsPerJob = 15;
      host.configs[COMPANY_ID]!.allowPaidProviders = false;
      await expect(
        engine.generateImage({ provider: "paid-image", prompt: "anúncio 3", width: 512, height: 512, authorizeSpend: true }, runCtx()),
      ).rejects.toMatchObject({ code: "spend_authorization_required" });
    } finally {
      await cleanup();
    }
  });

  it("runs a ComfyUI workflow with substituted prompt and fetches the output image", async () => {
    lastComfyWorkflow = null;
    const { engine, db, cleanup } = await engineWith();
    try {
      const result = await engine.generateImage(
        { provider: "comfyui", prompt: "gato azul", width: 512, height: 512, format: "png" },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.metadata.provider).toBe("comfyui");
      const workflow = JSON.stringify(lastComfyWorkflow);
      expect(workflow).toContain("gato azul");
      expect(workflow).toContain("sd15.safetensors");
    } finally {
      await cleanup();
    }
  });

  it("synthesizes speech through a custom configured provider and keeps credentials out of artifacts", async () => {
    requests.length = 0;
    const { engine, db, cleanup } = await engineWith();
    try {
      const result = await engine.voiceover(
        { text: "Narração externa de teste", provider: "mytts", format: "wav", authorizeSpend: true, filename: "externa.wav" },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      expect(result.provider).toBe("mytts");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("audio/wav");
      const request = requests.find((r) => r.url === "/v1/audio/speech")!;
      expect(request.auth).toBe("Bearer secret-tts-value");
      expect(JSON.parse(request.body).model).toBe("tts-custom");
      expect(JSON.stringify(artifact!.metadata)).not.toContain("secret-tts-value");
    } finally {
      await cleanup();
    }
  });

  it("transcribes audio through an OpenAI-compatible STT endpoint with multipart upload", async () => {
    requests.length = 0;
    const { engine, db, cleanup } = await engineWith();
    try {
      const result = await engine.transcribe(
        {
          source: { dataBase64: wavBuffer.toString("base64"), filename: "amostra.wav" },
          provider: "openai",
          language: "pt",
          filename: "amostra",
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      expect(result.text).toBe("Olá mundo");
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(3);
      const srt = artifacts.find((a) => String(a.filename).endsWith(".srt"))!;
      const srtRow = await db.getArtifact(srt.id as string);
      const { readFile } = await import("node:fs/promises");
      const srtText = await readFile(srtRow!.filePath, "utf8");
      expect(srtText).toContain("Olá");
      expect(srtText).toContain("00:00:00,000 --> 00:00:00,200");
      const request = requests.find((r) => r.url === "/v1/audio/transcriptions")!;
      expect(request.auth).toBe("Bearer sk-test");
      expect(request.body).toContain("whisper-1");
    } finally {
      await cleanup();
    }
  });
});
