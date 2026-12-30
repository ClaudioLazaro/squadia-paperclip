import { createHash } from "node:crypto";
import { CreativeError } from "./errors.js";
import { normalizeHexColor } from "./svg.js";
import type { BrandKit, JsonObject } from "./types.js";

// ---------------------------------------------------------------------------
// Landing Page Intelligence & Website Builder — document model
// ---------------------------------------------------------------------------

export const LANDING_SCHEMA = "squadia.landing.v1";
export const LANDING_PROJECT_SCHEMA = "squadia.landing.project.v1";
export const LANDING_AUDIT_SCHEMA = "squadia.landing.audit.v1";
export const LANDING_REFERENCE_SCHEMA = "squadia.landing.reference.v1";
export const LANDING_AB_SCHEMA = "squadia.landing.ab.v1";
export const LANDING_EXPORT_SCHEMA = "squadia.landing.export.v1";

export const LANDING_ARCHETYPES = [
  "saas",
  "restaurant",
  "launch",
  "lead-capture",
  "agency",
  "digital-product",
  "three-d",
  "custom",
] as const;
export type LandingArchetype = (typeof LANDING_ARCHETYPES)[number];

export const LANDING_GOALS = ["leads", "sales", "signup", "waitlist", "booking", "download", "contact", "delivery"] as const;
export type LandingGoal = (typeof LANDING_GOALS)[number];

export const LANDING_SECTION_TYPES = [
  "hero",
  "value-strip",
  "marquee",
  "statement",
  "problem",
  "solution",
  "product-demo",
  "features",
  "menu",
  "showcase",
  "visual-break",
  "specs",
  "curriculum",
  "comparison",
  "pricing",
  "calculator",
  "process",
  "who-for",
  "faq",
  "form",
  "cta",
  "contact",
] as const;
export type LandingSectionType = (typeof LANDING_SECTION_TYPES)[number];

export const LANDING_SECURITY_LIMITS = {
  maxSections: 24,
  maxForms: 4,
  maxFieldsPerForm: 24,
  maxSectionsPropsBytes: 480_000,
  maxStringLength: 12_000,
  maxAssets: 48,
  maxAbTests: 8,
  maxTitleLength: 70,
  maxDescriptionLength: 180,
} as const;

export const LANDING_ANTI_SLOP_RULES = [
  "Sem gradientes decorativos indiscriminados: cor sólida e contraste definem a hierarquia; gradiente só quando tem função (luz, profundidade ou marca).",
  "Sem excesso de cards: cada bloco precisa de uma função estratégica (objeção, oferta, prova, processo ou CTA).",
  "Sem border-radius em todos os elementos: cada direção de arte define raio de borda próprio (0 em brutalista/editorial, sutil em produto).",
  "Sem sombras decorativas empilhadas: profundidade apenas em elementos interativos ou sobreposições reais.",
  "Sem ícones decorativos sem propósito: nenhum ícone acompanha título só para preencher espaço.",
  "Sem três colunas repetidas em todas as seções: grids assimétricos, listas editoriais, faixas e blocos full-bleed alternam o ritmo.",
  "Sem clichês genéricos: proibido 'solução inovadora', 'levar ao próximo nível', 'transformar seu negócio', 'experiência única', 'líder de mercado', 'resultados garantidos'.",
  "Sem seções sem função: toda seção declara propósito e KPI na arquitetura de informação.",
  "Sem animações desnecessárias: movimento respeita prefers-reduced-motion e existe para orientar leitura ou interação.",
  "Sem imagens desconectadas da proposta: todo ativo tem papel (produto, lugar, textura, demonstração) e texto alternativo.",
  "Sem aparência de dashboard em página comercial: gráficos e métricas só existem quando são a própria oferta demonstrável.",
  "Nunca inventar depoimentos, clientes, certificações, prêmios, resultados ou indicadores: provas só entram quando fornecidas explicitamente pelo cliente.",
  "Nenhum design system visual único: cada cliente recebe direção de arte própria de acordo com marca, segmento e estratégia.",
] as const;

export const LANDING_SLOP_PHRASES = [
  "solução inovadora",
  "solução completa",
  "transforme seu negócio",
  "transformar seu negócio",
  "leve para o próximo nível",
  "levar para o próximo nível",
  "desbloqueie todo o potencial",
  "experiência única e inesquecível",
  "no mundo atual",
  "cada vez mais competitivo",
  "líder de mercado",
  "resultados garantidos",
  "sinergia",
  "disruptivo",
  "revolucionário",
  "eleve sua empresa",
  "um novo patamar",
  "atendimento personalizado e de qualidade",
  "sua satisfação é nossa prioridade",
  "lorem ipsum",
  "placeholder",
  "toque aqui",
  "clique aqui",
] as const;

export const LANDING_PLACEHOLDER_PATTERNS = [
  /\blorem ipsum\b/i,
  /\bTODO\b/,
  /\bTBD\b/,
  /\{\{[^}]+\}\}/,
  /\{\{[^}]+\}\}/,
  /\[inserir[^\]]*\]/i,
  /\[placeholder[^\]]*\]/i,
  /exemplo@exemplo\.com/i,
  /seuemail@/i,
];

export interface LandingPalette {
  background: string;
  surface: string;
  surfaceAlt: string;
  ink: string;
  muted: string;
  primary: string;
  accent: string;
  border: string;
  onPrimary?: string;
}

export interface LandingFonts {
  display: string;
  heading: string;
  body: string;
  accent?: string;
}

export interface LandingRadii {
  card: number;
  button: number;
  input: number;
  image: number;
}

export interface LandingTheme {
  palette: LandingPalette;
  fonts: LandingFonts;
  radii: LandingRadii;
  maxWidth: number;
  density: "airy" | "balanced" | "compact";
  motion: "none" | "subtle" | "expressive";
  dark: boolean;
  texture?: "none" | "grain" | "grid" | "paper" | "noise";
}

export interface LandingSection {
  id: string;
  type: string;
  variant: string;
  label: string;
  purpose: string;
  anchor?: string;
  enabled?: boolean;
  props: JsonObject;
}

export interface LandingJourneyStage {
  stage: string;
  message: string;
  action: string;
}

export interface LandingStrategy {
  objective: string;
  campaign: string;
  channel: string;
  audience: string;
  persona: string;
  product: string;
  valueProposition: string;
  positioning: string;
  differentiators: string[];
  objections: Array<{ objection: string; answer: string }>;
  journey: LandingJourneyStage[];
  narrative: Array<{ act: string; title: string; message: string; emotion: string }>;
  informationArchitecture: Array<{ sectionId: string; sectionType: string; purpose: string; kpi: string }>;
  conversion: {
    primaryAction: string;
    secondaryAction: string;
    frictionReducers: string[];
    riskReversal: string;
    urgencyPolicy: string;
  };
  croPrinciples: string[];
  seoKeywords: string[];
  assumptions: string[];
  references: string[];
}

export interface LandingArtDirection {
  id: string;
  name: string;
  mood: string;
  layout: string;
  typography: string;
  motion: string;
  imagery: string;
  density: string;
  avoid: string[];
  antiSlop: string[];
  referencePlatforms: string[];
  originality: string;
}

export interface LandingAssetRef {
  path: string;
  assetId?: string;
  filename: string;
  contentType: string;
  role: string;
  alt: string;
  width?: number;
  height?: number;
  sha256?: string;
  generated?: boolean;
}

export interface LandingField {
  name: string;
  label: string;
  type: "text" | "email" | "tel" | "textarea" | "select" | "radio" | "checkbox" | "hidden";
  required?: boolean;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  autocomplete?: string;
  maxLength?: number;
  help?: string;
}

export interface LandingFormStep {
  id: string;
  title?: string;
  description?: string;
  fields: LandingField[];
}

export interface LandingForm {
  id: string;
  name: string;
  mode: "lead" | "waitlist" | "booking" | "contact" | "order";
  title?: string;
  description?: string;
  steps: LandingFormStep[];
  submitLabel: string;
  backLabel?: string;
  successTitle: string;
  successMessage: string;
  consentLabel: string;
  privacyText: string;
  privacyUrl?: string;
  whatsappNumber?: string;
  whatsappMessage?: string;
  redirectUrl?: string;
  webhookUrl?: string;
  assignSdr?: boolean;
  source?: string;
}

export interface LandingIntegrations {
  whatsappNumber?: string;
  whatsappMessage?: string;
  checkoutUrl?: string;
  leadEndpoint?: string;
  eventsEndpoint?: string;
  webhookUrl?: string;
  crmWebhookUrl?: string;
  cdpWebhookUrl?: string;
  analyticsWebhookUrl?: string;
  ga4MeasurementId?: string;
  metaPixelId?: string;
  defaultWhatsappMessage?: string;
}

export interface LandingAbVariant {
  id: string;
  name: string;
  weight: number;
  changes: Array<{ op: Record<string, unknown> }>;
}

export interface LandingAbTest {
  id: string;
  name: string;
  hypothesis: string;
  metric: string;
  status: "draft" | "running" | "completed";
  variants: LandingAbVariant[];
  results?: Array<{ variant: string; visitors: number; conversions: number }>;
  evaluation?: JsonObject | null;
  createdAt: string;
  updatedAt: string;
}

export interface LandingSeo {
  title: string;
  description: string;
  keywords: string[];
  canonical?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImagePath?: string;
  twitterCard: "summary" | "summary_large_image";
  robots: string;
  locale: string;
}

export interface LandingSettings {
  stickyCta: boolean;
  showSkipLink: boolean;
  animations: boolean;
  parallax: boolean;
  cookieConsent: boolean;
  showPreviewBadge?: boolean;
}

export interface LandingDocument {
  schema: typeof LANDING_SCHEMA;
  name: string;
  archetype: LandingArchetype;
  language: string;
  brandName: string;
  brandTone: string;
  theme: LandingTheme;
  artDirection: LandingArtDirection;
  strategy: LandingStrategy;
  sections: LandingSection[];
  forms: LandingForm[];
  integrations: LandingIntegrations;
  abTests: LandingAbTest[];
  seo: LandingSeo;
  assets: LandingAssetRef[];
  settings: LandingSettings;
  scene3d?: JsonObject | null;
  contact?: JsonObject;
  sourceHash?: string;
  createdAt: string;
  updatedAt: string;
}

export const LANDING_ARCHEYPE_DEFAULTS: Record<Exclude<LandingArchetype, "custom">, {
  label: string;
  artDirection: Omit<LandingArtDirection, "avoid" | "antiSlop">;
  theme: LandingTheme;
  defaultBrand: string;
  defaultGoal: LandingGoal;
  fonts: LandingFonts;
}> = {
  saas: {
    label: "SaaS / Software",
    defaultBrand: "NuvemFlow",
    defaultGoal: "signup",
    artDirection: {
      id: "swiss-product-grid",
      name: "Swiss Product Grid",
      mood: "Preciso, calmo, operacional, confiante",
      layout: "Grid suíço assimétrico com demonstração real do produto em HTML/CSS; listas editoriais e tabelas comparativas",
      typography: "Inter ExtraBold para títulos com tracking apertado, Inter Regular para leitura e rótulos monoespaçados em caixa alta",
      motion: "Microinterações funcionais, abas de produto, revelação suave por scroll",
      imagery: "Mock de interface construído em HTML/CSS + ilustração vetorial de fluxo; sem fotos de banco de imagens",
      density: "balanced",
      referencePlatforms: ["Land-book", "Framer", "Awwwards"],
      originality: "Composição original em grid suíço; nenhuma referência é copiada",
    },
    fonts: { display: "Inter", heading: "Inter", body: "Inter" },
    theme: {
      palette: {
        background: "#F2F4EF", surface: "#FFFFFF", surfaceAlt: "#E6ECE4", ink: "#0E1B16",
        muted: "#52635B", primary: "#0F5C46", accent: "#D8FF5F", border: "#D2DBD3", onPrimary: "#FFFFFF",
      },
      fonts: { display: "Inter", heading: "Inter", body: "Inter" },
      radii: { card: 6, button: 4, input: 6, image: 10 },
      maxWidth: 1240, density: "balanced", motion: "subtle", dark: false, texture: "grid",
    },
  },
  restaurant: {
    label: "Restaurante / Delivery",
    defaultBrand: "Casa Brasa",
    defaultGoal: "delivery",
    artDirection: {
      id: "editorial-fire-paper",
      name: "Editorial Fire & Paper",
      mood: "Quente, artesanal, noturno, sensorial",
      layout: "Capa editorial full-bleed, tipografia serifada gigante, lista de menu em colunas editoriais e faixas de texto em contraste",
      typography: "DM Serif Display em escalas grandes, Bebas Neue em rótulos e números, Inter para descrições",
      motion: "Revelação por scroll, marquee de ingredientes, filtros de menu por categoria",
      imagery: "Ilustrações editoriais originais de prato, fogo e mesa em paleta terracota/creme/carvão",
      density: "airy",
      referencePlatforms: ["Awwwards", "Land-book"],
      originality: "Poster editorial original; nenhum layout ou imagem de restaurante existente é reproduzido",
    },
    fonts: { display: "DM Serif Display", heading: "DM Serif Display", body: "Inter", accent: "Bebas Neue" },
    theme: {
      palette: {
        background: "#1A120E", surface: "#261A14", surfaceAlt: "#F1E4CE", ink: "#F7EBDD",
        muted: "#BFA78E", primary: "#E8552D", accent: "#F4C267", border: "#3C2A20", onPrimary: "#1A120E",
      },
      fonts: { display: "DM Serif Display", heading: "DM Serif Display", body: "Inter", accent: "Bebas Neue" },
      radii: { card: 2, button: 999, input: 2, image: 0 },
      maxWidth: 1280, density: "airy", motion: "expressive", dark: true, texture: "grain",
    },
  },
  launch: {
    label: "Lançamento de produto",
    defaultBrand: "Aurora One",
    defaultGoal: "waitlist",
    artDirection: {
      id: "cinematic-reveal",
      name: "Cinematic Product Reveal",
      mood: "Noturno, cinematográfico, magnético, de produto físico",
      layout: "Palco full-viewport com produto em destaque, tipografia condensada gigante, specs editoriais e lista de espera",
      typography: "Bebas Neue para manchetes em escala cinematográfica, Inter em caixa alta espaçada para dados e corpo",
      motion: "Revelação em cortina, brilho acompanhando o scroll, entrada do produto com clip-path",
      imagery: "Visual de produto original com luz quente e superfície escura; detalhe macro e silhueta",
      density: "airy",
      referencePlatforms: ["Framer", "Awwwards"],
      originality: "Direção de arte original de lançamento; técnicas de palco e revelação sem copiar marcas ou peças",
    },
    fonts: { display: "Bebas Neue", heading: "Inter", body: "Inter" },
    theme: {
      palette: {
        background: "#0A0B10", surface: "#12141C", surfaceAlt: "#1B1E2A", ink: "#F4F0E8",
        muted: "#9C9AA4", primary: "#E8A45C", accent: "#7DE0C2", border: "#282C3A", onPrimary: "#14100A",
      },
      fonts: { display: "Bebas Neue", heading: "Inter", body: "Inter" },
      radii: { card: 0, button: 2, input: 2, image: 0 },
      maxWidth: 1320, density: "airy", motion: "expressive", dark: true, texture: "none",
    },
  },
  "lead-capture": {
    label: "Captação de leads / Serviços locais",
    defaultBrand: "Clínica Sorriso",
    defaultGoal: "leads",
    artDirection: {
      id: "calm-clinical-editorial",
      name: "Calm Clinical Editorial",
      mood: "Acolhedor, claro, cuidadoso, sem pressão",
      layout: "Split com formulário multi-etapas sempre à vista, seções calmas em fundo creme, listas com respiro e CTA fixo no mobile",
      typography: "DM Serif Display para acolhimento, Inter para clareza e formulários",
      motion: "Transições suaves de etapa, revelação discreta, foco visível e respeito a reduced-motion",
      imagery: "Ilustração editorial original em arcos, linhas botânicas e formas orgânicas; sem banco de imagens genérico",
      density: "airy",
      referencePlatforms: ["Land-book", "Webflow"],
      originality: "Composição editorial própria; sem fotografias ou promessas de resultado não fornecidas",
    },
    fonts: { display: "DM Serif Display", heading: "Inter", body: "Inter" },
    theme: {
      palette: {
        background: "#F7F3EA", surface: "#FFFFFF", surfaceAlt: "#E7F0E9", ink: "#123029",
        muted: "#5B6F66", primary: "#0B6B55", accent: "#D99A4E", border: "#D6DED6", onPrimary: "#FFFFFF",
      },
      fonts: { display: "DM Serif Display", heading: "Inter", body: "Inter" },
      radii: { card: 8, button: 8, input: 8, image: 10 },
      maxWidth: 1220, density: "airy", motion: "subtle", dark: false, texture: "paper",
    },
  },
  agency: {
    label: "Agência de marketing / Estúdio",
    defaultBrand: "Pulso Studio",
    defaultGoal: "contact",
    artDirection: {
      id: "neo-editorial-brutalist",
      name: "Neo-editorial Brutalist",
      mood: "Direto, cultural, ousado, com opinião",
      layout: "Masthead tipográfico gigante, blocos full-bleed, estudos visuais assimétricos, serviços em índice numerado e faixa de contato",
      typography: "Bebas Neue em escala de cartaz, Inter Bold para contraste e Inter Regular para textos",
      motion: "Marquee, deslocamentos no scroll, hover com inversão de cor",
      imagery: "Estudos visuais originais (pôsteres geométricos/tipográficos) em contraste alto",
      density: "balanced",
      referencePlatforms: ["Awwwards", "Framer"],
      originality: "Estudos autorais declarados como conceitos, sem portfólio ou clientes inventados",
    },
    fonts: { display: "Bebas Neue", heading: "Inter", body: "Inter" },
    theme: {
      palette: {
        background: "#F2F2EC", surface: "#FFFFFF", surfaceAlt: "#111111", ink: "#111111",
        muted: "#55554C", primary: "#111111", accent: "#C6FF00", border: "#111111", onPrimary: "#F2F2EC",
      },
      fonts: { display: "Bebas Neue", heading: "Inter", body: "Inter" },
      radii: { card: 0, button: 0, input: 0, image: 0 },
      maxWidth: 1340, density: "compact", motion: "expressive", dark: false, texture: "none",
    },
  },
  "digital-product": {
    label: "Produto digital / Curso / Ebook",
    defaultBrand: "Método Foco",
    defaultGoal: "sales",
    artDirection: {
      id: "literary-sales-letter",
      name: "Long-form Literary Sales",
      mood: "Editorial, íntimo, reflexivo, de leitura longa",
      layout: "Carta de vendas em coluna editorial com capa de livro, módulos em acordeão, oferta em bloco único e barra fixa de compra",
      typography: "DM Serif Display para narrativa e promessa, Inter para corpo e listas",
      motion: "Progresso de leitura discreto, acordeões acessíveis, revelação em parágrafos",
      imagery: "Capa e páginas do produto originais (mock tipográfico), sem depoimentos ou resultados inventados",
      density: "airy",
      referencePlatforms: ["Land-book", "Webflow"],
      originality: "Layout de carta editorial própria; nenhuma copy de concorrente é reproduzida",
    },
    fonts: { display: "DM Serif Display", heading: "DM Serif Display", body: "Inter" },
    theme: {
      palette: {
        background: "#F5EFE3", surface: "#FFFDF8", surfaceAlt: "#E8E1D1", ink: "#1D2A22",
        muted: "#5F685F", primary: "#214E3B", accent: "#B65432", border: "#D8CFBD", onPrimary: "#FFFDF8",
      },
      fonts: { display: "DM Serif Display", heading: "DM Serif Display", body: "Inter" },
      radii: { card: 4, button: 4, input: 4, image: 4 },
      maxWidth: 1180, density: "airy", motion: "subtle", dark: false, texture: "paper",
    },
  },
  "three-d": {
    label: "Produto com experiência 3D interativa",
    defaultBrand: "Lumen One",
    defaultGoal: "waitlist",
    artDirection: {
      id: "industrial-gallery",
      name: "Industrial Gallery",
      mood: "Minimal, tátil, industrial, de galeria",
      layout: "Palco 3D interativo em split assimétrico, tipografia neutra de museu, specs em tabela e formulário de reserva",
      typography: "Inter ExtraBold com tracking apertado e Inter Regular; números tabulares",
      motion: "Interação 3D real por arraste e aproximação; transições sutis no restante da página",
      imagery: "Cena Three.js local interativa (produto giratório com troca de acabamento) + poster de fallback",
      density: "balanced",
      referencePlatforms: ["Awwwards", "Framer"],
      originality: "Experiência 3D original em runtime local Three.js; sem modelos ou cenas de terceiros",
    },
    fonts: { display: "Inter", heading: "Inter", body: "Inter" },
    theme: {
      palette: {
        background: "#0C0D0D", surface: "#151616", surfaceAlt: "#E9E5DC", ink: "#F2EFE8",
        muted: "#9D9A93", primary: "#E1FF52", accent: "#F2EFE8", border: "#2B2C2C", onPrimary: "#0C0D0D",
      },
      fonts: { display: "Inter", heading: "Inter", body: "Inter" },
      radii: { card: 0, button: 999, input: 2, image: 0 },
      maxWidth: 1360, density: "balanced", motion: "subtle", dark: true, texture: "grid",
    },
  },
};

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function firstStr(...values: unknown[]): string {
  for (const value of values) {
    const s = str(value);
    if (s) return s;
  }
  return "";
}

function stringList(value: unknown, max = 24): string[] {
  if (typeof value === "string") {
    return value.split(/\r?\n|;/).map((entry) => entry.trim()).filter(Boolean).slice(0, max);
  }
  return arr(value).map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter(Boolean).slice(0, max);
}

function safeRecord(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    return value.length > LANDING_SECURITY_LIMITS.maxStringLength ? value.slice(0, LANDING_SECURITY_LIMITS.maxStringLength) : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth > 8) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 80).map((entry) => safeRecord(entry, depth + 1)).filter((entry) => entry !== null);
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 160) break;
      if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(key)) continue;
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      const clean = safeRecord(entry, depth + 1);
      if (clean === null || clean === undefined) continue;
      output[key] = clean;
      count += 1;
    }
    return output;
  }
  return null;
}

const SAFE_COLOR = /^#[0-9a-fA-F]{3,8}$/;

function colorOr(value: unknown, fallback: string): string {
  const normalized = normalizeHexColor(value);
  if (normalized && SAFE_COLOR.test(normalized)) return normalized;
  const raw = str(value);
  if (raw && /^rgba?\([\d\s.,%]{5,60}\)$/i.test(raw)) return raw;
  return fallback;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = num(value);
  if (n === undefined) return fallback;
  return Math.max(min, Math.min(max, n));
}

function slug(value: string, fallback = "landing"): string {
  const cleaned = String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned || fallback;
}

