import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit, setBrandKit } from "../src/brand.js";
import { buildAssetPrompt, createProceduralAsset, extendCanvasLocal, removeUniformBackground, replaceBackground, upscaleImageLocal } from "../src/media-assets.js";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

async function sampleProductPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#FFFFFF"/><rect x="80" y="80" width="160" height="160" rx="24" fill="#D94F2B"/><rect x="120" y="120" width="80" height="80" fill="#F2B134"/></svg>`;
  const { renderSvgToPng } = await import("../src/svg.js");
  return renderSvgToPng(svg, { width: 320, height: 320 });
}

async function readPixel(buffer: Buffer, x: number, y: number): Promise<[number, number, number, number]> {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const idx = (y * info.width + x) * 4;
  return [data[idx]!, data[idx + 1]!, data[idx + 2]!, data[idx + 3]!];
}

async function withMockOpenAi(
  handler: (req: { url: string; method: string; body: string; contentType: string; auth: string | null }) => { status?: number; json?: unknown; bytes?: Buffer; contentType?: string },
  run: (baseUrl: string, calls: Array<{ url: string; method: string; body: string; auth: string | null }>) => Promise<void>,
): Promise<void> {
  const calls: Array<{ url: string; method: string; body: string; auth: string | null }> = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const isText = /json|text/.test(String(req.headers["content-type"] ?? ""));
      const body = isText ? raw.toString("utf8") : raw.toString("latin1");
      const url = req.url ?? "";
      const auth = typeof req.headers.authorization === "string" ? req.headers.authorization : null;
      calls.push({ url, method: req.method ?? "GET", body, auth });
      const result = handler({ url, method: req.method ?? "GET", body, contentType: String(req.headers["content-type"] ?? ""), auth });
      const buffer = result.bytes ?? Buffer.from(JSON.stringify(result.json ?? {}));
      res.writeHead(result.status ?? 200, { "content-type": result.contentType ?? "application/json", "content-length": String(buffer.length) });
      res.end(buffer);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/v1`, calls);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Media Generation Engine", () => {
  it("builds asset prompts from art direction without asking the model to render the whole ad", () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand, segment: "food", brief: { objective: "Vender combo", product: "Combo hambúrguer", audience: "Famílias", channel: "Instagram" } });
    const built = buildAssetPrompt(plan, { purpose: "hero", subject: "Hambúrguer artesanal em close", preserveProduct: true, aspect: "4:5" });
    expect(built.prompt).toContain("Hambúrguer artesanal em close");
    expect(built.prompt).toContain(plan.segmentLabel);
    expect(built.prompt).toContain("Direção de arte");
    expect(built.prompt).toContain(plan.photography.lighting);
    expect(built.prompt).toMatch(/NÃO incluir texto, letras, tipografia, logotipos/i);
    expect(built.negativePrompt).toMatch(/texto/);
    expect(built.negativePrompt).toMatch(/logotipo/);
    expect(built.prompt).not.toMatch(/headline.*cta.*layout do anúncio/i);
  });

  it("creates deterministic local procedural backgrounds/patterns without claiming photorealism", async () => {
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand: defaultBrandKit(COMPANY_ID), segment: "tech", brief: { objective: "Plataforma de dados", format: "1:1" } });
    const a = await createProceduralAsset({ plan, purpose: "background", width: 640, height: 640, seed: "x" });
    const b = await createProceduralAsset({ plan, purpose: "background", width: 640, height: 640, seed: "x" });
    expect(a.buffer.equals(b.buffer)).toBe(true);
    expect(a.metadata.generative).toBe(false);
    expect(a.svg).toContain("<svg");
    expect(a.svg).not.toMatch(/text>|logo/i);
    const meta = await sharp(a.buffer).metadata();
    expect(meta.width).toBe(640);
    const stats = await sharp(a.buffer).stats();
    expect(stats.channels[0]!.stdev).toBeGreaterThan(1);
  });

  it("removes uniform backgrounds, replaces background, upscales and extends canvas locally with real files", async () => {
    const product = await sampleProductPng();
    const removed = await removeUniformBackground(product, { tolerance: 30 });
    expect(removed.metadata.removedRatio).toBeGreaterThan(0.4);
    const corner = await readPixel(removed.buffer, 2, 2);
    const center = await readPixel(removed.buffer, 160, 160);
    expect(corner[3]).toBe(0);
    expect(center[3]).toBe(255);
    expect(removed.metadata.method).toBe("flood-fill-uniform");

    const replacedSolid = await replaceBackground(product, { mode: "solid", color: "#0E4D64" });
    const solidCorner = await readPixel(replacedSolid.buffer, 2, 2);
    expect(solidCorner[0]).toBeLessThan(40);
    expect(solidCorner[2]).toBeGreaterThan(70);
    const replacedGradient = await replaceBackground(product, { mode: "gradient", colors: ["#1F4E4A", "#A7C7B8"] });
    expect(replacedGradient.width).toBe(320);
    const bgImage = await sharp({ create: { width: 640, height: 320, channels: 4, background: "#16181D" } }).png().toBuffer();
    const replacedImage = await replaceBackground(product, { mode: "image", backgroundImage: bgImage });
    expect(replacedImage.buffer.length).toBeGreaterThan(0);

    const upscaled = await upscaleImageLocal(product, { factor: 2 });
    expect(upscaled.width).toBe(640);
    expect(upscaled.height).toBe(640);
    expect(upscaled.metadata.generative).toBe(false);
    const upscaledMeta = await sharp(upscaled.buffer).metadata();
    expect(upscaledMeta.width).toBe(640);

    const extended = await extendCanvasLocal(product, { top: 40, bottom: 60, left: 30, right: 30, background: "#0E4D64" });
    expect(extended.width).toBe(380);
    expect(extended.height).toBe(420);
    expect(extended.metadata.generative).toBe(false);
  });

  it("generates assets through engine tools (local procedural), rejects unsupported local hero photos, and composes an asset into a scene", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await setBrandKit(db, engine.layout, COMPANY_ID, {
        name: "DeliveryData", language: "pt-BR",
        palette: { primary: "#D94F2B", secondary: "#F2B134", accent: "#2F3E2A", background: "#FFF6E9", surface: "#2A1D17", text: "#2A1D17", muted: "#7A5C4D" },
        fonts: { heading: "Bebas Neue", body: "Poppins" },
      });
      const ad = await engine.artDirectionTool({ brief: { objective: "Combo em destaque", product: "Combo hambúrguer artesanal", format: "1:1" }, segment: "food" }, runCtx());
      const asset = await engine.generateAssetTool({ provider: "local", purpose: "background", aspect: "1:1", artDirectionId: ad.artDirectionId, seed: 42 }, runCtx());
      expect(asset.jobStatus).toBe("succeeded");
      const assetArtifact = await db.getArtifact((asset.artifact as Record<string, unknown>).id as string);
      expect(assetArtifact!.contentType).toBe("image/png");
      expect(assetArtifact!.attachmentId).toBeTruthy();
      expect(assetArtifact!.metadata.asset).toBe(true);
      expect(assetArtifact!.metadata.method).toBe("local-procedural");
      expect(assetArtifact!.metadata.generative).toBe(false);
      expect(assetArtifact!.metadata.artDirectionId).toBe(ad.artDirectionId);
      expect((asset.note as string)).toMatch(/procedural|fotografia/i);

      await expect(engine.generateAssetTool({ provider: "local", purpose: "product", artDirectionId: ad.artDirectionId }, runCtx())).rejects.toMatchObject({ code: "provider_required_for_generative_assets" });

      // Use separated asset as background layer in a composed scene.
      const saved = await engine.sceneSaveTool({
        artDirectionId: ad.artDirectionId, name: "Combo Hero",
        content: { title: "Combo que dá água na boca", subtitle: "Entrega quente em até 30 minutos", eyebrow: "DeliveryData", cta: "Peça agora", backgroundImage: { artifactId: assetArtifact!.id } },
        width: 900, height: 900,
      }, runCtx());
      expect(saved.layoutOk).toBe(true);
      expect((saved.scene as Record<string, unknown>).backgroundImage).toBeTruthy();
      const rendered = await engine.sceneRenderTool({ sceneId: saved.sceneId, format: "png", review: false }, runCtx());
      expect(rendered.jobStatus).toBe("succeeded");
      const sceneArtifact = await db.getArtifact((rendered.artifact as Record<string, unknown>).id as string);
      const stats = await sharp(sceneArtifact!.filePath).stats();
      expect(stats.channels[0]!.stdev).toBeGreaterThan(4);
    } finally {
      await cleanup();
    }
  });

  it("edits assets via engine tools (remove/replace/upscale/outpaint/inpaint guard) and versions artifacts", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const product = await sampleProductPng();
      const productPath = `${dataDir}/product.png`;
      await (await import("node:fs/promises")).writeFile(productPath, product);
      const removed = await engine.editAssetTool({ source: { filePath: productPath }, operation: "remove-background", filename: "product-cutout.png" }, runCtx());
      expect(removed.jobStatus).toBe("succeeded");
      const cutArtifact = await db.getArtifact((removed.artifact as Record<string, unknown>).id as string);
      expect(cutArtifact!.contentType).toBe("image/png");
      expect(cutArtifact!.metadata.asset).toBe(true);
      expect(cutArtifact!.metadata.operation).toBe("remove-background");
      expect(cutArtifact!.metadata.method).toBe("local-deterministic");
      const cutBuffer = await (await import("node:fs/promises")).readFile(cutArtifact!.filePath);
      expect((await readPixel(cutBuffer, 1, 1))[3]).toBe(0);

      const replaced = await engine.editAssetTool({ source: { artifactId: cutArtifact!.id }, operation: "replace-background", background: { mode: "solid", color: "#0E4D64" }, filename: "product-blue.png" }, runCtx());
      const replacedArtifact = await db.getArtifact((replaced.artifact as Record<string, unknown>).id as string);
      expect(replacedArtifact!.version).toBe(1);
      const replacedMeta = await sharp(await (await import("node:fs/promises")).readFile(replacedArtifact!.filePath)).metadata();
      expect(replacedMeta.width).toBe(320);

      const up = await engine.editAssetTool({ source: { filePath: productPath }, operation: "upscale", factor: 1.5, format: "jpeg", filename: "product-up.jpg" }, runCtx());
      const upArtifact = await db.getArtifact((up.artifact as Record<string, unknown>).id as string);
      expect(upArtifact!.contentType).toBe("image/jpeg");
      expect(up.width).toBe(480);
      expect(up.height).toBe(480);
      expect((up.note as string)).toMatch(/não generativa|clássica/i);

      const outpaint = await engine.editAssetTool({ source: { filePath: productPath }, operation: "outpaint", margins: { top: 30, bottom: 30, left: 50, right: 50 }, background: "#16181D" }, runCtx());
      expect(outpaint.width).toBe(420);
      expect(outpaint.height).toBe(380);
      const outpaintArtifact = await db.getArtifact((outpaint.artifact as Record<string, unknown>).id as string);
      expect(((outpaintArtifact!.metadata as Record<string, unknown>).operationMetadata as Record<string, unknown>).generative).toBe(false);

      await expect(engine.editAssetTool({ source: { filePath: productPath }, operation: "inpaint", prompt: "Trocar rótulo", mask: { dataBase64: product.toString("base64"), filename: "mask.png" } }, runCtx())).rejects.toMatchObject({ code: "provider_required_for_inpaint" });
    } finally {
      await cleanup();
    }
  });

  it("generates and edits assets with an OpenAI-compatible provider, passing references/masks and separating generation from composition", async () => {
    const generatedImage = await sharp({ create: { width: 512, height: 512, channels: 4, background: "#D94F2B" } }).png().toBuffer();
    await withMockOpenAi((req) => {
      if (req.url.endsWith("/images/generations") || req.url.endsWith("/images/edits")) {
        return { json: { data: [{ b64_json: generatedImage.toString("base64") }] } };
      }
      if (req.url.endsWith("/chat/completions")) {
        return { json: { choices: [{ message: { content: JSON.stringify({ scores: { composition: 21, visualElements: 17, typography: 13, brand: 13, briefing: 13 }, criticalIssues: [], suggestions: ["ok"], ocrText: "Combo quente" }) } }] } };
      }
      return { status: 404, json: { error: "not found" } };
    }, async (baseUrl, calls) => {
      const { engine, db, cleanup } = await createTestEngine({
        configs: {
          [COMPANY_ID]: {
            externalProvidersEnabled: true,
            allowPaidProviders: false,
            openaiBaseUrl: baseUrl,
            openaiApiKey: "openai-key",
            openaiImageModel: "image-model-test",
            openaiVisionModel: "vision-model-test",
          },
        },
      });
      const host = (engine as unknown as { host: { secrets: Record<string, string>; fetchImpl: typeof fetch } }).host;
      host.secrets["openai-key"] = "sk-test-secret";
      // FakeHost instances created inside createTestEngine use real fetch to loopback mock server.
      try {
        const ad = await engine.artDirectionTool({ brief: { objective: "Vender combo", product: "Combo hambúrguer", audience: "Famílias", format: "1:1" }, segment: "food" }, runCtx());
        const product = await sampleProductPng();
        const productRef = { dataBase64: product.toString("base64"), filename: "product.png" };
        const referenceRef = { dataBase64: product.toString("base64"), filename: "reference.png" };
        const generated = await engine.generateAssetTool({
          provider: "openai", purpose: "hero", prompt: "Hambúrguer artesanal suculento em close",
          artDirectionId: ad.artDirectionId, aspect: "1:1", productImages: [productRef, referenceRef], authorizeSpend: false, filename: "hero.png",
        }, runCtx());
        expect(generated.jobStatus).toBe("succeeded");
        const genArtifact = await db.getArtifact((generated.artifact as Record<string, unknown>).id as string);
        expect(genArtifact!.metadata.method).toBe("provider-generative");
        expect(genArtifact!.metadata.provider).toBe("openai");
        expect(genArtifact!.metadata.asset).toBe(true);
        expect(String(genArtifact!.metadata.prompt)).toContain("Direção de arte");
        expect(String(genArtifact!.metadata.prompt)).toMatch(/sem texto|NÃO incluir texto/i);
        const editCall = calls.find((call) => call.url.endsWith("/images/edits"));
        expect(editCall).toBeTruthy();
        expect(editCall!.auth).toBe("Bearer sk-test-secret");
        expect(editCall!.body).toMatch(/name="image"/);
        expect(editCall!.body).toMatch(/name="image\[\]"/);
        expect(editCall!.body).toMatch(/name="model"\r\n\r\nimage-model-test/);

        // Vision review uses configured vision model once provider review is requested on the artifact.
        const reviewed = await engine.visualReviewTool({ source: { artifactId: genArtifact!.id }, brief: "Combo hambúrguer para famílias", expectedText: ["Combo quente"], authorizeSpend: false }, runCtx());
        expect(reviewed.jobStatus).toBe("succeeded");
        const report = reviewed as unknown as { methods: Record<string, unknown>; score: number; passed: boolean; limitations: string[] };
        expect(report.methods.multimodal).toBe("vision");
        expect(report.methods.visionProvider).toBe("openai");
        expect(report.methods.visionModel).toBe("vision-model-test");
        expect(report.methods.ocr).toBe("vision");
        const chatCall = calls.find((call) => call.url.endsWith("/chat/completions"));
        expect(chatCall).toBeTruthy();
        const chatBody = JSON.parse(chatCall!.body);
        expect(chatBody.model).toBe("vision-model-test");
        expect(report.score).toBeGreaterThan(0);

        // Inpaint sends image + mask to /images/edits.
        calls.length = 0;
        const inpaint = await engine.editAssetTool({
          source: { dataBase64: generatedImage.toString("base64"), filename: "base.png" },
          operation: "inpaint", prompt: "Adicionar molho artesanal", mask: { dataBase64: product.toString("base64"), filename: "mask.png" },
          provider: "openai", filename: "inpainted.png",
        }, runCtx());
        expect(inpaint.jobStatus).toBe("succeeded");
        const inpaintArtifact = await db.getArtifact((inpaint.artifact as Record<string, unknown>).id as string);
        expect(inpaintArtifact!.metadata.method).toBe("provider-generative");
        expect((inpaintArtifact!.metadata.operationMetadata as Record<string, unknown>).operation).toBeUndefined();
        const inpaintCall = calls.find((call) => call.url.endsWith("/images/edits"));
        expect(inpaintCall).toBeTruthy();
        expect(inpaintCall!.body).toMatch(/name="mask"/);
        expect(inpaintCall!.body).toContain("Adicionar molho artesanal");
      } finally {
        await cleanup();
      }
    });
  });

  it("requires explicit spend authorization for paid asset providers", async () => {
    const generatedImage = await sharp({ create: { width: 256, height: 256, channels: 4, background: "#222222" } }).png().toBuffer();
    await withMockOpenAi(() => ({ json: { data: [{ b64_json: generatedImage.toString("base64") }] } }), async (baseUrl) => {
      const { engine, cleanup } = await createTestEngine({
        configs: {
          [COMPANY_ID]: {
            externalProvidersEnabled: true,
            allowPaidProviders: true,
            maxCostCentsPerJob: 100,
            providers: [{ id: "paid-image", kind: "image", type: "openai", baseUrl, secretRef: "paid-key", model: "img", costPerCallCents: 40 }],
          },
        },
      });
      (engine as unknown as { host: { secrets: Record<string, string> } }).host.secrets["paid-key"] = "paid-secret";
      try {
        await expect(engine.generateAssetTool({ provider: "paid-image", purpose: "hero", prompt: "Cena", authorizeSpend: false }, runCtx())).rejects.toMatchObject({ code: "spend_authorization_required" });
        const ok = await engine.generateAssetTool({ provider: "paid-image", purpose: "hero", prompt: "Cena", authorizeSpend: true, filename: "paid.png" }, runCtx());
        expect(ok.jobStatus).toBe("succeeded");
      } finally {
        await cleanup();
      }
    });
  });
});
