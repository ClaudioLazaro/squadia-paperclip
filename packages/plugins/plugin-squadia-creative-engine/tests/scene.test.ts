import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { renderSvgToPng } from "../src/svg.js";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit, setBrandKit } from "../src/brand.js";
import { fitText, measureText, wrapText } from "../src/fonts.js";
import { buildStarterScene } from "../src/scene-builder.js";
import {
  adaptSceneToFormat,
  normalizeScene,
  prepareScene,
  renderSceneSvg,
  renderSceneToImage,
  type SceneDocument,
} from "../src/scene-graph.js";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

function baseTheme(): { palette: Record<string, string>; fonts: { heading: string; body: string } } {
  return {
    palette: { primary: "#1F4E4A", secondary: "#A7C7B8", accent: "#E0A96D", background: "#F7F4EE", surface: "#FFFFFF", text: "#16302D", muted: "#5E736F" },
    fonts: { heading: "DM Serif Display", body: "Inter" },
  };
}

describe("bundled fonts & real typography metrics", () => {
  it("measures real advance widths/kerning from bundled OFL fonts", async () => {
    const poppins = await measureText("Qualidade profissional", { fontFamily: "Poppins", fontSize: 60, fontWeight: 400 });
    const bebas = await measureText("Qualidade profissional", { fontFamily: "Bebas Neue", fontSize: 60, fontWeight: 400 });
    const inter = await measureText("Qualidade profissional", { fontFamily: "Inter", fontSize: 60, fontWeight: 400 });
    expect(poppins).toBeGreaterThan(bebas);
    expect(inter).toBeGreaterThan(0);
    expect(poppins).not.toBe(inter);
    // Kerning is applied from real font tables when available (Bebas Neue AV pair).
    const av = await measureText("AV", { fontFamily: "Bebas Neue", fontSize: 100, fontWeight: 400 });
    const a = await measureText("A", { fontFamily: "Bebas Neue", fontSize: 100, fontWeight: 400 });
    const v = await measureText("V", { fontFamily: "Bebas Neue", fontSize: 100, fontWeight: 400 });
    expect(av).toBeLessThan(a + v);
    // Unknown custom font falls back to bundled metrics instead of crashing.
    const fallback = await measureText("Teste", { fontFamily: "Fonte Customizada Inexistente", fontSize: 40 });
    expect(fallback).toBeGreaterThan(0);
  });

  it("wraps and fits text using measured widths with balanced headlines and no overflow", async () => {
    const wrapped = await wrapText("Uma manchete longa para testar a quebra inteligente de texto", { fontFamily: "Poppins", fontSize: 48, fontWeight: 700, lineHeight: 1.1 }, 420, { maxLines: 4, balance: true });
    expect(wrapped.lines.length).toBeGreaterThan(1);
    expect(wrapped.lines.length).toBeLessThanOrEqual(4);
    expect(wrapped.lines.every((line) => line.width <= 420 + 1)).toBe(true);
    const fitted = await fitText("Título muito comprido que precisa caber em uma caixa pequena sem cortar", { fontFamily: "Poppins", fontSize: 96, fontWeight: 700 }, { width: 300, height: 160 }, { maxLines: 3, minFontSize: 18, balance: true });
    expect(fitted.fontSize).toBeLessThan(96);
    expect(fitted.lines.length).toBeLessThanOrEqual(3);
    expect(fitted.height).toBeLessThanOrEqual(160.5);
  });
});