function safeAnchor(value: unknown, fallback: string): string {
  const raw = slug(str(value), fallback);
  return raw || fallback;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(value: unknown): string {
  return escapeHtml(value).replace(/\n/g, " ");
}

function externalUrlOrUndefined(value: unknown): string | undefined {
  const raw = str(value);
  if (!raw) return undefined;
  if (/^mailto:[^\s]+$/i.test(raw) || /^tel:[+\d\s()-]{5,30}$/i.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function resolveArchetype(input: Record<string, unknown>): LandingArchetype {
  const raw = firstStr(input.archetype, input.template, input.kind, input.segmentType).toLowerCase();
  const aliases: Record<string, LandingArchetype> = {
    saas: "saas", software: "saas", tech: "saas", tecnologia: "saas",
    restaurant: "restaurant", restaurante: "restaurant", delivery: "restaurant", food: "restaurant",
    launch: "launch", "product-launch": "launch", lancamento: "launch", "lançamento": "launch", produto: "launch",
    "lead-capture": "lead-capture", leads: "lead-capture", clinica: "lead-capture", "clínica": "lead-capture", servico: "lead-capture", serviço: "lead-capture",
    agency: "agency", agencia: "agency", agência: "agency", marketing: "agency", studio: "agency",
    "digital-product": "digital-product", curso: "digital-product", ebook: "digital-product", "produto-digital": "digital-product", mentoria: "digital-product",
    "three-d": "three-d", "3d": "three-d", three: "three-d", threejs: "three-d", interativo: "three-d",
    custom: "custom",
  };
  if (aliases[raw]) return aliases[raw];
  const haystack = [
    raw,
    str(input.prompt),
    str(input.objective),
    str(rec(input.brief).objective),
    str(rec(input.brief).product),
    str(rec(input.brief).segment),
    str(input.name),
  ].join(" ").toLowerCase();
  if (/(restaurante|delivery|pizzaria|lanchonete|menu|caf[eé]|bistr[oô]|cozinha)/.test(haystack)) return "restaurant";
  if (/(lan[cç]amento|waitlist|lista de espera|pr[eé]-venda|novo produto)/.test(haystack)) return "launch";
  if (/(cl[ií]nica|consult[oó]rio|agendamento|odont|est[eé]tica|advocacia|servi[cç]o local|capta[cç][aã]o de leads)/.test(haystack)) return "lead-capture";
  if (/(ag[eê]ncia|est[uú]dio|marketing|branding|publicidade|criativ[oa]s?)/.test(haystack) && !/(saas|software|plataforma)/.test(haystack)) return "agency";
  if (/(curso|ebook|mentoria|infoproduto|produto digital|m[eé]todo|guia|treinamento)/.test(haystack)) return "digital-product";
  if (/(3d|three|interativ|configurador|webgl)/.test(haystack)) return "three-d";
  if (/(saas|software|plataforma|sistema|app|dashboard|erp|crm|api)/.test(haystack)) return "saas";
  return "lead-capture";
}

function brandKitIsConfigured(brand: BrandKit | null | undefined): boolean {
  return Boolean(brand && !brand.id.startsWith("default:") && brand.name && brand.name !== "Sua Marca");
}

export function resolveLandingFonts(input: Partial<LandingFonts> | undefined, fallback: LandingFonts): LandingFonts {
  const allowed = new Set(["Inter", "Poppins", "DM Serif Display", "Bebas Neue"]);
  const clean = (value: unknown, fallbackFamily: string): string => {
    const raw = str(value);
    if (allowed.has(raw)) return raw;
    const lower = raw.toLowerCase();
    if (lower.includes("bebas")) return "Bebas Neue";
    if (lower.includes("serif") || lower === "dm serif display") return "DM Serif Display";
    if (lower.includes("poppins")) return "Poppins";
    if (lower.includes("inter") || lower.includes("sans")) return "Inter";
    return fallbackFamily;
  };
  return {
    display: clean(input?.display, fallback.display),
    heading: clean(input?.heading, fallback.heading),
    body: clean(input?.body, fallback.body),
    ...(fallback.accent || input?.accent ? { accent: clean(input?.accent, fallback.accent ?? fallback.heading) } : {}),
  };
}

export function resolveLandingPalette(base: LandingPalette, overrides: Record<string, unknown> | undefined): LandingPalette {
  const p = overrides ?? {};
  const out: LandingPalette = {
    background: colorOr(p.background, base.background),
    surface: colorOr(p.surface, base.surface),
    surfaceAlt: colorOr(p.surfaceAlt ?? p.surface_alt, base.surfaceAlt),
    ink: colorOr(p.ink ?? p.text, base.ink),
    muted: colorOr(p.muted, base.muted),
    primary: colorOr(p.primary, base.primary),
    accent: colorOr(p.accent, base.accent),
    border: colorOr(p.border, base.border),
  };
  if (p.onPrimary !== undefined || base.onPrimary) out.onPrimary = colorOr(p.onPrimary, base.onPrimary ?? "#FFFFFF");
  return out;
}

// ---------------------------------------------------------------------------
// Brief extraction / strategic intelligence
// ---------------------------------------------------------------------------

interface ExtractedBrief {
  brandName: string;
  product: string;
  offer: string;
  audience: string;
  persona: string;
  valueProposition: string;
  positioning: string;
  objective: string;
  campaign: string;
  channel: string;
  tone: string;
  language: string;
  differentiators: string[];
  objections: Array<{ objection: string; answer: string }>;
  journey: LandingJourneyStage[];
  references: string[];
  assumptions: string[];
  content: Record<string, any>;
  contact: Record<string, unknown>;
  palette: Record<string, unknown>;
  fonts: Partial<LandingFonts>;
  logoAssetId?: string;
  assets: Array<Record<string, unknown>>;
  referenceAssetIds: string[];
  raw: Record<string, unknown>;
}

function normalizeObjections(raw: unknown): Array<{ objection: string; answer: string }> {
  const list = arr(raw);
  if (list.length === 0 && typeof raw === "string") {
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    return lines.map((line) => {
      const [objection, answer] = line.split(/\s*(?:\||—|=>|:)\s*/, 2);
      return { objection: (objection ?? "").trim(), answer: (answer ?? "Esclarecemos isso diretamente na conversa, sem compromisso.").trim() };
    }).filter((entry) => entry.objection).slice(0, 10);
  }
  return list.map((entry) => {
    if (typeof entry === "string") return { objection: entry.trim(), answer: "Esclarecemos isso na avaliação inicial, sem compromisso." };
    const r = rec(entry);
    return {
      objection: firstStr(r.objection, r.title, r.question),
      answer: firstStr(r.answer, r.response, r.solution, r.body),
    };
  }).filter((entry) => entry.objection && entry.answer).slice(0, 12);
}

function extractBrief(input: Record<string, unknown>, archetype: LandingArchetype, brand: BrandKit | null): ExtractedBrief {
  const brief = rec(input.brief);
  const content = rec(brief.content) as Record<string, any>;
  const arche = archetype === "custom" ? "lead-capture" : archetype;
  const defaults = LANDING_ARCHEYPE_DEFAULTS[arche];
  const contentHero = rec(content.hero);
  const contentContact = rec(content.contact);
  const contact = { ...rec(brief.contact), ...contentContact };
  const assumptions: string[] = [];
  const briefName = firstStr(
    brief.brandName, rec(brief.brand).name, input.brandName, input.name,
    brandKitIsConfigured(brand) ? brand!.name : "",
  );
  const brandName = briefName || firstStr(contentHero.brandName, defaults.defaultBrand);
  if (!briefName) assumptions.push(`Nome da marca não informado; usando "${brandName}" como referência inicial para o conceito.`);
  const product = firstStr(
    brief.product, brief.productName, brief.offerName, contentHero.product,
    input.product, input.prompt,
  );
  const offer = firstStr(brief.offer, brief.offerName, brief.mainOffer, content.offerName);
  const audience = firstStr(brief.audience, brief.targetAudience, brief.idealCustomer, contentHero.audience);
  const persona = firstStr(brief.persona, brief.idealCustomer, brief.audience, contentHero.persona);
  const valueProposition = firstStr(
    brief.valueProposition, brief.promise, brief.mainPromise, brief.differential, contentHero.valueProposition,
  );
  const positioning = firstStr(brief.positioning, brief.segment, brief.description);
  const objective = firstStr(input.prompt, brief.objective, contentHero.objective, defaults.label);
  const campaign = firstStr(brief.campaign, brief.campaignName, input.campaignId ? `Campanha ${str(input.campaignId).slice(0, 8)}` : "Campanha principal");
  const channel = firstStr(brief.channel, brief.acquisitionChannel, "tráfego pago e busca orgânica");
  const tone = firstStr(brief.brandTone, brief.toneOfVoice, brief.tone, defaults.artDirection.mood);
  const language = firstStr(brief.language, input.language, "pt-BR").toLowerCase().startsWith("en") ? "en" : str(input.language).toLowerCase().startsWith("es") ? "es" : "pt-BR";
  if (!product) assumptions.push("Produto/serviço não detalhado no briefing; a narrativa usa o segmento e o objetivo para estruturar a oferta.");
  if (!audience) assumptions.push("Público-alvo não informado; a hierarquia fala com o comprador provável do segmento.");
  if (!valueProposition) assumptions.push("Proposta de valor não informada; os diferenciais fornecidos orientam a mensagem principal.");
  const differentiators = stringList(
    brief.differentiators ?? brief.differentials ?? content.differentiators,
    12,
  );
  const objections = normalizeObjections(brief.objections ?? content.objections);
  const journey = arr(brief.journey).map((entry) => {
    const r = rec(entry);
    return { stage: firstStr(r.stage, r.name), message: firstStr(r.message, r.copy), action: firstStr(r.action, r.cta) };
  }).filter((entry) => entry.stage).slice(0, 8);
  const references = [
    ...stringList(brief.references, 8),
    ...arr(brief.referenceUrls).map((v) => str(v)).filter(Boolean).slice(0, 8),
  ];
  const palette = { ...rec(brief.palette), ...rec(input.palette) };
  if (Object.keys(palette).length === 0 && brandKitIsConfigured(brand)) {
    const p = brand!.palette;
    palette.primary = p.primary;
    palette.accent = p.accent;
    palette.background = p.background;
    palette.surface = p.surface;
    palette.ink = p.text;
    palette.muted = p.muted;
    palette.border = (p as unknown as Record<string, unknown>).border ?? p.background;
  }
  const fontsRaw = { ...rec(brief.fonts), ...rec(input.fonts) };
  const fonts: Partial<LandingFonts> = {};
  if (str(fontsRaw.display)) fonts.display = str(fontsRaw.display);
  if (str(fontsRaw.heading)) fonts.heading = str(fontsRaw.heading);
  if (str(fontsRaw.body)) fonts.body = str(fontsRaw.body);
  if (str(fontsRaw.accent)) fonts.accent = str(fontsRaw.accent);
  if (brandKitIsConfigured(brand) && Object.keys(fonts).length === 0) {
    fonts.heading = brand!.fonts.heading;
    fonts.body = brand!.fonts.body;
  }
  const rawAssets = [
    ...arr(brief.assets),
    ...arr(input.assets),
  ].map((entry) => rec(entry)).filter((entry) => str(entry.assetId) || str(entry.id));
  if (str(brief.logoAssetId)) rawAssets.unshift({ assetId: str(brief.logoAssetId), role: "logo" });
  if (str(brief.heroImageAssetId)) rawAssets.unshift({ assetId: str(brief.heroImageAssetId), role: "hero" });
  const referenceAssetIds = [
    ...stringList(brief.referenceAssetIds, 12),
    ...arr(input.referenceAssetIds).map((v) => str(v)).filter(Boolean),
  ];
  return {
    brandName,
    product,
    offer,
    audience,
    persona,
    valueProposition,
    positioning,
    objective,
    campaign,
    channel,
    tone,
    language,
    differentiators,
    objections,
    journey,
    references,
    assumptions,
    content,
    contact,
    palette,
    fonts,
    logoAssetId: firstStr(brief.logoAssetId, input.logoAssetId) || undefined,
    assets: rawAssets,
    referenceAssetIds,
    raw: { ...brief, ...input },
  };
}

function defaultJourney(archetype: LandingArchetype, primaryAction: string, audience: string): LandingJourneyStage[] {
  const who = audience || "o visitante";
  switch (archetype) {
    case "restaurant":
      return [
        { stage: "Descoberta", message: "Fome + vontade de algo feito com cuidado", action: "Ver o cardápio" },
        { stage: "Escolha", message: "Prato, acompanhamento e bebida sem dúvida", action: "Escolher item" },
        { stage: "Pedido", message: "Mensagem direta no WhatsApp ou retirada", action: primaryAction },
        { stage: "Experiência", message: "Comida quente e recompra no próximo fim de semana", action: "Voltar a pedir" },
      ];
    case "saas":
      return [
        { stage: "Consciência", message: "Operação cresce e o controle vira planilha", action: "Ler o problema" },
        { stage: "Avaliação", message: "Ver o produto funcionando em dados reais de rotina", action: "Explorar demonstração" },
        { stage: "Decisão", message: "Comparar planos e simular retorno", action: primaryAction },
        { stage: "Ativação", message: "Implantar em dias, não em meses", action: "Agendar implantação" },
      ];
    case "launch":
      return [
        { stage: "Curiosidade", message: "Ver o objeto e entender a proposta", action: "Ver o produto" },
        { stage: "Desejo", message: "Reconhecer o detalhe e a utilidade no dia a dia", action: "Explorar especificações" },
        { stage: "Reserva", message: "Entrar na lista fundadores sem pagar agora", action: primaryAction },
        { stage: "Confirmação", message: "Receber condições de lançamento antes do público geral", action: "Acompanhar o lançamento" },
      ];
    case "lead-capture":
      return [
        { stage: "Identificação", message: "Reconhecer o próprio problema sem julgamento", action: "Ver o que trava a decisão" },
        { stage: "Confiança", message: "Entender o processo e o que será avaliado", action: "Conhecer a avaliação" },
        { stage: "Contato", message: "Escolher o melhor canal e horário", action: primaryAction },
        { stage: "Atendimento", message: "Receber orientação sem pressão de venda", action: "Confirmar horário" },
      ];
    case "agency":
      return [
        { stage: "Reconhecimento", message: "Perceber que a marca parece menor do que é", action: "Ver a tese" },
        { stage: "Interesse", message: "Ver como pensamos direção e execução", action: "Explorar estudos" },
        { stage: "Filtro", message: "Entender escopo, ritmo e formato de trabalho", action: "Ver serviços" },
        { stage: "Conversa", message: "Contar o contexto e marcar diagnóstico", action: primaryAction },
      ];
    case "digital-product":
      return [
        { stage: "Identificação", message: "Reconhecer o cansaço de tentar mais uma ferramenta", action: "Ler a carta" },
        { stage: "Crença", message: "Entender o método e por que é diferente do óbvio", action: "Ver os módulos" },
        { stage: "Decisão", message: "Confirmar se é para você e o que recebe", action: primaryAction },
        { stage: "Aplicação", message: "Aplicar em ciclos curtos com acompanhamento", action: "Acessar o material" },
      ];
    case "three-d":
      return [
        { stage: "Impacto", message: "Girar, aproximar e explorar o objeto", action: "Interagir com o 3D" },
        { stage: "Compreensão", message: "Entender material, dimensão e acabamento", action: "Ver especificações" },
        { stage: "Desejo", message: "Escolher o acabamento que combina com o espaço", action: "Trocar acabamento" },
        { stage: "Reserva", message: "Garantir lugar na primeira produção", action: primaryAction },
      ];
    default:
      return [
        { stage: "Atenção", message: "Reconhecer o problema em uma frase", action: "Ler o título" },
        { stage: "Interesse", message: "Ver como a proposta resolve", action: "Explorar seções" },
        { stage: "Ação", message: "Dar o próximo passo com clareza", action: primaryAction },
      ];
  }
}

function buildStrategy(input: {
  archetype: LandingArchetype;
  brief: ExtractedBrief;
  sections: LandingSection[];
  primaryAction: string;
  secondaryAction: string;
  fallbackObjective: LandingGoal;
}): LandingStrategy {
  const { archetype, brief, sections } = input;
  const keywordsBase = [
    brief.brandName,
    brief.product,
    brief.offer,
  ].filter(Boolean).join(" ");
  const seoKeywords = Array.from(new Set([
    ...stringList(brief.raw.seoKeywords ?? rec(brief.raw.seo).keywords, 12),
    ...brief.product.toLowerCase().split(/[,;•|]/).map((s) => s.trim()).filter((s) => s.length > 2 && s.length < 60).slice(0, 4),
    ...brief.differentiators.slice(0, 3).map((d) => d.toLowerCase().slice(0, 50)),
  ])).slice(0, 12);
  if (seoKeywords.length === 0 && keywordsBase) seoKeywords.push(keywordsBase.toLowerCase().slice(0, 60));
  const journey = brief.journey.length > 0 ? brief.journey : defaultJourney(archetype, input.primaryAction, brief.audience);
  const ia = sections.map((section) => ({
    sectionId: section.id,
    sectionType: `${section.type}:${section.variant}`,
    purpose: section.purpose,
    kpi: section.type === "hero" ? "scroll depth e clique no CTA primário"
      : section.type === "form" ? "envios válidos e taxa de conclusão"
        : section.type === "faq" ? "redução de objeção e clique no CTA"
          : section.type === "pricing" ? "clique em plano/oferta"
            : section.type === "menu" ? "cliques em itens e pedidos iniciados"
              : "tempo de leitura e avanço para o próximo bloco",
  }));
  const narrative = sections.slice(0, 6).map((section, index) => ({
    act: ["Abertura", "Tensão", "Virada", "Mecanismo", "Prova de processo", "Decisão"].slice(index, index + 1)[0] || `Ato ${index + 1}`,
    title: section.label,
    message: section.purpose,
    emotion: index === 0 ? "clareza e reconhecimento" : index === sections.length - 1 ? "segurança para agir" : "confiança construída passo a passo",
  }));
  const riskReversal = firstStr(
    brief.raw.guarantee, rec(brief.content.guarantee).text, brief.raw.riskReversal,
    archetype === "restaurant" ? "Se o pedido chegar frio ou errado, refazemos ou devolvemos o valor do item."
      : archetype === "saas" ? "Ambiente de teste e implantação acompanhada para validar antes de expandir."
        : archetype === "lead-capture" ? "Primeira conversa sem compromisso e plano explicado antes de qualquer decisão."
          : archetype === "digital-product" ? "Garantia de 7 dias para acessar o material e pedir reembolso se não fizer sentido."
            : archetype === "launch" ? "Reserva sem cobrança agora; você só confirma quando as condições forem abertas."
              : "Você fala com uma pessoa do time antes de assumir qualquer compromisso.",
  );
  return {
    objective: brief.objective || LANDING_ARCHEYPE_DEFAULTS[(archetype === "custom" ? "lead-capture" : archetype)].label,
    campaign: brief.campaign,
    channel: brief.channel,
    audience: brief.audience || "comprador provável descrito no briefing",
    persona: brief.persona || brief.audience || "persona principal do segmento",
    product: brief.product || "oferta principal",
    valueProposition: brief.valueProposition || brief.differentiators[0] || "uma proposta clara para o problema descrito no briefing",
    positioning: brief.positioning || "",
    differentiators: brief.differentiators.length > 0 ? brief.differentiators : ["Atendimento próximo", "Processo transparente", "Execução consistente"],
    objections: brief.objections.length > 0 ? brief.objections : [
      { objection: "Será que faz sentido para o meu caso?", answer: "Explicamos com clareza o que está incluído e o que não está antes de qualquer decisão." },
      { objection: "Quanto tempo leva?", answer: "O prazo é definido no diagnóstico inicial, com etapas visíveis e sem surpresas." },
    ],
    journey,
    narrative,
    informationArchitecture: ia,
    conversion: {
      primaryAction: input.primaryAction,
      secondaryAction: input.secondaryAction,
      frictionReducers: [
        "CTA repetido nos pontos de decisão com a mesma promessa",
        "Formulário dividido em etapas curtas com validação inline",
        "Explicação do próximo passo depois do envio",
        "Consentimento de privacidade explícito e sem caixas pré-marcadas",
      ],
      riskReversal,
      urgencyPolicy: "Sem escassez ou contagem regressiva inventada; prazos e datas só aparecem quando fornecidos pelo cliente.",
    },
    croPrinciples: [
      "Uma única ação primária por página; ações secundárias nunca competem visualmente.",
      "Objeções respondidas em linguagem concreta, perto do ponto de decisão.",
      "Provas de processo (como funciona) em vez de métricas não fornecidas.",
      "Hierarquia tipográfica com um único H1 e seções com propósito declarado.",
      "Formulário com menor número de campos possível e consentimento explícito.",
    ],
    seoKeywords,
    assumptions: brief.assumptions,
    references: brief.references,
  };
}

// ---------------------------------------------------------------------------
// Blueprint builders (7 distinct page architectures)
// ---------------------------------------------------------------------------

function section(input: {
  id: string;
  type: string;
  variant: string;
  label: string;
  purpose: string;
  anchor?: string;
  props?: Record<string, unknown>;
}): LandingSection {
  return {
    id: input.id,
    type: input.type,
    variant: input.variant,
    label: input.label,
    purpose: input.purpose,
    ...(input.anchor ? { anchor: input.anchor } : {}),
    props: safeRecord(input.props ?? {}) as JsonObject,
  };
}

function pickHeroContent(brief: ExtractedBrief): Record<string, unknown> {
  return rec(brief.content.hero);
}

function pickContact(brief: ExtractedBrief): Record<string, unknown> {
  return brief.contact;
}

function contactWhatsApp(brief: ExtractedBrief): string {
  return firstStr(pickContact(brief).whatsapp, brief.raw.whatsapp, brief.raw.whatsappNumber, brief.raw.phone);
}

function defaultPrimaryCta(archetype: LandingArchetype, brief: ExtractedBrief): string {
  const hero = pickHeroContent(brief);
  const fromHero = firstStr(hero.primaryCta, brief.raw.primaryCta, brief.raw.cta);
  if (fromHero) return fromHero;
  switch (archetype) {
    case "restaurant": return "Pedir no WhatsApp";
    case "saas": return "Agendar demonstração";
    case "launch": return "Entrar na lista de espera";
    case "lead-capture": return "Agendar avaliação";
    case "agency": return "Chamar no WhatsApp";
    case "digital-product": return "Quero acessar o guia";
    case "three-d": return "Reservar o Lumen One";
    default: return "Falar com o time";
  }
}

function defaultSecondaryCta(archetype: LandingArchetype, brief: ExtractedBrief): string {
  const hero = pickHeroContent(brief);
  const fromHero = firstStr(hero.secondaryCta, brief.raw.secondaryCta);
  if (fromHero) return fromHero;
  switch (archetype) {
    case "restaurant": return "Ver cardápio";
    case "saas": return "Ver demonstração";
    case "launch": return "Conhecer o produto";
    case "lead-capture": return "Como funciona";
    case "agency": return "Ver serviços";
    case "digital-product": return "Ver o conteúdo";
    case "three-d": return "Ver especificações";
    default: return "Entender melhor";
  }
}

function contentFaq(brief: ExtractedBrief, fallback: Array<{ question: string; answer: string }>): Array<{ question: string; answer: string }> {
  const custom = arr(brief.content.faq).map((entry) => rec(entry)).map((r) => ({
    question: firstStr(r.question, r.q, r.title),
    answer: firstStr(r.answer, r.a, r.body),
  })).filter((entry) => entry.question && entry.answer);
  if (custom.length > 0) return custom.slice(0, 10);
  if (brief.objections.length > 0) {
    return brief.objections.slice(0, 6).map((entry) => ({ question: entry.objection, answer: entry.answer }));
  }
  return fallback;
}

function buildSaasSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const heroHeadline = firstStr(hero.headline, brief.valueProposition, "Sua operação inteira fora do improviso");
  const heroLead = firstStr(hero.subheadline, brief.product, brief.differentiators.join(". "), "Pedidos, rotas e caixa em uma rotina simples de acompanhar — sem planilhas paralelas.");
  const problem = rec(c.problem);
  const demo = rec(c.demo);
  const features = rec(c.features);
  const calculator = rec(c.calculator);
  const steps = rec(c.steps);
  const pricing = rec(c.pricing);
  const cta = rec(c.cta);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "split-product", label: "Abertura com demonstração do produto", anchor: "inicio",
      purpose: "Explicar em 5 segundos o que o produto organiza e levar à demonstração ou teste",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Operação em tempo real"),
        headline: heroHeadline,
        subheadline: heroLead,
        primaryCta: defaultPrimaryCta("saas", brief),
        primaryHref: firstStr(hero.primaryHref, "#demonstracao"),
        secondaryCta: defaultSecondaryCta("saas", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#produto"),
        points: arr(hero.points).length > 0 ? arr(hero.points) : brief.differentiators.slice(0, 3),
        mock: {
          appName: firstStr(hero.appName, brief.brandName),
          workspace: firstStr(hero.workspace, "Unidade Centro • hoje"),
          kpis: arr(hero.kpis).length > 0 ? arr(hero.kpis) : [
            { label: "Pedidos em preparo", value: "18", note: "3 prontos para rota" },
            { label: "Entregas no prazo", value: "94%", note: "janela de hoje" },
            { label: "Caixa conciliado", value: "R$ 6.480", note: "sem lançamento manual" },
          ],
          rows: arr(hero.rows).length > 0 ? arr(hero.rows) : [
            { code: "#4821", customer: "Marina L.", status: "Em rota", meta: "12 min" },
            { code: "#4820", customer: "Rafael T.", status: "Em preparo", meta: "4 itens" },
            { code: "#4819", customer: "Banca Aurora", status: "Entregue", meta: "pago" },
          ],
        },
      },
    }),
    section({
      id: "capacidades", type: "value-strip", variant: "bordered", label: "Capacidades operacionais",
      purpose: "Mostrar cobertura funcional sem inventar métricas de clientes",
      props: {
        items: arr(c.capabilities).length > 0 ? arr(c.capabilities) : [
          { title: "Pedidos sem retrabalho", body: "Canal único, status claro e histórico por cliente." },
          { title: "Rotas que fazem sentido", body: "Agrupamento por bairro e janela de entrega." },
          { title: "Caixa à vista", body: "Pagamentos conciliados com cada pedido." },
          { title: "Estoque mínimo", body: "Alerta quando um item cruza o ponto de reposição." },
        ],
      },
    }),
    section({
      id: "problema", type: "problem", variant: "editorial-rows", label: "O custo do improviso",
      purpose: "Nomear os sintomas operacionais que o visitante reconhece",
      props: {
        eyebrow: firstStr(problem.eyebrow, "Antes de contratar mais um sistema"),
        title: firstStr(problem.title, "O problema não é falta de esforço. É falta de uma fonte única."),
        intro: firstStr(problem.intro, "Quando pedido, rota e caixa vivem em lugares diferentes, cada turno vira uma investigação."),
        items: arr(problem.items).length > 0 ? arr(problem.items) : [
          { title: "Pedido anotado no papel, status no WhatsApp", body: "O cliente pergunta, o atendente procura e a cozinha adivinha." },
          { title: "Rota decidida de última hora", body: "Entregas vizinhas saem em horários diferentes e o combustível sobe." },
          { title: "Fechamento do dia sem clareza", body: "O caixa só aparece depois que alguém soma tudo manualmente." },
        ],
      },
    }),
    section({
      id: "produto", type: "product-demo", variant: "tabs", label: "Demonstração interativa do produto", anchor: "produto",
      purpose: "Permitir explorar a interface real por rotina (pedidos, rotas e caixa)",
      props: {
        eyebrow: firstStr(demo.eyebrow, "Veja a rotina funcionando"),
        title: firstStr(demo.title, "Uma tela para cada momento do turno."),
        intro: firstStr(demo.intro, "Alterne entre as visões e acompanhe como um pedido atravessa a operação sem sair do sistema."),
        tabs: arr(demo.tabs).length > 0 ? arr(demo.tabs) : [
          { id: "pedidos", label: "Pedidos", title: "Fila de pedidos com status em tempo real", body: "Cada pedido nasce com origem, itens, tempo prometido e responsável. A cozinha e o balcão olham a mesma verdade.", bullets: ["Recebido no WhatsApp ou balcão", "Aceite e tempo prometido visíveis", "Exceções sinalizadas antes de atrasar"] },
          { id: "rotas", label: "Rotas", title: "Agrupamento por bairro e janela de entrega", body: "As paradas são ordenadas por proximidade e prioridade. O entregador vê apenas o próximo trecho e o cliente recebe previsão consistente.", bullets: ["Agrupamento por região", "Jardine exclusivo e responsável", "Previsão atualizada sem ligações"] },
          { id: "caixa", label: "Caixa", title: "Conciliação automática no fim do turno", body: "Pix, cartão e dinheiro entram vinculados ao pedido. O fechamento mostra diferenças enquanto ainda dá tempo de agir.", bullets: ["Pagamentos vinculados ao pedido", "Taxas e descontos rastreáveis", "Fechamento em poucos minutos"] },
        ],
      },
    }),
    section({
      id: "recursos", type: "features", variant: "bento", label: "Recursos organizados por função",
      purpose: "Detalhar os recursos que sustentam a promessa principal",
      props: {
        eyebrow: firstStr(features.eyebrow, "O que está por dentro"),
        title: firstStr(features.title, "Recursos que removem trabalho manual, não que adicionam telas."),
        intro: firstStr(features.intro, "Cada recurso existe para eliminar uma planilha, uma ligação ou uma conferência manual do turno."),
        items: arr(features.items).length > 0 ? arr(features.items) : [
          { id: "f1", title: "Integração com WhatsApp", body: "Receba pedidos com itens, endereço e forma de pagamento já estruturados.", tag: "Atendimento", span: "wide" },
          { id: "f2", title: "Atualização em tempo real", body: "Status muda para quem está na cozinha, no balcão e na rua ao mesmo tempo.", tag: "Operação" },
          { id: "f3", title: "Agenda de entregas", body: "Defina janelas por bairro e limite de pedidos por faixa de horário.", tag: "Logística" },
          { id: "f4", title: "Histórico por cliente", body: "Pedidos anteriores, preferências e endereços salvos com consentimento.", tag: "Relacionamento", span: "wide" },
          { id: "f5", title: "Alertas de estoque", body: "Ponto de reposição por insumo, sem contagem surpresa no fim do dia.", tag: "Estoque" },
        ],
      },
    }),
    section({
      id: "simulador", type: "calculator", variant: "savings", label: "Simulador de horas e custo operacional",
      purpose: "Ajudar o visitante a dimensionar o ganho de tempo com dados dele mesmo (estimativa ilustrativa)",
      props: {
        eyebrow: firstStr(calculator.eyebrow, "Simule com a sua rotina"),
        title: firstStr(calculator.title, "Quanto tempo o improviso consome por mês?"),
        intro: firstStr(calculator.intro, "Ajuste os números da sua operação. A estimativa é ilustrativa e não representa promessa de resultado."),
        inputs: arr(calculator.inputs).length > 0 ? calculator.inputs : [
          { id: "ordersPerDay", label: "Pedidos por dia", min: 5, max: 600, step: 5, default: 60, suffix: "pedidos" },
          { id: "minutesPerOrder", label: "Minutos gastos por pedido em retrabalho", min: 0, max: 30, step: 1, default: 4, suffix: "min" },
          { id: "hourlyCost", label: "Custo aproximado da hora da equipe", min: 10, max: 300, step: 5, default: 45, prefix: "R$" },
          { id: "daysPerMonth", label: "Dias de operação por mês", min: 10, max: 31, step: 1, default: 26, suffix: "dias" },
        ],
        formula: "ordersPerDay * daysPerMonth * minutesPerOrder / 60",
        moneyFormula: "ordersPerDay * daysPerMonth * minutesPerOrder / 60 * hourlyCost",
        outputs: [
          { id: "hoursMonth", label: "Horas de retrabalho por mês", unit: "h" },
          { id: "costMonth", label: "Custo estimado do retrabalho", unit: "R$" },
          { id: "hoursYear", label: "Horas em um ano", unit: "h" },
        ],
        disclaimer: firstStr(calculator.disclaimer, "Estimativa ilustrativa baseada apenas nos números preenchidos. Não representa promessa de economia ou resultado."),
      },
    }),
    section({
      id: "implantacao", type: "process", variant: "numbered-rail", label: "Como funciona a implantação",
      purpose: "Reduzir o medo de uma troca trabalhosa mostrando um caminho curto",
      props: {
        eyebrow: firstStr(steps.eyebrow, "Do primeiro dia à rotina"),
        title: firstStr(steps.title, "Implantação em três encontros, não em três meses."),
        steps: arr(steps.items).length > 0 ? steps.items : [
          { title: "Diagnóstico da rotina", body: "Mapeamos canais de pedido, bairros de entrega e o fechamento atual em uma conversa de 45 minutos.", meta: "Dia 1" },
          { title: "Configuração assistida", body: "Cardápio, itens, bairros e equipe configurados junto com você, com teste de pedido real.", meta: "Dias 2–4" },
          { title: "Turno acompanhado", body: "Acompanhamos o primeiro turno completo para ajustar exceções e confirmar o fechamento do caixa.", meta: "Primeira semana" },
        ],
      },
    }),
    section({
      id: "planos", type: "pricing", variant: "toggle", label: "Planos e condições",
      anchor: "planos",
      purpose: "Facilitar a comparação entre planos e levar ao teste ou demonstração",
      props: {
        eyebrow: firstStr(pricing.eyebrow, "Planos transparentes"),
        title: firstStr(pricing.title, "Escolha pelo tamanho da operação, não por pacote misterioso."),
        intro: firstStr(pricing.intro, "Todos os planos incluem implantação assistida. Você pode mudar de plano quando a operação mudar."),
        monthlyLabel: firstStr(pricing.monthlyLabel, "Mensal"),
        annualLabel: firstStr(pricing.annualLabel, "Anual (2 meses off)"),
        annualDiscountMonths: num(pricing.annualDiscountMonths) ?? 2,
        plans: arr(pricing.plans).length > 0 ? pricing.plans : [
          { id: "essencial", name: "Essencial", priceMonthly: 189, priceAnnual: 1890, summary: "Para uma unidade e um canal de pedidos.", features: ["Pedidos e status em tempo real", "Até 120 pedidos por dia", "2 usuários", "Suporte por WhatsApp"], cta: "Começar teste", href: "#demonstracao" },
          { id: "operacao", name: "Operação", priceMonthly: 349, priceAnnual: 3490, summary: "Para delivery próprio com rotas e caixa.", features: ["Tudo do Essencial", "Rotas por bairro e entregadores", "Caixa conciliado", "Pedidos ilimitados", "5 usuários"], cta: "Agendar demonstração", href: "#demonstracao", featured: true },
          { id: "rede", name: "Rede", priceMonthly: 690, priceAnnual: 6900, summary: "Para mais de uma unidade ou cozinha central.", features: ["Tudo do Operação", "Multiunidades", "Estoque entre unidades", "Gerente dedicado", "Usuários ilimitados"], cta: "Falar com o time", href: "#demonstracao" },
        ],
        footnote: firstStr(pricing.footnote, "Valores de referência do conceito; a proposta final é enviada após o diagnóstico."),
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "editorial-accordion", label: "Perguntas frequentes",
      purpose: "Responder objeções finais antes da conversão",
      props: {
        eyebrow: "Dúvidas antes de decidir",
        title: "Perguntas que sempre chegam antes do sim.",
        items: contentFaq(brief, [
          { question: "Preciso trocar meu sistema atual de uma vez?", answer: "Não. Começamos pelo canal de pedidos que mais dá trabalho e mantemos o restante até o primeiro turno acompanhado." },
          { question: "Funciona com o WhatsApp que já usamos?", answer: "Sim. O número atual continua com a equipe; os pedidos recebem estrutura de itens, endereço e status dentro da plataforma." },
          { question: "Meus dados ficam em qual lugar?", answer: "Os dados ficam na sua operação e podem ser exportados a qualquer momento. O acesso é por usuário e função." },
        ]),
      },
    }),
    section({
      id: "demonstracao", type: "cta", variant: "with-form", label: "Agendamento de demonstração", anchor: "demonstracao",
      purpose: "Capturar o interessado no ponto de maior intenção com o mínimo de campos",
      props: {
        eyebrow: firstStr(cta.eyebrow, "Próximo passo"),
        title: firstStr(cta.title, "Veja sua rotina dentro do NuvemFlow em 30 minutos."),
        body: firstStr(cta.body, "Conte seu canal principal de pedidos e o tamanho da equipe. Levamos uma configuração de exemplo parecida com a sua."),
        secondaryCta: firstStr(cta.secondaryCta, "Prefiro chamar no WhatsApp"),
        formId: "demo",
      },
    }),
  ];
  return sections;
}

function buildRestaurantSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const contact = pickContact(brief);
  const story = rec(c.story);
  const menu = rec(c.menu);
  const process = rec(c.process);
  const cta = rec(c.cta);
  const menuCategories = arr(menu.categories).length > 0 ? arr(menu.categories) : [
    { id: "entradas", name: "Para começar", items: [
      { name: "Focaccia da casa", description: "Massa de fermentação lenta, alecrim tostado e azeite verde.", price: "R$ 32", tags: ["vegetariano"], signature: false },
      { name: "Burrata na brasa", description: "Tomate assado no fogo, pesto de manjericão e pão de borda crocante.", price: "R$ 48", tags: ["vegetariano"], signature: true },
    ] },
    { id: "principais", name: "Do forno e da brasa", items: [
      { name: "Pizza da serra", description: "Massa 48h, queijo meia cura, cogumelos salteados e mel de flor de laranjeira.", price: "R$ 86", tags: ["vegetariano"], signature: true },
      { name: "Costela de fogo baixo", description: "Costela desfiada, purê de mandioquinha tostado e chimichurri da casa.", price: "R$ 94", tags: ["sem glúten"], signature: false },
      { name: "Rigatoni ao molho de tomate defumado", description: "Massa fresca, tomate assado inteiro, manjericão e lascas de parmesão.", price: "R$ 74", tags: [], signature: false },
    ] },
    { id: "sobremesas", name: "Para terminar", items: [
      { name: "Pudim de café", description: "Café coado da casa, leite caramelizado e flor de sal.", price: "R$ 26", tags: ["sem glúten"], signature: false },
      { name: "Sorvete de manga assada", description: "Manga passada na brasa, iogurte natural e azeite doce.", price: "R$ 28", tags: ["vegetariano"], signature: true },
    ] },
    { id: "bebidas", name: "Para beber", items: [
      { name: "Limonada de capim-limão", description: "Feita na hora, gelo triturado e toque de gengibre.", price: "R$ 16", tags: ["vegano"], signature: false },
      { name: "Taça de natural laranja", description: "Seleção da semana, servida a 12°C.", price: "R$ 34", tags: [], signature: false },
    ] },
  ];
  const whatsapp = contactWhatsApp(brief);
  const primaryHref = whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(firstStr(hero.whatsappMessage, contact.defaultWhatsappMessage, "Olá! Vim pelo site e quero fazer um pedido."))}` : "#cardapio";
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "editorial-bleed", label: "Capa editorial do restaurante", anchor: "inicio",
      purpose: "Criar desejo em segundos e oferecer pedido direto ou acesso ao cardápio",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Cozinha de fogo • massa fresca"),
        headline: firstStr(hero.headline, "Fogo, massa e tempo."),
        subheadline: firstStr(hero.subheadline, "Cozinha de bairro com forno a lenha, fermentação longa e ingredientes da estação. Para comer no salão ou receber em casa."),
        primaryCta: defaultPrimaryCta("restaurant", brief),
        primaryHref: firstStr(hero.primaryHref, primaryHref),
        secondaryCta: defaultSecondaryCta("restaurant", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#cardapio"),
        imagePath: "assets/media/restaurant-hero.png",
        imageAlt: "Prato autoral com massa fresca e fogo sobre mesa escura",
        note: firstStr(hero.note, contact.deliveryNote, "Salão • Retirada no balcão • Delivery próprio"),
        seal: firstStr(hero.seal, "Feito na hora"),
      },
    }),
    section({
      id: "marquee", type: "marquee", variant: "ingredients", label: "Faixa de ingredientes e princípios",
      purpose: "Reforçar diferencial artesanal em ritmo de leitura rápida",
      props: {
        items: arr(c.marquee).length > 0 ? c.marquee : ["fermentação de 48h", "forno a lenha", "massa fresca todos os dias", "produtores da região", "ingredientes da estação", "sem pressa"],
      },
    }),
    section({
      id: "historia", type: "showcase", variant: "editorial-split", label: "História e jeito de cozinhar",
      purpose: "Construir vínculo e explicar o que torna a cozinha diferente",
      props: {
        eyebrow: firstStr(story.eyebrow, "Nossa cozinha"),
        title: firstStr(story.title, "A pressa fica na porta."),
        body: firstStr(story.body, "A massa descansa dois dias antes de virar pizza. O molho de tomate assa inteiro no forno. O restante é feito na hora, com o que chegou fresco naquela manhã. Não temos um menu interminável: preferimos acertar em cada prato que sai daqui."),
        points: arr(story.points).length > 0 ? story.points : ["Massa de fermentação lenta", "Fogo a lenha no centro da cozinha", "Fornecedores locais, sem atalhos"],
        imagePath: "assets/media/restaurant-interior.png",
        imageAlt: "Ilustração editorial da mesa de madeira, forno e luz quente do salão",
        quote: firstStr(story.quote, "Cozinhar no fogo é aceitar que cada dia tem um tempo próprio."),
        quoteBy: firstStr(story.quoteBy, "Casa Brasa"),
      },
    }),
    section({
      id: "cardapio", type: "menu", variant: "category-tabs", label: "Cardápio por categoria", anchor: "cardapio",
      purpose: "Apresentar pratos, preços e escolhas com filtro rápido e sem fricção",
      props: {
        eyebrow: firstStr(menu.eyebrow, "Cardápio"),
        title: firstStr(menu.title, "O que está saindo do forno hoje."),
        intro: firstStr(menu.intro, "Toque em uma categoria para filtrar. Preços do salão; no delivery, taxa e prazo aparecem na confirmação pelo WhatsApp."),
        categories: menuCategories,
        footnote: firstStr(menu.footnote, "Tem restrição alimentar ou alergia? Avise no pedido para confirmarmos os ingredientes antes de preparar."),
      },
    }),
    section({
      id: "detalhe", type: "visual-break", variant: "full-bleed", label: "Destaque sensorial do prato assinatura",
      purpose: "Pausa visual para reforçar desejo e apresentar o prato assinatura",
      props: {
        imagePath: "assets/media/restaurant-detail.png",
        imageAlt: "Detalhe editorial de ingredientes, ervas e massa artesanal",
        eyebrow: "Assinatura da casa",
        title: firstStr(c.featureDish?.title, "Pizza da serra, direto do fogo."),
        body: firstStr(c.featureDish?.body, "Borda inflada, queijo derretido na hora e cogumelos que chegam no ponto certo. É o prato que muita gente vem buscar no fim de semana."),
        ctaText: "Quero pedir essa",
      },
    }),
    section({
      id: "como-pedir", type: "process", variant: "editorial-steps", label: "Como fazer um pedido ou reservar",
      purpose: "Explicar os canais e reduzir a dúvida de como comprar",
      props: {
        eyebrow: firstStr(process.eyebrow, "Na prática"),
        title: firstStr(process.title, "Do primeiro oi até o prato na mesa."),
        steps: arr(process.items).length > 0 ? process.items : [
          { title: "Escolha seus pratos", body: "Monte o pedido olhando o cardápio ou reserve uma mesa para o salão.", meta: "01" },
          { title: "Mande uma mensagem", body: "Envie o pedido pelo WhatsApp. Confirmamos itens, endereço, prazo e forma de pagamento.", meta: "02" },
          { title: "Receba ou venha buscar", body: "No delivery, embalamos para viajar quente. Na retirada, avisamos quando estiver pronto no balcão.", meta: "03" },
        ],
        note: firstStr(contact.deliveryNote, "Delivery próprio para os bairros próximos • Retirada no balcão"),
      },
    }),
    section({
      id: "casa", type: "contact", variant: "restaurant", label: "Endereço, horários e contato",
      purpose: "Dar certeza logística para quem decidiu pedir ou visitar",
      props: {
        eyebrow: "Onde e quando",
        title: firstStr(contact.title, "Venha comer sem pressa."),
        address: firstStr(contact.address, "Rua das Oliveiras, 184 — Vila Madalena, São Paulo"),
        hours: arr(contact.hours).length > 0 ? contact.hours : [
          { days: "Terça a quinta", time: "18h às 23h" },
          { days: "Sexta e sábado", time: "12h às 00h" },
          { days: "Domingo", time: "12h às 17h" },
        ],
        whatsapp: contactWhatsApp(brief),
        phone: firstStr(contact.phone),
        reservations: firstStr(contact.reservations, "Reservas para até 6 pessoas pelo WhatsApp."),
        deliveryNote: firstStr(contact.deliveryNote, "Entrega própria em até 8 km. Consulte taxa e tempo pelo WhatsApp."),
        imagePath: "assets/media/restaurant-interior.png",
        imageAlt: "Fachada e salão quente da casa em ilustração editorial",
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "editorial-accordion", label: "Dúvidas sobre pedidos e reservas",
      purpose: "Antecipar perguntas logísticas e de restrições alimentares",
      props: {
        eyebrow: "Antes de pedir",
        title: "Perguntas rápidas da casa.",
        items: contentFaq(brief, [
          { question: "Como faço para pedir delivery?", answer: "Você envia o pedido pelo WhatsApp com itens e endereço. Confirmamos taxa, prazo e pagamento antes de preparar." },
          { question: "Aceita reserva de mesa?", answer: "Sim, para até 6 pessoas, pelo mesmo WhatsApp. Para grupos maiores, avise com antecedência para organizarmos o salão." },
          { question: "Existe opção vegetariana?", answer: "Sim. Cada item do cardápio indica se é vegetariano, vegano ou sem glúten; avise sobre alergias antes de confirmar." },
        ]),
      },
    }),
    section({
      id: "pedido", type: "cta", variant: "order-band", label: "Chamada final para pedido ou reserva", anchor: "pedido",
      purpose: "Converter quem leu até o fim com contato direto e sem formulário",
      props: {
        eyebrow: firstStr(cta.eyebrow, "Tá com fome?"),
        title: firstStr(cta.title, "O forno já está aceso. O próximo pedido pode ser o seu."),
        body: firstStr(cta.body, "Chame no WhatsApp para pedir, tirar dúvidas ou reservar uma mesa. Respondemos durante o horário de funcionamento."),
        primaryCta: firstStr(cta.primaryCta, "Pedir no WhatsApp"),
        primaryHref: primaryHref,
        secondaryCta: firstStr(cta.secondaryCta, "Ligar para a casa"),
        secondaryHref: contact.phone ? `tel:${String(contact.phone).replace(/[^\d+]/g, "")}` : "",
      },
    }),
  ];
  return sections;
}

function buildLaunchSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const specs = rec(c.specs);
  const offer = rec(c.offer);
  const steps = rec(c.steps);
  const faq = rec(c.faq);
  const cta = rec(c.cta);
  const whatsapp = contactWhatsApp(brief);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "cinema-launch", label: "Abertura cinematográfica do lançamento", anchor: "inicio",
      purpose: "Gerar impacto e capturar a lista de espera sem cobrança imediata",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Lançamento • Primeira edição"),
        headline: firstStr(hero.headline, "A luz muda com você."),
        subheadline: firstStr(hero.subheadline, "Aurora One é uma luminária de mesa com luz que acompanha o ritmo do ambiente — quente para o fim do dia, neutra para o trabalho, âmbar para desacelerar."),
        primaryCta: defaultPrimaryCta("launch", brief),
        primaryHref: firstStr(hero.primaryHref, "#lista"),
        secondaryCta: defaultSecondaryCta("launch", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#produto"),
        imagePath: "assets/media/launch-product.png",
        imageAlt: "Luminária Aurora One em cena noturna com anel de luz quente",
        meta: arr(hero.meta).length > 0 ? hero.meta : [
          { label: "Reserva", value: "Sem cobrança agora" },
          { label: "Lançamento", value: firstStr(offer.launchDate, "Primeira edição") },
          { label: "Edição", value: firstStr(offer.edition, "Fundadores") },
        ],
      },
    }),
    section({
      id: "manifesto", type: "statement", variant: "launch-statement", label: "Manifesto curto da proposta",
      purpose: "Explicar a ideia central em uma frase memorável",
      props: {
        eyebrow: "A ideia",
        text: firstStr(c.statement?.text, "A luz certa não ilumina tudo. Ela escolhe o que importa."),
        body: firstStr(c.statement?.body, "Aurora One nasceu de uma pergunta simples: por que a luz de casa ainda é binária, entre o escritório frio e o abajur amarelo? O corpo em alumínio reciclado difunde a luz em 360°, e o controle por toque no aro ajusta temperatura e intensidade sem aplicativo obrigatório."),
      },
    }),
    section({
      id: "produto", type: "showcase", variant: "cinema-split", label: "Revelação do produto e detalhes", anchor: "produto",
      purpose: "Mostrar forma, material e uso no cotidiano antes de pedir a reserva",
      props: {
        eyebrow: firstStr(c.product?.eyebrow, "Desenho e matéria"),
        title: firstStr(c.product?.title, "Um objeto simples por fora. Cuidadoso por dentro."),
        body: firstStr(c.product?.body, "O aro de toque regula a luz em passos suaves. O difusor em vidro fosco espalha o brilho sem ponto quente. O peso na base mantém o objeto firme em qualquer mesa."),
        points: arr(c.product?.points).length > 0 ? c.product.points : [
          { title: "Luz de 2200K a 4000K", body: "Do âmbar de fim de tarde à leitura neutra, sem piscar." },
          { title: "Corpo em alumínio reciclado", body: "Acabamento fosco que não marca dedo e envelhece bem." },
          { title: "Controle por toque", body: "Intensidade e temperatura direto no aro; aplicativo opcional." },
        ],
        imagePath: "assets/media/launch-detail.png",
        imageAlt: "Detalhe do aro de luz e do alumínio escovado da luminária Aurora One",
      },
    }),
    section({
      id: "especificacoes", type: "specs", variant: "numbered-grid", label: "Especificações técnicas",
      purpose: "Dar dados objetivos para quem decide por detalhe técnico",
      props: {
        eyebrow: "Ficha técnica",
        title: "O que está por baixo do vidro.",
        items: arr(specs.items).length > 0 ? specs.items : [
          { label: "Altura", value: "28 cm" },
          { label: "Diâmetro", value: "16 cm" },
          { label: "Fluxo luminoso", value: "420 lm" },
          { label: "Temperatura", value: "2200K–4000K" },
          { label: "Autonomia", value: "Bateria de 8 h (modo médio)" },
          { label: "Carregamento", value: "USB-C, 2 h" },
          { label: "Matéria", value: "Alumínio reciclado + vidro fosco" },
          { label: "Peso", value: "1,4 kg" },
        ],
        footnote: firstStr(specs.footnote, "Especificações do conceito de primeira edição; alterações de produção serão comunicadas antes da confirmação."),
      },
    }),
    section({
      id: "edicao", type: "showcase", variant: "offer-editorial", label: "Condição de lançamento da primeira edição",
      purpose: "Apresentar a oferta de reserva com clareza, sem urgência artificial",
      props: {
        eyebrow: firstStr(offer.eyebrow, "Edição fundadores"),
        title: firstStr(offer.title, "Reserve sem pagar agora. Decida depois."),
        body: firstStr(offer.body, "A primeira produção de Aurora One será limitada. Quem entrar na lista recebe o link de confirmação antes da abertura geral, com o valor fechado e o prazo de envio."),
        items: arr(offer.items).length > 0 ? offer.items : [
          { label: "Preço confirmado na reserva", value: firstStr(offer.price, "R$ 690") },
          { label: "Link de confirmação", value: firstStr(offer.confirmWindow, "Antes da abertura geral") },
          { label: "Envio previsto", value: firstStr(offer.shipping, "Primeiro lote") },
          { label: "Compromisso", value: "Nenhuma cobrança no cadastro" },
        ],
        ctaText: firstStr(offer.ctaText, "Quero entrar na lista"),
        ctaHref: "#lista",
      },
    }),
    section({
      id: "lista", type: "form", variant: "waitlist-inline", label: "Lista de espera da primeira edição", anchor: "lista",
      purpose: "Capturar reservas de interesse qualificadas com baixo atrito",
      props: {
        eyebrow: firstStr(c.form?.eyebrow, "Lista de espera"),
        title: firstStr(c.form?.title, "Entre na lista da primeira edição."),
        body: firstStr(c.form?.body, "Sem cobrança agora. Você recebe primeiro o link de confirmação, o valor fechado e a data de envio — e decide com calma se quer seguir."),
        formId: "waitlist",
        assurance: "Só usamos seus dados para falar sobre o lançamento. Nada de spam e você pode sair da lista em qualquer mensagem.",
      },
    }),
    section({
      id: "jornada", type: "process", variant: "timeline-horizontal", label: "Linha do tempo do lançamento",
      purpose: "Mostrar os próximos passos e reduzir a ansiedade de compra antecipada",
      props: {
        eyebrow: "Como funciona",
        title: "Do reserva ao envio, sem surpresa.",
        steps: arr(steps.items).length > 0 ? steps.items : [
          { title: "Entrar na lista", body: "Deixe nome e e-mail. Não pedimos pagamento.", meta: "Hoje" },
          { title: "Receber a condição", body: "Enviamos valor final, prazo de envio e opções de pagamento antes de abrir ao público.", meta: "Primeiro acesso" },
          { title: "Confirmar se fizer sentido", body: "Se gostar, confirma a reserva. Se não, remove o nome em um clique.", meta: "Sem pressão" },
          { title: "Receber em casa", body: "Embalagem reforçada, manual e garantia de 12 meses.", meta: "Primeiro lote" },
        ],
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "split-faq", label: "Perguntas sobre o lançamento",
      purpose: "Responder dúvidas de reserva, prazo e suporte",
      props: {
        eyebrow: "Dúvidas",
        title: "Antes de entrar na lista.",
        items: contentFaq(brief, [
          { question: "Entrar na lista me cobra algo?", answer: "Não. A lista serve para você receber primeiro as condições da primeira edição; o pagamento só existe se você decidir confirmar." },
          { question: "Quando a Aurora One será enviada?", answer: firstStr(offer.shipping, "O primeiro lote está previsto para o início da produção; o prazo exato será informado no link de confirmação.") },
          { question: "Preciso de aplicativo para usar?", answer: "Não. Intensidade e temperatura são ajustadas pelo aro de toque; o aplicativo é opcional para automações simples." },
          { question: "E se eu desistir?", answer: "Você pode pedir remoção da lista a qualquer momento antes de confirmar, sem justificar." },
        ]),
      },
    }),
    section({
      id: "cta-final", type: "cta", variant: "cinema-band", label: "Chamada final para a lista",
      purpose: "Reconverter quem hesitou com a mesma promessa sem pressão",
      props: {
        eyebrow: firstStr(cta.eyebrow, "Primeira edição"),
        title: firstStr(cta.title, "A luz certa para o fim do dia começa com um lugar na lista."),
        primaryCta: firstStr(cta.primaryCta, "Entrar na lista de espera"),
        primaryHref: "#lista",
        secondaryCta: whatsapp ? "Falar com o time" : "",
        secondaryHref: whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}` : "",
      },
    }),
  ];
  return sections;
}

function buildLeadCaptureSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const contact = pickContact(brief);
  const whatsapp = contactWhatsApp(brief);
  const problem = rec(c.problem);
  const offer = rec(c.offer);
  const treatments = rec(c.treatments);
  const steps = rec(c.steps);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "booking-split", label: "Abertura com agendamento em etapas", anchor: "inicio",
      purpose: "Acolher o visitante e iniciar o agendamento no mesmo lugar, sem atrito",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Odontologia estética • atendimento por hora marcada"),
        headline: firstStr(hero.headline, "Um sorriso que combina com você — sem pressa e sem pressão."),
        subheadline: firstStr(hero.subheadline, "Avaliação personalizada com planejamento digital, opções explicadas em linguagem clara e tempo para você decidir com calma."),
        primaryCta: defaultPrimaryCta("lead-capture", brief),
        primaryHref: firstStr(hero.primaryHref, "#agendamento"),
        secondaryCta: whatsapp ? "Tirar uma dúvida no WhatsApp" : defaultSecondaryCta("lead-capture", brief),
        secondaryHref: whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent("Olá! Vim pelo site e gostaria de tirar uma dúvida sobre a avaliação.")}` : "#como-funciona",
        points: arr(hero.points).length > 0 ? hero.points : ["Avaliação sem compromisso", "Planejamento explicado antes de decidir", "Atendimento por hora marcada"],
        imagePath: "assets/media/clinic-hero.png",
        imageAlt: "Composição editorial calma com arcos, linhas botânicas e formas orgânicas em verde e creme",
        formId: "agendamento",
      },
    }),
    section({
      id: "problema", type: "problem", variant: "soft-list", label: "O que costuma travar a decisão",
      purpose: "Validar o medo do visitante e responder objeções antes do agendamento",
      props: {
        eyebrow: firstStr(problem.eyebrow, "Sem julgamento"),
        title: firstStr(problem.title, "Talvez você já tenha pensado em fazer algo e parado no meio do caminho."),
        intro: firstStr(problem.intro, "É comum. Existem três dúvidas que quase todo mundo traz para a primeira conversa:"),
        items: arr(problem.items).length > 0 ? problem.items : [
          { title: "“Vai ficar artificial?”", body: "Nosso plano começa pelo que você quer mudar e pelo que quer manter. Mostramos as possibilidades sem exageros e sem padrão único de sorriso." },
          { title: "“Quanto tempo e quanto custa?”", body: "Você recebe o plano de tratamento com etapas, prazos e valores por escrito antes de decidir qualquer coisa. Nada é feito no improviso." },
          { title: "“Tenho medo de sentir dor.”", body: "O ritmo é combinado com você. Explicamos cada etapa, usamos anestesia quando indicado e reservamos tempo para pausas." },
        ],
      },
    }),
    section({
      id: "como-funciona", type: "process", variant: "soft-timeline", label: "Como funciona a avaliação", anchor: "como-funciona",
      purpose: "Reduzir incerteza mostrando o passo a passo do atendimento",
      props: {
        eyebrow: firstStr(steps.eyebrow, "Como funciona"),
        title: firstStr(steps.title, "Quatro passos simples, do primeiro contato ao plano."),
        steps: arr(steps.items).length > 0 ? steps.items : [
          { title: "Você conta o que incomoda", body: "Pelo formulário ou WhatsApp, com o tempo que você tem hoje.", meta: "01" },
          { title: "Conversa e exame com calma", body: "Avaliamos saúde bucal, linhas do sorriso e o que faz sentido para você.", meta: "02" },
          { title: "Plano digital explicado", body: "Mostramos simulações e alternativas com prazos e valores claros.", meta: "03" },
          { title: "Você decide no seu tempo", body: "Sem proposta com prazo inventado e sem decisão no calor do momento.", meta: "04" },
        ],
      },
    }),
    section({
      id: "tratamentos", type: "features", variant: "soft-editorial", label: "Tratamentos e cuidados",
      purpose: "Apresentar possibilidades sem prometer resultados ou inventar credenciais",
      props: {
        eyebrow: firstStr(treatments.eyebrow, "Tratamentos"),
        title: firstStr(treatments.title, "Do cuidado básico ao planejamento estético."),
        intro: firstStr(treatments.intro, "Cada indicação depende de uma avaliação individual. Conheça os caminhos que podem ser conversados na sua consulta."),
        items: arr(treatments.items).length > 0 ? treatments.items : [
          { id: "t1", title: "Avaliação e planejamento digital", body: "Fotos, escaneamento e simulação para visualizar possibilidades antes de escolher.", tag: "Primeiro passo" },
          { id: "t2", title: "Clareamento e saúde gengival", body: "Cuidado da base antes de qualquer estética, com orientação de manutenção.", tag: "Base" },
          { id: "t3", title: "Facetas e lentes cerâmicas", body: "Planejamento de formato e cor para mudanças pontuais quando indicado.", tag: "Estética" },
          { id: "t4", title: "Reabilitação com implantes", body: "Plano por etapas para devolver função e conforto, explicado com calma.", tag: "Função" },
        ],
      },
    }),
    section({
      id: "oferta", type: "showcase", variant: "included-list", label: "O que está incluído na avaliação e condições",
      purpose: "Clarear a oferta e o compromisso antes de pedir os dados",
      props: {
        eyebrow: firstStr(offer.eyebrow, "Primeira conversa"),
        title: firstStr(offer.title, "O que você recebe na avaliação inicial."),
        body: firstStr(offer.body, "Uma consulta dedicada para entender seu caso, com tempo para perguntas. Você sai com um plano claro, mesmo que decida não fazer nada agora."),
        items: arr(offer.items).length > 0 ? offer.items : [
          "Exame clínico e conversa sobre expectativas",
          "Registro fotográfico e planejamento digital explicado",
          "Plano de tratamento por etapas, com prazos e valores",
          "Orientações de cuidado e próximos passos",
        ],
        highlightLabel: firstStr(offer.highlightLabel, "Investimento da avaliação"),
        highlightValue: firstStr(offer.highlightValue, "Informado no agendamento"),
        note: firstStr(offer.note, brief.raw.guarantee, "Sem compromisso de iniciar tratamento no mesmo dia."),
        imagePath: "assets/media/clinic-space.png",
        imageAlt: "Ilustração editorial do consultório em arcos claros e plantas",
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "soft-accordion", label: "Perguntas frequentes",
      purpose: "Resolver dúvidas sobre atendimento, pagamento e cuidados",
      props: {
        eyebrow: "Dúvidas frequentes",
        title: "Perguntas que recebemos antes do agendamento.",
        items: contentFaq(brief, [
          { question: "Preciso fechar um tratamento na avaliação?", answer: "Não. A avaliação existe para você entender as opções. A decisão acontece depois, com calma." },
          { question: "Vocês parcelam?", answer: "As condições de pagamento são apresentadas junto com o plano de tratamento, de acordo com o que for indicado para o seu caso." },
          { question: "Como vocês cuidam dos meus dados?", answer: "Os dados enviados servem apenas para entrar em contato sobre o agendamento, com consentimento, e não são vendidos nem usados para spam." },
        ]),
      },
    }),
    section({
      id: "contato", type: "contact", variant: "clinic-local", label: "Localização, horários e contato", anchor: "contato",
      purpose: "Confirmar localização e canais para quem já decidiu agendar",
      props: {
        eyebrow: firstStr(contact.eyebrow, "Onde nos encontrar"),
        title: firstStr(contact.title, "Um lugar tranquilo para conversar sobre o seu sorriso."),
        address: firstStr(contact.address, "Rua Harmonia, 312 — Vila Madalena, São Paulo"),
        hours: arr(contact.hours).length > 0 ? contact.hours : [
          { days: "Segunda a sexta", time: "9h às 19h" },
          { days: "Sábado", time: "9h às 13h (agendamento)" },
        ],
        whatsapp,
        phone: firstStr(contact.phone),
        email: firstStr(contact.email),
        note: firstStr(contact.note, "Agendamento por hora marcada para evitar espera na recepção."),
        imagePath: "assets/media/clinic-hero.png",
        imageAlt: "Formas calmas em verde e creme representando o ambiente do consultório",
      },
    }),
    section({
      id: "agendamento", type: "form", variant: "soft-card", label: "Formulário de agendamento", anchor: "agendamento",
      purpose: "Converter o interesse em um horário com consentimento explícito",
      props: {
        eyebrow: "Agende sua avaliação",
        title: firstStr(c.form?.title, "Escolha o melhor horário para conversar."),
        body: firstStr(c.form?.body, "Preencha em duas etapas rápidas. Confirmamos pelo WhatsApp e você pode remarcar sem custo."),
        formId: "agendamento",
      },
    }),
    section({
      id: "cta-final", type: "cta", variant: "soft-band", label: "Chamada final com WhatsApp",
      purpose: "Facilitar contato imediato para quem prefere conversar antes",
      props: {
        eyebrow: "Prefere conversar primeiro?",
        title: "Mande uma mensagem. Respondemos como uma pessoa, não como um robô.",
        primaryCta: whatsapp ? "Falar no WhatsApp" : "Agendar avaliação",
        primaryHref: whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent("Olá! Vim pelo site e gostaria de agendar uma avaliação.")}` : "#agendamento",
        secondaryCta: "Voltar ao formulário",
        secondaryHref: "#agendamento",
      },
    }),
  ];
  return sections;
}

