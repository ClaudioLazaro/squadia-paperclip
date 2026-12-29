import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ComponentManager, InstallProgress } from "./components.js";
import { CreativeError } from "./errors.js";
import {
  getFfmpegCapabilities,
  probeMedia,
  resolveFfmpeg,
  runFfmpeg,
  selectEncoders,
  type MediaProbe,
} from "./media.js";
import { runProcess } from "./process-runner.js";
import { parseSrt, type SubtitleCue } from "./subtitles.js";

export interface AudioCallOptions {
  workDir: string;
  signal?: AbortSignal;
  onProgress?: (percent: number, label?: string) => void;
}

function libraryEnv(binaryPath: string): Record<string, string | undefined> {
  const dir = path.dirname(binaryPath);
  return {
    LD_LIBRARY_PATH: dir,
    DYLD_LIBRARY_PATH: dir,
  };
}

function languageFromVoiceId(voiceId: string): string {
  if (voiceId.includes("pt-br")) return "pt-BR";
  if (voiceId.includes("en-us")) return "en-US";
  if (voiceId.includes("es-es")) return "es-ES";
  return "und";
}

function normalizeLanguage(language: string | undefined | null): string {
  const raw = String(language ?? "").trim().toLowerCase().replace("_", "-");
  if (!raw) return "pt-br";
  if (raw.startsWith("pt")) return "pt-br";
  if (raw.startsWith("en")) return "en-us";
  if (raw.startsWith("es")) return "es-es";
  return raw;
}

async function requireAuthorizedComponent(
  components: ComponentManager,
  componentId: string,
  options: {
    authorizeDownloads?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: InstallProgress) => void;
    purpose: string;
  },
) {
  const catalog = components.listCatalog().find((item) => item.entry.id === componentId);
  if (!catalog) {
    throw new CreativeError("component_unknown", `Componente desconhecido: ${componentId}`);
  }
  if (!catalog.platformSupported) {
    throw new CreativeError(
      "component_unsupported_platform",
      `O componente ${componentId} não tem build para ${components.platform ?? "esta plataforma"}. Use um provedor externo configurado ou outro dispositivo.`,
      { componentId, platform: components.platform },
    );
  }
  if (!options.authorizeDownloads) {
    throw new CreativeError(
      "authorization_required",
      `${options.purpose} requer o download do componente "${catalog.entry.title}" (${catalog.approxBytes} bytes, licença ${catalog.entry.license}). Confirme com o usuário e repita a chamada com authorizeDownloads=true, ou chame creative_components_install com authorize=true.`,
      {
        componentId,
        title: catalog.entry.title,
        approxBytes: catalog.approxBytes,
        license: catalog.entry.license,
        licenseUrl: catalog.entry.licenseUrl ?? null,
        requiresAuthorization: true,
      },
    );
  }
  return components.installComponent(componentId, {
    authorize: true,
    signal: options.signal,
    onProgress: options.onProgress,
  });
}

export interface LocalVoiceoverOptions extends AudioCallOptions {
  text: string;
  language?: string | null;
  voiceId?: string | null;
  speed?: number;
  format?: "mp3" | "wav";
  authorizeDownloads?: boolean;
  filename?: string;
}

export interface LocalVoiceoverResult {
  outputPath: string;
  filename: string;
  contentType: string;
  format: "mp3" | "wav";
  providerId: "piper";
  voiceId: string;
  language: string;
  text: string;
  durationSeconds: number | null;
}

