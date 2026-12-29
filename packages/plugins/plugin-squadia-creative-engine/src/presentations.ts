import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as PptxModule from "pptxgenjs";

interface PptxLikeSlide {
  background?: { color: string };
  addShape: (...args: unknown[]) => unknown;
  addText: (...args: unknown[]) => unknown;
  addImage: (...args: unknown[]) => unknown;
  addNotes: (...args: unknown[]) => unknown;
}
interface PptxLike {
  layout: string;
  title: string;
  author: string;
  company: string;
  subject: string;
  ShapeType: { rect: string; roundRect: string };
  addSlide: () => PptxLikeSlide;
  write: (options: { outputType: string }) => Promise<unknown>;
}
const PptxCtor = ((PptxModule as unknown as { default?: unknown }).default ?? PptxModule) as new () => PptxLike;
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { CreativeError } from "./errors.js";
import { escapeXml, isLightColor, renderSvgToPng, rgba, wrapTextToWidth } from "./svg.js";
import type { BrandKit } from "./types.js";

export type SlideLayout =
  | "title"
  | "bullets"
  | "image-right"
  | "image-background"
  | "quote"
  | "section"
  | "closing";

export interface PresentationSlideInput {
  title?: string | null;
  subtitle?: string | null;
  bullets?: string[];
  notes?: string | null;
  quote?: string | null;
  author?: string | null;
  imagePath?: string | null;
  layout?: SlideLayout | null;
}

export interface PresentationInput {
  title: string;
  subtitle?: string | null;
  author?: string | null;
  date?: string | null;
  slides: PresentationSlideInput[];
  brand: BrandKit;
  formats: Array<"pptx" | "pdf" | "png">;
  outputBaseName: string;
  workDir: string;
}

export interface PresentationFile {
  format: "pptx" | "pdf" | "png";
  filePath: string;
  filename: string;
  contentType: string;
  slideIndex?: number;
}

export interface PresentationResult {
  files: PresentationFile[];
  slideCount: number;
  metadata: Record<string, unknown>;
}

const SLIDE_W_PX = 1280;
const SLIDE_H_PX = 720;
const PPTX_W_IN = 13.333;
const PPTX_H_IN = 7.5;