function buildAgencySections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const work = rec(c.work);
  const services = rec(c.services);
  const steps = rec(c.steps);
  const whatsapp = contactWhatsApp(brief);
  const form = rec(c.form);
  const contact = pickContact(brief);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "brutal-masthead", label: "Masthead tipográfico da agência", anchor: "inicio",
      purpose: "Posicionar opinião e filtro criativo em uma primeira dobra de impacto",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Estratégia • Identidade • Campanha • Web"),
        headline: firstStr(hero.headline, "NÃO FAZEMOS\nPOSTS.\nFAZEMOS\nPRESENÇA."),
        subheadline: firstStr(hero.subheadline, "Somos um estúdio de marca e campanha para negócios que já têm algo a dizer e ainda parecem menores do que são. Poucos projetos por trimestre, direção de arte de verdade e execução até o fim."),
        primaryCta: defaultPrimaryCta("agency", brief),
        primaryHref: firstStr(hero.primaryHref, whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent("Olá! Vim pelo site do Pulso Studio e quero conversar sobre um projeto.")}` : "#contato"),
        secondaryCta: defaultSecondaryCta("agency", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#servicos"),
        imagePath: "assets/media/agency-study-1.png",
        imageAlt: "Estudo visual geométrico em preto, creme e verde-limão",
        badge: firstStr(hero.badge, "Estúdio independente"),
        meta: arr(hero.meta).length > 0 ? hero.meta : [
          { label: "Formato", value: "Projetos sob medida" },
          { label: "Ritmo", value: "Poucas vagas por trimestre" },
          { label: "Escopo", value: "Estratégia → execução" },
        ],
      },
    }),
    section({
      id: "ticker", type: "marquee", variant: "agency-ticker", label: "Ticker de disciplinas",
      purpose: "Reforçar amplitude criativa e ritmo editorial",
      props: { items: arr(c.ticker).length > 0 ? c.ticker : ["POSICIONAMENTO", "IDENTIDADE", "CAMPANHA", "CONTEÚDO", "WEB", "MOTION", "DIREÇÃO DE ARTE"] },
    }),
    section({
      id: "tese", type: "statement", variant: "brutal-statement", label: "Tese central do estúdio",
      purpose: "Explicar o ponto de vista e filtrar o cliente certo",
      props: {
        eyebrow: "Nossa tese",
        text: firstStr(c.statement?.text, "Marca não é o que você publica. É o que sobra na cabeça de quem viu."),
        body: firstStr(c.statement?.body, "Por isso começamos pelo posicionamento antes de abrir qualquer ferramenta. Só depois definimos linguagem, imagem e canais. O resultado é uma presença coerente em cada ponto de contato — não uma coleção de peças soltas."),
      },
    }),
    section({
      id: "estudos", type: "showcase", variant: "work-grid", label: "Estudos de direção e conceitos", anchor: "estudos",
      purpose: "Demonstrar repertório visual sem inventar clientes ou resultados",
      props: {
        eyebrow: firstStr(work.eyebrow, "Estudos de direção"),
        title: firstStr(work.title, "Conceitos autorais para mostrar como pensamos."),
        intro: firstStr(work.intro, "Estes são estudos internos de direção de arte e linguagem — não cases de clientes. Cada um explora um território visual diferente."),
        items: arr(work.items).length > 0 ? work.items : [
          { title: "Território 01 — Tensão", tag: "Identidade / Editorial", body: "Tipografia condensada, contraste máximo e recortes que criam movimento sem animação.", imagePath: "assets/media/agency-study-2.png", alt: "Estudo visual tipográfico em verde-limão e preto" },
          { title: "Território 02 — Matéria", tag: "Campanha / Direção de arte", body: "Formas industriais e luz dura para marcas que querem parecer objetos, não serviços.", imagePath: "assets/media/agency-study-3.png", alt: "Estudo visual com blocos geométricos e tipografia" },
          { title: "Território 03 — Silêncio", tag: "Web / Motion", body: "Muito espaço, um gesto por tela e ritmo lento para produtos de ticket mais alto.", imagePath: "assets/media/agency-study-1.png", alt: "Estudo visual minimalista com tipografia grande" },
        ],
      },
    }),
    section({
      id: "servicos", type: "features", variant: "index-rows", label: "Índice de serviços e entregáveis", anchor: "servicos",
      purpose: "Mostrar escopo e formato de contratação sem pacotes genéricos",
      props: {
        eyebrow: firstStr(services.eyebrow, "O que fazemos"),
        title: firstStr(services.title, "Estratégia, imagem e execução no mesmo projeto."),
        intro: firstStr(services.intro, "Você pode contratar um bloco específico ou um ciclo completo de marca. O escopo é fechado depois de uma conversa de diagnóstico."),
        items: arr(services.items).length > 0 ? services.items : [
          { id: "s1", num: "01", title: "Posicionamento e mensagem", body: "Entrevistas, território verbal, promessa, objeções e arquitetura de mensagem.", tag: "2–3 semanas" },
          { id: "s2", num: "02", title: "Identidade e direção de arte", body: "Sistema visual, tipografia, paleta, movimento e aplicações prioritárias.", tag: "3–5 semanas" },
          { id: "s3", num: "03", title: "Campanha e conteúdo", body: "Conceito de campanha, linha editorial e kit de peças para os canais escolhidos.", tag: "Sob demanda" },
          { id: "s4", num: "04", title: "Site e experiência digital", body: "Landing pages e sites autorais, leves, editáveis e com foco em conversão.", tag: "3–6 semanas" },
          { id: "s5", num: "05", title: "Motion e presença", body: "Vinheta, motion de campanha e biblioteca de movimentos para redes e anúncios.", tag: "Sob demanda" },
        ],
      },
    }),
    section({
      id: "processo", type: "process", variant: "brutal-index", label: "Forma de trabalhar",
      purpose: "Explicar ritmo, envolvimento do cliente e entregas",
      props: {
        eyebrow: "Como trabalhamos",
        title: "Poucas reuniões. Decisões registradas. Nada de apresentação surpresa.",
        steps: arr(steps.items).length > 0 ? steps.items : [
          { title: "Conversa de diagnóstico", body: "Entendemos o negócio, o momento e o que está travando a percepção da marca.", meta: "Semana 1" },
          { title: "Território e proposta", body: "Levamos uma direção e o racional. Você aprova o território antes de qualquer execução.", meta: "Semana 2" },
          { title: "Construção em ciclos curtos", body: "Revisões semanais com entregas navegáveis, não PDFs parados.", meta: "Semanas 3–6" },
          { title: "Handoff e continuidade", body: "Arquivos-fonte, guia de uso e plano de próximos passos para o time interno.", meta: "Entrega" },
        ],
      },
    }),
    section({
      id: "contato", type: "form", variant: "brutal-form", label: "Formulário de contato do estúdio", anchor: "contato",
      purpose: "Qualificar o contato pedindo contexto mínimo antes da conversa",
      props: {
        eyebrow: firstStr(form.eyebrow, "Fale com o estúdio"),
        title: firstStr(form.title, "O que está travando a sua marca hoje?"),
        body: firstStr(form.body, "Conte em poucas linhas o momento do negócio e o que você quer mudar. Respondemos com próximos passos ou indicamos outro caminho se não fizermos sentido."),
        formId: "contato",
      },
    }),
    section({
      id: "cta-final", type: "cta", variant: "brutal-band", label: "Faixa final de contato",
      purpose: "Dar um caminho direto para quem prefere WhatsApp",
      props: {
        eyebrow: firstStr(c.cta?.eyebrow, "Sem formulário?"),
        title: firstStr(c.cta?.title, "Manda um oi. A gente diz com honestidade se dá para ajudar."),
        primaryCta: whatsapp ? "Chamar no WhatsApp" : "Enviar briefing",
        primaryHref: whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}` : "#contato",
        secondaryCta: firstStr(contact.email, ""),
        secondaryHref: contact.email ? `mailto:${contact.email}` : "",
      },
    }),
  ];
  return sections;
}

function buildDigitalProductSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const problem = rec(c.problem);
  const modules = rec(c.modules);
  const whoFor = rec(c.whoFor);
  const offer = rec(c.offer);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "sales-letter", label: "Capa editorial da carta de vendas", anchor: "inicio",
      purpose: "Prometer uma mudança específica e apresentar o produto digital como objeto",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Guia digital • PDF + planilhas"),
        headline: firstStr(hero.headline, "Você não precisa de mais disciplina. Precisa de menos ruído."),
        subheadline: firstStr(hero.subheadline, "Método Foco é um guia prático para criadores e profissionais independentes que já tentaram de tudo para produzir mais — e descobriram que o problema não era força de vontade."),
        primaryCta: defaultPrimaryCta("digital-product", brief),
        primaryHref: firstStr(hero.primaryHref, externalUrlOrUndefined(brief.raw.checkoutUrl) ?? "#oferta"),
        secondaryCta: defaultSecondaryCta("digital-product", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#conteudo"),
        meta: arr(hero.meta).length > 0 ? hero.meta : [
          { label: "Formato", value: "PDF + 3 planilhas" },
          { label: "Leitura", value: "2h30 no total" },
          { label: "Acesso", value: "imediato após a compra" },
        ],
        priceLabel: firstStr(hero.priceLabel, offer.price),
        priceNote: firstStr(hero.priceNote, offer.priceNote, "Pagamento único • acesso vitalício"),
        imagePath: "assets/media/digital-cover.png",
        imageAlt: "Capa do guia Método Foco em verde-floresta e terracota",
      },
    }),
    section({
      id: "carta", type: "problem", variant: "letter", label: "Carta de abertura: o problema real",
      purpose: "Criar identificação ao descrever a rotina de dispersão",
      props: {
        eyebrow: firstStr(problem.eyebrow, "Carta para quem produz"),
        title: firstStr(problem.title, "O dia passa, você trabalha o dia inteiro e o que importa continua na lista."),
        intro: firstStr(problem.intro, "Não é preguiça. É que cada nova ferramenta, notificação e “método milagroso” adicionou mais uma camada entre você e o trabalho que só você pode fazer."),
        items: arr(problem.items).length > 0 ? problem.items : [
          { title: "Você acorda com o dia já lotado de respostas", body: "Antes de decidir o que importa, o celular já decidiu por você." },
          { title: "Troca de método a cada duas semanas", body: "Cada sistema novo promete resolver tudo e vira mais uma lista abandonada." },
          { title: "Confunde movimento com avanço", body: "No fim do dia houve muito esforço, mas o entregável principal ainda está igual." },
        ],
      },
    }),
    section({
      id: "virada", type: "comparison", variant: "letter-compare", label: "A virada de chave do método",
      purpose: "Contrastar o reflexo comum com a abordagem proposta",
      props: {
        eyebrow: "A virada",
        title: firstStr(c.comparison?.title, "Menos ferramentas. Menos decisões. Mais trabalho que importa."),
        intro: firstStr(c.comparison?.intro, "O Método Foco não pede que você acorde às 5h nem que abandone suas obrigações. Ele organiza o que já existe em ciclos curtos de atenção e revisão."),
        rows: arr(c.comparison?.rows).length > 0 ? c.comparison.rows : [
          { before: "Lista infinita de tarefas", after: "Uma prioridade por ciclo de 90 minutos" },
          { before: "Reuniões espalhadas pelo dia", after: "Janelas de comunicação em dois blocos" },
          { before: "“Um dia eu organizo tudo”", after: "Revisão semanal de 20 minutos" },
          { before: "Produtividade medida por horas", after: "Produção medida por entregas concluídas" },
        ],
      },
    }),
    section({
      id: "conteudo", type: "curriculum", variant: "book-accordion", label: "Conteúdo do guia e módulos", anchor: "conteudo",
      purpose: "Mostrar o que o comprador recebe e como aplica, sem inflar promessas",
      props: {
        eyebrow: firstStr(modules.eyebrow, "O que tem dentro"),
        title: firstStr(modules.title, "Um guia curto para usar na mesma semana."),
        intro: firstStr(modules.intro, "Quatro módulos objetivos, exercícios de uma página e planilhas prontas para acompanhar ciclos e revisão."),
        modules: arr(modules.items).length > 0 ? modules.items : [
          { id: "m1", num: "01", title: "O custo invisível da troca de contexto", summary: "Por que sua agenda parece cheia sem produzir avanço.", lessons: ["Mapa de interrupções", "Exercício da semana-teste", "Como escolher uma prioridade por ciclo"] },
          { id: "m2", num: "02", title: "Ciclos de foco de 90 minutos", summary: "Um formato simples para trabalhar no que importa sem virar refém de cronômetro.", lessons: ["Preparação do ciclo", "Regra do próximo passo físico", "Pausa que recarrega de verdade"] },
          { id: "m3", num: "03", title: "Comunicação em blocos", summary: "Como agrupar mensagens e reuniões para defender o tempo de produção.", lessons: ["Janelas de resposta", "Roteiro para dizer não", "Registro de decisões"] },
          { id: "m4", num: "04", title: "Revisão semanal e manutenção", summary: "O ritual de 20 minutos que impede o sistema de virar mais uma lista esquecida.", lessons: ["Checklist de sexta", "Planilha de ciclos", "Ajuste da semana seguinte"] },
        ],
        previewImagePath: "assets/media/digital-pages.png",
        previewImageAlt: "Páginas internas do guia e planilha de ciclos",
      },
    }),
    section({
      id: "para-quem", type: "who-for", variant: "letter-lists", label: "Para quem é e para quem não é",
      purpose: "Qualificar o comprador e reduzir devoluções por expectativa errada",
      props: {
        eyebrow: firstStr(whoFor.eyebrow, "Honestidade primeiro"),
        title: firstStr(whoFor.title, "Para quem faz sentido — e para quem não faz."),
        forItems: arr(whoFor.forItems).length > 0 ? whoFor.forItems : [
          "Criadores, designers e freelancers que produzem por conta própria",
          "Quem já tentou listas e aplicativos e quer um sistema mais simples",
          "Quem consegue reservar pelo menos dois ciclos de foco por dia",
        ],
        notForItems: arr(whoFor.notForItems).length > 0 ? whoFor.notForItems : [
          "Quem procura fórmula de produtividade com resultados garantidos",
          "Quem não pode mudar nada na própria agenda agora",
          "Quem quer um curso longo com certificação — este é um guia prático",
        ],
      },
    }),
    section({
      id: "oferta", type: "pricing", variant: "single-offer", label: "Oferta única do produto digital", anchor: "oferta",
      purpose: "Apresentar conteúdo, bônus, preço e garantia em um único bloco claro",
      props: {
        eyebrow: firstStr(offer.eyebrow, "Oferta completa"),
        title: firstStr(offer.title, "Tudo o que está incluído no Método Foco."),
        intro: firstStr(offer.intro, "Um pagamento único, acesso imediato e atualizações da edição atual sem custo adicional."),
        plan: {
          name: firstStr(offer.name, "Método Foco — Guia + Planilhas"),
          price: firstStr(offer.price, "R$ 97"),
          priceNote: firstStr(offer.priceNote, "Pagamento único • acesso vitalício"),
          features: arr(offer.features).length > 0 ? offer.features : [
            "Guia completo em PDF (4 módulos, 86 páginas)",
            "3 planilhas: ciclos, revisão semanal e mapa de interrupções",
            "Checklist imprimível de foco e comunicação em blocos",
            "Atualizações da edição atual sem custo adicional",
            "Acesso imediato após a confirmação do pagamento",
          ],
          cta: firstStr(offer.cta, "Quero acessar o guia"),
          href: firstStr(offer.href, externalUrlOrUndefined(brief.raw.checkoutUrl) ?? "#lista"),
          note: firstStr(offer.guarantee, brief.raw.guarantee, "Garantia de 7 dias: se o material não fizer sentido, devolvemos o valor."),
        },
        footnote: firstStr(offer.footnote, "Sem depoimentos, números de alunos ou resultados inventados: a decisão é baseada no conteúdo e na garantia."),
      },
    }),
    section({
      id: "lista", type: "form", variant: "letter-card", label: "Lista de acesso ao guia", anchor: "lista",
      purpose: "Capturar interessados sem checkout configurado e dar um próximo passo claro",
      props: {
        eyebrow: "Acesso ao guia",
        title: "Deixe seu e-mail para receber o link de acesso.",
        body: "Se o pagamento ainda não estiver aberto, avisamos você em primeira mão quando o checkout estiver disponível.",
        formId: "lista",
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "letter-accordion", label: "Perguntas sobre o guia",
      purpose: "Responder objeções de compra do produto digital",
      props: {
        eyebrow: "Dúvidas",
        title: "Perguntas antes de acessar.",
        items: contentFaq(brief, [
          { question: "Em quanto tempo consigo ler e aplicar?", answer: "A leitura leva cerca de duas horas e meia. Os exercícios foram feitos para uma página por dia na primeira semana." },
          { question: "Recebo livro físico?", answer: "Não. O Método Foco é um produto digital: PDF e planilhas editáveis, com acesso imediato." },
          { question: "E se eu não gostar?", answer: "Você tem 7 dias após a compra para pedir reembolso pelo mesmo canal do pagamento, sem justificativa." },
        ]),
      },
    }),
    section({
      id: "cta-final", type: "cta", variant: "letter-band", label: "Chamada final da carta",
      purpose: "Fechar a narrativa retomando a promessa e a garantia",
      props: {
        eyebrow: "Se fizer sentido para você",
        title: "Comece com um ciclo de 90 minutos. O resto o guia organiza.",
        primaryCta: firstStr(offer.cta, "Quero acessar o guia"),
        primaryHref: firstStr(offer.href, externalUrlOrUndefined(brief.raw.checkoutUrl) ?? "#oferta"),
        secondaryCta: "Rever a oferta",
        secondaryHref: "#oferta",
      },
    }),
  ];
  return sections;
}

