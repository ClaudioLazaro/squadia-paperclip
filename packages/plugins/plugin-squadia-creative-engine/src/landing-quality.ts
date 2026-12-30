import sharp from "sharp";
import {
  LANDING_ANTI_SLOP_RULES,
  LANDING_AUDIT_SCHEMA,
  LANDING_PLACEHOLDER_PATTERNS,
  LANDING_SLOP_PHRASES,
  applyLandingEdits,
  normalizeLandingDocument,
  parseLandingInstruction,
  scanLandingSecurity,
  landingRec as rec,
  landingArr as arr,
  landingStr as str,
  landingFirstStr as firstStr,
  landingNum as num,
  landingStringList as stringList,
  type LandingDocument,
  type LandingSection,
  type LandingForm,
  type LandingFormStep,
  type LandingField,
} from "./landing.js";

// ---------------------------------------------------------------------------
// Landing Page Quality — static audit, browser audit checks, visual metrics,
// deterministic optimization. Every check is evidence-based; no fake proof.
// ---------------------------------------------------------------------------

export type LandingCheckCategory =
  | "seo"
  | "accessibility"
  | "performance"
  | "conversion"
  | "content"
  | "security"
  | "antiSlop"
  | "brand"
  | "responsive"
  | "forms"
  | "visual";

export interface LandingAuditCheck {
  id: string;
  category: LandingCheckCategory;
  status: "pass" | "warn" | "fail" | "info";
  severity: "critical" | "major" | "minor" | "info";
  message: string;
  evidence?: unknown;
}

export interface LandingAuditScores {
  overall: number;
  seo: number;
  accessibility: number;
  performance: number;
  conversion: number;
  content: number;
  security: number;
  antiSlop: number;
  brand: number;
  responsive: number;
  forms: number;
  visual: number;
}

export interface LandingStaticAudit {
  checks: LandingAuditCheck[];
  scores: LandingAuditScores;
  criticalFailures: string[];
  metrics: Record<string, unknown>;
  limitations: string[];
}

export interface LandingBrowserMetrics {
  viewport: { name: string; width: number; height: number };
  title: string;
  description: string;
  htmlLang: string;
  h1Count: number;
  headings: Array<{ level: number; text: string; visible: boolean }>;
  documentWidth: number;
  viewportWidth: number;
  horizontalOverflow: boolean;
  overflowingElements: Array<{ selector: string; right: number; width: number }>;
  scrollHeight: number;
  domNodes: number;
  images: Array<{ src: string; alt: string; complete: boolean; naturalWidth: number; naturalHeight: number; loading: string; width: number; height: number }>;
  links: Array<{ href: string; text: string; empty: boolean; target: string; rel: string }>;
  emptyLinks: number;
  buttons: Array<{ text: string; type: string; disabled: boolean; width: number; height: number }>;
  smallTapTargets: Array<{ selector: string; text: string; width: number; height: number }>;
  forms: Array<{ id: string; visible: boolean; fields: number; required: number; labelsOk: number; labelsMissing: number; consent: boolean; honeypot: boolean; submitText: string; steps: number }>;
  contrast: { tested: number; failures: Array<{ text: string; selector: string; ratio: number; fontSize: number; color: string; background: string }>; minRatio: number | null };
  roundedCardElements: number;
  shadowElements: number;
  gradientElements: number;
  sectionCount: number;
  mainSections: number;
  animationsRunning: number;
  resourceCount: number;
  totalTransferBytes: number;
  jsBytes: number;
  cssBytes: number;
  imageBytes: number;
  fontBytes: number;
  domContentLoadedMs: number | null;
  loadMs: number | null;
  consoleErrors: number;
  failedRequests: number;
  ctaAboveFold: boolean;
  primaryCtaVisible: boolean;
  formVisible: boolean;
  renderedTextLength: number;
  bodyText: string;
  sectionsCountOk: boolean;
}

export interface LandingScreenshotMetrics {
  width: number;
  height: number;
  mean: number;
  stddev: number;
  nonBlank: boolean;
  dominantColors: string[];
  brandColorCoverage: number;
  screenshotPath?: string;
  viewport?: string;
}

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

const CATEGORY_WEIGHTS: Record<LandingCheckCategory, number> = {
  seo: 0.09,
  accessibility: 0.14,
  performance: 0.09,
  conversion: 0.13,
  content: 0.08,
  security: 0.08,
  antiSlop: 0.09,
  brand: 0.05,
  responsive: 0.06,
  forms: 0.09,
  visual: 0.10,
};

export function computeLandingScores(checks: LandingAuditCheck[]): LandingAuditScores {
  const categories: LandingCheckCategory[] = ["seo", "accessibility", "performance", "conversion", "content", "security", "antiSlop", "brand", "responsive", "forms", "visual"];
  const scores = {} as Record<LandingCheckCategory, number>;
  for (const category of categories) {
    const list = checks.filter((c) => c.category === category && c.status !== "info");
    let score = 100;
    for (const check of list) {
      if (check.status === "fail") score -= check.severity === "critical" ? 45 : check.severity === "major" ? 16 : 8;
      else if (check.status === "warn") score -= 5;
    }
    scores[category] = clampScore(score);
  }
  let weightSum = 0;
  let weighted = 0;
  for (const category of categories) {
    const hasChecks = checks.some((c) => c.category === category && c.status !== "info");
    if (!hasChecks) continue;
    weightSum += CATEGORY_WEIGHTS[category];
    weighted += scores[category] * CATEGORY_WEIGHTS[category];
  }
  const overall = weightSum > 0 ? weighted / weightSum : 0;
  return { overall: clampScore(overall), ...scores } as LandingAuditScores;
}

export function collectLandingCriticalFailures(checks: LandingAuditCheck[]): string[] {
  return checks.filter((c) => c.status === "fail" && c.severity === "critical").map((c) => `${c.id}: ${c.message}`);
}

// --- color helpers ---
interface RGB { r: number; g: number; b: number; a: number }

