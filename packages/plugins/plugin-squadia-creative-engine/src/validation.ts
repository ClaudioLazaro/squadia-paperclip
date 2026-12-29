import { readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { unzipSync } from "fflate";
import type { ComponentManager } from "./components.js";
import { imageContainsColor } from "./composer.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { imageStats } from "./image-ops.js";
import { probeMedia, resolveFfmpeg, runFfmpeg, getFfmpegCapabilities } from "./media.js";
import { runProcess } from "./process-runner.js";
import { parseSrt } from "./subtitles.js";
import { colorDistance, contrastRatio, normalizeHexColor, sanitizeSvgMarkup } from "./svg.js";
import type { BrandKit, JsonObject } from "./types.js";

export interface ValidationExpected {
  width?: number;
  height?: number;
  minWidth?: number;
  maxWidth?: number;
  aspectRatio?: number;
  durationSeconds?: number;
  minDurationSeconds?: number;
  maxDurationSeconds?: number;
  format?: string;
  videoCodec?: string;
  audioCodec?: string;
  fps?: number;
  maxBytes?: number;
  minBytes?: number;
  language?: string;
  pages?: number;
  minCues?: number;
  brandRequired?: boolean;
  audioRequired?: boolean;
  noPlaceholders?: boolean;
}

export interface ValidationInput {
  sourcePath: string;
  filename: string;
  contentType: string;
  brand: BrandKit;
  expected?: ValidationExpected;
  components: ComponentManager;
  signal?: AbortSignal;
  workDir?: string;
}

export interface ValidationCheck {
  id: string;
  category: "technical" | "visual" | "brand" | "content";
  status: "pass" | "warn" | "fail" | "skip";
  message: string;
  details?: JsonObject;
}

export interface ValidationReport {
  passed: boolean;
  score: number;
  kind: "image" | "video" | "audio" | "pdf" | "docx" | "pptx" | "svg" | "document" | "unknown";
  checks: ValidationCheck[];
  metadata: JsonObject;
}

const ALLOWED_UPLOAD_TYPES = new Set([
  "image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif", "image/svg+xml",
  "audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/webm",
  "video/mp4", "video/webm", "video/quicktime", "video/x-m4v", "video/3gpp",
  "application/pdf", "application/zip",
  "text/markdown", "text/plain", "application/json", "text/csv", "text/html",
  "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
]);

const PLACEHOLDER_PATTERNS: Array<{ id: string; regex: RegExp }> = [
  { id: "template_braces", regex: /\{\{\s*[\w.-]+\s*\}\}/ },
  { id: "lorem_ipsum", regex: /\blorem ipsum\b/i },
  { id: "todo_marker", regex: /\b(TODO|FIXME|TBD)\b/ },
  { id: "placeholder_word", regex: /\[(inserir|placeholder|preencher|colocar)[^\]]*\]/i },
  { id: "undefined_text", regex: /\bundefined\b|\bNaN\b/ },
];

function fail(checks: ValidationCheck[], id: string, category: ValidationCheck["category"], message: string, details?: JsonObject): void {
  checks.push({ id, category, status: "fail", message, details });
}
function pass(checks: ValidationCheck[], id: string, category: ValidationCheck["category"], message: string, details?: JsonObject): void {
  checks.push({ id, category, status: "pass", message, details });
}
function warn(checks: ValidationCheck[], id: string, category: ValidationCheck["category"], message: string, details?: JsonObject): void {
  checks.push({ id, category, status: "warn", message, details });
}
function skip(checks: ValidationCheck[], id: string, category: ValidationCheck["category"], message: string, details?: JsonObject): void {
  checks.push({ id, category, status: "skip", message, details });
}

