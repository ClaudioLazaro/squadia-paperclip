import type { ArtDirectionPlan } from "./art-direction.js";
import { measureText } from "./fonts.js";
import { contrastRatio } from "./svg.js";
import type { SceneDocument, SceneFill, SceneGroupNode, SceneImageSource, SceneNode, SceneShapeNode, SceneTextNode, SceneTheme } from "./scene-graph.js";
import type { BrandKit, BrandLogo, BrandPalette } from "./types.js";

export interface StarterSceneContent {
  title?: string;
  subtitle?: string;
  body?: string;
  eyebrow?: string;
  badge?: string;
  cta?: string;
  footer?: string;
  slideIndex?: number;
  slideTotal?: number;
  backgroundImage?: SceneImageSource | string;
  /** Approved product/packaging photo placed as the deterministic hero image (fidelity). */
  productImage?: SceneImageSource | string;
  /** Approved client logo asset overriding the generic brand kit logo. */
  logoImage?: SceneImageSource | string;
}

export interface StarterSceneInput {
  plan: ArtDirectionPlan;
  brand: BrandKit;
  content: StarterSceneContent;
  width?: number;
  height?: number;
  name?: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bestTextColor(background: string, palette: BrandPalette): string {
  const candidates = [palette.text, palette.background, "#FFFFFF", "#111111", "#000000"];
  let best = candidates[0]!;
  let bestRatio = contrastRatio(best, background);
  for (const candidate of candidates) {
    const ratio = contrastRatio(candidate, background);
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}

function readable(text: string, background: string, minimum = 4.5): string {
  if (contrastRatio(text, background) >= minimum) return text;
  return contrastRatio("#FFFFFF", background) >= contrastRatio("#111111", background) ? "#FFFFFF" : "#111111";
}

function normalizeHex(color: string | undefined, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color ?? "") ? color! : fallback;
}

function pickLogo(brand: BrandKit, darkSurface: boolean): BrandLogo | null {
  if (brand.logos.length === 0) return null;
  const preferred = darkSurface
    ? ["light", "monochrome", "primary", "symbol"]
    : ["dark", "primary", "monochrome", "symbol"];
  for (const role of preferred) {
    const found = brand.logos.find((logo) => logo.role === role);
    if (found) return found;
  }
  return brand.logos[0] ?? null;
}

function chooseBackgroundMode(plan: ArtDirectionPlan, hasPhoto: boolean): { dark: boolean; panel: string; textOnPanel: string; textOnBg: string } {
  const palette = plan.color.palette;
  const dark = plan.color.mode === "dark";
  const panel = dark ? palette.surface : palette.surface;
  const textOnPanel = bestTextColor(panel, palette);
  const textOnBg = bestTextColor(palette.background, palette);
  void hasPhoto;
  return { dark, panel, textOnPanel, textOnBg };
}

function shapeRect(id: string, x: number, y: number, width: number, height: number, fill: SceneFill, extra: Partial<SceneShapeNode> = {}): SceneShapeNode {
  return { id, type: "shape", shape: "rect", x, y, width, height, fill, role: "decoration", allowOverlap: true, ...extra } as SceneShapeNode;
}

function createText(
  id: string,
  text: string,
  opts: {
    x?: number; y?: number; width?: number; height?: number;
    fontFamily: string; fontSize: number; fontWeight?: number; color: string;
    role: SceneTextNode["role"]; align?: "left" | "center" | "right";
    maxLines?: number; lineHeight?: number; letterSpacing?: number; uppercase?: boolean;
    balance?: boolean; autoFit?: boolean; minFontSize?: number; verticalAlign?: "top" | "middle" | "bottom";
  },
): SceneTextNode {
  return {
    id,
    type: "text",
    text,
    x: opts.x,
    y: opts.y,
    width: opts.width,
    height: opts.height,
    fontFamily: opts.fontFamily,
    fontSize: opts.fontSize,
    fontWeight: opts.fontWeight ?? 400,
    color: opts.color,
    role: opts.role,
    align: opts.align ?? "left",
    verticalAlign: opts.verticalAlign ?? "top",
    maxLines: opts.maxLines,
    lineHeight: opts.lineHeight,
    letterSpacing: opts.letterSpacing,
    uppercase: opts.uppercase,
    balance: opts.balance,
    autoFit: opts.autoFit ?? true,
    minFontSize: opts.minFontSize ?? Math.max(12, Math.round(opts.fontSize * 0.55)),
  };
}

async function buildCtaFrame(
  id: string,
  cta: string,
  opts: {
    fontFamily: string; fontSize: number; fontWeight: number; fill: string; color: string;
    x?: number; y?: number; align?: "left" | "center"; width?: number;
  },
): Promise<SceneGroupNode> {
  const paddingX = Math.round(opts.fontSize * 1.45);
  const paddingY = Math.round(opts.fontSize * 0.82);
  const label = cta.trim();
  const measured = await measureText(label, { fontFamily: opts.fontFamily, fontSize: opts.fontSize, fontWeight: opts.fontWeight });
  const width = Math.min(opts.width ?? 9999, Math.max(140, Math.ceil(measured + paddingX * 2)));
  const height = Math.round(opts.fontSize + paddingY * 2);
  return {
    id,
    type: "frame",
    name: "CTA",
    role: "cta",
    x: opts.x,
    y: opts.y,
    width,
    height,
    fill: { type: "solid", color: opts.fill },
    radius: 6,
    layout: { type: "row", alignItems: "center", justifyContent: "center", padding: [0, paddingX, 0, paddingX] },
    children: [
      createText(`${id}-label`, label, {
        width: width - paddingX * 2,
        fontFamily: opts.fontFamily,
        fontSize: opts.fontSize,
        fontWeight: opts.fontWeight,
        color: opts.color,
        role: "cta",
        align: "center",
        maxLines: 1,
        autoFit: true,
        minFontSize: Math.max(10, Math.round(opts.fontSize * 0.72)),
      }),
    ],
  };
}

function logoNode(
  id: string,
  brand: BrandKit,
  plan: ArtDirectionPlan,
  opts: { x: number; y: number; maxHeight: number; darkSurface: boolean; fallbackColor: string },
  logoImage?: SceneImageSource | string | null,
): SceneNode | null {
  if (logoImage) {
    const height = Math.round(opts.maxHeight * 1.5);
    return {
      id,
      type: "image",
      source: logoImage,
      x: opts.x,
      y: opts.y,
      width: Math.max(48, Math.round(height * 2.6)),
      height,
      fit: "contain",
      role: "logo",
      alt: `${brand.name} logo`,
    };
  }
  const logo = pickLogo(brand, opts.darkSurface);
  if (logo) {
    const ratio = logo.width && logo.height ? logo.width / logo.height : 3;
    const height = opts.maxHeight;
    const width = Math.max(48, Math.round(height * ratio));
    return {
      id,
      type: "image",
      source: { filePath: logo.filePath, filename: logo.filename },
      x: opts.x,
      y: opts.y,
      width,
      height,
      fit: "contain",
      role: "logo",
      alt: `${brand.name} logo`,
    };
  }
  const size = Math.max(13, Math.round(opts.maxHeight * 0.42));
  return createText(id, brand.name || plan.name, {
    x: opts.x,
    y: opts.y,
    width: Math.min(360, Math.max(120, (brand.name || plan.name).length * size * 0.62)),
    fontFamily: plan.typography.bodyFont,
    fontSize: size,
    fontWeight: 700,
    color: opts.fallbackColor,
    role: "logo",
    maxLines: 1,
    autoFit: false,
  });
}

function backgroundDecor(plan: ArtDirectionPlan, width: number, height: number, palette: BrandPalette, margin: number): SceneNode[] {
  const layers: SceneNode[] = [];
  const style = plan.color.backgroundStyle;
  const minDim = Math.min(width, height);
  if (style === "grid") {
    const lineColor = plan.color.mode === "dark" ? palette.muted : palette.primary;
    const step = Math.round(minDim / 6);
    for (let x = margin; x <= width - margin; x += step) {
      layers.push(shapeRect(`grid-v-${x}`, x, margin, 1, height - margin * 2, { type: "solid", color: lineColor, opacity: 0.14 }));
    }
    for (let y = margin; y <= height - margin; y += step) {
      layers.push(shapeRect(`grid-h-${y}`, margin, y, width - margin * 2, 1, { type: "solid", color: lineColor, opacity: 0.12 }));
    }
  } else if (style === "paper") {
    layers.push({
      id: "paper-frame",
      type: "frame",
      x: margin * 0.5, y: margin * 0.5, width: width - margin, height: height - margin,
      fill: { type: "none" },
      stroke: palette.primary,
      strokeWidth: 1,
      opacity: 0.22,
      role: "decoration",
      allowOverlap: true,
      children: [],
    });
    layers.push(shapeRect("paper-rule", margin, margin, Math.round(minDim * 0.12), 2, { type: "solid", color: palette.accent }));
  } else if (style === "tonal") {
    const blockW = Math.round(width * 0.44);
    const blockH = Math.round(height * 0.42);
    layers.push(shapeRect("tonal-block", width - blockW, 0, blockW, blockH, { type: "solid", color: palette.secondary, opacity: plan.color.mode === "dark" ? 0.16 : 0.5 }));
    layers.push(shapeRect("tonal-stripe", 0, height - Math.round(minDim * 0.025), Math.round(minDim * 0.18), Math.max(4, Math.round(minDim * 0.008)), { type: "solid", color: palette.accent }));
  } else if (style === "solid") {
    layers.push(shapeRect("solid-accent-bar", 0, 0, width, Math.max(6, Math.round(minDim * 0.012)), { type: "solid", color: palette.accent }));
  }
  return layers;
}

function photoOverlayPanel(plan: ArtDirectionPlan, width: number, height: number, palette: BrandPalette): { node: SceneGroupNode; textColor: string } {
  const dark = plan.color.mode === "dark" || !plan.color.palette.background;
  const fill = dark ? palette.background : palette.background;
  const textColor = bestTextColor(fill, palette);
  const node: SceneGroupNode = {
    id: "photo-panel",
    type: "frame",
    role: "panel",
    allowOverlap: true,
    x: 0, y: Math.round(height * 0.52), width, height: Math.round(height * 0.48),
    fill: { type: "solid", color: fill, opacity: 0.94 },
    children: [],
  };
  return { node, textColor };
}

export async function buildStarterScene(input: StarterSceneInput): Promise<{ scene: SceneDocument; notes: string[] }> {
  const { plan, brand, content } = input;
  const palette = plan.color.palette;
  const theme: SceneTheme = {
    palette: { ...palette },
    fonts: { heading: plan.typography.headingFont, body: plan.typography.bodyFont },
    artDirection: plan,
  };
  const width = clamp(Math.round(input.width ?? 1080), 64, 8192);
  const height = clamp(Math.round(input.height ?? 1080), 64, 8192);
  const orientation = width === height ? "square" : width < height ? "portrait" : "landscape";
  const minDim = Math.min(width, height);
  const margin = Math.round(minDim * clamp(plan.composition.safeAreaPct, 4, 14) / 100);
  const contentW = width - margin * 2;
  const contentH = height - margin * 2;
  const dark = plan.color.mode === "dark";
  const bg = normalizeHex(palette.background, "#F5F3EF");
  const headingFont = plan.typography.headingFont;
  const bodyFont = plan.typography.bodyFont;
  const headingWeight = plan.typography.headingWeight;
  const baseText = readable(palette.text, bg);
  const mutedText = contrastRatio(palette.muted, bg) >= 4.5 ? palette.muted : baseText;
  const accent = palette.accent;
  const accentText = bestTextColor(accent, palette);
  const primaryText = bestTextColor(palette.primary, palette);
  const bgSource = content.productImage ?? content.backgroundImage;
  const layoutStyle = plan.composition.layoutStyle;
  const hasPhoto = Boolean(bgSource);
  const styleMode = chooseBackgroundMode(plan, hasPhoto);
  const notes: string[] = [];
  const layers: SceneNode[] = [];
  const contentText = {
    title: (content.title ?? plan.brief.headline ?? "").trim(),
    subtitle: (content.subtitle ?? "").trim(),
    body: (content.body ?? "").trim(),
    eyebrow: (content.eyebrow ?? "").trim(),
    badge: (content.badge ?? "").trim(),
    cta: (content.cta ?? plan.brief.callToAction ?? "").trim(),
    footer: (content.footer ?? "").trim(),
  };
  const typography = plan.typography;
  const titleSizeBase = Math.round(minDim * (
    layoutStyle === "kinetic-diagonal" ? 0.112 :
    layoutStyle === "type-led" ? 0.1 :
    layoutStyle === "full-bleed" ? 0.09 :
    layoutStyle === "editorial-left" ? (content.productImage ? 0.068 : 0.08) :
    layoutStyle === "split-grid" ? 0.076 :
    layoutStyle === "framed-card" ? 0.08 :
    layoutStyle === "centered-formal" ? 0.078 : 0.086
  ));
  const typeScale = typography.scaleRatio;
  const bodySize = Math.round(minDim * 0.023);
  const subtitleSize = Math.round(minDim * 0.032);
  const eyebrowSize = Math.round(minDim * 0.02);
  const ctaSize = Math.round(minDim * 0.028);
  const footerSize = Math.round(minDim * 0.019);
  const footerSafeY = height - margin - Math.round(footerSize * 0.2);
  const headingTracking = titleSizeBase * (typography.tracking ?? 0);
  const addTextStack = async (
    id: string,
    opts: {
      x: number; y: number; width: number; height: number;
      align: "left" | "center"; justify?: "start" | "center" | "end";
      titleColor: string; bodyColor: string; eyebrowColor: string;
      ctaFill: string; ctaColor: string;
      titleScale?: number; gap?: number; includeCta?: boolean;
    },
  ): Promise<SceneGroupNode> => {
    const children: SceneNode[] = [];
    const widthInner = opts.width;
    if (contentText.eyebrow) {
      children.push(createText(`${id}-eyebrow`, contentText.eyebrow, {
        width: widthInner,
        fontFamily: bodyFont,
        fontSize: eyebrowSize,
        fontWeight: 700,
        color: opts.eyebrowColor,
        role: "eyebrow",
        align: opts.align,
        maxLines: 1,
        uppercase: true,
        letterSpacing: eyebrowSize * 0.1,
        autoFit: true,
        minFontSize: Math.max(10, eyebrowSize * 0.7),
      }));
    }
    if (contentText.title) {
      const size = Math.round(titleSizeBase * (opts.titleScale ?? 1));
      children.push(createText(`${id}-title`, contentText.title, {
        width: widthInner,
        fontFamily: headingFont,
        fontSize: size,
        fontWeight: headingWeight,
        color: opts.titleColor,
        role: "heading",
        align: opts.align,
        maxLines: typography.maxTitleLines,
        uppercase: typography.headingCase === "uppercase",
        letterSpacing: size * (typography.tracking ?? 0),
        lineHeight: 1.06,
        balance: true,
        autoFit: true,
        minFontSize: Math.max(18, Math.round(size * 0.52)),
      }));
    }
    if (contentText.subtitle) {
      children.push(createText(`${id}-subtitle`, contentText.subtitle, {
        width: widthInner,
        fontFamily: bodyFont,
        fontSize: subtitleSize,
        fontWeight: 500,
        color: opts.bodyColor,
        role: "content",
        align: opts.align,
        maxLines: 3,
        lineHeight: typography.bodyLineHeight,
        autoFit: true,
        minFontSize: Math.max(13, Math.round(subtitleSize * 0.72)),
      }));
    }
    if (contentText.body) {
      children.push(createText(`${id}-body`, contentText.body, {
        width: Math.round(widthInner * 0.94),
        fontFamily: bodyFont,
        fontSize: bodySize,
        fontWeight: 400,
        color: opts.bodyColor,
        role: "body",
        align: opts.align,
        maxLines: orientation === "landscape" ? 4 : 6,
        lineHeight: typography.bodyLineHeight,
        autoFit: true,
        minFontSize: Math.max(11, Math.round(bodySize * 0.78)),
      }));
    }
    if (contentText.badge) {
      const badgeText = createText(`${id}-badge`, contentText.badge, {
        width: Math.min(widthInner, Math.max(120, contentText.badge.length * eyebrowSize * 0.66 + 36)),
        fontFamily: bodyFont,
        fontSize: eyebrowSize,
        fontWeight: 700,
        color: primaryText,
        role: "badge",
        align: "center",
        maxLines: 1,
        autoFit: true,
      });
      children.push({
        id: `${id}-badge-frame`,
        type: "frame",
        role: "panel",
        fill: { type: "solid", color: palette.primary },
        radius: Math.round(eyebrowSize * 1.2),
        layout: { type: "row", alignItems: "center", justifyContent: "center", padding: [Math.round(eyebrowSize * 0.6), Math.round(eyebrowSize * 0.9), Math.round(eyebrowSize * 0.6), Math.round(eyebrowSize * 0.9)] },
        children: [badgeText],
      });
    }
    if (contentText.cta && opts.includeCta !== false) {
      children.push(await buildCtaFrame(`${id}-cta`, contentText.cta, {
        fontFamily: bodyFont,
        fontSize: ctaSize,
        fontWeight: 700,
        fill: opts.ctaFill,
        color: opts.ctaColor,
        width: Math.min(widthInner, 420),
      }));
    }
    const group: SceneGroupNode = {
      id,
      type: "group",
      x: opts.x,
      y: opts.y,
      width: opts.width,
      height: opts.height,
      layout: { type: "stack", gap: opts.gap ?? Math.round(minDim * 0.024), alignItems: opts.align === "center" ? "center" : "start", justifyContent: opts.justify ?? "center" },
      children,
    };
    // Auto-height groups used for absolute placements need explicit height only when justifying inside a box.
    return group;
  };
  const footerNodes = (idPrefix: string, x: number, y: number, width: number, color: string): SceneNode[] => {
    const nodes: SceneNode[] = [];
    if (contentText.footer) {
      nodes.push(createText(`${idPrefix}-footer`, contentText.footer, {
        x, y, width: Math.round(width * 0.7),
        fontFamily: bodyFont, fontSize: footerSize, fontWeight: 500, color, role: "footer",
        maxLines: 1, autoFit: true, minFontSize: Math.max(9, footerSize * 0.8),
      }));
    }
    if (content.slideIndex !== undefined && content.slideTotal !== undefined && content.slideTotal > 0) {
      nodes.push(createText(`${idPrefix}-counter`, `${content.slideIndex + 1}/${content.slideTotal}`, {
        x: x + Math.round(width * 0.75), y, width: Math.round(width * 0.25),
        fontFamily: bodyFont, fontSize: footerSize, fontWeight: 700, color, role: "footer",
        align: "right", maxLines: 1, autoFit: false,
      }));
    }
    return nodes;
  };

  // ---- Background base ----------------------------------------------------
  let backgroundColor: SceneFill = bg;
  let backgroundImage: SceneDocument["backgroundImage"];
  if (hasPhoto && (layoutStyle === "full-bleed" || layoutStyle === "editorial-left" && false)) {
    backgroundImage = bgSource;
  }

  // Shared decorations per art direction.
  const decor = backgroundDecor(plan, width, height, palette, margin);
  if (decor.length > 0) layers.push(...decor);

  let primaryTextColor = baseText;
  let footerColorOverride: string | null = null;

  if (layoutStyle === "editorial-left") {
    const colW = Math.round(contentW * 0.54);
    const imageX = margin + colW + Math.round(contentW * 0.06);
    const imageW = width - margin - imageX;
    if (hasPhoto) {
      if (content.productImage) {
        layers.push(shapeRect("hero-panel-bg", imageX, margin, imageW, contentH, { type: "solid", color: palette.surface }, { role: "panel", radius: Math.round(minDim * 0.012), allowOverlap: true }));
      }
      layers.push({
        id: "hero-image", type: "image", source: bgSource!, x: imageX, y: margin, width: imageW, height: contentH,
        fit: content.productImage ? "contain" : "cover", radius: Math.round(minDim * 0.012), role: "content", allowOverlap: true,
      });
      layers.push(shapeRect("hero-accent", imageX - Math.round(minDim * 0.012), margin + contentH - Math.round(minDim * 0.16), Math.max(6, Math.round(minDim * 0.012)), Math.round(minDim * 0.16), { type: "solid", color: accent }, { role: "panel" }));
    } else {
      layers.push({
        id: "hero-panel", type: "frame", x: imageX, y: margin, width: imageW, height: contentH,
        fill: { type: "solid", color: dark ? palette.surface : palette.secondary, opacity: dark ? 1 : 0.65 },
        radius: Math.round(minDim * 0.012), role: "panel", allowOverlap: true,
        children: [
          shapeRect("hero-panel-band", Math.round(imageW * 0.12), Math.round(contentH * 0.16), Math.round(imageW * 0.72), Math.round(contentH * 0.06), { type: "solid", color: accent }),
          shapeRect("hero-panel-line", Math.round(imageW * 0.12), Math.round(contentH * 0.7), Math.round(imageW * 0.5), 2, { type: "solid", color: palette.primary, opacity: 0.6 }),
          shapeRect("hero-panel-block", Math.round(imageW * 0.5), Math.round(contentH * 0.76), Math.round(imageW * 0.34), Math.round(contentH * 0.12), { type: "solid", color: palette.background, opacity: 0.9 }),
        ],
      });
    }
    const logoY = margin;
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: logoY, maxHeight: Math.round(minDim * 0.045), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) layers.push(logo);
    const stackY = margin + Math.round(minDim * 0.085);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: stackY, width: colW, height: contentH - Math.round(minDim * 0.13),
      align: "left", justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, accent, palette),
      ctaFill: palette.primary, ctaColor: primaryText, includeCta: true,
    }));
    if (contentText.title) notes.push("Composição editorial: coluna de texto à esquerda e painel visual à direita (sem gradientes decorativos).");
  } else if (layoutStyle === "split-grid") {
    const colW = Math.round(contentW * 0.52);
    const visualX = margin + colW + Math.round(contentW * 0.05);
    const visualW = width - margin - visualX;
    if (hasPhoto) {
      layers.push({
        id: "hero-image", type: "image", source: bgSource!, x: visualX, y: margin, width: visualW, height: contentH, fit: "cover", role: "content", allowOverlap: true,
      });
    } else {
      const panelH = Math.round(contentH * 0.74);
      layers.push({
        id: "hero-panel", type: "frame", x: visualX, y: margin, width: visualW, height: contentH,
        fill: { type: "solid", color: dark ? palette.surface : palette.surface },
        radius: Math.round(minDim * 0.01), role: "panel", allowOverlap: true,
        children: [
          shapeRect("hero-panel-block", 0, 0, visualW, Math.round(contentH * 0.38), { type: "solid", color: contrastRatio(palette.primary, palette.surface) < 2.2 ? palette.secondary : palette.primary }),
          shapeRect("hero-panel-accent", Math.round(visualW * 0.12), Math.round(contentH * 0.46), Math.round(visualW * 0.3), Math.round(minDim * 0.012), { type: "solid", color: accent }),
          shapeRect("hero-panel-line-1", Math.round(visualW * 0.12), Math.round(contentH * 0.58), Math.round(visualW * 0.76), 1, { type: "solid", color: palette.muted, opacity: 0.4 }),
          shapeRect("hero-panel-line-2", Math.round(visualW * 0.12), Math.round(contentH * 0.66), Math.round(visualW * 0.58), 1, { type: "solid", color: palette.muted, opacity: 0.4 }),
          shapeRect("hero-panel-line-3", Math.round(visualW * 0.12), Math.round(contentH * 0.74), Math.round(visualW * 0.7), 1, { type: "solid", color: palette.muted, opacity: 0.4 }),
        ],
      });
      void panelH;
    }
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: margin, maxHeight: Math.round(minDim * 0.045), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) layers.push(logo);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: margin + Math.round(minDim * 0.085), width: colW, height: contentH - Math.round(minDim * 0.13),
      align: "left", justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, accent, palette),
      ctaFill: palette.primary, ctaColor: primaryText,
    }));
    notes.push("Composição em grade: coluna de copy + painel visual modular, alinhamento óptico à esquerda.");
  } else if (layoutStyle === "full-bleed") {
    let panelColor = bg;
    let panelBaseText = baseText;
    let panelTitleColor = baseText;
    let panelBodyColor = mutedText;
    let panelEyebrowColor = readAccentOn(bg, accent, palette);
    let footerColorLocal = mutedText;
    if (hasPhoto) {
      backgroundImage = bgSource;
      // Solid overlay panel guarantees legibility over any photo.
      const panelTop = Math.round(height * 0.52);
      layers.push({
        id: "photo-overlay-panel", type: "frame", role: "panel", allowOverlap: true,
        x: 0, y: panelTop, width, height: height - panelTop,
        fill: { type: "solid", color: bg, opacity: 0.94 }, children: [],
      });
      primaryTextColor = baseText;
    } else {
      panelColor = dark ? palette.surface : palette.secondary;
      backgroundColor = panelColor;
      const onPanel = bestTextColor(panelColor, palette);
      panelBaseText = onPanel;
      panelTitleColor = onPanel;
      panelBodyColor = onPanel;
      panelEyebrowColor = contrastRatio(accent, panelColor) >= 3 ? accent : onPanel;
      footerColorLocal = onPanel;
      // Poster tipográfico de cor plena: faixa de acento no topo + régua de marca,
      // com o bloco de copy centralizado (sem metade superior vazia).
      layers.push(shapeRect("hero-top-accent", 0, 0, width, Math.max(8, Math.round(minDim * 0.018)), { type: "solid", color: palette.primary }));
      layers.push(shapeRect("hero-color-band", margin, margin + Math.round(minDim * 0.075), Math.round(minDim * 0.14), Math.max(5, Math.round(minDim * 0.01)), { type: "solid", color: contrastRatio(palette.primary, panelColor) >= 2.5 ? palette.primary : onPanel }));
    }
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: margin, maxHeight: Math.round(minDim * 0.05), darkSurface: hasPhoto || dark, fallbackColor: hasPhoto ? "#FFFFFF" : panelBaseText }, content.logoImage);
    if (logo) layers.push(logo);
    const copyTop = hasPhoto ? Math.round(height * 0.56) : margin + Math.round(minDim * 0.1);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: copyTop, width: contentW, height: hasPhoto ? height - copyTop - margin : height - copyTop - margin,
      align: "left", justify: "center",
      titleColor: panelTitleColor, bodyColor: panelBodyColor, eyebrowColor: panelEyebrowColor,
      ctaFill: palette.primary, ctaColor: contrastRatio(palette.primary, panelColor) >= 3 ? primaryText : accentText,
    }));
    footerColorOverride = footerColorLocal;
    notes.push("Composição full-bleed: imagem hero com painel sólido de leitura — texto nunca depende de contraste incidental da foto.");
  } else if (layoutStyle === "framed-card") {
    const cardX = margin;
    const cardY = margin;
    const cardW = contentW;
    const cardH = contentH;
    const cardFill = palette.surface;
    const cardText = bestTextColor(cardFill, palette);
    const cardMuted = contrastRatio(palette.muted, cardFill) >= 4.5 ? palette.muted : cardText;
    const cardPad = Math.round(minDim * 0.045);
    const hasImageCard = hasPhoto;
    const children: SceneNode[] = [];
    if (hasImageCard) {
      const imgH = Math.round(cardH * 0.44);
      children.push({
        id: "card-image", type: "image", source: bgSource!, x: cardPad, y: cardPad, width: cardW - cardPad * 2, height: imgH - cardPad * 0.5,
        fit: "cover", radius: Math.round(minDim * 0.01), role: "content", allowOverlap: true,
      });
      if (contentText.badge) {
        children.push({
          id: "card-badge-frame", type: "frame", role: "panel", allowOverlap: true,
          x: cardPad + Math.round(minDim * 0.025), y: cardPad + Math.round(minDim * 0.025),
          fill: { type: "solid", color: palette.primary }, radius: 4,
          layout: { type: "row", padding: [Math.round(eyebrowSize * 0.45), Math.round(eyebrowSize * 0.8), Math.round(eyebrowSize * 0.45), Math.round(eyebrowSize * 0.8)], alignItems: "center" },
          children: [createText("card-badge-label", contentText.badge, { width: Math.max(80, contentText.badge.length * eyebrowSize * 0.62), fontFamily: bodyFont, fontSize: eyebrowSize, fontWeight: 700, color: primaryText, role: "badge", maxLines: 1, autoFit: true })],
        });
      }
      children.push(await addTextStack("card-copy", {
        x: cardPad, y: imgH + Math.round(cardPad * 0.25), width: cardW - cardPad * 2, height: cardH - imgH - cardPad * 1.25,
        align: "left", justify: "center",
        titleColor: cardText, bodyColor: cardMuted, eyebrowColor: readAccentOn(cardFill, accent, palette),
        ctaFill: palette.primary, ctaColor: primaryText, titleScale: 0.9, gap: Math.round(minDim * 0.018),
      }));
    } else {
      // Decorative top band inside the card, then centered editorial copy.
      children.push(shapeRect("card-accent-band", 0, 0, cardW, Math.round(cardH * 0.14), { type: "solid", color: dark ? palette.primary : palette.secondary, opacity: dark ? 0.9 : 0.55 }, { role: "panel" }));
      children.push(shapeRect("card-accent-line", cardPad, Math.round(cardH * 0.095), Math.round(cardW * 0.14), Math.max(4, Math.round(minDim * 0.008)), { type: "solid", color: accent }));
      children.push(await addTextStack("card-copy", {
        x: cardPad, y: Math.round(cardH * 0.2), width: cardW - cardPad * 2, height: Math.round(cardH * 0.7),
        align: plan.composition.alignment, justify: "center",
        titleColor: cardText, bodyColor: cardMuted, eyebrowColor: readAccentOn(cardFill, accent, palette),
        ctaFill: palette.primary, ctaColor: primaryText, titleScale: 0.92, gap: Math.round(minDim * 0.02),
      }));
    }
    layers.push({
      id: "editorial-card", type: "frame", x: cardX, y: cardY, width: cardW, height: cardH,
      fill: { type: "solid", color: cardFill }, stroke: dark ? palette.muted : palette.secondary, strokeWidth: 1,
      radius: Math.round(minDim * 0.016), role: "content", children,
    });
    notes.push("Composição em cartão editorial com moldura e hierarquia interna; foto e copy em áreas separadas.");
  } else if (layoutStyle === "type-led") {
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: margin, maxHeight: Math.round(minDim * 0.045), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) layers.push(logo);
    const accentBar = shapeRect("type-accent", margin, margin + Math.round(minDim * 0.08), Math.round(minDim * 0.09), Math.max(5, Math.round(minDim * 0.01)), { type: "solid", color: accent });
    layers.push(accentBar);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: margin + Math.round(minDim * 0.12), width: Math.round(contentW * 0.86), height: contentH - Math.round(minDim * 0.12),
      align: "left", justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, accent, palette),
      ctaFill: palette.primary, ctaColor: primaryText, gap: Math.round(minDim * 0.028),
    }));
    if (hasPhoto) {
      layers.push({
        id: "secondary-image", type: "image", source: bgSource!, x: width - margin - Math.round(minDim * 0.25), y: margin, width: Math.round(minDim * 0.25), height: Math.round(minDim * 0.25),
        fit: "cover", radius: Math.round(minDim * 0.008), role: "content", allowOverlap: true,
      });
    } else {
      layers.push(shapeRect("type-foot-rule", margin, height - margin - Math.round(minDim * 0.035), contentW, 1, { type: "solid", color: palette.muted, opacity: 0.45 }));
    }
    notes.push("Composição tipográfica: manchete como elemento visual dominante, grade suíça e acento funcional.");
  } else if (layoutStyle === "centered-formal") {
    layers.push(shapeRect("formal-rule-top", margin, margin, contentW, 1, { type: "solid", color: palette.secondary, opacity: 0.55 }));
    layers.push(shapeRect("formal-rule-bottom", margin, height - margin - 1, contentW, 1, { type: "solid", color: palette.secondary, opacity: 0.55 }));
    const logo = logoNode("brand-logo", brand, plan, { x: Math.round(width / 2 - minDim * 0.06), y: margin + Math.round(minDim * 0.03), maxHeight: Math.round(minDim * 0.045), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) {
      if (logo.type === "text") {
        logo.x = Math.round(width / 2 - (logo.width ?? 120) / 2);
        logo.align = "center";
      } else {
        logo.x = Math.round(width / 2 - (logo.width ?? 120) / 2);
      }
      layers.push(logo);
    }
    layers.push(await addTextStack("main-copy", {
      x: margin, y: margin + Math.round(minDim * 0.1), width: contentW, height: contentH - Math.round(minDim * 0.16),
      align: "center", justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, accent, palette),
      ctaFill: palette.primary, ctaColor: primaryText, gap: Math.round(minDim * 0.028),
    }));
    notes.push("Composição formal centralizada: simetria, fios finos e entrelinha generosa.");
  } else if (layoutStyle === "kinetic-diagonal") {
    // Corner accents keep the kinetic energy without placing text over a competing color band.
    layers.push({
      id: "diagonal-band", type: "shape", shape: "rect", x: Math.round(width * 0.82), y: Math.round(-height * 0.03), width: Math.round(width * 0.3), height: Math.round(height * 0.16),
      fill: { type: "solid", color: accent }, rotation: 14, role: "decoration", allowOverlap: true, z: 0,
    });
    layers.push({
      id: "diagonal-band-2", type: "shape", shape: "rect", x: Math.round(-width * 0.05), y: Math.round(height * 0.88), width: Math.round(width * 0.22), height: Math.round(height * 0.045),
      fill: { type: "solid", color: palette.secondary }, rotation: -6, role: "decoration", allowOverlap: true, z: 0,
    });
    layers.push(shapeRect("kinetic-stripe", margin, height - margin, Math.round(contentW * 0.18), Math.max(8, Math.round(minDim * 0.014)), { type: "solid", color: palette.secondary }));
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: margin, maxHeight: Math.round(minDim * 0.048), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) layers.push(logo);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: margin + Math.round(minDim * 0.1), width: Math.round(contentW * 0.74), height: contentH - Math.round(minDim * 0.14),
      align: "left", justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, palette.accent, palette),
      ctaFill: palette.accent, ctaColor: accentText, gap: Math.round(minDim * 0.026), titleScale: 1,
    }));
    notes.push("Composição cinética: acentos diagonais nas bordas e tipografia condensada de alto impacto, sem competir com a leitura.");
  } else {
    // Generic editorial fallback
    const logo = logoNode("brand-logo", brand, plan, { x: margin, y: margin, maxHeight: Math.round(minDim * 0.045), darkSurface: dark, fallbackColor: baseText }, content.logoImage);
    if (logo) layers.push(logo);
    layers.push(await addTextStack("main-copy", {
      x: margin, y: margin + Math.round(minDim * 0.08), width: contentW, height: contentH - Math.round(minDim * 0.12),
      align: plan.composition.alignment, justify: "center",
      titleColor: baseText, bodyColor: mutedText, eyebrowColor: readAccentOn(bg, accent, palette),
      ctaFill: palette.primary, ctaColor: primaryText,
    }));
  }

  // Footer and slide counter for layouts that did not embed them.
  if (contentText.footer || (content.slideIndex !== undefined && content.slideTotal !== undefined)) {
    layers.push(...footerNodes("appendix", margin, footerSafeY, contentW, footerColorOverride ?? mutedText));
  }

  const scene: SceneDocument = {
    schema: "squadia.scene.v1",
    name: input.name || plan.name,
    width,
    height,
    background: backgroundColor,
    backgroundImage,
    backgroundImageFit: "cover",
    layers,
    theme,
    artDirectionId: plan.id,
    safeAreaPct: plan.composition.safeAreaPct,
    metadata: {
      generatedBy: "buildStarterScene",
      layoutStyle,
      segment: plan.segment,
      conceptName: plan.conceptName,
      orientation,
      styleMode,
    },
  };
  return { scene, notes };
}

function readAccentOn(background: string, accent: string, palette: BrandPalette): string {
  if (contrastRatio(accent, background) >= 3) return accent;
  const secondary = contrastRatio(palette.secondary, background) >= 3 ? palette.secondary : palette.primary;
  return bestTextColor(background, palette) === palette.text ? (contrastRatio(accent, background) >= 2.2 ? accent : bestTextColor(background, palette)) : secondary;
}
