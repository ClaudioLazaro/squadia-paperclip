import { describe, expect, it } from "vitest";
import {
  LANDING_ARCHETYPES,
  LANDING_SCHEMA,
  applyLandingEdits,
  assertLandingSecurity,
  buildLandingAssetPlans,
  buildLandingReferenceAnalysis,
  createLandingDocument,
  evaluateAbTest,
  hashLandingDocument,
  landingExportJson,
  normalizeLandingDocument,
  parseLandingInstruction,
  scanLandingSecurity,
  summarizeLandingDocument,
  type LandingDocument,
} from "../src/landing.js";
import { auditLandingStatic, optimizeLandingDocument } from "../src/landing-quality.js";
import {
  buildLandingAstroProjectFiles,
  buildLandingReactProjectFiles,
  landingUsedFontFiles,
  renderLandingSite,
  missingLandingDestinations,
} from "../src/landing-render.js";
import { contrastRatio, ensureContrast, parseCssColor } from "../src/landing-quality.js";

type Archetype = (typeof LANDING_ARCHETYPES)[number];

const BRIEFS: Record<Exclude<Archetype, "custom">, Record<string, unknown>> = {
  saas: {
    brandName: "FluxoGestor",
    product: "Sistema de gestão para clínicas de fisioterapia",
    offer: "Teste grátis por 14 dias, sem cartão",
    audience: "Donos de clínicas de fisioterapia com 3 a 15 profissionais",
    valueProposition: "Agenda, prontuário e faturamento em um só painel",
    differentiators: ["Agenda inteligente por sala e fisioterapeuta", "Prontuário digital com evolução estruturada", "Relatórios de ocupação e repasse em tempo real"],
    objections: [{ objection: "Minha equipe não vai aprender a usar", answer: "Migração assistida em 5 dias úteis e treinamento gravado por função." }],
    tone: "Direto, técnico e confiável",
    contact: { email: "contato@fluxogestor.example", whatsapp: "5511999990101" },
    content: {
      calculator: { title: "Calcule o retorno", description: "Compare horas administrativas com o custo do sistema.", fields: [{ key: "hours", label: "Horas administrativas por semana", defaultValue: 12 }], formula: "hours * 4 * 38", resultLabel: "Economia mensal estimada (R$)", resultPrefix: "R$ " },
      pricing: { plans: [{ name: "Essencial", price: "R$ 129/mês", features: ["Agenda", "Prontuário", "1 unidade"] }, { name: "Clínica", price: "R$ 249/mês", features: ["Tudo do Essencial", "Relatórios", "5 usuários"] }] },
    },
  },
  restaurant: {
    brandName: "Casa do Fogo",
    product: "Cozinha de fogo de chão, carnes maturadas e pratos para compartilhar",
    offer: "Menu executivo no almoço e experiência de fogo à noite",
    audience: "Moradores e visitantes da região com interesse em gastronomia autoral",
    valueProposition: "O encontro entre o fogo, o produto local e a mesa longa",
    differentiators: ["Carnes maturadas na casa", "Fornecedores locais de hortifruti", "Salão com mesa do fogo"],
    tone: "Editorial, quente e sensorial",
    contact: { whatsapp: "5511999990102", address: "Rua das Chamas, 120 — Centro", hours: "Ter a Dom, 12h às 23h" },
    content: {
      menu: {
        categories: [
          { id: "entradas", name: "Para começar", items: [{ name: "Pão de fermentação natural na brasa", description: "Manteiga de fumaça e ervas", price: "R$ 24" }, { name: "Coração de alcatra na grelha", description: "Sal de ervas e limão queimado", price: "R$ 46" }] },
          { id: "carnes", name: "Do fogo", items: [{ name: "Ancho 400g maturado 21 dias", description: "Purê de abóbora e vinheta de café", price: "R$ 118" }, { name: "Costela de 12 horas", description: "Farofa de banana e vinagrete de pimentão", price: "R$ 92" }] },
        ],
      },
    },
  },
  launch: {
    brandName: "Lumen One",
    product: "Luminária de mesa com luz adaptativa para estúdios e home offices",
    offer: "Lista de espera com preço fundador para o primeiro lote",
    audience: "Criadores de conteúdo, designers e profissionais remotos",
    valueProposition: "Luz de estúdio com temperatura de cor que acompanha sua rotina",
    differentiators: ["Índice de reprodução de cor 98", "Sensor de ambiente com ajuste contínuo", "Corpo em alumínio reciclado"],
    tone: "Cinematográfico e preciso",
    contact: { whatsapp: "5511999990103", email: "lista@lumenone.example" },
  },
  "lead-capture": {
    brandName: "Clínica Horizonte",
    product: "Avaliação odontológica completa com plano de tratamento digital",
    offer: "Agendamento gratuito de avaliação inicial",
    audience: "Adultos de 30 a 55 anos que evitam o dentista por medo ou tempo",
    valueProposition: "Diagnóstico claro, sem julgamento, com opções de tratamento e parcelamento",
    differentiators: ["Escaneamento 3D sem moldes", "Plano de tratamento por etapas", "Atendimento com sedação consciente"],
    tone: "Acolhedor, clínico e direto",
    contact: { whatsapp: "5511999990104", address: "Av. das Palmeiras, 500 — Sala 12" },
  },
  agency: {
    brandName: "Ateliê Pulso",
    product: "Agência de marca e performance para negócios de serviço",
    offer: "Diagnóstico de marca e mídia em duas semanas",
    audience: "Donos de negócios de serviço com faturamento acima de R$ 50 mil/mês",
    valueProposition: "Marca com ponto de vista e mídia que sustenta crescimento",
    differentiators: ["Squad enxuta de estrategistas e designers", "Estudos de marca antes de qualquer anúncio", "Relatórios ligados a receita"],
    tone: "Neo-editorial, ousado e conceitual",
    contact: { email: "ola@ateliopulso.example", whatsapp: "5511999990105" },
    content: {
      work: [{ name: "Ciclo", sector: "Logística", summary: "Identidade e site para uma operação de entregas urbanas.", result: "Novo posicionamento e funil de propostas" }],
    },
  },
  "digital-product": {
    brandName: "Caderno de Bolso",
    product: "Curso online de escrita criativa para profissionais de marketing",
    offer: "Acesso vitalício com 8 módulos, exercícios e encontros ao vivo",
    audience: "Redatores, social medias e founders que escrevem para vender",
    valueProposition: "Escreva textos claros e memoráveis em menos tempo",
    differentiators: ["Método de 4 perguntas antes de escrever", "Banco de 60 exercícios práticos", "Encontros de revisão ao vivo"],
    tone: "Literário, próximo e prático",
    contact: { email: "contato@cadernodebolso.example" },
  },
  "three-d": {
    brandName: "Aria Audio",
    product: "Alto-falante de mesa com tecido acústico e corpo em alumínio usinado",
    offer: "Reserva com lote numerado e garantia estendida de 3 anos",
    audience: "Entusiastas de áudio e design de interiores",
    valueProposition: "Som de sala em um objeto que você quer deixar à vista",
    differentiators: ["Alumínio usinado em bloco único", "Tecido acústico em duas tramas", "Ajuste de sala por equalizador dedicado"],
    tone: "Industrial, premium e objetivo",
    contact: { email: "reservas@ariaaudio.example", whatsapp: "5511999990107" },
  },
};