function hex(hexColor: string): string {
  return hexColor.replace(/^#/, "").toUpperCase();
}

function pxToInx(px: number): number {
  return Math.round((px / SLIDE_W_PX) * PPTX_W_IN * 100) / 100;
}

function pxToIny(px: number): number {
  return Math.round((px / SLIDE_H_PX) * PPTX_H_IN * 100) / 100;
}

function pxToPt(px: number): number {
  return Math.max(8, Math.round((px / SLIDE_W_PX) * PPTX_W_IN * 72));
}

function indexToLetter(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

async function cropToAspect(source: string, targetW: number, targetH: number, dest: string): Promise<string> {
  await sharp(source)
    .rotate()
    .resize(targetW, targetH, { fit: "cover", position: "attention" })
    .jpeg({ quality: 90 })
    .toFile(dest);
  return dest;
}

interface NormalizedSlide {
  layout: SlideLayout;
  title: string;
  subtitle: string;
  bullets: string[];
  quote: string;
  author: string;
  notes: string;
  imagePath: string | null;
}

function normalizeSlides(input: PresentationInput): NormalizedSlide[] {
  const slides: NormalizedSlide[] = [];
  // Cover slide from deck title.
  slides.push({
    layout: "title",
    title: input.title,
    subtitle: input.subtitle ?? "",
    bullets: [],
    quote: "",
    author: input.author ?? "",
    notes: "",
    imagePath: null,
  });
  input.slides.forEach((slide, index) => {
    const layout = slide.layout ?? (slide.quote ? "quote" : slide.imagePath ? "image-right" : "bullets");
    slides.push({
      layout: index === input.slides.length - 1 && layout === "closing" ? "closing" : layout,
      title: String(slide.title ?? "").trim(),
      subtitle: String(slide.subtitle ?? "").trim(),
      bullets: Array.isArray(slide.bullets) ? slide.bullets.map((b) => String(b).trim()).filter(Boolean) : [],
      quote: String(slide.quote ?? "").trim(),
      author: String(slide.author ?? "").trim(),
      notes: String(slide.notes ?? "").trim(),
      imagePath: slide.imagePath ?? null,
    });
  });
  return slides;
}

function slideSvg(slide: NormalizedSlide, index: number, total: number, brand: BrandKit, imageDataUri: string | null): string {
  const palette = brand.palette;
  const W = SLIDE_W_PX;
  const H = SLIDE_H_PX;
  const margin = 72;
  const contentW = W - margin * 2;
  const titleFont = escapeXml(brand.fonts.heading);
  const bodyFont = escapeXml(brand.fonts.body);
  const gradient = (palette.gradient && palette.gradient.length >= 2 ? palette.gradient : [palette.secondary, palette.primary, palette.accent])
    .map((color, i, arr) => `<stop offset="${Math.round((i / (arr.length - 1)) * 100)}%" stop-color="${escapeXml(color)}"/>`)
    .join("");
  const parts: string[] = [];

  const drawTitle = (text: string, opts: { x: number; y: number; w: number; maxSize: number; minSize?: number; color?: string; align?: "left" | "center"; maxLines?: number }) => {
    let size = opts.maxSize;
    let lines = wrapTextToWidth(text, opts.w, size, { bold: true, maxLines: opts.maxLines ?? 3 });
    const minSize = opts.minSize ?? 22;
    while ((lines.length > (opts.maxLines ?? 3)) && size > minSize) {
      size -= 4;
      lines = wrapTextToWidth(text, opts.w, size, { bold: true, maxLines: opts.maxLines ?? 3 });
    }
    const lineH = Math.round(size * 1.12);
    const x = opts.align === "center" ? opts.x + opts.w / 2 : opts.x;
    return {
      height: lines.length * lineH,
      svg: lines.map((line, i) =>
        `<text x="${x}" y="${opts.y + size + i * lineH}" text-anchor="${opts.align === "center" ? "middle" : "start"}" font-family="${titleFont}, DejaVu Sans, Arial, sans-serif" font-size="${size}" font-weight="700" fill="${escapeXml(opts.color ?? palette.text)}">${escapeXml(line)}</text>`,
      ).join(""),
    };
  };

  const footer = (dark = false) => {
    const color = dark ? palette.background : palette.muted;
    return `<text x="${margin}" y="${H - 32}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="15" fill="${escapeXml(color)}" opacity="0.85">${escapeXml(brand.name)}</text>`
      + `<text x="${W - margin}" y="${H - 32}" text-anchor="end" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="700" fill="${escapeXml(dark ? palette.background : palette.secondary)}">${index + 1} / ${total}</text>`;
  };

  if (slide.layout === "image-background" && imageDataUri) {
    parts.push(`<image href="${imageDataUri}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`);
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${escapeXml(palette.background)}" opacity="0.72"/>`);
  } else {
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${escapeXml(palette.background)}"/>`);
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#grad)" opacity="${slide.layout === "title" || slide.layout === "section" || slide.layout === "closing" ? "0.85" : "0.22"}"/>`);
    parts.push(`<circle cx="${W - 120}" cy="120" r="220" fill="none" stroke="${escapeXml(palette.secondary)}" stroke-width="6" opacity="0.28"/>`);
    parts.push(`<circle cx="90" cy="${H - 80}" r="170" fill="${escapeXml(palette.primary)}" opacity="0.12"/>`);
  }

  if (slide.layout === "title" || slide.layout === "section") {
    parts.push(`<rect x="${margin}" y="${margin + 40}" width="84" height="8" rx="4" fill="url(#grad)"/>`);
    const titleText = slide.title || brand.name;
    const centered = slide.layout === "title";
    const maxW = centered ? contentW * 0.86 : contentW * 0.8;
    const tx = centered ? margin + (contentW - maxW) / 2 : margin;
    const titleSize = titleText.length <= 42 ? 64 : 52;
    const block = drawTitle(titleText, { x: tx, y: H * 0.27, w: maxW, maxSize: titleSize, align: centered ? "center" : "left", maxLines: 3 });
    let y = H * 0.27 + block.height + 28;
    parts.push(block.svg);
    if (slide.subtitle) {
      const subLines = wrapTextToWidth(slide.subtitle, maxW * 0.9, 26, { maxLines: 3 });
      parts.push(subLines.map((line, i) =>
        `<text x="${centered ? W / 2 : margin}" y="${y + 26 + i * 36}" text-anchor="${centered ? "middle" : "start"}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="26" fill="${escapeXml(palette.muted)}">${escapeXml(line)}</text>`,
      ).join(""));
      y += subLines.length * 36;
    }
    if (slide.author) {
      parts.push(`<text x="${centered ? W / 2 : margin}" y="${Math.max(y + 34, H - 96)}" text-anchor="${centered ? "middle" : "start"}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="19" fill="${escapeXml(palette.secondary)}">${escapeXml(slide.author)}</text>`);
    }
    parts.push(footer(false));
  } else if (slide.layout === "quote") {
    parts.push(`<text x="${margin}" y="188" font-family="${titleFont}, DejaVu Sans, serif" font-size="150" fill="${escapeXml(palette.secondary)}" opacity="0.7">“</text>`);
    const quoteLines = wrapTextToWidth(slide.quote || slide.title, contentW * 0.8, 44, { bold: true, maxLines: 4 });
    const startY = 240;
    parts.push(quoteLines.map((line, i) =>
      `<text x="${W / 2}" y="${startY + i * 56}" text-anchor="middle" font-family="${titleFont}, DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="700" fill="${escapeXml(palette.text)}">${escapeXml(line)}</text>`,
    ).join(""));
    if (slide.author) {
      parts.push(`<text x="${W / 2}" y="${startY + quoteLines.length * 56 + 48}" text-anchor="middle" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="24" fill="${escapeXml(palette.secondary)}">— ${escapeXml(slide.author)}</text>`);
    }
    parts.push(footer(false));
  } else {
    const hasImage = slide.layout === "image-right" && imageDataUri;
    const textW = hasImage ? contentW * 0.52 : contentW * 0.9;
    parts.push(`<rect x="${margin}" y="${margin + 16}" width="56" height="6" rx="3" fill="${escapeXml(palette.secondary)}"/>`);
    const block = drawTitle(slide.title || " ", { x: margin, y: margin + 36, w: textW, maxSize: 44, maxLines: 2 });
    parts.push(block.svg);
    let y = margin + 36 + block.height + 18;
    if (slide.subtitle) {
      const subLines = wrapTextToWidth(slide.subtitle, textW, 22, { maxLines: 2 });
      parts.push(subLines.map((line, i) =>
        `<text x="${margin}" y="${y + 22 + i * 30}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="22" fill="${escapeXml(palette.muted)}">${escapeXml(line)}</text>`,
      ).join(""));
      y += subLines.length * 30 + 16;
    }
    const bulletSize = 24;
    const bulletLines: string[] = [];
    for (const bullet of slide.bullets.slice(0, 8)) {
      const wrapped = wrapTextToWidth(bullet, textW - 32, bulletSize, { maxLines: 3 });
      wrapped.forEach((line, i) => bulletLines.push(i === 0 ? `• ${line}` : `  ${line}`));
    }
    const maxBulletLines = Math.floor((H - margin - y - 70) / (bulletSize * 1.45));
    bulletLines.slice(0, Math.max(1, maxBulletLines)).forEach((line, i) => {
      parts.push(`<text x="${margin + 4}" y="${y + bulletSize + i * Math.round(bulletSize * 1.45)}" font-family="${bodyFont}, DejaVu Sans, Arial, sans-serif" font-size="${bulletSize}" fill="${escapeXml(palette.text)}">${escapeXml(line)}</text>`);
    });
    if (hasImage) {
      const imgX = margin + contentW * 0.58;
      const imgW = contentW * 0.42;
      const imgH = H - margin * 2 - 20;
      parts.push(`<rect x="${imgX}" y="${margin}" width="${imgW + 16}" height="${imgH + 16}" rx="20" fill="${escapeXml(palette.surface)}" stroke="${rgba(palette.secondary, 0.4)}" stroke-width="2"/>`);
      parts.push(`<image href="${imageDataUri}" x="${imgX + 16}" y="${margin + 16}" width="${imgW}" height="${imgH}" preserveAspectRatio="xMidYMid slice"/>`);
    }
    parts.push(footer(false));
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">${gradient}</linearGradient></defs>
  ${parts.join("\n  ")}
</svg>`;
}

async function prepareSlideImages(slides: NormalizedSlide[], workDir: string): Promise<Map<number, string>> {
  const prepared = new Map<number, string>();
  for (let index = 0; index < slides.length; index += 1) {
    const slide = slides[index]!;
    if (!slide.imagePath) continue;
    let dataUri: string;
    try {
      const cropPath = path.join(workDir, `slide-${index + 1}-image.jpg`);
      const targetW = slide.layout === "image-background" ? 1280 : 720;
      const targetH = slide.layout === "image-background" ? 720 : 900;
      await cropToAspect(slide.imagePath, targetW, targetH, cropPath);
      const bytes = await import("node:fs/promises").then((fs) => fs.readFile(cropPath));
      dataUri = `data:image/jpeg;base64,${bytes.toString("base64")}`;
      prepared.set(index, dataUri);
    } catch (err) {
      throw new CreativeError(
        "invalid_slide_image",
        `Imagem do slide ${index + 1} inválida: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return prepared;
}

async function renderPreviewPng(
  slides: NormalizedSlide[],
  imageDataUris: Map<number, string>,
  brand: BrandKit,
  workDir: string,
  formats: Set<"pptx" | "pdf" | "png">,
): Promise<{ pdfPath: string | null; pngs: Array<{ index: number; filePath: string }> }> {
  const pngBuffers: Array<{ index: number; buffer: Buffer; width: number; height: number }> = [];
  for (let index = 0; index < slides.length; index += 1) {
    if (formats.has("pdf") || formats.has("png")) {
      const svg = slideSvg(slides[index]!, index, slides.length, brand, imageDataUris.get(index) ?? null);
      const png = renderSvgToPng(svg, { width: SLIDE_W_PX, height: SLIDE_H_PX, fontFamily: brand.fonts.body });
      pngBuffers.push({ index, buffer: png, width: SLIDE_W_PX, height: SLIDE_H_PX });
    }
  }
  const pngs: Array<{ index: number; filePath: string }> = [];
  if (formats.has("png")) {
    for (const entry of pngBuffers) {
      const filePath = path.join(workDir, `slide-${String(entry.index + 1).padStart(2, "0")}.png`);
      await writeFile(filePath, entry.buffer);
      pngs.push({ index: entry.index, filePath });
    }
  }
  let pdfPath: string | null = null;
  if (formats.has("pdf")) {
    const pdf = await PDFDocument.create();
    pdf.setTitle(slides[0]?.title ?? "Apresentação");
    pdf.setProducer("SquadIA Creative Engine");
    for (const entry of pngBuffers) {
      const jpeg = await sharp(entry.buffer).jpeg({ quality: 88 }).toBuffer();
      const image = await pdf.embedJpg(jpeg);
      const pageW = 960;
      const pageH = 540;
      const page = pdf.addPage([pageW, pageH]);
      page.drawImage(image, { x: 0, y: 0, width: pageW, height: pageH });
    }
    pdfPath = path.join(workDir, "presentation.pdf");
    await writeFile(pdfPath, await pdf.save());
  }
  return { pdfPath, pngs };
}

async function renderPptx(
  slides: NormalizedSlide[],
  imageDataUris: Map<number, string>,
  brand: BrandKit,
  input: PresentationInput,
): Promise<Buffer> {
  const palette = brand.palette;
  const pptx = new PptxCtor();
  pptx.layout = "LAYOUT_16x9";
  pptx.title = input.title;
  pptx.author = input.author ?? brand.name;
  pptx.company = brand.name;
  pptx.subject = input.subtitle ?? "";
  const bg = hex(palette.background);
  const surface = hex(palette.surface);
  const primary = hex(palette.primary);
  const secondary = hex(palette.secondary);
  const accent = hex(palette.accent);
  const text = hex(palette.text);
  const muted = hex(palette.muted);
  const headingFace = brand.fonts.heading;
  const bodyFace = brand.fonts.body;
  const gradientStops = palette.gradient && palette.gradient.length >= 2 ? palette.gradient : [palette.secondary, palette.primary];

  const addDecor = (slide: PptxLikeSlide) => {
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: PPTX_W_IN, h: PPTX_H_IN, fill: { color: bg } });
    const band = PPTX_H_IN / gradientStops.length;
    gradientStops.forEach((color, index) => {
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: index * band,
        w: PPTX_W_IN,
        h: band,
        fill: { color: hex(color), transparency: 18 },
      });
    });
  };
  const addFooter = (slide: PptxLikeSlide, index: number) => {
    slide.addText(brand.name, {
      x: pxToInx(72), y: pxToIny(676), w: 3.2, h: 0.3,
      fontFace: bodyFace, fontSize: 10, color: muted,
    });
    slide.addText(`${index + 1} / ${slides.length}`, {
      x: PPTX_W_IN - 1.6, y: pxToIny(676), w: 1.0, h: 0.3,
      fontFace: bodyFace, fontSize: 10, bold: true, color: secondary, align: "right",
    });
  };

  slides.forEach((slideData, index) => {
    const slide = pptx.addSlide();
    const imageData = imageDataUris.get(index);

    if (slideData.layout === "title" || slideData.layout === "section") {
      addDecor(slide);
      slide.addShape(pptx.ShapeType.rect, { x: pxToInx(72), y: pxToIny(112), w: 0.9, h: 0.09, fill: { color: secondary } });
      slide.addText(slideData.title || brand.name, {
        x: pxToInx(72), y: pxToIny(200), w: PPTX_W_IN - 1.2, h: 2.1,
        fontFace: headingFace, fontSize: slideData.title.length <= 42 ? 42 : 34, bold: true, color: text,
        align: "center", valign: "middle",
      });
      if (slideData.subtitle) {
        slide.addText(slideData.subtitle, {
          x: pxToInx(150), y: pxToIny(430), w: PPTX_W_IN - 2.5, h: 0.9,
          fontFace: bodyFace, fontSize: 18, color: muted, align: "center", valign: "top",
        });
      }
      if (slideData.author) {
        slide.addText(slideData.author, {
          x: pxToInx(72), y: pxToIny(600), w: PPTX_W_IN - 1.2, h: 0.4,
          fontFace: bodyFace, fontSize: 13, color: secondary, align: "center",
        });
      }
      addFooter(slide, index);
    } else if (slideData.layout === "quote") {
      addDecor(slide);
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: PPTX_W_IN, h: PPTX_H_IN, fill: { color: bg, transparency: 15 } });
      slide.addText(slideData.quote || slideData.title, {
        x: pxToInx(130), y: pxToIny(180), w: PPTX_W_IN - 2.4, h: 2.4,
        fontFace: headingFace, fontSize: 30, bold: true, color: text, align: "center", valign: "middle",
      });
      if (slideData.author) {
        slide.addText(`— ${slideData.author}`, {
          x: pxToInx(130), y: pxToIny(470), w: PPTX_W_IN - 2.4, h: 0.5,
          fontFace: bodyFace, fontSize: 16, color: secondary, align: "center",
        });
      }
      addFooter(slide, index);
    } else {
      slide.background = { color: bg };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: PPTX_W_IN, h: PPTX_H_IN, fill: { color: surface, transparency: 55 } });
      slide.addShape(pptx.ShapeType.rect, { x: pxToInx(72), y: pxToIny(82), w: 0.6, h: 0.07, fill: { color: secondary } });
      const hasImage = slideData.layout === "image-right" && imageData;
      const textWidth = hasImage ? PPTX_W_IN * 0.5 : PPTX_W_IN - 1.4;
      const titleText = slideData.title || " ";
      slide.addText(titleText, {
        x: pxToInx(72), y: pxToIny(108), w: textWidth, h: 1.0,
        fontFace: headingFace, fontSize: 28, bold: true, color: text, valign: "top",
      });
      let nextY = 1.75;
      if (slideData.subtitle) {
        slide.addText(slideData.subtitle, {
          x: pxToInx(72), y: pxToIny(nextY * 96), w: textWidth, h: 0.5,
          fontFace: bodyFace, fontSize: 15, color: muted,
        });
        nextY += 0.55;
      }
      if (slideData.bullets.length > 0) {
        slide.addText(
          slideData.bullets.slice(0, 8).map((bullet) => ({
            text: bullet,
            options: { bullet: true, breakLine: true },
          })),
          {
            x: pxToInx(76), y: pxToIny(nextY * 96), w: textWidth, h: Math.max(1.2, PPTX_H_IN - nextY - 1.1),
            fontFace: bodyFace, fontSize: slideData.bullets.join(" ").length > 400 ? 13 : 15, color: text,
            valign: "top", paraSpaceAfter: 6,
          },
        );
      }
      if (hasImage) {
        const imgW = pxToInx(SLIDE_W_PX * 0.38);
        const imgH = pxToIny(SLIDE_H_PX - 180);
        slide.addShape(pptx.ShapeType.roundRect, {
          x: PPTX_W_IN - imgW - 0.45, y: pxToIny(80), w: imgW + 0.16, h: imgH + 0.16,
          fill: { color: surface }, line: { color: secondary, width: 1, transparency: 55 }, rectRadius: 0.08,
        });
        slide.addImage({ data: imageData!, x: PPTX_W_IN - imgW - 0.37, y: pxToIny(88), w: imgW, h: imgH });
      }
      addFooter(slide, index);
    }
    if (slideData.notes) slide.addNotes(slideData.notes);
  });

  const output = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.isBuffer(output) ? output : Buffer.from(output as ArrayBuffer);
}