export function parseCssColor(value: string): RGB | null {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (raw === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (raw === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (raw === "black") return { r: 0, g: 0, b: 0, a: 1 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(raw);
  if (hex) {
    const h = hex[1]!;
    if (h.length === 3 || h.length === 4) {
      return {
        r: parseInt(h[0]! + h[0]!, 16), g: parseInt(h[1]! + h[1]!, 16), b: parseInt(h[2]! + h[2]!, 16),
        a: h.length === 4 ? parseInt(h[3]! + h[3]!, 16) / 255 : 1,
      };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
      };
    }
    return null;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(raw);
  if (rgb) {
    let a = 1;
    if (rgb[4] !== undefined) a = rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: Number.isFinite(a) ? a : 1 };
  }
  return null;
}

export function relativeLuminance(color: Pick<RGB, "r" | "g" | "b">): number {
  const chan = (v: number) => {
    const s = Math.max(0, Math.min(255, v)) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(color.r) + 0.7152 * chan(color.g) + 0.0722 * chan(color.b);
}

export function contrastRatio(fg: string, bg: string): number {
  const a = parseCssColor(fg);
  const b = parseCssColor(bg);
  if (!a || !b) return 0;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

function rgbToHex(c: RGB): string {
  return `#${[c.r, c.g, c.b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Adjusts foreground color (lighten/darken) until it reaches the minimum contrast against bg. */
export function ensureContrast(fg: string, bg: string, minimum: number): string {
  const parsedFg = parseCssColor(fg);
  const parsedBg = parseCssColor(bg);
  if (!parsedFg || !parsedBg) return fg;
  if (contrastRatio(fg, bg) >= minimum) return rgbToHex(parsedFg);
  const bgLum = relativeLuminance(parsedBg);
  const targetDark = bgLum > 0.45;
  let best = rgbToHex(parsedFg);
  for (let step = 1; step <= 50; step += 1) {
    const t = step / 50;
    const candidate = targetDark
      ? { r: parsedFg.r * (1 - t), g: parsedFg.g * (1 - t), b: parsedFg.b * (1 - t), a: 1 }
      : { r: parsedFg.r + (255 - parsedFg.r) * t, g: parsedFg.g + (255 - parsedFg.g) * t, b: parsedFg.b + (255 - parsedFg.b) * t, a: 1 };
    best = rgbToHex(candidate);
    if (contrastRatio(best, bg) >= minimum) return best;
  }
  return targetDark ? "#000000" : "#FFFFFF";
}

// --- static checks ---
function add(checks: LandingAuditCheck[], check: LandingAuditCheck): void {
  checks.push(check);
}

function pass(checks: LandingAuditCheck[], id: string, category: LandingCheckCategory, message: string, evidence?: unknown): void {
  add(checks, { id, category, status: "pass", severity: "info", message, ...(evidence !== undefined ? { evidence } : {}) });
}
function fail(checks: LandingAuditCheck[], id: string, category: LandingCheckCategory, severity: LandingAuditCheck["severity"], message: string, evidence?: unknown): void {
  add(checks, { id, category, status: "fail", severity, message, ...(evidence !== undefined ? { evidence } : {}) });
}
function warn(checks: LandingAuditCheck[], id: string, category: LandingCheckCategory, message: string, evidence?: unknown): void {
  add(checks, { id, category, status: "warn", severity: "minor", message, ...(evidence !== undefined ? { evidence } : {}) });
}

function collectText(doc: LandingDocument): string {
  const parts: string[] = [];
  const walk = (value: unknown, depth = 0) => {
    if (typeof value === "string") { parts.push(value); return; }
    if (depth > 8 || value === null || value === undefined) return;
    if (Array.isArray(value)) { value.forEach((v) => walk(v, depth + 1)); return; }
    if (typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k === "mock" || k === "scene3d" || k === "storyboard") continue;
        if (["url", "href", "path", "contentType", "sha256", "assetId"].includes(k)) continue;
        walk(v, depth + 1);
      }
    }
  };
  for (const s of doc.sections) walk(s.props);
  walk(doc.seo);
  for (const f of doc.forms) {
    walk(f.title); walk(f.description); walk(f.steps); walk(f.successTitle); walk(f.successMessage);
    walk(f.consentLabel); walk(f.privacyText);
  }
  return parts.join("\n");
}

export function auditLandingStatic(docInput: LandingDocument, rendered: { html: string; css: string; js: string }): LandingStaticAudit {
  const doc = normalizeLandingDocument(docInput, docInput);
  const checks: LandingAuditCheck[] = [];
  const html = rendered.html;
  const css = rendered.css;
  const js = rendered.js;
  const text = collectText(doc);
  const textLower = text.toLowerCase();
  const allText = `${text}\n${doc.seo.title}\n${doc.seo.description}`;
  const allLower = allText.toLowerCase();

  // ----- SEO -----
  const titleLen = doc.seo.title.length;
  if (titleLen >= 25 && titleLen <= 65) pass(checks, "seo.title.length", "seo", `Título SEO com ${titleLen} caracteres (faixa recomendada 25–65).`);
  else if (titleLen > 0) fail(checks, "seo.title.length", "seo", "major", `Título SEO com ${titleLen} caracteres; ajuste para 25–65 para não truncar na busca.`, { title: doc.seo.title });
  else fail(checks, "seo.title.length", "seo", "critical", "Página sem título SEO.");
  const descLen = doc.seo.description.length;
  if (descLen >= 80 && descLen <= 170) pass(checks, "seo.description.length", "seo", `Descrição SEO com ${descLen} caracteres.`);
  else if (descLen > 0) fail(checks, "seo.description.length", "seo", "major", `Descrição SEO com ${descLen} caracteres; ajuste para 80–170.`, { description: doc.seo.description });
  else fail(checks, "seo.description.length", "seo", "critical", "Página sem meta description.");
  const h1s = (html.match(/<h1\b/gi) ?? []).length;
  if (h1s === 1) pass(checks, "seo.h1.single", "seo", "Exatamente um H1 na página.");
  else fail(checks, "seo.h1.single", "seo", h1s === 0 ? "critical" : "major", `Encontrados ${h1s} elementos H1; deve haver exatamente 1.`);
  const headingLevels = Array.from(html.matchAll(/<h([1-6])\b[^>]*>/gi)).map((m) => Number(m[1]));
  let skipIssue: string | null = null;
  let prev = 0;
  for (const level of headingLevels) {
    if (prev > 0 && level > prev + 1) { skipIssue = `h${prev} seguido de h${level}`; break; }
    prev = level;
  }
  if (!skipIssue) pass(checks, "seo.heading.order", "seo", "Hierarquia de títulos sem saltos.");
  else warn(checks, "seo.heading.order", "seo", `Hierarquia de títulos com salto (${skipIssue}).`);
  if (/<meta\s+property="og:title"|<meta\s+name="twitter:card"/i.test(html)) pass(checks, "seo.meta.og", "seo", "Open Graph/Twitter Card presentes.");
  else fail(checks, "seo.meta.og", "seo", "major", "Metadados Open Graph/Twitter ausentes.");
  if (doc.seo.keywords.length >= 3) pass(checks, "seo.keywords", "seo", `${doc.seo.keywords.length} palavras-chave declaradas.`);
  else warn(checks, "seo.keywords", "seo", "Poucas palavras-chave declaradas (menos de 3).");
  const jsonLdMatch = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html);
  if (jsonLdMatch) {
    try {
      const parsed = JSON.parse(jsonLdMatch[1]!);
      if (parsed && typeof parsed === "object") pass(checks, "seo.jsonld", "seo", "JSON-LD presente e válido.");
      else fail(checks, "seo.jsonld", "seo", "minor", "JSON-LD vazio ou inválido.");
    } catch {
      fail(checks, "seo.jsonld", "seo", "major", "JSON-LD presente mas com JSON inválido.");
    }
  } else warn(checks, "seo.jsonld", "seo", "JSON-LD ausente (recomendado quando há URL canônica).");
  if (/<html\s+lang="[a-z]{2}(?:-[A-Z]{2})?"/i.test(html)) pass(checks, "seo.lang", "seo", "Atributo lang definido no HTML.");
  else fail(checks, "seo.lang", "seo", "critical", "Atributo lang ausente no HTML.");
  if (doc.seo.robots.includes("index")) pass(checks, "seo.robots", "seo", "Página liberada para indexação (robots).");
  else warn(checks, "seo.robots", "seo", "Página marcada como noindex; confirme se é intencional.");
  if (doc.seo.canonical) pass(checks, "seo.canonical", "seo", "URL canônica definida.");
  else add(checks, { id: "seo.canonical", category: "seo", status: "info", severity: "info", message: "Sem URL canônica definida (esperado antes da publicação)." });
  if (/<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1"/i.test(html)) pass(checks, "seo.viewport", "seo", "Meta viewport responsiva presente.");
  else fail(checks, "seo.viewport", "seo", "critical", "Meta viewport ausente ou incorreta.");

  // ----- Accessibility (static) -----
  if (doc.settings.showSkipLink && /class="lp-skip"/.test(html)) pass(checks, "a11y.skip_link", "accessibility", "Link de pular para o conteúdo presente.");
  else fail(checks, "a11y.skip_link", "accessibility", "major", "Link de pular para o conteúdo ausente.");
  const inputTags = Array.from(html.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)).filter((m) => !/type="(hidden|submit|button)"/i.test(m[2] ?? ""));
  let missingLabels = 0;
  for (const match of inputTags) {
    const attrs = match[2] ?? "";
    const idMatch = /\bid="([^"]+)"/.exec(attrs);
    const hasAria = /\baria-label(?:ledby)?="/.test(attrs);
    const hasLabel = idMatch ? html.includes(`for="${idMatch[1]}"`) : false;
    // Implicit labels (<label> wrapping the control) are valid HTML/WCAG.
    let insideLabel = false;
    if (!hasAria && !hasLabel && match.index !== undefined) {
      const before = html.slice(0, match.index);
      insideLabel = (before.match(/<label\b/gi) ?? []).length > (before.match(/<\/label>/gi) ?? []).length;
    }
    if (!hasAria && !hasLabel && !insideLabel) missingLabels += 1;
  }
  if (missingLabels === 0) pass(checks, "a11y.inputs.labels", "accessibility", `${inputTags.length} campos com rótulo associado.`);
  else fail(checks, "a11y.inputs.labels", "accessibility", "major", `${missingLabels} campos sem rótulo/aria-label.`, { missingLabels });
  const imgTags = Array.from(html.matchAll(/<img\b([^>]*)>/gi));
  const imgsMissingAlt = imgTags.filter((m) => !/\balt="/i.test(m[1] ?? "")).length;
  if (imgsMissingAlt === 0) pass(checks, "a11y.images.alt", "accessibility", `${imgTags.length} imagens com atributo alt.`);
  else fail(checks, "a11y.images.alt", "accessibility", "major", `${imgsMissingAlt} imagens sem alt.`, { imgsMissingAlt });
  if (/<header\b/.test(html) && /<main\b/.test(html) && /<footer\b/.test(html)) pass(checks, "a11y.landmarks", "accessibility", "Landmarks header/main/footer presentes.");
  else fail(checks, "a11y.landmarks", "accessibility", "major", "Landmarks semânticos incompletos.");
  if (/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(css)) pass(checks, "a11y.reduced_motion", "accessibility", "CSS respeita prefers-reduced-motion.");
  else fail(checks, "a11y.reduced_motion", "accessibility", "major", "CSS sem regra prefers-reduced-motion.");
  if (/:focus-visible\{[^}]*outline:3px solid/.test(css.replace(/\s+/g, "")) || /:focus-visible\{[^}]*outline:/.test(css)) pass(checks, "a11y.focus_visible", "accessibility", "Foco visível estilizado.");
  else fail(checks, "a11y.focus_visible", "accessibility", "major", "Sem estilo de foco visível.");
  if (/min-height:48px/.test(css) && /\.lp-btn\{/.test(css)) pass(checks, "a11y.tap_targets_css", "accessibility", "Botões e campos com alvo de toque de 48px.");
  else warn(checks, "a11y.tap_targets_css", "accessibility", "Alvo de toque mínimo de 48px não confirmado no CSS.");
  if (/tabindex="[1-9]/.test(html)) fail(checks, "a11y.tabindex", "accessibility", "major", "tabindex positivo encontrado (quebra ordem natural de foco).");
  else pass(checks, "a11y.tabindex", "accessibility", "Sem tabindex positivo.");
  if (/aria-expanded="false"[^>]*aria-controls=/.test(html) || /data-nav-toggle/.test(html)) pass(checks, "a11y.aria_states", "accessibility", "Controles interativos expõem estado ARIA.");
  else warn(checks, "a11y.aria_states", "accessibility", "Controles interativos sem estado ARIA explícito.");
  const rawExternalBlank = Array.from(html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)).filter((m) => !/rel="[^"]*noopener/.test(m[0]));
  if (rawExternalBlank.length === 0) pass(checks, "a11y.external_rel", "accessibility", "Links externos com target=_blank usam rel=noopener.");
  else fail(checks, "a11y.external_rel", "accessibility", "minor", `${rawExternalBlank.length} links target=_blank sem rel=noopener.`);

  // ----- Performance (static) -----
  const cssBytes = Buffer.byteLength(css, "utf8");
  const jsBytes = Buffer.byteLength(js, "utf8");
  if (cssBytes <= 90_000) pass(checks, "perf.css_budget", "performance", `CSS com ${(cssBytes / 1024).toFixed(1)} KB (orçamento ≤ 90 KB).`);
  else warn(checks, "perf.css_budget", "performance", `CSS com ${(cssBytes / 1024).toFixed(1)} KB — acima do orçamento de 90 KB.`);
  if (jsBytes <= 55_000) pass(checks, "perf.js_budget", "performance", `JS com ${(jsBytes / 1024).toFixed(1)} KB (orçamento ≤ 55 KB, sem runtime 3D).`);
  else warn(checks, "perf.js_budget", "performance", `JS com ${(jsBytes / 1024).toFixed(1)} KB — acima do orçamento de 55 KB.`);
  const externalAssets = Array.from(html.matchAll(/<(?:script|link|img)\b[^>]*(?:src|href)="(https?:)?\/\/[^"]+"/gi)).map((m) => m[0].slice(0, 120));
  if (externalAssets.length === 0) pass(checks, "perf.no_external_assets", "performance", "Nenhum recurso externo/CDN referenciado no HTML.");
  else fail(checks, "perf.no_external_assets", "performance", "major", `Recursos externos detectados: ${externalAssets.length}.`, { externalAssets });
  const lazyImgs = imgTags.filter((m) => /loading="lazy"/.test(m[1] ?? "")).length;
  const heroImgs = imgTags.filter((m) => /fetchpriority="high"/.test(m[1] ?? "")).length;
  if (imgTags.length === 0 || lazyImgs + heroImgs >= Math.min(imgTags.length, 1)) pass(checks, "perf.images_loading", "performance", `Imagens com carregamento otimizado (${lazyImgs} lazy, ${heroImgs} prioritária).`);
  else warn(checks, "perf.images_loading", "performance", "Imagens sem estratégia de carregamento lazy/prioritário.");
  const imgsMissingDims = imgTags.filter((m) => !/\bwidth="/.test(m[1] ?? "") || !/\bheight="/.test(m[1] ?? "")).length;
  if (imgsMissingDims === 0) pass(checks, "perf.images_dimensions", "performance", "Imagens com width/height explícitos (evita layout shift).");
  else warn(checks, "perf.images_dimensions", "performance", `${imgsMissingDims} imagens sem width/height explícitos.`);
  if (/rel="stylesheet"/.test(html) && !/<style>/.test(html)) pass(checks, "perf.css_external", "performance", "CSS separado em arquivo estático cacheável.");
  else add(checks, { id: "perf.css_external", category: "performance", status: "info", severity: "info", message: "CSS inline (formato single-file) — aceitável para exportação de arquivo único." });
  if ((css.match(/@font-face/g) ?? []).length <= 8) pass(checks, "perf.fonts_subset", "performance", "Subconjunto enxuto de fontes (≤ 8 faces).");
  else warn(checks, "perf.fonts_subset", "performance", "Muitas faces de fonte; reduza para melhorar o carregamento.");

  // ----- Conversion -----
  const hero = doc.sections.find((s) => s.type === "hero");
  const heroProps = rec(hero?.props);
  const primaryText = firstStr(heroProps.primaryCta, doc.strategy.conversion.primaryAction);
  if (primaryText && !/^(saiba mais|clique aqui|enviar|conheça|leia mais)$/i.test(primaryText.trim())) pass(checks, "cro.primary_cta", "conversion", `CTA primário específico: "${primaryText}".`);
  else fail(checks, "cro.primary_cta", "conversion", "major", "CTA primário ausente ou genérico.", { primaryText });
  const ctaOccurrences = (html.match(/class="lp-btn lp-btn--primary/g) ?? []).length;
  if (ctaOccurrences >= 2) pass(checks, "cro.cta_repeat", "conversion", `CTA primário repetido em ${ctaOccurrences} pontos da página.`);
  else warn(checks, "cro.cta_repeat", "conversion", "CTA primário aparece menos de duas vezes.");
  const genericCtas = doc.sections.flatMap((s) => {
    const p = s.props;
    return [firstStr(p.primaryCta), firstStr(p.secondaryCta), firstStr(rec(p.plan).cta)].filter((t) => /^(saiba mais|clique aqui|enviar|conheça|leia mais)$/i.test(t.trim()));
  });
  if (genericCtas.length === 0) pass(checks, "cro.generic_cta", "conversion", "Nenhum CTA genérico de baixo valor encontrado.");
  else fail(checks, "cro.generic_cta", "conversion", "minor", `CTAs genéricos encontrados: ${genericCtas.join(", ")}.`);
  const faqSection = doc.sections.find((s) => s.type === "faq");
  const faqCount = arr(rec(faqSection?.props).items).length;
  const objections = doc.strategy.objections.length;
  if (faqCount + objections >= 3) pass(checks, "cro.objections", "conversion", `${faqCount} FAQs + ${objections} objeções tratadas.`);
  else warn(checks, "cro.objections", "conversion", "Poucas objeções tratadas na página (menos de 3).");
  if (doc.strategy.conversion.riskReversal) pass(checks, "cro.risk_reversal", "conversion", "Reversão de risco declarada (sem promessa inventada).");
  else warn(checks, "cro.risk_reversal", "conversion", "Nenhuma reversão de risco/garantia declarada.");
  const urgencyWords = /(últimas vagas|somente hoje|só hoje|promoção termina|vagas acabando|contagem regressiva|oferta expira)/i;
  const urgencySection = doc.sections.find((s) => urgencyWords.test(JSON.stringify(s.props)));
  if (!urgencySection) pass(checks, "cro.fake_urgency", "conversion", "Nenhuma urgência ou escassez artificial detectada.");
  else fail(checks, "cro.fake_urgency", "conversion", "major", `Urgência/escassez não fornecida encontrada na seção ${urgencySection.id}.`);
  const hasWhatsApp = Boolean(doc.integrations.whatsappNumber) || doc.sections.some((s) => /wa\.me/.test(JSON.stringify(s.props)));
  const hasForm = doc.sections.some((s) => s.type === "form" || (s.type === "hero" && s.variant === "booking-split") || (s.type === "cta" && s.variant === "with-form"));
  if (hasWhatsApp || hasForm) pass(checks, "cro.contact_channel", "conversion", `Canal de conversão presente (${hasForm ? "formulário" : "WhatsApp"}).`);
  else fail(checks, "cro.contact_channel", "conversion", "major", "Página sem formulário nem canal de contato direto.");
  if (doc.settings.stickyCta) pass(checks, "cro.sticky_mobile", "conversion", "CTA fixo mobile habilitado.");
  else add(checks, { id: "cro.sticky_mobile", category: "conversion", status: "info", severity: "info", message: "CTA fixo mobile desabilitado para esta direção de arte." });

  // ----- Forms -----
  if (doc.forms.length > 0) pass(checks, "forms.present", "forms", `${doc.forms.length} formulário(s) configurado(s).`);
  else fail(checks, "forms.present", "forms", "major", "Nenhum formulário configurado.");
  const formsRendered = (html.match(/<form\b/g) ?? []).length;
  if (formsRendered > 0) pass(checks, "forms.rendered", "forms", `${formsRendered} formulário(s) renderizado(s) no HTML.`);
  else fail(checks, "forms.rendered", "forms", "major", "Nenhum formulário encontrado no HTML renderizado.");
  for (const form of doc.forms) {
    if (form.consentLabel && form.privacyText) pass(checks, `forms.consent.${form.id}`, "forms", `Formulário "${form.name}" tem consentimento explícito e aviso de privacidade.`);
    else fail(checks, `forms.consent.${form.id}`, "forms", "critical", `Formulário "${form.name}" sem consentimento/aviso de privacidade.`);
    const fields = form.steps.reduce((sum, s) => sum + s.fields.length, 0);
    if (fields <= 8) pass(checks, `forms.fields.${form.id}`, "forms", `Formulário "${form.name}" com ${fields} campos (baixo atrito).`);
    else warn(checks, `forms.fields.${form.id}`, "forms", `Formulário "${form.name}" com ${fields} campos — considere dividir em mais etapas.`);
    if (form.steps.length > 1) pass(checks, `forms.steps.${form.id}`, "forms", `Formulário "${form.name}" em ${form.steps.length} etapas com progresso.`);
    if (html.includes(`data-landing-form="${form.id}"`) && html.includes('name="_gotcha"')) pass(checks, `forms.honeypot.${form.id}`, "forms", `Formulário "${form.name}" com honeypot anti-spam.`);
    else fail(checks, `forms.honeypot.${form.id}`, "forms", "major", `Formulário "${form.name}" sem honeypot anti-spam.`);
  }
  if (/data-form-config/.test(js) || /leadEndpoint/.test(js)) pass(checks, "forms.endpoint_config", "forms", "Runtime de formulário com configuração de endpoint e fallback.");
  else fail(checks, "forms.endpoint_config", "forms", "major", "Runtime sem configuração de envio do formulário.");

  // ----- Content -----
  const slopFound = LANDING_SLOP_PHRASES.filter((phrase) => allLower.includes(phrase));
  if (slopFound.length === 0) pass(checks, "content.slop", "content", "Nenhum clichê da lista anti-AI-slop encontrado.");
  else fail(checks, "content.slop", "content", "major", `Clichês/genéricos encontrados: ${slopFound.join(", ")}.`, { phrases: slopFound });
  const placeholders: string[] = [];
  for (const pattern of LANDING_PLACEHOLDER_PATTERNS) { if (pattern.test(allText)) placeholders.push(String(pattern)); }
  if (placeholders.length === 0) pass(checks, "content.placeholder", "content", "Nenhum placeholder/lorem ipsum no conteúdo.");
  else fail(checks, "content.placeholder", "content", "critical", "Placeholders/lorem ipsum encontrados no conteúdo.", { placeholders });
  const fakeProofEvidence: string[] = [];
  for (const section of doc.sections) {
    const type = section.type.toLowerCase();
    const p = section.props as Record<string, unknown>;
    if (["testimonials", "depoimentos", "metrics", "clientes"].includes(type)) fakeProofEvidence.push(`seção ${section.id} (${type})`);
    if (Array.isArray(p.testimonials) && p.testimonials.length > 0 && rec(p.testimonials[0]).verified !== true) fakeProofEvidence.push(`testimonials sem verified em ${section.id}`);
    if (Array.isArray(p.metrics) && p.metrics.length > 0 && rec(p.metrics[0]).source === undefined && rec(p.metrics[0]).clientProvided !== true) fakeProofEvidence.push(`metrics sem fonte em ${section.id}`);
    if (Array.isArray(p.clientLogos) && p.clientLogos.length > 0 && p.clientLogosVerified !== true) fakeProofEvidence.push(`clientLogos sem verificação em ${section.id}`);
    if (Array.isArray(p.certifications) && p.certifications.length > 0 && p.certificationsVerified !== true) fakeProofEvidence.push(`certifications sem verificação em ${section.id}`);
  }
  if (fakeProofEvidence.length === 0) pass(checks, "content.fake_proof", "content", "Nenhuma prova social, métrica, cliente ou certificação inventada.");
  else fail(checks, "content.fake_proof", "content", "critical", `Provas não verificadas encontradas: ${fakeProofEvidence.join("; ")}.`, { evidence: fakeProofEvidence });
  const missingPurpose = doc.sections.filter((s) => !s.purpose || s.purpose.length < 12).map((s) => s.id);
  if (missingPurpose.length === 0) pass(checks, "content.section_purpose", "content", "Todas as seções têm propósito estratégico declarado.");
  else fail(checks, "content.section_purpose", "content", "minor", `Seções sem propósito claro: ${missingPurpose.join(", ")}.`);
  const contentFacts = [doc.strategy.product, doc.strategy.valueProposition, ...doc.strategy.differentiators].filter((x) => x && x.length > 10);
  if (contentFacts.length >= 2) pass(checks, "content.specific_copy", "content", "Copy ancorada em produto, proposta de valor e diferenciais do briefing.");
  else warn(checks, "content.specific_copy", "content", "Briefing com poucos dados específicos; copy pode soar genérica.");
  const sectionCount = doc.sections.length;
  if (sectionCount >= 4 && sectionCount <= 16) pass(checks, "content.section_count", "content", `${sectionCount} seções — extensão adequada para conversão.`);
  else warn(checks, "content.section_count", "content", `${sectionCount} seções fora da faixa recomendada (4–16).`);

  // ----- Security -----
  const docSecurity = scanLandingSecurity(doc);
  if (docSecurity.ok) pass(checks, "sec.document_scan", "security", "Documento aprovado na varredura de segurança (sem scripts/APIs privilegiadas).");
  else fail(checks, "sec.document_scan", "security", "critical", `Documento reprovado na segurança: ${docSecurity.findings.filter((f) => f.severity === "error").map((f) => f.message).join("; ")}`);
  const generatedScan = scanGeneratedLandingArtifacts(html, css, js);
  if (generatedScan.length === 0) pass(checks, "sec.generated_scan", "security", "HTML/CSS/JS gerados sem APIs privilegiadas, eval ou injeção.");
  else fail(checks, "sec.generated_scan", "security", "critical", `Artefatos gerados contêm padrões proibidos: ${generatedScan.join("; ")}.`);
  if (externalAssets.length === 0) pass(checks, "sec.external_resources", "security", "Sem carregamento de scripts/estilos remotos.");
  else fail(checks, "sec.external_resources", "security", "major", "Recursos remotos detectados no HTML.");
  if (!/__TAURI__|__TAURI_INTERNALS__/i.test(`${html}\n${css}\n${js}`)) pass(checks, "sec.tauri_isolation", "security", "Nenhuma referência à API privilegiada do Tauri.");
  else fail(checks, "sec.tauri_isolation", "security", "critical", "Referência a API privilegiada do Tauri detectada.");
  if (doc.integrations.leadEndpoint || doc.forms.some((f) => f.webhookUrl) || doc.forms.some((f) => f.whatsappNumber) || doc.integrations.whatsappNumber) pass(checks, "sec.lead_delivery", "security", "Destino de leads configurado (endpoint/webhook/WhatsApp).");
  else warn(checks, "sec.lead_delivery", "security", "Sem destino de leads configurado; defina leadEndpoint ou WhatsApp antes de publicar.");

  // ----- Anti-slop -----
  const radii = doc.theme.radii;
  const allRounded = radii.card >= 20 && radii.button >= 20 && radii.input >= 16;
  if (!allRounded) pass(checks, "slop.radii", "antiSlop", `Raios coerentes com a direção (card ${radii.card}px, botão ${radii.button}px).`);
  else warn(checks, "slop.radii", "antiSlop", "Todos os raios estão altos; risco de aparência genérica de template arredondado.");
  const gradientCount = (css.match(/(?:linear|radial|conic)-gradient\(/g) ?? []).length;
  if (gradientCount <= 10) pass(checks, "slop.gradients", "antiSlop", `Uso contido de gradientes no CSS (${gradientCount} ocorrências).`);
  else fail(checks, "slop.gradients", "antiSlop", "major", `${gradientCount} gradientes no CSS — excesso de gradientes decorativos.`);
  const shadowCount = (css.match(/box-shadow\s*:\s*(?!none)/g) ?? []).length;
  if (shadowCount <= 8) pass(checks, "slop.shadows", "antiSlop", `Sombras controladas (${shadowCount} declarações).`);
  else fail(checks, "slop.shadows", "antiSlop", "minor", `${shadowCount} declarações de box-shadow — risco de sombras excessivas.`);
  const types = doc.sections.map((s) => s.type);
  const variants = doc.sections.map((s) => `${s.type}:${s.variant}`);
  const maxVariantRepeat = variants.reduce((max, v) => Math.max(max, variants.filter((x) => x === v).length), 0);
  if (new Set(types).size >= 4 && maxVariantRepeat <= 2) pass(checks, "slop.section_variety", "antiSlop", `${new Set(types).size} tipos de seção distintos, sem blocos repetidos em série.`);
  else fail(checks, "slop.section_variety", "antiSlop", "major", "Pouca variedade estrutural ou seções repetidas em série (risco de página template).");
  const hasPurposeFaq = doc.sections.some((s) => s.type === "faq" || s.type === "product-demo" || s.type === "calculator" || s.type === "menu" || s.type === "curriculum" || s.type === "comparison" || s.type === "showcase");
  if (hasPurposeFaq) pass(checks, "slop.functional_sections", "antiSlop", "Seções funcionais específicas do segmento presentes (demo, menu, simulador, módulos, comparativo ou estudos).");
  else warn(checks, "slop.functional_sections", "antiSlop", "Poucas seções funcionais específicas do segmento.");
  if (/\.lp-reveal|@keyframes lp-marquee/.test(css) && /prefers-reduced-motion/.test(css)) pass(checks, "slop.motion_purpose", "antiSlop", "Movimento contido e com alternativa reduced-motion.");
  else warn(checks, "slop.motion_purpose", "antiSlop", "Movimento sem fallback reduced-motion claro.");
  if (doc.artDirection.antiSlop.length >= 8 && doc.artDirection.originality) pass(checks, "slop.guidelines", "antiSlop", "Direção de arte registra diretrizes anti-slop e política de originalidade.");
  else fail(checks, "slop.guidelines", "antiSlop", "minor", "Direção de arte sem diretrizes anti-slop/originalidade registradas.");
  const roleBg = doc.assets.filter((a) => a.role === "background").length;
  if (roleBg <= 1) pass(checks, "slop.background_restraint", "antiSlop", "Uso comedido de fundos ilustrados (no máximo 1 asset de fundo).");
  else warn(checks, "slop.background_restraint", "antiSlop", "Múltiplos assets de fundo competem com o conteúdo.");

  // ----- Brand -----
  const logo = doc.assets.find((a) => a.role === "logo");
  if (logo) pass(checks, "brand.logo", "brand", `Logo presente (${logo.path}).`);
  else fail(checks, "brand.logo", "brand", "major", "Logo da marca ausente na página.");
  const inkBgContrast = contrastRatio(doc.theme.palette.ink, doc.theme.palette.background);
  if (inkBgContrast >= 7) pass(checks, "brand.contrast_text", "brand", `Contraste texto/fundo ${inkBgContrast}:1 (AAA).`);
  else if (inkBgContrast >= 4.5) pass(checks, "brand.contrast_text", "brand", `Contraste texto/fundo ${inkBgContrast}:1 (AA).`);
  else fail(checks, "brand.contrast_text", "brand", "critical", `Contraste texto/fundo insuficiente: ${inkBgContrast}:1.`, { ratio: inkBgContrast });
  const onPrimary = doc.theme.palette.onPrimary || (doc.theme.dark ? "#14100A" : "#FFFFFF");
  const buttonContrast = contrastRatio(onPrimary, doc.theme.palette.primary);
  if (buttonContrast >= 4.5) pass(checks, "brand.contrast_primary_button", "brand", `Contraste botão primário ${buttonContrast}:1.`);
  else fail(checks, "brand.contrast_primary_button", "brand", "major", `Contraste do botão primário insuficiente: ${buttonContrast}:1.`, { ratio: buttonContrast });
  const mutedContrast = contrastRatio(doc.theme.palette.muted, doc.theme.palette.background);
  if (mutedContrast >= 4.5) pass(checks, "brand.contrast_muted", "brand", `Contraste texto secundário ${mutedContrast}:1.`);
  else fail(checks, "brand.contrast_muted", "brand", "major", `Contraste do texto secundário insuficiente: ${mutedContrast}:1.`, { ratio: mutedContrast });
  const allowedFonts = new Set(["Inter", "Poppins", "DM Serif Display", "Bebas Neue"]);
  const fontsOk = [doc.theme.fonts.display, doc.theme.fonts.heading, doc.theme.fonts.body, doc.theme.fonts.accent].filter(Boolean).every((f) => allowedFonts.has(String(f)));
  if (fontsOk) pass(checks, "brand.fonts_bundled", "brand", "Tipografia usa fontes OFL embarcadas (sem CDN).");
  else warn(checks, "brand.fonts_bundled", "brand", "Fonte fora do catálogo embarcado; verifique fallback local.");
  if (doc.artDirection.id && doc.artDirection.name && doc.artDirection.layout && doc.artDirection.imagery) pass(checks, "brand.art_direction", "brand", `Direção de arte definida: ${doc.artDirection.name}.`);
  else fail(checks, "brand.art_direction", "brand", "major", "Direção de arte incompleta.");

  // ----- Responsive (static) -----
  const mediaQueries = (css.match(/@media\s*\(max-width:/g) ?? []).length;
  if (mediaQueries >= 2) pass(checks, "resp.media_queries", "responsive", `${mediaQueries} breakpoints responsivos definidos.`);
  else fail(checks, "resp.media_queries", "responsive", "major", "Poucos breakpoints responsivos (menos de 2).");
  if (/font-size:clamp\(/.test(css)) pass(checks, "resp.fluid_type", "responsive", "Tipografia fluida com clamp().");
  else warn(checks, "resp.fluid_type", "responsive", "Sem tipografia fluida (clamp).");
  if (/overflow-x:hidden/.test(css)) pass(checks, "resp.overflow_guard", "responsive", "Proteção contra overflow horizontal no body.");
  else warn(checks, "resp.overflow_guard", "responsive", "Sem proteção explícita de overflow horizontal.");
  if (/grid-template-columns/.test(css)) pass(checks, "resp.layout_reflow", "responsive", "Grids com reflow responsivo definido.");
  else warn(checks, "resp.layout_reflow", "responsive", "Poucos grids responsivos detectados.");

  const scores = computeLandingScores(checks);
  return {
    checks,
    scores,
    criticalFailures: collectLandingCriticalFailures(checks),
    metrics: {
      titleLength: titleLen,
      descriptionLength: descLen,
      cssBytes,
      jsBytes,
      htmlBytes: Buffer.byteLength(html, "utf8"),
      sectionCount,
      formCount: doc.forms.length,
      assetCount: doc.assets.length,
      slopPhrases: slopFound,
      gradients: gradientCount,
      shadows: shadowCount,
      mediaQueries,
      inkBgContrast,
      buttonContrast,
      mutedContrast,
    },
    limitations: [
      "Auditoria estática cobre estrutura, SEO, segurança, copy e orçamentos; contraste renderizado, overflow real, formulários funcionais e peso transferido são verificados no ciclo de navegador headless.",
      "Não usa Lighthouse/axe-core como binários externos; as verificações equivalentes são nativas e determinísticas (WCAG 2.2 AA heurístico + SEO técnico + performance).",
    ],
  };
}

export function scanGeneratedLandingArtifacts(html: string, css: string, js: string): string[] {
  const findings: string[] = [];
  const combined = `${html}\n${js}`;
  if (/__TAURI__|__TAURI_INTERNALS__/i.test(combined)) findings.push("referência à API Tauri");
  if (/(^|[^A-Za-z0-9_])eval\s*\(/.test(js)) findings.push("eval() no runtime");
  if (/new\s+Function\s*\(/.test(js)) findings.push("new Function() no runtime");
  if (/document\.write\s*\(/.test(js)) findings.push("document.write() no runtime");
  if (/\.innerHTML\s*=/.test(js)) findings.push("innerHTML no runtime");
  if (/javascript\s*:/i.test(html)) findings.push("URL javascript:");
  if (/<script[^>]+src="(?:https?:)?\/\//i.test(html)) findings.push("script remoto no HTML");
  if (/<link[^>]+href="(?:https?:)?\/\//i.test(html)) findings.push("stylesheet/recurso remoto no HTML");
  if (/@import\s+(?:url\()?['"]?(?:https?:)?\/\//i.test(css)) findings.push("import CSS remoto");
  if (/url\(\s*['"]?(?:https?:)?\/\//i.test(css)) findings.push("url() remota no CSS");
  if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script[\s\S]*?<\/script>/gi, ""))) findings.push("handler inline on*= no HTML");
  return findings;
}

// --- browser audit checks ---
export function buildBrowserAuditChecks(metrics: LandingBrowserMetrics): LandingAuditCheck[] {
  const checks: LandingAuditCheck[] = [];
  const vp = metrics.viewport;
  if (!metrics.horizontalOverflow && metrics.overflowingElements.length === 0) {
    pass(checks, `browser.overflow.${vp.name}`, "responsive", `${vp.name} (${vp.width}px): sem overflow horizontal.`);
  } else {
    fail(checks, `browser.overflow.${vp.name}`, "responsive", "critical", `${vp.name} (${vp.width}px): overflow horizontal detectado (${metrics.documentWidth}px > ${metrics.viewportWidth}px).`, { overflowing: metrics.overflowingElements.slice(0, 8) });
  }
  const broken = metrics.images.filter((i) => !i.complete || i.naturalWidth === 0);
  if (broken.length === 0) pass(checks, `browser.images.${vp.name}`, "performance", `${vp.name}: ${metrics.images.length} imagens carregadas.`);
  else fail(checks, `browser.images.${vp.name}`, "performance", "major", `${vp.name}: ${broken.length} imagem(ns) quebrada(s)/não carregada(s).`, { broken: broken.map((b) => b.src).slice(0, 8) });
  if (metrics.contrast.failures.length === 0) pass(checks, `browser.contrast.${vp.name}`, "accessibility", `${vp.name}: ${metrics.contrast.tested} textos avaliados, nenhuma falha de contraste WCAG AA (mínimo ${metrics.contrast.minRatio ?? "n/a"}:1).`);
  else fail(checks, `browser.contrast.${vp.name}`, "accessibility", "major", `${vp.name}: ${metrics.contrast.failures.length} falha(s) de contraste WCAG AA.`, { failures: metrics.contrast.failures.slice(0, 10) });
  if (metrics.smallTapTargets.length === 0) pass(checks, `browser.tap_targets.${vp.name}`, "accessibility", `${vp.name}: alvos de toque ≥ 24px.`);
  else fail(checks, `browser.tap_targets.${vp.name}`, "accessibility", "minor", `${vp.name}: ${metrics.smallTapTargets.length} alvo(s) de toque menores que 24px.`, { targets: metrics.smallTapTargets.slice(0, 8) });
  if (metrics.consoleErrors === 0 && metrics.failedRequests === 0) pass(checks, `browser.errors.${vp.name}`, "performance", `${vp.name}: sem erros de console ou requisições falhas.`);
  else fail(checks, `browser.errors.${vp.name}`, "performance", "major", `${vp.name}: ${metrics.consoleErrors} erro(s) de console, ${metrics.failedRequests} requisição(ões) falha(s).`);
  if (metrics.h1Count === 1 && metrics.headings.some((h) => h.level === 1 && h.visible)) pass(checks, `browser.h1.${vp.name}`, "accessibility", `${vp.name}: H1 único e visível.`);
  else fail(checks, `browser.h1.${vp.name}`, "accessibility", "major", `${vp.name}: H1 ausente, duplicado ou invisível (${metrics.h1Count}).`);
  if (metrics.emptyLinks === 0) pass(checks, `browser.links.${vp.name}`, "accessibility", `${vp.name}: ${metrics.links.length} links com texto acessível.`);
  else fail(checks, `browser.links.${vp.name}`, "accessibility", "major", `${vp.name}: ${metrics.emptyLinks} link(s) sem texto acessível.`);
  const missingLabels = metrics.forms.reduce((sum, f) => sum + f.labelsMissing, 0);
  if (metrics.forms.length === 0) {
    add(checks, { id: `browser.forms.${vp.name}`, category: "forms", status: "info", severity: "info", message: `${vp.name}: página sem formulário (conversão por CTA direto).` });
  } else if (missingLabels === 0) pass(checks, `browser.forms.${vp.name}`, "forms", `${vp.name}: ${metrics.forms.length} formulário(s) com rótulos acessíveis.`);
  else fail(checks, `browser.forms.${vp.name}`, "forms", "major", `${vp.name}: ${missingLabels} campo(s) sem rótulo acessível.`);
  if (vp.name === "desktop") {
    if (metrics.domNodes <= 1800) pass(checks, "browser.dom_size", "performance", `DOM com ${metrics.domNodes} nós (leve).`);
    else warn(checks, "browser.dom_size", "performance", `DOM com ${metrics.domNodes} nós — acima do recomendado (1800).`);
    if (metrics.totalTransferBytes <= 2_500_000) pass(checks, "browser.page_weight", "performance", `Peso transferido ${(metrics.totalTransferBytes / 1024).toFixed(0)} KB (orçamento ≤ 2,5 MB).`);
    else if (metrics.totalTransferBytes <= 6_000_000) warn(checks, "browser.page_weight", "performance", `Peso transferido ${(metrics.totalTransferBytes / 1024).toFixed(0)} KB — acima de 2,5 MB.`);
    else fail(checks, "browser.page_weight", "performance", "major", `Peso transferido ${(metrics.totalTransferBytes / 1024).toFixed(0)} KB — muito acima do orçamento.`);
    if (metrics.primaryCtaVisible) pass(checks, "browser.cta_above_fold", "conversion", "CTA primário visível na primeira dobra (desktop).");
    else fail(checks, "browser.cta_above_fold", "conversion", "major", "CTA primário não visível na primeira dobra (desktop).");
    if (metrics.ctaAboveFold) pass(checks, "browser.hero_cta_fold", "conversion", "Ação principal acima da dobra.");
    else warn(checks, "browser.hero_cta_fold", "conversion", "Ação principal abaixo da dobra.");
    if (metrics.renderedTextLength >= 600) pass(checks, "browser.content_length", "content", `Conteúdo renderizado com ${metrics.renderedTextLength} caracteres.`);
    else warn(checks, "browser.content_length", "content", "Conteúdo renderizado curto — verifique se a página tem substância suficiente.");
    if (metrics.sectionsCountOk) pass(checks, "browser.sections_rendered", "content", `${metrics.mainSections} seções renderizadas em <main>.`);
    else fail(checks, "browser.sections_rendered", "content", "major", "Poucas seções renderizadas em <main>.");
    const cardLike = Math.max(1, metrics.roundedCardElements + metrics.shadowElements);
    if (metrics.roundedCardElements <= 14 && metrics.shadowElements <= 10) pass(checks, "browser.anti_slop.surfaces", "antiSlop", `Superfícies contidas: ${metrics.roundedCardElements} elementos arredondados e ${metrics.shadowElements} com sombra.`);
    else warn(checks, "browser.anti_slop.surfaces", "antiSlop", `Muitos elementos arredondados/sombreados (${metrics.roundedCardElements}/${metrics.shadowElements}) — revise anti-slop.`);
    if (metrics.gradientElements <= 12) pass(checks, "browser.anti_slop.gradients", "antiSlop", `Gradientes renderizados contidos (${metrics.gradientElements} elementos).`);
    else warn(checks, "browser.anti_slop.gradients", "antiSlop", `Muitos elementos com gradiente (${metrics.gradientElements}).`);
    void cardLike;
    if (metrics.domContentLoadedMs !== null && metrics.domContentLoadedMs <= 2500) pass(checks, "browser.dcl", "performance", `DOMContentLoaded em ${Math.round(metrics.domContentLoadedMs)} ms.`);
    else warn(checks, "browser.dcl", "performance", `DOMContentLoaded em ${metrics.domContentLoadedMs === null ? "n/a" : Math.round(metrics.domContentLoadedMs) + " ms"} — acima de 2,5 s.`);
  }
  return checks;
}

export function buildVisualAuditChecks(screenshots: LandingScreenshotMetrics[], vision?: { available: boolean; summary?: Record<string, unknown>; reason?: string } | null): LandingAuditCheck[] {
  const checks: LandingAuditCheck[] = [];
  if (screenshots.length === 0) {
    warn(checks, "visual.screenshots", "visual", "Nenhum screenshot capturado para análise visual.");
    return checks;
  }
  const blank = screenshots.filter((s) => !s.nonBlank);
  if (blank.length === 0) pass(checks, "visual.non_blank", "visual", `${screenshots.length} screenshots reais capturados sem tela em branco.`);
  else fail(checks, "visual.non_blank", "visual", "critical", `${blank.length} screenshot(s) em branco.`);
  const desktop = screenshots.find((s) => s.viewport === "desktop") ?? screenshots[0]!;
  if (desktop.brandColorCoverage >= 0.02) pass(checks, "visual.brand_presence", "visual", `Paleta da marca presente no render (${(desktop.brandColorCoverage * 100).toFixed(1)}% de pixels próximos às cores da marca).`);
  else warn(checks, "visual.brand_presence", "visual", `Baixa presença das cores da marca no render (${(desktop.brandColorCoverage * 100).toFixed(1)}%).`);
  if (desktop.stddev >= 18) pass(checks, "visual.contrast_variety", "visual", `Imagem com variação visual saudável (desvio ${desktop.stddev.toFixed(1)}).`);
  else warn(checks, "visual.contrast_variety", "visual", `Render com pouco contraste visual (desvio ${desktop.stddev.toFixed(1)}).`);
  if (vision?.available && vision.summary) {
    const summary = rec(vision.summary);
    const overall = num(summary.overall ?? summary.score);
    if (overall !== undefined && overall >= 75) pass(checks, "visual.multimodal", "visual", `Revisão multimodal aprovou a página (nota ${overall}/100).`);
    else if (overall !== undefined) fail(checks, "visual.multimodal", "visual", "major", `Revisão multimodal apontou problemas visuais (nota ${overall}/100).`, { summary });
    else pass(checks, "visual.multimodal", "visual", "Revisão multimodal executada.");
    for (const issue of arr(summary.issues).slice(0, 6)) {
      warn(checks, "visual.multimodal_issue", "visual", String(typeof issue === "string" ? issue : firstStr(rec(issue).message, rec(issue).issue) || "Problema visual apontado"));
    }
  } else {
    add(checks, { id: "visual.multimodal", category: "visual", status: "info", severity: "info", message: `Revisão multimodal indisponível (${vision?.reason ?? "provedor de visão não configurado/ autorizado"}); análise visual determinística usada.` });
  }
  return checks;
}

// --- screenshot analysis (sharp; real pixel stats) ---
export async function analyzeLandingScreenshot(buffer: Buffer, doc: LandingDocument, viewport: string, screenshotPath?: string): Promise<LandingScreenshotMetrics> {
  const image = sharp(buffer).removeAlpha().resize(240, 240, { fit: "inside" });
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const pixels = info.width * info.height;
  let sum = 0;
  let sumSq = 0;
  const buckets = new Map<string, number>();
  let brandPixels = 0;
  const brandColors = [doc.theme.palette.primary, doc.theme.palette.accent, doc.theme.palette.background, doc.theme.palette.surface, doc.theme.palette.ink]
    .map((c) => parseCssColor(c)).filter((c): c is RGB => Boolean(c && c.a > 0.5));
  for (let i = 0; i < pixels; i += 1) {
    const r = data[i * channels] ?? 0;
    const g = data[i * channels + 1] ?? 0;
    const b = data[i * channels + 2] ?? 0;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += lum;
    sumSq += lum * lum;
    const key = `${Math.round(r / 32) * 32},${Math.round(g / 32) * 32},${Math.round(b / 32) * 32}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
    const nearBrand = brandColors.some((c) => Math.abs(c.r - r) + Math.abs(c.g - g) + Math.abs(c.b - b) < 120);
    if (nearBrand) brandPixels += 1;
  }
  const mean = sum / pixels;
  const variance = Math.max(0, sumSq / pixels - mean * mean);
  const stddev = Math.sqrt(variance);
  const dominantColors = [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([key]) => {
    const [r, g, b] = key.split(",").map(Number);
    return rgbToHex({ r: r ?? 0, g: g ?? 0, b: b ?? 0, a: 1 });
  });
  return {
    width: info.width,
    height: info.height,
    mean: Math.round(mean * 100) / 100,
    stddev: Math.round(stddev * 100) / 100,
    nonBlank: stddev >= 3 && pixels > 0,
    dominantColors,
    brandColorCoverage: Math.round((brandPixels / Math.max(1, pixels)) * 10000) / 10000,
    ...(screenshotPath ? { screenshotPath } : {}),
    viewport,
  };
}

// --- optimizer ---
function replaceSlop(text: string, doc: LandingDocument): { text: string; replaced: string[] } {
  let out = text;
  const replaced: string[] = [];
  const product = doc.strategy.product || doc.brandName;
  const value = doc.strategy.valueProposition || doc.strategy.differentiators[0] || "uma proposta clara e específica para o seu contexto";
  const replacements: Array<[RegExp, string]> = [
    [/solução inovadora/gi, `${product || "proposta"} com proposta clara`],
    [/solução completa/gi, `${product || "solução"} de ponta a ponta`],
    [/transforme seu negócio/gi, `organize a rotina do seu negócio`],
    [/transformar seu negócio/gi, `organizar a rotina do seu negócio`],
    [/leve para o próximo nível/gi, `avance com um próximo passo claro`],
    [/levar para o próximo nível/gi, `avançar com um próximo passo claro`],
    [/desbloqueie todo o potencial/gi, `coloque o essencial em prática`],
    [/experiência única e inesquecível/gi, `uma experiência pensada nos detalhes`],
    [/no mundo atual/gi, `na rotina de hoje`],
    [/cada vez mais competitivo/gi, `com atenção ao que diferencia`],
    [/líder de mercado/gi, `referência no que faz`],
    [/resultados garantidos/gi, `acompanhamento claro de cada etapa`],
    [/sinergia/gi, `integração`],
    [/disruptivo/gi, `direto ao ponto`],
    [/revolucionário/gi, `bem resolvido`],
    [/eleve sua empresa/gi, `fortaleça sua operação`],
    [/um novo patamar/gi, `um próximo passo concreto`],
    [/atendimento personalizado e de qualidade/gi, `atendimento próximo e cuidadoso`],
    [/sua satisfação é nossa prioridade/gi, `cuidamos de cada detalhe do atendimento`],
    [/toque aqui/gi, "fale com o time"],
    [/clique aqui/gi, "fale com o time"],
  ];
  for (const [pattern, replacement] of replacements) {
    if (pattern.test(out)) {
      const found = out.match(pattern)?.[0] ?? String(pattern);
      replaced.push(found);
      out = out.replace(pattern, replacement);
    }
  }
  if (/lorem ipsum/i.test(out)) {
    replaced.push("lorem ipsum");
    out = out.replace(/lorem ipsum[^.!?\n]*[.!?]?/gi, `${value}.`);
  }
  for (const tokenPattern of [/\{\{[^}]+\}\}/g, /\[inserir[^\]]*\]/gi, /\[placeholder[^\]]*\]/gi, /\bTODO\b/g, /\bTBD\b/g]) {
    if (tokenPattern.test(out)) {
      replaced.push(String(tokenPattern));
      out = out.replace(tokenPattern, "");
    }
  }
  return { text: out.replace(/\s{2,}/g, " ").trim(), replaced };
}

