import { describe, expect, it } from "vitest";
import { buildArtDirection, detectSegment, segmentProfilesSummary } from "../src/art-direction.js";
import { defaultBrandKit, DEFAULT_SQUADIA_PALETTE, setBrandKit } from "../src/brand.js";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

describe("Art Direction Engine", () => {
  it("detects segments from explicit input and Portuguese brief keywords", () => {
    expect(detectSegment({ segment: "odontologia" })).toBe("health");
    expect(detectSegment({ brief: { objective: "Campanha de delivery de hambúrguer artesanal" } })).toBe("food");
    expect(detectSegment({ brief: { objective: "Lançamento de plataforma SaaS com automação e IA" } })).toBe("tech");
    expect(detectSegment({ brief: { objective: "Fechamento de apartamento na planta em condomínio" } })).toBe("realestate");
    expect(detectSegment({ brief: { objective: "Curso preparatório para vestibular" } })).toBe("education");
    expect(detectSegment({ brief: { objective: "Assessoria jurídica trabalhista para empresas" } })).toBe("legal");
    expect(detectSegment({ brief: { objective: "Treino funcional e academia" } })).toBe("fitness");
    expect(detectSegment({ brief: { objective: "Aplicação em fundo de investimentos" } })).toBe("finance");
    expect(detectSegment({ brief: { keywords: ["fábrica", "logística"] } })).toBe("industry");
    expect(detectSegment({ brief: { objective: "Pacote de viagem para praia" } })).toBe("tourism");
    expect(detectSegment({ brief: { objective: "Ração premium e banho e tosa" } })).toBe("pets");
    expect(detectSegment({ brief: { objective: "Consultoria de marketing para escritório" } })).toBe("services");
    expect(detectSegment({ brief: { objective: "Um pedido sem pistas de segmento" } })).toBe("generic");
  });

  it("produces visually distinct directions per segment (concept, palette, fonts, composition, photography)", () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plans = ["health", "food", "tech", "fitness", "legal", "finance", "realestate", "beauty"].map((segment) =>
      buildArtDirection({ companyId: COMPANY_ID, brand, segment, brief: { objective: "Criar campanha de conversão" }, seed: "fixed" }),
    );
    const palettes = new Set(plans.map((plan) => JSON.stringify(plan.color.palette)));
    const concepts = new Set(plans.map((plan) => plan.conceptName));
    const layouts = new Set(plans.map((plan) => plan.composition.layoutStyle));
    const fonts = new Set(plans.map((plan) => `${plan.typography.headingFont}|${plan.typography.bodyFont}`));
    expect(palettes.size).toBe(plans.length);
    expect(concepts.size).toBeGreaterThanOrEqual(6);
    expect(layouts.size).toBeGreaterThanOrEqual(5);
    expect(fonts.size).toBeGreaterThanOrEqual(4);
    const health = plans.find((plan) => plan.segment === "health")!;
    const food = plans.find((plan) => plan.segment === "food")!;
    expect(health.typography.headingFont).toBe("DM Serif Display");
    expect(food.typography.headingFont).toBe("Bebas Neue");
    expect(health.photography.lighting).not.toBe(food.photography.lighting);
    expect(health.composition.layoutStyle).not.toBe(food.composition.layoutStyle);
    expect(health.color.gradientPolicy).toBe("none");
    expect(health.color.derivedFromBrand).toBe(false);
    expect(health.avoidPatterns.join(" ")).toMatch(/gradiente|círculos/i);
    expect(health.visualLanguage.moodboard.length).toBeGreaterThanOrEqual(3);
    expect(health.rationale.length).toBeGreaterThan(30);
  });

  it("never applies SquadIA's own palette to an unconfigured client brand", () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand, segment: "health", brief: { objective: "Clínica odontológica familiar" } });
    expect(plan.color.palette.primary).not.toBe(DEFAULT_SQUADIA_PALETTE.primary);
    expect(plan.color.palette.background).not.toBe(DEFAULT_SQUADIA_PALETTE.background);
    expect(plan.color.palette.gradient).toBeUndefined();
    for (const stop of DEFAULT_SQUADIA_PALETTE.gradient ?? []) {
      expect(plan.moodboardPalette).not.toContain(stop);
    }
    expect(plan.color.derivedFromBrand).toBe(false);
    expect(plan.imagery.assetPrompts.length).toBeGreaterThanOrEqual(2);
    for (const prompt of plan.imagery.assetPrompts) {
      expect(prompt.prompt).toContain("sem texto");
      expect(prompt.negativePrompt).toMatch(/texto/i);
      expect(prompt.negativePrompt).toMatch(/logotipo/i);
      expect(prompt.prompt).toContain(plan.segmentLabel);
    }
  });

  it("respects the client's configured brand kit palette, fonts and logo while keeping segment art direction", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      await setBrandKit(db, engine.layout, COMPANY_ID, {
        name: "DeliveryData",
        language: "pt-BR",
        palette: { primary: "#0E4D64", secondary: "#F2C14E", accent: "#E07A5F", background: "#FFF8EE", text: "#12262F", muted: "#5E727A" },
        fonts: { heading: "Poppins", body: "Inter" },
        guidelines: "Marca calorosa e direta para restaurantes de bairro.",
      });
      const result = await engine.artDirectionTool(
        { brief: { objective: "Aumentar pedidos no delivery", product: "Plataforma de gestão para food service", format: "4:5", mandatoryElements: ["preço promocional"] }, segment: "food" },
        runCtx(),
      );
      const plan = result.plan as Record<string, unknown>;
      const color = plan.color as Record<string, unknown>;
      expect(color.derivedFromBrand).toBe(true);
      expect((color.palette as Record<string, string>).primary).toBe("#0E4D64");
      expect(color.mode).toBe("light");
      const typography = plan.typography as Record<string, unknown>;
      expect(typography.headingFont).toBe("Poppins");
      expect(typography.bodyFont).toBe("Inter");
      expect(plan.segment).toBe("food");
      expect(result.artDirectionId).toBeTruthy();
      expect(result.saved).toBe(true);
      const stored = await engine.artDirectionGetTool({ artDirectionId: result.artDirectionId as string }, runCtx());
      expect(stored.found).toBe(true);
      expect((stored.summary as Record<string, unknown>).segment).toBe("food");
      expect((stored.summary as Record<string, unknown>).derivedFromBrand).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("exposes every segment profile with distinct fonts/palettes and honors custom overrides", () => {
    const summaries = segmentProfilesSummary();
    expect(summaries.length).toBeGreaterThanOrEqual(14);
    expect(new Set(summaries.map((s) => JSON.stringify(s.palette))).size).toBe(summaries.length);
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({
      companyId: COMPANY_ID,
      brand,
      segment: "tech",
      brief: { objective: "Lançar app de logística", forbiddenElements: ["robô", "neon"], keywords: ["eficiência"] },
    });
    expect(plan.brief.forbiddenElements).toContain("robô");
    expect(plan.avoidPatterns).toEqual(expect.arrayContaining(["robô", "neon"]));
    expect(plan.visualLanguage.keywords).toContain("eficiência");
    const other = buildArtDirection({ companyId: COMPANY_ID, brand, segment: "tech", brief: { objective: "Outro briefing" }, seed: "different" });
    expect(other.seed).not.toBe(plan.seed);
  });
});
