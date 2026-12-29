import { describe, expect, it } from "vitest";
import { defaultBrandKit } from "../src/brand.js";
import { memoryPromptTokens } from "../src/creative-memory.js";
import {
  applyMemoryStyleToBrand,
  applyMemoryStyleToPlan,
  composePipelineDocument,
  memoryStyleGuidance,
  normalizeProductionBrief,
  type PipelineReference,
} from "../src/pipeline.js";
import { buildStarterScene } from "../src/scene-builder.js";
import { planForTest } from "./plan-fixture.js";

const COMPANY = "00000000-0000-4000-8000-000000000001";
const brand = defaultBrandKit(COMPANY);
const plan = planForTest(brand);

const references: PipelineReference[] = [
  {
    id: "mem-brand",
    kind: "brand-identity",
    name: "Identidade Serra Alta",
    role: "logo",
    approved: true,
    memoryId: "11111111-1111-4111-8111-111111111111",
    memoryKind: "brand-identity",
    memoryContent: {
      brandName: "Serra Alta",
      palette: ["#173b2b", "#245c42", "#e8c477", "#f7f0e2"],
      typography: { display: "Poppins", body: "Inter" },
      styleTokens: ["fotografia editorial de produto"],
      continuity: { campaign: "Colheita 2026" },
    },
  },
  {
    id: "prod-1",
    kind: "product-photo",
    name: "Embalagem 250g",
    role: "product-photo",
    assetId: "22222222-2222-4222-8222-222222222222",
    approved: true,
  },
  {
    id: "logo-1",
    kind: "logo",
    name: "Marca Serra Alta",
    role: "logo",
    assetId: "33333333-3333-4333-8333-333333333333",
    approved: true,
  },
];

describe("Creative Memory style propagation", () => {
  it("extracts prompt tokens and applies approved palette, typography and brand name", () => {
    const tokens = memoryPromptTokens({
      kind: "brand-identity",
      name: "Identidade Serra Alta",
      description: "Marca de café especial",
      content: references[0]!.memoryContent!,
    });
    expect(tokens.join(" | ")).toMatch(/Marca de café especial/);
    expect(tokens.join(" | ")).toMatch(/#173b2b/);
    expect(tokens.join(" | ")).toMatch(/tipografia display: Poppins/);
    expect(tokens.join(" | ")).toMatch(/campaign: Colheita 2026/);

    const guidance = memoryStyleGuidance(references);
    expect(guidance.brandName).toBe("Serra Alta");
    expect(guidance.headingFont).toBe("Poppins");
    expect(guidance.bodyFont).toBe("Inter");
    const effectivePlan = applyMemoryStyleToPlan(plan, references);
    expect(effectivePlan.color.palette.background).toBe("#173b2b");
    expect(effectivePlan.color.mode).toBe("dark");
    expect(effectivePlan.typography.headingFont).toBe("Poppins");
    const effectiveBrand = applyMemoryStyleToBrand(brand, references);
    expect(effectiveBrand.name).toBe("Serra Alta");
    expect(effectiveBrand.palette.accent).toBe("#e8c477");
    expect(effectiveBrand.fonts.body).toBe("Inter");
  });

  it("composes with memory palette/fonts while keeping product photo and logo separate from copy", () => {
    const document = composePipelineDocument({
      brief: normalizeProductionBrief({
        objective: "Anúncio de café especial com identidade do cliente",
        product: "Café Serra Alta 250g",
        headline: "A nova colheita chegou",
        body: "Torra média com notas de chocolate e caramelo.",
        callToAction: "Compre agora",
      }),
      plan: applyMemoryStyleToPlan(plan, references),
      brand: applyMemoryStyleToBrand(brand, references),
      width: 1080,
      height: 1080,
      kind: "ad",
      generatedAsset: null,
      references,
      attempt: 1,
      feedback: null,
    });
    const layers = new Map(document.layers.map((layer) => [layer.id, layer]));
    expect(layers.get("background")!.fill).toContain("#173b2b");
    expect(layers.get("product-card")!.fill).toBe("#245c42");
    expect(layers.get("headline")!.fontFamily).toBe("Poppins");
    expect(layers.get("body")!.fontFamily).toBe("Inter");
    expect(layers.get("product-photo")!.source?.assetId).toBe("22222222-2222-4222-8222-222222222222");
    expect(layers.get("brand-logo")!.source?.assetId).toBe("33333333-3333-4333-8333-333333333333");
    const headline = layers.get("headline")!;
    const card = layers.get("product-card")!;
    expect(headline.x + headline.width).toBeLessThanOrEqual(card.x);
  });

  it("builds programmatic storyboard scenes with approved product and logo references", async () => {
    const built = await buildStarterScene({
      plan: applyMemoryStyleToPlan(plan, references),
      brand: applyMemoryStyleToBrand(brand, references),
      width: 1080,
      height: 1920,
      name: "Colheita 2026",
      content: {
        title: "Colheita 2026 chegou",
        eyebrow: "Serra Alta",
        productImage: { assetId: "22222222-2222-4222-8222-222222222222" },
        logoImage: { assetId: "33333333-3333-4333-8333-333333333333" },
      },
    });
    const layers = new Map(built.scene.layers.map((layer) => [layer.id, layer as unknown as Record<string, unknown>]));
    const hero = layers.get("hero-image")!;
    const logo = layers.get("brand-logo")!;
    expect((hero.source as { assetId?: string }).assetId).toBe("22222222-2222-4222-8222-222222222222");
    expect(hero.fit).toBe("contain");
    expect(logo.type).toBe("image");
    expect((logo.source as { assetId?: string }).assetId).toBe("33333333-3333-4333-8333-333333333333");
    expect(built.scene.theme?.palette.background).toBe("#173b2b");
    expect(built.scene.theme?.fonts.heading).toBe("Poppins");
  });
});