function detectKind(filename: string, contentType: string, buffer: Buffer): ValidationReport["kind"] {
  const ext = path.extname(filename).toLowerCase();
  const ct = contentType.toLowerCase();
  if (ct.includes("svg") || ext === ".svg") return "svg";
  if (ct.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic"].includes(ext)) return "image";
  if (ct.startsWith("video/") || [".mp4", ".webm", ".mov", ".m4v", ".mkv"].includes(ext)) return "video";
  if (ct.startsWith("audio/") || [".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"].includes(ext)) return "audio";
  if (ct === "application/pdf" || ext === ".pdf") return "pdf";
  if (ct.includes("wordprocessingml") || ext === ".docx") return "docx";
  if (ct.includes("presentationml") || ext === ".pptx") return "pptx";
  if ([".md", ".html", ".htm", ".txt", ".json", ".csv", ".srt", ".vtt"].includes(ext) || ct.startsWith("text/")) {
    if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
    if (buffer.subarray(0, 2).toString("latin1") === "PK") {
      try {
        const names = Object.keys(unzipSync(new Uint8Array(buffer)));
        if (names.some((n) => n.startsWith("word/"))) return "docx";
        if (names.some((n) => n.startsWith("ppt/"))) return "pptx";
      } catch {
        // ignore
      }
    }
    return "document";
  }
  if (buffer.subarray(0, 4).toString("latin1") === "%PDF") return "pdf";
  if (buffer.subarray(0, 2).toString("latin1") === "PK") {
    try {
      const names = Object.keys(unzipSync(new Uint8Array(buffer)));
      if (names.some((n) => n.startsWith("word/"))) return "docx";
      if (names.some((n) => n.startsWith("ppt/"))) return "pptx";
    } catch {
      // ignore
    }
  }
  return "unknown";
}

function detectLanguageHeuristic(text: string): { language: string | null; confidence: number } {
  const sample = ` ${text.toLowerCase().replace(/[^\p{L}\s]+/gu, " ")} `;
  const dicts: Record<string, string[]> = {
    "pt-BR": [" de ", " que ", " para ", " com ", " uma ", " não ", " os ", " as ", " do ", " da ", " em ", " você ", " seu ", " sua "],
    en: [" the ", " and ", " for ", " with ", " that ", " this ", " you ", " your ", " are ", " is ", " of ", " to ", " in "],
    es: [" el ", " la ", " que ", " para ", " con ", " una ", " los ", " las ", " del ", " en ", " tu ", " su ", " es ", " por "],
  };
  let best: { language: string | null; confidence: number } = { language: null, confidence: 0 };
  const words = sample.trim().split(/\s+/).filter(Boolean);
  if (words.length < 4) return best;
  for (const [language, markers] of Object.entries(dicts)) {
    let hits = 0;
    for (const marker of markers) {
      let index = sample.indexOf(marker);
      while (index >= 0) {
        hits += 1;
        index = sample.indexOf(marker, index + marker.length);
      }
    }
    const confidence = hits / Math.max(4, words.length);
    if (confidence > best.confidence) best = { language, confidence };
  }
  return best;
}

function findPlaceholders(text: string): string[] {
  const found: string[] = [];
  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern.regex.test(text)) found.push(pattern.id);
  }
  return found;
}

async function extractFrame(
  components: ComponentManager,
  videoPath: string,
  workDir: string,
  atSeconds: number,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  let output: string | null = null;
  try {
    const ffmpeg = await resolveFfmpeg(components, { signal });
    output = path.join(workDir, `validate-frame-${process.pid}-${Date.now()}.png`);
    await runFfmpeg(components, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-ss", Math.max(0, atSeconds).toFixed(2),
      "-i", videoPath,
      "-frames:v", "1",
      output,
    ], { cwd: workDir, signal, timeoutMs: 30_000 });
    void ffmpeg;
    return await readFile(output).catch(() => null);
  } catch {
    return null;
  } finally {
    if (output) await rm(output, { force: true }).catch(() => undefined);
  }
}

