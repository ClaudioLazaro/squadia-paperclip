import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit } from "../src/brand.js";
import { buildStarterScene } from "../src/scene-builder.js";
import { prepareScene, renderSceneToImage, type SceneDocument } from "../src/scene-graph.js";
import { COMPANY_ID } from "./helpers.js";

const REFS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "visual-refs");
const UPDATE = process.env.UPDATE_VISUAL_REFS === "1";

interface DiffResult {
  width: number;
  height: number;
  meanAbsDiff: number;
  maxChannelDiff: number;
  pctWithinTolerance: number;
  dimensionsMatch: boolean;
}

async function compareImages(actual: Buffer, reference: Buffer, tolerance = 14): Promise<DiffResult> {
  const [a, b] = await Promise.all([
    sharp(actual).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    sharp(reference).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  ]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) {
    return { width: a.info.width, height: a.info.height, meanAbsDiff: 255, maxChannelDiff: 255, pctWithinTolerance: 0, dimensionsMatch: false };
  }
  let sum = 0;
  let max = 0;
  let within = 0;
  const pixels = a.info.width * a.info.height;
  for (let i = 0; i < pixels; i += 1) {
    let pixelWithin = true;
    for (let c = 0; c < 4; c += 1) {
      const av = a.data[i * a.info.channels + c]!;
      const bv = b.data[i * b.info.channels + c]!;
      const diff = Math.abs(av - bv);
      sum += diff;
      if (diff > max) max = diff;
      if (diff > tolerance) pixelWithin = false;
    }
    if (pixelWithin) within += 1;
  }
  const channels = 4;
  return {
    width: a.info.width,
    height: a.info.height,
    meanAbsDiff: sum / (pixels * channels),
    maxChannelDiff: max,
    pctWithinTolerance: within / pixels,
    dimensionsMatch: true,
  };
}

const BRAND = defaultBrandKit(COMPANY_ID);
const CONTENT = {
  title: "Seu sorriso novo começa aqui",
  subtitle: "Avaliação gratuita esta semana",
  body: "Atendimento humanizado com tecnologia digital.",
  eyebrow: "Odontologia estética",
  cta: "Agende agora",
  footer: "Clínica Sorriso",
};

async function renderSegmentReference(name: string, segment: string, width: number, height: number, content: Record<string, string> = CONTENT): Promise<Buffer> {
  const plan = buildArtDirection({
    companyId: COMPANY_ID,
    brand: BRAND,
    segment,
    brief: { objective: "Avaliação gratuita para clínica odontológica", product: "Atendimento de excelência", offer: "Avaliação gratuita", format: `${width}:${height}`, audience: "Famílias do bairro" },
    seed: `ref-${name}`,
  });
  const built = await buildStarterScene({ plan, brand: BRAND, width, height, content });
  const prep = await prepareScene(built.scene, { theme: built.scene.theme });
  expect(prep.audit.ok, `${name}: ${prep.audit.issues.map((i) => `${i.code}:${i.nodeId}`).join(", ")}`).toBe(true);
  const image = await renderSceneToImage(prep, "png");
  return image.buffer;
}

async function assertReference(name: string, actual: Buffer): Promise<void> {
  const refPath = path.join(REFS_DIR, `${name}.png`);
  if (UPDATE) {
    await mkdir(REFS_DIR, { recursive: true });
    await writeFile(refPath, actual);
    return;
  }
  const reference = await readFile(refPath);
  const diff = await compareImages(actual, reference);
  expect(diff.dimensionsMatch, `${name}: reference dimensions differ`).toBe(true);
  expect(diff.meanAbsDiff, `${name}: mean abs diff ${diff.meanAbsDiff.toFixed(2)} (max ${diff.maxChannelDiff})`).toBeLessThanOrEqual(3.5);
  expect(diff.pctWithinTolerance, `${name}: only ${(diff.pctWithinTolerance * 100).toFixed(2)}% pixels within tolerance`).toBeGreaterThanOrEqual(0.985);
}

