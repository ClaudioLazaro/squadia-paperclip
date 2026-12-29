import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import opentype, { type OpenTypeFont, type OpenTypeGlyph } from "opentype.js";
import { CreativeError } from "./errors.js";

export type BundledFontCategory = "sans" | "serif" | "display" | "condensed";

export interface BundledFontFace {
  family: string;
  weight: number;
  style: "normal";
  file: string;
  category: BundledFontCategory;
  license: string;
  source: string;
}

export const BUNDLED_FONTS: readonly BundledFontFace[] = [
  { family: "Inter", weight: 400, style: "normal", file: "Inter-Regular.ttf", category: "sans", license: "OFL-1.1", source: "https://rsms.me/inter/" },
  { family: "Inter", weight: 600, style: "normal", file: "Inter-SemiBold.ttf", category: "sans", license: "OFL-1.1", source: "https://rsms.me/inter/" },
  { family: "Inter", weight: 700, style: "normal", file: "Inter-Bold.ttf", category: "sans", license: "OFL-1.1", source: "https://rsms.me/inter/" },
  { family: "Inter", weight: 800, style: "normal", file: "Inter-ExtraBold.ttf", category: "sans", license: "OFL-1.1", source: "https://rsms.me/inter/" },
  { family: "Poppins", weight: 400, style: "normal", file: "Poppins-Regular.ttf", category: "sans", license: "OFL-1.1", source: "https://fonts.google.com/specimen/Poppins" },
  { family: "Poppins", weight: 600, style: "normal", file: "Poppins-SemiBold.ttf", category: "sans", license: "OFL-1.1", source: "https://fonts.google.com/specimen/Poppins" },
  { family: "Poppins", weight: 700, style: "normal", file: "Poppins-Bold.ttf", category: "sans", license: "OFL-1.1", source: "https://fonts.google.com/specimen/Poppins" },
  { family: "DM Serif Display", weight: 400, style: "normal", file: "DMSerifDisplay-Regular.ttf", category: "serif", license: "OFL-1.1", source: "https://fonts.google.com/specimen/DM+Serif+Display" },
  { family: "Bebas Neue", weight: 400, style: "normal", file: "BebasNeue-Regular.ttf", category: "condensed", license: "OFL-1.1", source: "https://fonts.google.com/specimen/Bebas+Neue" },
];

const FONT_ALIASES: Record<string, string> = {
  "inter display": "Inter",
  "dm serif": "DM Serif Display",
  "dm serif text": "DM Serif Display",
  bebas: "Bebas Neue",
  poppins: "Poppins",
  inter: "Inter",
};

