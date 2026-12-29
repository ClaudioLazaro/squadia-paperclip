import { mkdtemp, mkdir, readFile, rm, writeFile, chmod } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolvePlatformKey, type ComponentCatalogEntry } from "../src/components.js";
import { runProcess } from "../src/process-runner.js";
import { MemoryCreativeDb, createTestEngine, runCtx } from "./helpers.js";

const platform = resolvePlatformKey();
const hasFfmpeg = await (async () => {
  const result = await runProcess("ffmpeg", ["-version"], { timeoutMs: 5000 }).catch(() => null);
  return Boolean(result && result.exitCode === 0);
})();

async function makeTone(ffmpegPath: string, outPath: string, frequency: number, duration: number): Promise<void> {
  const result = await runProcess(ffmpegPath, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `sine=frequency=${frequency}:duration=${duration}`,
    "-c:a", "pcm_s16le", outPath,
  ], { timeoutMs: 20_000 });
  if (result.exitCode !== 0) throw new Error(`fixture ffmpeg failed: ${result.stderr}`);
}

describe.skipIf(!hasFfmpeg)("creative engine audio/video production", () => {
  it("generates motion graphics MP4 frame by frame and validates it", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const result = await engine.motionGraphics(
        {
          title: "Sua marca em movimento",
          subtitle: "Motion graphics SquadIA",
          cta: "Comece hoje",
          style: "slide-up",
          width: 480,
          height: 480,
          fps: 8,
          durationSeconds: 1,
          format: "mp4",
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("video/mp4");
      expect(artifact!.attachmentId).toBeTruthy();
      const validation = await engine.validateArtifactTool(
        {
          source: { artifactId: artifact!.id },
          expected: { width: 480, height: 480, minDurationSeconds: 0.5, maxDurationSeconds: 2, format: "mp4" },
        },
        runCtx(),
      );
      const checks = validation.checks as Array<{ id: string; status: string; message: string }>;
      expect(checks.find((c) => c.id === "video_stream")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "frame_not_blank")?.status).toBe("pass");
      expect(validation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("composes a multi-scene video with narration, music, subtitles and validates output", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const ffmpeg = await engine.components.resolveBinary("ffmpeg");
      expect(ffmpeg).not.toBeNull();
      const fixturesDir = path.join(dataDir, "fixtures");
      await mkdir(fixturesDir, { recursive: true });
      const voicePath = path.join(fixturesDir, "voice.wav");
      const musicPath = path.join(fixturesDir, "music.wav");
      await makeTone(ffmpeg!.path, voicePath, 440, 1.4);
      await makeTone(ffmpeg!.path, musicPath, 220, 1.0);

      const result = await engine.composeVideoTool(
        {
          scenes: [
            { title: "Cena um", subtitle: "Primeira mensagem", durationSeconds: 0.9, transition: "fade" },
            { title: "Cena dois", subtitle: "Segunda mensagem", durationSeconds: 0.9, transition: "fade" },
          ],
          width: 480,
          height: 270,
          fps: 10,
          format: "mp4",
          quality: "draft",
          audio: { voice: { filePath: voicePath }, music: { filePath: musicPath }, musicVolume: 0.2, ducking: true },
          subtitles: {
            cues: [
              { start: 0, end: 0.8, text: "Primeira legenda" },
              { start: 0.9, end: 1.7, text: "Segunda legenda" },
            ],
            burnIn: true,
          },
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifacts = result.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(3);
      const videoSummary = artifacts.find((a) => String(a.contentType).startsWith("video/"))!;
      const video = await db.getArtifact(videoSummary.id as string);
      const validation = await engine.validateArtifactTool(
        {
          source: { artifactId: video!.id },
          expected: { width: 480, height: 270, minDurationSeconds: 1.4, maxDurationSeconds: 2.2, audioRequired: true },
        },
        runCtx(),
      );
      const checks = validation.checks as Array<{ id: string; status: string }>;
      expect(checks.find((c) => c.id === "video_stream")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "audio_stream")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "dashboard" )).toBeUndefined();
      expect(validation.passed).toBe(true);
      const srt = artifacts.find((a) => a.filename === "video.srt" || String(a.filename).endsWith(".srt"));
      expect(srt).toBeTruthy();
    } finally {
      await cleanup();
    }
  });

  it("mixes audio tracks and validates non-silent output", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const ffmpeg = await engine.components.resolveBinary("ffmpeg");
      const fixturesDir = path.join(dataDir, "fixtures");
      await mkdir(fixturesDir, { recursive: true });
      const one = path.join(fixturesDir, "tone1.wav");
      const two = path.join(fixturesDir, "tone2.wav");
      await makeTone(ffmpeg!.path, one, 440, 1.2);
      await makeTone(ffmpeg!.path, two, 660, 0.8);
      const result = await engine.mixAudioTool(
        {
          tracks: [
            { source: { filePath: one }, volume: 0.8 },
            { source: { filePath: two }, volume: 0.5, delayMs: 200 },
          ],
          outputFormat: "mp3",
          normalize: true,
          filename: "mix-final.mp3",
        },
        runCtx(),
      );
      expect(result.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((result.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("audio/mpeg");
      const validation = await engine.validateArtifactTool(
        { source: { artifactId: artifact!.id }, expected: { minDurationSeconds: 0.8, audioCodec: "mp3" } },
        runCtx(),
      );
      const checks = validation.checks as Array<{ id: string; status: string }>;
      expect(checks.find((c) => c.id === "audio_not_silent")?.status).toBe("pass");
      expect(validation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("converts images, audio, video and extracts video frames", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const ffmpeg = await engine.components.resolveBinary("ffmpeg");
      const generated = await engine.generateImage({ title: "Base", template: "ad-square" }, runCtx());
      const imageId = (generated.artifact as Record<string, unknown>).id as string;

      const webp = await engine.convertFileTool(
        { source: { artifactId: imageId }, targetFormat: "webp", width: 360, maxBytes: 30_000, filename: "compact.webp" },
        runCtx(),
      );
      expect(webp.jobStatus).toBe("succeeded");
      const webpArtifact = await db.getArtifact((webp.artifact as Record<string, unknown>).id as string);
      expect(webpArtifact!.contentType).toBe("image/webp");
      expect(webpArtifact!.byteSize).toBeLessThanOrEqual(30_000);
      const dims = webp.dimensions as { width: number; height: number };
      expect(dims.width).toBe(360);

      const fixturesDir = path.join(dataDir, "fixtures");
      await mkdir(fixturesDir, { recursive: true });
      const wavPath = path.join(fixturesDir, "convert.wav");
      await makeTone(ffmpeg!.path, wavPath, 500, 0.7);
      const mp3 = await engine.convertFileTool(
        { source: { filePath: wavPath }, targetFormat: "mp3", audioBitrateKbps: 96, filename: "convert.mp3" },
        runCtx(),
      );
      expect(mp3.jobStatus).toBe("succeeded");
      const mp3Artifact = await db.getArtifact((mp3.artifact as Record<string, unknown>).id as string);
      expect(mp3Artifact!.contentType).toBe("audio/mpeg");

      const motion = await engine.motionGraphics(
        { title: "Anim", width: 320, height: 180, fps: 8, durationSeconds: 0.8, format: "mp4", style: "fade", quality: "draft" },
        runCtx(),
      );
      const videoId = (motion.artifact as Record<string, unknown>).id as string;
      const gif = await engine.convertFileTool(
        { source: { artifactId: videoId }, targetFormat: "gif", width: 240, fps: 8, filename: "anim.gif" },
        runCtx(),
      );
      expect(gif.jobStatus).toBe("succeeded");
      const gifArtifact = await db.getArtifact((gif.artifact as Record<string, unknown>).id as string);
      expect(gifArtifact!.contentType).toBe("image/gif");
      expect(gifArtifact!.byteSize).toBeGreaterThan(0);

      const frame = await engine.convertFileTool(
        { source: { artifactId: videoId }, targetFormat: "png", startSeconds: 0.2, filename: "frame.png" },
        runCtx(),
      );
      expect(frame.jobStatus).toBe("succeeded");
      const frameArtifact = await db.getArtifact((frame.artifact as Record<string, unknown>).id as string);
      expect(frameArtifact!.contentType).toBe("image/png");

      const video = await engine.convertFileTool(
        { source: { artifactId: videoId }, targetFormat: "webm", width: 240, videoCodec: "vp9", filename: "anim.webm" },
        runCtx(),
      );
      expect(video.jobStatus).toBe("succeeded");
      const videoArtifact = await db.getArtifact((video.artifact as Record<string, unknown>).id as string);
      expect(videoArtifact!.contentType).toBe("video/webm");
    } finally {
      await cleanup();
    }
  });
});

describe("local voiceover/transcription orchestration", () => {
  it("requires explicit authorization before downloading TTS/STT components", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      await expect(
        engine.voiceover({ text: "Olá mundo", provider: "local" }, runCtx()),
      ).rejects.toMatchObject({ code: "authorization_required" });
      await expect(
        engine.transcribe({ source: { dataBase64: Buffer.from("RIFF").toString("base64"), filename: "a.wav" } }, runCtx()),
      ).rejects.toMatchObject({ code: "authorization_required" });
    } finally {
      await cleanup();
    }
  });

  it("runs piper and whisper-cli orchestration end-to-end with fixture binaries", async () => {
    if (!hasFfmpeg || !platform) return;
    const tmp = await mkdtemp(path.join(os.tmpdir(), "creative-audio-test-"));
    const binDir = path.join(tmp, "bin");
    await mkdir(binDir, { recursive: true });
    const fakePiper = path.join(binDir, "piper");
    const ffmpegWhich = await runProcess("which", ["ffmpeg"], { timeoutMs: 3000 });
    const ffmpegPath = ffmpegWhich.stdout.trim() || "ffmpeg";
    await writeFile(
      fakePiper,
      `#!/bin/sh\nout=""\nwhile [ $# -gt 0 ]; do\n  case "$1" in\n    --output_file) out="$2"; shift 2;;\n    *) shift;;\n  esac\ndone\n"${ffmpegPath}" -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=330:duration=0.6" -c:a pcm_s16le "$out"\n`,
    );
    await chmod(fakePiper, 0o755);
    const fakeWhisper = path.join(binDir, "whisper-cli");
    await writeFile(
      fakeWhisper,
      `#!/bin/sh\nof=""\nwhile [ $# -gt 0 ]; do\n  case "$1" in\n    -of) of="$2"; shift 2;;\n    *) shift;;\n  esac\ndone\nprintf 'Olá, esta é uma transcrição de teste da SquadIA.\\n' > "\${of}.txt"\ncat > "\${of}.srt" <<'EOF'\n1\n00:00:00,000 --> 00:00:01,200\nOlá, esta é uma transcrição de teste da SquadIA.\nEOF\n`,
    );
    await chmod(fakeWhisper, 0o755);
    const voiceOnnx = path.join(tmp, "voice.onnx");
    const voiceJson = path.join(tmp, "voice.onnx.json");
    await writeFile(voiceOnnx, "fake-onnx");
    await writeFile(voiceJson, "{}");
    const modelFile = path.join(tmp, "ggml-tiny.bin");
    await writeFile(modelFile, "fake-model");

    const catalog: ComponentCatalogEntry[] = [
      {
        id: "piper",
        title: "Piper",
        description: "test",
        kind: "tool",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: true,
        approxBytes: 1,
        provides: ["piper"],
        platforms: { [platform]: { url: "https://example.invalid/piper.tar.gz", sha256: null, archive: "tar.gz", binaries: ["piper"] } },
      },
      {
        id: "piper-voice-pt-br-test",
        title: "Voz teste",
        description: "test",
        kind: "voice",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: false,
        approxBytes: 2,
        provides: ["piper-voice"],
        platforms: { [platform]: { url: "https://example.invalid/voice.onnx", sha256: null, archive: "files", files: [] } },
      },
      {
        id: "whisper",
        title: "whisper.cpp",
        description: "test",
        kind: "tool",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: true,
        approxBytes: 1,
        provides: ["whisper-cli"],
        platforms: { [platform]: { url: "https://example.invalid/whisper.tar.gz", sha256: null, archive: "tar.gz", binaries: ["whisper-cli"] } },
      },
      {
        id: "whisper-model-tiny",
        title: "Whisper tiny",
        description: "test",
        kind: "model",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: true,
        approxBytes: 1,
        provides: ["whisper-model"],
        platforms: { [platform]: { url: "https://example.invalid/ggml-tiny.bin", sha256: null, archive: "files", files: [] } },
      },
    ];
    const db = new MemoryCreativeDb();
    const now = new Date().toISOString();
    await db.upsertComponent({
      componentId: "piper-voice-pt-br-test",
      version: "test",
      installPath: tmp,
      installSource: "fixture",
      sha256: null,
      license: "MIT",
      status: "installed",
      metadata: { files: { "voice.onnx": voiceOnnx, "voice.onnx.json": voiceJson }, binaries: {} },
      installedAt: now,
      updatedAt: now,
    });
    await db.upsertComponent({
      componentId: "whisper-model-tiny",
      version: "test",
      installPath: tmp,
      installSource: "fixture",
      sha256: null,
      license: "MIT",
      status: "installed",
      metadata: { files: { "ggml-tiny.bin": modelFile }, binaries: {} },
      installedAt: now,
      updatedAt: now,
    });
    const { engine, host, cleanup } = await createTestEngine({
      dataDir: tmp,
      db,
      catalog,
      platform,
      env: { SQUADIA_PIPER_PATH: fakePiper, SQUADIA_WHISPER_PATH: fakeWhisper },
    });
    try {
      const voice = await engine.voiceover(
        { text: "Olá, bem-vindo à SquadIA.", language: "pt-BR", format: "mp3", filename: "narracao.mp3" },
        runCtx(),
      );
      expect(voice.jobStatus).toBe("succeeded");
      expect(voice.provider).toBe("piper");
      expect(voice.voiceId).toBe("piper-voice-pt-br-test");
      const voiceArtifact = await db.getArtifact((voice.artifact as Record<string, unknown>).id as string);
      expect(voiceArtifact!.contentType).toBe("audio/mpeg");
      expect(host.uploads.has(voiceArtifact!.attachmentId!)).toBe(true);

      const transcribed = await engine.transcribe(
        { source: { artifactId: voiceArtifact!.id }, language: "pt", filename: "transcricao" },
        runCtx(),
      );
      expect(transcribed.jobStatus).toBe("succeeded");
      expect(String(transcribed.text)).toContain("transcrição de teste");
      const artifacts = transcribed.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBe(3);
      const srt = artifacts.find((a) => String(a.filename).endsWith(".srt"));
      expect(srt).toBeTruthy();
    } finally {
      await cleanup();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
