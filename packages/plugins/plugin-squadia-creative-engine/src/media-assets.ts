import sharp from "sharp";
import type { ArtDirectionPlan } from "./art-direction.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { normalizeHexColor } from "./svg.js";
import type { JsonObject } from "./types.js";

export interface AssetPromptOptions {
  purpose?: string;
  subject?: string;
  product?: string;
  offer?: string;
  audience?: string;
  channel?: string;
  tone?: string;
  paletteHexes?: string[];
  preserveProduct?: boolean;
  aspect?: string;
  styleOverrides?: string[];
  extraNegative?: string[];
}

export interface BuiltAssetPrompt {
  prompt: string;
  negativePrompt: string;
}

/**
 * Separates asset generation from final composition: prompts describe a single
 * photographic/illustrative asset following the art direction, never the whole
 * ad layout (text/logo/CTA are composed afterwards by the Scene Graph Engine).
 */
export function buildAssetPrompt(plan: ArtDirectionPlan | null | undefined, options: AssetPromptOptions = {}): BuiltAssetPrompt {
  const purpose = options.purpose ?? "hero";
  const subject = options.subject ?? plan?.imagery.assetPrompts[0]?.prompt?.split(". ")[0] ?? options.product ?? options.offer ?? plan?.brief.product ?? "produto ou cena do negócio";
  const palette = options.paletteHexes ?? (plan ? [plan.color.palette.primary, plan.color.palette.secondary, plan.color.palette.accent, plan.color.palette.background] : []);
  const lines: string[] = [];
  lines.push(`${purpose === "hero" ? "Fotografia publicitária principal" : purpose === "background" ? "Fundo fotográfico" : "Elemento visual de apoio"}: ${subject}.`);
  if (options.product) lines.push(`Produto/serviço em foco: ${options.product}.`);
  if (options.offer) lines.push(`Oferta (apenas contexto visual, sem texto na imagem): ${options.offer}.`);
  if (options.audience) lines.push(`Público: ${options.audience}.`);
  if (options.channel) lines.push(`Canal: ${options.channel}; proporção ${options.aspect ?? plan?.brief.format ?? "1:1"}.`);
  if (plan) {
    lines.push(`Direção de arte (${plan.segmentLabel} — ${plan.conceptName}): ${plan.visualLanguage.style}`);
    lines.push(`Fotografia: ${plan.photography.subject}; iluminação ${plan.photography.lighting}; enquadramento ${plan.photography.framing}; lente ${plan.photography.lens}; ${plan.photography.colorTreatment}.`);
    lines.push(`Linguagem visual: ${plan.visualLanguage.keywords.join(", ")}.`);
    if (palette.length > 0) lines.push(`Paleta de referência: ${palette.join(", ")}.`);
  }
  if (options.tone) lines.push(`Tom: ${options.tone}.`);
  if (options.styleOverrides?.length) lines.push(`Ajustes: ${options.styleOverrides.join("; ")}.`);
  if (options.preserveProduct || plan?.imagery.productPhotoGuidance) {
    lines.push(`Preservação do produto: ${plan?.imagery.productPhotoGuidance ?? "manter forma, cor, rótulo e proporção exatos do produto de referência"}.`);
  }
  lines.push("Fotografia publicitária autêntica e sofisticada, textura realista, composição intencional, sem aparência de banco de imagens genérico ou de imagem gerada por IA.");
  lines.push("NÃO incluir texto, letras, tipografia, logotipos, marcas d'água, molduras de interface ou elementos de layout: a composição final é feita separadamente no editor de cenas.");
  const negative = [
    "texto", "letras", "tipografia", "logotipo", "marca d'água", "assinatura", "UI", "moldura", "poster layout",
    "gradiente neon", "círculos decorativos genéricos", "aparência plástica", "pele plastificada", "anatomia deformada",
    "mãos com dedos extras", "low resolution", "oversaturated", "blurry", "stock photo genérico",
    ...(plan?.avoidPatterns ?? []),
    ...(options.extraNegative ?? []),
  ];
  return {
    prompt: lines.join(" ").replace(/\s+/g, " ").trim(),
    negativePrompt: [...new Set(negative)].join(", "),
  };
}

// ---------------------------------------------------------------------------
// Local deterministic asset editing (Sharp)
// ---------------------------------------------------------------------------