function build(archetype: Exclude<Archetype, "custom">): LandingDocument {
  return createLandingDocument({
    companyId: "company-1",
    archetype,
    name: undefined,
    prompt: String(BRIEFS[archetype].valueProposition),
    brief: BRIEFS[archetype],
  });
}

describe("Landing Page Engine — 7 archetypes are genuinely distinct", () => {
  const docs = Object.fromEntries((Object.keys(BRIEFS) as Array<Exclude<Archetype, "custom">>).map((arch) => [arch, build(arch)])) as Record<Exclude<Archetype, "custom">, LandingDocument>;

  it("builds valid, safe documents for every archetype", () => {
    for (const arch of Object.keys(docs) as Array<Exclude<Archetype, "custom">>) {
      const doc = docs[arch];
      expect(doc.schema).toBe(LANDING_SCHEMA);
      expect(doc.archetype).toBe(arch);
      expect(doc.sections.length).toBeGreaterThanOrEqual(6);
      expect(doc.sections[0]!.type).toBe("hero");
      expect(doc.forms.length).toBeGreaterThanOrEqual(1);
      expect(doc.assets.some((a) => a.role === "logo")).toBe(true);
      expect(doc.assets.length).toBeGreaterThanOrEqual(2);
      expect(doc.strategy.objections.length).toBeGreaterThanOrEqual(1);
      expect(doc.strategy.conversion.primaryAction.length).toBeGreaterThan(2);
      expect(doc.sourceHash).toMatch(/^[a-f0-9]{64}$/);
      expect(scanLandingSecurity(doc).ok).toBe(true);
      assertLandingSecurity(doc);
    }
  });

  it("produces unique art direction, layout sequence, palette, CTA and asset plan per archetype", () => {
    const names = new Set<string>();
    const sequences = new Set<string>();
    const palettes = new Set<string>();
    const ctas = new Set<string>();
    const formModes = new Set<string>();
    const assetPlans = new Set<string>();
    for (const arch of Object.keys(docs) as Array<Exclude<Archetype, "custom">>) {
      const doc = docs[arch];
      names.add(doc.artDirection.name);
      sequences.add(doc.sections.map((s) => `${s.type}:${s.variant}`).join(">"));
      palettes.add(JSON.stringify(doc.theme.palette));
      ctas.add(doc.strategy.conversion.primaryAction);
      formModes.add(doc.forms.map((f) => f.mode).join(","));
      assetPlans.add(doc.assets.map((a) => a.path).join("|"));
    }
    expect(names.size).toBe(7);
    expect(sequences.size).toBe(7);
    expect(palettes.size).toBe(7);
    expect(ctas.size).toBe(7);
    expect(assetPlans.size).toBe(7);
    expect(formModes.size).toBeGreaterThanOrEqual(4);
  });

  it("builds all forms with consent, privacy text and honeypot-compatible fields, never inventing proof", () => {
    for (const doc of Object.values(docs)) {
      const json = JSON.stringify(doc);
      expect(json).not.toMatch(/Lorem ipsum/i);
      expect(json).not.toMatch(/5 estrelas|97% de|10\.000 clientes/i);
      for (const form of doc.forms) {
        expect(form.consentLabel.length).toBeGreaterThan(10);
        expect(form.privacyText.length).toBeGreaterThan(20);
        expect(form.steps.length).toBeGreaterThanOrEqual(1);
        expect(form.steps[0]!.fields.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("generates complete asset plans (logo + archetype art) with safe SVG", () => {
    for (const arch of Object.keys(docs) as Array<Exclude<Archetype, "custom">>) {
      const doc = docs[arch];
      const plans = buildLandingAssetPlans({
        archetype: arch, brandName: doc.brandName, product: doc.strategy.product, headline: doc.strategy.valueProposition,
        palette: doc.theme.palette, fonts: doc.theme.fonts, content: {}, material: "alumínio",
      });
      expect(plans.length).toBe(doc.assets.length);
      expect(plans[0]!.role).toBe("logo");
      for (const plan of plans) {
        expect(plan.svg).toContain("<svg");
        expect(plan.svg).not.toMatch(/<script|javascript:|https?:\/\/(?!www\.w3\.org)/i);
        expect(plan.width).toBeGreaterThan(100);
      }
    }
  });
});

describe("Landing renderer — semantic, safe, self-contained", () => {
  const doc = createLandingDocument({
    companyId: "company-1", archetype: "lead-capture", prompt: "Agendar avaliação", brief: BRIEFS["lead-capture"],
  });

  it("renders semantic HTML with local fonts, JSON-LD, forms and CSP-safe JS", () => {
    const rendered = renderLandingSite(doc, { preview: false, assetsDataMode: "placeholder" });
    expect(rendered.html).toContain("<!doctype html>");
    expect((rendered.html.match(/<h1\b/gi) ?? []).length).toBe(1);
    expect(rendered.html).toContain('name="description"');
    expect(rendered.html).toContain("application/ld+json");
    expect(rendered.html).toContain('name="viewport"');
    expect(rendered.html).toContain("_gotcha");
    expect(rendered.html).toContain('name="consent"');
    expect(rendered.html).toContain("/*__SQUADIA_LANDING_ASSETS_JSON__*/{}");
    expect(rendered.html).not.toMatch(/<script[^>]+src=["']https?:/i);
    expect(rendered.html).not.toMatch(/<link[^>]+href=["']https?:/i);
    expect(rendered.css).toContain("prefers-reduced-motion");
    expect(rendered.css).toContain("@font-face");
    expect(rendered.js).not.toMatch(/\beval\s*\(|new Function|innerHTML|document\.write/);
    expect(rendered.js).toContain("utm_source");
    expect(rendered.js).toContain("consent");
    expect(rendered.js).not.toMatch(/__TAURI__|require\(/);
    expect(landingUsedFontFiles(doc).length).toBeGreaterThan(0);
  });

  it("renders preview mode flag without connecting to network", () => {
    const preview = renderLandingSite(doc, { preview: true, assetsDataMode: "placeholder" });
    expect(preview.html).toContain("window.__SQUADIA_LANDING_PREVIEW__ = true");
    expect(preview.js).toContain("CONFIG.preview");
  });

  it("renders a 3D stage only for the three-d archetype and includes the local runtime tag", () => {
    const doc3d = build("three-d");
    doc3d.scene3d = {
      schema: "squadia.3d.scene.v1",
      objects: [{ id: "body", type: "cylinder", materialId: "productBody" }],
      materials: { productBody: { id: "productBody", type: "standard", color: "#3c4048", metalness: 0.5, roughness: 0.4 } },
      camera: { fov: 32, position: [5, 3, 7], target: [0, 1.5, 0] },
      lights: [],
      environment: {},
    } as never;
    const rendered = renderLandingSite(doc3d, { preview: false, assetsDataMode: "placeholder" });
    expect(rendered.html).toContain("assets/vendor/three/squadia-three-runtime.min.js");
    expect(rendered.html).toContain("data-landing-three");
    expect(rendered.html).toContain('id="lp-3d-stage"');
    expect(landingUsedFontFiles(doc3d).length).toBeGreaterThan(0);
    const inline = renderLandingSite(doc3d, { preview: false, inlineCss: true, inlineJs: true, inlineThreeRuntime: true, threeRuntimeCode: "window.SquadiaThree={};", assetsDataMode: "actual", assetsDataJson: "{}" });
    expect(inline.html).toContain("window.SquadiaThree={};");
    expect(inline.html).not.toContain('src="assets/vendor/three/squadia-three-runtime.min.js"');
  });

  it("builds React and Astro source projects with static public files and safe HTML injection", () => {
    const rendered = renderLandingSite(doc, { preview: false, assetsDataMode: "placeholder" });
    const bodyHtml = rendered.html.replace(/<script\b[^>]*\bsrc=[^>]*>\s*<\/script>/gi, "");
    const react = buildLandingReactProjectFiles({ doc, rendered, bodyHtml, needsThree: false });
    expect(Object.keys(react)).toEqual(expect.arrayContaining(["package.json", "index.html", "src/App.tsx", "src/main.tsx", "vite.config.ts"]));
    expect(react["package.json"]).toContain('"vite"');
    expect(react["src/App.tsx"]).toContain("dangerouslySetInnerHTML");
    expect(react["src/landingRuntime.ts"]).toContain("/app.js");
    const astro = buildLandingAstroProjectFiles({ doc, rendered, bodyHtml, needsThree: false });
    expect(Object.keys(astro)).toEqual(expect.arrayContaining(["package.json", "src/pages/index.astro", "astro.config.mjs"]));
    expect(astro["src/pages/index.astro"]).toContain("set:html");
    expect(astro["src/pages/index.astro"]).toContain("Fragment");
  });
});

describe("Landing edits — incremental editing, instruction parsing and versions", () => {
  const doc = build("saas");

  it("updates only the targeted hero headline and preserves other sections", () => {
    const hero = doc.sections.find((s) => s.type === "hero")!;
    const result = applyLandingEdits(doc, [{ type: "update_section", sectionId: hero.id, patch: { props: { headline: "Agenda cheia sem planilhas" } } }]);
    expect(result.doc.sections.find((s) => s.type === "hero")!.props.headline).toBe("Agenda cheia sem planilhas");
    expect(result.preserved.themeUnchanged).toBe(true);
    expect(result.preserved.formsUnchanged).toBe(true);
    expect(result.preserved.integrationsUnchanged).toBe(true);
    expect(result.changed[0]!.type).toBe("update_section");
    expect(hashLandingDocument(result.doc)).not.toBe(hashLandingDocument(doc));
  });

  it("changes theme, CTA, SEO, integrations, forms, reorders/removes/adds sections", () => {
    const orderBefore = doc.sections.map((s) => s.id);
    const second = doc.sections[1]!;
    const result = applyLandingEdits(doc, [
      { type: "set_theme", palette: { primary: "#123456", accent: "#F0A020" }, fonts: { heading: "Bebas Neue" }, dark: true },
      { type: "set_cta", text: "Começar teste grátis" },
      { type: "set_seo", seo: { title: "FluxoGestor — gestão para fisioterapia", description: "Agenda, prontuário e faturamento para clínicas de fisioterapia." } },
      { type: "set_integrations", integrations: { webhookUrl: "https://hooks.example.com/leads" } },
      { type: "set_form", formId: doc.forms[0]!.id, patch: { submitLabel: "Quero testar" } },
      { type: "move_section", sectionId: second.id, direction: "down" },
      { type: "remove_section", sectionId: doc.sections[doc.sections.length - 1]!.id },
      { type: "add_section", section: { type: "faq", label: "Perguntas finais", props: { title: "Ainda com dúvidas?", items: [{ question: "Posso cancelar?", answer: "Sim, a qualquer momento." }] } } },
    ]);
    expect(result.doc.theme.palette.primary).toBe("#123456");
    expect(result.doc.theme.fonts.heading).toBe("Bebas Neue");
    expect(result.doc.theme.dark).toBe(true);
    expect(result.doc.strategy.conversion.primaryAction).toBe("Começar teste grátis");
    expect(result.doc.seo.title).toBe("FluxoGestor — gestão para fisioterapia");
    expect(result.doc.integrations.webhookUrl).toBe("https://hooks.example.com/leads");
    expect(result.doc.forms[0]!.submitLabel).toBe("Quero testar");
    expect(result.doc.sections.map((s) => s.id)).not.toEqual(orderBefore);
    expect(result.doc.sections.some((s) => s.id === second.id)).toBe(true);
    expect(result.doc.sections[result.doc.sections.length - 1]!.type).toBe("faq");
    expect(result.warnings.length).toBe(0);
  });

  it("parses natural-language instructions into incremental operations", () => {
    const ops = parseLandingInstruction('Troque o título para "Gestão sem retrabalho" e o botão para "Agendar demonstração" · cor primária #0B6B55 · remova a seção perguntas', doc);
    expect(ops.some((op) => op.type === "update_section")).toBe(true);
    expect(ops.some((op) => op.type === "set_cta" && op.text === "Agendar demonstração")).toBe(true);
    expect(ops.some((op) => op.type === "set_theme")).toBe(true);
    const faq = doc.sections.find((s) => s.type === "faq");
    expect(faq).toBeTruthy();
    expect(ops.some((op) => op.type === "remove_section" && op.sectionId === faq!.id)).toBe(true);
  });

  it("rejects dangerous content via the security scanner", () => {
    expect(() => normalizeLandingDocument({ ...doc, sections: doc.sections.map((s, i) => i === 1 ? { ...s, props: { ...s.props, description: '<script>alert(1)</script>' } } : s) }, doc)).toThrow();
    const unsafe = JSON.parse(JSON.stringify(doc)) as LandingDocument;
    unsafe.sections = unsafe.sections.map((s, i) => i === 1 ? { ...s, props: { ...s.props, description: '<script>alert(1)</script>' } } : s);
    const scan = scanLandingSecurity(unsafe);
    expect(scan.ok).toBe(false);
    expect(scan.findings.some((f) => f.code === "script_tag")).toBe(true);
    expect(() => assertLandingSecurity(unsafe)).toThrow();
    const jsUrl = JSON.parse(JSON.stringify(doc)) as LandingDocument;
    jsUrl.integrations = { ...jsUrl.integrations, checkoutUrl: "javascript:alert(1)" };
    const scan2 = scanLandingSecurity(jsUrl);
    expect(scan2.ok).toBe(false);
    expect(scan2.findings.some((f) => f.code === "javascript_url" || f.code === "invalid_integration_url")).toBe(true);
  });
});

describe("Landing A/B testing and reference analysis", () => {
  it("declares a winner only with sufficient real data", () => {
    const noData = evaluateAbTest([{ variant: "a", visitors: 5, conversions: 0 }]);
    expect(noData.winner).toBeNull();
    const insufficient = evaluateAbTest([{ variant: "a", visitors: 10, conversions: 1 }, { variant: "b", visitors: 10, conversions: 4 }]);
    expect(insufficient.significant).toBe(false);
    expect(insufficient.winner).toBeNull();
    const significant = evaluateAbTest([{ variant: "a", visitors: 200, conversions: 10 }, { variant: "b", visitors: 200, conversions: 34 }]);
    expect(significant.significant).toBe(true);
    expect(significant.winner).toBe("b");
    expect(Number(significant.confidence)).toBeGreaterThan(99);
    const tie = evaluateAbTest([{ variant: "a", visitors: 100, conversions: 10 }, { variant: "b", visitors: 100, conversions: 10 }]);
    expect(tie.significant).toBe(false);
  });

  it("analyzes references into principles and originality policy without copying", () => {
    const analysis = buildLandingReferenceAnalysis({
      name: "Referência editorial", platform: "awwwards",
      traits: { sections: ["hero", "manifesto", "work", "contact"], motion: ["scroll reveal"], layoutPatterns: ["asymmetric grid"], palette: ["#111111", "#E5FF00"], typography: "Display condensada + sans neutra", description: "Ritmo editorial com contraste forte" },
      imageStats: { width: 1440, height: 2200, palette: ["#101010", "#F2F2F2"], brightness: 42.5, saturation: 12.3, contrast: 55.1 },
    });
    expect(analysis.schema).toBe("squadia.landing.reference.v1");
    expect(analysis.learnFrom.length).toBeGreaterThan(2);
    expect(analysis.doNotCopy.some((line) => /copiar/i.test(line))).toBe(true);
    expect(analysis.originalityPolicy).toMatch(/nunca copiar/i);
    expect(analysis.observed.palette).toContain("#111111");
    expect(analysis.recommendedArtDirection.imagery).toMatch(/originais/i);
  });
});

describe("Landing static audit and optimizer", () => {
  it("audits static output and computes weighted scores", () => {
    const doc = build("restaurant");
    const rendered = renderLandingSite(doc, { preview: false, assetsDataMode: "placeholder" });
    const audit = auditLandingStatic(doc, { html: rendered.html, css: rendered.css, js: rendered.js });
    expect(audit.checks.length).toBeGreaterThan(25);
    expect(audit.scores.overall).toBeGreaterThan(60);
    expect(audit.scores.security).toBeGreaterThanOrEqual(80);
    expect(audit.checks.some((c) => c.category === "seo")).toBe(true);
    expect(audit.checks.some((c) => c.category === "antiSlop")).toBe(true);
    expect(audit.scores.seo).toBeGreaterThanOrEqual(70);
    expect(audit.criticalFailures.length).toBe(0);
  });

  it("optimizes generic CTAs, SEO, forms and contrast deterministically", () => {
    const doc = build("saas");
    doc.seo.title = "Curto";
    doc.seo.description = "curta";
    doc.theme.palette.ink = "#EEEEEE";
    doc.theme.palette.background = "#FFFFFF";
    const hero = doc.sections.find((s) => s.type === "hero")!;
    hero.props.primaryCta = "Saiba mais";
    const forms = doc.forms.map((f) => ({ ...f, submitLabel: "Enviar" }));
    const rendered = renderLandingSite(doc, { preview: false, assetsDataMode: "placeholder" });
    const audit = auditLandingStatic(doc, { html: rendered.html, css: rendered.css, js: rendered.js });
    const optimized = optimizeLandingDocument(doc, { checks: audit.checks });
    expect(optimized.applied.length).toBeGreaterThan(0);
    expect(optimized.doc.seo.title.length).toBeGreaterThanOrEqual(25);
    expect(optimized.doc.seo.description.length).toBeGreaterThanOrEqual(80);
    expect(optimized.doc.theme.palette.ink).not.toBe("#EEEEEE");
    expect(contrastRatio(optimized.doc.theme.palette.ink, optimized.doc.theme.palette.background)).toBeGreaterThanOrEqual(7);
    expect(optimized.doc.sections.find((s) => s.type === "hero")!.props.primaryCta).not.toBe("Saiba mais");
    expect(optimized.doc.forms[0]!.submitLabel).not.toBe("Enviar");
  });

  it("verifies WCAG contrast math and token fixing", () => {
    expect(parseCssColor("#000000")?.r).toBe(0);
    expect(parseCssColor("rgb(255,255,255)")?.g).toBe(255);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeLessThan(4.5);
    const fixed = ensureContrast("#777777", "#FFFFFF", 4.5);
    expect(contrastRatio(fixed, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Landing document exports and summaries", () => {
  it("exports canonical JSON and a useful summary", () => {
    const doc = build("three-d");
    const exported = landingExportJson(doc);
    expect(exported.schema).toBe(LANDING_SCHEMA);
    expect(exported.document).toBeTruthy();
    const summary = summarizeLandingDocument(doc);
    expect(summary.sectionCount).toBe(doc.sections.length);
    expect(Array.isArray(summary.sections)).toBe(true);
    expect(summary.archetype).toBe("three-d");
    expect(JSON.stringify(summary).length).toBeLessThan(40_000);
  });
});

describe("Landing campaign routing", () => {
  it("uses the local receiver before per-form webhooks, and checks actual external destinations", () => {
    const doc = build("lead-capture");
    doc.integrations = {};
    for (const form of doc.forms) {
      delete form.webhookUrl;
      delete form.whatsappNumber;
    }
    expect(missingLandingDestinations(doc)).toContain(doc.forms[0]!.id);
    doc.forms[0]!.webhookUrl = "https://hooks.example.org/form";
    expect(missingLandingDestinations(doc)).toEqual([]);
    const local = renderLandingSite(doc, { leadEndpoint: "/local/leads", publicSiteId: "test" });
    expect(local.html).toContain("/local/leads");
    expect(local.html).not.toContain("hooks.example.org");
    expect(renderLandingSite(doc).html).toContain("hooks.example.org");
  });

  it("varies the same restaurant by objective without publishing sample offers", () => {
    const pages = ["reservas", "delivery", "eventos privados"].map((objective) =>
      createLandingDocument({ companyId: "company-1", archetype: "restaurant", prompt: "Restaurante",
        brief: { brandName: "A Mesa", objective } }));
    expect(new Set(pages.map((doc) => doc.sections.map((s) => s.id).join())).size).toBe(3);
    expect(pages.map((doc) => doc.forms[0]!.mode)).toEqual(["booking", "order", "contact"]);
    for (const page of pages) {
      expect(page.assets.find((a) => a.role === "hero")?.path).toBe(page.sections[0]!.props.imagePath);
      expect(renderLandingSite(page).html).not.toMatch(/Casa Brasa|Rua das Oliveiras|Pizza da serra/);
    }
  });

  it("accepts an explicit section order without other overrides", () => {
    const doc = createLandingDocument({ companyId: "company-1", archetype: "restaurant",
      brief: { objective: "reservas", sectionOrder: ["hero", "pedido", "pedido"] } });
    expect(doc.sections[1]!.id).toBe("pedido");
    expect(doc.sections.filter((s) => s.id === "pedido").length).toBe(1);
  });
});