describe("Scene Graph Engine", () => {
  it("lays out layers with real metrics, auto layout, transforms and passes audit for a clean scene", async () => {
    const scene: SceneDocument = {
      schema: "squadia.scene.v1",
      width: 800,
      height: 800,
      background: "#F7F4EE",
      theme: baseTheme() as never,
      layers: [
        { id: "panel", type: "shape", shape: "rect", x: 40, y: 40, width: 720, height: 720, fill: { type: "solid", color: "#FFFFFF" }, radius: 24, role: "panel" },
        {
          id: "stack", type: "group", x: 80, y: 80, width: 640, height: 640,
          layout: { type: "stack", gap: 24, justifyContent: "center", alignItems: "start" },
          children: [
            { id: "eyebrow", type: "text", text: "Odontologia estética", fontFamily: "Inter", fontSize: 20, fontWeight: 700, color: "#1F4E4A", uppercase: true, letterSpacing: 2, width: 640, role: "eyebrow" },
            { id: "title", type: "text", text: "Seu sorriso novo começa aqui", fontFamily: "DM Serif Display", fontSize: 86, fontWeight: 400, color: "#16302D", width: 640, maxLines: 3, autoFit: true, balance: true, role: "heading" },
            { id: "body", type: "text", text: "Avaliação gratuita esta semana com equipe especializada.", fontFamily: "Inter", fontSize: 24, fontWeight: 400, color: "#5E736F", width: 560, maxLines: 2, lineHeight: 1.4, role: "body" },
          ],
        },
        { id: "badge", type: "shape", shape: "pill", x: 560, y: 56, width: 200, height: 44, fill: { type: "solid", color: "#1F4E4A" }, role: "panel", allowOverlap: true },
        { id: "badge-text", type: "text", text: "Vagas limitadas", x: 578, y: 67, width: 164, fontFamily: "Inter", fontSize: 16, fontWeight: 700, color: "#FFFFFF", maxLines: 1, align: "center", role: "badge", allowOverlap: true },
        { id: "photo", type: "shape", shape: "rect", x: 470, y: 470, width: 170, height: 170, fill: { type: "linear-gradient", angle: 135, stops: [{ color: "#1F4E4A" }, { color: "#A7C7B8" }] }, radius: 16, rotation: 4, shadow: { x: 0, y: 10, blur: 24, opacity: 0.25 }, role: "decoration", allowOverlap: true },
      ],
    };
    const prep = await prepareScene(scene);
    expect(prep.audit.ok).toBe(true);
    const titleBox = prep.audit.boxes.find((box) => box.id === "title")!;
    expect(titleBox.fontSize).toBeLessThanOrEqual(86);
    expect(titleBox.fontSize).toBeGreaterThan(40);
    expect(prep.audit.metrics.textBlocks).toBe(4);
    expect(prep.audit.metrics.overlaps).toBe(0);
    const svg = renderSceneSvg(prep);
    expect(svg).toContain("<svg");
    expect(svg).toContain("Seu sorriso novo");
    expect(svg).toContain("começa aqui");
    expect(svg).toContain("linearGradient");
    expect(svg).toContain("rotate(4)");
    const png = renderSvgToPngHelper(svg, 800, 800);
    expect(png.length).toBeGreaterThan(5_000);
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(800);
    expect(meta.height).toBe(800);
  });

  it("detects overflow, out-of-bounds, clipping, overlap, missing images and low contrast", async () => {
    const scene = {
      schema: "squadia.scene.v1",
      width: 600,
      height: 600,
      background: "#101010",
      theme: { ...baseTheme(), palette: { ...baseTheme().palette, background: "#101010", text: "#111111" } },
      layers: [
        { id: "overflow", type: "text", text: "Texto longo demais para a caixa minúscula sem autoFit", x: 20, y: 20, width: 14, height: 20, fontFamily: "Inter", fontSize: 34, fontWeight: 700, color: "#F7F4EE", maxLines: 2, autoFit: false },
        { id: "outside", type: "shape", shape: "rect", x: 620, y: 10, width: 100, height: 100, fill: "#E0A96D" },
        {
          id: "clipper", type: "frame", x: 40, y: 200, width: 160, height: 80, fill: { type: "solid", color: "#FFFFFF" }, overflow: "hidden", role: "panel",
          children: [{ id: "clipped-text", type: "text", text: "Texto que não cabe no contêiner recortado", x: 10, y: 10, width: 300, height: 120, fontFamily: "Inter", fontSize: 24, color: "#16302D", autoFit: false }],
        },
        { id: "overlap-a", type: "text", text: "Primeiro texto", x: 300, y: 380, width: 240, fontFamily: "Inter", fontSize: 30, color: "#FFFFFF", allowOverlap: false },
        { id: "overlap-b", type: "text", text: "Segundo texto", x: 310, y: 386, width: 240, fontFamily: "Inter", fontSize: 30, color: "#FFFFFF", allowOverlap: false },
        { id: "low-contrast", type: "text", text: "Quase invisível", x: 300, y: 80, width: 220, fontFamily: "Inter", fontSize: 26, color: "#111111" },
        { id: "missing-image", type: "image", source: { artifactId: "does-not-exist" }, x: 40, y: 460, width: 100, height: 100 },
        { id: "hidden-fine", type: "text", text: "ok", x: 0, y: 0, visible: false },
      ],
    };
    const prep = await prepareScene(scene);
    const codes = prep.audit.issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(["text_overflow_width", "node_out_of_bounds", "text_clipped", "text_overlap", "contrast_low", "missing_image"]));
    expect(prep.audit.ok).toBe(false);
    expect(prep.audit.issues.find((i) => i.code === "text_overflow_width")?.severity).toBe("error");
    expect(prep.audit.issues.find((i) => i.code === "contrast_low")?.severity).toBe("error");
  });

  it("supports adaptive layout, masks, rotation, image fitting and notes missing vs present assets", async () => {
    const image = await sharp({ create: { width: 400, height: 300, channels: 4, background: "#E0A96D" } }).png().toBuffer();
    const prep = await prepareScene({
      schema: "squadia.scene.v1", width: 640, height: 480, background: "#F7F4EE", theme: baseTheme() as never,
      layers: [
        { id: "photo", type: "image", source: { dataBase64: image.toString("base64"), filename: "photo.png" }, x: 40, y: 40, width: 240, height: 240, radius: 20, mask: { type: "ellipse" }, allowOverlap: true, role: "content" },
        { id: "caption", type: "text", text: "Legenda com máscara e gradiente", x: 310, y: 80, width: 280, fontFamily: "Poppins", fontSize: 36, fontWeight: 700, color: "#16302D", maxLines: 2, autoFit: true },
        { id: "badge", type: "frame", x: 310, y: 220, width: 260, height: 70, fill: { type: "linear-gradient", angle: 90, stops: [{ color: "#1F4E4A" }, { color: "#5E8B7E" }] }, radius: 12, layout: { type: "row", alignItems: "center", justifyContent: "center" }, children: [{ id: "badge-label", type: "text", text: "Oferta válida", width: 220, height: 40, fontFamily: "Inter", fontSize: 20, fontWeight: 700, color: "#FFFFFF", align: "center", verticalAlign: "middle", maxLines: 1, autoFit: true, role: "cta" }] },
      ],
    });
    expect(prep.audit.ok).toBe(true);
    expect(prep.assets.get("photo")?.dataUri.startsWith("data:image/png;base64,")).toBe(true);
    const svg = renderSceneSvg(prep);
    expect(svg).toContain("clip-path=\"url(#mask-");
    expect(svg).toContain("data:image/png;base64,");
    const png = renderSvgToPngHelper(svg, 640, 480);
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(640);
  });

  it("adapts scenes intelligently to portrait/landscape without layout errors", async () => {
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand: defaultBrandKit(COMPANY_ID), segment: "health", brief: { objective: "Avaliação gratuita", product: "Clínica odontológica" } });
    const brand = defaultBrandKit(COMPANY_ID);
    const built = await buildStarterScene({ plan, brand, width: 1080, height: 1080, content: { title: "Seu sorriso novo começa aqui", subtitle: "Avaliação gratuita esta semana", body: "Atendimento humanizado com tecnologia digital.", eyebrow: "Odontologia estética", cta: "Agende agora", footer: "Clínica Sorriso" } });
    const square = await prepareScene(built.scene, { theme: built.scene.theme });
    expect(square.audit.ok).toBe(true);
    for (const aspect of ["9:16", "16:9", "4:5", "1.91:1"]) {
      const adapted = adaptSceneToFormat(built.scene, { aspect }, { theme: built.scene.theme });
      const prep = await prepareScene(adapted.scene, { theme: adapted.scene.theme });
      expect(prep.audit.ok, `aspect ${aspect} issues: ${prep.audit.issues.map((i) => `${i.code}:${i.nodeId}`).join(", ")}`).toBe(true);
      expect(adapted.scene.width).toBeGreaterThanOrEqual(1080);
      expect(adapted.adaptation.notes.length).toBeGreaterThan(0);
    }
  });

  it("builds visually distinct starter scenes for different segments with the same content", async () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const content = { title: "Oferta especial", subtitle: "Conheça a nova proposta", body: "Condições especiais por tempo limitado.", eyebrow: "Novidade", cta: "Saiba mais" };
    const outputs: string[] = [];
    const styles = new Set<string>();
    for (const segment of ["health", "food", "tech", "fitness", "legal"]) {
      const plan = buildArtDirection({ companyId: COMPANY_ID, brand, segment, brief: { objective: content.subtitle, product: "Produto", format: "1:1" } });
      const built = await buildStarterScene({ plan, brand, width: 800, height: 800, content });
      const prep = await prepareScene(built.scene, { theme: built.scene.theme });
      expect(prep.audit.ok, `${segment}: ${prep.audit.issues.map((i) => i.code).join(",")}`).toBe(true);
      const png = (await renderSceneToImage(prep, "png")).buffer;
      outputs.push(createHash("sha256").update(png).digest("hex"));
      styles.add(String(built.scene.metadata?.layoutStyle));
    }
    expect(new Set(outputs).size).toBe(outputs.length);
    expect(styles.size).toBeGreaterThanOrEqual(3);
  });

  it("persists versioned scenes, renders through the queue with visual review and adapts via tools", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await setBrandKit(db, engine.layout, COMPANY_ID, {
        name: "Clínica Sorriso",
        language: "pt-BR",
        palette: { primary: "#1F4E4A", secondary: "#A7C7B8", accent: "#E0A96D", background: "#F7F4EE", surface: "#FFFFFF", text: "#16302D", muted: "#5E736F" },
        fonts: { heading: "DM Serif Display", body: "Inter" },
      });
      const ad = await engine.artDirectionTool({ brief: { objective: "Avaliação gratuita", product: "Clínica odontológica", format: "1:1" }, segment: "health" }, runCtx());
      const saved = await engine.sceneSaveTool({
        artDirectionId: ad.artDirectionId,
        name: "Hero Sorriso",
        content: { title: "Seu sorriso novo começa aqui", subtitle: "Avaliação gratuita esta semana", body: "Atendimento humanizado com tecnologia digital.", eyebrow: "Odontologia estética", cta: "Agende agora", footer: "Clínica Sorriso" },
        width: 1080, height: 1080,
      }, runCtx());
      expect(saved.layoutOk).toBe(true);
      expect(saved.version).toBe(1);
      const sceneId = saved.sceneId as string;
      const version2 = await engine.sceneSaveTool({ sceneId, content: { title: "Seu sorriso novo começa aqui", subtitle: "Agende sua avaliação gratuita", cta: "Agende agora" }, width: 1080, height: 1080 }, runCtx());
      expect(version2.version).toBe(2);
      expect(version2.previousSceneId).toBe(sceneId);
      const rendered = await engine.sceneRenderTool({ sceneId: version2.sceneId, format: "png", review: true, brief: "Avaliação gratuita para clínica odontológica" }, runCtx());
      expect(rendered.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((rendered.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("image/png");
      expect(artifact!.attachmentId).toBeTruthy();
      const meta = await sharp(await readFile(artifact!.filePath)).metadata();
      expect(meta.width).toBe(1080);
      expect(meta.height).toBe(1080);
      const review = rendered.visualReview as Record<string, unknown>;
      expect(review).toBeTruthy();
      expect(typeof review.score).toBe("number");
      expect((review.methods as Record<string, unknown>).multimodal).toBe("unavailable");
      expect(review.reviewId).toBeTruthy();
      expect(db.visualReviews.size).toBeGreaterThanOrEqual(1);
      expect((artifact!.metadata.visualReview as Record<string, unknown>).reviewId).toBeTruthy();
      const adapted = await engine.sceneAdaptTool({ sceneId: version2.sceneId, aspect: "9:16" }, runCtx());
      expect(adapted.width).toBe(1080);
      expect(adapted.height).toBe(1920);
      expect(adapted.version).toBe(3);
      expect(adapted.layoutOk).toBe(true);
      const listed = await engine.sceneListTool({ sceneKey: saved.sceneKey as string }, runCtx());
      expect((listed.scenes as unknown[]).length).toBe(3);
      const got = await engine.sceneGetTool({ sceneId: adapted.sceneId }, runCtx());
      expect(got.found).toBe(true);
      expect((got.scene as Record<string, unknown>).schema).toBe("squadia.scene.v1");
    } finally {
      await cleanup();
    }
  });

  it("routes creative_generate_image through the 2.0 art-directed scene pipeline when artDirectionId is provided", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const ad = await engine.artDirectionTool({ brief: { objective: "Lançamento de plataforma", product: "Plataforma SaaS", format: "1:1" }, segment: "tech" }, runCtx());
      const result = await engine.generateImage({ title: "Clareza que escala", subtitle: "Automação para operações", cta: "Começar agora", artDirectionId: ad.artDirectionId, format: "png", width: 900, height: 900 }, runCtx());
      expect(result.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.metadata.engine).toBe("scene-graph-v1");
      expect(artifact!.metadata.artDirectionId).toBe(ad.artDirectionId);
      expect(artifact!.metadata.segment).toBe("tech");
      const meta = await sharp(await readFile(artifact!.filePath)).metadata();
      expect(meta.width).toBe(900);
      const validation = await engine.validateArtifactTool({ source: { artifactId: artifact!.id }, expected: { width: 900, height: 900, brandRequired: true } }, runCtx());
      expect(validation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("blocks rendering scenes with critical layout errors unless explicitly allowed", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const invalid = {
        schema: "squadia.scene.v1", width: 600, height: 600, background: "#F7F4EE", theme: baseTheme(),
        layers: [
          { id: "bad", type: "text", text: "Texto gigante que certamente vai transbordar da caixa", x: 20, y: 20, width: 100, height: 20, fontFamily: "Inter", fontSize: 42, fontWeight: 700, color: "#16302D", maxLines: 1 },
        ],
      };
      const scene = normalizeScene(invalid, baseTheme() as never);
      const prep = await prepareScene(scene);
      expect(prep.audit.ok).toBe(false);
      const saved = await engine.sceneSaveTool({ scene: invalid, name: "Inválida" }, runCtx());
      expect(saved.layoutOk).toBe(false);
      await expect(engine.sceneRenderTool({ sceneId: saved.sceneId as string, format: "png", review: false }, runCtx())).rejects.toMatchObject({ code: "scene_layout_invalid" });
      const forced = await engine.sceneRenderTool({ sceneId: saved.sceneId as string, format: "png", review: false, allowLayoutErrors: true }, runCtx());
      expect(forced.jobStatus).toBe("succeeded");
    } finally {
      await cleanup();
    }
  });
});

function renderSvgToPngHelper(svg: string, width: number, height: number): Buffer {
  return renderSvgToPng(svg, { width, height, fontFamily: "Inter" });
}