export async function synthesizeLocalVoiceover(
  components: ComponentManager,
  options: LocalVoiceoverOptions,
): Promise<LocalVoiceoverResult> {
  const text = String(options.text ?? "").trim();
  if (!text) throw new CreativeError("invalid_text", "Informe o texto da narração em text");
  if (text.length > 60_000) throw new CreativeError("text_too_long", "Texto de narração excede 60.000 caracteres; divida em partes");
  const language = normalizeLanguage(options.language);
  const format = options.format ?? "mp3";

  let piper = await components.resolveBinary("piper");
  if (!piper) {
    const install = await requireAuthorizedComponent(components, "piper", {
      authorizeDownloads: options.authorizeDownloads,
      signal: options.signal,
      onProgress: (p) => options.onProgress?.(p.percent * 0.25, p.message),
      purpose: "Narração local (Piper TTS)",
    });
    void install;
    piper = await components.resolveBinary("piper");
    if (!piper) {
      throw new CreativeError("component_broken", "Piper foi instalado mas o binário não foi encontrado");
    }
  }

  const statuses = await components.status();
  const voiceEntries = statuses.filter((entry) => entry.kind === "voice");
  type VoiceEntry = (typeof voiceEntries)[number];
  let voice: VoiceEntry | null | undefined = options.voiceId
    ? voiceEntries.find((entry) => entry.id === options.voiceId)
    : voiceEntries.find((entry) => entry.installed && normalizeLanguage(languageFromVoiceId(entry.id)) === language)
      ?? voiceEntries.find((entry) => normalizeLanguage(languageFromVoiceId(entry.id)) === language);
  if (options.voiceId && !voice) {
    throw new CreativeError("voice_unknown", `Voz Piper desconhecida: ${options.voiceId}`, {
      available: voiceEntries.map((entry) => ({ id: entry.id, language: languageFromVoiceId(entry.id), installed: entry.installed })),
    });
  }
  if (!voice) {
    // Fallback: prefer an installed voice; otherwise explain how to install one.
    voice = voiceEntries.find((entry) => entry.installed);
    if (!voice) {
      const suggested = voiceEntries.find((entry) => normalizeLanguage(languageFromVoiceId(entry.id)) === language) ?? voiceEntries[0];
      if (!suggested) {
        throw new CreativeError("voice_unavailable", "Nenhuma voz Piper está catalogada para esta plataforma; use um provedor TTS externo", {
          language,
          available: voiceEntries.map((entry) => entry.id),
        });
      }
      await requireAuthorizedComponent(components, suggested.id, {
        authorizeDownloads: options.authorizeDownloads,
        signal: options.signal,
        onProgress: (p) => options.onProgress?.(25 + p.percent * 0.3, p.message),
        purpose: `Modelo de voz Piper (${suggested.id})`,
      });
      const refreshed = await components.status();
      voice = refreshed.find((entry) => entry.id === suggested.id) ?? null;
    }
  }
  if (!voice) {
    throw new CreativeError("voice_unavailable", "Nenhum modelo de voz Piper disponível");
  }
  if (!voice.installed) {
    await requireAuthorizedComponent(components, voice.id, {
      authorizeDownloads: options.authorizeDownloads,
      signal: options.signal,
      onProgress: (p) => options.onProgress?.(25 + p.percent * 0.3, p.message),
      purpose: `Modelo de voz Piper (${voice!.title})`,
    });
    const refreshed = await components.status();
    voice = refreshed.find((entry) => entry.id === voice!.id) ?? voice;
  }
  const files = voice?.binaries ?? {};
  const onnxPath = Object.values(files).find((f) => f.endsWith(".onnx"));
  const configPath = Object.values(files).find((f) => f.endsWith(".onnx.json"));
  if (!onnxPath) {
    throw new CreativeError("component_broken", `Arquivos do modelo de voz ${voice.id} estão ausentes`);
  }
  options.onProgress?.(60, "Sintetizando narração local");
  const safeName = (options.filename ?? "voiceover").replace(/\.[^.]+$/, "");
  const wavPath = path.join(options.workDir, `${safeName}.wav`);
  const binaryDir = path.dirname(piper.path);
  const speed = Math.max(0.5, Math.min(Number(options.speed ?? 1), 2));
  const args = [
    "--model", onnxPath,
    "--output_file", wavPath,
    "--length_scale", (1 / speed).toFixed(3),
    "--espeak_data", path.join(binaryDir, "espeak-ng-data"),
    "--quiet",
  ];
  if (configPath) args.splice(2, 0, "--config", configPath);
  const result = await runProcess(piper.path, args, {
    cwd: binaryDir,
    env: libraryEnv(piper.path),
    input: `${text}\n`,
    timeoutMs: 10 * 60_000,
    signal: options.signal,
    maxOutputBytes: 256 * 1024,
  });
  if (result.aborted) throw new CreativeError("job_canceled", "Síntese de voz cancelada");
  if (result.timedOut) throw new CreativeError("job_timeout", "Piper excedeu o tempo limite");
  if (result.exitCode !== 0) {
    throw new CreativeError(
      "voiceover_failed",
      `Piper falhou (código ${result.exitCode}): ${(result.stderr || result.stdout).trim().slice(-500)}`,
      { exitCode: result.exitCode },
    );
  }
  await readFile(wavPath).catch(() => {
    throw new CreativeError("voiceover_failed", "Piper não gerou o arquivo WAV de saída");
  });

  let outputPath = wavPath;
  let contentType = "audio/wav";
  if (format === "mp3") {
    outputPath = path.join(options.workDir, `${safeName}.mp3`);
    await transcodeAudio(components, wavPath, outputPath, "mp3", options.signal, options.workDir);
    contentType = "audio/mpeg";
  }
  let durationSeconds: number | null = null;
  try {
    const probe = await probeMedia(outputPath, components, { signal: options.signal, allowDownload: false });
    durationSeconds = probe.durationSeconds;
  } catch {
    durationSeconds = null;
  }
  options.onProgress?.(95, "Narração concluída");
  return {
    outputPath,
    filename: path.basename(outputPath),
    contentType,
    format,
    providerId: "piper",
    voiceId: voice.id,
    language: languageFromVoiceId(voice.id) === "und" ? language : languageFromVoiceId(voice.id),
    text,
    durationSeconds,
  };
}

