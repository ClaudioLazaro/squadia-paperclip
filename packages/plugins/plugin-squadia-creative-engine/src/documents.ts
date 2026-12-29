import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import sharp from "sharp";
import { CreativeError } from "./errors.js";
import { escapeXml } from "./svg.js";
import type { BrandKit } from "./types.js";

export interface DocumentTable {
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  heading?: string | null;
  level?: 1 | 2 | 3;
  body?: string | null;
  bullets?: string[];
  numbered?: string[];
  table?: DocumentTable | null;
  callout?: string | null;
  pageBreakBefore?: boolean;
}

export interface DocumentModel {
  title: string;
  subtitle: string | null;
  kind: string;
  language: string;
  author: string | null;
  date: string | null;
  sections: DocumentSection[];
  footerText: string | null;
}

export type DocumentFormat = "md" | "html" | "pdf" | "docx";

export interface RenderDocumentOptions {
  model: DocumentModel;
  brand: BrandKit;
  formats: DocumentFormat[];
  includeCover: boolean;
  outputBaseName: string;
  workDir: string;
  logoPath?: string | null;
}

export interface RenderedDocumentFile {
  format: DocumentFormat;
  filePath: string;
  filename: string;
  contentType: string;
}

function cleanLine(value: unknown): string {
  return String(value ?? "").replace(/\r\n/g, "\n").trim();
}

export function parseMarkdownToDocument(
  markdown: string,
  base: { title?: string; subtitle?: string | null; kind?: string; language?: string; author?: string | null; date?: string | null },
): DocumentModel {
  const lines = String(markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const sections: DocumentSection[] = [];
  let title = base.title?.trim() || "";
  let subtitle = base.subtitle ?? null;
  let current: DocumentSection | null = null;
  let paragraph: string[] = [];
  let tableLines: string[] = [];
  let listType: "bullets" | "numbered" | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join(" ").trim();
    paragraph = [];
    if (!text) return;
    if (!current) current = {};
    if (!current.body) current.body = text;
    else current.body = `${current.body}\n\n${text}`;
  };
  const flushTable = () => {
    if (tableLines.length === 0) return;
    const rows = tableLines
      .map((line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()))
      .filter((row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell)));
    tableLines = [];
    if (rows.length === 0) return;
    if (!current) current = {};
    const [headers, ...bodyRows] = rows;
    current.table = { headers: headers ?? [], rows: bodyRows };
  };
  const flushList = () => {
    listType = null;
  };
  const flushAll = () => {
    flushParagraph();
    flushTable();
    flushList();
  };
  const ensureCurrent = (): DocumentSection => {
    if (!current) current = {};
    return current;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      flushAll();
      const level = Math.min(3, headingMatch[1]!.length);
      const text = headingMatch[2]!.trim();
      if (!title && level === 1) {
        title = text;
        continue;
      }
      if (current) sections.push(current);
      current = { heading: text, level: level as 1 | 2 | 3 };
      continue;
    }
    if (line.trim().startsWith("|") && line.trim().endsWith("|")) {
      flushParagraph();
      flushList();
      tableLines.push(line.trim());
      continue;
    }
    if (tableLines.length > 0) flushTable();
    const bulletMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      flushParagraph();
      flushTable();
      flushList();
      const section = ensureCurrent();
      section.bullets = [...(section.bullets ?? []), bulletMatch[1]!.trim()];
      listType = "bullets";
      continue;
    }
    const numberedMatch = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (numberedMatch) {
      flushParagraph();
      flushTable();
      flushList();
      const section = ensureCurrent();
      section.numbered = [...(section.numbered ?? []), numberedMatch[1]!.trim()];
      listType = "numbered";
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      flushTable();
      flushList();
      const section = ensureCurrent();
      const text = line.replace(/^\s*>\s?/, "").trim();
      section.callout = section.callout ? `${section.callout}\n${text}` : text;
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    if (listType) flushList();
    paragraph.push(line.trim());
  }
  flushAll();
  if (current && (current.heading || current.body || current.bullets || current.numbered || current.table || current.callout)) {
    sections.push(current);
  }
  return {
    title: title || "Documento",
    subtitle,
    kind: base.kind ?? "document",
    language: base.language ?? "pt-BR",
    author: base.author ?? null,
    date: base.date ?? null,
    sections,
    footerText: null,
  };
}