describe("visual regression with reference images", () => {
  it("renders the health editorial reference identically to the stored golden image", async () => {
    const buffer = await renderSegmentReference("health-editorial-720", "health", 720, 720, { ...CONTENT, title: "Cuidado que se vê", subtitle: "Avaliação gratuita esta semana", eyebrow: "Odontologia" });
    expect(buffer.length).toBeGreaterThan(8_000);
    const meta = await sharp(buffer).metadata();
    expect(meta.width).toBe(720);
    expect(meta.height).toBe(720);
    await assertReference("health-editorial-720", buffer);
  });

  it("renders the food story reference identically to the stored golden image", async () => {
    const buffer = await renderSegmentReference("food-story-720x1280", "food", 720, 1280, { title: "Combo que dá água na boca", subtitle: "Entrega quente em até 30 minutos", body: "Hambúrguer artesanal, batata crocante e bebida gelada.", eyebrow: "DeliveryData", cta: "Peça agora", footer: "DeliveryData" });
    expect(buffer.length).toBeGreaterThan(10_000);
    const meta = await sharp(buffer).metadata();
    expect(meta.width).toBe(720);
    expect(meta.height).toBe(1280);
    await assertReference("food-story-720x1280", buffer);
  });

  it("renders the tech split-grid reference with shapes/gradients/shadows identically to the stored golden image", async () => {
    const buffer = await renderSegmentReference("tech-split-720", "tech", 720, 720, { title: "Clareza que escala", subtitle: "Automação para operações", body: "Dados em tempo real, decisões mais rápidas.", eyebrow: "Plataforma", cta: "Começar agora", footer: "TechCo" });
    await assertReference("tech-split-720", buffer);
    // Feature-rich deterministic scene: linear gradient, rounded clip, rotation, shadow and auto layout.
    const featureScene: SceneDocument = {
      schema: "squadia.scene.v1",
      width: 640, height: 400, background: "#0B1220",
      theme: { palette: { primary: "#4F8CFF", secondary: "#B7F34A", accent: "#B7F34A", background: "#0B1220", surface: "#121C2E", text: "#F3F6FB", muted: "#93A4BC" }, fonts: { heading: "Poppins", body: "Inter" } },
      layers: [
        { id: "card", type: "shape", shape: "rect", x: 48, y: 48, width: 260, height: 304, fill: { type: "linear-gradient", angle: 135, stops: [{ color: "#4F8CFF" }, { color: "#121C2E" }] }, radius: 24, shadow: { x: 0, y: 14, blur: 28, opacity: 0.35 }, rotation: -3, role: "panel" },
        { id: "accent", type: "shape", shape: "rect", x: 84, y: 96, width: 96, height: 10, fill: "#B7F34A", radius: 5, role: "decoration", allowOverlap: true },
        { id: "title", type: "text", text: "Precisão em movimento", x: 340, y: 96, width: 250, fontFamily: "Poppins", fontSize: 44, fontWeight: 700, color: "#F3F6FB", maxLines: 3, autoFit: true, balance: true, role: "heading" },
        { id: "body", type: "text", text: "Grade modular, contraste alto e dados legíveis.", x: 340, y: 236, width: 240, fontFamily: "Inter", fontSize: 18, fontWeight: 400, color: "#93A4BC", maxLines: 3, lineHeight: 1.4, role: "body" },
        { id: "cta", type: "frame", x: 340, y: 318, width: 152, height: 44, fill: { type: "solid", color: "#B7F34A" }, radius: 6, layout: { type: "row", alignItems: "center", justifyContent: "center" }, children: [{ id: "cta-label", type: "text", text: "Ver demo", width: 120, height: 26, fontFamily: "Inter", fontSize: 16, fontWeight: 700, color: "#0B1220", align: "center", verticalAlign: "middle", maxLines: 1, autoFit: true, role: "cta" }] },
      ],
    };
    const prep = await prepareScene(featureScene, { theme: featureScene.theme });
    expect(prep.audit.ok).toBe(true);
    const feature = await renderSceneToImage(prep, "png");
    await assertReference("features-640x400", feature.buffer);
  });

  it("detects visual regressions when pixels diverge from the reference", async () => {
    const reference = await renderSegmentReference("health-editorial-720", "health", 720, 720, { ...CONTENT, title: "Cuidado que se vê", subtitle: "Avaliação gratuita esta semana", eyebrow: "Odontologia" });
    const broken = await sharp(reference).modulate({ brightness: 1.4, saturation: 0.1 }).png().toBuffer();
    const diff = await compareImages(broken, reference);
    expect(diff.meanAbsDiff).toBeGreaterThan(3.5);
    expect(diff.pctWithinTolerance).toBeLessThan(0.985);
    const resized = await sharp(reference).resize(360, 360).png().toBuffer();
    const dimensionDiff = await compareImages(resized, reference);
    expect(dimensionDiff.dimensionsMatch).toBe(false);
  });
});
