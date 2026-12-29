import type { ArtDirectionPlan } from "../src/art-direction.js";
import type { BrandKit } from "../src/types.js";

export function planForTest(brand: BrandKit): ArtDirectionPlan {
  return {
    schema: "squadia.art-direction.v1",
    id: "ad-test",
    segment: "retail",
    segmentLabel: "Varejo",
    name: "Direção teste",
    conceptName: "Destaque editorial",
    creativeConcept: "Destaque editorial com foco no produto e oferta clara",
    rationale: "teste",
    visualLanguage: { style: "editorial", keywords: ["varejo", "produto"], moodboard: [], doList: [], avoidList: [] },
    photography: { subject: "produto em destaque", lighting: "luz suave", framing: "plano médio", lens: "50mm", depthOfField: "média", colorTreatment: "natural" },
    composition: { layoutStyle: "editorial-left", grid: "4 colunas", hierarchy: "título > apoio > CTA", balance: "assimétrico", focalPoint: "título", density: "airy", safeAreaPct: 6, whitespaceRatio: 0.35, alignment: "left", imageTreatment: "cover" },
    typography: { headingFont: brand.fonts.heading, bodyFont: brand.fonts.body, headingWeight: 700, headingCase: "original", scaleRatio: 2, tracking: 0, maxTitleLines: 3, bodyLineHeight: 1.3, pairingRationale: "teste" },
    color: { palette: brand.palette, derivedFromBrand: true, mode: "dark", backgroundStyle: "tonal", accentUsage: "CTA", contrastStrategy: "alto contraste", gradientPolicy: "subtle" },
    imagery: { mode: "typographic", assetPrompts: [], productPhotoGuidance: "", backgroundTreatment: "", overlayStrategy: "" },
    motion: { pacing: "measured", transitions: ["fade"], easing: "ease-out", camera: "fixa", typographyAnimation: "fade" },
    avoidPatterns: [],
    moodboardPalette: [brand.palette.primary, brand.palette.accent],
    brief: { objective: "teste", product: "Produto", segment: "retail" },
    seed: "test",
  } as ArtDirectionPlan;
}
