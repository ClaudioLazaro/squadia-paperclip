import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import type { ArtDirectionPlan } from "./art-direction.js";
import { CreativeError } from "./errors.js";
import { buildStarterScene } from "./scene-builder.js";
import { prepareScene, renderSceneToImage, type SceneImageSource } from "./scene-graph.js";
import {
  colorDistance,
  contrastRatio,
  escapeXml,
  hexToRgb,
  isLightColor,
  normalizeHexColor,
  renderSvgToPng,
  rgba,
  wrapTextToWidth,
} from "./svg.js";
import type { BrandKit, BrandLogo, TemplateRow } from "./types.js";

export type ImageOutputFormat = "png" | "jpeg" | "webp" | "svg";

export interface ComposeImageInput {
  width?: number;
  height?: number;
  format?: ImageOutputFormat;
  template?: TemplateRow | null;
  brand: BrandKit;
  title?: string | null;
  subtitle?: string | null;
  body?: string | null;
  eyebrow?: string | null;
  badge?: string | null;
  cta?: string | null;
  footer?: string | null;
  prompt?: string | null;
  backgroundImagePath?: string | null;
  logoRole?: string | null;
  slideIndex?: number;
  slideTotal?: number;
  seed?: string | number;
  quality?: number;
  /** When provided, composes via the Art Direction + Scene Graph pipeline (2.0) instead of the legacy template compositor. */
  artDirection?: ArtDirectionPlan | null;
}

export interface ComposedImage {
  buffer: Buffer;
  svg?: string;
  format: ImageOutputFormat;
  contentType: string;
  width: number;
  height: number;
  layout: string;
  metadata: {
    layout: string;
    templateSlug: string | null;
    format: ImageOutputFormat;
    width: number;
    height: number;
    paletteUsed: string[];
    hasBackgroundImage: boolean;
    hasLogo: boolean;
    dominantHint: string;
    seed: string;
    engine?: string;
    artDirectionId?: string | null;
    segment?: string;
    conceptName?: string;
    layoutAuditOk?: boolean;
  };
}

interface LayoutSpec {
  layout: string;
  background: string;
  align: "left" | "center";
  safeMarginPct: number;
  showLogo: boolean;
  logoCorner: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "none";
  showCta: boolean;
}

function hashSeed(input: string): number {
  const digest = createHash("sha256").update(input).digest();
  return digest.readUInt32BE(0);
}

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function resolveLayout(input: ComposeImageInput): LayoutSpec {
  const spec = (input.template?.spec ?? {}) as Record<string, unknown>;
  const layout = typeof spec.layout === "string" ? spec.layout : "bold-corner";
  const background = typeof spec.background === "string" ? spec.background : "gradient";
  const alignRaw = spec.align;
  const align: "left" | "center" = alignRaw === "center" || layout === "hero-center" || layout === "quote"
    ? "center"
    : alignRaw === "left"
      ? "left"
      : "left";
  const safeMarginPct = clampInt(spec.safeMarginPct, 2, 20, 7);
  const logoCornerRaw = spec.logoCorner;
  const logoCorner = logoCornerRaw === "top-left" || logoCornerRaw === "top-right" || logoCornerRaw === "bottom-left" || logoCornerRaw === "bottom-right" || logoCornerRaw === "none"
    ? logoCornerRaw
    : "top-right";
  return {
    layout,
    background,
    align,
    safeMarginPct,
    showLogo: spec.showLogo !== false,
    logoCorner,
    showCta: spec.showCta !== false,
  };
}