function buildThreeDSections(brief: ExtractedBrief): LandingSection[] {
  const hero = pickHeroContent(brief);
  const c = brief.content;
  const specs = rec(c.specs);
  const features = rec(c.features);
  const comparison = rec(c.comparison);
  const offer = rec(c.offer);
  const whatsapp = contactWhatsApp(brief);
  const sections: LandingSection[] = [
    section({
      id: "hero", type: "hero", variant: "stage-3d", label: "Palco 3D interativo do produto", anchor: "inicio",
      purpose: "Permitir girar e trocar acabamento do produto em tempo real e levar à reserva",
      props: {
        eyebrow: firstStr(hero.eyebrow, "Lumen One • Som e luz para mesa"),
        headline: firstStr(hero.headline, "O objeto muda com o ambiente."),
        subheadline: firstStr(hero.subheadline, "Lumen One combina alto-falante de 360° e luz ambiente em um corpo de alumínio com apenas três controles físicos. Arraste para girar, aproxime e escolha o acabamento."),
        primaryCta: defaultPrimaryCta("three-d", brief),
        primaryHref: firstStr(hero.primaryHref, "#reserva"),
        secondaryCta: defaultSecondaryCta("three-d", brief),
        secondaryHref: firstStr(hero.secondaryHref, "#especificacoes"),
        stage: {
          hint: "Arraste para girar • role para aproximar",
          controlsHint: "Toque nos acabamentos para trocar o material em tempo real.",
          fallbackPath: "assets/media/three-product-poster.png",
          fallbackAlt: "Poster ilustrativo do alto-falante Lumen One em acabamento grafite",
          finishes: arr(hero.finishes).length > 0 ? hero.finishes : [
            { id: "areia", name: "Areia", color: "#D8CFC0", metalness: 0.25, roughness: 0.6, materialId: "productbody" },
            { id: "grafite", name: "Grafite", color: "#2F3236", metalness: 0.55, roughness: 0.38, materialId: "productbody" },
            { id: "musgo", name: "Musgo", color: "#3F5145", metalness: 0.35, roughness: 0.5, materialId: "productbody" },
          ],
        },
        points: arr(hero.points).length > 0 ? hero.points : ["Som 360°", "Luz ambiente ajustável", "Alumínio usinado"],
        priceLabel: firstStr(hero.priceLabel, offer.price, "R$ 1.290"),
        priceNote: firstStr(hero.priceNote, offer.priceNote, "Reserva sem cobrança agora"),
      },
    }),
    section({
      id: "destaques", type: "value-strip", variant: "gallery-strip", label: "Destaques objetivos do produto",
      purpose: "Resumir os três atributos que definem a experiência",
      props: {
        items: arr(c.capabilities).length > 0 ? c.capabilities : [
          { title: "Som que preenche a mesa", body: "Driver de 70 mm com difusor em cone e resposta equilibrada para voz e música." },
          { title: "Luz que acompanha a hora", body: "De 2200K a 4000K, com intensidade em oito passos e memória do último ajuste." },
          { title: "Controles que você entende", body: "Aro de volume, toque central e botão físico de microfone. Sem menu escondido." },
        ],
      },
    }),
    section({
      id: "design", type: "showcase", variant: "gallery-split", label: "Design, matéria e presença", anchor: "design",
      purpose: "Explicar escolhas de design e uso no espaço doméstico",
      props: {
        eyebrow: firstStr(c.design?.eyebrow, "Desenho industrial"),
        title: firstStr(c.design?.title, "Feito para ficar à vista, não escondido atrás da TV."),
        body: firstStr(c.design?.body, "O corpo cilíndrico em alumínio recebe um tecido acústico cinza-mescla na metade inferior e uma cúpula de policarbonato leitoso no topo, por onde a luz se difunde. A base em silicone evita deslizamento e marcação na madeira."),
        points: arr(c.design?.points).length > 0 ? c.design.points : [
          { title: "Acabamento fosco", body: "Anodização suave ao toque, disponível em Areia, Grafite e Musgo." },
          { title: "Cabo têxtil trançado", body: "Dois metros, saída traseira e plugue USB-C." },
          { title: "Peso equilibrado", body: "1,1 kg e base antiderrapante para ajustes de volume com uma mão." },
        ],
        imagePath: "assets/media/three-product-detail.png",
        imageAlt: "Detalhe editorial do tecido acústico e da luz do Lumen One",
      },
    }),
    section({
      id: "especificacoes", type: "specs", variant: "gallery-table", label: "Especificações técnicas", anchor: "especificacoes",
      purpose: "Dar dados técnicos completos para compradores comparativos",
      props: {
        eyebrow: "Ficha técnica",
        title: "Tudo o que você precisa saber antes de reservar.",
        items: arr(specs.items).length > 0 ? specs.items : [
          { label: "Alto-falante", value: "Driver full-range de 70 mm" },
          { label: "Resposta de frequência", value: "55 Hz – 20 kHz" },
          { label: "Microfones", value: "2 microfones com cancelamento de ruído" },
          { label: "Luz", value: "LED 2700K–4000K, 320 lm, dimmer em 8 passos" },
          { label: "Conectividade", value: "Bluetooth 5.3, USB-C, entrada auxiliar 3,5 mm" },
          { label: "Dimensões", value: "18 cm de altura × 12 cm de diâmetro" },
          { label: "Peso", value: "1,1 kg" },
          { label: "Consumo em repouso", value: "0,8 W" },
        ],
        footnote: firstStr(specs.footnote, "Especificações da unidade de pré-produção; alterações serão comunicadas antes da confirmação."),
      },
    }),
    section({
      id: "recursos", type: "features", variant: "gallery-bento", label: "Recursos de uso diário",
      purpose: "Detalhar recursos práticos sem excesso de seções",
      props: {
        eyebrow: firstStr(features.eyebrow, "No dia a dia"),
        title: firstStr(features.title, "Pequenos gestos que evitam três aplicativos."),
        intro: firstStr(features.intro, "Os controles e a luz foram pensados para uso noturno e para quem divide a mesa com outras pessoas."),
        items: arr(features.items).length > 0 ? features.items : [
          { id: "f1", title: "Toque para pausar", body: "Um toque no topo pausa a música; pressionar por dois segundos desliga o microfone.", tag: "Controle" },
          { id: "f2", title: "Modo mesa de jantar", body: "Mantém luz suave e volume baixo quando o ambiente fica mais silencioso.", tag: "Cenas" },
          { id: "f3", title: "Entrada USB-C", body: "Funciona ligado o tempo todo; o modo bateria é opcional e dura até 6 horas.", tag: "Energia" },
          { id: "f4", title: "Privacidade física", body: "O microfone tem corte elétrico no botão traseiro, sem depender do software.", tag: "Privacidade" },
        ],
      },
    }),
    section({
      id: "comparacao", type: "comparison", variant: "gallery-matrix", label: "Decisões de projeto em contraste",
      purpose: "Diferenciar o produto de alternativas comuns sem atacar marcas",
      props: {
        eyebrow: firstStr(comparison.eyebrow, "Decisões de projeto"),
        title: firstStr(comparison.title, "O que priorizamos — e o que deixamos de fora de propósito."),
        rows: arr(comparison.rows).length > 0 ? comparison.rows : [
          { before: "Caixa de som escondida atrás de outros objetos", after: "Objeto pensado para ficar à vista na mesa" },
          { before: "Luz controlada só por aplicativo", after: "Controles físicos com memória de ajuste" },
          { before: "Cabo de energia visível e sem acabamento", after: "Cabo têxtil trançado e saída traseira" },
          { before: "Microfone sempre ativo por padrão", after: "Corte físico de microfone no botão traseiro" },
        ],
      },
    }),
    section({
      id: "reserva", type: "form", variant: "gallery-form", label: "Reserva do primeiro lote", anchor: "reserva",
      purpose: "Capturar reserva de compra com acabamento preferido e consentimento",
      props: {
        eyebrow: "Primeiro lote",
        title: firstStr(c.form?.title, "Reserve seu Lumen One sem pagar agora."),
        body: firstStr(c.form?.body, "Escolha o acabamento e deixe seus dados. Enviamos o link de confirmação com prazo e condições antes da abertura geral."),
        formId: "reserva",
        notes: arr(c.form?.notes).length > 0 ? c.form.notes : ["Reserva sem cobrança agora", "Link de confirmação antes da abertura geral", "Cancele a reserva em um clique"],
      },
    }),
    section({
      id: "perguntas", type: "faq", variant: "gallery-accordion", label: "Perguntas frequentes",
      purpose: "Responder dúvidas técnicas e de compra",
      props: {
        eyebrow: "Dúvidas",
        title: "Antes de reservar.",
        items: contentFaq(brief, [
          { question: "O Lumen One precisa de aplicativo?", answer: "Não. Volume, luz e microfone funcionam por controles físicos. O aplicativo é opcional para atualizações de firmware." },
          { question: "Funciona em 110 V e 220 V?", answer: "Sim. A fonte USB-C é bivolt e acompanha o cabo têxtil de dois metros." },
          { question: "Qual a diferença entre os acabamentos?", answer: "Apenas o tratamento de superfície do alumínio e o tecido acústico; som, luz e dimensões são idênticos." },
          { question: "A reserva tem custo?", answer: "Não. Você só confirma a compra quando receber o link com valor e prazo fechados." },
        ]),
      },
    }),
    section({
      id: "cta-final", type: "cta", variant: "gallery-band", label: "Chamada final para reserva",
      purpose: "Reconduzir ao formulário de reserva",
      props: {
        eyebrow: "Primeiro lote",
        title: firstStr(ctaTitle(brief), "Reserve o seu. Decida depois com calma."),
        primaryCta: "Reservar Lumen One",
        primaryHref: "#reserva",
        secondaryCta: whatsapp ? "Falar com o time" : "",
        secondaryHref: whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}` : "",
      },
    }),
  ];
  return sections;
}

function ctaTitle(brief: ExtractedBrief): string {
  return firstStr(rec(brief.content.cta).title);
}

// ---------------------------------------------------------------------------
// Forms, integrations, SEO defaults
// ---------------------------------------------------------------------------

function defaultForms(archetype: LandingArchetype, brief: ExtractedBrief): LandingForm[] {
  const privacyBase = "Usamos seus dados somente para responder a este contato e organizar o atendimento. Eles não são vendidos e você pode solicitar exclusão a qualquer momento.";
  const contact = pickContact(brief);
  const whatsappNumber = contactWhatsApp(brief);
  const contentForms = rec(rec(brief.content).forms);
  const consentLabel = "Concordo em receber contato sobre este pedido e li o aviso de privacidade.";
  switch (archetype) {
    case "saas":
      return [{
        id: "demo", name: "Agendar demonstração", mode: "lead",
        title: "Agende uma demonstração", description: "Conte o básico para prepararmos uma demonstração parecida com a sua operação.",
        steps: [{ id: "contato", title: "Seus dados", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name", maxLength: 120 },
          { name: "email", label: "E-mail profissional", type: "email", required: true, autocomplete: "email", maxLength: 160 },
          { name: "phone", label: "WhatsApp", type: "tel", required: false, autocomplete: "tel", maxLength: 40 },
          { name: "company", label: "Nome do negócio", type: "text", required: true, autocomplete: "organization", maxLength: 140 },
          { name: "volume", label: "Pedidos por dia", type: "select", required: false, options: [
            { value: "ate-30", label: "Até 30" }, { value: "30-100", label: "30 a 100" }, { value: "100-300", label: "100 a 300" }, { value: "300+", label: "Mais de 300" },
          ] },
        ] }],
        submitLabel: "Agendar demonstração", successTitle: "Recebemos seu pedido.",
        successMessage: "Vamos confirmar o melhor horário pelo e-mail ou WhatsApp informado.",
        consentLabel, privacyText: privacyBase,
        ...(whatsappNumber ? { whatsappNumber } : {}),
        source: "landing:saas-demo", assignSdr: true,
      }];
    case "restaurant":
      return [{
        id: "reserva", name: "Reserva de mesa", mode: "booking",
        title: "Reservar mesa", description: "Para grupos de até 6 pessoas. Confirmamos pelo WhatsApp.",
        steps: [{ id: "reserva", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "phone", label: "WhatsApp", type: "tel", required: true, autocomplete: "tel" },
          { name: "people", label: "Pessoas", type: "select", required: true, options: [
            { value: "1", label: "1 pessoa" }, { value: "2", label: "2 pessoas" }, { value: "3", label: "3 pessoas" }, { value: "4", label: "4 pessoas" }, { value: "5", label: "5 pessoas" }, { value: "6", label: "6 pessoas" },
          ] },
          { name: "date", label: "Data desejada", type: "text", required: false, placeholder: "Ex.: sexta, 20/06" },
          { name: "message", label: "Observações", type: "textarea", required: false, placeholder: "Restrições alimentares, horário preferido..." },
        ] }],
        submitLabel: "Enviar reserva", successTitle: "Reserva recebida.",
        successMessage: "Vamos confirmar disponibilidade e horário pelo WhatsApp.",
        consentLabel, privacyText: privacyBase, source: "landing:restaurant-reserva", assignSdr: true,
      }];
    case "launch":
      return [{
        id: "waitlist", name: "Lista de espera", mode: "waitlist",
        title: "Entrar na lista de espera", description: "Sem cobrança agora. Você recebe primeiro as condições da primeira edição.",
        steps: [{ id: "lista", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "email", label: "E-mail", type: "email", required: true, autocomplete: "email" },
          { name: "city", label: "Cidade (opcional)", type: "text", required: false, autocomplete: "address-level2" },
        ] }],
        submitLabel: "Entrar na lista", successTitle: "Você está na lista.",
        successMessage: "Enviamos a confirmação para o seu e-mail. Nenhuma cobrança foi feita.",
        consentLabel, privacyText: privacyBase, source: "landing:launch-waitlist", assignSdr: true,
      }];
    case "lead-capture":
      return [{
        id: "agendamento", name: "Agendamento de avaliação", mode: "booking",
        title: "Agende sua avaliação", description: "Duas etapas rápidas. Confirmamos pelo WhatsApp.",
        steps: [
          { id: "interesse", title: "O que você gostaria de conversar?", fields: [
            { name: "interest", label: "Assunto principal", type: "radio", required: true, options: [
              { value: "avaliacao", label: "Avaliação geral do sorriso" },
              { value: "estetica", label: "Estética dental (facetas, lentes, clareamento)" },
              { value: "implantes", label: "Implantes e reabilitação" },
              { value: "duvida", label: "Ainda tenho dúvidas" },
            ] },
            { name: "timing", label: "Quando gostaria de começar?", type: "select", required: false, options: [
              { value: "sem-pressa", label: "Sem pressa, quero entender melhor" },
              { value: "proximos-meses", label: "Nos próximos meses" },
              { value: "breve", label: "O quanto antes" },
            ] },
          ] },
          { id: "contato", title: "Como podemos falar com você?", fields: [
            { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
            { name: "phone", label: "WhatsApp", type: "tel", required: true, autocomplete: "tel" },
            { name: "email", label: "E-mail (opcional)", type: "email", required: false, autocomplete: "email" },
            { name: "preferredTime", label: "Melhor horário para contato", type: "select", required: false, options: [
              { value: "manha", label: "Manhã" }, { value: "tarde", label: "Tarde" }, { value: "qualquer", label: "Qualquer horário" },
            ] },
            { name: "message", label: "Quer contar algo antes?", type: "textarea", required: false },
          ] },
        ],
        submitLabel: "Quero agendar", successTitle: "Recebemos seu pedido de agendamento.",
        successMessage: "Vamos entrar em contato pelo WhatsApp para confirmar o melhor horário.",
        consentLabel, privacyText: privacyBase, ...(whatsappNumber ? { whatsappNumber } : {}),
        source: "landing:lead-capture", assignSdr: true,
      }];
    case "agency":
      return [{
        id: "contato", name: "Contato do estúdio", mode: "contact",
        title: "Fale com o estúdio", description: "Contexto mínimo para entendermos se faz sentido conversar.",
        steps: [{ id: "contato", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "email", label: "E-mail", type: "email", required: true, autocomplete: "email" },
          { name: "company", label: "Marca / empresa", type: "text", required: true },
          { name: "stage", label: "Momento da marca", type: "select", required: false, options: [
            { value: "nova", label: "Marca nova" }, { value: "reposicionamento", label: "Precisa reposicionar" }, { value: "campanha", label: "Campanha ou lançamento" }, { value: "site", label: "Site ou landing page" },
          ] },
          { name: "message", label: "O que está travando hoje?", type: "textarea", required: true, placeholder: "Conte em poucas linhas..." },
        ] }],
        submitLabel: "Enviar contexto", successTitle: "Briefing recebido.",
        successMessage: "Respondemos em até dois dias úteis com próximos passos ou uma indicação honesta.",
        consentLabel, privacyText: privacyBase, source: "landing:agency-contato", assignSdr: true,
      }];
    case "digital-product":
      return [{
        id: "lista", name: "Lista de interesse", mode: "lead",
        title: "Receber o guia", description: "Deixe seu e-mail para receber o link de acesso e a confirmação.",
        steps: [{ id: "contato", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "email", label: "E-mail", type: "email", required: true, autocomplete: "email" },
        ] }],
        submitLabel: "Quero acessar", successTitle: "Tudo certo.",
        successMessage: "Enviamos para o seu e-mail as instruções de acesso ao Método Foco.",
        consentLabel, privacyText: privacyBase, source: "landing:digital-product", assignSdr: true,
      }];
    case "three-d":
      return [{
        id: "reserva", name: "Reserva Lumen One", mode: "waitlist",
        title: "Reservar Lumen One", description: "Sem cobrança agora. Escolha o acabamento e avisamos quando a confirmação abrir.",
        steps: [{ id: "reserva", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "email", label: "E-mail", type: "email", required: true, autocomplete: "email" },
          { name: "finish", label: "Acabamento preferido", type: "select", required: true, options: [
            { value: "areia", label: "Areia" }, { value: "grafite", label: "Grafite" }, { value: "musgo", label: "Musgo" }, { value: "indeciso", label: "Quero decidir depois" },
          ] },
          { name: "city", label: "Cidade", type: "text", required: false, autocomplete: "address-level2" },
        ] }],
        submitLabel: "Reservar sem pagar agora", successTitle: "Reserva registrada.",
        successMessage: "Você receberá o link de confirmação antes da abertura geral. Nada foi cobrado.",
        consentLabel, privacyText: privacyBase, source: "landing:three-d-reserva", assignSdr: true,
      }];
    default:
      return [{
        id: "contato", name: "Contato", mode: "contact",
        title: "Falar com o time", description: "Conte o que você precisa para direcionarmos o contato.",
        steps: [{ id: "contato", fields: [
          { name: "name", label: "Nome", type: "text", required: true, autocomplete: "name" },
          { name: "email", label: "E-mail", type: "email", required: true, autocomplete: "email" },
          { name: "message", label: "Mensagem", type: "textarea", required: true },
        ] }],
        submitLabel: "Enviar mensagem", successTitle: "Mensagem recebida.",
        successMessage: "Retornamos pelo e-mail informado em breve.",
        consentLabel, privacyText: privacyBase, source: "landing:contato", assignSdr: true,
      }];
  }
}

function mergeForms(defaults: LandingForm[], overridesRaw: unknown): LandingForm[] {
  const overrides = arr(overridesRaw).map((entry) => rec(entry));
  if (overrides.length === 0) return defaults;
  return defaults.map((form) => {
    const override = overrides.find((o) => firstStr(o.id) === form.id || firstStr(o.formId) === form.id);
    if (!override) return form;
    const merged = { ...form, ...override } as unknown as LandingForm;
    if (Array.isArray(override.steps)) merged.steps = override.steps as LandingFormStep[];
    return merged;
  }).concat(overrides.filter((o) => !defaults.some((form) => firstStr(o.id) === form.id || firstStr(o.formId) === form.id)).map((o) => normalizeForm(o, "contato")));
}

function normalizeField(raw: unknown, index: number): LandingField | null {
  const r = rec(raw);
  const name = firstStr(r.name, `field_${index + 1}`).replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40) || `field_${index + 1}`;
  const label = firstStr(r.label, name);
  const typeRaw = firstStr(r.type, "text").toLowerCase();
  const type = ["text", "email", "tel", "textarea", "select", "radio", "checkbox", "hidden"].includes(typeRaw) ? typeRaw as LandingField["type"] : "text";
  const field: LandingField = { name, label, type };
  if (r.required === true) field.required = true;
  if (str(r.placeholder)) field.placeholder = str(r.placeholder).slice(0, 120);
  if (str(r.autocomplete)) field.autocomplete = str(r.autocomplete).slice(0, 30);
  if (str(r.help)) field.help = str(r.help).slice(0, 240);
  if (num(r.maxLength)) field.maxLength = Math.round(clampNum(r.maxLength, 1, 2000, 200));
  if (Array.isArray(r.options)) {
    field.options = r.options.map((opt) => {
      if (typeof opt === "string") return { value: opt.slice(0, 80), label: opt.slice(0, 120) };
      const o = rec(opt);
      return { value: firstStr(o.value, o.label).slice(0, 80), label: firstStr(o.label, o.value).slice(0, 120) };
    }).filter((o) => o.value && o.label).slice(0, 24);
  }
  return field;
}

function normalizeForm(raw: unknown, fallbackId: string): LandingForm {
  const r = rec(raw);
  const modeRaw = firstStr(r.mode, "lead").toLowerCase();
  const mode = ["lead", "waitlist", "booking", "contact", "order"].includes(modeRaw) ? modeRaw as LandingForm["mode"] : "lead";
  const stepsInput = Array.isArray(r.steps) && r.steps.length > 0 ? r.steps : [{ id: "dados", fields: Array.isArray(r.fields) ? r.fields : [] }];
  const steps = stepsInput.slice(0, 4).map((entry, idx) => {
    const s = rec(entry);
    return {
      id: safeAnchor(s.id, `step-${idx + 1}`),
      ...(str(s.title) ? { title: str(s.title).slice(0, 120) } : {}),
      ...(str(s.description) ? { description: str(s.description).slice(0, 300) } : {}),
      fields: arr(s.fields).slice(0, LANDING_SECURITY_LIMITS.maxFieldsPerForm).map((f, i) => normalizeField(f, i)).filter((f): f is LandingField => Boolean(f)),
    };
  }).filter((step) => step.fields.length > 0);
  if (steps.length === 0) {
    steps.push({ id: "dados", fields: [{ name: "name", label: "Nome", type: "text", required: true }, { name: "email", label: "E-mail", type: "email", required: true }] });
  }
  const consentFieldPresent = steps.some((step) => step.fields.some((f) => f.type === "checkbox" && /consent|privacidade|aceite|concord/i.test(`${f.name} ${f.label}`)));
  if (!consentFieldPresent) {
    // Consent is rendered by the form footer as a required checkbox with explicit
    // privacy copy; it is not a free-form field the agent can silently remove.
  }
  return {
    id: safeAnchor(r.id, fallbackId),
    name: firstStr(r.name, "Formulário").slice(0, 120),
    mode,
    ...(str(r.title) ? { title: str(r.title).slice(0, 160) } : {}),
    ...(str(r.description) ? { description: str(r.description).slice(0, 500) } : {}),
    steps,
    submitLabel: firstStr(r.submitLabel, "Enviar").slice(0, 80),
    ...(str(r.backLabel) ? { backLabel: str(r.backLabel).slice(0, 60) } : {}),
    successTitle: firstStr(r.successTitle, "Recebemos seu contato.").slice(0, 120),
    successMessage: firstStr(r.successMessage, "Retornaremos em breve pelo canal informado.").slice(0, 400),
    consentLabel: firstStr(r.consentLabel, "Concordo em receber contato sobre este pedido e li o aviso de privacidade.").slice(0, 300),
    privacyText: firstStr(r.privacyText, "Usamos seus dados somente para responder a este contato. Não vendemos nem compartilhamos suas informações.").slice(0, 700),
    ...(externalUrlOrUndefined(r.privacyUrl) ? { privacyUrl: externalUrlOrUndefined(r.privacyUrl) } : {}),
    ...(firstStr(r.whatsappNumber) ? { whatsappNumber: firstStr(r.whatsappNumber).replace(/[^\d+]/g, "").slice(0, 20) } : {}),
    ...(str(r.whatsappMessage) ? { whatsappMessage: str(r.whatsappMessage).slice(0, 500) } : {}),
    ...(externalUrlOrUndefined(r.redirectUrl) ? { redirectUrl: externalUrlOrUndefined(r.redirectUrl) } : {}),
    ...(externalUrlOrUndefined(r.webhookUrl) ? { webhookUrl: externalUrlOrUndefined(r.webhookUrl) } : {}),
    ...(typeof r.assignSdr === "boolean" ? { assignSdr: r.assignSdr } : { assignSdr: true }),
    ...(str(r.source) ? { source: str(r.source).slice(0, 100) } : {}),
  };
}

function normalizeIntegrations(raw: unknown, forms: LandingForm[], archetype: LandingArchetype, brief: ExtractedBrief): LandingIntegrations {
  const r = rec(raw);
  const contact = pickContact(brief);
  const whatsappRaw = firstStr(r.whatsappNumber, contactWhatsApp(brief));
  const integrations: LandingIntegrations = {};
  if (whatsappRaw) integrations.whatsappNumber = whatsappRaw.replace(/[^\d+]/g, "").slice(0, 20);
  const defaultMsg = firstStr(r.whatsappMessage, r.defaultWhatsappMessage, contact.defaultWhatsappMessage, "Olá! Vim pela página e quero falar com o time.");
  if (defaultMsg) integrations.defaultWhatsappMessage = defaultMsg.slice(0, 500);
  if (str(r.whatsappMessage)) integrations.whatsappMessage = str(r.whatsappMessage).slice(0, 500);
  for (const key of ["checkoutUrl", "leadEndpoint", "eventsEndpoint", "webhookUrl", "crmWebhookUrl", "cdpWebhookUrl", "analyticsWebhookUrl"] as const) {
    const url = externalUrlOrUndefined(r[key]);
    if (url) integrations[key] = url;
  }
  if (str(r.ga4MeasurementId)) integrations.ga4MeasurementId = str(r.ga4MeasurementId).slice(0, 40);
  if (str(r.metaPixelId)) integrations.metaPixelId = str(r.metaPixelId).slice(0, 40);
  if (!integrations.checkoutUrl && archetype === "digital-product") {
    const url = externalUrlOrUndefined(brief.raw.checkoutUrl);
    if (url) integrations.checkoutUrl = url;
  }
  void forms;
  return integrations;
}

function buildSeo(input: {
  archetype: LandingArchetype;
  brief: ExtractedBrief;
  heroHeadline: string;
  heroSub: string;
  sections: LandingSection[];
}): LandingSeo {
  const { archetype, brief } = input;
  const seoRaw = { ...rec(brief.raw.seo), ...rec(rec(brief.raw.brief).seo) };
  const brand = brief.brandName;
  const product = brief.product || brief.offer || input.heroHeadline;
  const titleCandidate = firstStr(seoRaw.title, rec(brief.content.seo).title);
  let title = titleCandidate || `${brand} — ${input.heroHeadline}`.replace(/\s+/g, " ").trim();
  if (title.length > 60) title = `${title.slice(0, 57).trimEnd()}…`;
  let description = firstStr(seoRaw.description, rec(brief.content.seo).description, brief.valueProposition, input.heroSub);
  if (!description) description = `${brand}: ${input.heroHeadline}. ${brief.differentiators.slice(0, 2).join(". ")}`;
  description = description.replace(/\s+/g, " ").trim();
  if (description.length > 158) description = `${description.slice(0, 155).trimEnd()}…`;
  if (description.length < 80 && brief.differentiators.length > 0) {
    description = `${description} ${brief.differentiators.join(". ")}`.slice(0, 158);
  }
  const keywords = Array.from(new Set([
    ...stringList(seoRaw.keywords, 12),
    ...(brief.product ? [brief.product.toLowerCase().slice(0, 60)] : []),
    ...(brief.offer ? [brief.offer.toLowerCase().slice(0, 60)] : []),
    brand.toLowerCase(),
  ])).filter((k) => k.length >= 2).slice(0, 12);
  const seo: LandingSeo = {
    title,
    description,
    keywords,
    ...(externalUrlOrUndefined(seoRaw.canonical) ? { canonical: externalUrlOrUndefined(seoRaw.canonical) } : {}),
    ...(str(seoRaw.ogTitle) ? { ogTitle: str(seoRaw.ogTitle).slice(0, 100) } : {}),
    ...(str(seoRaw.ogDescription) ? { ogDescription: str(seoRaw.ogDescription).slice(0, 200) } : {}),
    twitterCard: "summary_large_image",
    robots: str(seoRaw.robots) || "index,follow",
    locale: brief.language === "en" ? "en_US" : brief.language === "es" ? "es_ES" : "pt_BR",
  };
  void archetype;
  return seo;
}

// ---------------------------------------------------------------------------
// Document construction and normalization
// ---------------------------------------------------------------------------

export interface LandingBuildInput {
  companyId?: string;
  brand?: BrandKit | null;
  archetype?: string;
  template?: string;
  prompt?: string;
  name?: string;
  brief?: Record<string, unknown>;
  palette?: Record<string, unknown>;
  fonts?: Record<string, unknown>;
  logoAssetId?: string;
  assets?: Array<Record<string, unknown>>;
  referenceAssetIds?: string[];
  referenceAnalysisId?: string | null;
  referenceGuidance?: Record<string, unknown> | null;
  clientId?: string | null;
  campaignId?: string | null;
}

export function detectArchetype(input: Record<string, unknown>): LandingArchetype {
  return resolveArchetype(input);
}

export function createLandingDocument(input: LandingBuildInput): LandingDocument {
  const rawInput = input as unknown as Record<string, unknown>;
  const briefRecord = rec(input.brief);
  const archetype = resolveArchetype({
    ...rawInput,
    brief: briefRecord,
  });
  const arche = archetype === "custom" ? "lead-capture" : archetype;
  const defaults = LANDING_ARCHEYPE_DEFAULTS[arche];
  const brief = extractBrief(rawInput, archetype, input.brand ?? null);

  const themeBase = defaults.theme;
  const palette = resolveLandingPalette(themeBase.palette, brief.palette);
  const fonts = resolveLandingFonts({ ...themeBase.fonts, ...brief.fonts }, defaults.fonts);
  const radii = { ...themeBase.radii };
  const themeRadii = rec(rec(brief.raw.brief).radii);
  if (themeRadii.card !== undefined) radii.card = clampNum(themeRadii.card, 0, 48, radii.card);
  if (themeRadii.button !== undefined) radii.button = clampNum(themeRadii.button, 0, 999, radii.button);
  if (themeRadii.input !== undefined) radii.input = clampNum(themeRadii.input, 0, 32, radii.input);
  if (themeRadii.image !== undefined) radii.image = clampNum(themeRadii.image, 0, 80, radii.image);
  const theme: LandingTheme = {
    palette,
    fonts,
    radii,
    maxWidth: themeBase.maxWidth,
    density: themeBase.density,
    motion: themeBase.motion,
    dark: themeBase.dark,
    texture: themeBase.texture,
  };
  const styleOverride = firstStr(rawInput.style, briefRecord.style).toLowerCase();
  if (styleOverride && /(quiet|calm|minimal|subtle|suave|minimalista)/.test(styleOverride)) theme.motion = "subtle";
  if (styleOverride && /(bold|ousad|expressiv|dramatic|cinemat)/.test(styleOverride)) theme.motion = "expressive";
  if (briefRecord.motion === "none" || briefRecord.animations === false) theme.motion = "none";
  const densityOverride = firstStr(briefRecord.density).toLowerCase();
  if (["airy", "balanced", "compact"].includes(densityOverride)) theme.density = densityOverride as LandingTheme["density"];

  let sections: LandingSection[];
  switch (archetype) {
    case "saas": sections = buildSaasSections(brief); break;
    case "restaurant": sections = buildRestaurantSections(brief); break;
    case "launch": sections = buildLaunchSections(brief); break;
    case "lead-capture": sections = buildLeadCaptureSections(brief); break;
    case "agency": sections = buildAgencySections(brief); break;
    case "digital-product": sections = buildDigitalProductSections(brief); break;
    case "three-d": sections = buildThreeDSections(brief); break;
    default: sections = buildLeadCaptureSections(brief); break;
  }
  // Optional section overrides from brief.sections (agents can remove/disable/reorder).
  const sectionOverridesRaw = rec(rec(briefRecord).sectionOverrides);
  const sectionOverrides = sectionOverridesRaw as Record<string, any>;
  if (Object.keys(sectionOverrides).length > 0) {
    sections = sections.map((entry) => {
      const o = rec(sectionOverrides[entry.id]);
      if (Object.keys(o).length === 0) return entry;
      return normalizeSection({ ...entry, ...o, props: { ...entry.props, ...rec(o.props) } }, entry.id, entry.type);
    });
    const orderValue = sectionOverrides.order ?? briefRecord.sectionOrder;
    const orderRaw = stringList(orderValue, 24);
    if (orderRaw.length > 0) {
      const byId = new Map(sections.map((s) => [s.id, s]));
      const ordered = orderRaw.map((id) => byId.get(id)).filter((s): s is LandingSection => Boolean(s));
      for (const s of sections) if (!ordered.includes(s)) ordered.push(s);
      sections = ordered;
    }
    const enabledMap = rec(sectionOverrides.enabled);
    if (Object.keys(enabledMap).length > 0) {
      sections = sections.map((s) => ({ ...s, enabled: enabledMap[s.id] === false ? false : true }));
    }
  }
  sections = sections.filter((s) => s.enabled !== false).slice(0, LANDING_SECURITY_LIMITS.maxSections);

  const formsRaw = rec(brief.content).forms;
  const forms = mergeForms(defaultForms(archetype, brief), Array.isArray(formsRaw) ? formsRaw : brief.raw.forms).map((form, i) => normalizeForm(form, `form-${i + 1}`));
  const integrations = normalizeIntegrations(
    { ...rec(brief.raw.integrations), ...rec(rec(brief.raw.brief).integrations), ...rec(rec(brief.content).integrations) },
    forms,
    archetype,
    brief,
  );
  const primaryAction = defaultPrimaryCta(archetype, brief);
  const secondaryAction = defaultSecondaryCta(archetype, brief);
  const heroSection = sections.find((s) => s.type === "hero");
  const heroProps = rec(heroSection?.props);
  const heroHeadline = firstStr(heroProps.headline, brief.valueProposition, "Uma proposta clara para o seu negócio");
  const heroSub = firstStr(heroProps.subheadline, brief.product, "Conheça a proposta, entenda o processo e dê o próximo passo com clareza.");
  const strategy = buildStrategy({ archetype, brief, sections, primaryAction, secondaryAction, fallbackObjective: defaults.defaultGoal });
  if (input.referenceAnalysisId || input.referenceGuidance) {
    const guidance = rec(input.referenceGuidance);
    const summary = firstStr(guidance.summary, guidance.analysisId);
    strategy.references.push(`Análise de referência ${input.referenceAnalysisId ?? ""}${summary ? `: ${summary.slice(0, 200)}` : ""}`.trim());
    const techniques = stringList(guidance.learnFrom ?? guidance.techniques, 6);
    if (techniques.length > 0) strategy.croPrinciples.push(...techniques.map((t) => `Técnica adaptada da referência (original, sem cópia): ${t}`).slice(0, 3));
  }
  const seo = buildSeo({ archetype, brief, heroHeadline, heroSub, sections });
  const artDirection: LandingArtDirection = {
    ...defaults.artDirection,
    avoid: [
      "gradientes decorativos sem função",
      "excesso de cards e três colunas repetidas",
      "border-radius em todos os elementos",
      "sombras decorativas empilhadas",
      "ícones sem propósito",
      "clichês de copy genérica",
      "provas, números ou depoimentos inventados",
    ],
    antiSlop: [...LANDING_ANTI_SLOP_RULES],
  };
  if (brief.references.length > 0) {
    artDirection.imagery = `${artDirection.imagery}. Referências citadas no briefing (usadas apenas como princípios, não copiadas): ${brief.references.slice(0, 4).join(", ")}`;
  }
  const content = rec(brief.content);
  const generatedAssets = buildLandingAssetPlans({
    archetype,
    brandName: brief.brandName,
    product: brief.product,
    headline: heroHeadline,
    palette,
    fonts,
    content,
    material: pickMaterialName(content),
  });
  const assets: LandingAssetRef[] = generatedAssets.map((plan) => ({
    path: plan.path,
    filename: plan.filename,
    contentType: "image/png",
    role: plan.role,
    alt: plan.alt,
    width: plan.width,
    height: plan.height,
    generated: true,
  }));
  // Explicit asset library refs from brief take precedence over generated placeholders.
  const explicitAssets = brief.assets;
  const usedExplicit: Array<{ path: string; role: string }> = [];
  for (const entry of explicitAssets) {
    const id = firstStr(entry.assetId, entry.id);
    const role = firstStr(entry.role, "media");
    if (!id) continue;
    if (role === "hero" || role === "product" || role === "logo" || role === "media") {
      const path = firstStr(entry.path) || (role === "logo" ? "assets/brand/logo-provided.png" : `assets/media/${role}-provided.png`);
      usedExplicit.push({ path, role });
    }
  }
  if (brief.logoAssetId) {
    const existing = assets.find((a) => a.role === "logo");
    if (existing) {
      existing.generated = false;
    }
  }
  void usedExplicit;
  const now = new Date().toISOString();
  const doc: LandingDocument = {
    schema: LANDING_SCHEMA,
    name: firstStr(input.name, briefRecord.name, `${brief.brandName} — Landing Page`).slice(0, 160),
    archetype,
    language: brief.language,
    brandName: brief.brandName,
    brandTone: brief.tone,
    theme,
    artDirection,
    strategy,
    sections,
    forms,
    integrations,
    abTests: [],
    seo,
    assets,
    settings: {
      stickyCta: ["lead-capture", "restaurant", "digital-product", "three-d", "launch"].includes(archetype),
      showSkipLink: true,
      animations: theme.motion !== "none",
      parallax: theme.motion === "expressive" && theme.density !== "compact",
      cookieConsent: false,
    },
    scene3d: null,
    ...(Object.keys(brief.contact).length > 0 ? { contact: safeRecord(brief.contact) as JsonObject } : {}),
    createdAt: now,
    updatedAt: now,
  };
  doc.strategy.assumptions = brief.assumptions;
  doc.updatedAt = now;
  doc.createdAt = now;
  const normalized = normalizeLandingDocument(doc);
  normalized.sourceHash = hashLandingDocument(normalized);
  return normalized;
}

function pickMaterialName(content: Record<string, unknown>): string {
  const hero = rec(content.hero);
  return firstStr(hero.material, rec(content.offer).material, "alumínio");
}

function normalizeSection(raw: unknown, fallbackId: string, fallbackType = "showcase"): LandingSection {
  const r = rec(raw);
  const typeRaw = firstStr(r.type, fallbackType).toLowerCase();
  const type = (LANDING_SECTION_TYPES as readonly string[]).includes(typeRaw) ? typeRaw : fallbackType;
  const id = safeAnchor(r.id, fallbackId);
  const props = safeRecord(r.props, 0) as JsonObject;
  const sectionOut: LandingSection = {
    id,
    type,
    variant: safeAnchor(r.variant, "default").replace(/-/g, "-").slice(0, 40),
    label: firstStr(r.label, type).slice(0, 120),
    purpose: firstStr(r.purpose, "Seção da página com função estratégica definida no briefing.").slice(0, 260),
    props: props && typeof props === "object" ? props : {},
  };
  if (str(r.anchor)) sectionOut.anchor = safeAnchor(r.anchor, "secao");
  if (r.enabled === false) sectionOut.enabled = false;
  return sectionOut;
}

export function normalizeLandingDocument(input: unknown, defaults: Partial<LandingDocument> = {}): LandingDocument {
  const raw = rec(input);
  const archetypeRaw = firstStr(raw.archetype, defaults.archetype, "lead-capture");
  const archetype = (LANDING_ARCHETYPES as readonly string[]).includes(archetypeRaw) ? archetypeRaw as LandingArchetype : "lead-capture";
  const arcDefaults = LANDING_ARCHEYPE_DEFAULTS[archetype === "custom" ? "lead-capture" : archetype];
  const themeRaw = rec(raw.theme);
  const paletteBase = defaults.theme?.palette ?? arcDefaults.theme.palette;
  const palette = resolveLandingPalette(paletteBase, rec(themeRaw.palette));
  const fontsBase = defaults.theme?.fonts ?? arcDefaults.theme.fonts;
  const fontsRaw = rec(themeRaw.fonts);
  const fonts = resolveLandingFonts(fontsRaw, fontsBase);
  const radiiRaw = rec(themeRaw.radii);
  const radiiBase = defaults.theme?.radii ?? arcDefaults.theme.radii;
  const radii: LandingRadii = {
    card: clampNum(radiiRaw.card, 0, 48, radiiBase.card),
    button: clampNum(radiiRaw.button, 0, 999, radiiBase.button),
    input: clampNum(radiiRaw.input, 0, 32, radiiBase.input),
    image: clampNum(radiiRaw.image, 0, 80, radiiBase.image),
  };
  const densityRaw = firstStr(themeRaw.density);
  const motionRaw = firstStr(themeRaw.motion);
  const textureRaw = firstStr(themeRaw.texture);
  const theme: LandingTheme = {
    palette,
    fonts,
    radii,
    maxWidth: Math.round(clampNum(themeRaw.maxWidth, 960, 1600, defaults.theme?.maxWidth ?? arcDefaults.theme.maxWidth)),
    density: ["airy", "balanced", "compact"].includes(densityRaw) ? densityRaw as LandingTheme["density"] : (defaults.theme?.density ?? arcDefaults.theme.density),
    motion: ["none", "subtle", "expressive"].includes(motionRaw) ? motionRaw as LandingTheme["motion"] : (defaults.theme?.motion ?? arcDefaults.theme.motion),
    dark: typeof themeRaw.dark === "boolean" ? themeRaw.dark : (defaults.theme?.dark ?? arcDefaults.theme.dark),
    texture: ["none", "grain", "grid", "paper", "noise"].includes(textureRaw) ? textureRaw as LandingTheme["texture"] : (defaults.theme?.texture ?? arcDefaults.theme.texture),
  };
  const sections = arr(raw.sections).slice(0, LANDING_SECURITY_LIMITS.maxSections).map((entry, idx) => normalizeSection(entry, `section-${idx + 1}`));
  if (sections.length === 0) {
    sections.push(normalizeSection({ id: "hero", type: "hero", variant: "default", label: "Abertura", purpose: "Apresentar a proposta principal", props: { headline: "Sua proposta", subheadline: "Uma página clara para o seu negócio." } }, "hero", "hero"));
  }
  const seenIds = new Set<string>();
  const cleanSections: LandingSection[] = [];
  for (const s of sections) {
    let id = s.id;
    let suffix = 2;
    while (seenIds.has(id)) { id = `${s.id}-${suffix}`; suffix += 1; }
    seenIds.add(id);
    cleanSections.push(id === s.id ? s : { ...s, id });
  }
  const forms = arr(raw.forms).slice(0, LANDING_SECURITY_LIMITS.maxForms).map((entry, idx) => normalizeForm(entry, `form-${idx + 1}`));
  const strategyRaw = rec(raw.strategy);
  const strategy: LandingStrategy = {
    objective: firstStr(strategyRaw.objective, defaults.strategy?.objective, "Converter visitantes em contatos qualificados").slice(0, 600),
    campaign: firstStr(strategyRaw.campaign, defaults.strategy?.campaign, "Campanha principal").slice(0, 200),
    channel: firstStr(strategyRaw.channel, defaults.strategy?.channel, "tráfego pago e busca orgânica").slice(0, 200),
    audience: firstStr(strategyRaw.audience, defaults.strategy?.audience, "").slice(0, 600),
    persona: firstStr(strategyRaw.persona, defaults.strategy?.persona, "").slice(0, 600),
    product: firstStr(strategyRaw.product, defaults.strategy?.product, "").slice(0, 600),
    valueProposition: firstStr(strategyRaw.valueProposition, defaults.strategy?.valueProposition, "").slice(0, 800),
    positioning: firstStr(strategyRaw.positioning, defaults.strategy?.positioning, "").slice(0, 600),
    differentiators: stringList(strategyRaw.differentiators ?? defaults.strategy?.differentiators, 12),
    objections: arr(strategyRaw.objections ?? defaults.strategy?.objections).map((entry) => {
      const o = rec(entry);
      return { objection: firstStr(o.objection).slice(0, 400), answer: firstStr(o.answer).slice(0, 800) };
    }).filter((o) => o.objection && o.answer).slice(0, 12),
    journey: arr(strategyRaw.journey ?? defaults.strategy?.journey).map((entry) => {
      const j = rec(entry);
      return { stage: firstStr(j.stage).slice(0, 120), message: firstStr(j.message).slice(0, 400), action: firstStr(j.action).slice(0, 200) };
    }).filter((j) => j.stage).slice(0, 8),
    narrative: arr(strategyRaw.narrative ?? defaults.strategy?.narrative).map((entry) => {
      const n = rec(entry);
      return { act: firstStr(n.act).slice(0, 80), title: firstStr(n.title).slice(0, 160), message: firstStr(n.message).slice(0, 400), emotion: firstStr(n.emotion).slice(0, 160) };
    }).filter((n) => n.act || n.title).slice(0, 10),
    informationArchitecture: arr(strategyRaw.informationArchitecture ?? defaults.strategy?.informationArchitecture).map((entry) => {
      const ia = rec(entry);
      return { sectionId: firstStr(ia.sectionId), sectionType: firstStr(ia.sectionType), purpose: firstStr(ia.purpose).slice(0, 300), kpi: firstStr(ia.kpi).slice(0, 180) };
    }).filter((ia) => ia.sectionId || ia.sectionType).slice(0, 30),
    conversion: {
      primaryAction: firstStr(rec(strategyRaw.conversion).primaryAction, defaults.strategy?.conversion.primaryAction, "Falar com o time").slice(0, 120),
      secondaryAction: firstStr(rec(strategyRaw.conversion).secondaryAction, defaults.strategy?.conversion.secondaryAction, "Saber mais").slice(0, 120),
      frictionReducers: stringList(rec(strategyRaw.conversion).frictionReducers ?? defaults.strategy?.conversion.frictionReducers, 10),
      riskReversal: firstStr(rec(strategyRaw.conversion).riskReversal, defaults.strategy?.conversion.riskReversal, "").slice(0, 500),
      urgencyPolicy: firstStr(rec(strategyRaw.conversion).urgencyPolicy, defaults.strategy?.conversion.urgencyPolicy, "Sem escassez inventada.").slice(0, 300),
    },
    croPrinciples: stringList(strategyRaw.croPrinciples ?? defaults.strategy?.croPrinciples, 12),
    seoKeywords: stringList(strategyRaw.seoKeywords ?? defaults.strategy?.seoKeywords, 20),
    assumptions: stringList(strategyRaw.assumptions ?? defaults.strategy?.assumptions, 12),
    references: stringList(strategyRaw.references ?? defaults.strategy?.references, 12),
  };
  const adRaw = rec(raw.artDirection);
  const adBase = defaults.artDirection ?? arcDefaults.artDirection;
  const artDirection: LandingArtDirection = {
    id: firstStr(adRaw.id, adBase.id),
    name: firstStr(adRaw.name, adBase.name).slice(0, 120),
    mood: firstStr(adRaw.mood, adBase.mood).slice(0, 300),
    layout: firstStr(adRaw.layout, adBase.layout).slice(0, 500),
    typography: firstStr(adRaw.typography, adBase.typography).slice(0, 400),
    motion: firstStr(adRaw.motion, adBase.motion).slice(0, 400),
    imagery: firstStr(adRaw.imagery, adBase.imagery).slice(0, 500),
    density: firstStr(adRaw.density, adBase.density).slice(0, 80),
    avoid: stringList(adRaw.avoid ?? (adBase as Partial<LandingArtDirection>).avoid, 16),
    antiSlop: stringList(adRaw.antiSlop ?? (adBase as Partial<LandingArtDirection>).antiSlop ?? LANDING_ANTI_SLOP_RULES, 24),
    referencePlatforms: stringList(adRaw.referencePlatforms ?? adBase.referencePlatforms, 8),
    originality: firstStr(adRaw.originality, adBase.originality).slice(0, 400),
  };
  const seoRaw = rec(raw.seo);
  const title = firstStr(seoRaw.title, defaults.seo?.title, "Landing Page").slice(0, LANDING_SECURITY_LIMITS.maxTitleLength);
  const description = firstStr(seoRaw.description, defaults.seo?.description, "").slice(0, LANDING_SECURITY_LIMITS.maxDescriptionLength);
  const seo: LandingSeo = {
    title,
    description,
    keywords: stringList(seoRaw.keywords ?? defaults.seo?.keywords, 16),
    ...(externalUrlOrUndefined(seoRaw.canonical) ? { canonical: externalUrlOrUndefined(seoRaw.canonical) } : {}),
    ...(str(seoRaw.ogTitle) ? { ogTitle: str(seoRaw.ogTitle).slice(0, 100) } : {}),
    ...(str(seoRaw.ogDescription) ? { ogDescription: str(seoRaw.ogDescription).slice(0, 200) } : {}),
    ...(str(seoRaw.ogImagePath) && /^assets\/[A-Za-z0-9._/-]+$/.test(str(seoRaw.ogImagePath)) ? { ogImagePath: str(seoRaw.ogImagePath) } : {}),
    twitterCard: seoRaw.twitterCard === "summary" ? "summary" : "summary_large_image",
    robots: firstStr(seoRaw.robots, "index,follow").slice(0, 80),
    locale: firstStr(seoRaw.locale, defaults.seo?.locale, "pt_BR").slice(0, 12),
  };
  const assets = arr(raw.assets).slice(0, LANDING_SECURITY_LIMITS.maxAssets).map((entry) => normalizeAssetRef(entry)).filter((a): a is LandingAssetRef => Boolean(a));
  const integrationsRaw = rec(raw.integrations);
  const integrations: LandingIntegrations = {};
  const wa = firstStr(integrationsRaw.whatsappNumber).replace(/[^\d+]/g, "");
  if (wa) integrations.whatsappNumber = wa.slice(0, 20);
  for (const key of ["whatsappMessage", "defaultWhatsappMessage"] as const) {
    if (str(integrationsRaw[key])) (integrations as unknown as Record<string, unknown>)[key] = str(integrationsRaw[key]).slice(0, 500);
  }
  for (const key of ["checkoutUrl", "leadEndpoint", "eventsEndpoint", "webhookUrl", "crmWebhookUrl", "cdpWebhookUrl", "analyticsWebhookUrl"] as const) {
    const url = externalUrlOrUndefined(integrationsRaw[key]);
    if (url) integrations[key] = url;
  }
  for (const key of ["ga4MeasurementId", "metaPixelId"] as const) {
    if (str(integrationsRaw[key])) integrations[key] = str(integrationsRaw[key]).slice(0, 40);
  }
  const abTests = arr(raw.abTests).slice(0, LANDING_SECURITY_LIMITS.maxAbTests).map((entry) => normalizeAbTest(entry)).filter((t): t is LandingAbTest => Boolean(t));
  const settingsRaw = rec(raw.settings);
  const settings: LandingSettings = {
    stickyCta: typeof settingsRaw.stickyCta === "boolean" ? settingsRaw.stickyCta : (defaults.settings?.stickyCta ?? false),
    showSkipLink: settingsRaw.showSkipLink !== false,
    animations: settingsRaw.animations !== false && theme.motion !== "none",
    parallax: settingsRaw.parallax !== false && theme.motion === "expressive",
    cookieConsent: settingsRaw.cookieConsent === true,
    ...(settingsRaw.showPreviewBadge === true ? { showPreviewBadge: true } : {}),
  };
  const now = new Date().toISOString();
  const doc: LandingDocument = {
    schema: LANDING_SCHEMA,
    name: firstStr(raw.name, defaults.name, "Landing Page").slice(0, 160),
    archetype,
    language: firstStr(raw.language, defaults.language, "pt-BR").slice(0, 12),
    brandName: firstStr(raw.brandName, defaults.brandName, arcDefaults.defaultBrand).slice(0, 120),
    brandTone: firstStr(raw.brandTone, defaults.brandTone, "").slice(0, 200),
    theme,
    artDirection,
    strategy,
    sections: cleanSections,
    forms,
    integrations,
    abTests,
    seo,
    assets,
    settings,
    ...(raw.scene3d && typeof raw.scene3d === "object" ? { scene3d: JSON.parse(JSON.stringify(raw.scene3d)) as JsonObject } : {}),
    ...(raw.contact && typeof raw.contact === "object" ? { contact: safeRecord(raw.contact) as JsonObject } : {}),
    ...(str(raw.createdAt) ? { createdAt: str(raw.createdAt) } : (defaults.createdAt ? { createdAt: defaults.createdAt } : { createdAt: now })),
    updatedAt: now,
    ...(str(raw.sourceHash) && /^[0-9a-f]{64}$/i.test(str(raw.sourceHash))
      ? { sourceHash: str(raw.sourceHash).toLowerCase() }
      : (typeof defaults.sourceHash === "string" && /^[0-9a-f]{64}$/i.test(defaults.sourceHash) ? { sourceHash: defaults.sourceHash.toLowerCase() } : {})),
  };
  const security = scanLandingSecurity(doc);
  if (!security.ok) {
    throw new CreativeError("landing_unsafe", `Landing page rejeitada pela varredura de segurança: ${security.findings.filter((f) => f.severity === "error").map((f) => f.message).join("; ")}`, { findings: security.findings });
  }
  return doc;
}

function normalizeAssetRef(raw: unknown): LandingAssetRef | null {
  const r = rec(raw);
  let p = firstStr(r.path).replace(/^\/+/, "");
  if (!p || p.includes("..") || p.includes("\0")) return null;
  if (!/^assets\/[A-Za-z0-9._/-]+$/.test(p)) return null;
  const filename = firstStr(r.filename, p.split("/").pop() ?? "asset").slice(0, 160);
  let contentType = firstStr(r.contentType, "application/octet-stream");
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(contentType)) contentType = "application/octet-stream";
  const ref: LandingAssetRef = {
    path: p,
    filename,
    contentType,
    role: firstStr(r.role, "media").slice(0, 40),
    alt: firstStr(r.alt, "").slice(0, 220),
  };
  if (str(r.assetId)) ref.assetId = str(r.assetId);
  if (num(r.width)) ref.width = Math.round(clampNum(r.width, 1, 20000, 1));
  if (num(r.height)) ref.height = Math.round(clampNum(r.height, 1, 20000, 1));
  if (str(r.sha256) && /^[0-9a-f]{64}$/i.test(str(r.sha256))) ref.sha256 = str(r.sha256).toLowerCase();
  if (r.generated === true) ref.generated = true;
  return ref;
}

function normalizeAbTest(raw: unknown): LandingAbTest | null {
  const r = rec(raw);
  const id = safeAnchor(r.id, "ab-test").slice(0, 60);
  const variants: LandingAbVariant[] = arr(r.variants).map((entry, idx) => {
    const v = rec(entry);
    return {
      id: safeAnchor(v.id, idx === 0 ? "a" : `v${idx + 1}`).slice(0, 20),
      name: firstStr(v.name, idx === 0 ? "Controle" : `Variação ${idx + 1}`).slice(0, 80),
      weight: clampNum(v.weight, 0, 100, idx === 0 ? 50 : 50),
      changes: arr(v.changes).map((c) => (typeof c === "object" && c !== null ? { op: safeRecord(rec(c).op ?? c) as Record<string, unknown> } : null)).filter((c): c is { op: Record<string, unknown> } => Boolean(c)),
    };
  }).slice(0, 4);
  if (variants.length < 2) return null;
  const statusRaw = firstStr(r.status, "draft");
  const test: LandingAbTest = {
    id,
    name: firstStr(r.name, "Teste A/B").slice(0, 120),
    hypothesis: firstStr(r.hypothesis, "Uma variação de mensagem/CTA aumenta a conversão principal.").slice(0, 400),
    metric: firstStr(r.metric, "lead_submit").slice(0, 60),
    status: ["draft", "running", "completed"].includes(statusRaw) ? statusRaw as LandingAbTest["status"] : "draft",
    variants,
    createdAt: firstStr(r.createdAt, new Date().toISOString()),
    updatedAt: firstStr(r.updatedAt, new Date().toISOString()),
  };
  if (Array.isArray(r.results)) {
    test.results = r.results.map((entry) => {
      const x = rec(entry);
      return { variant: firstStr(x.variant, "a"), visitors: Math.max(0, Math.round(clampNum(x.visitors, 0, 1e9, 0))), conversions: Math.max(0, Math.round(clampNum(x.conversions, 0, 1e9, 0))) };
    });
  }
  if (r.evaluation && typeof r.evaluation === "object") test.evaluation = safeRecord(r.evaluation) as JsonObject;
  return test;
}

// ---------------------------------------------------------------------------
// Security scan
// ---------------------------------------------------------------------------

export interface LandingSecurityFinding {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  path?: string;
}

const LANDING_FORBIDDEN_CONTENT: Array<{ pattern: RegExp; code: string; message: string }> = [
  { pattern: /<\s*script\b/i, code: "script_tag", message: "Conteúdo editável não pode conter tags <script>" },
  { pattern: /<\s*iframe\b/i, code: "iframe_tag", message: "Conteúdo editável não pode conter <iframe>" },
  { pattern: /<\s*object\b|<\s*embed\b/i, code: "embed_tag", message: "Conteúdo editável não pode conter <object>/<embed>" },
  { pattern: /\bon[a-z]+\s*=/i, code: "inline_handler", message: "Conteúdo editável não pode conter handlers inline (on*=)" },
  { pattern: /javascript\s*:/i, code: "javascript_url", message: "URLs javascript: são proibidas" },
  { pattern: /data\s*:\s*text\/html/i, code: "data_html_url", message: "URLs data:text/html são proibidas" },
  { pattern: /__tauri__|__tauri_internals__|window\.__TAURI/i, code: "tauri_api", message: "Conteúdo não pode referenciar APIs privilegiadas do Tauri" },
  { pattern: /\brequire\s*\(|child_process|process\.env|node:fs/i, code: "node_escape", message: "Conteúdo não pode referenciar APIs de Node/processo" },
  { pattern: /<\s*base\b/i, code: "base_tag", message: "Tag <base> é proibida" },
  { pattern: /\bsrcdoc\s*=/i, code: "srcdoc", message: "Atributo srcdoc é proibido" },
];

function scanStrings(value: unknown, path: string, findings: LandingSecurityFinding[], depth = 0): void {
  if (typeof value === "string") {
    for (const rule of LANDING_FORBIDDEN_CONTENT) {
      if (rule.pattern.test(value)) {
        findings.push({ code: rule.code, severity: "error", message: rule.message, path });
      }
    }
    if (/url\s*\(\s*['"]?\s*(?:https?:)?\/\//i.test(value)) {
      findings.push({ code: "external_css_url", severity: "error", message: "CSS com URL externa não é permitido", path });
    }
    return;
  }
  if (depth > 8 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((entry, idx) => scanStrings(entry, `${path}[${idx}]`, findings, depth + 1));
    return;
  }
  if (typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      scanStrings(entry, path ? `${path}.${key}` : key, findings, depth + 1);
    }
  }
}

export function scanLandingSecurity(input: LandingDocument | Record<string, unknown>): { ok: boolean; findings: LandingSecurityFinding[]; scannedAt: string } {
  const findings: LandingSecurityFinding[] = [];
  const doc = rec(input);
  const contentToScan = {
    sections: doc.sections,
    forms: doc.forms,
    integrations: doc.integrations,
    seo: doc.seo,
    strategy: doc.strategy,
    artDirection: doc.artDirection,
    theme: doc.theme,
    assets: doc.assets,
    abTests: doc.abTests,
  };
  scanStrings(contentToScan, "", findings);
  // URL allowlist checks
  const integrations = rec(doc.integrations);
  for (const key of ["checkoutUrl", "leadEndpoint", "eventsEndpoint", "webhookUrl", "crmWebhookUrl", "cdpWebhookUrl", "analyticsWebhookUrl"]) {
    if (integrations[key] && !externalUrlOrUndefined(integrations[key])) {
      findings.push({ code: "invalid_integration_url", severity: "error", message: `URL inválida em integrations.${key}`, path: `integrations.${key}` });
    }
  }
  for (const [idx, asset] of arr(doc.assets).entries()) {
    const a = rec(asset);
    const p = str(a.path);
    if (!p.startsWith("assets/") || p.includes("..") || p.includes("\0")) {
      findings.push({ code: "invalid_asset_path", severity: "error", message: `Caminho de ativo inválido: ${p}`, path: `assets[${idx}]` });
    }
  }
  const json = JSON.stringify(input);
  if (json.length > 3_500_000) findings.push({ code: "document_too_large", severity: "error", message: "Documento da landing page excede o limite de 3,5 MB." });
  const placeholders: string[] = [];
  for (const pattern of LANDING_PLACEHOLDER_PATTERNS) {
    if (pattern.test(json)) placeholders.push(String(pattern));
  }
  if (placeholders.length > 0) findings.push({ code: "placeholder_content", severity: "warning", message: "Conteúdo contém placeholders/lorem ipsum; substitua antes de publicar." });
  return { ok: findings.every((f) => f.severity !== "error"), findings, scannedAt: new Date().toISOString() };
}

export function assertLandingSecurity(doc: LandingDocument): void {
  const result = scanLandingSecurity(doc);
  if (!result.ok) {
    throw new CreativeError("landing_unsafe", `Landing page rejeitada pela varredura de segurança: ${result.findings.filter((f) => f.severity === "error").map((f) => f.message).join("; ")}`, { findings: result.findings });
  }
}

// ---------------------------------------------------------------------------
// Edits (incremental structured operations + natural language)
// ---------------------------------------------------------------------------

export interface LandingEditResult {
  doc: LandingDocument;
  changed: Array<Record<string, unknown>>;
  preserved: Record<string, unknown>;
  warnings: string[];
}

function deepMerge(target: unknown, patch: unknown): unknown {
  if (patch === null || patch === undefined) return target;
  if (Array.isArray(patch)) return patch;
  if (typeof patch !== "object") return patch;
  const base = rec(target);
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (value && typeof value === "object" && !Array.isArray(value) && base[key] && typeof base[key] === "object" && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function parseLandingInstruction(instructionRaw: string, docInput: LandingDocument): Array<Record<string, unknown>> {
  const instruction = instructionRaw.trim();
  if (!instruction) return [];
  const ops: Array<Record<string, unknown>> = [];
  const hero = docInput.sections.find((s) => s.type === "hero");
  const quoteCapture = (re: RegExp): string => {
    const m = re.exec(instruction);
    return m ? (m[1] ?? m[2] ?? "").trim().replace(/^["“”']|["“”']$/g, "") : "";
  };
  if (/(t[ií]tulo|headline|manchete|frase principal)/i.test(instruction)) {
    const text = quoteCapture(/(?:t[ií]tulo|headline|manchete|frase principal)\s*(?:para|como|:|=)?\s*["“]([^"”]+)["”]/i)
      || quoteCapture(/(?:troque|mude|altere|coloque|use)\s+(?:o\s+)?(?:t[ií]tulo|headline|manchete)\s+(?:para|por)\s+(.+)$/i);
    if (text) ops.push({ type: "update_section", sectionId: hero?.id ?? "hero", patch: { props: { headline: text } } });
  }
  if (/(subt[ií]tulo|subheadline|promessa|lead)/i.test(instruction)) {
    const text = quoteCapture(/(?:subt[ií]tulo|subheadline|promessa|lead)\s*(?:para|como|:|=)?\s*["“]([^"”]+)["”]/i)
      || quoteCapture(/(?:troque|mude|altere|coloque)\s+(?:o\s+)?(?:subt[ií]tulo|subheadline|promessa)\s+(?:para|por)\s+(.+)$/i);
    if (text) ops.push({ type: "update_section", sectionId: hero?.id ?? "hero", patch: { props: { subheadline: text } } });
  }
  if (/(cta|bot[aã]o|chamada)/i.test(instruction)) {
    const text = quoteCapture(/(?:cta|bot[aã]o|chamada)(?:\s+(?:principal|prim[aá]rio))?\s*(?:para|como|:|=)?\s*["“]([^"”]+)["”]/i)
      || quoteCapture(/(?:troque|mude|altere)\s+(?:o\s+)?(?:texto\s+do\s+)?(?:cta|bot[aã]o)\s+(?:para|por)\s+(.+)$/i);
    if (text) ops.push({ type: "set_cta", text });
  }
  const colorMatch = /(?:cor\s+prim[aá]ria|primary|cor\s+de\s+destaque|accent|fundo|background)\s*(?:para|:|=)?\s*(#[0-9a-fA-F]{3,8})/i.exec(instruction);
  if (colorMatch) {
    const key = /accent|destaque/i.test(instruction) ? "accent" : /fundo|background/i.test(instruction) ? "background" : "primary";
    ops.push({ type: "set_theme", palette: { [key]: colorMatch[1] } });
  }
  if (/escur[oa]|dark\b/i.test(instruction) && /(deixe|torne|modo|tema)/i.test(instruction)) ops.push({ type: "set_theme", dark: true });
  if (/clar[oa]|light\b/i.test(instruction) && /(deixe|torne|modo|tema)/i.test(instruction)) ops.push({ type: "set_theme", dark: false });
  if (/(sem anima|desligue anima|remova anima|est[aá]tic)/i.test(instruction)) ops.push({ type: "set_animations", enabled: false });
  if (/(mais anima|anima[cç][oõ]es|movimento)/i.test(instruction) && /(adicione|ative|mais)/i.test(instruction)) ops.push({ type: "set_animations", enabled: true });
  if (/(fonte|tipografia)\s+(?:para\s+)?(Inter|Poppins|DM Serif Display|Bebas Neue)/i.test(instruction)) {
    const m = /(?:fonte|tipografia)\s+(?:para\s+)?(Inter|Poppins|DM Serif Display|Bebas Neue)/i.exec(instruction);
    if (m) ops.push({ type: "set_theme", fonts: { heading: m[1], body: /t[ií]tulo|heading/i.test(instruction) ? docInput.theme.fonts.body : m[1] } });
  }
  const removeMatch = /(?:remova|tire|exclua|apague)\s+(?:a\s+)?se[cç][aã]o\s+["“]?([\w\sÀ-ÿ-]+?)["”]?(?:\?|$)/i.exec(instruction);
  if (removeMatch) {
    const target = removeMatch[1]!.trim().toLowerCase();
    const found = docInput.sections.find((s) => s.id.toLowerCase() === target || s.label.toLowerCase().includes(target) || s.type.toLowerCase() === target);
    if (found) ops.push({ type: "remove_section", sectionId: found.id });
  }
  const moveMatch = /(?:mova|suba|des[cç]a)\s+(?:a\s+)?se[cç][aã]o\s+["“]?([\w\sÀ-ÿ-]+?)["”]?\s+(para\s+cima|para\s+baixo|acima|abaixo)/i.exec(instruction);
  if (moveMatch) {
    const target = moveMatch[1]!.trim().toLowerCase();
    const found = docInput.sections.find((s) => s.id.toLowerCase() === target || s.label.toLowerCase().includes(target) || s.type.toLowerCase() === target);
    if (found) ops.push({ type: "move_section", sectionId: found.id, direction: /cima|acima/i.test(moveMatch[2] ?? "") ? "up" : "down" });
  }
  if (/(mais (claro|escuro|quente|frio|premium|editorial|ousado)|menos (polu[ií]do|texto|se[cç][oõ]es))/.test(instruction)) {
    ops.push({ type: "style_adjustment", instruction });
  }
  return ops;
}

export function applyLandingEdits(docInput: LandingDocument, operations: Array<Record<string, unknown>>): LandingEditResult {
  let doc = normalizeLandingDocument(docInput);
  const changed: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];
  const before = {
    sectionIds: doc.sections.map((s) => s.id),
    sectionHashes: Object.fromEntries(doc.sections.map((s) => [s.id, hashString(JSON.stringify(s))])),
    themeHash: hashString(JSON.stringify(doc.theme)),
    formsHash: hashString(JSON.stringify(doc.forms)),
    integrationsHash: hashString(JSON.stringify(doc.integrations)),
    seoHash: hashString(JSON.stringify(doc.seo)),
  };
  for (const op of operations) {
    const type = firstStr(op.type).toLowerCase();
    switch (type) {
      case "update_section": {
        const id = firstStr(op.sectionId, op.id);
        const index = doc.sections.findIndex((s) => s.id === id);
        if (index < 0) { warnings.push(`Seção ${id} não encontrada.`); break; }
        const current = doc.sections[index]!;
        const patch = rec(op.patch);
        const next = normalizeSection({
          ...current,
          ...patch,
          props: patch.props ? deepMerge(current.props, patch.props) : current.props,
          id: current.id,
          type: current.type,
        }, current.id, current.type);
        doc.sections = doc.sections.map((s, i) => (i === index ? next : s));
        changed.push({ type: "update_section", sectionId: id, fields: Object.keys(patch) });
        break;
      }
      case "set_section_prop": {
        const id = firstStr(op.sectionId, op.id);
        const index = doc.sections.findIndex((s) => s.id === id);
        if (index < 0) { warnings.push(`Seção ${id} não encontrada.`); break; }
        const field = firstStr(op.field, op.path);
        if (!field) { warnings.push("set_section_prop sem field."); break; }
        const current = doc.sections[index]!;
        const props = { ...current.props, [field]: safeRecord(op.value) };
        doc.sections = doc.sections.map((s, i) => (i === index ? normalizeSection({ ...current, props }, current.id, current.type) : s));
        changed.push({ type: "set_section_prop", sectionId: id, field });
        break;
      }
      case "set_cta": {
        const text = firstStr(op.text, op.label, op.primaryCta);
        if (!text) { warnings.push("set_cta sem texto."); break; }
        const heroIndex = doc.sections.findIndex((s) => s.id === firstStr(op.sectionId) || s.type === "hero");
        if (heroIndex >= 0) {
          const hero = doc.sections[heroIndex]!;
          const props = { ...hero.props };
          if (op.secondary === true) props.secondaryCta = text; else props.primaryCta = text;
          if (str(op.href) && /^#[\w-]+$/.test(str(op.href))) props.primaryHref = str(op.href);
          doc.sections = doc.sections.map((s, i) => (i === heroIndex ? { ...hero, props: safeRecord(props) as JsonObject } : s));
          doc.strategy.conversion.primaryAction = op.secondary === true ? doc.strategy.conversion.primaryAction : text;
          changed.push({ type: "set_cta", text, sectionId: hero.id });
        }
        // Keep footer/final CTA section in sync when it targets the same action.
        for (const cta of doc.sections.filter((s) => s.type === "cta")) {
          if (op.allCtas === false) continue;
          const props = { ...cta.props };
          if (props.primaryCta && !op.onlyHero) props.primaryCta = text;
          doc.sections = doc.sections.map((s) => (s.id === cta.id ? { ...cta, props: safeRecord(props) as JsonObject } : s));
        }
        break;
      }
      case "set_theme": {
        const palette = op.palette ? resolveLandingPalette(doc.theme.palette, rec(op.palette)) : doc.theme.palette;
        const fonts = op.fonts ? resolveLandingFonts({ ...doc.theme.fonts, ...rec(op.fonts) }, doc.theme.fonts) : doc.theme.fonts;
        const radii = op.radii ? { ...doc.theme.radii, ...rec(op.radii) } as LandingRadii : doc.theme.radii;
        doc = normalizeLandingDocument({
          ...doc,
          theme: {
            ...doc.theme,
            palette,
            fonts,
            radii,
            ...(typeof op.dark === "boolean" ? { dark: op.dark } : {}),
            ...(typeof op.motion === "string" ? { motion: op.motion } : {}),
            ...(typeof op.density === "string" ? { density: op.density } : {}),
          },
        }, doc);
        changed.push({ type: "set_theme", keys: Object.keys(op) });
        break;
      }
      case "set_animations": {
        const enabled = op.enabled === true;
        doc = normalizeLandingDocument({ ...doc, settings: { ...doc.settings, animations: enabled, parallax: enabled && doc.settings.parallax }, theme: { ...doc.theme, motion: enabled ? "subtle" : "none" } }, doc);
        changed.push({ type: "set_animations", enabled });
        break;
      }
      case "set_seo": {
        doc = normalizeLandingDocument({ ...doc, seo: { ...doc.seo, ...rec(op.seo ?? { title: op.title, description: op.description }) } }, doc);
        changed.push({ type: "set_seo", fields: Object.keys(rec(op.seo)) });
        break;
      }
      case "set_integrations": {
        doc = normalizeLandingDocument({ ...doc, integrations: { ...doc.integrations, ...rec(op.integrations ?? op) } }, doc);
        changed.push({ type: "set_integrations", fields: Object.keys(rec(op.integrations ?? op)) });
        break;
      }
      case "set_form": {
        const id = firstStr(op.formId, op.id);
        const idx = doc.forms.findIndex((f) => f.id === id);
        if (idx >= 0) {
          const current = doc.forms[idx]!;
          const merged = normalizeForm(deepMerge(current, rec(op.patch)), current.id);
          doc.forms = doc.forms.map((f, i) => (i === idx ? merged : f));
          changed.push({ type: "set_form", formId: current.id });
        } else if (op.form && typeof op.form === "object") {
          const form = normalizeForm(op.form, `form-${doc.forms.length + 1}`);
          doc.forms = [...doc.forms, form].slice(0, LANDING_SECURITY_LIMITS.maxForms);
          changed.push({ type: "add_form", formId: form.id });
        } else {
          warnings.push(`Formulário ${id} não encontrado.`);
        }
        break;
      }
      case "reorder_sections": {
        const order = stringList(op.order, 24);
        const byId = new Map(doc.sections.map((s) => [s.id, s]));
        const ordered: LandingSection[] = [];
        for (const id of order) { const s = byId.get(id); if (s) { ordered.push(s); byId.delete(id); } }
        for (const s of doc.sections) if (byId.has(s.id)) ordered.push(s);
        doc.sections = ordered;
        changed.push({ type: "reorder_sections", order: ordered.map((s) => s.id) });
        break;
      }
      case "move_section": {
        const id = firstStr(op.sectionId, op.id);
        const idx = doc.sections.findIndex((s) => s.id === id);
        if (idx < 0) { warnings.push(`Seção ${id} não encontrada.`); break; }
        const to = firstStr(op.direction) === "up" ? idx - 1 : idx + 1;
        if (to < 0 || to >= doc.sections.length) break;
        const next = [...doc.sections];
        [next[idx], next[to]] = [next[to]!, next[idx]!];
        doc.sections = next;
        changed.push({ type: "move_section", sectionId: id, direction: firstStr(op.direction) || "down" });
        break;
      }
      case "add_section": {
        const rawSection = rec(op.section);
        if (!rawSection.type) { warnings.push("add_section sem section.type."); break; }
        const id = safeAnchor(rawSection.id, firstStr(rawSection.type, "secao") + "-" + (doc.sections.length + 1));
        if (doc.sections.some((s) => s.id === id)) { warnings.push(`Já existe seção com id ${id}.`); break; }
        const newSection = normalizeSection({ ...rawSection, id }, id, firstStr(rawSection.type, "showcase"));
        const afterId = firstStr(op.after, op.afterSectionId);
        const insertAt = afterId ? doc.sections.findIndex((s) => s.id === afterId) + 1 : doc.sections.length;
        if (doc.sections.length >= LANDING_SECURITY_LIMITS.maxSections) { warnings.push("Limite de seções atingido."); break; }
        doc.sections = [...doc.sections.slice(0, insertAt), newSection, ...doc.sections.slice(insertAt)];
        doc.strategy.informationArchitecture.push({ sectionId: newSection.id, sectionType: `${newSection.type}:${newSection.variant}`, purpose: newSection.purpose, kpi: "engajamento e avanço para o próximo bloco" });
        changed.push({ type: "add_section", sectionId: id });
        break;
      }
      case "remove_section": {
        const id = firstStr(op.sectionId, op.id);
        const found = doc.sections.find((s) => s.id === id);
        if (!found) { warnings.push(`Seção ${id} não encontrada.`); break; }
        if (found.type === "hero") { warnings.push("A seção hero não pode ser removida; edite o conteúdo dela."); break; }
        doc.sections = doc.sections.filter((s) => s.id !== id);
        doc.strategy.informationArchitecture = doc.strategy.informationArchitecture.filter((ia) => ia.sectionId !== id);
        changed.push({ type: "remove_section", sectionId: id });
        break;
      }
      case "set_ab_variant": {
        const variantId = safeAnchor(op.variantId, "b");
        let test = doc.abTests.find((t) => t.id === (firstStr(op.testId) || (doc.abTests[0]?.id ?? "")));
        if (!test) {
          test = normalizeAbTest({
            id: firstStr(op.testId, "hero-test"), name: firstStr(op.name, "Teste A/B do hero"), status: "running",
            variants: [
              { id: "a", name: "Controle", weight: 50, changes: [] },
              { id: "b", name: firstStr(op.name, "Variação B"), weight: 50, changes: [] },
            ],
          })!;
          doc.abTests.push(test);
        }
        let target = test.variants.find((v) => v.id === variantId);
        if (!target) {
          target = { id: variantId, name: `Variação ${variantId.toUpperCase()}`, weight: 50, changes: [] };
          test.variants.push(target);
        }
        target.changes = arr(op.changes).map((c) => ({ op: safeRecord(rec(c).op ?? c) as Record<string, unknown> })).filter((c) => Object.keys(c.op).length > 0);
        test.status = "running";
        doc.abTests = [...doc.abTests];
        changed.push({ type: "set_ab_variant", testId: test.id, variantId });
        break;
      }
      case "style_adjustment": {
        const instruction = firstStr(op.instruction).toLowerCase();
        if (/premium|editorial/.test(instruction)) {
          doc = normalizeLandingDocument({ ...doc, theme: { ...doc.theme, density: "airy", motion: doc.theme.motion === "expressive" ? "subtle" : doc.theme.motion } }, doc);
        } else if (/ousad|impacto/.test(instruction)) {
          doc = normalizeLandingDocument({ ...doc, theme: { ...doc.theme, motion: "expressive" } }, doc);
        } else if (/claro/.test(instruction)) {
          doc = normalizeLandingDocument({ ...doc, theme: { ...doc.theme, dark: false } }, doc);
        } else if (/escuro/.test(instruction)) {
          doc = normalizeLandingDocument({ ...doc, theme: { ...doc.theme, dark: true } }, doc);
        } else {
          warnings.push("Ajuste de estilo genérico: use operações estruturadas set_theme/update_section para mudanças precisas.");
        }
        changed.push({ type: "style_adjustment", instruction });
        break;
      }
      case "set_scene3d": {
        if (op.scene && typeof op.scene === "object") {
          doc = normalizeLandingDocument({ ...doc, scene3d: safeRecord(op.scene) as JsonObject }, doc);
          changed.push({ type: "set_scene3d" });
        }
        break;
      }
      default:
        warnings.push(`Operação desconhecida ignorada: ${type || "(vazia)"}`);
    }
  }
  doc = normalizeLandingDocument(doc, doc);
  doc.sourceHash = hashLandingDocument(doc);
  doc.updatedAt = new Date().toISOString();
  const preserved = {
    sections: before.sectionIds.filter((id) => doc.sections.some((s) => s.id === id) && before.sectionHashes[id] === hashString(JSON.stringify(doc.sections.find((s) => s.id === id)))),
    themeUnchanged: before.themeHash === hashString(JSON.stringify(doc.theme)),
    formsUnchanged: before.formsHash === hashString(JSON.stringify(doc.forms)),
    integrationsUnchanged: before.integrationsHash === hashString(JSON.stringify(doc.integrations)),
    seoUnchanged: before.seoHash === hashString(JSON.stringify(doc.seo)),
  };
  return { doc, changed, preserved, warnings };
}

// ---------------------------------------------------------------------------
// A/B testing helpers
// ---------------------------------------------------------------------------

export function evaluateAbTest(results: Array<{ variant: string; visitors: number; conversions: number }>): JsonObject {
  const summary = results.map((entry) => ({
    variant: entry.variant,
    visitors: entry.visitors,
    conversions: entry.conversions,
    rate: entry.visitors > 0 ? Math.round((entry.conversions / entry.visitors) * 10000) / 100 : 0,
  }));
  if (summary.length < 2) {
    return { variants: summary, winner: null, confidence: 0, significant: false, recommendation: "Colete dados de pelo menos dois variantes para avaliar." };
  }
  const sorted = [...summary].sort((a, b) => b.rate - a.rate);
  const best = sorted[0]!;
  const control = sorted[sorted.length - 1]!;
  const p1 = best.conversions / Math.max(1, best.visitors);
  const p2 = control.conversions / Math.max(1, control.visitors);
  const pooled = (best.conversions + control.conversions) / Math.max(1, best.visitors + control.visitors);
  const se = Math.sqrt(Math.max(1e-12, pooled * (1 - pooled) * (1 / Math.max(1, best.visitors) + 1 / Math.max(1, control.visitors))));
  const z = se > 0 ? (p1 - p2) / se : 0;
  const confidence = Math.max(0, Math.min(0.9999, 0.5 * (1 + erfApprox(z / Math.SQRT2))));
  const significant = confidence >= 0.9 && Math.min(best.visitors, control.visitors) >= 30 && best.conversions >= 5;
  return {
    variants: summary,
    leader: best.variant,
    control: control.variant,
    liftPercent: p2 > 0 ? Math.round(((p1 - p2) / p2) * 10000) / 100 : null,
    zScore: Math.round(z * 1000) / 1000,
    confidence: Math.round(confidence * 10000) / 100,
    significant,
    winner: significant ? best.variant : null,
    recommendation: significant
      ? `Variante ${best.variant} lidera com confiança de ${(confidence * 100).toFixed(1)}%; considere promovê-la.`
      : "Ainda sem significância estatística suficiente; continue coletando dados antes de decidir.",
    minimumSamplePerVariant: 30,
    method: "Teste z de duas proporções (aprox. normal) sobre a taxa de conversão da métrica escolhida.",
  };
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

// ---------------------------------------------------------------------------
// Reference analysis helpers (originality policy; no copying)
// ---------------------------------------------------------------------------

export interface LandingReferenceAnalysis {
  schema: typeof LANDING_REFERENCE_SCHEMA;
  name: string;
  platform: string;
  sourceUrl?: string;
  observed: {
    dimensions?: { width: number; height: number } | null;
    palette?: string[];
    brightness?: number | null;
    saturation?: number | null;
    contrast?: number | null;
    density?: string | null;
    sections?: string[];
    typography?: string | null;
    motion?: string[];
    layoutPatterns?: string[];
  };
  learnFrom: string[];
  doNotCopy: string[];
  recommendedArtDirection: {
    mood: string;
    layout: string;
    typography: string;
    motion: string;
    imagery: string;
    paletteInfluence: string;
  };
  originalityPolicy: string;
  analyzedAt: string;
}

export function buildLandingReferenceAnalysis(input: {
  name?: string;
  platform?: string;
  sourceUrl?: string;
  description?: string;
  traits?: Record<string, unknown>;
  imageStats?: { width: number; height: number; palette: string[]; brightness: number; saturation: number; contrast: number } | null;
  visionSummary?: Record<string, unknown> | null;
}): LandingReferenceAnalysis {
  const traits = rec(input.traits);
  const vision = rec(input.visionSummary);
  const platformRaw = firstStr(input.platform, "custom").toLowerCase();
  const platform = ["awwwards", "framer", "webflow", "land-book", "landbook", "custom", "reference"].includes(platformRaw) ? platformRaw : "custom";
  const sections = Array.from(new Set([
    ...stringList(traits.sections, 12),
    ...stringList(vision.sections, 12),
  ]));
  const motion = Array.from(new Set([
    ...stringList(traits.motion, 10),
    ...stringList(vision.motion, 10),
  ]));
  const layoutPatterns = Array.from(new Set([
    ...stringList(traits.layoutPatterns, 10),
    ...stringList(vision.layoutPatterns, 10),
  ]));
  const palette = Array.from(new Set([
    ...(input.imageStats?.palette ?? []),
    ...stringList(traits.palette, 8),
    ...stringList(vision.palette, 8),
  ])).slice(0, 8);
  const learnFrom: string[] = [];
  if (sections.length > 0) learnFrom.push(`Sequência de conteúdo: ${sections.slice(0, 7).join(" → ")} (reordene conforme a estratégia do cliente).`);
  if (layoutPatterns.length > 0) learnFrom.push(`Padrões de layout: ${layoutPatterns.slice(0, 5).join("; ")}.`);
  if (motion.length > 0) learnFrom.push(`Princípios de movimento: ${motion.slice(0, 5).join("; ")} — implementar com propósito e reduced-motion.`);
  if (input.imageStats) learnFrom.push(`Contraste tonal observado: brilho ${Math.round(input.imageStats.brightness)}, saturação ${Math.round(input.imageStats.saturation)}, contraste ${Math.round(input.imageStats.contrast)}; paleta dominante ${palette.slice(0, 5).join(", ")}.`);
  if (traits.typography || vision.typography) learnFrom.push(`Hierarquia tipográfica: ${firstStr(traits.typography, vision.typography)}.`);
  if (input.description) learnFrom.push(`Intenção declarada da referência: ${input.description.slice(0, 260)}`);
  if (learnFrom.length === 0) learnFrom.push("Use a referência apenas como ponto de partida para contraste, ritmo e hierarquia; construa a direção a partir do briefing do cliente.");
  const doNotCopy = [
    "Não copiar textos, headlines, imagens, ilustrações, logotipos ou identidade visual da referência.",
    "Não reproduzir layout pixel a pixel nem código-fonte de terceiros.",
    "Não importar marcas, depoimentos ou métricas de clientes da referência.",
    "Adaptar princípios (ritmo, contraste, hierarquia, movimento) à marca e ao segmento do cliente.",
  ];
  return {
    schema: LANDING_REFERENCE_SCHEMA,
    name: firstStr(input.name, "Referência visual").slice(0, 140),
    platform,
    ...(input.sourceUrl ? { sourceUrl: input.sourceUrl.slice(0, 500) } : {}),
    observed: {
      dimensions: input.imageStats ? { width: input.imageStats.width, height: input.imageStats.height } : null,
      palette,
      brightness: input.imageStats?.brightness ?? null,
      saturation: input.imageStats?.saturation ?? null,
      contrast: input.imageStats?.contrast ?? null,
      density: firstStr(traits.density, vision.density) || null,
      sections,
      typography: firstStr(traits.typography, vision.typography) || null,
      motion,
      layoutPatterns,
    },
    learnFrom: learnFrom.slice(0, 10),
    doNotCopy,
    recommendedArtDirection: {
      mood: firstStr(vision.mood, traits.mood, "Contraste claro entre abertura e conteúdo, com ritmo editorial"),
      layout: layoutPatterns.length > 0 ? layoutPatterns.slice(0, 3).join("; ") : "Abertura assimétrica com hierarquia forte e seções com ritmo alternado",
      typography: firstStr(traits.typography, vision.typography, "Uma família expressiva para display e uma neutra para leitura, com escala clara"),
      motion: motion.length > 0 ? motion.slice(0, 4).join("; ") : "Revelações sutis por scroll e microinterações funcionais, respeitando reduced-motion",
      imagery: "Ativos originais do cliente (produto, lugar, marca) ou ilustrações originais; nunca imagens da referência",
      paletteInfluence: palette.length > 0 ? `Inspiração de contraste/saturação (${palette.slice(0, 3).join(", ")}), não de cores literais` : "Derivar paleta da marca do cliente",
    },
    originalityPolicy: "Aprender técnicas e princípios; nunca copiar design, conteúdo ou ativos proprietários de Awwwards, Framer, Webflow, Land-book ou de qualquer site de referência.",
    analyzedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Hashing / summary / canonical export
// ---------------------------------------------------------------------------

function hashString(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashLandingDocument(doc: LandingDocument | Record<string, unknown>): string {
  const clone = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>;
  delete clone.sourceHash;
  delete clone.updatedAt;
  return hashString(JSON.stringify(clone));
}

export function summarizeLandingDocument(docInput: LandingDocument): JsonObject {
  const doc = normalizeLandingDocument(docInput);
  return {
    schema: doc.schema,
    name: doc.name,
    archetype: doc.archetype,
    brandName: doc.brandName,
    language: doc.language,
    artDirection: { id: doc.artDirection.id, name: doc.artDirection.name, mood: doc.artDirection.mood, layout: doc.artDirection.layout },
    theme: { dark: doc.theme.dark, fonts: doc.theme.fonts, palette: doc.theme.palette, density: doc.theme.density, motion: doc.theme.motion },
    strategy: {
      objective: doc.strategy.objective,
      primaryAction: doc.strategy.conversion.primaryAction,
      secondaryAction: doc.strategy.conversion.secondaryAction,
      audience: doc.strategy.audience,
      objections: doc.strategy.objections.length,
      narrative: doc.strategy.narrative.map((n) => n.title),
    },
    sectionCount: doc.sections.length,
    sections: doc.sections.map((s) => ({ id: s.id, type: s.type, variant: s.variant, label: s.label, purpose: s.purpose })),
    formCount: doc.forms.length,
    forms: doc.forms.map((f) => ({ id: f.id, name: f.name, mode: f.mode, steps: f.steps.length, fields: f.steps.reduce((sum, st) => sum + st.fields.length, 0) })),
    assetCount: doc.assets.length,
    assets: doc.assets.map((a) => ({ path: a.path, role: a.role, assetId: a.assetId ?? null, alt: a.alt })),
    seo: { title: doc.seo.title, description: doc.seo.description, keywords: doc.seo.keywords },
    integrations: {
      whatsapp: Boolean(doc.integrations.whatsappNumber),
      checkout: Boolean(doc.integrations.checkoutUrl),
      leadEndpoint: Boolean(doc.integrations.leadEndpoint),
      eventsEndpoint: Boolean(doc.integrations.eventsEndpoint),
      webhook: Boolean(doc.integrations.webhookUrl),
      crm: Boolean(doc.integrations.crmWebhookUrl),
      cdp: Boolean(doc.integrations.cdpWebhookUrl),
      analytics: Boolean(doc.integrations.analyticsWebhookUrl || doc.integrations.ga4MeasurementId || doc.integrations.metaPixelId),
    },
    abTests: doc.abTests.length,
    sourceHash: doc.sourceHash,
    warnings: doc.strategy.assumptions,
  };
}

export function landingExportJson(doc: LandingDocument): JsonObject {
  const docRecord = JSON.parse(JSON.stringify(doc)) as JsonObject;
  return {
    schema: LANDING_SCHEMA,
    exportedAt: new Date().toISOString(),
    document: docRecord,
    summary: summarizeLandingDocument(doc),
  };
}

// ---------------------------------------------------------------------------
// Generated original visual assets (pure SVG plans; engine rasterizes/saves)
// ---------------------------------------------------------------------------

export interface LandingAssetPlan {
  path: string;
  filename: string;
  role: string;
  alt: string;
  width: number;
  height: number;
  svg: string;
}

function svgWrap(width: number, height: number, defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;
}

function svgText(x: number, y: number, text: string, size: number, family: string, fill: string, weight = 400, extra = ""): string {
  return `<text x="${x}" y="${y}" font-family="${escapeAttr(family)}" font-size="${size}" font-weight="${weight}" fill="${fill}" ${extra}>${escapeHtml(text)}</text>`;
}

function grainDots(width: number, height: number, count: number, color: string, seedInt = 7): string {
  let state = seedInt || 7;
  const rand = () => { state = (state * 1664525 + 1013904223) % 4294967296; return state / 4294967296; };
  const dots: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = Math.round(rand() * width);
    const y = Math.round(rand() * height);
    const r = Math.round((rand() * 1.8 + 0.5) * 10) / 10;
    const o = Math.round((rand() * 0.18 + 0.04) * 100) / 100;
    dots.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${o}"/>`);
  }
  return dots.join("");
}

function logoPlan(brandName: string, palette: LandingPalette, archetype: string): LandingAssetPlan {
  const words = brandName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "S";
  const bg = palette.background;
  const fg = palette.ink;
  const accent = palette.accent;
  const mark =
    archetype === "restaurant" ? `<path d="M20 86 C30 52 56 34 96 34 C106 34 116 36 124 40 C112 54 104 70 96 86 Z" fill="${palette.primary}"/><path d="M42 86 C48 66 66 52 92 50" stroke="${accent}" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="128" cy="56" r="10" fill="${accent}"/>`
    : archetype === "agency" ? `<rect x="12" y="12" width="52" height="52" fill="${fg}"/><rect x="38" y="34" width="52" height="52" fill="${accent}"/><rect x="38" y="12" width="16" height="52" fill="${bg}"/>`
      : archetype === "launch" ? `<circle cx="52" cy="52" r="34" fill="none" stroke="${accent}" stroke-width="6"/><circle cx="52" cy="52" r="16" fill="${palette.primary}"/><path d="M52 4 V100 M4 52 H100" stroke="${fg}" stroke-width="2" opacity="0.45"/>`
        : archetype === "three-d" ? `<rect x="14" y="14" width="76" height="76" rx="38" fill="none" stroke="${fg}" stroke-width="5"/><circle cx="52" cy="52" r="18" fill="${accent}"/><path d="M14 52 H90" stroke="${fg}" stroke-width="3"/>`
          : archetype === "digital-product" ? `<rect x="30" y="8" width="56" height="76" fill="${palette.primary}"/><rect x="18" y="14" width="56" height="76" fill="${bg}" stroke="${fg}" stroke-width="3"/><path d="M30 34 H62 M30 48 H58 M30 62 H52" stroke="${accent}" stroke-width="4"/>`
            : archetype === "saas" ? `<rect x="12" y="20" width="80" height="64" rx="12" fill="${fg}"/><rect x="28" y="40" width="14" height="26" fill="${accent}"/><rect x="48" y="30" width="14" height="36" fill="${palette.primary}"/><rect x="68" y="48" width="12" height="18" fill="${bg}"/>`
              : `<circle cx="52" cy="52" r="38" fill="${palette.primary}"/><path d="M26 60 C36 34 70 34 80 60" stroke="${accent}" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="52" cy="68" r="7" fill="${palette.surface}"/>`;
  const width = 520;
  const height = 120;
  const svg = svgWrap(width, height, "", `
    <g transform="translate(12,8)">${mark}</g>
    ${svgText(140, 76, brandName.slice(0, 22), 44, archetype === "restaurant" || archetype === "digital-product" ? "DM Serif Display" : archetype === "agency" || archetype === "launch" ? "Bebas Neue" : "Inter", fg, 700)}
    <rect x="140" y="94" width="54" height="4" fill="${accent}"/>
  `);
  return { path: "assets/brand/logo.png", filename: "logo.png", role: "logo", alt: `Logotipo de ${brandName}`, width, height, svg };
}

function saasMeshPlan(palette: LandingPalette): LandingAssetPlan {
  const w = 1200, h = 900;
  const lines: string[] = [];
  const cols = 12, rows = 9;
  for (let r = 0; r <= rows; r += 1) for (let c = 0; c <= cols; c += 1) {
    const x = 60 + c * 90, y = 60 + r * 88;
    const jitter = ((r * 31 + c * 17) % 11) - 5;
    lines.push(`<circle cx="${x + (c % 2 ? 8 : 0)}" cy="${y + jitter}" r="${r % 3 === 0 && c % 4 === 0 ? 4.5 : 1.8}" fill="${palette.primary}" opacity="${r % 3 === 0 && c % 4 === 0 ? 0.45 : 0.22}"/>`);
  }
  for (let i = 0; i < 5; i += 1) {
    const y0 = 150 + i * 130;
    lines.push(`<path d="M 40 ${y0} C 320 ${y0 - 90} 520 ${y0 + 110} 780 ${y0 + 20} S 1080 ${y0 - 70} 1180 ${y0 + 10}" fill="none" stroke="${i % 2 ? palette.accent : palette.primary}" stroke-width="${i === 2 ? 5 : 2}" opacity="${i === 2 ? 0.8 : 0.28}" stroke-dasharray="${i === 2 ? "0" : "2 10"}" stroke-linecap="round"/>`);
  }
  lines.push(`<rect x="60" y="60" width="1080" height="780" fill="none" stroke="${palette.border}" stroke-width="2"/>`);
  lines.push(`<path d="M 720 660 L 900 520 L 1060 600 L 930 760 Z" fill="${palette.primary}" opacity="0.10"/>`);
  lines.push(`<circle cx="900" cy="520" r="8" fill="${palette.accent}"/><circle cx="720" cy="660" r="6" fill="${palette.primary}"/><circle cx="1060" cy="600" r="6" fill="${palette.primary}"/>`);
  return { path: "assets/media/saas-mesh.png", filename: "saas-mesh.png", role: "background", alt: "Ilustração vetorial de fluxo e malha operacional em verde e areia", width: w, height: h, svg: svgWrap(w, h, "", lines.join("")) };
}

function restaurantPlans(palette: LandingPalette): LandingAssetPlan[] {
  const heroW = 1200, heroH = 1500;
  const heroDefs = `<radialGradient id="glow" cx="50%" cy="42%" r="60%"><stop offset="0%" stop-color="${palette.primary}" stop-opacity="0.55"/><stop offset="100%" stop-color="${palette.background}" stop-opacity="0"/></radialGradient><linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2E1D15"/><stop offset="100%" stop-color="#150D09"/></linearGradient>`;
  const heroBody = `
    <rect width="${heroW}" height="${heroH}" fill="${palette.background}"/>
    <rect x="0" y="0" width="${heroW}" height="${heroH}" fill="url(#wood)"/>
    <rect x="0" y="0" width="${heroW}" height="${heroH}" fill="${palette.background}" opacity="0.38"/>
    <ellipse cx="600" cy="760" rx="470" ry="520" fill="url(#glow)"/>
    <path d="M 280 840 C 300 560 460 420 640 400 C 760 386 880 430 950 520 C 850 470 730 470 640 520 C 520 586 470 720 470 860 Z" fill="${palette.primary}" opacity="0.88"/>
    <path d="M 420 1000 C 380 880 400 730 500 620 C 450 760 470 900 540 1000 Z" fill="${palette.accent}" opacity="0.78"/>
    <ellipse cx="600" cy="900" rx="360" ry="150" fill="${palette.ink}"/>
    <ellipse cx="600" cy="870" rx="330" ry="126" fill="${palette.surfaceAlt}"/>
    <ellipse cx="600" cy="880" rx="250" ry="94" fill="${palette.surface}" opacity="0.92"/>
    <path d="M 420 770 C 480 720 560 760 640 730 C 720 700 790 760 820 820 C 760 860 690 840 640 870 C 570 910 480 880 410 840 Z" fill="${palette.primary}" opacity="0.92"/>
    <path d="M 470 800 C 530 770 600 790 660 770 M 500 840 C 560 820 640 830 700 810 M 560 870 C 600 860 650 860 690 850" stroke="${palette.accent}" stroke-width="8" fill="none" stroke-linecap="round" opacity="0.85"/>
    <circle cx="460" cy="740" r="42" fill="${palette.accent}"/><circle cx="760" cy="720" r="34" fill="${palette.primary}"/><circle cx="820" cy="790" r="24" fill="${palette.accent}"/>
    <path d="M 350 690 C 340 640 360 590 390 560 M 910 650 C 950 600 950 540 920 500" stroke="${palette.accent}" stroke-width="6" fill="none" stroke-linecap="round" opacity="0.75"/>
    ${grainDots(heroW, heroH, 1100, palette.accent, 11)}
    ${svgText(70, 130, "CASA BRASA", 74, "Bebas Neue", palette.accent, 400, 'letter-spacing="6"')}
    ${svgText(70, 190, "cozinha de fogo", 34, "DM Serif Display", palette.ink)}
    <rect x="70" y="230" width="120" height="4" fill="${palette.primary}"/>
    ${svgText(1130, 1400, "forno a lenha • massa 48h", 26, "Inter", palette.ink, 400, 'text-anchor="end" opacity="0.72"')}
  `;
  const interiorW = 1100, interiorH = 800;
  const interiorBody = `
    <rect width="${interiorW}" height="${interiorH}" fill="${palette.surfaceAlt}"/>
    <rect x="0" y="0" width="${interiorW}" height="310" fill="${palette.background}"/>
    <path d="M 70 310 C 70 140 190 60 340 60 C 490 60 610 140 610 310 Z" fill="${palette.surfaceAlt}"/>
    <path d="M 150 310 C 150 190 230 130 340 130 C 450 130 530 190 530 310 Z" fill="${palette.primary}" opacity="0.9"/>
    <rect x="680" y="70" width="340" height="240" fill="${palette.background}"/>
    <circle cx="850" cy="190" r="86" fill="url(#glow)"/>
    <circle cx="850" cy="190" r="52" fill="${palette.accent}" opacity="0.85"/>
    <rect x="0" y="590" width="${interiorW}" height="210" fill="#2A1A12"/>
    <rect x="0" y="590" width="${interiorW}" height="18" fill="${palette.primary}"/>
    <rect x="120" y="420" width="420" height="170" rx="8" fill="${palette.surface}"/>
    <rect x="150" y="450" width="120" height="90" rx="60" fill="${palette.primary}" opacity="0.85"/>
    <circle cx="360" cy="490" r="52" fill="${palette.accent}"/>
    <path d="M 650 560 L 650 430 M 650 430 C 680 400 710 380 760 372 M 650 460 C 690 440 730 430 780 430" stroke="${palette.ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
    <rect x="820" y="420" width="160" height="170" fill="${palette.primary}" opacity="0.9"/>
    <rect x="850" y="450" width="100" height="110" fill="${palette.surfaceAlt}"/>
    ${grainDots(interiorW, interiorH, 700, palette.ink, 23)}
    ${svgText(64, 700, "SALÃO • FOGO • MESA COMPRIDA", 30, "Bebas Neue", palette.accent, 400, 'letter-spacing="4"')}
  `;
  const detailW = 1200, detailH = 760;
  const detailBody = `
    <rect width="${detailW}" height="${detailH}" fill="${palette.background}"/>
    <circle cx="240" cy="380" r="230" fill="${palette.primary}" opacity="0.28"/>
    <circle cx="880" cy="400" r="250" fill="${palette.accent}" opacity="0.16"/>
    <path d="M 240 620 C 380 380 560 330 760 390 C 880 424 970 520 1020 620 Z" fill="${palette.primary}" opacity="0.92"/>
    <path d="M 330 600 C 430 460 560 430 700 460 C 790 480 860 540 900 600 Z" fill="${palette.accent}" opacity="0.9"/>
    <path d="M 430 590 C 490 520 570 500 660 520" stroke="${palette.background}" stroke-width="10" fill="none" stroke-linecap="round" opacity="0.85"/>
    <circle cx="250" cy="250" r="34" fill="${palette.accent}"/><circle cx="960" cy="260" r="46" fill="${palette.primary}"/>
    <circle cx="790" cy="238" r="20" fill="${palette.ink}"/><circle cx="880" cy="210" r="12" fill="${palette.accent}"/>
    <path d="M 96 120 C 230 70 330 74 430 116 M 760 120 C 900 76 1020 80 1100 140" stroke="${palette.muted}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.5"/>
    ${grainDots(detailW, detailH, 900, palette.ink, 31)}
    ${svgText(70, 690, "ingredientes da estação", 38, "DM Serif Display", palette.ink)}
  `;
  return [
    { path: "assets/media/restaurant-hero.png", filename: "restaurant-hero.png", role: "hero", alt: "Ilustração editorial de prato artesanal com massa fresca e fogo", width: heroW, height: heroH, svg: svgWrap(heroW, heroH, heroDefs, heroBody) },
    { path: "assets/media/restaurant-interior.png", filename: "restaurant-interior.png", role: "media", alt: "Ilustração editorial do salão com forno a lenha e mesa posta", width: interiorW, height: interiorH, svg: svgWrap(interiorW, interiorH, heroDefs, interiorBody) },
    { path: "assets/media/restaurant-detail.png", filename: "restaurant-detail.png", role: "media", alt: "Detalhe editorial de ingredientes frescos e ervas sobre mesa quente", width: detailW, height: detailH, svg: svgWrap(detailW, detailH, "", detailBody) },
  ];
}

function launchPlans(palette: LandingPalette): LandingAssetPlan[] {
  const w = 1200, h = 1300;
  const defs = `<radialGradient id="halo" cx="50%" cy="44%" r="55%"><stop offset="0%" stop-color="${palette.primary}" stop-opacity="0.82"/><stop offset="45%" stop-color="${palette.primary}" stop-opacity="0.16"/><stop offset="100%" stop-color="${palette.background}" stop-opacity="0"/></radialGradient><linearGradient id="body" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3B3742"/><stop offset="55%" stop-color="#161720"/><stop offset="100%" stop-color="#08090D"/></linearGradient>`;
  const body = `
    <rect width="${w}" height="${h}" fill="${palette.background}"/>
    <ellipse cx="600" cy="560" rx="470" ry="470" fill="url(#halo)"/>
    <circle cx="600" cy="520" r="290" fill="none" stroke="${palette.accent}" stroke-width="2" opacity="0.28"/>
    <circle cx="600" cy="520" r="350" fill="none" stroke="${palette.primary}" stroke-width="1.5" opacity="0.32"/>
    <ellipse cx="600" cy="1010" rx="340" ry="52" fill="#000000" opacity="0.7"/>
    <path d="M 450 430 L 750 430 L 730 880 C 726 940 690 980 600 980 C 510 980 474 940 470 880 Z" fill="url(#body)" stroke="#4A4654" stroke-width="3"/>
    <ellipse cx="600" cy="430" rx="150" ry="42" fill="#171822" stroke="#4A4654" stroke-width="3"/>
    <ellipse cx="600" cy="430" rx="104" ry="24" fill="${palette.primary}" opacity="0.95"/>
    <ellipse cx="600" cy="428" rx="62" ry="12" fill="${palette.accent}" opacity="0.9"/>
    <path d="M 500 560 C 560 540 650 540 700 566" stroke="${palette.ink}" stroke-width="4" fill="none" opacity="0.22"/>
    <path d="M 512 890 C 560 918 650 918 692 890" stroke="${palette.primary}" stroke-width="5" fill="none" opacity="0.75"/>
    <circle cx="600" cy="820" r="14" fill="${palette.primary}"/>
    ${grainDots(w, h, 500, palette.ink, 41)}
    ${svgText(70, 120, "AURORA ONE", 68, "Bebas Neue", palette.ink, 400, 'letter-spacing="8"')}
    ${svgText(70, 176, "luz que acompanha o ritmo do ambiente", 28, "Inter", palette.muted)}
    ${svgText(1130, 1190, "EDIÇÃO 01 / 2026", 24, "Inter", palette.muted, 400, 'text-anchor="end" letter-spacing="3"')}
  `;
  const dw = 1200, dh = 900;
  const dBody = `
    <rect width="${dw}" height="${dh}" fill="${palette.background}"/>
    <rect x="0" y="0" width="${dw}" height="${dh}" fill="#0B0C12"/>
    <path d="M -50 620 C 280 420 520 420 760 600 C 960 750 1120 720 1260 600 L 1260 900 L -50 900 Z" fill="${palette.surface}"/>
    <ellipse cx="760" cy="430" rx="300" ry="300" fill="${palette.primary}" opacity="0.22"/>
    <circle cx="760" cy="430" r="190" fill="none" stroke="${palette.primary}" stroke-width="20" opacity="0.9"/>
    <circle cx="760" cy="430" r="134" fill="${palette.surface}"/>
    <path d="M 630 660 L 890 660 L 870 820 L 650 820 Z" fill="#22232E" stroke="#4A4654" stroke-width="2"/>
    <path d="M 700 590 V 660 M 820 590 V 660" stroke="${palette.primary}" stroke-width="4" opacity="0.75"/>
    ${grainDots(dw, dh, 450, palette.ink, 53)}
    ${svgText(70, 110, "DETALHE", 30, "Inter", palette.muted, 600, 'letter-spacing="8"')}
    ${svgText(70, 780, "aro de toque • difusor em vidro fosco", 32, "DM Serif Display", palette.ink)}
  `;
  return [
    { path: "assets/media/launch-product.png", filename: "launch-product.png", role: "hero", alt: "Luminária Aurora One em cena noturna com anel de luz quente", width: w, height: h, svg: svgWrap(w, h, defs, body) },
    { path: "assets/media/launch-detail.png", filename: "launch-detail.png", role: "media", alt: "Detalhe do aro de luz e do corpo em alumínio da Aurora One", width: dw, height: dh, svg: svgWrap(dw, dh, defs, dBody) },
  ];
}

function leadCapturePlans(palette: LandingPalette): LandingAssetPlan[] {
  const w = 1200, h = 1100;
  const body = `
    <rect width="${w}" height="${h}" fill="${palette.surfaceAlt}"/>
    <path d="M 120 1010 L 120 420 C 120 230 260 110 420 110 C 580 110 720 230 720 420 L 720 1010 Z" fill="${palette.surface}"/>
    <path d="M 200 1010 L 200 460 C 200 320 300 230 420 230 C 540 230 640 320 640 460 L 640 1010 Z" fill="${palette.background}"/>
    <circle cx="420" cy="480" r="132" fill="${palette.primary}" opacity="0.92"/>
    <path d="M 330 500 C 360 560 480 560 510 500" stroke="${palette.surface}" stroke-width="16" fill="none" stroke-linecap="round"/>
    <path d="M 360 452 C 372 430 400 430 412 452 M 428 452 C 440 430 468 430 480 452" stroke="${palette.surface}" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M 880 900 C 900 700 960 560 1080 460" stroke="${palette.primary}" stroke-width="8" fill="none" stroke-linecap="round" opacity="0.7"/>
    <path d="M 950 660 C 1030 650 1070 600 1080 520 C 1000 540 960 590 950 660 Z" fill="${palette.primary}" opacity="0.55"/>
    <path d="M 900 760 C 970 750 1020 700 1040 640 C 960 650 910 700 900 760 Z" fill="${palette.accent}" opacity="0.55"/>
    <circle cx="880" cy="240" r="74" fill="${palette.accent}" opacity="0.42"/>
    ${grainDots(w, h, 220, palette.primary, 61)}
    ${svgText(72, 1056, "cuidado • tempo • clareza", 30, "Inter", palette.ink, 500, 'letter-spacing="3"')}
  `;
  const sw = 1000, sh = 760;
  const sBody = `
    <rect width="${sw}" height="${sh}" fill="${palette.background}"/>
    <rect x="90" y="90" width="360" height="580" rx="180" fill="${palette.surfaceAlt}"/>
    <rect x="150" y="160" width="240" height="440" rx="120" fill="${palette.surface}"/>
    <rect x="520" y="120" width="380" height="250" rx="16" fill="${palette.surface}"/>
    <circle cx="610" cy="245" r="58" fill="${palette.primary}" opacity="0.82"/>
    <path d="M 700 200 H 850 M 700 240 H 820 M 700 280 H 860 M 700 320 H 780" stroke="${palette.muted}" stroke-width="10" stroke-linecap="round" opacity="0.45"/>
    <rect x="520" y="410" width="380" height="260" rx="16" fill="${palette.surfaceAlt}"/>
    <path d="M 560 610 C 620 520 720 520 860 610" stroke="${palette.primary}" stroke-width="8" fill="none" stroke-linecap="round"/>
    <circle cx="840" cy="500" r="30" fill="${palette.accent}"/>
    <path d="M 90 690 H 910" stroke="${palette.border}" stroke-width="3"/>
    ${grainDots(sw, sh, 160, palette.primary, 67)}
  `;
  return [
    { path: "assets/media/clinic-hero.png", filename: "clinic-hero.png", role: "hero", alt: "Ilustração editorial acolhedora com arcos, sorriso e linhas botânicas em verde e creme", width: w, height: h, svg: svgWrap(w, h, "", body) },
    { path: "assets/media/clinic-space.png", filename: "clinic-space.png", role: "media", alt: "Ilustração editorial do consultório em arcos claros e plantas", width: sw, height: sh, svg: svgWrap(sw, sh, "", sBody) },
  ];
}

function agencyPlans(palette: LandingPalette): LandingAssetPlan[] {
  const make = (index: number): LandingAssetPlan => {
    const w = 1100, h = 1400;
    const accent = palette.accent;
    const ink = palette.ink;
    const paper = palette.background;
    let body: string;
    if (index === 1) {
      body = `
        <rect width="${w}" height="${h}" fill="${paper}"/>
        <rect x="80" y="80" width="940" height="1240" fill="${ink}"/>
        <rect x="80" y="960" width="940" height="360" fill="${accent}"/>
        <circle cx="560" cy="520" r="270" fill="${accent}"/>
        <rect x="330" y="360" width="460" height="460" fill="${ink}"/>
        <circle cx="560" cy="590" r="170" fill="${paper}"/>
        <path d="M 120 1160 H 980 M 120 1210 H 720" stroke="${ink}" stroke-width="10"/>
        ${svgText(130, 180, "PULSO / ESTUDO 01", 52, "Bebas Neue", paper, 400, 'letter-spacing="5"')}
        ${svgText(130, 1100, "TENSÃO", 118, "Bebas Neue", ink, 400, 'letter-spacing="4"')}
      `;
    } else if (index === 2) {
      body = `
        <rect width="${w}" height="${h}" fill="${ink}"/>
        <path d="M 90 90 L 1010 90 L 1010 560 L 650 560 L 650 1310 L 90 1310 Z" fill="${accent}"/>
        <path d="M 650 560 L 1010 560 L 1010 1310 L 650 1310 Z" fill="${paper}"/>
        <rect x="140" y="200" width="150" height="740" fill="${ink}"/>
        <rect x="330" y="380" width="150" height="560" fill="${ink}"/>
        <circle cx="830" cy="930" r="130" fill="${ink}"/>
        <path d="M 760 930 H 900 M 830 860 V 1000" stroke="${accent}" stroke-width="16"/>
        ${svgText(120, 1250, "MATÉRIA", 104, "Bebas Neue", paper, 400, 'letter-spacing="4"')}
        ${svgText(690, 180, "02", 120, "Bebas Neue", paper, 400)}
      `;
    } else {
      body = `
        <rect width="${w}" height="${h}" fill="${paper}"/>
        <rect x="0" y="0" width="${w}" height="390" fill="${accent}"/>
        <rect x="90" y="470" width="920" height="2" fill="${ink}"/>
        <rect x="90" y="620" width="920" height="2" fill="${ink}"/>
        <rect x="90" y="770" width="920" height="2" fill="${ink}"/>
        <rect x="90" y="920" width="920" height="2" fill="${ink}"/>
        ${svgText(90, 300, "SILÊNCIO", 160, "Bebas Neue", ink, 400, 'letter-spacing="2"')}
        ${svgText(90, 590, "MENOS RUÍDO.", 64, "Bebas Neue", ink, 400)}
        ${svgText(90, 740, "MAIS PRESENÇA.", 64, "Bebas Neue", ink, 400)}
        ${svgText(90, 890, "UM GESTO POR TELA.", 42, "Inter", ink, 600, 'letter-spacing="3"')}
        <circle cx="900" cy="1120" r="90" fill="${ink}"/>
        <path d="M 860 1120 L 940 1120" stroke="${accent}" stroke-width="14"/>
      `;
    }
    return {
      path: `assets/media/agency-study-${index}.png`,
      filename: `agency-study-${index}.png`,
      role: index === 1 ? "hero" : "media",
      alt: `Estudo visual autoral ${index} com tipografia e geometria em contraste`,
      width: w, height: h, svg: svgWrap(w, h, "", body),
    };
  };
  return [make(1), make(2), make(3)];
}

function digitalPlans(palette: LandingPalette): LandingAssetPlan[] {
  const w = 900, h = 1260;
  const cover = `
    <rect width="${w}" height="${h}" fill="#E9E0CF"/>
    <rect x="70" y="70" width="760" height="1120" fill="${palette.primary}"/>
    <rect x="70" y="70" width="760" height="1120" fill="none" stroke="${palette.ink}" stroke-width="6"/>
    <circle cx="450" cy="430" r="190" fill="none" stroke="${palette.accent}" stroke-width="18"/>
    <circle cx="450" cy="430" r="110" fill="${palette.accent}" opacity="0.92"/>
    <path d="M 120 990 H 780 M 120 1030 H 560" stroke="${palette.surface}" stroke-width="8"/>
    ${svgText(130, 250, "MÉTODO", 118, "DM Serif Display", palette.surface)}
    ${svgText(130, 360, "FOCO", 160, "DM Serif Display", palette.accent)}
    ${svgText(130, 930, "menos ruído, mais trabalho que importa", 30, "Inter", palette.surface, 500)}
    ${svgText(130, 1120, "GUIA DIGITAL + PLANILHAS", 24, "Inter", palette.accent, 600, 'letter-spacing="4"')}
  `;
  const pw = 1100, ph = 760;
  const pages = `
    <rect width="${pw}" height="${ph}" fill="${palette.surfaceAlt}"/>
    <rect x="80" y="80" width="430" height="600" fill="${palette.surface}" transform="rotate(-4 295 380)"/>
    <rect x="560" y="80" width="430" height="600" fill="${palette.surface}" transform="rotate(3 775 380)"/>
    <rect x="130" y="140" width="200" height="20" fill="${palette.primary}"/>
    <rect x="130" y="200" width="320" height="10" fill="${palette.muted}" opacity="0.4"/>
    <rect x="130" y="230" width="290" height="10" fill="${palette.muted}" opacity="0.4"/>
    <rect x="130" y="280" width="160" height="16" fill="${palette.accent}"/>
    <rect x="130" y="330" width="320" height="10" fill="${palette.muted}" opacity="0.35"/>
    <rect x="130" y="360" width="300" height="10" fill="${palette.muted}" opacity="0.35"/>
    <rect x="130" y="410" width="320" height="160" fill="${palette.surfaceAlt}"/>
    <rect x="620" y="140" width="310" height="34" fill="${palette.primary}"/>
    <rect x="620" y="200" width="310" height="60" fill="${palette.surfaceAlt}"/>
    <rect x="620" y="276" width="310" height="60" fill="${palette.surfaceAlt}"/>
    <rect x="620" y="352" width="310" height="60" fill="${palette.surfaceAlt}"/>
    <rect x="620" y="428" width="310" height="60" fill="${palette.surfaceAlt}"/>
    <circle cx="930" cy="590" r="48" fill="${palette.accent}"/>
    ${grainDots(pw, ph, 250, palette.ink, 71)}
  `;
  return [
    { path: "assets/media/digital-cover.png", filename: "digital-cover.png", role: "hero", alt: "Capa do guia Método Foco em verde-floresta, creme e terracota", width: w, height: h, svg: svgWrap(w, h, "", cover) },
    { path: "assets/media/digital-pages.png", filename: "digital-pages.png", role: "media", alt: "Páginas internas e planilha de ciclos do guia Método Foco", width: pw, height: ph, svg: svgWrap(pw, ph, "", pages) },
  ];
}

function threePlans(palette: LandingPalette, brandName: string): LandingAssetPlan[] {
  const w = 1200, h = 1200;
  const poster = `
    <rect width="${w}" height="${h}" fill="${palette.background}"/>
    <rect x="70" y="70" width="1060" height="1060" fill="none" stroke="${palette.border}" stroke-width="2"/>
    <ellipse cx="600" cy="620" rx="360" ry="320" fill="${palette.primary}" opacity="0.10"/>
    <ellipse cx="600" cy="920" rx="290" ry="52" fill="#000" opacity="0.55"/>
    <path d="M 430 420 L 770 420 L 750 880 C 746 930 690 960 600 960 C 510 960 454 930 450 880 Z" fill="#2D3034" stroke="#55585C" stroke-width="3"/>
    <ellipse cx="600" cy="420" rx="170" ry="42" fill="#202326" stroke="#55585C" stroke-width="3"/>
    <ellipse cx="600" cy="420" rx="118" ry="24" fill="${palette.primary}" opacity="0.92"/>
    <path d="M 478 600 H 722 M 478 700 H 722 M 478 800 H 722" stroke="#4A4E52" stroke-width="3" opacity="0.4"/>
    <circle cx="600" cy="760" r="20" fill="${palette.primary}"/>
    ${grainDots(w, h, 350, palette.ink, 83)}
    ${svgText(110, 160, brandName.toUpperCase(), 54, "Inter", palette.ink, 800, 'letter-spacing="4"')}
    ${svgText(110, 1040, "som 360° + luz ambiente", 30, "Inter", palette.muted, 400, 'letter-spacing="2"')}
  `;
  const dw = 1200, dh = 900;
  const detail = `
    <rect width="${dw}" height="${dh}" fill="${palette.surfaceAlt}"/>
    <rect x="0" y="0" width="${dw}" height="${dh}" fill="none" stroke="${palette.border}" stroke-width="2"/>
    <circle cx="860" cy="430" r="300" fill="${palette.background}"/>
    <path d="M 700 430 C 700 300 780 210 900 210 L 1020 210 L 1020 650 L 900 650 C 780 650 700 560 700 430 Z" fill="#2D3034"/>
    <rect x="740" y="250" width="150" height="360" rx="75" fill="#4A4E52"/>
    <path d="M 780 300 V 560 M 820 300 V 560 M 860 300 V 560" stroke="#2D3034" stroke-width="8" opacity="0.55"/>
    <circle cx="930" cy="430" r="46" fill="${palette.primary}"/>
    ${grainDots(dw, dh, 250, palette.ink, 89)}
    ${svgText(80, 140, "TECIDO ACÚSTICO", 28, "Inter", palette.ink, 700, 'letter-spacing="5"')}
    ${svgText(80, 800, "alumínio usinado • difusor leitoso", 30, "Inter", palette.muted, 400)}
  `;
  return [
    { path: "assets/media/three-product-poster.png", filename: "three-product-poster.png", role: "hero", alt: `Poster ilustrativo do alto-falante ${brandName} em acabamento grafite`, width: w, height: h, svg: svgWrap(w, h, "", poster) },
    { path: "assets/media/three-product-detail.png", filename: "three-product-detail.png", role: "media", alt: "Detalhe editorial do tecido acústico e do aro de luz do produto", width: dw, height: dh, svg: svgWrap(dw, dh, "", detail) },
  ];
}

export interface LandingAssetPlanInput {
  archetype: LandingArchetype;
  brandName: string;
  product: string;
  headline: string;
  palette: LandingPalette;
  fonts: LandingFonts;
  content: Record<string, unknown>;
  material: string;
}

export function buildLandingAssetPlans(input: LandingAssetPlanInput): LandingAssetPlan[] {
  const plans: LandingAssetPlan[] = [logoPlan(input.brandName, input.palette, input.archetype)];
  switch (input.archetype) {
    case "saas": plans.push(saasMeshPlan(input.palette)); break;
    case "restaurant": plans.push(...restaurantPlans(input.palette)); break;
    case "launch": plans.push(...launchPlans(input.palette)); break;
    case "lead-capture": plans.push(...leadCapturePlans(input.palette)); break;
    case "agency": plans.push(...agencyPlans(input.palette)); break;
    case "digital-product": plans.push(...digitalPlans(input.palette)); break;
    case "three-d": plans.push(...threePlans(input.palette, input.brandName)); break;
    default: plans.push(...leadCapturePlans(input.palette)); break;
  }
  return plans;
}

// Re-export helpers used by renderer / quality / engine.
export {
  rec as landingRec,
  arr as landingArr,
  str as landingStr,
  firstStr as landingFirstStr,
  num as landingNum,
  stringList as landingStringList,
  escapeHtml as escapeLandingHtml,
  escapeAttr as escapeLandingAttr,
  safeAnchor as landingAnchor,
  slug as landingSlug,
  externalUrlOrUndefined as safeExternalUrl,
  colorOr as landingColorOr,
};
