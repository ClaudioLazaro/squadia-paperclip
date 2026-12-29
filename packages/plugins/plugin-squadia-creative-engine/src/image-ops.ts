import sharp, { type FitEnum, type Gravity, type Sharp } from "sharp";
import { CreativeError } from "./errors.js";
import { escapeXml, isLightColor, renderSvgToPng, wrapTextToWidth } from "./svg.js";

export type OutputImageFormat = "png" | "jpeg" | "jpg" | "webp" | "gif";

export interface ImageOperationInput {
  crop?: { left: number; top: number; width: number; height: number };
  resize?: {
    width?: number;
    height?: number;
    fit?: "cover" | "contain" | "fill" | "inside" | "outside";
    withoutEnlargement?: boolean;
  };
  rotate?: number;
  flip?: boolean;
  flop?: boolean;
  grayscale?: boolean;
  blur?: number;
  sharpen?: boolean | number;
  normalize?: boolean;
  modulate?: { brightness?: number; saturation?: number; hue?: number; lightness?: number };
  trim?: boolean;
  trimTolerance?: number;
  background?: string;
  format?: OutputImageFormat;
  quality?: number;
  maxBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
}

export interface CompositeLayer {
  type: "text" | "image";
  x?: number | string;
  y?: number | string;
  offsetX?: number;
  offsetY?: number;
  opacity?: number;
  blend?: string;
  // image layer
  input?: Buffer;
  width?: number;
  height?: number;
  fit?: "cover" | "contain" | "fill" | "inside";
  // text layer
  text?: string;
  fontSize?: number;
  color?: string;
  background?: string;
  padding?: number;
  fontFamily?: string;
  fontWeight?: number;
  maxWidth?: number;
  radius?: number;
}

export interface ImageResult {
  buffer: Buffer;
  format: OutputImageFormat;
  contentType: string;
  width: number;
  height: number;
  byteSize: number;
  metadata: Record<string, unknown>;
}

const FORMAT_ALIASES: Record<string, OutputImageFormat> = {
  png: "png",
  jpeg: "jpeg",
  jpg: "jpeg",
  webp: "webp",
  gif: "gif",
};

export function normalizeImageFormat(format: string | undefined | null): OutputImageFormat | undefined {
  if (!format) return undefined;
  const found = FORMAT_ALIASES[format.toLowerCase()];
  if (!found) {
    throw new CreativeError("unsupported_image_format", `Formato de imagem não suportado: ${format}. Use png, jpeg, webp ou gif.`);
  }
  return found;
}

export function imageContentType(format: OutputImageFormat): string {
  if (format === "jpeg") return "image/jpeg";
  return `image/${format}`;
}

function clamp(num: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, num));
}

function resolveAxis(value: number | string | undefined, canvas: number, size: number, axis: "x" | "y", offset: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value + offset);
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "center") return Math.round((canvas - size) / 2 + offset);
    if (axis === "x" && normalized === "left") return Math.round(offset);
    if (axis === "x" && normalized === "right") return Math.round(canvas - size + offset);
    if (axis === "y" && normalized === "top") return Math.round(offset);
    if (axis === "y" && normalized === "bottom") return Math.round(canvas - size + offset);
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) return Math.round(parsed + offset);
  }
  if (typeof value === "string") {
    const parts = value.trim().toLowerCase().split("-");
    if (parts.length === 2) {
      const horizontal = parts.includes("left") ? 0 : parts.includes("right") ? canvas - size : (canvas - size) / 2;
      const vertical = parts.includes("top") ? 0 : parts.includes("bottom") ? canvas - size : (canvas - size) / 2;
      return Math.round((axis === "x" ? horizontal : vertical) + offset);
    }
  }
  return Math.round((canvas - size) / 2 + offset);
}

