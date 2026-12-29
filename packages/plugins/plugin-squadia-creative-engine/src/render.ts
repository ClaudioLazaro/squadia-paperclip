import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { ComponentManager } from "./components.js";
import { CreativeError } from "./errors.js";
import { runProcess } from "./process-runner.js";
import { renderSvgToPng, sanitizeSvgMarkup } from "./svg.js";

export interface RenderOutputOptions {
  workDir: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  width?: number;
  height?: number;
  scale?: number;
  quality?: number;
  background?: string;
}

export interface RenderOutputFile {
  buffer: Buffer;
  format: "png" | "jpeg" | "webp" | "pdf";
  contentType: string;
  width: number | null;
  height: number | null;
  metadata: Record<string, unknown>;
}

function formatOf(format: string): "png" | "jpeg" | "webp" | "pdf" {
  const normalized = format.toLowerCase() === "jpg" ? "jpeg" : format.toLowerCase();
  if (!["png", "jpeg", "webp", "pdf"].includes(normalized)) {
    throw new CreativeError("unsupported_render_format", `Formato de saída não suportado: ${format}. Use png, jpeg, webp ou pdf.`);
  }
  return normalized as "png" | "jpeg" | "webp" | "pdf";
}

function contentTypeFor(format: string): string {
  if (format === "jpeg") return "image/jpeg";
  if (format === "webp") return "image/webp";
  if (format === "pdf") return "application/pdf";
  return "image/png";
}

async function encodeRaster(
  png: Buffer,
  format: "png" | "jpeg" | "webp" | "pdf",
  options: { quality?: number; width?: number | null; height?: number | null; background?: string },
): Promise<RenderOutputFile> {
  const meta = await sharp(png).metadata();
  const width = meta.width ?? options.width ?? null;
  const height = meta.height ?? options.height ?? null;
  if (format === "pdf") {
    const jpeg = await sharp(png).flatten({ background: options.background ?? "#0B101C" }).jpeg({ quality: Math.max(40, Math.min(options.quality ?? 92, 100)) }).toBuffer();
    const pdf = await PDFDocument.create();
    const image = await pdf.embedJpg(jpeg);
    const pageW = width ?? 960;
    const pageH = height ?? 540;
    const page = pdf.addPage([pageW, pageH]);
    page.drawImage(image, { x: 0, y: 0, width: pageW, height: pageH });
    return {
      buffer: Buffer.from(await pdf.save()),
      format: "pdf",
      contentType: "application/pdf",
      width,
      height,
      metadata: { pages: 1 },
    };
  }
  const quality = Math.max(10, Math.min(options.quality ?? 90, 100));
  let buffer: Buffer;
  if (format === "png") buffer = png;
  else if (format === "jpeg") buffer = await sharp(png).flatten({ background: options.background ?? "#FFFFFF" }).jpeg({ quality, mozjpeg: true }).toBuffer();
  else buffer = await sharp(png).webp({ quality }).toBuffer();
  return {
    buffer,
    format,
    contentType: contentTypeFor(format),
    width,
    height,
    metadata: { quality },
  };
}