function inlineHtml(text: string): string {
  let out = escapeXml(text);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  return out;
}

function sanitizeDocxColor(hex: string): string {
  return hex.replace(/^#/, "").toUpperCase();
}

export function renderMarkdown(model: DocumentModel): string {
  const lines: string[] = [];
  lines.push(`# ${model.title}`);
  if (model.subtitle) lines.push(`\n_${model.subtitle}_`);
  const meta = [model.author, model.date].filter(Boolean).join(" · ");
  if (meta) lines.push(`\n${meta}`);
  for (const section of model.sections) {
    if (section.pageBreakBefore) lines.push("\n---");
    if (section.heading) {
      const level = Math.max(2, Math.min(4, (section.level ?? 1) + 1));
      lines.push(`\n${"#".repeat(level)} ${section.heading}`);
    }
    if (section.body) {
      for (const paragraph of section.body.split(/\n{2,}/)) {
        if (paragraph.trim()) lines.push(`\n${paragraph.trim()}`);
      }
    }
    if (section.callout) {
      for (const line of section.callout.split("\n")) lines.push(`> ${line}`);
    }
    for (const bullet of section.bullets ?? []) lines.push(`- ${bullet}`);
    (section.numbered ?? []).forEach((item, index) => lines.push(`${index + 1}. ${item}`));
    if (section.table && section.table.headers.length > 0) {
      lines.push("");
      lines.push(`| ${section.table.headers.join(" | ")} |`);
      lines.push(`| ${section.table.headers.map(() => "---").join(" | ")} |`);
      for (const row of section.table.rows) lines.push(`| ${row.join(" | ")} |`);
    }
  }
  if (model.footerText) lines.push(`\n---\n\n${model.footerText}`);
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export async function renderHtml(
  model: DocumentModel,
  brand: BrandKit,
  logoPath?: string | null,
): Promise<string> {
  const palette = brand.palette;
  const gradients = (palette.gradient ?? [palette.secondary, palette.primary, palette.accent]).join(", ");
  let logoDataUri = "";
  if (logoPath) {
    try {
      const raw = await readFile(logoPath);
      const png = await sharp(raw).resize({ height: 64 }).png().toBuffer();
      logoDataUri = `data:image/png;base64,${png.toString("base64")}`;
    } catch {
      logoDataUri = "";
    }
  }
  const sectionsHtml = model.sections.map((section) => {
    const parts: string[] = [];
    if (section.heading) {
      const tag = section.level === 1 ? "h2" : section.level === 3 ? "h4" : "h3";
      parts.push(`<${tag}>${inlineHtml(section.heading)}</${tag}>`);
    }
    if (section.callout) {
      parts.push(`<div class="callout">${section.callout.split("\n").map((line) => `<p>${inlineHtml(line)}</p>`).join("")}</div>`);
    }
    if (section.body) {
      for (const paragraph of section.body.split(/\n{2,}/)) {
        if (paragraph.trim()) parts.push(`<p>${inlineHtml(paragraph.trim()).replace(/\n/g, "<br/>")}</p>`);
      }
    }
    if (section.bullets && section.bullets.length > 0) {
      parts.push(`<ul>${section.bullets.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</ul>`);
    }
    if (section.numbered && section.numbered.length > 0) {
      parts.push(`<ol>${section.numbered.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</ol>`);
    }
    if (section.table && section.table.headers.length > 0) {
      parts.push(
        `<table><thead><tr>${section.table.headers.map((cell) => `<th>${inlineHtml(cell)}</th>`).join("")}</tr></thead><tbody>${section.table.rows
          .map((row) => `<tr>${section.table!.headers.map((_h, index) => `<td>${inlineHtml(row[index] ?? "")}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`,
      );
    }
    return `<section${section.pageBreakBefore ? ' class="page-break"' : ""}>${parts.join("\n")}</section>`;
  }).join("\n");

  return `<!doctype html>
<html lang="${escapeXml(model.language)}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeXml(model.title)}</title>
<style>
:root { --primary: ${palette.primary}; --secondary: ${palette.secondary}; --accent: ${palette.accent}; --bg: ${palette.background}; --surface: ${palette.surface}; --text: ${palette.text}; --muted: ${palette.muted}; --gradient: linear-gradient(135deg, ${gradients}); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: "${escapeXml(brand.fonts.body)}", "DejaVu Sans", Arial, sans-serif; line-height: 1.6; }
.cover { min-height: 62vh; padding: 72px 64px; background: var(--gradient); color: #fff; display: flex; flex-direction: column; justify-content: space-between; }
.cover img { height: 48px; width: auto; align-self: flex-start; }
.cover h1 { font-family: "${escapeXml(brand.fonts.heading)}", "DejaVu Sans", Arial, sans-serif; font-size: clamp(32px, 6vw, 56px); line-height: 1.08; margin: 24px 0 8px; }
.cover .subtitle { font-size: 20px; opacity: .92; max-width: 60ch; }
.cover .meta { font-size: 14px; opacity: .85; }
main { max-width: 860px; margin: 0 auto; padding: 48px 32px 72px; }
section { margin-bottom: 32px; }
h2, h3, h4 { font-family: "${escapeXml(brand.fonts.heading)}", "DejaVu Sans", Arial, sans-serif; color: var(--text); line-height: 1.2; margin: 28px 0 12px; }
h2 { font-size: 30px; border-bottom: 2px solid var(--secondary); padding-bottom: 8px; }
h3 { font-size: 24px; color: var(--secondary); }
h4 { font-size: 19px; color: var(--accent); }
p { margin: 0 0 14px; color: var(--text); }
ul, ol { margin: 0 0 16px; padding-left: 24px; }
li { margin-bottom: 6px; }
code { background: var(--surface); padding: 2px 6px; border-radius: 4px; font-size: .92em; }
.callout { border-left: 4px solid var(--secondary); background: var(--surface); padding: 14px 18px; border-radius: 8px; margin: 16px 0; }
.callout p { margin: 0 0 6px; }
.callout p:last-child { margin-bottom: 0; }
table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; }
th { background: var(--primary); color: #fff; text-align: left; padding: 10px 12px; }
td { padding: 9px 12px; border-bottom: 1px solid ${palette.muted}33; }
tr:nth-child(even) td { background: var(--surface); }
.page-break { page-break-before: always; }
footer { max-width: 860px; margin: 0 auto; padding: 0 32px 40px; color: var(--muted); font-size: 13px; border-top: 1px solid var(--surface); padding-top: 16px; }
@media print { body { background: #fff; color: #111; } main { padding: 0; } .cover { min-height: 100vh; } h2, h3, h4, p, li, td { color: #111 !important; } }
</style>
</head>
<body>
<header class="cover">
  ${logoDataUri ? `<img src="${logoDataUri}" alt="${escapeXml(brand.name)}"/>` : `<strong>${escapeXml(brand.name)}</strong>`}
  <div>
    <h1>${escapeXml(model.title)}</h1>
    ${model.subtitle ? `<p class="subtitle">${escapeXml(model.subtitle)}</p>` : ""}
  </div>
  <div class="meta">${[model.author, model.date].filter(Boolean).map((item) => escapeXml(item)).join(" · ")}</div>
</header>
<main>
${sectionsHtml}
</main>
<footer>${escapeXml(model.footerText ?? brand.name)}</footer>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// PDF (pdf-lib)
// ---------------------------------------------------------------------------

function toWinAnsi(text: string): string {
  const normalized = String(text ?? "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "•")
    .replace(/\u00A0/g, " ");
  let out = "";
  for (const char of normalized) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 10 || code === 13 || code === 9) out += char;
    else if (code >= 0x20 && code <= 0x7e) out += char;
    else if (code >= 0xa0 && code <= 0xff) out += char;
    else if (code === 0x2022 || code === 0x20ac) out += char;
    else if (code > 0xffff) out += "";
    else out += "?";
  }
  return out;
}

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0.1, g: 0.1, b: 0.1 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function wrapPdfText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = toWinAnsi(text).split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push("");
      continue;
    }
    const words = paragraph.trim().split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = "";
        }
        let rest = word;
        while (rest.length > 0) {
          let cut = rest.length;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        current = "";
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_HEIGHT = 34;

interface PdfContext {
  pdf: PDFDocument;
  page: PDFPage;
  y: number;
  pageNumber: number;
  font: PDFFont;
  bold: PDFFont;
  brand: BrandKit;
  footerText: string | null;
  logo?: PDFImage | null;
}

function addPage(ctx: PdfContext): void {
  drawFooter(ctx);
  ctx.page = ctx.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  ctx.pageNumber += 1;
  ctx.y = PAGE_HEIGHT - MARGIN;
  // Top accent line + running header
  const palette = ctx.brand.palette;
  ctx.page.drawRectangle({
    x: 0,
    y: PAGE_HEIGHT - 12,
    width: PAGE_WIDTH,
    height: 12,
    color: rgb(hexToRgb01(palette.primary).r, hexToRgb01(palette.primary).g, hexToRgb01(palette.primary).b),
  });
  ctx.page.drawText(toWinAnsi(ctx.brand.name), {
    x: MARGIN,
    y: PAGE_HEIGHT - 32,
    size: 9,
    font: ctx.bold,
    color: rgb(0.45, 0.5, 0.58),
  });
  ctx.y = PAGE_HEIGHT - MARGIN - 12;
}

function drawFooter(ctx: PdfContext): void {
  if (!ctx.page) return;
  const palette = ctx.brand.palette;
  ctx.page.drawLine({
    start: { x: MARGIN, y: FOOTER_HEIGHT },
    end: { x: PAGE_WIDTH - MARGIN, y: FOOTER_HEIGHT },
    thickness: 0.7,
    color: rgb(0.8, 0.83, 0.88),
  });
  const footer = ctx.footerText ? `${toWinAnsi(ctx.footerText)}  ·  ` : "";
  ctx.page.drawText(`${footer}${ctx.pageNumber}`, {
    x: MARGIN,
    y: FOOTER_HEIGHT - 14,
    size: 8,
    font: ctx.font,
    color: rgb(0.45, 0.5, 0.58),
  });
}

function ensureSpace(ctx: PdfContext, needed: number): void {
  if (ctx.y - needed < FOOTER_HEIGHT + 16) {
    addPage(ctx);
  }
}

function drawWrappedText(
  ctx: PdfContext,
  text: string,
  options: { font?: PDFFont; size?: number; color?: { r: number; g: number; b: number }; indent?: number; lineHeight?: number },
): void {
  const font = options.font ?? ctx.font;
  const size = options.size ?? 10.5;
  const color = options.color ?? hexToRgb01(ctx.brand.palette.text);
  const lineHeight = options.lineHeight ?? size * 1.42;
  const indent = options.indent ?? 0;
  const maxWidth = CONTENT_WIDTH - indent;
  const lines = wrapPdfText(text, font, size, maxWidth);
  for (const line of lines) {
    if (!line) {
      ctx.y -= lineHeight * 0.6;
      continue;
    }
    ensureSpace(ctx, lineHeight);
    ctx.page.drawText(line, {
      x: MARGIN + indent,
      y: ctx.y - size,
      size,
      font,
      color: rgb(color.r, color.g, color.b),
    });
    ctx.y -= lineHeight;
  }
}

async function embedBrandLogo(pdf: PDFDocument, brand: BrandKit): Promise<PDFImage | null> {
  const logo = brand.logos.find((entry) => entry.role === "primary") ?? brand.logos[0];
  if (!logo) return null;
  try {
    const raw = await readFile(logo.filePath);
    const png = await sharp(raw).resize({ height: 160 }).png().toBuffer();
    return await pdf.embedPng(png);
  } catch {
    try {
      const raw = await readFile(logo.filePath);
      const jpeg = await sharp(raw).resize({ height: 160 }).jpeg({ quality: 90 }).toBuffer();
      return await pdf.embedJpg(jpeg);
    } catch {
      return null;
    }
  }
}

export async function renderPdf(
  model: DocumentModel,
  brand: BrandKit,
  includeCover: boolean,
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(toWinAnsi(model.title));
  pdf.setSubject(toWinAnsi(model.subtitle ?? model.kind));
  pdf.setCreator("SquadIA Creative Engine");
  pdf.setProducer("SquadIA Creative Engine (pdf-lib)");
  if (model.author) pdf.setAuthor(toWinAnsi(model.author));
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedBrandLogo(pdf, brand);
  const palette = brand.palette;
  const dark = hexToRgb01(palette.text);
  const muted = hexToRgb01(palette.muted);
  const primary = hexToRgb01(palette.primary);
  const accent = hexToRgb01(palette.accent);

  const ctx: PdfContext = {
    pdf,
    page: undefined as unknown as PDFPage,
    y: PAGE_HEIGHT - MARGIN,
    pageNumber: 0,
    font,
    bold,
    brand,
    footerText: model.footerText,
    logo,
  };

  if (includeCover) {
    const cover = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    ctx.page = cover;
    ctx.pageNumber = 1;
    const gradientStops = palette.gradient && palette.gradient.length >= 2 ? palette.gradient : [palette.secondary, palette.primary];
    const bandHeight = PAGE_HEIGHT / gradientStops.length;
    gradientStops.forEach((hex, index) => {
      const color = hexToRgb01(hex);
      cover.drawRectangle({
        x: 0,
        y: PAGE_HEIGHT - (index + 1) * bandHeight,
        width: PAGE_WIDTH,
        height: bandHeight,
        color: rgb(color.r, color.g, color.b),
        opacity: 0.92,
      });
    });
    cover.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: rgb(hexToRgb01(palette.background).r, hexToRgb01(palette.background).g, hexToRgb01(palette.background).b), opacity: 0.55 });
    if (ctx.logo) {
      const logoDims = ctx.logo.scaleToFit(180, 64);
      cover.drawImage(ctx.logo, { x: MARGIN, y: PAGE_HEIGHT - MARGIN - logoDims.height, width: logoDims.width, height: logoDims.height });
    } else {
      cover.drawText(toWinAnsi(brand.name), { x: MARGIN, y: PAGE_HEIGHT - MARGIN - 18, size: 16, font: bold, color: rgb(1, 1, 1) });
    }
    const titleLines = wrapPdfText(model.title, bold, 34, CONTENT_WIDTH);
    let titleY = PAGE_HEIGHT * 0.58;
    for (const line of titleLines.slice(0, 6)) {
      cover.drawText(line, { x: MARGIN, y: titleY, size: 34, font: bold, color: rgb(1, 1, 1) });
      titleY -= 40;
    }
    if (model.subtitle) {
      const subLines = wrapPdfText(model.subtitle, font, 15, CONTENT_WIDTH);
      let subY = titleY - 10;
      for (const line of subLines.slice(0, 4)) {
        cover.drawText(line, { x: MARGIN, y: subY, size: 15, font, color: rgb(1, 1, 1), opacity: 0.92 });
        subY -= 21;
      }
    }
    const meta = [model.author, model.date].filter(Boolean).join("  ·  ");
    if (meta) {
      cover.drawText(toWinAnsi(meta), { x: MARGIN, y: FOOTER_HEIGHT + 16, size: 11, font, color: rgb(1, 1, 1), opacity: 0.9 });
    }
    ctx.pageNumber = 1;
    ctx.page = undefined as unknown as PDFPage;
    ctx.y = PAGE_HEIGHT - MARGIN;
    addPage(ctx);
    // addPage draws footer for undefined page? drawFooter guards !ctx.page.
  } else {
    const first = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    ctx.page = first;
    ctx.pageNumber = 1;
    ctx.y = PAGE_HEIGHT - MARGIN - 6;
  }

  // Title block on content pages when no cover
  if (!includeCover) {
    drawWrappedText(ctx, model.title, { font: bold, size: 24, color: dark, lineHeight: 30 });
    if (model.subtitle) {
      ctx.y -= 4;
      drawWrappedText(ctx, model.subtitle, { font, size: 13, color: muted });
    }
    const meta = [model.author, model.date].filter(Boolean).join("  ·  ");
    if (meta) {
      ctx.y -= 2;
      drawWrappedText(ctx, meta, { font, size: 9.5, color: muted });
    }
    ctx.y -= 12;
  }

  for (const section of model.sections) {
    if (section.pageBreakBefore) {
      addPage(ctx);
    }
    if (section.heading) {
      const size = section.level === 1 ? 17 : section.level === 3 ? 12 : 14;
      ctx.y -= 10;
      ensureSpace(ctx, size * 1.6 + 20);
      drawWrappedText(ctx, section.heading, { font: bold, size, color: section.level === 1 ? dark : primary, lineHeight: size * 1.3 });
      ctx.page.drawRectangle({
        x: MARGIN,
        y: ctx.y - 2,
        width: Math.min(CONTENT_WIDTH, 90),
        height: 2,
        color: rgb(primary.r, primary.g, primary.b),
      });
      ctx.y -= 10;
    }
    if (section.callout) {
      const lines = wrapPdfText(section.callout, font, 10.5, CONTENT_WIDTH - 30);
      const boxHeight = lines.length * 15 + 18;
      ensureSpace(ctx, boxHeight + 8);
      const boxTop = ctx.y;
      const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
      ctx.page.drawRectangle({
        x: MARGIN,
        y: boxTop - boxHeight,
        width: CONTENT_WIDTH,
        height: boxHeight,
        color: rgb(clamp01(primary.r * 0.12 + 0.93), clamp01(primary.g * 0.12 + 0.94), clamp01(primary.b * 0.12 + 0.96)),
      });
      ctx.page.drawRectangle({
        x: MARGIN,
        y: boxTop - boxHeight,
        width: 4,
        height: boxHeight,
        color: rgb(primary.r, primary.g, primary.b),
      });
      ctx.y = boxTop - 14;
      for (const line of lines) {
        ctx.page.drawText(line, { x: MARGIN + 16, y: ctx.y - 10, size: 10.5, font, color: rgb(dark.r, dark.g, dark.b) });
        ctx.y -= 15;
      }
      ctx.y = boxTop - boxHeight - 8;
    }
    if (section.body) {
      for (const paragraph of section.body.split(/\n{2,}/)) {
        if (paragraph.trim()) drawWrappedText(ctx, paragraph.trim(), { font, size: 10.5, color: dark });
        ctx.y -= 4;
      }
    }
    for (const bullet of section.bullets ?? []) {
      ensureSpace(ctx, 16);
      ctx.page.drawCircle({ x: MARGIN + 5, y: ctx.y - 8, size: 2, color: rgb(primary.r, primary.g, primary.b) });
      drawWrappedText(ctx, bullet, { font, size: 10.5, color: dark, indent: 16 });
    }
    (section.numbered ?? []).forEach((item, index) => {
      drawWrappedText(ctx, `${index + 1}. ${item}`, { font, size: 10.5, color: dark, indent: 6 });
    });
    if (section.table && section.table.headers.length > 0) {
      const columns = section.table.headers.length;
      const colWidth = CONTENT_WIDTH / columns;
      const padding = 5;
      const fontSize = 9.2;
      const drawRow = (cells: string[], header: boolean) => {
        const wrapped = cells.map((cell) => wrapPdfText(cell, header ? bold : font, fontSize, colWidth - padding * 2));
        const maxLines = Math.max(1, ...wrapped.map((lines) => lines.length));
        const rowHeight = maxLines * (fontSize * 1.3) + padding * 2;
        ensureSpace(ctx, rowHeight + 4);
        const top = ctx.y;
        ctx.page.drawRectangle({
          x: MARGIN,
          y: top - rowHeight,
          width: CONTENT_WIDTH,
          height: rowHeight,
          color: header ? rgb(primary.r, primary.g, primary.b) : rgb(0.97, 0.975, 0.985),
          borderColor: rgb(0.82, 0.85, 0.9),
          borderWidth: 0.5,
        });
        wrapped.forEach((lines, colIndex) => {
          const x = MARGIN + colIndex * colWidth + padding;
          lines.forEach((line, lineIndex) => {
            ctx.page.drawText(line, {
              x,
              y: top - padding - fontSize * 0.95 - lineIndex * fontSize * 1.3,
              size: fontSize,
              font: header ? bold : font,
              color: header ? rgb(1, 1, 1) : rgb(dark.r, dark.g, dark.b),
            });
          });
        });
        for (let col = 1; col < columns; col += 1) {
          ctx.page.drawLine({
            start: { x: MARGIN + col * colWidth, y: top - rowHeight },
            end: { x: MARGIN + col * colWidth, y: top },
            thickness: 0.4,
            color: rgb(0.82, 0.85, 0.9),
          });
        }
        ctx.y = top - rowHeight - 4;
      };
      ctx.y -= 4;
      drawRow(section.table.headers, true);
      for (const row of section.table.rows) {
        drawRow(section.table.headers.map((_h, index) => row[index] ?? ""), false);
      }
      ctx.y -= 6;
    }
    ctx.y -= 4;
  }

  drawFooter(ctx);
  const bytes = await pdf.save();
  return Buffer.from(bytes);
}

// ---------------------------------------------------------------------------
// DOCX (docx)
// ---------------------------------------------------------------------------

function docxColor(hex: string): string {
  return sanitizeDocxColor(hex);
}

export async function renderDocx(model: DocumentModel, brand: BrandKit): Promise<Buffer> {
  const palette = brand.palette;
  const children: Array<Paragraph | Table> = [];
  if (model.subtitle) {
    children.push(new Paragraph({
      children: [new TextRun({ text: model.subtitle, italics: true, size: 28, color: docxColor(palette.muted) })],
      spacing: { after: 200 },
    }));
  }
  const meta = [model.author, model.date].filter(Boolean).join("  ·  ");
  if (meta) {
    children.push(new Paragraph({
      children: [new TextRun({ text: meta, size: 18, color: docxColor(palette.muted) })],
      spacing: { after: 300 },
    }));
  }
  children.push(new Paragraph({ text: "", spacing: { after: 200 } }));

  for (const section of model.sections) {
    if (section.heading) {
      const level = section.level === 1 ? HeadingLevel.HEADING_1 : section.level === 3 ? HeadingLevel.HEADING_3 : HeadingLevel.HEADING_2;
      children.push(new Paragraph({
        text: section.heading,
        heading: level,
        pageBreakBefore: section.pageBreakBefore || undefined,
        spacing: { before: 280, after: 120 },
      }));
    }
    if (section.callout) {
      for (const line of section.callout.split("\n")) {
        children.push(new Paragraph({
          children: [new TextRun({ text: line, bold: true, size: 21, color: docxColor(palette.primary) })],
          shading: { type: ShadingType.CLEAR, color: "auto", fill: "EEF2FA" },
          spacing: { before: 80, after: 80 },
          indent: { left: 240 },
        }));
      }
    }
    if (section.body) {
      for (const paragraph of section.body.split(/\n{2,}/)) {
        if (!paragraph.trim()) continue;
        children.push(new Paragraph({
          children: [new TextRun({ text: paragraph.trim(), size: 22, color: docxColor(palette.text) })],
          spacing: { after: 120, line: 300 },
        }));
      }
    }
    for (const bullet of section.bullets ?? []) {
      children.push(new Paragraph({
        children: [new TextRun({ text: bullet, size: 22, color: docxColor(palette.text) })],
        bullet: { level: 0 },
        spacing: { after: 60 },
      }));
    }
    (section.numbered ?? []).forEach((item, index) => {
      children.push(new Paragraph({
        children: [new TextRun({ text: `${index + 1}. ${item}`, size: 22, color: docxColor(palette.text) })],
        spacing: { after: 60 },
        indent: { left: 360 },
      }));
    });
    if (section.table && section.table.headers.length > 0) {
      const headerRow = new TableRow({
        tableHeader: true,
        children: section.table.headers.map((header) => new TableCell({
          shading: { type: ShadingType.CLEAR, color: "auto", fill: docxColor(palette.primary) },
          children: [new Paragraph({ children: [new TextRun({ text: header, bold: true, color: "FFFFFF", size: 20 })] })],
        })),
      });
      const bodyRows = section.table.rows.map((row) => new TableRow({
        children: section.table!.headers.map((_header, index) => new TableCell({
          children: [new Paragraph({ children: [new TextRun({ text: row[index] ?? "", size: 20, color: docxColor(palette.text) })] })],
        })),
      }));
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          left: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          right: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
          insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
        },
        rows: [headerRow, ...bodyRows],
      }));
      children.push(new Paragraph({ text: "", spacing: { after: 120 } }));
    }
    if (section.pageBreakBefore && !section.heading) {
      children.push(new Paragraph({ children: [new TextRun({ text: "", break: 1 })] }));
    }
    children.push(new Paragraph({ text: "", spacing: { after: 80 } }));
  }

  const doc = new Document({
    creator: "SquadIA Creative Engine",
    title: model.title,
    description: model.subtitle ?? model.kind,
    styles: {
      default: {
        document: {
          run: { font: brand.fonts.body, size: 22, color: docxColor(palette.text) },
          paragraph: { spacing: { line: 300 } },
        },
        heading1: { run: { font: brand.fonts.heading, size: 40, bold: true, color: docxColor(palette.background) } },
        heading2: { run: { font: brand.fonts.heading, size: 30, bold: true, color: docxColor(palette.background) } },
        heading3: { run: { font: brand.fonts.heading, size: 25, bold: true, color: docxColor(palette.background) } },
      },
    },
    sections: [{
      properties: {
        page: {
          margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 },
        },
      },
      children,
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: `${model.footerText ?? brand.name}  ·  `, size: 16, color: docxColor(palette.muted) }),
              new TextRun({ children: [PageNumber.CURRENT], size: 16, color: docxColor(palette.muted) }),
            ],
          })],
        }),
      },
    }],
  });
  const buffer = await Packer.toBuffer(doc);
  return Buffer.from(buffer);
}

export async function renderDocument(
  options: RenderDocumentOptions,
): Promise<{ files: RenderedDocumentFile[]; metadata: Record<string, unknown> }> {
  const { model, brand, formats, includeCover, outputBaseName, workDir } = options;
  if (!model.title || !model.title.trim()) {
    throw new CreativeError("invalid_document", "title é obrigatório");
  }
  if (!Array.isArray(model.sections) || model.sections.length === 0) {
    throw new CreativeError("invalid_document", "sections deve conter ao menos uma seção");
  }
  const base = outputBaseName.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "document";
  const files: RenderedDocumentFile[] = [];
  for (const format of formats) {
    if (!["md", "html", "pdf", "docx"].includes(format)) {
      throw new CreativeError("unsupported_document_format", `Formato de documento não suportado: ${format}. Use md, html, pdf ou docx.`);
    }
    const filename = `${base}.${format}`;
    const filePath = path.join(workDir, filename);
    if (format === "md") {
      await writeFile(filePath, renderMarkdown(model), "utf8");
    } else if (format === "html") {
      await writeFile(filePath, await renderHtml(model, brand, options.logoPath), "utf8");
    } else if (format === "pdf") {
      await writeFile(filePath, await renderPdf(model, brand, includeCover));
    } else {
      await writeFile(filePath, await renderDocx(model, brand));
    }
    const contentType = format === "md" ? "text/markdown"
      : format === "html" ? "text/html"
        : format === "pdf" ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    files.push({ format, filePath, filename, contentType });
  }
  return {
    files,
    metadata: {
      title: model.title,
      kind: model.kind,
      sections: model.sections.length,
      formats,
      includeCover,
    },
  };
}