export interface LocalEditResult {
  buffer: Buffer;
  format: string;
  contentType: string;
  width: number;
  height: number;
  method: "local-deterministic";
  metadata: JsonObject;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, value));
}

function colorDistanceRgb(a: [number, number, number], b: [number, number, number]): number {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

export async function imageDimensions(buffer: Buffer): Promise<{ width: number; height: number; format: string | null }> {
  const meta = await sharp(buffer).metadata().catch(() => {
    throw new CreativeError("invalid_image", "Arquivo não é uma imagem válida");
  });
  if (!meta.width || !meta.height) throw new CreativeError("invalid_image", "Imagem sem dimensões válidas");
  return { width: meta.width, height: meta.height, format: meta.format ?? null };
}

/**
 * Removes a uniform/near-uniform background connected to the image borders
 * (flood fill with tolerance). Works best for product photos shot on seamless
 * backdrops; for complex scenes the agent should use a provider edit.
 */
export async function removeUniformBackground(buffer: Buffer, options: { tolerance?: number; feather?: number } = {}): Promise<LocalEditResult> {
  const tolerance = Math.max(4, Math.min(120, options.tolerance ?? 34));
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const pixels = new Uint8Array(data);
  const channels = info.channels;
  if (channels !== 4) throw new CreativeError("invalid_image", "Formato RGBA esperado para remoção de fundo");
  // Estimate backdrop from border pixels (median-ish average of four corners + edges).
  const samples: Array<[number, number, number]> = [];
  const addSample = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    samples.push([pixels[idx]!, pixels[idx + 1]!, pixels[idx + 2]!]);
  };
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 16))) { addSample(x, 0); addSample(x, height - 1); }
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 16))) { addSample(0, y); addSample(width - 1, y); }
  const cornerSamples = [samples[0]!, samples[Math.floor(samples.length / 4)]!, samples[Math.floor(samples.length / 2)]!, samples[samples.length - 1]!];
  // Use dominant border color: the sample with the lowest variance to its neighbors.
  let background: [number, number, number] = cornerSamples[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const sample of cornerSamples) {
    const score = samples.slice(0, 24).reduce((sum, other) => sum + colorDistanceRgb(sample, other), 0);
    if (score < bestScore) {
      bestScore = score;
      background = sample;
    }
  }
  const visited = new Uint8Array(width * height);
  const queue: number[] = [];
  const enqueue = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const pos = y * width + x;
    if (visited[pos]) return;
    const idx = pos * 4;
    const rgb: [number, number, number] = [pixels[idx]!, pixels[idx + 1]!, pixels[idx + 2]!];
    if (colorDistanceRgb(rgb, background) > tolerance) return;
    visited[pos] = 1;
    queue.push(pos);
  };
  for (let x = 0; x < width; x += 1) { enqueue(x, 0); enqueue(x, height - 1); }
  for (let y = 0; y < height; y += 1) { enqueue(0, y); enqueue(width - 1, y); }
  let removed = 0;
  for (let head = 0; head < queue.length; head += 1) {
    const pos = queue[head]!;
    const x = pos % width;
    const y = Math.floor(pos / width);
    const idx = pos * 4;
    pixels[idx + 3] = 0;
    removed += 1;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }
  if (removed === 0 || removed >= width * height) {
    throw new CreativeError("background_not_uniform", "Fundo não é uniforme o suficiente para remoção local; use um provedor de imagem com máscara (remove-background/inpaint).", { removed, total: width * height });
  }
  const feather = Math.max(0, Math.min(20, Math.round(options.feather ?? 0)));
  const output = await sharp(Buffer.from(pixels), { raw: { width, height, channels: 4 } }).png().toBuffer();
  const metadata = await sharp(output).metadata();
  return {
    buffer: output,
    format: "png",
    contentType: "image/png",
    width: metadata.width ?? width,
    height: metadata.height ?? height,
    method: "local-deterministic",
    metadata: { operation: "remove-background", method: "flood-fill-uniform", tolerance, backgroundRgb: background, removedPixels: removed, totalPixels: width * height, removedRatio: Math.round(removed / (width * height) * 1000) / 1000 },
  };
}

export interface ReplaceBackgroundOptions {
  mode: "solid" | "gradient" | "image";
  color?: string;
  colors?: string[];
  backgroundImage?: Buffer;
  tolerance?: number;
  fit?: "cover" | "contain";
}