function intrinsicSvgSize(svg: string): { width: number; height: number } {
  const widthAttr = /\bwidth\s*=\s*["']\s*([\d.]+)(px)?\s*["']/i.exec(svg);
  const heightAttr = /\bheight\s*=\s*["']\s*([\d.]+)(px)?\s*["']/i.exec(svg);
  if (widthAttr && heightAttr) {
    const width = Number(widthAttr[1]);
    const height = Number(heightAttr[1]);
    if (width > 0 && height > 0) return { width, height };
  }
  const viewBox = /\bviewBox\s*=\s*["']\s*(-\d+(?:\.\d+)?|0)\s+(-\d+(?:\.\d+)?|0)\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(svg);
  if (viewBox) {
    const width = Number(viewBox[3]);
    const height = Number(viewBox[4]);
    if (width > 0 && height > 0) return { width, height };
  }
  return { width: 1024, height: 1024 };
}

export async function renderSvgDocument(
  svgInput: string,
  formatInput: string,
  options: RenderOutputOptions,
): Promise<RenderOutputFile> {
  const svg = sanitizeSvgMarkup(String(svgInput ?? ""));
  if (!/<svg[\s>]/i.test(svg)) {
    throw new CreativeError("invalid_svg", "Conteúdo SVG inválido: elemento <svg> não encontrado");
  }
  const format = formatOf(formatInput);
  const intrinsic = intrinsicSvgSize(svg);
  const targetWidth = options.width ? Math.round(options.width) : options.scale ? Math.round(intrinsic.width * options.scale) : intrinsic.width;
  const targetHeight = options.height
    ? Math.round(options.height)
    : options.width
      ? Math.round((targetWidth * intrinsic.height) / intrinsic.width)
      : options.scale
        ? Math.round(intrinsic.height * options.scale)
        : intrinsic.height;
  if (targetWidth < 1 || targetWidth > 8192 || targetHeight < 1 || targetHeight > 8192) {
    throw new CreativeError("render_dimensions_out_of_range", "Dimensões de renderização devem ficar entre 1 e 8192 px");
  }
  const png = renderSvgToPng(svg, { width: targetWidth, height: targetHeight });
  const result = await encodeRaster(png, format, {
    quality: options.quality,
    width: targetWidth,
    height: targetHeight,
    background: options.background,
  });
  return { ...result, metadata: { ...result.metadata, source: "svg", intrinsic } };
}

export interface RenderHtmlOptions extends RenderOutputOptions {
  format: string;
  fullPage?: boolean;
}

async function resolveChromium(components: ComponentManager): Promise<string> {
  const chromium = await components.resolveBinary("chromium");
  if (!chromium) {
    throw new CreativeError(
      "chromium_not_available",
      "Renderização de HTML requer Chromium/Chrome. Instale o Chromium no sistema (ou Google Chrome) ou defina SQUADIA_CHROMIUM_PATH. Documentos PDF nativos (creative_create_document/render SVG) não dependem de Chromium.",
      { binary: "chromium", env: "SQUADIA_CHROMIUM_PATH" },
    );
  }
  return chromium.path;
}

export async function renderHtmlDocument(
  htmlInput: string,
  options: RenderHtmlOptions,
  components: ComponentManager,
): Promise<RenderOutputFile> {
  const html = String(htmlInput ?? "");
  if (!html.trim()) throw new CreativeError("invalid_html", "Conteúdo HTML vazio");
  if (html.length > 2 * 1024 * 1024) throw new CreativeError("html_too_large", "HTML excede 2 MB");
  const format = formatOf(options.format);
  const width = Math.max(64, Math.min(Math.round(options.width ?? 1280), 4096));
  const height = Math.max(64, Math.min(Math.round(options.height ?? 720), 4096));
  const scale = Math.max(1, Math.min(options.scale ?? 1, 3));
  const chromium = await resolveChromium(components);
  const workDir = path.resolve(options.workDir);
  await mkdir(workDir, { recursive: true });
  const inputPath = path.join(workDir, `render-input-${Date.now()}.html`);
  // Keep the Chromium profile/TMPDIR short: Unix domain socket paths for the
  // process singleton must stay below ~100 characters.
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "sqc-"));
  const outputPath = path.join(workDir, `render-output-${Date.now()}.${format === "pdf" ? "pdf" : "png"}`);

  const pageStyle = `<style>@page { size: ${width}px ${height}px; margin: 0; } html, body { margin: 0; }</style>`;
  const htmlWithPage = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, (match) => `${match}${pageStyle}`)
    : `<!doctype html><html><head><meta charset="utf-8"/>${pageStyle}</head><body>${html}</body></html>`;
  await writeFile(inputPath, htmlWithPage, "utf8");
  const fileUrl = new URL(`file://${inputPath}`).toString();

  const baseArgs = [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-javascript",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    `--force-device-scale-factor=${scale}`,
    "--virtual-time-budget=3000",
  ];
  const targetArgs = format === "pdf"
    ? [`--print-to-pdf=${outputPath}`, "--no-pdf-header-footer", fileUrl]
    : [`--screenshot=${outputPath}`, fileUrl];

  const shortTempEnv = { TMPDIR: profileDir, TEMP: profileDir, TMP: profileDir };
  let result = await runProcess(chromium, [...baseArgs, ...targetArgs], {
    cwd: workDir,
    env: shortTempEnv,
    signal: options.signal,
    timeoutMs: options.timeoutMs ?? 60_000,
    maxOutputBytes: 128 * 1024,
  });
  let sandboxDisabled = false;
  if (result.exitCode !== 0 && /sandbox|SUID|namespace/i.test(result.stderr)) {
    sandboxDisabled = true;
    result = await runProcess(chromium, [...baseArgs, "--no-sandbox", ...targetArgs], {
      cwd: workDir,
      env: shortTempEnv,
      signal: options.signal,
      timeoutMs: options.timeoutMs ?? 60_000,
      maxOutputBytes: 128 * 1024,
    });
  }
  try {
    if (result.aborted) throw new CreativeError("job_canceled", "Renderização HTML cancelada");
    if (result.timedOut) throw new CreativeError("job_timeout", "Chromium excedeu o tempo limite");
    if (result.exitCode !== 0) {
      throw new CreativeError(
        "html_render_failed",
        `Chromium falhou (código ${result.exitCode}): ${result.stderr.trim().slice(-500)}`,
        { exitCode: result.exitCode },
      );
    }
    const output = await readFile(outputPath).catch(() => {
      throw new CreativeError("html_render_failed", "Chromium não gerou o arquivo de saída");
    });
    if (format === "pdf") {
      return {
        buffer: output,
        format: "pdf",
        contentType: "application/pdf",
        width,
        height,
        metadata: { source: "html", chromium, sandboxDisabled },
      };
    }
    const encoded = await encodeRaster(output, format, {
      quality: options.quality,
      width,
      height,
      background: options.background,
    });
    return {
      ...encoded,
      metadata: { ...encoded.metadata, source: "html", chromium, sandboxDisabled, viewport: { width, height, scale } },
    };
  } finally {
    await rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
    await rm(inputPath, { force: true }).catch(() => undefined);
    await rm(outputPath, { force: true }).catch(() => undefined);
  }
}