export function renderTextOverlay(layer: CompositeLayer): { buffer: Buffer; width: number; height: number } {
  const text = String(layer.text ?? "").trim();
  if (!text) throw new CreativeError("invalid_overlay", "Camada de texto sem conteúdo");
  const fontSize = clamp(Math.round(layer.fontSize ?? 36), 8, 512);
  const padding = clamp(Math.round(layer.padding ?? Math.round(fontSize * 0.6)), 0, 512);
  const maxWidth = clamp(Math.round(layer.maxWidth ?? 900), 64, 8000);
  const lines = wrapTextToWidth(text, Math.max(32, maxWidth - padding * 2), fontSize, {
    bold: (layer.fontWeight ?? 600) >= 600,
    maxLines: 12,
  });
  const factor = 0.56;
  const longest = Math.max(...lines.map((line) => line.length), 1);
  const textWidth = Math.min(maxWidth - padding * 2, Math.ceil(longest * fontSize * factor));
  const lineHeight = Math.round(fontSize * 1.25);
  const width = Math.max(1, textWidth + padding * 2);
  const height = Math.max(1, lines.length * lineHeight + padding * 2);
  const color = layer.color ?? "#FFFFFF";
  const background = layer.background;
  const radius = layer.radius ?? Math.round(fontSize * 0.4);
  const fontFamily = escapeXml(layer.fontFamily ?? "Inter");
  const weight = layer.fontWeight ?? 600;
  const bgRect = background
    ? `<rect x="0" y="0" width="${width}" height="${height}" rx="${radius}" fill="${escapeXml(background)}"/>`
    : "";
  const textSvg = lines
    .map((line, index) =>
      `<text x="${padding}" y="${padding + fontSize + index * lineHeight - Math.round(fontSize * 0.15)}" font-family="${fontFamily}, DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${escapeXml(color)}">${escapeXml(line)}</text>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bgRect}${textSvg}</svg>`;
  return { buffer: renderSvgToPng(svg, { width, height, fontFamily: layer.fontFamily ?? "Inter" }), width, height };
}

export async function editImage(
  input: Buffer,
  operations: ImageOperationInput,
  layers: CompositeLayer[] = [],
): Promise<ImageResult> {
  const metadata = await sharp(input).metadata().catch(() => {
    throw new CreativeError("invalid_image", "Arquivo de entrada não é uma imagem suportada");
  });
  if (!metadata.width || !metadata.height) {
    throw new CreativeError("invalid_image", "Imagem sem dimensões válidas");
  }
  let pipeline = sharp(input);
  if (operations.rotate) pipeline = pipeline.rotate(operations.rotate);
  if (operations.crop) {
    const crop = operations.crop;
    if (![crop.left, crop.top, crop.width, crop.height].every((v) => Number.isFinite(v))) {
      throw new CreativeError("invalid_crop", "crop requer left, top, width e height numéricos");
    }
    pipeline = pipeline.extract({
      left: Math.max(0, Math.round(crop.left)),
      top: Math.max(0, Math.round(crop.top)),
      width: Math.max(1, Math.round(crop.width)),
      height: Math.max(1, Math.round(crop.height)),
    });
  }
  if (operations.trim) {
    pipeline = pipeline.trim({ threshold: clamp(operations.trimTolerance ?? 10, 1, 100) });
  }
  if (operations.resize) {
    const fit = (operations.resize.fit ?? "cover") as keyof FitEnum;
    pipeline = pipeline.resize({
      width: operations.resize.width ? Math.max(1, Math.round(operations.resize.width)) : undefined,
      height: operations.resize.height ? Math.max(1, Math.round(operations.resize.height)) : undefined,
      fit,
      withoutEnlargement: operations.resize.withoutEnlargement ?? false,
    });
  }
  if (operations.flip) pipeline = pipeline.flip();
  if (operations.flop) pipeline = pipeline.flop();
  if (operations.grayscale) pipeline = pipeline.grayscale();
  if (operations.blur && operations.blur > 0) {
    pipeline = pipeline.blur(clamp(operations.blur, 0.3, 100));
  }
  if (operations.sharpen) {
    const sigma = typeof operations.sharpen === "number" ? clamp(operations.sharpen, 0.5, 10) : 1.2;
    pipeline = pipeline.sharpen({ sigma });
  }
  if (operations.normalize) pipeline = pipeline.normalise();
  if (operations.modulate) {
    pipeline = pipeline.modulate({
      brightness: operations.modulate.brightness,
      saturation: operations.modulate.saturation,
      hue: operations.modulate.hue,
      lightness: operations.modulate.lightness,
    });
  }
  if (operations.maxWidth || operations.maxHeight) {
    pipeline = pipeline.resize({
      width: operations.maxWidth ? Math.max(1, Math.round(operations.maxWidth)) : undefined,
      height: operations.maxHeight ? Math.max(1, Math.round(operations.maxHeight)) : undefined,
      fit: "inside",
      withoutEnlargement: true,
    });
  }
  let buffer = await pipeline.png().toBuffer();
  let currentMeta = await sharp(buffer).metadata();
  const width = currentMeta.width ?? metadata.width;
  const height = currentMeta.height ?? metadata.height;

  for (const layer of layers) {
    if (layer.type === "image") {
      if (!layer.input) throw new CreativeError("invalid_overlay", "Camada de imagem sem conteúdo");
      let overlay = sharp(layer.input);
      const targetW = layer.width ? Math.max(1, Math.round(layer.width)) : undefined;
      const targetH = layer.height ? Math.max(1, Math.round(layer.height)) : undefined;
      if (targetW || targetH) {
        overlay = overlay.resize({ width: targetW, height: targetH, fit: layer.fit ?? "contain" });
      }
      if (layer.blend === "overlay" || layer.blend === "multiply" || layer.blend === "screen" || layer.blend === "lighter") {
        overlay = overlay.composite([{ input: Buffer.from([0]), raw: { width: 1, height: 1, channels: 4 }, blend: "over" }]);
      }
      const resized = await overlay.png().toBuffer({ resolveWithObject: true });
      let layerBuffer = resized.data;
      if (layer.opacity !== undefined && layer.opacity < 1) {
        layerBuffer = await sharp(resized.data).ensureAlpha().composite([{ input: Buffer.from([255, 255, 255, Math.round(clamp(layer.opacity, 0, 1) * 255)]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: "dest-in" }]).png().toBuffer();
      }
      const x = resolveAxis(layer.x, width, resized.info.width, "x", layer.offsetX ?? 0);
      const y = resolveAxis(layer.y, height, resized.info.height, "y", layer.offsetY ?? 0);
      const compositeInput = await sharp(buffer)
        .composite([{ input: layerBuffer, left: x, top: y, ...(layer.blend ? { blend: layer.blend as never } : {}) }])
        .png()
        .toBuffer();
      buffer = compositeInput;
    } else {
      const overlay = renderTextOverlay(layer);
      const x = resolveAxis(layer.x, width, overlay.width, "x", layer.offsetX ?? 0);
      const y = resolveAxis(layer.y, height, overlay.height, "y", layer.offsetY ?? 0);
      let layerBuffer = overlay.buffer;
      if (layer.opacity !== undefined && layer.opacity < 1) {
        layerBuffer = await sharp(layerBuffer).ensureAlpha().composite([{ input: Buffer.from([255, 255, 255, Math.round(clamp(layer.opacity, 0, 1) * 255)]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: "dest-in" }]).png().toBuffer();
      }
      buffer = await sharp(buffer).composite([{ input: layerBuffer, left: x, top: y }]).png().toBuffer();
    }
    currentMeta = await sharp(buffer).metadata();
  }

  const format = normalizeImageFormat(operations.format) ?? normalizeImageFormat(metadata.format ?? "png") ?? "png";
  return encodeImage(buffer, format, operations.quality ?? 90, operations.maxBytes);
}

export async function encodeImage(
  input: Buffer,
  format: OutputImageFormat,
  quality = 90,
  maxBytes?: number,
): Promise<ImageResult> {
  const q = clamp(Math.round(quality), 10, 100);
  const encode = async (buf: Buffer, currentQuality: number): Promise<Buffer> => {
    const pipeline = sharp(buf);
    switch (format) {
      case "jpeg": return pipeline.jpeg({ quality: currentQuality, mozjpeg: true }).toBuffer();
      case "webp": return pipeline.webp({ quality: currentQuality }).toBuffer();
      case "gif": return pipeline.gif().toBuffer();
      case "png":
      default:
        return pipeline.png({ compressionLevel: 9, palette: currentQuality < 60 }).toBuffer();
    }
  };
  let buffer = await encode(input, q);
  let attempts = 0;
  const initialBytes = buffer.length;
  if (maxBytes && buffer.length > maxBytes) {
    const steps = 7;
    for (let i = 1; i <= steps; i += 1) {
      attempts = i;
      const factor = i / steps;
      if (format === "png") {
        const meta = await sharp(input).metadata();
        const scale = Math.max(0.35, 1 - factor * 0.55);
        const resized = await sharp(input)
          .resize(Math.max(1, Math.round((meta.width ?? 1) * scale)), Math.max(1, Math.round((meta.height ?? 1) * scale)), { fit: "inside" })
          .png({ compressionLevel: 9, palette: true, quality: 100 - Math.round(factor * 60) })
          .toBuffer();
        buffer = resized;
      } else {
        const nextQuality = Math.max(12, Math.round(q * (1 - factor * 0.8)));
        buffer = await encode(input, nextQuality);
        if (buffer.length > maxBytes && i === steps) {
          const meta = await sharp(input).metadata();
          const targetRatio = Math.sqrt(maxBytes / buffer.length) * 0.92;
          const targetW = Math.max(64, Math.round((meta.width ?? 1) * targetRatio));
          const resized = await sharp(input).resize({ width: targetW, fit: "inside" }).toBuffer();
          buffer = await encode(resized, Math.max(30, nextQuality));
        }
      }
      if (buffer.length <= maxBytes) break;
    }
  }
  const meta = await sharp(buffer).metadata();
  return {
    buffer,
    format,
    contentType: imageContentType(format),
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    byteSize: buffer.length,
    metadata: {
      initialBytes,
      compressed: buffer.length < initialBytes,
      compressionAttempts: attempts,
      meetsMaxBytes: maxBytes ? buffer.length <= maxBytes : undefined,
      quality: q,
    },
  };
}

export interface ImageStats {
  width: number;
  height: number;
  format: string | null;
  channels: number | null;
  hasAlpha: boolean;
  byteSize: number;
  meanRgb: { r: number; g: number; b: number };
  stddev: { r: number; g: number; b: number };
  isBlank: boolean;
  entropy: number | null;
  isLight: boolean;
}

export async function imageStats(buffer: Buffer): Promise<ImageStats> {
  const meta = await sharp(buffer).metadata().catch(() => {
    throw new CreativeError("invalid_image", "Arquivo não é uma imagem válida");
  });
  if (!meta.width || !meta.height) throw new CreativeError("invalid_image", "Imagem sem dimensões");
  const stats = await sharp(buffer).removeAlpha().stats();
  const channels = stats.channels;
  const mean = {
    r: Math.round(channels[0]?.mean ?? 0),
    g: Math.round(channels[1]?.mean ?? 0),
    b: Math.round(channels[2]?.mean ?? 0),
  };
  const stddev = {
    r: Math.round((channels[0]?.stdev ?? 0) * 100) / 100,
    g: Math.round((channels[1]?.stdev ?? 0) * 100) / 100,
    b: Math.round((channels[2]?.stdev ?? 0) * 100) / 100,
  };
  const maxStdev = Math.max(stddev.r, stddev.g, stddev.b);
  const hex = `#${mean.r.toString(16).padStart(2, "0")}${mean.g.toString(16).padStart(2, "0")}${mean.b.toString(16).padStart(2, "0")}`;
  return {
    width: meta.width,
    height: meta.height,
    format: meta.format ?? null,
    channels: meta.channels ?? null,
    hasAlpha: Boolean(meta.hasAlpha),
    byteSize: buffer.length,
    meanRgb: mean,
    stddev,
    isBlank: maxStdev < 2,
    entropy: typeof stats.entropy === "number" ? Math.round(stats.entropy * 100) / 100 : null,
    isLight: isLightColor(hex),
  };
}

export function gravityFor(gravity: string | undefined): Gravity | undefined {
  return gravity as Gravity | undefined;
}