export function resolveBundledFontFamily(name: string | null | undefined): string | null {
  const raw = String(name ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (FONT_ALIASES[raw]) return FONT_ALIASES[raw];
  const direct = BUNDLED_FONTS.find((face) => face.family.toLowerCase() === raw);
  if (direct) return direct.family;
  const first = BUNDLED_FONTS.find((face) => face.family.toLowerCase() === raw.split(",")[0]?.trim());
  return first?.family ?? null;
}

export function fontDirCandidates(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const env = process.env.SQUADIA_CREATIVE_FONTS_DIR?.trim();
  return [
    ...(env ? [path.resolve(env)] : []),
    path.join(here, "fonts"),
    path.join(here, "..", "assets", "fonts"),
    path.join(here, "..", "..", "assets", "fonts"),
    path.join(here, "..", "..", "..", "assets", "fonts"),
  ];
}

let cachedFontDir: string | null | undefined;

export function bundledFontDir(): string {
  if (cachedFontDir !== undefined) {
    if (!cachedFontDir) {
      throw new CreativeError("fonts_unavailable", "Fontes licenciadas embarcadas não encontradas no pacote do Creative Engine.");
    }
    return cachedFontDir;
  }
  const found = fontDirCandidates().find((dir) => existsSync(path.join(dir, "Inter-Regular.ttf")));
  cachedFontDir = found ?? null;
  if (!found) {
    throw new CreativeError("fonts_unavailable", "Fontes licenciadas embarcadas não encontradas no pacote do Creative Engine.");
  }
  return found;
}

export function resetFontCacheForTests(): void {
  cachedFontDir = undefined;
  fontCache.clear();
}

export function bundledFontFilePath(face: BundledFontFace): string {
  return path.join(bundledFontDir(), face.file);
}

export function bundledFontFiles(): string[] {
  try {
    const dir = bundledFontDir();
    return BUNDLED_FONTS.map((face) => path.join(dir, face.file)).filter((file) => existsSync(file));
  } catch {
    return [];
  }
}

export function bundledFontCatalog(): Array<{ family: string; weights: number[]; category: BundledFontCategory; license: string; files: string[] }> {
  const byFamily = new Map<string, { family: string; weights: number[]; category: BundledFontCategory; license: string; files: string[] }>();
  for (const face of BUNDLED_FONTS) {
    const entry = byFamily.get(face.family) ?? { family: face.family, weights: [], category: face.category, license: face.license, files: [] };
    entry.weights.push(face.weight);
    entry.files.push(face.file);
    byFamily.set(face.family, entry);
  }
  return [...byFamily.values()];
}

const fontCache = new Map<string, OpenTypeFont>();

export function fontCategoryFor(family: string | null | undefined): BundledFontCategory {
  const resolved = resolveBundledFontFamily(family);
  const face = BUNDLED_FONTS.find((entry) => entry.family === resolved);
  return face?.category ?? "sans";
}

export function fontStack(family: string | null | undefined, fallbackCategory?: BundledFontCategory): string {
  const requested = String(family ?? "").trim() || "Inter";
  const resolved = resolveBundledFontFamily(requested);
  const category = fallbackCategory ?? fontCategoryFor(requested);
  const quote = (name: string) => `'${name.replace(/'/g, "")}'`;
  const chain: string[] = [];
  const push = (name: string) => {
    if (!chain.some((entry) => entry.toLowerCase() === quote(name).toLowerCase())) chain.push(quote(name));
  };
  push(resolved ?? requested);
  if (resolved !== "Inter") push("Inter");
  if (resolved !== "Poppins" && category === "sans") push("Poppins");
  if (category === "serif" && resolved !== "DM Serif Display") push("DM Serif Display");
  if (category === "condensed" && resolved !== "Bebas Neue") push("Bebas Neue");
  push(category === "serif" ? "Georgia" : category === "condensed" ? "Impact" : "DejaVu Sans");
  chain.push(category === "serif" ? "serif" : category === "condensed" ? "sans-serif" : "sans-serif");
  return chain.join(", ");
}

export function pickFontFace(family: string | null | undefined, weight = 400): { face: BundledFontFace; resolvedFamily: string; fallback: boolean } {
  const requested = resolveBundledFontFamily(family);
  const targetWeight = Math.max(100, Math.min(900, Math.round(weight || 400)));
  if (requested) {
    const faces = BUNDLED_FONTS.filter((face) => face.family === requested);
    const face = faces.reduce((best, candidate) =>
      Math.abs(candidate.weight - targetWeight) < Math.abs(best.weight - targetWeight) ? candidate : best, faces[0]!);
    return { face, resolvedFamily: requested, fallback: false };
  }
  const faces = BUNDLED_FONTS.filter((face) => face.family === "Inter");
  const face = faces.reduce((best, candidate) =>
    Math.abs(candidate.weight - targetWeight) < Math.abs(best.weight - targetWeight) ? candidate : best, faces[0]!);
  return { face, resolvedFamily: "Inter", fallback: Boolean(family) };
}

export async function loadBundledFont(family: string | null | undefined, weight = 400): Promise<{ font: OpenTypeFont; face: BundledFontFace; resolvedFamily: string; fallback: boolean }> {
  const picked = pickFontFace(family, weight);
  const filePath = bundledFontFilePath(picked.face);
  let font = fontCache.get(filePath);
  if (!font) {
    const bytes = await readFile(filePath).catch((err) => {
      throw new CreativeError("font_unavailable", `Fonte embarcada não pôde ser lida (${picked.face.file}): ${err instanceof Error ? err.message : String(err)}`);
    });
    try {
      font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    } catch (err) {
      throw new CreativeError("font_unavailable", `Fonte embarcada inválida (${picked.face.file}): ${err instanceof Error ? err.message : String(err)}`);
    }
    fontCache.set(filePath, font);
  }
  return { font, ...picked };
}

export interface TextMetricsStyle {
  fontFamily?: string | null;
  fontSize: number;
  fontWeight?: number;
  letterSpacing?: number;
  lineHeight?: number;
}

export interface MeasuredTextLine {
  text: string;
  width: number;
}

export interface TextMeasurement {
  lines: MeasuredTextLine[];
  width: number;
  height: number;
  lineHeight: number;
  ascent: number;
  descent: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fallbackFont: boolean;
  truncated: boolean;
}

function glyphAdvanceUnits(font: OpenTypeFont, glyph: OpenTypeGlyph): number {
  if (typeof glyph.advanceWidth === "number" && glyph.advanceWidth > 0) return glyph.advanceWidth;
  return font.unitsPerEm * 0.55;
}

export async function measureTextLine(text: string, style: TextMetricsStyle): Promise<{ width: number; font: OpenTypeFont; resolvedFamily: string; fallback: boolean }> {
  const { font, resolvedFamily, fallback } = await loadBundledFont(style.fontFamily, style.fontWeight ?? 400);
  const fontSize = Math.max(1, style.fontSize);
  const scale = fontSize / (font.unitsPerEm || 1000);
  const letterSpacing = style.letterSpacing ?? 0;
  const chars = Array.from(text);
  if (chars.length === 0) return { width: 0, font, resolvedFamily, fallback };
  let width = 0;
  let previous: OpenTypeGlyph | null = null;
  for (const char of chars) {
    let glyph: OpenTypeGlyph;
    try {
      glyph = font.charToGlyph(char);
    } catch {
      glyph = { index: 0, advanceWidth: font.unitsPerEm * 0.55 };
    }
    if (previous) {
      let kerning = 0;
      try {
        kerning = font.getKerningValue(previous, glyph) || 0;
      } catch {
        kerning = 0;
      }
      width += kerning * scale;
    }
    width += glyphAdvanceUnits(font, glyph) * scale + letterSpacing;
    previous = glyph;
  }
  // Letter-spacing is applied between glyphs, not after the last one.
  width = Math.max(0, width - letterSpacing);
  return { width, font, resolvedFamily, fallback };
}

export async function measureText(text: string, style: TextMetricsStyle): Promise<number> {
  return (await measureTextLine(text, style)).width;
}

function splitLongToken(token: string, maxWidth: number, style: TextMetricsStyle): Promise<string[]> {
  return (async () => {
    const graphemes = Array.from(token);
    const parts: string[] = [];
    let current = "";
    for (const grapheme of graphemes) {
      const candidate = current + grapheme;
      const width = await measureText(candidate, style);
      if (width > maxWidth && current) {
        parts.push(current);
        current = grapheme;
      } else {
        current = candidate;
      }
    }
    if (current) parts.push(current);
    return parts;
  })();
}

async function greedyWrapParagraph(paragraph: string, maxWidth: number, style: TextMetricsStyle, breakWords: boolean): Promise<string[]> {
  const tokens = paragraph.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const token of tokens) {
    const candidate = current ? `${current} ${token}` : token;
    const width = await measureText(candidate, style);
    if (width <= maxWidth || !current) {
      if (width > maxWidth && !current && breakWords) {
        const pieces = await splitLongToken(token, maxWidth, style);
        for (let i = 0; i < pieces.length - 1; i += 1) lines.push(pieces[i]!);
        current = pieces[pieces.length - 1] ?? "";
      } else {
        current = candidate;
      }
    } else {
      lines.push(current);
      current = token;
      if ((await measureText(current, style)) > maxWidth && breakWords) {
        const pieces = await splitLongToken(current, maxWidth, style);
        for (let i = 0; i < pieces.length - 1; i += 1) lines.push(pieces[i]!);
        current = pieces[pieces.length - 1] ?? "";
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function truncateWithEllipsis(line: string, maxWidth: number, style: TextMetricsStyle): Promise<string> {
  const ellipsis = "…";
  const chars = Array.from(line);
  while (chars.length > 0) {
    const candidate = `${chars.join("").replace(/[\s.,;:!?-]+$/, "")}${ellipsis}`;
    if ((await measureText(candidate, style)) <= maxWidth) return candidate;
    chars.pop();
  }
  return ellipsis;
}

export async function wrapText(
  text: string,
  style: TextMetricsStyle,
  maxWidth: number,
  options: { maxLines?: number; balance?: boolean; breakWords?: boolean; truncate?: boolean } = {},
): Promise<TextMeasurement> {
  const fontSize = Math.max(1, style.fontSize);
  const weight = style.fontWeight ?? 400;
  const { font, resolvedFamily, fallback } = await loadBundledFont(style.fontFamily, weight);
  const lineHeightRatio = style.lineHeight ?? 1.2;
  const lineHeight = fontSize * lineHeightRatio;
  const ascent = (font.ascender / (font.unitsPerEm || 1000)) * fontSize;
  const descent = Math.abs(font.descender / (font.unitsPerEm || 1000)) * fontSize;
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n");
  const paragraphs = normalized.split("\n");
  let lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.trim().length === 0) {
      lines.push("");
      continue;
    }
    const wrapped = await greedyWrapParagraph(paragraph.trim(), Math.max(1, maxWidth), style, options.breakWords !== false);
    if (options.balance && wrapped.length > 1) {
      // Balance display headlines: find the narrowest width that preserves the
      // same line count, then re-wrap within the original max width.
      const widths = await Promise.all(wrapped.map((line) => measureText(line, style)));
      const longest = Math.max(...widths);
      const total = widths.reduce((sum, w) => sum + w, 0);
      let low = Math.max(1, total / (wrapped.length + 0.5));
      let high = longest;
      let best = wrapped;
      const full = paragraph.trim();
      for (let i = 0; i < 6; i += 1) {
        const mid = (low + high) / 2;
        const candidate = await greedyWrapParagraph(full, Math.max(1, mid), style, options.breakWords !== false);
        if (candidate.length <= wrapped.length) {
          best = candidate;
          high = mid;
        } else {
          low = mid;
        }
      }
      if (best.length > 0) lines.push(...best);
      else lines.push(...wrapped);
      continue;
    }
    lines.push(...wrapped);
  }
  let truncated = false;
  const maxLines = options.maxLines;
  if (maxLines !== undefined && lines.length > maxLines) {
    truncated = true;
    lines = lines.slice(0, Math.max(0, maxLines));
    if (lines.length > 0 && options.truncate !== false) {
      lines[lines.length - 1] = await truncateWithEllipsis(lines[lines.length - 1]!, Math.max(1, maxWidth), style);
    }
  }
  const measuredLines: MeasuredTextLine[] = [];
  for (const line of lines) {
    measuredLines.push({ text: line, width: lines.length === 0 ? 0 : await measureText(line, style) });
  }
  const width = measuredLines.reduce((max, line) => Math.max(max, line.width), 0);
  return {
    lines: measuredLines,
    width,
    height: measuredLines.length * lineHeight,
    lineHeight,
    ascent,
    descent,
    fontSize,
    fontFamily: resolvedFamily,
    fontWeight: weight,
    fallbackFont: fallback,
    truncated,
  };
}

export async function fitText(
  text: string,
  style: TextMetricsStyle,
  box: { width: number; height?: number },
  options: { maxLines: number; minFontSize?: number; balance?: boolean; lineHeight?: number } = { maxLines: 4 },
): Promise<TextMeasurement> {
  const minSize = Math.max(8, options.minFontSize ?? Math.max(10, Math.round(style.fontSize * 0.45)));
  let fontSize = Math.max(minSize, style.fontSize);
  let last: TextMeasurement | null = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const candidateStyle: TextMetricsStyle = { ...style, fontSize, lineHeight: options.lineHeight ?? style.lineHeight ?? 1.15 };
    const measured = await wrapText(text, candidateStyle, box.width, {
      maxLines: options.maxLines,
      balance: options.balance,
      truncate: false,
    });
    const fitsHeight = box.height === undefined || measured.height <= box.height + 0.5;
    const fitsLines = measured.lines.length <= options.maxLines && !measured.truncated;
    last = measured;
    if (fitsHeight && fitsLines) return measured;
    const heightRatio = box.height && measured.height > 0 ? box.height / measured.height : 1;
    const next = Math.min(fontSize * 0.94, fontSize * heightRatio * 0.98);
    if (next >= fontSize - 0.1) break;
    fontSize = Math.max(minSize, Math.floor(next * 10) / 10);
  }
  return last ?? wrapText(text, style, box.width, { maxLines: options.maxLines, truncate: true });
}

export function fontWeightName(weight: number): string {
  if (weight >= 800) return "ExtraBold";
  if (weight >= 700) return "Bold";
  if (weight >= 600) return "SemiBold";
  if (weight >= 500) return "Medium";
  return "Regular";
}