async function validateImage(
  input: ValidationInput,
  checks: ValidationCheck[],
  metadata: JsonObject,
): Promise<void> {
  const expected = input.expected ?? {};
  let buffer: Buffer;
  try {
    buffer = await readFile(input.sourcePath);
  } catch (err) {
    fail(checks, "file_readable", "technical", `Não foi possível ler o arquivo: ${errorMessageOf(err)}`);
    return;
  }
  if (input.contentType.includes("svg") || path.extname(input.filename).toLowerCase() === ".svg") {
    const svgText = buffer.toString("utf8");
    if (!/<svg[\s>]/i.test(svgText)) fail(checks, "svg_root", "technical", "SVG não contém elemento <svg>");
    else pass(checks, "svg_root", "technical", "SVG válido com elemento <svg>");
    const sanitized = sanitizeSvgMarkup(svgText);
    if (sanitized !== svgText) warn(checks, "svg_sanitized", "technical", "SVG contém conteúdo ativo/externo que foi neutralizado");
    const placeholders = findPlaceholders(svgText.replace(/<[^>]+>/g, " "));
    if (placeholders.length > 0) warn(checks, "placeholders", "content", `Possíveis placeholders encontrados: ${placeholders.join(", ")}`);
    metadata.width = Number(/\bwidth\s*=\s*["']([\d.]+)/i.exec(svgText)?.[1] ?? 0) || null;
    metadata.height = Number(/\bheight\s*=\s*["']([\d.]+)/i.exec(svgText)?.[1] ?? 0) || null;
    return;
  }
  let meta;
  try {
    meta = await sharp(buffer).metadata();
  } catch (err) {
    fail(checks, "image_decodable", "technical", `Imagem inválida ou corrompida: ${errorMessageOf(err)}`);
    return;
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  metadata.width = width;
  metadata.height = height;
  metadata.format = meta.format ?? null;
  metadata.channels = meta.channels ?? null;
  metadata.hasAlpha = Boolean(meta.hasAlpha);
  if (width <= 0 || height <= 0) fail(checks, "image_dimensions", "technical", "Imagem sem dimensões válidas");
  else pass(checks, "image_dimensions", "technical", `Imagem ${width}×${height} (${meta.format})`, { width, height });

  if (expected.width && width !== expected.width) fail(checks, "expected_width", "technical", `Largura ${width}px difere do esperado ${expected.width}px`, { actual: width, expected: expected.width });
  else if (expected.width) pass(checks, "expected_width", "technical", `Largura confere: ${width}px`);
  if (expected.height && height !== expected.height) fail(checks, "expected_height", "technical", `Altura ${height}px difere do esperado ${expected.height}px`, { actual: height, expected: expected.height });
  else if (expected.height) pass(checks, "expected_height", "technical", `Altura confere: ${height}px`);
  if (expected.minWidth && width < expected.minWidth) fail(checks, "min_width", "technical", `Largura ${width}px abaixo do mínimo ${expected.minWidth}px`);
  if (expected.maxWidth && width > expected.maxWidth) fail(checks, "max_width", "technical", `Largura ${width}px acima do máximo ${expected.maxWidth}px`);
  if (expected.aspectRatio && height > 0) {
    const actual = width / height;
    const tolerance = Math.max(0.02, expected.aspectRatio * 0.02);
    if (Math.abs(actual - expected.aspectRatio) > tolerance) {
      fail(checks, "aspect_ratio", "technical", `Proporção ${actual.toFixed(3)} difere do esperado ${expected.aspectRatio.toFixed(3)}`, { actual, expected: expected.aspectRatio });
    } else pass(checks, "aspect_ratio", "technical", `Proporção confere: ${actual.toFixed(3)}`);
  }
  if (expected.format) {
    const expectedFormat = expected.format.toLowerCase() === "jpg" ? "jpeg" : expected.format.toLowerCase();
    if (meta.format !== expectedFormat) fail(checks, "expected_format", "technical", `Formato ${meta.format} difere do esperado ${expectedFormat}`);
    else pass(checks, "expected_format", "technical", `Formato confere: ${meta.format}`);
  }
  try {
    const stats = await imageStats(buffer);
    metadata.stats = { meanRgb: stats.meanRgb, stddev: stats.stddev, isBlank: stats.isBlank };
    if (stats.isBlank) fail(checks, "not_blank", "visual", "Imagem parece em branco/sem variação visual", { stddev: stats.stddev });
    else pass(checks, "not_blank", "visual", "Imagem possui conteúdo visual (não está em branco)", { stddev: stats.stddev });
    if (width < 320 || height < 320) warn(checks, "low_resolution", "visual", `Resolução baixa (${width}×${height}) para uso profissional`);
  } catch (err) {
    warn(checks, "visual_stats", "visual", `Não foi possível calcular estatísticas visuais: ${errorMessageOf(err)}`);
  }
  const palette = input.brand.palette;
  const brandColors = [palette.primary, palette.secondary, palette.accent].filter((c) => normalizeHexColor(c));
  let matchedColor: string | null = null;
  for (const color of brandColors) {
    const result = await imageContainsColor(buffer, color, 70);
    if (result.found) {
      matchedColor = color;
      break;
    }
  }
  if (matchedColor) {
    pass(checks, "brand_color_presence", "brand", `Cor da marca presente na imagem (${matchedColor})`, { matchedColor });
  } else if (expected.brandRequired) {
    fail(checks, "brand_color_presence", "brand", "Nenhuma cor primária/secundária/acento da marca foi detectada na imagem", { palette: brandColors });
  } else {
    warn(checks, "brand_color_presence", "brand", "Nenhuma cor da paleta da marca foi detectada na imagem", { palette: brandColors });
  }
  const contrast = contrastRatio(palette.text, palette.background);
  if (contrast < 3) warn(checks, "palette_contrast", "brand", `Contraste texto/fundo da paleta baixo (${contrast.toFixed(2)}:1)`);
  else pass(checks, "palette_contrast", "brand", `Contraste da paleta texto/fundo: ${contrast.toFixed(2)}:1`);
}

async function validateVideo(
  input: ValidationInput,
  checks: ValidationCheck[],
  metadata: JsonObject,
  fileSize: number,
): Promise<void> {
  const expected = input.expected ?? {};
  try {
    const probe = await probeMedia(input.sourcePath, input.components, { signal: input.signal, allowDownload: false });
    metadata.probe = {
      format: probe.formatName,
      durationSeconds: probe.durationSeconds,
      video: probe.video,
      audio: probe.audio,
      streamCount: probe.streams.length,
      probedWith: probe.probedWith,
    } as unknown as JsonObject;
    if (!probe.video) {
      fail(checks, "video_stream", "technical", "Arquivo não contém trilha de vídeo");
      return;
    }
    pass(checks, "video_stream", "technical", `Vídeo ${probe.video.codecName} ${probe.video.width ?? "?"}×${probe.video.height ?? "?"}`, {
      codec: probe.video.codecName,
      width: probe.video.width,
      height: probe.video.height,
      fps: probe.video.fps,
    });
    if (expected.width && probe.video.width !== expected.width) fail(checks, "expected_width", "technical", `Largura ${probe.video.width}px difere do esperado ${expected.width}px`);
    if (expected.height && probe.video.height !== expected.height) fail(checks, "expected_height", "technical", `Altura ${probe.video.height}px difere do esperado ${expected.height}px`);
    if (expected.videoCodec) {
      const expectedCodec = expected.videoCodec.toLowerCase().replace("h264", "h264").replace("vp9", "vp9");
      const codec = probe.video.codecName.toLowerCase();
      const ok = codec === expectedCodec || (expectedCodec === "h264" && codec === "avc1") || (expectedCodec === "hevc" && codec === "h265");
      if (!ok) fail(checks, "expected_video_codec", "technical", `Codec de vídeo ${probe.video.codecName} difere do esperado ${expected.videoCodec}`);
      else pass(checks, "expected_video_codec", "technical", `Codec de vídeo confere: ${probe.video.codecName}`);
    }
    if (expected.audioCodec) {
      if (!probe.audio) fail(checks, "expected_audio_codec", "technical", "Vídeo sem trilha de áudio");
      else if (!probe.audio.codecName.toLowerCase().includes(expected.audioCodec.toLowerCase())) {
        fail(checks, "expected_audio_codec", "technical", `Codec de áudio ${probe.audio.codecName} difere do esperado ${expected.audioCodec}`);
      } else pass(checks, "expected_audio_codec", "technical", `Codec de áudio confere: ${probe.audio.codecName}`);
    }
    const duration = probe.durationSeconds ?? probe.video.durationSeconds;
    if (expected.durationSeconds !== undefined) {
      if (duration === null) fail(checks, "duration", "technical", "Duração do vídeo não pôde ser determinada");
      else if (Math.abs(duration - expected.durationSeconds) > Math.max(0.35, expected.durationSeconds * 0.05)) {
        fail(checks, "duration", "technical", `Duração ${duration.toFixed(2)}s difere do esperado ${expected.durationSeconds}s`, { actual: duration, expected: expected.durationSeconds });
      } else pass(checks, "duration", "technical", `Duração confere: ${duration.toFixed(2)}s`);
    }
    if (expected.minDurationSeconds !== undefined && duration !== null && duration < expected.minDurationSeconds) {
      fail(checks, "min_duration", "technical", `Duração ${duration.toFixed(2)}s menor que o mínimo ${expected.minDurationSeconds}s`);
    }
    if (expected.maxDurationSeconds !== undefined && duration !== null && duration > expected.maxDurationSeconds) {
      fail(checks, "max_duration", "technical", `Duração ${duration.toFixed(2)}s maior que o máximo ${expected.maxDurationSeconds}s`);
    }
    if (expected.fps && probe.video.fps) {
      if (Math.abs(probe.video.fps - expected.fps) > 1.5) fail(checks, "expected_fps", "technical", `FPS ${probe.video.fps.toFixed(2)} difere do esperado ${expected.fps}`);
      else pass(checks, "expected_fps", "technical", `FPS confere: ${probe.video.fps.toFixed(2)}`);
    }
    if (expected.audioRequired) {
      if (!probe.audio) fail(checks, "audio_stream", "technical", "Trilha de áudio obrigatória ausente");
      else pass(checks, "audio_stream", "technical", `Áudio presente: ${probe.audio.codecName}`);
    }
    if (expected.maxBytes && fileSize > expected.maxBytes) {
      fail(checks, "max_bytes", "technical", `Arquivo ${fileSize} bytes excede o máximo ${expected.maxBytes} bytes`);
    }
    // Visual check on a representative frame.
    const frameTime = duration ? Math.min(duration * 0.2, 2) : 0;
    const frame = await extractFrame(
      input.components,
      input.sourcePath,
      input.workDir ?? os.tmpdir(),
      frameTime,
      input.signal,
    );
    if (frame) {
      try {
        const stats = await imageStats(frame);
        if (stats.isBlank) fail(checks, "frame_not_blank", "visual", "Frame analisado parece preto/em branco", { stddev: stats.stddev });
        else pass(checks, "frame_not_blank", "visual", "Frame analisado possui conteúdo visual", { stddev: stats.stddev });
        const palette = input.brand.palette;
        let found = false;
        for (const color of [palette.primary, palette.secondary, palette.accent]) {
          if ((await imageContainsColor(frame, color, 70)).found) {
            found = true;
            break;
          }
        }
        if (found) pass(checks, "frame_brand_color", "brand", "Cor da marca detectada em frame do vídeo");
        else warn(checks, "frame_brand_color", "brand", "Nenhuma cor da paleta da marca detectada no frame amostrado");
      } catch (err) {
        warn(checks, "frame_analysis", "visual", `Não foi possível analisar frame: ${errorMessageOf(err)}`);
      }
    } else {
      skip(checks, "frame_analysis", "visual", "Extração de frame indisponível para análise visual");
    }
  } catch (err) {
    if (err instanceof CreativeError && err.code === "component_required") {
      skip(checks, "video_probe", "technical", "FFmpeg/FFprobe indisponível para validar o vídeo");
      return;
    }
    fail(checks, "video_probe", "technical", `Falha ao analisar vídeo: ${errorMessageOf(err)}`);
  }
}

async function validateAudio(
  input: ValidationInput,
  checks: ValidationCheck[],
  metadata: JsonObject,
  fileSize: number,
): Promise<void> {
  const expected = input.expected ?? {};
  try {
    const probe = await probeMedia(input.sourcePath, input.components, { signal: input.signal, allowDownload: false });
    metadata.probe = { format: probe.formatName, durationSeconds: probe.durationSeconds, audio: probe.audio } as unknown as JsonObject;
    if (!probe.audio) {
      fail(checks, "audio_stream", "technical", "Arquivo não contém trilha de áudio");
      return;
    }
    pass(checks, "audio_stream", "technical", `Áudio ${probe.audio.codecName} ${probe.audio.sampleRate ?? "?"} Hz`, {
      codec: probe.audio.codecName,
      sampleRate: probe.audio.sampleRate,
      channels: probe.audio.channels,
    });
    if (expected.audioCodec && !probe.audio.codecName.toLowerCase().includes(expected.audioCodec.toLowerCase())) {
      fail(checks, "expected_audio_codec", "technical", `Codec ${probe.audio.codecName} difere do esperado ${expected.audioCodec}`);
    }
    const duration = probe.durationSeconds ?? probe.audio.durationSeconds;
    if (expected.minDurationSeconds !== undefined && duration !== null && duration < expected.minDurationSeconds) {
      fail(checks, "min_duration", "technical", `Duração ${duration.toFixed(2)}s menor que o mínimo ${expected.minDurationSeconds}s`);
    }
    if (expected.maxDurationSeconds !== undefined && duration !== null && duration > expected.maxDurationSeconds) {
      fail(checks, "max_duration", "technical", `Duração ${duration.toFixed(2)}s maior que o máximo ${expected.maxDurationSeconds}s`);
    }
    if (expected.maxBytes && fileSize > expected.maxBytes) {
      fail(checks, "max_bytes", "technical", `Arquivo ${fileSize} bytes excede o máximo ${expected.maxBytes} bytes`);
    }
    try {
      const ffmpeg = await resolveFfmpeg(input.components, { signal: input.signal });
      const result = await runProcess(ffmpeg.path, ["-hide_banner", "-i", input.sourcePath, "-af", "volumedetect", "-f", "null", "-"], {
        timeoutMs: 60_000,
        signal: input.signal,
      });
      const meanMatch = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(result.stderr);
      const maxMatch = /max_volume:\s*(-?[\d.]+)\s*dB/.exec(result.stderr);
      if (meanMatch) {
        const mean = Number(meanMatch[1]);
        metadata.meanVolumeDb = mean;
        metadata.maxVolumeDb = maxMatch ? Number(maxMatch[1]) : null;
        if (mean < -60 && (!maxMatch || Number(maxMatch[1]) < -50)) {
          fail(checks, "audio_not_silent", "visual", `Áudio parece silencioso (mean_volume ${mean} dB)`, { meanVolumeDb: mean });
        } else pass(checks, "audio_not_silent", "visual", `Áudio audível (mean_volume ${mean} dB)`, { meanVolumeDb: mean });
      } else {
        skip(checks, "audio_not_silent", "visual", "Volumedetect indisponível nesta build do FFmpeg");
      }
    } catch {
      skip(checks, "audio_not_silent", "visual", "Não foi possível medir volume do áudio");
    }
  } catch (err) {
    if (err instanceof CreativeError && err.code === "component_required") {
      skip(checks, "audio_probe", "technical", "FFmpeg/FFprobe indisponível para validar o áudio");
      return;
    }
    fail(checks, "audio_probe", "technical", `Falha ao analisar áudio: ${errorMessageOf(err)}`);
  }
}

async function validatePdf(
  input: ValidationInput,
  buffer: Buffer,
  checks: ValidationCheck[],
  metadata: JsonObject,
): Promise<void> {
  const expected = input.expected ?? {};
  try {
    const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
    const pages = pdf.getPageCount();
    metadata.pageCount = pages;
    if (pages <= 0) fail(checks, "pdf_pages", "technical", "PDF sem páginas");
    else pass(checks, "pdf_pages", "technical", `PDF com ${pages} página(s)`);
    if (expected.pages !== undefined && pages !== expected.pages) {
      fail(checks, "expected_pages", "technical", `PDF tem ${pages} página(s); esperado ${expected.pages}`);
    }
    const first = pdf.getPage(0);
    const size = first.getSize();
    metadata.firstPage = { width: Math.round(size.width), height: Math.round(size.height) };
    if (size.width < 100 || size.height < 100) fail(checks, "pdf_page_size", "technical", "Dimensões de página inválidas");
    else pass(checks, "pdf_page_size", "technical", `Página ${Math.round(size.width)}×${Math.round(size.height)} pt`);
    if (expected.width && Math.abs(size.width - expected.width) > 2) {
      warn(checks, "pdf_expected_width", "technical", `Largura da 1ª página ${Math.round(size.width)}pt difere de ${expected.width}pt`);
    }
    if (expected.height && Math.abs(size.height - expected.height) > 2) {
      warn(checks, "pdf_expected_height", "technical", `Altura da 1ª página ${Math.round(size.height)}pt difere de ${expected.height}pt`);
    }
  } catch (err) {
    fail(checks, "pdf_valid", "technical", `PDF inválido ou corrompido: ${errorMessageOf(err)}`);
  }
}

function validateOfficeZip(
  kind: "docx" | "pptx",
  buffer: Buffer,
  checks: ValidationCheck[],
  metadata: JsonObject,
): void {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch (err) {
    fail(checks, "zip_valid", "technical", `Arquivo ${kind.toUpperCase()} inválido: ${errorMessageOf(err)}`);
    return;
  }
  const names = Object.keys(files);
  if (!names.includes("[Content_Types].xml")) {
    fail(checks, "content_types", "technical", "Pacote OOXML sem [Content_Types].xml");
  } else {
    pass(checks, "content_types", "technical", "Pacote OOXML válido ([Content_Types].xml presente)");
  }
  if (kind === "docx") {
    const docXml = files["word/document.xml"];
    if (!docXml) {
      fail(checks, "docx_document", "technical", "DOCX sem word/document.xml");
      return;
    }
    const xml = Buffer.from(docXml).toString("utf8");
    const text = xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    metadata.textLength = text.length;
    if (text.length < 10) fail(checks, "docx_not_empty", "content", "Documento DOCX sem conteúdo textual");
    else pass(checks, "docx_not_empty", "content", `DOCX com ${text.length} caracteres de texto`);
    const placeholders = findPlaceholders(text);
    if (placeholders.length > 0) warn(checks, "placeholders", "content", `Possíveis placeholders no documento: ${placeholders.join(", ")}`);
  } else {
    const slideNames = names.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
    metadata.slideCount = slideNames.length;
    if (slideNames.length === 0) fail(checks, "pptx_slides", "technical", "PPTX sem slides");
    else pass(checks, "pptx_slides", "technical", `PPTX com ${slideNames.length} slide(s)`);
    const allText = slideNames.map((name) => Buffer.from(files[name]!).toString("utf8")).join(" ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    metadata.textLength = allText.length;
    if (allText.trim().length < 5) fail(checks, "pptx_not_empty", "content", "Apresentação sem texto nos slides");
    const placeholders = findPlaceholders(allText);
    if (placeholders.length > 0) warn(checks, "placeholders", "content", `Possíveis placeholders na apresentação: ${placeholders.join(", ")}`);
  }
}

function validateText(
  input: ValidationInput,
  kind: ValidationReport["kind"],
  buffer: Buffer,
  checks: ValidationCheck[],
  metadata: JsonObject,
): void {
  const text = buffer.toString("utf8");
  metadata.textLength = text.length;
  if (!text.trim()) {
    fail(checks, "text_not_empty", "content", "Arquivo de texto vazio");
    return;
  }
  pass(checks, "text_not_empty", "content", `Texto com ${text.length} caracteres`);
  const ext = path.extname(input.filename).toLowerCase();
  if (ext === ".json" || input.contentType === "application/json") {
    try {
      JSON.parse(text);
      pass(checks, "json_valid", "technical", "JSON válido");
    } catch (err) {
      fail(checks, "json_valid", "technical", `JSON inválido: ${errorMessageOf(err)}`);
    }
  }
  if (ext === ".srt" || ext === ".vtt") {
    try {
      const cues = parseSrt(text);
      metadata.cueCount = cues.length;
      pass(checks, "subtitles_valid", "technical", `${cues.length} legenda(s) válida(s)`);
      if (input.expected?.minCues !== undefined && cues.length < input.expected.minCues) {
        fail(checks, "min_cues", "technical", `Apenas ${cues.length} legendas; esperado ao menos ${input.expected.minCues}`);
      }
    } catch (err) {
      fail(checks, "subtitles_valid", "technical", `Legendas inválidas: ${errorMessageOf(err)}`);
    }
  }
  if (input.expected?.noPlaceholders !== false) {
    const placeholders = findPlaceholders(text);
    if (placeholders.length > 0) warn(checks, "placeholders", "content", `Possíveis placeholders encontrados: ${placeholders.join(", ")}`, { patterns: placeholders });
    else pass(checks, "placeholders", "content", "Nenhum placeholder conhecido encontrado");
  }
  const plainText = kind === "document" && ext === ".html"
    ? text.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    : text;
  const detected = detectLanguageHeuristic(plainText);
  metadata.languageDetected = detected.language;
  metadata.languageConfidence = Math.round(detected.confidence * 1000) / 1000;
  if (input.expected?.language) {
    const expectedLang = input.expected.language.toLowerCase();
    if (detected.language && (detected.language.toLowerCase().startsWith(expectedLang.slice(0, 2)))) {
      pass(checks, "language", "content", `Idioma detectado compatível com ${input.expected.language}`, detected);
    } else if (detected.language) {
      warn(checks, "language", "content", `Idioma detectado (${detected.language}) pode diferir do esperado (${input.expected.language})`, detected);
    } else {
      skip(checks, "language", "content", "Amostra insuficiente para confirmar idioma");
    }
  }
}

export async function validateArtifact(input: ValidationInput): Promise<ValidationReport> {
  const info = await stat(input.sourcePath).catch(() => null);
  if (!info || !info.isFile()) {
    throw new CreativeError("file_not_found", `Arquivo não encontrado para validação: ${input.sourcePath}`);
  }
  const buffer = await readFile(input.sourcePath);
  const checks: ValidationCheck[] = [];
  const metadata: JsonObject = {};
  const expected = input.expected ?? {};
  const kind = detectKind(input.filename, input.contentType, buffer);

  if (info.size <= 0) {
    fail(checks, "file_not_empty", "technical", "Arquivo vazio");
  } else {
    pass(checks, "file_not_empty", "technical", `Arquivo com ${info.size} bytes`);
  }
  metadata.byteSize = info.size;
  metadata.kind = kind;
  metadata.contentType = input.contentType;

  const allowed = ALLOWED_UPLOAD_TYPES.has(input.contentType.toLowerCase());
  if (input.contentType === "audio/x-wav") {
    if (!ALLOWED_UPLOAD_TYPES.has("audio/wav")) fail(checks, "content_type_allowed", "technical", "Content-Type não permitido pelo Artifact Manager");
  }
  if (!allowed && input.contentType !== "image/svg+xml") {
    const mappedAllowed = input.contentType === "text/plain" || input.contentType === "text/markdown";
    if (!mappedAllowed) {
      warn(checks, "content_type_allowed", "technical", `Content-Type ${input.contentType} pode não ser aceito como anexo do Paperclip`, {
        contentType: input.contentType,
      });
    }
  } else {
    pass(checks, "content_type_allowed", "technical", `Content-Type aceito pelo Artifact Manager: ${input.contentType}`);
  }
  if (expected.maxBytes !== undefined) {
    if (info.size > expected.maxBytes) fail(checks, "max_bytes", "technical", `Arquivo ${info.size} bytes excede o máximo ${expected.maxBytes} bytes`);
    else pass(checks, "max_bytes", "technical", `Tamanho dentro do limite: ${info.size} ≤ ${expected.maxBytes} bytes`);
  }
  if (expected.minBytes !== undefined && info.size < expected.minBytes) {
    fail(checks, "min_bytes", "technical", `Arquivo ${info.size} bytes abaixo do mínimo ${expected.minBytes} bytes`);
  }

  switch (kind) {
    case "image":
      await validateImage(input, checks, metadata);
      break;
    case "svg":
      await validateImage(input, checks, metadata);
      break;
    case "video":
      await validateVideo(input, checks, metadata, info.size);
      break;
    case "audio":
      await validateAudio(input, checks, metadata, info.size);
      break;
    case "pdf":
      await validatePdf(input, buffer, checks, metadata);
      break;
    case "docx":
    case "pptx":
      validateOfficeZip(kind, buffer, checks, metadata);
      break;
    case "document":
      validateText(input, kind, buffer, checks, metadata);
      break;
    default:
      warn(checks, "recognized_type", "technical", `Tipo de arquivo não reconhecido (${input.contentType}); validação técnica limitada`);
  }

  if (expected.language && kind === "image") {
    skip(checks, "language", "content", "Validação de idioma não se aplica a imagens");
  }
  const counts = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    fail: checks.filter((c) => c.status === "fail").length,
    skip: checks.filter((c) => c.status === "skip").length,
  };
  const scored = counts.pass + counts.warn * 0.5 + counts.fail * 0;
  const total = counts.pass + counts.warn + counts.fail;
  const score = total > 0 ? Math.round((scored / total) * 100) / 100 : 0;
  const passed = counts.fail === 0 && counts.pass > 0;
  metadata.checkCounts = counts;
  // Palette consistency hint for brand validation.
  if (input.brand.logos.length === 0 && input.brand.name === "SquadIA") {
    metadata.brandNote = "Nenhum logo registrado no brand kit; use creative_brand_set para adicionar logos oficiais.";
  }
  void colorDistance;
  return { passed, score, kind, checks, metadata };
}