function sanitizeTextDeep(value: unknown, doc: LandingDocument, replaced: string[], depth = 0): unknown {
  if (typeof value === "string") {
    const result = replaceSlop(value, doc);
    if (result.replaced.length > 0) replaced.push(...result.replaced);
    return result.text;
  }
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeTextDeep(v, doc, replaced, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "scene3d") { out[k] = v; continue; }
      out[k] = sanitizeTextDeep(v, doc, replaced, depth + 1);
    }
    return out;
  }
  return value;
}

export interface LandingOptimizeResult {
  doc: LandingDocument;
  applied: string[];
  warnings: string[];
  edits: Array<Record<string, unknown>>;
}

export function optimizeLandingDocument(docInput: LandingDocument, options: {
  instruction?: string;
  operations?: Array<Record<string, unknown>>;
  checks?: LandingAuditCheck[];
  focus?: string;
} = {}): LandingOptimizeResult {
  let doc = normalizeLandingDocument(docInput, docInput);
  const applied: string[] = [];
  const warnings: string[] = [];
  const edits: Array<Record<string, unknown>> = [];
  const checksById = new Map((options.checks ?? []).map((c) => [c.id, c]));
  const hasIssue = (prefix: string): boolean => {
    if (checksById.size === 0) return true;
    for (const check of checksById.values()) {
      if (check.id.startsWith(prefix) && check.status !== "pass") return true;
    }
    return false;
  };
  const failedIds = new Set((options.checks ?? []).filter((c) => c.status === "fail" || c.status === "warn").map((c) => c.id));
  const need = (id: string): boolean => failedIds.size === 0 || failedIds.has(id) || failedIds.has(id.split(".").slice(0, 2).join("."));
  void hasIssue;

  // 1) explicit instructions / operations
  if (options.instruction) {
    const ops = parseLandingInstruction(options.instruction, doc);
    if (ops.length > 0) edits.push(...ops);
    else warnings.push("Instrução não reconhecida para otimização automática; aplicando correções determinísticas de qualidade.");
  }
  if (options.operations && options.operations.length > 0) edits.push(...options.operations);
  if (edits.length > 0) {
    const result = applyLandingEdits(doc, edits);
    doc = result.doc;
    applied.push(...result.changed.map((c) => `edit:${firstStr(c.type)}`));
    warnings.push(...result.warnings);
  }

  // 2) SEO fixes
  if (need("seo.title.length") && (doc.seo.title.length < 25 || doc.seo.title.length > 65)) {
    let title = `${doc.brandName} — ${doc.strategy.valueProposition || doc.strategy.product || doc.sections.find((s) => s.type === "hero")?.label || "Proposta"}`;
    title = title.replace(/\s+/g, " ").trim();
    if (title.length > 60) title = `${title.slice(0, 57).trimEnd()}…`;
    if (title.length < 25) title = `${title} | ${doc.artDirection.name}`.slice(0, 60);
    doc = normalizeLandingDocument({ ...doc, seo: { ...doc.seo, title } }, doc);
    applied.push("seo:title ajustado para faixa 25–65");
  }
  if (need("seo.description.length") && (doc.seo.description.length < 80 || doc.seo.description.length > 170)) {
    let description = [doc.seo.description, doc.strategy.valueProposition, doc.strategy.differentiators.slice(0, 2).join(". ")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (description.length < 80) description = `${doc.brandName}: ${description} ${doc.strategy.objective}`.replace(/\s+/g, " ");
    if (description.length > 158) description = `${description.slice(0, 155).trimEnd()}…`;
    doc = normalizeLandingDocument({ ...doc, seo: { ...doc.seo, description } }, doc);
    applied.push("seo:description ajustada para faixa 80–170");
  }
  if (need("seo.keywords") && doc.seo.keywords.length < 3) {
    const keywords = Array.from(new Set([...doc.seo.keywords, doc.brandName.toLowerCase(), doc.strategy.product.toLowerCase().slice(0, 50), ...doc.strategy.differentiators.slice(0, 2).map((d) => d.toLowerCase().slice(0, 40))].filter((k) => k.length >= 2))).slice(0, 10);
    doc = normalizeLandingDocument({ ...doc, seo: { ...doc.seo, keywords } }, doc);
    applied.push("seo:palavras-chave complementadas");
  }
  if (!doc.seo.ogTitle || !doc.seo.ogDescription) {
    doc = normalizeLandingDocument({ ...doc, seo: { ...doc.seo, ogTitle: doc.seo.ogTitle || doc.seo.title, ogDescription: doc.seo.ogDescription || doc.seo.description } }, doc);
    applied.push("seo:Open Graph preenchido");
  }

  // 3) Accessibility & forms fixes
  if (!doc.settings.showSkipLink) {
    doc = normalizeLandingDocument({ ...doc, settings: { ...doc.settings, showSkipLink: true } }, doc);
    applied.push("a11y:skip link reativado");
  }
  doc.forms = doc.forms.map((form) => {
    let changed = false;
    const next: LandingForm = { ...form };
    if (!next.consentLabel) { next.consentLabel = "Concordo em receber contato sobre este pedido e li o aviso de privacidade."; changed = true; }
    if (!next.privacyText) { next.privacyText = "Usamos seus dados somente para responder a este contato. Não vendemos nem compartilhamos suas informações."; changed = true; }
    if (!next.successMessage) { next.successMessage = "Retornaremos em breve pelo canal informado."; changed = true; }
    if (!next.successTitle) { next.successTitle = "Recebemos seu contato."; changed = true; }
    if (!next.source) { next.source = `landing:${doc.archetype}`; changed = true; }
    next.steps = next.steps.map((step) => ({
      ...step,
      fields: step.fields.map((f, i) => {
        if (!f.label) { changed = true; return { ...f, label: f.name || `Campo ${i + 1}` }; }
        return f;
      }),
    }));
    if (changed) applied.push(`forms:${next.id} consentimento/privacidade/rótulos garantidos`);
    return next;
  });

  // 4) CTA clarity
  const genericCta = /^(saiba mais|clique aqui|enviar|conheça|leia mais)$/i;
  const desiredCta = doc.strategy.conversion.primaryAction && !genericCta.test(doc.strategy.conversion.primaryAction) ? doc.strategy.conversion.primaryAction : "Falar com o time";
  let ctaChanged = false;
  doc.sections = doc.sections.map((section) => {
    const p = rec(section.props);
    let next: Record<string, unknown> | null = null;
    for (const key of ["primaryCta", "secondaryCta"]) {
      if (typeof p[key] === "string" && genericCta.test(String(p[key]).trim())) {
        next = { ...(next ?? p), [key]: desiredCta };
        ctaChanged = true;
      }
    }
    if (next) return { ...section, props: next as LandingSection["props"] };
    return section;
  });
  if (doc.sections.some((s) => s.type === "pricing" && s.variant === "single-offer")) {
    doc.sections = doc.sections.map((s) => {
      if (s.type !== "pricing" || s.variant !== "single-offer") return s;
      const p = rec(s.props);
      const plan = rec(p.plan);
      if (typeof plan.cta === "string" && genericCta.test(plan.cta)) {
        return { ...s, props: { ...p, plan: { ...plan, cta: desiredCta } } as LandingSection["props"] };
      }
      return s;
    });
  }
  if (ctaChanged) { docsStrategySync(doc, desiredCta); applied.push("cro:CTAs genéricos substituídos por ação específica"); }

  // 5) Contrast fixes
  const palette = { ...doc.theme.palette };
  const fixedInk = ensureContrast(palette.ink, palette.background, 7);
  if (fixedInk !== palette.ink) { palette.ink = fixedInk; applied.push("brand:contraste texto/fundo ajustado para AAA"); }
  const fixedMuted = ensureContrast(palette.muted, palette.background, 4.5);
  if (fixedMuted !== palette.muted) { palette.muted = fixedMuted; applied.push("brand:contraste do texto secundário ajustado para AA"); }
  const fixedSurfaceMuted = ensureContrast(palette.muted, palette.surface, 4.5);
  if (fixedSurfaceMuted !== palette.muted) { palette.muted = fixedSurfaceMuted; }
  const onPrimary = palette.onPrimary || (doc.theme.dark ? "#14100A" : "#FFFFFF");
  const fixedButtonText = ensureContrast(onPrimary, palette.primary, 4.5);
  if (fixedButtonText !== onPrimary) { palette.onPrimary = fixedButtonText; applied.push("brand:contraste do botão primário ajustado para AA"); }
  if (JSON.stringify(palette) !== JSON.stringify(doc.theme.palette)) {
    doc = normalizeLandingDocument({ ...doc, theme: { ...doc.theme, palette } }, doc);
  }

  // 6) Copy cleanup (slop / placeholders) across sections, forms, seo
  const replacedSlop: string[] = [];
  const cleanedSections = doc.sections.map((section) => ({
    ...section,
    label: String(sanitizeTextDeep(section.label, doc, replacedSlop)),
    purpose: String(sanitizeTextDeep(section.purpose, doc, replacedSlop)),
    props: sanitizeTextDeep(section.props, doc, replacedSlop) as LandingSection["props"],
  }));
  const cleanedSeo = sanitizeTextDeep(doc.seo, doc, replacedSlop) as LandingDocument["seo"];
  if (replacedSlop.length > 0) {
    doc = normalizeLandingDocument({ ...doc, sections: cleanedSections, seo: cleanedSeo }, doc);
    applied.push(`content:clichês/placeholders substituídos (${Array.from(new Set(replacedSlop)).slice(0, 6).join(", ")})`);
  } else {
    doc = normalizeLandingDocument({ ...doc, sections: cleanedSections }, doc);
  }

  // 7) Conversion helpers (sticky CTA + risk reversal) when issue found
  if ((failOrWarn(checksById, "cro.sticky_mobile") || doc.settings.stickyCta === false && doc.archetype === "lead-capture") && ["lead-capture", "restaurant", "digital-product", "three-d", "launch"].includes(doc.archetype)) {
    if (!doc.settings.stickyCta) {
      doc = normalizeLandingDocument({ ...doc, settings: { ...doc.settings, stickyCta: true } }, doc);
      applied.push("cro:CTA fixo mobile ativado");
    }
  }
  if (!doc.strategy.conversion.riskReversal) {
    doc.strategy.conversion.riskReversal = doc.archetype === "digital-product" ? "Garantia de 7 dias para acessar o material e pedir reembolso se não fizer sentido." : "Você fala com uma pessoa do time antes de assumir qualquer compromisso.";
    applied.push("cro:reversão de risco explicitada");
  }

  // 8) Performance: ensure images have alt/dimensions via asset refs; lazy/priority are renderer defaults.
  let altFixes = 0;
  doc.assets = doc.assets.map((asset) => {
    if (!asset.alt) { altFixes += 1; return { ...asset, alt: `${asset.role === "logo" ? "Logotipo" : "Imagem"} de ${doc.brandName}` }; }
    return asset;
  });
  if (altFixes > 0) applied.push(`a11y:${altFixes} textos alternativos preenchidos`);
  // ensure section image alt text exists
  doc.sections = doc.sections.map((section) => {
    const p = rec(section.props);
    if (p.imagePath && !str(p.imageAlt)) {
      const asset = doc.assets.find((a) => a.path === str(p.imagePath));
      return { ...section, props: { ...(p as Record<string, unknown>), imageAlt: asset?.alt || `Imagem de ${doc.brandName}` } as LandingSection["props"] };
    }
    return section;
  });

  doc = normalizeLandingDocument(doc, doc);
  return { doc, applied: Array.from(new Set(applied)), warnings, edits };
}

function failOrWarn(checksById: Map<string, LandingAuditCheck>, prefix: string): boolean {
  for (const check of checksById.values()) if (check.id.startsWith(prefix) && (check.status === "fail" || check.status === "warn")) return true;
  return false;
}

function docsStrategySync(doc: LandingDocument, cta: string): void {
  doc.strategy.conversion.primaryAction = cta;
}

// ---------------------------------------------------------------------------
// Browser audit scripts (executed in Chromium via puppeteer-core)
// ---------------------------------------------------------------------------

export const LANDING_BROWSER_AUDIT_SCRIPT = `(() => {
  function parseColor(value) {
    var raw = String(value || "").trim().toLowerCase();
    if (!raw || raw === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    var m = /^rgba?\\(([^)]+)\\)$/.exec(raw);
    if (!m) return null;
    var parts = m[1].split(/[,\\s\\/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    var a = parts.length > 3 ? (parts[3].slice(-1) === "%" ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1;
    return { r: parseFloat(parts[0]), g: parseFloat(parts[1]), b: parseFloat(parts[2]), a: isFinite(a) ? a : 1 };
  }
  function lum(c) {
    function ch(v) { v = Math.max(0, Math.min(255, v)) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  }
  function ratio(a, b) { var l1 = lum(a), l2 = lum(b); var hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); }
  function visible(el) {
    if (!el) return false;
    var cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function sel(el) {
    if (!el) return "";
    if (el.id) return "#" + el.id;
    var tag = el.tagName.toLowerCase();
    if (el.className && typeof el.className === "string") {
      var cls = el.className.trim().split(/\\s+/).filter(function(c){return c && c.indexOf("lp-") === 0;}).slice(0, 2).join(".");
      if (cls) return tag + "." + cls;
    }
    var parent = el.parentElement;
    return parent ? sel(parent) + " > " + tag : tag;
  }
  function effectiveBg(el) {
    var node = el;
    var depth = 0;
    while (node && depth < 24) {
      var cs = getComputedStyle(node);
      if (cs.backgroundImage && cs.backgroundImage !== "none" && /gradient|url\\(/.test(cs.backgroundImage)) {
        // Over images/gradients contrast is checked visually; skip automated false positives.
        var bgc = parseColor(cs.backgroundColor);
        if (!bgc || bgc.a < 0.92) return null;
      }
      var c = parseColor(cs.backgroundColor);
      if (c && c.a >= 0.92) return c;
      node = node.parentElement;
      depth++;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  var textNodes = [];
  var walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, null);
  while (walker.nextNode()) {
    var tn = walker.currentNode;
    if (!tn.nodeValue || tn.nodeValue.trim().length < 2) continue;
    var parent = tn.parentElement;
    if (!parent) continue;
    var tag = parent.tagName.toLowerCase();
    if (["script","style","noscript","template","title","option"].indexOf(tag) >= 0) continue;
    if (parent.closest(".lp-sr-only,.lp-skip,.lp-honeypot,[aria-hidden='true']")) continue;
    textNodes.push({ node: tn, el: parent });
  }
  var tested = 0, minRatio = null, contrastFailures = [];
  textNodes.forEach(function (entry) {
    var el = entry.el;
    var cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return;
    var rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    var fg = parseColor(cs.color);
    if (!fg) return;
    var bg = effectiveBg(el);
    if (!bg) return;
    var fontSize = parseFloat(cs.fontSize) || 16;
    var weight = parseInt(cs.fontWeight, 10) || 400;
    var large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    var r = ratio(fg, bg);
    tested++;
    if (minRatio === null || r < minRatio) minRatio = r;
    if (r < (large ? 3 : 4.5) && contrastFailures.length < 40) {
      contrastFailures.push({ text: String(entry.node.nodeValue || "").trim().slice(0, 70), selector: sel(el), ratio: Math.round(r * 100) / 100, fontSize: Math.round(fontSize * 10) / 10, color: cs.color, background: "rgb(" + Math.round(bg.r) + "," + Math.round(bg.g) + "," + Math.round(bg.b) + ")" });
    }
  });
  var viewportWidth = window.innerWidth;
  var docWidth = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0);
  var cls = ["lp-btn","lp-nav","lp-menu-tab","lp-finish","lp-billing-toggle","lp-nav-toggle","lp-btn--primary"];
  var overflowing = [];
  if (docWidth > viewportWidth + 1) {
    var all = document.querySelectorAll("body *");
    for (var i = 0; i < all.length && overflowing.length < 12; i++) {
      var el = all[i];
      if (!visible(el)) continue;
      var cs = getComputedStyle(el);
      if (cs.position === "fixed") continue;
      var clipped = false;
      var p = el.parentElement;
      while (p) { var pcs = getComputedStyle(p); if (pcs.overflowX === "hidden" || pcs.overflowX === "clip" || pcs.overflow === "hidden") { clipped = true; break; } p = p.parentElement; }
      if (clipped) continue;
      var r = el.getBoundingClientRect();
      if (r.right > viewportWidth + 1 && r.width > 0) overflowing.push({ selector: sel(el), right: Math.round(r.right), width: Math.round(r.width) });
    }
  }
  var images = Array.prototype.map.call(document.images || [], function (img) {
    return { src: (img.getAttribute("src") || "").slice(0, 220), alt: img.getAttribute("alt") || "", complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, loading: img.getAttribute("loading") || "", width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height };
  });
  var links = []; var emptyLinks = 0;
  Array.prototype.forEach.call(document.querySelectorAll("a[href]"), function (a) {
    var text = (a.getAttribute("aria-label") || a.textContent || "").trim();
    if (!text) emptyLinks++;
    links.push({ href: (a.getAttribute("href") || "").slice(0, 300), text: text.slice(0, 80), empty: !text, target: a.getAttribute("target") || "", rel: a.getAttribute("rel") || "" });
  });
  var buttons = Array.prototype.map.call(document.querySelectorAll("button"), function (b) {
    var r = b.getBoundingClientRect();
    return { text: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 80), type: b.getAttribute("type") || "", disabled: b.disabled, width: Math.round(r.width), height: Math.round(r.height) };
  });
  var smallTargets = [];
  Array.prototype.forEach.call(document.querySelectorAll("button, input:not([type=hidden]), select, textarea, summary, a.lp-btn, .lp-nav a, .lp-menu-tab, .lp-finish, .lp-billing-toggle button, .lp-nav-toggle"), function (el) {
    if (!visible(el)) return;
    var r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) smallTargets.push({ selector: sel(el), text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 50), width: Math.round(r.width), height: Math.round(r.height) });
  });
  var forms = Array.prototype.map.call(document.querySelectorAll("form[data-landing-form]"), function (form) {
    var inputs = Array.prototype.filter.call(form.querySelectorAll("input, select, textarea"), function (el) { return el.type !== "hidden" && el.name !== "_gotcha" && el.name !== "consent"; });
    var labelsOk = 0, labelsMissing = 0;
    inputs.forEach(function (el) {
      var id = el.id;
      var hasLabel = (id && form.querySelector('label[for="' + id + '"]')) || el.getAttribute("aria-label") || el.closest("label");
      if (hasLabel) labelsOk++; else labelsMissing++;
    });
    var r = form.getBoundingClientRect();
    return {
      id: form.getAttribute("data-landing-form") || "", visible: r.width > 0 && r.height > 0,
      fields: inputs.length, required: inputs.filter(function (el) { return el.required; }).length,
      labelsOk: labelsOk, labelsMissing: labelsMissing,
      consent: Boolean(form.querySelector('input[name="consent"]')),
      honeypot: Boolean(form.querySelector('input[name="_gotcha"]')),
      submitText: ((form.querySelector('[data-form-submit]') || {}).textContent || "").trim().slice(0, 60),
      steps: form.querySelectorAll("[data-form-step]").length,
    };
  });
  var headings = Array.prototype.map.call(document.querySelectorAll("h1,h2,h3,h4,h5,h6"), function (h) {
    return { level: Number(h.tagName.slice(1)), text: (h.textContent || "").trim().slice(0, 100), visible: visible(h) };
  });
  var roundedCards = 0, shadows = 0, gradients = 0, elements = document.querySelectorAll("body *");
  for (var e = 0; e < elements.length; e++) {
    var node = elements[e];
    if (!visible(node)) continue;
    var ncs = getComputedStyle(node);
    var br = parseFloat(ncs.borderTopLeftRadius) || 0;
    var bg = parseColor(ncs.backgroundColor);
    var hasSurface = (bg && bg.a > 0.1) || ncs.backgroundImage !== "none";
    if (br >= 12 && hasSurface) roundedCards++;
    if (ncs.boxShadow && ncs.boxShadow !== "none") shadows++;
    if (ncs.backgroundImage && /gradient\\(/.test(ncs.backgroundImage)) gradients++;
  }
  var resources = performance.getEntriesByType ? performance.getEntriesByType("resource") : [];
  var totalTransfer = 0, jsBytes = 0, cssBytes = 0, imgBytes = 0, fontBytes = 0, failed = 0;
  resources.forEach(function (r) {
    var size = r.transferSize || r.encodedBodySize || 0;
    totalTransfer += size;
    var n = String(r.name || "").toLowerCase();
    if (/\\.js(\\?|$)/.test(n)) jsBytes += size;
    if (/\\.css(\\?|$)/.test(n)) cssBytes += size;
    if (/\\.(png|jpe?g|webp|gif|svg)(\\?|$)/.test(n)) imgBytes += size;
    if (/\\.(woff2?|ttf|otf)(\\?|$)/.test(n)) fontBytes += size;
    if (r.responseStatus && r.responseStatus >= 400) failed++;
  });
  var nav = performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
  var cta = document.querySelector('[data-lp-cta="primary"]');
  var ctaRect = cta ? cta.getBoundingClientRect() : null;
  var bodyText = (document.body && document.body.innerText ? document.body.innerText : "").replace(/\\s+/g, " ").trim();
  return {
    title: document.title,
    description: (document.querySelector('meta[name="description"]') || {}).content || "",
    htmlLang: document.documentElement.getAttribute("lang") || "",
    h1Count: document.querySelectorAll("h1").length,
    headings: headings,
    documentWidth: docWidth,
    viewportWidth: viewportWidth,
    horizontalOverflow: docWidth > viewportWidth + 1,
    overflowingElements: overflowing,
    scrollHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
    domNodes: elements.length,
    images: images,
    links: links,
    emptyLinks: emptyLinks,
    buttons: buttons,
    smallTapTargets: smallTargets.slice(0, 30),
    forms: forms,
    contrast: { tested: tested, failures: contrastFailures, minRatio: minRatio === null ? null : Math.round(minRatio * 100) / 100 },
    roundedCardElements: roundedCards,
    shadowElements: shadows,
    gradientElements: gradients,
    sectionCount: document.querySelectorAll("[data-section-id]").length,
    mainSections: document.querySelectorAll("main > [data-section-id]").length,
    sectionsCountOk: document.querySelectorAll("main > [data-section-id]").length >= 3,
    animationsRunning: document.getAnimations ? document.getAnimations().filter(function (a) { return a.playState === "running"; }).length : 0,
    resourceCount: resources.length,
    totalTransferBytes: totalTransfer,
    jsBytes: jsBytes, cssBytes: cssBytes, imageBytes: imgBytes, fontBytes: fontBytes,
    domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    loadMs: nav && nav.loadEventEnd ? Math.round(nav.loadEventEnd) : null,
    consoleErrors: 0,
    failedRequests: failed,
    ctaAboveFold: ctaRect ? ctaRect.top < window.innerHeight && ctaRect.bottom > 0 : false,
    primaryCtaVisible: ctaRect ? ctaRect.width > 0 && ctaRect.height > 0 && getComputedStyle(cta).visibility !== "hidden" : false,
    formVisible: forms.some(function (f) { return f.visible; }),
    renderedTextLength: bodyText.length,
    bodyText: bodyText.slice(0, 500)
  };
})()`;

export const LANDING_FORM_TEST_SCRIPT = `(async () => {
  function visible(el) {
    if (!el) return false;
    var cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function setVal(el, value) {
    if (el.tagName === "SELECT") {
      var opt = Array.prototype.filter.call(el.options, function (o) { return o.value && !o.disabled; })[1] || el.options[0];
      if (opt) el.value = opt.value;
    } else if (el.type === "checkbox") {
      el.checked = true;
    } else if (el.type === "radio") {
      el.checked = true;
    } else if (el.type === "email") {
      el.value = "audit@example.test";
    } else if (el.type === "tel") {
      el.value = "11999999999";
    } else if (el.tagName === "TEXTAREA") {
      el.value = "Mensagem de teste da auditoria automática.";
    } else {
      el.value = value || "Teste de auditoria";
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  var form = document.querySelector("form[data-landing-form]");
  if (!form) return { ok: true, skipped: true, reason: "no_form" };
  if (window.__SQUADIA_LANDING_PREVIEW__ !== true) {
    // Never submit real network forms during audit unless preview mode is explicit.
    return { ok: true, skipped: true, reason: "not_preview" };
  }
  try {
    var steps = Array.prototype.slice.call(form.querySelectorAll("[data-form-step]"));
    if (steps.length === 0) steps = [form];
    for (var i = 0; i < steps.length; i++) {
      var step = steps[i];
      var fields = Array.prototype.slice.call(step.querySelectorAll("input, select, textarea")).filter(function (el) { return el.type !== "hidden" && !el.closest(".lp-honeypot") && el.name !== "consent" && el.name !== "_gotcha"; });
      var radios = {};
      fields.forEach(function (el) {
        if (el.type === "radio") { if (radios[el.name]) return; radios[el.name] = true; setVal(el, "1"); return; }
        if (el.required || el.type === "email" || el.type === "tel" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") setVal(el, "Teste de auditoria");
      });
      if (i < steps.length - 1) {
        var nextBtn = form.querySelector("[data-form-next]");
        if (!nextBtn) break;
        nextBtn.click();
        await new Promise(function (r) { setTimeout(r, 40); });
      }
    }
    var consent = form.querySelector('input[name="consent"]');
    if (consent && !consent.checked) { consent.checked = true; consent.dispatchEvent(new Event("change", { bubbles: true })); }
    var submit = form.querySelector("[data-form-submit]");
    if (!submit) return { ok: false, reason: "no_submit", error: "submit button missing" };
    submit.click();
    var success = form.querySelector("[data-form-success]");
    for (var w = 0; w < 40; w++) {
      if (success && !success.hidden && visible(success)) return { ok: true, submitted: true, formId: form.getAttribute("data-landing-form"), steps: steps.length };
      await new Promise(function (r) { setTimeout(r, 50); });
    }
    var errEl = form.querySelector("[data-form-error]");
    return { ok: false, submitted: false, formId: form.getAttribute("data-landing-form"), steps: steps.length, error: errEl && errEl.textContent ? errEl.textContent : "success panel not shown" };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
})()`;

export function buildFormFunctionalChecks(testResult: Record<string, unknown> | null): LandingAuditCheck[] {
  const checks: LandingAuditCheck[] = [];
  if (!testResult) {
    warn(checks, "browser.form_functional", "forms", "Teste funcional de formulário não executado.");
    return checks;
  }
  if (testResult.skipped === true) {
    add(checks, { id: "browser.form_functional", category: "forms", status: "info", severity: "info", message: `Teste funcional de formulário ignorado (${firstStr(testResult.reason)}).` });
    return checks;
  }
  if (testResult.ok === true && testResult.submitted === true) {
    pass(checks, "browser.form_functional", "forms", `Formulário "${firstStr(testResult.formId)}" validado e enviado em modo de prévia (${num(testResult.steps) ?? 1} etapa(s)), com consentimento e estado de sucesso.`);
  } else {
    fail(checks, "browser.form_functional", "forms", "critical", `Formulário não concluiu o fluxo de envio na auditoria: ${firstStr(testResult.error) || "sem confirmação de sucesso"}.`, { result: testResult });
  }
  return checks;
}

export function buildAuditReport(input: {
  projectId?: string | null;
  version?: number | null;
  doc: LandingDocument;
  checks: LandingAuditCheck[];
  threshold?: number;
  visual?: Record<string, unknown> | null;
  browser?: Record<string, unknown> | null;
  screenshots?: unknown;
  formTest?: Record<string, unknown> | null;
  artifacts?: unknown;
  limitedTools?: string[];
}) {
  const checks = input.checks;
  const scores = computeLandingScores(checks);
  const criticalFailures = collectLandingCriticalFailures(checks);
  const threshold = Math.max(0, Math.min(100, input.threshold ?? 85));
  const passed = scores.overall >= threshold && criticalFailures.length === 0;
  return {
    schema: LANDING_AUDIT_SCHEMA,
    projectId: input.projectId ?? null,
    version: input.version ?? null,
    checkedAt: new Date().toISOString(),
    passed,
    threshold,
    scores,
    criticalFailures,
    checks,
    summary: {
      total: checks.length,
      pass: checks.filter((c) => c.status === "pass").length,
      warn: checks.filter((c) => c.status === "warn").length,
      fail: checks.filter((c) => c.status === "fail").length,
      info: checks.filter((c) => c.status === "info").length,
    },
    browser: input.browser ?? null,
    visual: input.visual ?? null,
    screenshots: input.screenshots ?? null,
    formTest: input.formTest ?? null,
    artifacts: input.artifacts ?? null,
    limitations: [
      "Auditoria usa Chromium headless real (puppeteer-core do componente HyperFrames) para screenshots e medições de DOM/contraste/overflow/peso; não usa o binário Lighthouse nem axe-core (verificações equivalentes nativas).",
      "Revisão multimodal só é executada quando há provedor de visão configurado e autorizado no Provider Gateway; caso contrário, análise visual determinística por pixels é usada.",
      "Testes de formulário rodam em modo de prévia (sem rede), com validação de campos, consentimento, etapas e estado de sucesso.",
    ],
    tooling: {
      browser: "chromium-headless (puppeteer-core via componente HyperFrames)",
      lighthouse: "não instalado; métricas nativas equivalentes (DOMContentLoaded, peso, DOM, recursos)",
      axeCore: "não instalado; verificações WCAG 2.2 AA nativas (contraste, rótulos, alt, landmarks, alvos de toque, foco)",
      multimodal: input.visual && rec(input.visual).multimodal ? rec(input.visual).multimodal : { available: false, reason: "não configurado" },
      ...(input.limitedTools ? { notes: input.limitedTools } : {}),
    },
  };
}
