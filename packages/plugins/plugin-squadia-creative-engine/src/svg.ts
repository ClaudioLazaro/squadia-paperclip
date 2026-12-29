import { Resvg } from "@resvg/resvg-js";
import { CreativeError } from "./errors.js";
import { bundledFontFiles, resolveBundledFontFamily } from "./fonts.js";

export function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface RenderSvgOptions {
  width?: number;
  height?: number;
  fontFamily?: string;
  background?: string;
}

export function renderSvgToPng(svg: string, options: RenderSvgOptions = {}): Buffer {
  const fontFamily = options.fontFamily?.trim() || "Inter";
  const resolvedFamily = resolveBundledFontFamily(fontFamily) ?? fontFamily;
  const bundledFonts = bundledFontFiles();
  let resvg: Resvg;
  try {
    resvg = new Resvg(svg, {
      fitTo: options.width
        ? { mode: "width", value: Math.max(1, Math.round(options.width)) }
        : options.height
          ? { mode: "height", value: Math.max(1, Math.round(options.height)) }
          : { mode: "original" },
      background: options.background ?? "rgba(0,0,0,0)",
      font: {
        // Licensed fonts are bundled with the plugin so rendering is consistent
        // across Linux, Windows and macOS. System fonts stay as a fallback for
        // custom brand fonts supplied by the customer.
        fontFiles: bundledFonts,
        loadSystemFonts: true,
        defaultFontFamily: resolvedFamily,
        sansSerifFamily: "Inter",
        serifFamily: "DM Serif Display",
        monospaceFamily: "Inter",
        cursiveFamily: "DM Serif Display",
        fantasyFamily: "Bebas Neue",
      },
    });
  } catch (err) {
    throw new CreativeError(
      "svg_render_failed",
      `Falha ao interpretar SVG: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const rendered = resvg.render();
  return Buffer.from(rendered.asPng());
}

export function sanitizeSvgMarkup(svg: string): string {
  if (!svg || typeof svg !== "string") {
    throw new CreativeError("invalid_svg", "SVG vazio");
  }
  if (svg.length > 5 * 1024 * 1024) {
    throw new CreativeError("svg_too_large", "SVG excede 5 MB");
  }
  let out = svg;
  // Remove scripts, foreignObject and inline event handlers defensively. The
  // rasterizer already does not execute script, this is defense in depth.
  out = out.replace(/<script[\s\S]*?<\/script\s*>/gi, "");
  out = out.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "");
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/(href|xlink:href)\s*=\s*("(?:https?:|\/\/)[^"]*"|'(?:https?:|\/\/)[^']*')/gi, "");
  return out;
}

/** Approximate word-wrap for SVG text: returns lines fitting maxWidth at fontSize. */
export function wrapTextToWidth(
  text: string,
  maxWidth: number,
  fontSize: number,
  options: { bold?: boolean; maxLines?: number } = {},
): string[] {
  const factor = options.bold ? 0.58 : 0.53;
  const maxChars = Math.max(4, Math.floor(maxWidth / Math.max(1, fontSize * factor)));
  const paragraphs = String(text ?? "").split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (paragraphs.length > 1) lines.push("");
      continue;
    }
    let current = "";
    for (const rawWord of words) {
      let word = rawWord;
      while (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = "";
        }
        lines.push(word.slice(0, maxChars));
        word = word.slice(maxChars);
      }
      if (!current) current = word;
      else if (current.length + 1 + word.length <= maxChars) current += ` ${word}`;
      else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  const maxLines = options.maxLines ?? 12;
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/[\s.,;:]+$/, "")}…`;
    return kept;
  }
  return lines;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = normalizeHexColor(hex);
  if (!clean) return null;
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const short = /^#?([0-9a-fA-F]{3})$/.exec(raw);
  if (short) {
    const [r, g, b] = short[1]!.split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const full = /^#?([0-9a-fA-F]{6})$/.exec(raw);
  if (full) return `#${full[1]!.toUpperCase()}`;
  return null;
}

export function rgba(hex: string, alpha = 1): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(0,0,0,${alpha})`;
  return `rgba(${rgb.r},${rgb.g},${rgb.b},${alpha})`;
}

export function isLightColor(hex: string): boolean {
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return luminance > 0.6;
}

export function contrastRatio(a: string, b: string): number {
  const toLum = (hex: string): number => {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0;
    const channel = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
  };
  const l1 = toLum(a);
  const l2 = toLum(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function colorDistance(a: string, b: string): number {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  if (!ca || !cb) return 999;
  return Math.sqrt((ca.r - cb.r) ** 2 + (ca.g - cb.g) ** 2 + (ca.b - cb.b) ** 2);
}