export async function transcodeAudio(
  components: ComponentManager,
  inputPath: string,
  outputPath: string,
  format: "mp3" | "wav" | "m4a" | "ogg",
  signal: AbortSignal | undefined,
  cwd: string,
): Promise<void> {
  const ffmpeg = await resolveFfmpeg(components, { signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, signal);
  let selected;
  try {
    selected = selectEncoders(capabilities, { format, quality: "standard" });
  } catch (err) {
    throw new CreativeError(
      "audio_encoder_unavailable",
      `Não foi possível selecionar encoder para ${format}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath, "-vn", "-c:a", selected.audioEncoder, ...selected.qualityArgs];
  if (format === "mp3") args.push("-id3v2_version", "3");
  args.push(outputPath);
  await runFfmpeg(components, args, { cwd, signal, timeoutMs: 15 * 60_000 });
}

export interface LocalTranscriptionOptions extends AudioCallOptions {
  inputPath: string;
  language?: string | null;
  model?: string | null;
  authorizeDownloads?: boolean;
}

export interface LocalTranscriptionResult {
  providerId: "whisper.cpp";
  modelId: string;
  text: string;
  language: string | null;
  segments: SubtitleCue[];
  srt: string;
  vtt: string;
  wavPath: string;
}

export async function transcribeLocalAudio(
  components: ComponentManager,
  options: LocalTranscriptionOptions,
): Promise<LocalTranscriptionResult> {
  let whisper = await components.resolveBinary("whisper-cli");
  if (!whisper || whisper.source === "system") {
    if (!whisper) {
      await requireAuthorizedComponent(components, "whisper", {
        authorizeDownloads: options.authorizeDownloads,
        signal: options.signal,
        onProgress: (p) => options.onProgress?.(p.percent * 0.2, p.message),
        purpose: "Transcrição local (whisper.cpp)",
      });
      whisper = await components.resolveBinary("whisper-cli");
    }
  }
  if (!whisper) {
    throw new CreativeError("component_broken", "whisper.cpp foi instalado mas o binário whisper-cli não foi encontrado");
  }
  const requestedModel = (options.model ?? "tiny").trim().toLowerCase();
  const modelId = requestedModel.startsWith("whisper-model-")
    ? requestedModel
    : `whisper-model-${requestedModel}`;
  const statuses = await components.status();
  let model = statuses.find((entry) => entry.id === modelId);
  if (!model) {
    throw new CreativeError("model_unknown", `Modelo de transcrição desconhecido: ${modelId}`, {
      available: statuses.filter((e) => e.kind === "model").map((e) => e.id),
    });
  }
  if (!model.installed) {
    await requireAuthorizedComponent(components, modelId, {
      authorizeDownloads: options.authorizeDownloads,
      signal: options.signal,
      onProgress: (p) => options.onProgress?.(20 + p.percent * 0.35, p.message),
      purpose: `Modelo de transcrição (${model.title})`,
    });
    const refreshed = await components.status();
    model = refreshed.find((entry) => entry.id === modelId) ?? model;
  }
  const modelPath = Object.values(model.binaries ?? {}).find((f) => f.endsWith(".bin"));
  if (!modelPath) {
    throw new CreativeError("component_broken", `Arquivo do modelo ${modelId} não encontrado`);
  }

  options.onProgress?.(55, "Convertendo áudio para WAV 16 kHz");
  const wavPath = path.join(options.workDir, "whisper-input.wav");
  const ffmpeg = await resolveFfmpeg(components, { signal: options.signal });
  await runFfmpeg(
    components,
    ["-hide_banner", "-loglevel", "error", "-y", "-i", options.inputPath, "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wavPath],
    { cwd: options.workDir, signal: options.signal, timeoutMs: 10 * 60_000 },
  );
  void ffmpeg;

  const outPrefix = path.join(options.workDir, "transcript");
  const language = options.language && options.language.trim() ? options.language.trim() : "auto";
  options.onProgress?.(62, "Transcrevendo com whisper.cpp");
  const env = libraryEnv(whisper.path);
  const result = await runProcess(
    whisper.path,
    [
      "-m", modelPath,
      "-f", wavPath,
      "-l", language,
      "-otxt",
      "-osrt",
      "-of", outPrefix,
      "-ng",
      "-t", String(Math.max(2, Math.min(8, Math.floor((await import("node:os")).cpus().length)))),
    ],
    {
      cwd: path.dirname(whisper.path),
      env,
      timeoutMs: 25 * 60_000,
      signal: options.signal,
      maxOutputBytes: 512 * 1024,
    },
  );
  if (result.aborted) throw new CreativeError("job_canceled", "Transcrição cancelada");
  if (result.timedOut) throw new CreativeError("job_timeout", "whisper.cpp excedeu o tempo limite");
  if (result.exitCode !== 0) {
    if (/model/i.test(result.stderr) && /not found|failed|invalid/i.test(result.stderr)) {
      throw new CreativeError("transcription_failed", `Modelo de transcrição inválido: ${result.stderr.trim().slice(-400)}`);
    }
    throw new CreativeError(
      "transcription_failed",
      `whisper.cpp falhou (código ${result.exitCode}): ${(result.stderr || result.stdout).trim().slice(-500)}`,
      { exitCode: result.exitCode },
    );
  }
  const text = await readFile(`${outPrefix}.txt`, "utf8").catch(() => "");
  const srt = await readFile(`${outPrefix}.srt`, "utf8").catch(() => "");
  let segments: SubtitleCue[] = [];
  if (srt.trim()) {
    try {
      segments = parseSrt(srt);
    } catch {
      segments = [];
    }
  }
  const vtt = `WEBVTT\n\n${segments.map((cue, index) => {
    const fmt = (sec: number) => {
      const ms = Math.round(sec * 1000);
      const h = Math.floor(ms / 3_600_000);
      const m = Math.floor((ms % 3_600_000) / 60_000);
      const s = Math.floor((ms % 60_000) / 1000);
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
    };
    return `${index + 1}\n${fmt(cue.start)} --> ${fmt(cue.end)}\n${cue.text}\n`;
  }).join("\n")}`;
  options.onProgress?.(95, "Transcrição concluída");
  return {
    providerId: "whisper.cpp",
    modelId,
    text: text.trim(),
    language: language === "auto" ? null : language,
    segments,
    srt,
    vtt,
    wavPath,
  };
}

export interface AudioTrackInput {
  filePath: string;
  volume?: number;
  startMs?: number;
  delayMs?: number;
  loop?: boolean;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  fadeInSeconds?: number;
  fadeOutSeconds?: number;
}

export interface MixAudioOptions extends AudioCallOptions {
  tracks: AudioTrackInput[];
  outputFormat: "mp3" | "wav" | "m4a" | "ogg";
  totalDurationSeconds?: number;
  normalize?: boolean;
  outputFilename: string;
}

export interface MixAudioResult {
  outputPath: string;
  filename: string;
  format: "mp3" | "wav" | "m4a" | "ogg";
  probe: MediaProbe;
  durationSeconds: number | null;
}

export async function mixAudio(
  components: ComponentManager,
  options: MixAudioOptions,
): Promise<MixAudioResult> {
  if (!options.tracks || options.tracks.length === 0) {
    throw new CreativeError("tracks_required", "Informe ao menos uma trilha em tracks");
  }
  if (options.tracks.length > 12) {
    throw new CreativeError("too_many_tracks", "Máximo de 12 trilhas por mixagem");
  }
  const ffmpeg = await resolveFfmpeg(components, { signal: options.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path, options.signal);
  const selected = selectEncoders(capabilities, { format: options.outputFormat, quality: "standard" });
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-y"];
  for (const track of options.tracks) {
    if (track.loop) args.push("-stream_loop", "-1");
    if (track.trimStartSeconds && track.trimStartSeconds > 0) args.push("-ss", String(track.trimStartSeconds));
    args.push("-i", track.filePath);
  }
  const filters: string[] = [];
  options.tracks.forEach((track, index) => {
    const chain: string[] = [
      `[${index}:a]aresample=48000`,
      "aformat=sample_fmts=fltp:channel_layouts=stereo",
    ];
    if (track.trimEndSeconds && track.trimEndSeconds > 0) {
      const start = track.trimStartSeconds && track.trimStartSeconds > 0 ? track.trimStartSeconds : 0;
      chain.push(`atrim=${start}:${track.trimEndSeconds}`, "asetpts=PTS-STARTPTS");
    }
    if (track.volume !== undefined && track.volume !== 1) chain.push(`volume=${Math.max(0, Math.min(track.volume, 4)).toFixed(3)}`);
    if (track.delayMs && track.delayMs > 0) chain.push(`adelay=${Math.round(track.delayMs)}|${Math.round(track.delayMs)}`);
    if (track.fadeInSeconds && track.fadeInSeconds > 0) chain.push(`afade=t=in:st=${Math.max(0, track.startMs ? track.startMs / 1000 : 0).toFixed(3)}:d=${track.fadeInSeconds.toFixed(3)}`);
    if (track.fadeOutSeconds && track.fadeOutSeconds > 0) {
      const endAt = options.totalDurationSeconds;
      if (endAt && endAt > track.fadeOutSeconds) {
        chain.push(`afade=t=out:st=${(endAt - track.fadeOutSeconds).toFixed(3)}:d=${track.fadeOutSeconds.toFixed(3)}`);
      }
    }
    filters.push(`${chain.join(",")}[t${index}]`);
  });
  const trackLabels = options.tracks.map((_t, index) => `[t${index}]`).join("");
  const mixChain = options.tracks.length > 1
    ? `${trackLabels}amix=inputs=${options.tracks.length}:duration=longest:dropout_transition=0:normalize=0`
    : `${trackLabels}anull`;
  const post: string[] = [];
  if (options.normalize) {
    if (capabilities.filters.has("loudnorm")) post.push("loudnorm=I=-16:TP=-1.5:LRA=11");
    else post.push("dynaudnorm");
  }
  filters.push(`${mixChain}${post.length ? `,${post.join(",")}` : ""}[aout]`);
  args.push("-filter_complex", filters.join(";"), "-map", "[aout]");
  if (options.totalDurationSeconds && options.totalDurationSeconds > 0) {
    args.push("-t", options.totalDurationSeconds.toFixed(3));
  }
  args.push("-c:a", selected.audioEncoder, ...selected.qualityArgs);
  if (options.outputFormat === "mp3") args.push("-id3v2_version", "3");
  const outputPath = path.join(options.workDir, options.outputFilename);
  args.push(outputPath);
  await runFfmpeg(components, args, {
    cwd: options.workDir,
    signal: options.signal,
    timeoutMs: 10 * 60_000,
    onProgressSeconds: (seconds) => {
      if (options.totalDurationSeconds) {
        options.onProgress?.(Math.min(94, 5 + (seconds / options.totalDurationSeconds) * 89), "Mixando áudio");
      }
    },
  });
  const probe = await probeMedia(outputPath, components, { signal: options.signal, allowDownload: false });
  return {
    outputPath,
    filename: options.outputFilename,
    format: options.outputFormat,
    probe,
    durationSeconds: probe.durationSeconds,
  };
}

export function formatSrtFromCues(cues: SubtitleCue[]): string {
  return cues
    .map((cue, index) => {
      const time = (sec: number) => {
        const ms = Math.round(sec * 1000);
        const h = Math.floor(ms / 3_600_000);
        const m = Math.floor((ms % 3_600_000) / 60_000);
        const s = Math.floor((ms % 60_000) / 1000);
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
      };
      return `${index + 1}\n${time(cue.start)} --> ${time(cue.end)}\n${cue.text}\n`;
    })
    .join("\n");
}

export async function writeTextFile(target: string, content: string): Promise<string> {
  await writeFile(target, content, "utf8");
  return target;
}

/**
 * Generates an original, royalty-free ambient music bed locally with FFmpeg
 * lavfi (sine chord pad + gentle fades). Real audio track, no third-party
 * samples; license is recorded as original procedural synthesis.
 */
export async function synthesizeProceduralMusicBed(
  components: ComponentManager,
  options: {
    workDir: string;
    filename?: string;
    durationSeconds: number;
    mood?: string | null;
    signal?: AbortSignal;
    onProgress?: (percent: number, label?: string) => void;
  },
): Promise<{
  outputPath: string;
  filename: string;
  contentType: string;
  durationSeconds: number;
  license: { type: string; holder: string; commercialUse: boolean; attributionRequired: boolean; restrictions: string };
}> {
  const duration = Math.max(1, Math.min(120, Math.round(options.durationSeconds * 100) / 100));
  const mood = (options.mood ?? "").toLowerCase();
  const chord = /energ|animad|fest|vibrant|alegre|pop/.test(mood)
    ? [261.63, 329.63, 392.0]
    : /calm|suave|elegante|minimal|sereno|institucional/.test(mood)
      ? [174.61, 220.0, 261.63]
      : [196.0, 246.94, 293.66];
  const ffmpeg = await resolveFfmpeg(components, { signal: options.signal });
  const filename = options.filename ?? `music-original-${Date.now()}.wav`;
  const outputPath = path.join(options.workDir, filename);
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const frequency of chord) {
    args.push("-f", "lavfi", "-i", `sine=frequency=${frequency}:sample_rate=44100:duration=${duration}`);
  }
  const fadeOutStart = Math.max(0, duration - Math.min(1.8, duration * 0.25));
  const filters = [
    `[0:a]volume=0.22,tremolo=f=0.35:d=0.25[a0]`,
    `[1:a]volume=0.16,tremolo=f=0.28:d=0.22[a1]`,
    `[2:a]volume=0.12,tremolo=f=0.21:d=0.2[a2]`,
    `[a0][a1][a2]amix=inputs=3:duration=longest:normalize=0,afade=t=in:st=0:d=${Math.min(1.2, duration * 0.25).toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${Math.min(1.8, duration - fadeOutStart).toFixed(2)},alimiter=limit=0.9[aout]`,
  ];
  args.push("-filter_complex", filters.join(";"), "-map", "[aout]", "-c:a", "pcm_s16le", "-ar", "44100", outputPath);
  options.onProgress?.(10, "Gerando trilha original procedural");
  await runFfmpeg(components, args, { cwd: options.workDir, signal: options.signal, timeoutMs: 120_000 });
  return {
    outputPath,
    filename,
    contentType: "audio/wav",
    durationSeconds: duration,
    license: {
      type: "original-procedural",
      holder: "SquadIA Creative Engine (gerado localmente)",
      commercialUse: true,
      attributionRequired: false,
      restrictions: "Trilha original sintetizada localmente por FFmpeg lavfi; sem samples de terceiros.",
    },
  };
}
