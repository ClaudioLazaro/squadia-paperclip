import { CreativeError } from "./errors.js";
import { newId, nowIso } from "./paths.js";
import type { CreativeDb, TemplateKind, TemplateRow } from "./types.js";

export interface BuiltinTemplate {
  slug: string;
  name: string;
  kind: TemplateKind;
  description: string;
  spec: Record<string, unknown>;
}

export const BUILTIN_TEMPLATES: readonly BuiltinTemplate[] = [
  {
    slug: "ad-square",
    name: "Anúncio quadrado (feed)",
    kind: "image",
    description: "Peça 1080×1080 com gradiente da marca, título, subtítulo e CTA.",
    spec: {
      width: 1080,
      height: 1080,
      layout: "bold-corner",
      background: "gradient",
      align: "left",
      safeMarginPct: 7,
      showLogo: true,
      logoCorner: "top-right",
      showCta: true,
    },
  },
  {
    slug: "ad-story",
    name: "Story / Reels vertical",
    kind: "story",
    description: "Peça 1080×1920 para stories e reels com hierarquia central.",
    spec: {
      width: 1080,
      height: 1920,
      layout: "hero-center",
      background: "gradient",
      align: "center",
      safeMarginPct: 8,
      showLogo: true,
      logoCorner: "top-left",
      showCta: true,
    },
  },
  {
    slug: "ad-landscape",
    name: "Banner horizontal",
    kind: "image",
    description: "Banner 1200×628 para feed, blog e capas.",
    spec: {
      width: 1200,
      height: 628,
      layout: "split",
      background: "mesh",
      align: "left",
      safeMarginPct: 6,
      showLogo: true,
      logoCorner: "bottom-right",
      showCta: true,
    },
  },
  {
    slug: "carousel-instagram",
    name: "Carrossel Instagram",
    kind: "carousel",
    description: "Slides 1080×1350 com consistência visual entre cards.",
    spec: {
      width: 1080,
      height: 1350,
      layout: "minimal",
      background: "gradient",
      align: "left",
      safeMarginPct: 8,
      showLogo: true,
      logoCorner: "top-left",
      showCta: false,
    },
  },
  {
    slug: "reel-cover",
    name: "Capa de Reel",
    kind: "story",
    description: "Capa 1080×1920 com título de forte impacto.",
    spec: {
      width: 1080,
      height: 1920,
      layout: "bold-corner",
      background: "accent-shapes",
      align: "left",
      safeMarginPct: 9,
      showLogo: true,
      logoCorner: "top-right",
      showCta: false,
    },
  },
  {
    slug: "vsl-frame",
    name: "Quadro de VSL",
    kind: "video",
    description: "Enquadramento 1920×1080 para vídeos e VSLs.",
    spec: {
      width: 1920,
      height: 1080,
      layout: "minimal",
      background: "gradient",
      align: "left",
      safeMarginPct: 6,
      showLogo: true,
      logoCorner: "bottom-right",
      fps: 30,
      durationSeconds: 5,
    },
  },
  {
    slug: "motion-promo",
    name: "Motion gráfico promocional",
    kind: "video",
    description: "Animação 1080×1080 com título, subtítulo e CTA.",
    spec: {
      width: 1080,
      height: 1080,
      layout: "hero-center",
      background: "gradient",
      align: "center",
      safeMarginPct: 8,
      showLogo: true,
      logoCorner: "top-left",
      showCta: true,
      fps: 24,
      durationSeconds: 5,
    },
  },
  {
    slug: "proposal",
    name: "Proposta comercial",
    kind: "document",
    description: "Documento com capa, seções, tabelas e rodapé com marca.",
    spec: { kind: "proposal", includeCover: true, formats: ["md", "html", "pdf"] },
  },
  {
    slug: "report",
    name: "Relatório executivo",
    kind: "document",
    description: "Relatório com resumo, indicadores e tabelas.",
    spec: { kind: "report", includeCover: true, formats: ["pdf", "docx"] },
  },
  {
    slug: "pitch-deck",
    name: "Apresentação comercial",
    kind: "presentation",
    description: "Deck 16:9 com capa, seções, bullets e imagens.",
    spec: { aspect: "16:9", formats: ["pptx", "pdf"] },
  },
];

const TEMPLATE_KINDS: readonly TemplateKind[] = ["image", "carousel", "video", "story", "document", "presentation"];
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,59}$/;

export function builtinTemplateAsRow(companyId: string, template: BuiltinTemplate): TemplateRow {
  return {
    id: `builtin:${template.slug}`,
    companyId,
    slug: template.slug,
    name: template.name,
    kind: template.kind,
    description: template.description,
    spec: template.spec,
    createdAt: "1970-01-01T00:00:00.000Z",
    updatedAt: "1970-01-01T00:00:00.000Z",
  };
}

export async function listTemplates(db: CreativeDb, companyId: string): Promise<{
  builtin: boolean;
  templates: Array<{
    slug: string;
    name: string;
    kind: TemplateKind;
    description: string | null;
    spec: Record<string, unknown>;
    builtin: boolean;
    updatedAt: string;
  }>;
}> {
  const custom = await db.listTemplates(companyId);
  const bySlug = new Map<string, TemplateRow>();
  for (const template of BUILTIN_TEMPLATES) {
    bySlug.set(template.slug, builtinTemplateAsRow(companyId, template));
  }
  for (const template of custom) bySlug.set(template.slug, template);
  const templates = [...bySlug.values()]
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((template) => ({
      slug: template.slug,
      name: template.name,
      kind: template.kind,
      description: template.description,
      spec: template.spec,
      builtin: template.id.startsWith("builtin:"),
      updatedAt: template.updatedAt,
    }));
  return { builtin: true, templates };
}

export async function getTemplate(
  db: CreativeDb,
  companyId: string,
  slug: string,
): Promise<TemplateRow | null> {
  const normalized = slug.trim().toLowerCase();
  const custom = await db.listTemplates(companyId);
  const found = custom.find((t) => t.slug === normalized);
  if (found) return found;
  const builtin = BUILTIN_TEMPLATES.find((t) => t.slug === normalized);
  return builtin ? builtinTemplateAsRow(companyId, builtin) : null;
}

export async function saveTemplate(
  db: CreativeDb,
  companyId: string,
  input: {
    slug: string;
    name: string;
    kind: string;
    description?: string | null;
    spec?: Record<string, unknown> | null;
  },
): Promise<TemplateRow> {
  const slug = String(input.slug ?? "").trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug)) {
    throw new CreativeError("invalid_template_slug", "slug deve usar letras minúsculas, números e hífens (2-60 caracteres)");
  }
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 120) {
    throw new CreativeError("invalid_template_name", "name é obrigatório (até 120 caracteres)");
  }
  const kind = String(input.kind ?? "image") as TemplateKind;
  if (!TEMPLATE_KINDS.includes(kind)) {
    throw new CreativeError("invalid_template_kind", `kind inválido; use: ${TEMPLATE_KINDS.join(", ")}`);
  }
  const spec = input.spec && typeof input.spec === "object" && !Array.isArray(input.spec)
    ? input.spec
    : {};
  const existing = (await db.listTemplates(companyId)).find((t) => t.slug === slug);
  const now = nowIso();
  const row: TemplateRow = {
    id: existing?.id ?? newId(),
    companyId,
    slug,
    name,
    kind,
    description: input.description ? String(input.description).slice(0, 1000) : existing?.description ?? null,
    spec: { ...(existing?.spec ?? {}), ...spec },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.upsertTemplate(row);
  return row;
}