export async function createPresentation(input: PresentationInput): Promise<PresentationResult> {
  if (!input.title || !input.title.trim()) throw new CreativeError("invalid_presentation", "title é obrigatório");
  if (!Array.isArray(input.slides) || input.slides.length === 0) {
    throw new CreativeError("invalid_presentation", "slides deve conter ao menos um slide");
  }
  if (input.slides.length > 80) throw new CreativeError("invalid_presentation", "Máximo de 80 slides por apresentação");
  const formats = new Set(input.formats);
  if (formats.size === 0) throw new CreativeError("invalid_presentation", "Informe ao menos um formato: pptx, pdf ou png");
  for (const format of formats) {
    if (!["pptx", "pdf", "png"].includes(format)) {
      throw new CreativeError("unsupported_presentation_format", `Formato não suportado: ${format}. Use pptx, pdf ou png.`);
    }
  }
  await mkdir(input.workDir, { recursive: true });
  const slides = normalizeSlides(input);
  const imageDataUris = await prepareSlideImages(slides, input.workDir);
  const base = input.outputBaseName.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "presentation";
  const files: PresentationFile[] = [];

  if (formats.has("pptx")) {
    const filename = `${base}.pptx`;
    const filePath = path.join(input.workDir, filename);
    await writeFile(filePath, await renderPptx(slides, imageDataUris, input.brand, input));
    files.push({
      format: "pptx",
      filePath,
      filename,
      contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });
  }
  if (formats.has("pdf") || formats.has("png")) {
    const preview = await renderPreviewPng(slides, imageDataUris, input.brand, input.workDir, formats);
    if (preview.pdfPath && formats.has("pdf")) {
      files.push({ format: "pdf", filePath: preview.pdfPath, filename: "presentation.pdf", contentType: "application/pdf" });
    }
    if (formats.has("png")) {
      for (const png of preview.pngs) {
        files.push({
          format: "png",
          filePath: png.filePath,
          filename: path.basename(png.filePath),
          contentType: "image/png",
          slideIndex: png.index,
        });
      }
    }
  }
  return {
    files,
    slideCount: slides.length,
    metadata: {
      title: input.title,
      slideCount: slides.length,
      formats: [...formats],
    },
  };
}