async function prepareBackgroundDataUri(filePath: string, width: number, height: number): Promise<string> {
  const buffer = await readFile(filePath).catch(() => {
    throw new CreativeError("file_not_found", `Imagem de fundo não encontrada: ${filePath}`);
  });
  const jpeg = await sharp(buffer)
    .resize(width, height, { fit: "cover", position: "attention" })
    .jpeg({ quality: 86 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

async function prepareLogoDataUri(
  brand: BrandKit,
  preferredRole: string | null | undefined,
  targetHeight: number,
): Promise<{ dataUri: string; width: number } | null> {
  if (!brand.logos || brand.logos.length === 0) return null;
  const order: BrandLogo[] = [...brand.logos];
  if (preferredRole) {
    order.sort((a, b) => Number(b.role === preferredRole) - Number(a.role === preferredRole));
  }
  const preferred = order.find((logo) => logo.role === preferredRole)
    ?? order.find((logo) => logo.role === "primary")
    ?? order[0]!;
  try {
    const raw = await readFile(preferred.filePath);
    const resized = await sharp(raw)
      .resize({ height: Math.max(16, Math.round(targetHeight)), withoutEnlargement: false })
      .png()
      .toBuffer();
    const meta = await sharp(resized).metadata();
    const width = meta.width ?? Math.round(targetHeight * 2);
    return { dataUri: `data:image/png;base64,${resized.toString("base64")}`, width };
  } catch {
    return null;
  }
}

function fitFontSize(
  text: string,
  maxWidth: number,
  initial: number,
  bold: boolean,
  maxLines: number,
): { fontSize: number; lines: string[] } {
  let fontSize = initial;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const lines = wrapTextToWidth(text, maxWidth, fontSize, { bold, maxLines: maxLines + 2 });
    if (lines.length <= maxLines) return { fontSize, lines };
    fontSize = Math.round(fontSize * 0.9);
  }
  const lines = wrapTextToWidth(text, maxWidth, fontSize, { bold, maxLines });
  return { fontSize, lines };
}

function svgTextLines(
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  attrs: string,
): string {
  return lines
    .map((line, index) => `<text x="${x}" y="${y + index * lineHeight}" ${attrs}>${escapeXml(line)}</text>`)
    .join("\n");
}

export async function composeLocalImage(input: ComposeImageInput): Promise<ComposedImage> {
  const spec = (input.template?.spec ?? {}) as Record<string, unknown>;
  const width = clampInt(input.width ?? spec.width, 64, 4096, 1080);
  const height = clampInt(input.height ?? spec.height, 64, 4096, 1080);
  const format = (input.format ?? "png").toLowerCase() as ImageOutputFormat;
  if (!["png", "jpeg", "webp", "svg"].includes(format)) {
    throw new CreativeError("unsupported_image_format", `Formato de imagem não suportado: ${format}. Use png, jpeg, webp ou svg.`);
  }
  if (input.artDirection) {
    const plan = input.artDirection;
    const backgroundSource: SceneImageSource | undefined = input.backgroundImagePath ? { filePath: input.backgroundImagePath } : undefined;
    const built = await buildStarterScene({
      plan,
      brand: input.brand,
      width,
      height,
      name: plan.name,
      content: {
        title: input.title ?? undefined,
        subtitle: input.subtitle ?? undefined,
        body: input.body ?? undefined,
        eyebrow: input.eyebrow ?? undefined,
        badge: input.badge ?? undefined,
        cta: input.cta ?? undefined,
        footer: input.footer ?? undefined,
        slideIndex: input.slideIndex,
        slideTotal: input.slideTotal,
        backgroundImage: backgroundSource,
      },
    });
    const prep = await prepareScene(built.scene, {
      theme: built.scene.theme,
      resolveImage: async (source) => {
        try {
          if (source && typeof source === "object" && !Array.isArray(source)) {
            const record = source as SceneImageSource;
            if (record.filePath) {
              const buffer = await readFile(record.filePath);
              return { buffer };
            }
            if (record.dataBase64) return { buffer: Buffer.from(record.dataBase64, "base64") };
          }
          if (typeof source === "string") {
            if (source.startsWith("data:")) return { buffer: Buffer.from(source.split(",")[1] ?? "", "base64") };
            if (source.trim()) return { buffer: await readFile(source.trim()) };
          }
        } catch {
          return null;
        }
        return null;
      },
    });
    if (!prep.audit.ok) {
      throw new CreativeError("scene_layout_invalid", `A composição art-directed tem problemas críticos de layout: ${prep.audit.issues.filter((i) => i.severity === "error").map((i) => i.message).slice(0, 3).join("; ")}`, { issues: prep.audit.issues.slice(0, 8) as unknown as Record<string, unknown>[] });
    }
    const rendered = await renderSceneToImage(prep, format, clampInt(input.quality, 30, 100, 90));
    return {
      buffer: rendered.buffer,
      svg: rendered.svg,
      format,
      contentType: rendered.contentType,
      width,
      height,
      layout: String(prep.scene.metadata?.layoutStyle ?? plan.composition.layoutStyle),
      metadata: {
        layout: String(prep.scene.metadata?.layoutStyle ?? plan.composition.layoutStyle),
        templateSlug: input.template?.slug ?? null,
        format,
        width,
        height,
        paletteUsed: [plan.color.palette.primary, plan.color.palette.secondary, plan.color.palette.accent, plan.color.palette.background].filter((c) => normalizeHexColor(c)),
        hasBackgroundImage: Boolean(input.backgroundImagePath),
        hasLogo: Boolean(input.brand.logos.length),
        dominantHint: plan.color.palette.primary,
        seed: built.scene.metadata?.generatedBy ? String(input.seed ?? plan.seed) : plan.seed,
        engine: "scene-graph-v1",
        artDirectionId: plan.id ?? null,
        segment: plan.segment,
        conceptName: plan.conceptName,
        layoutAuditOk: prep.audit.ok,
      },
    };
  }
  const layout = resolveLayout(input);
  const palette = input.brand.palette;
  const fonts = input.brand.fonts;
  const seedText = String(
    input.seed ?? input.prompt ?? `${input.title ?? ""}|${input.subtitle ?? ""}|${input.slideIndex ?? 0}`,
  );
  const seed = hashSeed(seedText);
  const rand = lcg(seed);
  const base = Math.min(width, height);
  const margin = Math.round((Math.min(width, height) * layout.safeMarginPct) / 100);
  const contentWidth = width - margin * 2;

  const title = (input.title ?? "").trim();
  const subtitle = (input.subtitle ?? "").trim();
  const body = (input.body ?? "").trim();
  const eyebrow = (input.eyebrow ?? "").trim();
  const badge = (input.badge ?? "").trim();
  const cta = (input.cta ?? "").trim();
  const footer = (input.footer ?? "").trim();

  const bgImage = input.backgroundImagePath
    ? await prepareBackgroundDataUri(input.backgroundImagePath, width, height)
    : null;
  const hasLogo = layout.showLogo && layout.logoCorner !== "none";
  const logo = hasLogo
    ? await prepareLogoDataUri(input.brand, input.logoRole ?? null, Math.max(28, Math.round(base * 0.055)))
    : null;

  const gradientStops = palette.gradient && palette.gradient.length >= 2
    ? palette.gradient
    : [palette.secondary, palette.primary, palette.accent];
  const gradientStopsSvg = gradientStops
    .map((color, index) => `<stop offset="${Math.round((index / (gradientStops.length - 1)) * 100)}%" stop-color="${escapeXml(color)}"/>`)
    .join("");

  const decor: string[] = [];
  if (layout.background === "gradient" || layout.background === "accent-shapes" || !bgImage) {
    const blobCount = 4;
    for (let i = 0; i < blobCount; i += 1) {
      const cx = Math.round(rand() * width);
      const cy = Math.round(rand() * height);
      const r = Math.round(base * (0.18 + rand() * 0.32));
      const color = [palette.secondary, palette.primary, palette.accent][i % 3]!;
      decor.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${escapeXml(color)}" opacity="${(0.10 + rand() * 0.12).toFixed(2)}" filter="url(#softBlur)"/>`);
    }
  }
  if (layout.background === "accent-shapes") {
    decor.push(`<circle cx="${Math.round(width * 0.85)}" cy="${Math.round(height * 0.18)}" r="${Math.round(base * 0.28)}" fill="none" stroke="${escapeXml(palette.secondary)}" stroke-width="${Math.max(2, Math.round(base * 0.008))}" opacity="0.45"/>`);
    decor.push(`<circle cx="${Math.round(width * 0.12)}" cy="${Math.round(height * 0.86)}" r="${Math.round(base * 0.22)}" fill="none" stroke="${escapeXml(palette.accent)}" stroke-width="${Math.max(2, Math.round(base * 0.006))}" opacity="0.4"/>`);
  }
  if (layout.background === "mesh") {
    decor.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="url(#mesh)"/>`);
  }

  const bgRect = bgImage
    ? `<image href="${bgImage}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`
    : "";
  const overlayRect = bgImage
    ? `<rect x="0" y="0" width="${width}" height="${height}" fill="url(#photoOverlay)"/>`
    : `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(palette.background)}" opacity="${layout.background === "solid" ? "0" : "0.35"}"/>`;

  const titleColor = palette.text;
  const bodyColor = palette.muted;
  const titleFont = escapeXml(fonts.heading);
  const bodyFont = escapeXml(fonts.body);
  const parts: string[] = [];

  const textColorForFill = (fill: string): string => (isLightColor(fill) ? "#0B101C" : "#FFFFFF");
  const ctaFill = palette.primary;
  const ctaTextColor = contrastRatio(ctaFill, "#FFFFFF") >= 4.5 ? "#FFFFFF" : textColorForFill(ctaFill);

  const drawCta = (cx: number, y: number, align: "left" | "center"): { svg: string; height: number } => {
    if (!cta || !layout.showCta) return { svg: "", height: 0 };
    const fontSize = Math.max(16, Math.round(base * 0.034));
    const paddingX = Math.round(fontSize * 1.3);
    const pillHeight = Math.round(fontSize * 2.5);
    const estWidth = Math.min(contentWidth, Math.round(cta.length * fontSize * 0.56 + paddingX * 2));
    const x = align === "center" ? Math.round((width - estWidth) / 2) : margin;
    return {
      svg: `<g><rect x="${x}" y="${y}" width="${estWidth}" height="${pillHeight}" rx="${Math.round(pillHeight / 2)}" fill="${escapeXml(ctaFill)}"/><text x="${x + estWidth / 2}" y="${y + pillHeight / 2 + fontSize * 0.36}" text-anchor="middle" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="${ctaTextColor}">${escapeXml(cta)}</text></g>`,
      height: pillHeight,
    };
  };

  const eyebrowSvg = (x: number, y: number, align: "left" | "center"): string => {
    if (!eyebrow) return "";
    const fontSize = Math.max(14, Math.round(base * 0.026));
    const anchor = align === "center" ? "middle" : "start";
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="${Math.max(1, fontSize * 0.08)}" fill="${escapeXml(palette.secondary)}">${escapeXml(eyebrow.toUpperCase())}</text>`;
  };

  let textBlockHeight = 0;
  const layoutKind = layout.layout;
  if (layoutKind === "split") {
    const textWidth = Math.round(contentWidth * 0.58);
    const panelX = margin + textWidth + Math.round(contentWidth * 0.04);
    const panelW = width - margin - panelX;
    const titleFit = title ? fitFontSize(title, textWidth, Math.round(base * 0.105), true, 4) : { fontSize: 0, lines: [] };
    const subtitleSize = Math.max(16, Math.round(base * 0.038));
    const subLines = subtitle ? wrapTextToWidth(subtitle, textWidth, subtitleSize, { maxLines: 4 }) : [];
    const bodySize = Math.max(14, Math.round(base * 0.028));
    const bodyLines = body ? wrapTextToWidth(body, textWidth, bodySize, { maxLines: 4 }) : [];
    const titleLineHeight = Math.round(titleFit.fontSize * 1.1);
    const subLineHeight = Math.round(subtitleSize * 1.3);
    const bodyLineHeight = Math.round(bodySize * 1.35);
    const eyebrowH = eyebrow ? Math.round(base * 0.05) : 0;
    const ctaH = cta && layout.showCta ? Math.round(base * 0.09) : 0;
    const total = eyebrowH + titleFit.lines.length * titleLineHeight + (subLines.length ? 24 + subLines.length * subLineHeight : 0) + (bodyLines.length ? 16 + bodyLines.length * bodyLineHeight : 0) + ctaH;
    let y = Math.round((height - total) / 2);
    if (eyebrow) {
      parts.push(eyebrowSvg(margin, y + Math.round(base * 0.03), "left"));
      y += eyebrowH;
    }
    if (titleFit.lines.length) {
      parts.push(svgTextLines(titleFit.lines, margin, y + titleFit.fontSize, titleLineHeight, `font-family="${titleFont}, DejaVu Sans, Arial, sans-serif" font-size="${titleFit.fontSize}" font-weight="700" fill="${titleColor}"`));
      y += titleFit.lines.length * titleLineHeight;
    }
    if (subLines.length) {
      y += 24;
      parts.push(svgTextLines(subLines, margin, y + subtitleSize, subLineHeight, `font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${subtitleSize}" fill="${bodyColor}"`));
      y += subLines.length * subLineHeight;
    }
    if (bodyLines.length) {
      y += 16;
      parts.push(svgTextLines(bodyLines, margin, y + bodySize, bodyLineHeight, `font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${bodySize}" fill="${bodyColor}" opacity="0.9"`));
      y += bodyLines.length * bodyLineHeight;
    }
    if (ctaH) {
      y += 12;
      const pill = drawCta(margin, y, "left");
      parts.push(pill.svg);
    }
    // Decorative right panel
    const panelY = margin;
    const panelH = height - margin * 2;
    parts.push(`<rect x="${panelX}" y="${panelY}" width="${panelW}" height="${panelH}" rx="${Math.round(base * 0.04)}" fill="url(#panelGradient)" opacity="0.92"/>`);
    parts.push(`<circle cx="${panelX + panelW * 0.5}" cy="${panelY + panelH * 0.42}" r="${Math.round(Math.min(panelW, panelH) * 0.27)}" fill="${rgba(palette.background, 0.35)}"/>`);
    parts.push(`<circle cx="${panelX + panelW * 0.5}" cy="${panelY + panelH * 0.42}" r="${Math.round(Math.min(panelW, panelH) * 0.19)}" fill="${escapeXml(palette.primary)}" opacity="0.9"/>`);
    parts.push(`<path d="M ${panelX + panelW * 0.18} ${panelY + panelH * 0.78} Q ${panelX + panelW * 0.5} ${panelY + panelH * 0.62} ${panelX + panelW * 0.82} ${panelY + panelH * 0.78}" fill="none" stroke="${escapeXml(palette.secondary)}" stroke-width="${Math.max(4, Math.round(base * 0.012))}" stroke-linecap="round" opacity="0.85"/>`);
    if (badge) {
      const badgeFont = Math.max(14, Math.round(base * 0.026));
      const bw = Math.min(panelW - 32, Math.round(badge.length * badgeFont * 0.58 + 32));
      parts.push(`<rect x="${panelX + (panelW - bw) / 2}" y="${panelY + panelH * 0.68}" width="${bw}" height="${Math.round(badgeFont * 2.3)}" rx="${Math.round(badgeFont * 1.15)}" fill="${escapeXml(palette.background)}" opacity="0.85"/>`);
      parts.push(`<text x="${panelX + panelW / 2}" y="${panelY + panelH * 0.68 + badgeFont * 1.52}" text-anchor="middle" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${badgeFont}" font-weight="700" fill="${escapeXml(palette.text)}">${escapeXml(badge)}</text>`);
    }
  } else {
    const alignCenter = layout.align === "center" || layoutKind === "hero-center" || layoutKind === "quote";
    const anchorX = alignCenter ? Math.round(width / 2) : margin;
    const textAnchor = alignCenter ? "middle" : "start";
    const isBoldCorner = layoutKind === "bold-corner";
    const isMinimal = layoutKind === "minimal";
    const maxTitleLines = isBoldCorner ? 4 : 3;
    const titleWidth = alignCenter ? Math.round(contentWidth * 0.9) : contentWidth;
    const titleBase = isBoldCorner ? 0.125 : layoutKind === "quote" ? 0.075 : layoutKind === "minimal" ? 0.09 : 0.105;
    // Scale for portrait: base is min dimension; limit title so it fits visually.
    const initialTitle = Math.round(base * titleBase);
    const titleFit = title ? fitFontSize(title, titleWidth, initialTitle, true, maxTitleLines) : { fontSize: 0, lines: [] };
    const subtitleSize = Math.max(16, Math.round(base * (isBoldCorner ? 0.038 : 0.036)));
    const subLines = subtitle ? wrapTextToWidth(subtitle, Math.round(titleWidth * 0.92), subtitleSize, { maxLines: isMinimal ? 5 : 4 }) : [];
    const bodySize = Math.max(14, Math.round(base * 0.026));
    const bodyLines = body ? wrapTextToWidth(body, Math.round(titleWidth * 0.92), bodySize, { maxLines: 5 }) : [];
    const eyebrowSize = Math.max(14, Math.round(base * 0.026));
    const eyebrowH = eyebrow ? Math.round(eyebrowSize * 1.8) : 0;
    const titleLineHeight = Math.round(titleFit.fontSize * 1.08);
    const subLineHeight = Math.round(subtitleSize * 1.32);
    const bodyLineHeight = Math.round(bodySize * 1.4);
    const ctaHeight = cta && layout.showCta ? Math.round(Math.max(16, base * 0.034) * 2.5) : 0;
    const gapSub = subLines.length ? Math.round(base * 0.03) : 0;
    const gapTitle = titleFit.lines.length ? Math.round(base * 0.035) : 0;
    const gapBody = bodyLines.length ? Math.round(base * 0.022) : 0;
    const total =
      eyebrowH +
      titleFit.lines.length * titleLineHeight +
      gapSub + subLines.length * subLineHeight +
      gapBody + bodyLines.length * bodyLineHeight +
      (ctaHeight ? Math.round(base * 0.04) + ctaHeight : 0);
    let y: number;
    if (isBoldCorner) y = height - margin - (footer ? Math.round(base * 0.05) : 0) - total;
    else if (isMinimal) y = Math.round(height * 0.18);
    else if (layoutKind === "hero-center") y = Math.round((height - total) * 0.44);
    else y = Math.round((height - total) / 2);
    y = Math.max(margin, y);
    if (isBoldCorner) {
      const barW = Math.round(base * 0.09);
      const barH = Math.max(6, Math.round(base * 0.012));
      parts.push(`<rect x="${margin}" y="${Math.max(margin, y - Math.round(base * 0.035))}" width="${barW}" height="${barH}" rx="${barH / 2}" fill="url(#brandGradient)"/>`);
      y += Math.round(base * 0.012);
    }
    if (eyebrow) {
      parts.push(eyebrowSvg(anchorX + (alignCenter ? 0 : -4), y + eyebrowSize, alignCenter ? "center" : "left"));
      y += eyebrowH;
    }
    if (titleFit.lines.length) {
      parts.push(svgTextLines(titleFit.lines, anchorX, y + titleFit.fontSize, titleLineHeight, `text-anchor="${textAnchor}" font-family="${titleFont}, DejaVu Sans, Arial, sans-serif" font-size="${titleFit.fontSize}" font-weight="700" fill="${titleColor}"`));
      y += titleFit.lines.length * titleLineHeight;
    }
    if (subLines.length) {
      y += gapSub;
      parts.push(svgTextLines(subLines, anchorX, y + subtitleSize, subLineHeight, `text-anchor="${textAnchor}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${subtitleSize}" fill="${bodyColor}"`));
      y += subLines.length * subLineHeight;
    }
    if (bodyLines.length) {
      y += gapBody;
      parts.push(svgTextLines(bodyLines, anchorX, y + bodySize, bodyLineHeight, `text-anchor="${textAnchor}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${bodySize}" fill="${bodyColor}" opacity="0.92"`));
      y += bodyLines.length * bodyLineHeight;
    }
    if (ctaHeight) {
      y += Math.round(base * 0.04);
      const pill = drawCta(anchorX, y, alignCenter ? "center" : "left");
      parts.push(pill.svg);
      y += ctaHeight;
    }
    if (isMinimal) {
      parts.push(`<rect x="${margin}" y="${Math.round(height * 0.12)}" width="${Math.round(base * 0.12)}" height="${Math.max(4, Math.round(base * 0.008))}" rx="2" fill="url(#brandGradient)"/>`);
    }
  }

  if (badge && layoutKind !== "split") {
    const badgeFont = Math.max(14, Math.round(base * 0.026));
    const bw = Math.min(contentWidth, Math.round(badge.length * badgeFont * 0.58 + 36));
    const bh = Math.round(badgeFont * 2.4);
    const bx = layout.align === "center" ? Math.round((width - bw) / 2) : margin;
    const by = margin;
    parts.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${Math.round(bh / 2)}" fill="${rgba(palette.surface, 0.85)}" stroke="${escapeXml(palette.secondary)}" stroke-width="${Math.max(1, Math.round(base * 0.002))}"/>`);
    parts.push(`<text x="${bx + bw / 2}" y="${by + bh / 2 + badgeFont * 0.36}" text-anchor="middle" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${badgeFont}" font-weight="700" fill="${escapeXml(palette.text)}">${escapeXml(badge)}</text>`);
  }

  if (footer) {
    const footerSize = Math.max(12, Math.round(base * 0.022));
    parts.push(`<text x="${margin}" y="${height - Math.round(margin * 0.55)}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${footerSize}" fill="${escapeXml(palette.muted)}" opacity="0.9">${escapeXml(footer)}</text>`);
  }
  if (input.slideIndex !== undefined && input.slideTotal !== undefined && input.slideTotal > 0) {
    const counterSize = Math.max(12, Math.round(base * 0.024));
    parts.push(`<text x="${width - margin}" y="${height - Math.round(margin * 0.55)}" text-anchor="end" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${counterSize}" font-weight="700" fill="${escapeXml(palette.secondary)}">${input.slideIndex + 1}/${input.slideTotal}</text>`);
  }
  if (logo) {
    const logoH = Math.max(28, Math.round(base * 0.055));
    const logoW = Math.min(Math.round(contentWidth * 0.4), Math.max(40, logo.width));
    const lx = layout.logoCorner === "top-left" || layout.logoCorner === "bottom-left"
      ? margin
      : width - margin - logoW;
    const ly = layout.logoCorner === "top-left" || layout.logoCorner === "top-right"
      ? margin
      : height - margin - logoH;
    parts.push(`<image href="${logo.dataUri}" x="${lx}" y="${ly}" width="${logoW}" height="${logoH}" preserveAspectRatio="xMidYMid meet"/>`);
  } else if (layout.showLogo && layout.logoCorner !== "none") {
    const nameSize = Math.max(16, Math.round(base * 0.03));
    const lx = layout.logoCorner === "top-left" || layout.logoCorner === "bottom-left" ? margin : width - margin;
    const anchor = layout.logoCorner === "top-left" || layout.logoCorner === "bottom-left" ? "start" : "end";
    const ly = layout.logoCorner === "top-left" || layout.logoCorner === "top-right" ? margin + nameSize : height - margin;
    parts.push(`<text x="${lx}" y="${ly}" text-anchor="${anchor}" font-family="${titleFont}, DejaVu Sans, Arial, sans-serif" font-size="${nameSize}" font-weight="700" fill="${escapeXml(palette.text)}" opacity="0.92">${escapeXml(input.brand.name)}</text>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="brandGradient" x1="0%" y1="0%" x2="100%" y2="100%">${gradientStopsSvg}</linearGradient>
    <linearGradient id="panelGradient" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${escapeXml(palette.primary)}"/><stop offset="100%" stop-color="${escapeXml(palette.accent)}"/></linearGradient>
    <radialGradient id="mesh" cx="20%" cy="15%" r="90%"><stop offset="0%" stop-color="${escapeXml(palette.primary)}" stop-opacity="0.75"/><stop offset="55%" stop-color="${escapeXml(palette.accent)}" stop-opacity="0.45"/><stop offset="100%" stop-color="${escapeXml(palette.background)}" stop-opacity="0"/></radialGradient>
    <linearGradient id="photoOverlay" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="${escapeXml(palette.background)}" stop-opacity="0.35"/><stop offset="55%" stop-color="${escapeXml(palette.background)}" stop-opacity="0.62"/><stop offset="100%" stop-color="${escapeXml(palette.background)}" stop-opacity="0.92"/></linearGradient>
    <filter id="softBlur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${Math.round(base * 0.06)}"/></filter>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(palette.background)}"/>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#brandGradient)" opacity="${bgImage ? "0" : layout.background === "solid" ? "0" : "0.82"}"/>
  ${decor.join("\n  ")}
  ${bgRect}
  ${overlayRect}
  ${parts.join("\n  ")}
</svg>`;

  let buffer: Buffer;
  if (format === "svg") {
    buffer = Buffer.from(svg, "utf8");
  } else {
    const png = renderSvgToPng(svg, { width, height, fontFamily: input.brand.fonts.body });
    if (format === "png") buffer = png;
    else if (format === "jpeg") {
      buffer = await sharp(png).jpeg({ quality: clampInt(input.quality, 30, 100, 90), mozjpeg: true }).toBuffer();
    } else {
      buffer = await sharp(png).webp({ quality: clampInt(input.quality, 30, 100, 88) }).toBuffer();
    }
  }
  const contentType = format === "png" ? "image/png"
    : format === "jpeg" ? "image/jpeg"
      : format === "webp" ? "image/webp"
        : "image/svg+xml";
  const paletteUsed = [palette.primary, palette.secondary, palette.accent, palette.background].filter((c) => normalizeHexColor(c));
  const dominantHint = layout.background === "gradient" || layout.background === "mesh"
    ? palette.primary
    : palette.background;
  return {
    buffer,
    svg: format === "svg" || format === "png" ? svg : undefined,
    format,
    contentType,
    width,
    height,
    layout: layout.layout,
    metadata: {
      layout: layout.layout,
      templateSlug: input.template?.slug ?? null,
      format,
      width,
      height,
      paletteUsed,
      hasBackgroundImage: Boolean(bgImage),
      hasLogo: Boolean(logo),
      dominantHint,
      seed: seedText,
    },
  };
}

export interface CarouselSlideInput {
  title?: string | null;
  subtitle?: string | null;
  body?: string | null;
  eyebrow?: string | null;
  badge?: string | null;
  cta?: string | null;
  backgroundImagePath?: string | null;
}

export async function buildSlidesPdf(
  slides: Array<{ buffer: Buffer; width: number; height: number }>,
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  for (const slide of slides) {
    const jpeg = await sharp(slide.buffer).jpeg({ quality: 90 }).toBuffer();
    const image = await pdf.embedJpg(jpeg);
    const pageWidth = slide.width;
    const pageHeight = slide.height;
    const page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(image, { x: 0, y: 0, width: pageWidth, height: pageHeight });
  }
  pdf.setTitle("Carrossel");
  pdf.setProducer("SquadIA Creative Engine");
  return Buffer.from(await pdf.save());
}

/** Detect whether a hex color appears in an image buffer (within tolerance). */
export async function imageContainsColor(
  buffer: Buffer,
  targetHex: string,
  tolerance = 60,
): Promise<{ found: boolean; closestDistance: number }> {
  const { data, info } = await sharp(buffer)
    .resize(64, 64, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const target = hexToRgb(targetHex);
  if (!target) return { found: false, closestDistance: 999 };
  let closest = 999;
  for (let i = 0; i + 2 < data.length; i += info.channels) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const dist = Math.sqrt((r - target.r) ** 2 + (g - target.g) ** 2 + (b - target.b) ** 2);
    if (dist < closest) closest = dist;
    if (dist <= tolerance) return { found: true, closestDistance: dist };
  }
  return { found: false, closestDistance: closest };
}

export function nearestPaletteColor(hex: string, palette: string[]): { color: string; distance: number } {
  let best = { color: palette[0] ?? hex, distance: 999 };
  for (const candidate of palette) {
    const distance = colorDistance(hex, candidate);
    if (distance < best.distance) best = { color: candidate, distance };
  }
  return best;
}