export async function replaceBackground(buffer: Buffer, options: ReplaceBackgroundOptions): Promise<LocalEditResult> {
  const { width, height } = await imageDimensions(buffer);
  let cutout: Buffer | null = null;
  try {
    cutout = (await removeUniformBackground(buffer, { tolerance: options.tolerance ?? 34 })).buffer;
  } catch (err) {
    // If the image already has transparency, reuse it; otherwise escalate.
    const meta = await sharp(buffer).metadata();
    if (meta.hasAlpha) cutout = await sharp(buffer).ensureAlpha().png().toBuffer();
    else throw err;
  }
  let background: Buffer;
  if (options.mode === "image" && options.backgroundImage) {
    background = await sharp(options.backgroundImage)
      .resize(width, height, { fit: options.fit === "contain" ? "contain" : "cover", background: { r: 0, g: 0, b: 0, alpha: 1 } })
      .png()
      .toBuffer();
  } else if (options.mode === "gradient") {
    const colors = (options.colors && options.colors.length >= 2 ? options.colors : ["#111111", "#333333"]).map((color) => normalizeHexColor(color) ?? "#111111");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${colors.map((color, index) => `<stop offset="${Math.round(index / (colors.length - 1) * 100)}%" stop-color="${color}"/>`).join("")}</linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    const { renderSvgToPng } = await import("./svg.js");
    background = renderSvgToPng(svg, { width, height });
  } else {
    const color = normalizeHexColor(options.color) ?? "#FFFFFF";
    background = await sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();
  }
  const composited = await sharp(background).composite([{ input: cutout }]).png().toBuffer();
  const meta = await sharp(composited).metadata();
  return {
    buffer: composited,
    format: "png",
    contentType: "image/png",
    width: meta.width ?? width,
    height: meta.height ?? height,
    method: "local-deterministic",
    metadata: { operation: "replace-background", mode: options.mode, method: "flood-fill-uniform + sharp composite" },
  };
}

export async function upscaleImageLocal(buffer: Buffer, options: { factor?: number; width?: number; height?: number; sharpen?: boolean } = {}): Promise<LocalEditResult> {
  const source = await imageDimensions(buffer);
  const factor = Math.max(1.05, Math.min(4, options.factor ?? 2));
  const targetW = Math.max(1, Math.min(8192, Math.round(options.width ?? source.width * factor)));
  const targetH = Math.max(1, Math.min(8192, Math.round(options.height ?? source.height * (targetW / source.width))));
  let pipeline = sharp(buffer).resize({ width: targetW, height: targetH, fit: "fill", kernel: "lanczos3" });
  if (options.sharpen !== false) pipeline = pipeline.sharpen({ sigma: 0.8 });
  const output = await pipeline.png().toBuffer();
  const meta = await sharp(output).metadata();
  return {
    buffer: output,
    format: "png",
    contentType: "image/png",
    width: meta.width ?? targetW,
    height: meta.height ?? targetH,
    method: "local-deterministic",
    metadata: { operation: "upscale", method: "lanczos3 + unsharp", scale: Math.round(targetW / source.width * 100) / 100, generative: false, note: "Upscale local clássico (não generativo). Para ampliação generativa use provedor com suporte a upscale." },
  };
}

export async function extendCanvasLocal(
  buffer: Buffer,
  options: { top?: number; right?: number; bottom?: number; left?: number; background?: string; blurFill?: boolean },
): Promise<LocalEditResult> {
  const source = await imageDimensions(buffer);
  const left = Math.max(0, Math.round(options.left ?? 0));
  const right = Math.max(0, Math.round(options.right ?? 0));
  const top = Math.max(0, Math.round(options.top ?? 0));
  const bottom = Math.max(0, Math.round(options.bottom ?? 0));
  if (left + right + top + bottom <= 0) throw new CreativeError("invalid_outpaint", "Informe ao menos uma margem (top/right/bottom/left) para estender a imagem");
  const targetW = Math.min(8192, source.width + left + right);
  const targetH = Math.min(8192, source.height + top + bottom);
  if (targetW > 8192 || targetH > 8192) throw new CreativeError("invalid_outpaint", "Imagem estendida excede 8192px");
  let base: Buffer;
  if (options.blurFill) {
    const blurred = await sharp(buffer).resize(targetW, targetH, { fit: "cover" }).blur(28).modulate({ brightness: 0.86 }).png().toBuffer();
    base = blurred;
  } else {
    const background = normalizeHexColor(options.background) ?? "#111111";
    base = await sharp({ create: { width: targetW, height: targetH, channels: 4, background } }).png().toBuffer();
  }
  const output = await sharp(base).composite([{ input: buffer, left, top }]).png().toBuffer();
  const meta = await sharp(output).metadata();
  return {
    buffer: output,
    format: "png",
    contentType: "image/png",
    width: meta.width ?? targetW,
    height: meta.height ?? targetH,
    method: "local-deterministic",
    metadata: { operation: "outpaint", method: options.blurFill ? "blurred-edge-fill" : "solid-fill", extended: { left, right, top, bottom }, generative: false },
  };
}

