import { CreativeError } from "./errors.js";

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function pad(value: number, length = 2): string {
  return String(Math.max(0, Math.floor(value))).padStart(length, "0");
}

function formatSrtTime(seconds: number): string {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(millis, 3)}`;
}

function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(",", ".");
}

export function normalizeCues(cues: Array<{ start: number; end: number; text: string }>): SubtitleCue[] {
  if (!Array.isArray(cues) || cues.length === 0) {
    throw new CreativeError("invalid_subtitles", "cues deve ser uma lista não vazia de {start, end, text}");
  }
  const normalized = cues
    .map((cue, index) => {
      const start = Number(cue.start);
      const end = Number(cue.end);
      const text = String(cue.text ?? "").trim();
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
        throw new CreativeError("invalid_subtitles", `Cue ${index + 1} tem tempos inválidos (start=${cue.start}, end=${cue.end})`);
      }
      if (!text) throw new CreativeError("invalid_subtitles", `Cue ${index + 1} está vazio`);
      return { start, end, text };
    })
    .sort((a, b) => a.start - b.start);
  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i]!.start < normalized[i - 1]!.end - 0.001) {
      throw new CreativeError(
        "invalid_subtitles",
        `Cues sobrepostos: cue ${i} (${normalized[i - 1]!.end}s) e cue ${i + 1} (${normalized[i]!.start}s)`,
      );
    }
  }
  return normalized;
}

export function formatSrt(cues: SubtitleCue[]): string {
  const normalized = normalizeCues(cues);
  return normalized
    .map((cue, index) => `${index + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}\n`)
    .join("\n");
}

export function formatVtt(cues: SubtitleCue[]): string {
  const normalized = normalizeCues(cues);
  const body = normalized
    .map((cue, index) => `${index + 1}\n${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${cue.text}\n`)
    .join("\n");
  return `WEBVTT\n\n${body}`;
}

export function parseSrt(input: string): SubtitleCue[] {
  const blocks = input.replace(/\r\n/g, "\n").trim().split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trimEnd());
    const timeIndex = lines.findIndex((line) => line.includes("-->"));
    if (timeIndex < 0) continue;
    const match = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(lines[timeIndex]!);
    if (!match) continue;
    const toSeconds = (h: string, m: string, s: string, ms: string) =>
      Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
    const start = toSeconds(match[1]!, match[2]!, match[3]!, match[4]!);
    const end = toSeconds(match[5]!, match[6]!, match[7]!, match[8]!);
    const text = lines.slice(timeIndex + 1).join(" ").trim();
    if (text && end > start) cues.push({ start, end, text });
  }
  if (cues.length === 0) {
    throw new CreativeError("invalid_subtitles", "Nenhuma legenda válida encontrada no formato SRT");
  }
  return cues;
}

function splitIntoCaptionChunks(text: string, maxChars: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+[.!?…]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  const chunks: string[] = [];
  let current = "";
  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      if ((current + " " + sentence).trim().length <= maxChars) current = (current + " " + sentence).trim();
      else {
        pushCurrent();
        current = sentence;
      }
      continue;
    }
    const words = sentence.split(/\s+/);
    for (const word of words) {
      if ((current + " " + word).trim().length <= maxChars) current = (current + " " + word).trim();
      else {
        pushCurrent();
        current = word;
      }
    }
    pushCurrent();
  }
  pushCurrent();
  return chunks;
}

export function estimateCuesFromScript(
  script: string,
  options: { durationSeconds?: number; charsPerSecond?: number; maxCharsPerCue?: number; startSeconds?: number } = {},
): SubtitleCue[] {
  const text = String(script ?? "").trim();
  if (!text) throw new CreativeError("invalid_script", "Informe o texto/roteiro para gerar legendas");
  const maxChars = Math.max(16, Math.min(options.maxCharsPerCue ?? 42, 120));
  const chunks = splitIntoCaptionChunks(text, maxChars);
  if (chunks.length === 0) throw new CreativeError("invalid_script", "Roteiro sem conteúdo");
  const charsPerSecond = Math.max(5, Math.min(options.charsPerSecond ?? 15, 40));
  let cursor = Math.max(0, options.startSeconds ?? 0);
  const cues: SubtitleCue[] = [];
  const fixedDuration = options.durationSeconds && options.durationSeconds > 0 ? options.durationSeconds : null;
  const estimatedTotal = chunks.reduce((sum, chunk) => sum + chunk.length / charsPerSecond, 0);
  const scale = fixedDuration ? Math.max(0.4, fixedDuration / estimatedTotal) : 1;
  const totalChars = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  for (const chunk of chunks) {
    const duration = fixedDuration
      ? Math.max(0.6, (chunk.length / totalChars) * fixedDuration)
      : Math.max(0.8, chunk.length / charsPerSecond);
    const cue = {
      start: Math.round(cursor * 1000) / 1000,
      end: Math.round((cursor + duration) * 1000) / 1000,
      text: chunk,
    };
    cues.push(cue);
    cursor += duration;
  }
  return cues;
}

export function forceSubtitleStyle(options: { fontName?: string; fontSize?: number; primaryColor?: string } = {}): string {
  const fontName = (options.fontName || "DejaVu Sans").replace(/[',]/g, "");
  const fontSize = Math.max(10, Math.min(options.fontSize ?? 22, 96));
  return `FontName=${fontName},FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=40`;
}