export async function encodeLocalImage(buffer: Buffer, format: "png" | "jpeg" | "webp", quality = 90): Promise<LocalEditResult> {
  const pipeline = sharp(buffer);
  const output = format === "jpeg"
    ? await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer()
    : format === "webp"
      ? await pipeline.webp({ quality }).toBuffer()
      : await pipeline.png().toBuffer();
  const meta = await sharp(output).metadata();
  return {
    buffer: output,
    format,
    contentType: format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png",
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    method: "local-deterministic",
    metadata: { format, quality },
  };
}

export interface ProceduralAssetOptions {
  plan: ArtDirectionPlan;
  purpose?: "background" | "pattern" | "texture" | "hero";
  width?: number;
  height?: number;
  seed?: string | number;
}

/**
 * Local procedural asset: editorial backgrounds/patterns derived from the art
 * direction palette and geometry, with no text/logos. Useful when no image
 * provider is configured or as a reliable backdrop behind composed content.
 */
export async function createProceduralAsset(options: ProceduralAssetOptions): Promise<{ buffer: Buffer; svg: string; metadata: JsonObject }> {
  const { renderSvgToPng, escapeXml } = await import("./svg.js");
  const { createHash } = await import("node:crypto");
  const plan = options.plan;
  const width = Math.max(64, Math.min(4096, Math.round(options.width ?? 1080)));
  const height = Math.max(64, Math.min(4096, Math.round(options.height ?? 1080)));
  const palette = plan.color.palette;
  const seed = createHash("sha256").update(String(options.seed ?? `${plan.seed}|${options.purpose ?? "background"}`)).digest().readUInt32BE(0);
  const rand = () => {
    let state = seed || 1;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0xffffffff;
    };
  };
  const next = rand();
  const w = width;
  const h = height;
  const min = Math.min(w, h);
  const mode = plan.color.mode;
  const dark = mode === "dark";
  const parts: string[] = [];
  const bg = palette.background;
  parts.push(`<rect width="${w}" height="${h}" fill="${escapeXml(bg)}"/>`);
  const geometry = plan.segment;
  const accent = palette.accent;
  const secondary = palette.secondary;
  const primary = palette.primary;
  const surface = palette.surface;
  // Segment-specific procedural geometry (no generic circles unless the brand/segment calls for organic forms).
  if (geometry === "tech" || geometry === "finance" || geometry === "industry") {
    const step = Math.round(min / 12);
    for (let x = step; x < w; x += step) parts.push(`<rect x="${x}" y="0" width="1" height="${h}" fill="${escapeXml(dark ? palette.muted : palette.primary)}" opacity="0.14"/>`);
    for (let y = step; y < h; y += step) parts.push(`<rect x="0" y="${y}" width="${w}" height="1" fill="${escapeXml(dark ? palette.muted : palette.primary)}" opacity="0.12"/>`);
    const blockW = Math.round(w * (0.28 + next() * 0.2));
    const blockH = Math.round(h * (0.12 + next() * 0.18));
    parts.push(`<rect x="${w - blockW - Math.round(min * 0.06)}" y="${Math.round(min * 0.08)}" width="${blockW}" height="${blockH}" fill="${escapeXml(surface)}"/>`);
    parts.push(`<rect x="${w - blockW - Math.round(min * 0.06)}" y="${Math.round(min * 0.08) + blockH}" width="${Math.round(blockW * 0.38)}" height="${Math.max(4, Math.round(min * 0.012))}" fill="${escapeXml(accent)}"/>`);
    parts.push(`<rect x="${Math.round(min * 0.06)}" y="${h - Math.round(min * 0.1)}" width="${Math.round(w * 0.3)}" height="${Math.max(3, Math.round(min * 0.008))}" fill="${escapeXml(primary)}" opacity="0.85"/>`);
  } else if (geometry === "food" || geometry === "fitness" || geometry === "services") {
    const bandHeight = Math.round(h * (0.2 + next() * 0.12));
    const angle = geometry === "fitness" ? -7 : -5;
    parts.push(`<g transform="translate(${Math.round(w * 0.5)} ${Math.round(h * 0.6)}) rotate(${angle})"><rect x="${-Math.round(w * 0.7)}" y="${-Math.round(bandHeight / 2)}" width="${Math.round(w * 1.4)}" height="${bandHeight}" fill="${escapeXml(geometry === "food" ? primary : accent)}"/></g>`);
    parts.push(`<rect x="0" y="${Math.round(h * 0.08)}" width="${Math.round(w * 0.22)}" height="${Math.max(5, Math.round(min * 0.014))}" fill="${escapeXml(accent)}"/>`);
    if (geometry === "services") {
      parts.push(`<rect x="${Math.round(w * 0.68)}" y="${Math.round(h * 0.1)}" width="${Math.round(w * 0.22)}" height="${Math.round(h * 0.28)}" fill="none" stroke="${escapeXml(primary)}" stroke-width="2" opacity="0.5"/>`);
    }
  } else if (geometry === "health" || geometry === "beauty" || geometry === "legal" || geometry === "realestate" || geometry === "tourism") {
    const panelW = Math.round(w * (0.36 + next() * 0.12));
    parts.push(`<path d="M ${w - panelW} ${h} L ${w - panelW} ${Math.round(h * 0.28)} A ${Math.round(panelW / 2)} ${Math.round(h * 0.28)} 0 0 1 ${w} ${Math.round(h * 0.28)} L ${w} ${h} Z" fill="${escapeXml(secondary)}" opacity="${dark ? "0.35" : "0.5"}"/>`);
    parts.push(`<rect x="${Math.round(min * 0.08)}" y="${Math.round(min * 0.08)}" width="${Math.round(min * 0.12)}" height="${Math.max(4, Math.round(min * 0.01))}" fill="${escapeXml(accent)}"/>`);
    parts.push(`<rect x="${Math.round(min * 0.08)}" y="${Math.round(h * 0.72)}" width="${Math.round(w * 0.34)}" height="1" fill="${escapeXml(palette.muted)}" opacity="0.5"/>`);
  } else {
    const panelW = Math.round(w * 0.42);
    parts.push(`<rect x="${w - panelW}" y="0" width="${panelW}" height="${h}" fill="${escapeXml(surface)}"/>`);
    parts.push(`<rect x="${w - panelW + Math.round(min * 0.06)}" y="${Math.round(min * 0.1)}" width="${Math.round(panelW * 0.32)}" height="${Math.max(4, Math.round(min * 0.01))}" fill="${escapeXml(accent)}"/>`);
    parts.push(`<rect x="${Math.round(min * 0.08)}" y="${Math.round(h * 0.12)}" width="${Math.round(min * 0.14)}" height="${Math.max(4, Math.round(min * 0.008))}" fill="${escapeXml(primary)}"/>`);
  }
  // Subtle grain overlay for photographic feel (deterministic, low-cost).
  let defs = "";
  if (plan.color.gradientPolicy === "subtle") {
    defs += `<linearGradient id="soft" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${escapeXml(primary)}" stop-opacity="0.18"/><stop offset="100%" stop-color="${escapeXml(secondary)}" stop-opacity="0.12"/></linearGradient>`;
    parts.push(`<rect width="${w}" height="${h}" fill="url(#soft)"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${parts.join("")}</svg>`;
  const png = renderSvgToPng(svg, { width: w, height: h, fontFamily: plan.typography.bodyFont });
  return {
    buffer: png,
    svg,
    metadata: { operation: "procedural-asset", purpose: options.purpose ?? "background", segment: plan.segment, conceptName: plan.conceptName, width: w, height: h, generative: false, note: "Asset gráfico procedural local (sem fotografia generativa)." },
  };
}

export function parseVisionJson(text: string): JsonObject | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as JsonObject : null;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as JsonObject : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function describeLocalEditError(err: unknown): string {
  return errorMessageOf(err);
}
