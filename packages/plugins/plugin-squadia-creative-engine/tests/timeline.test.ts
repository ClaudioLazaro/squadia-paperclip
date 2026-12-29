import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit, setBrandKit } from "../src/brand.js";
import { runProcess } from "../src/process-runner.js";
import {
  applyEasing,
  applySceneAnimations,
  buildCuesFromScenes,
  buildStoryboard,
  normalizeStoryboard,
  storyboardSummary,
  type StoryboardScene,
  type VideoStoryboard,
} from "../src/timeline.js";
import type { SceneDocument } from "../src/scene-graph.js";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

const hasFfmpeg = await (async () => {
  const result = await runProcess("ffmpeg", ["-version"], { timeoutMs: 5000 }).catch(() => null);
  return Boolean(result && result.exitCode === 0);
})();

const HEALTH_PALETTE = { primary: "#1F4E4A", secondary: "#A7C7B8", accent: "#E0A96D", background: "#F7F4EE", surface: "#FFFFFF", text: "#16302D", muted: "#5E736F" };

async function makeTone(ffmpegPath: string, outPath: string, frequency: number, duration: number): Promise<void> {
  const result = await runProcess(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${frequency}:duration=${duration}`, "-c:a", "pcm_s16le", outPath], { timeoutMs: 20_000 });
  if (result.exitCode !== 0) throw new Error(result.stderr);
}

describe("Video storyboard & timeline engine", () => {
  it("builds a cinematic storyboard from script with synchronized narration durations, transitions and subtitles", () => {
    const brand = defaultBrandKit(COMPANY_ID);
    const plan = buildArtDirection({ companyId: COMPANY_ID, brand, segment: "health", brief: { objective: "Agendar avaliação", product: "Clínica odontológica", format: "9:16" } });
    const script = "Seu sorriso merece cuidado de verdade. Agende uma avaliação gratuita esta semana. Nossa equipe usa tecnologia digital para um atendimento confortável. Vagas limitadas para novos pacientes.";
    const storyboard = buildStoryboard({ brand, plan, title: "Sorriso novo", script, width: 1080, height: 1920, fps: 30, cta: "Agende agora" });
    expect(storyboard.schema).toBe("squadia.storyboard.v1");
    expect(storyboard.scenes.length).toBeGreaterThanOrEqual(3);
    expect(storyboard.scenes.length).toBeLessThanOrEqual(8);
    expect(storyboard.width).toBe(1080);
    expect(storyboard.height).toBe(1920);
    expect(storyboard.fps).toBe(30);
    for (const scene of storyboard.scenes) {
      expect(scene.durationSeconds).toBeGreaterThanOrEqual(1.9);
      expect(scene.narration.length).toBeGreaterThan(0);
      expect(scene.onScreen.title).toBeTruthy();
      expect(scene.shot).toBeTruthy();
      expect(["cut", "fade", "slide-left", "wipe-left"]).toContain(scene.transition);
      expect(["fade", "slide-up", "zoom"]).toContain(scene.motion);
    }
    expect(storyboard.scenes[0]!.transition).toBe("cut");
    expect(storyboard.scenes[storyboard.scenes.length - 1]!.onScreen.cta).toBe("Agende agora");
    const totalDuration = storyboard.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
    expect(storyboard.durationSeconds).toBeCloseTo(totalDuration, 1);
    expect(storyboard.subtitles.enabled).toBe(true);
    expect(storyboard.subtitles.cues.length).toBeGreaterThan(0);
    const lastCue = storyboard.subtitles.cues[storyboard.subtitles.cues.length - 1]!;
    expect(lastCue.end).toBeLessThanOrEqual(totalDuration + 0.05);
    const sorted = [...storyboard.subtitles.cues].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i]!.start).toBeGreaterThanOrEqual(sorted[i - 1]!.start);
      expect(sorted[i]!.end).toBeGreaterThan(sorted[i]!.start);
    }
    const summary = storyboardSummary(storyboard);
    expect(summary.sceneCount).toBe(storyboard.scenes.length);
    expect((summary.subtitles as Record<string, unknown>).cueCount).toBe(storyboard.subtitles.cues.length);
    // Deterministic for same inputs.
    const again = buildStoryboard({ brand, plan, title: "Sorriso novo", script, width: 1080, height: 1920, fps: 30, cta: "Agende agora" });
    expect(again.scenes.map((s) => s.durationSeconds)).toEqual(storyboard.scenes.map((s) => s.durationSeconds));
  });

  it("normalizes inline storyboards with keyframes/transitions and rebuilds subtitle cues", () => {
    const raw = {
      schema: "squadia.storyboard.v1", name: "Custom", width: 640, height: 360, fps: 12, durationSeconds: 2,
      scenes: [
        { id: "s1", title: "Abertura", narration: "Primeira frase da narração", durationSeconds: 1, transition: "cut", motion: "slide-up", animations: [{ targetId: "title", property: "x", from: 0, to: 40, startPct: 0, endPct: 100, easing: "linear" }] },
        { id: "s2", title: "Fechamento", narration: "Segunda frase", durationSeconds: 1, transition: "fade", transitionSeconds: 0.3, motion: "zoom" },
      ],
      subtitles: { enabled: true, cues: [] },
      audio: { voiceVolume: 1, musicVolume: 0.2 },
    };
    const storyboard = normalizeStoryboard(raw);
    expect(storyboard.scenes).toHaveLength(2);
    const cues = buildCuesFromScenes(storyboard.scenes);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues[0]!.start).toBe(0);
    expect(cues[cues.length - 1]!.end).toBeCloseTo(2, 1);
  });

  it("applies easing, motion and keyframes to scene layers per frame", () => {
    expect(applyEasing("linear", 0.5)).toBeCloseTo(0.5);
    expect(applyEasing("ease-out-cubic", 1)).toBeCloseTo(1);
    expect(applyEasing("ease-in", 0.5)).toBeLessThan(0.5);
    expect(applyEasing("ease-out-back", 0)).toBeCloseTo(0);
    const scene: SceneDocument = {
      schema: "squadia.scene.v1", width: 400, height: 400, background: "#FFFFFF",
      theme: { palette: HEALTH_PALETTE, fonts: { heading: "Inter", body: "Inter" } },
      layers: [
        { id: "bg", type: "shape", shape: "rect", x: 0, y: 0, width: 400, height: 400, fill: "#FFFFFF", role: "background" },
        { id: "title", type: "text", text: "Movimento", x: 20, y: 100, width: 300, height: 60, fontFamily: "Inter", fontSize: 32, fontWeight: 700, color: "#16302D" },
      ],
    };
    const mid = applySceneAnimations(scene, 0.5, "slide-up", 1, [{ targetId: "title", property: "x", from: 0, to: 100, startPct: 0, endPct: 100, easing: "linear" }]);
    const title = mid.layers.find((layer) => layer.id === "title")!;
    expect(title.x).toBeCloseTo(50, 0);
    expect(title.y).toBeCloseTo(100, 0);
    const early = applySceneAnimations(scene, 0.05, "slide-up", 1, []);
    const titleEarly = early.layers.find((layer) => layer.id === "title")!;
    expect(titleEarly.y).toBeGreaterThan(100);
    expect(titleEarly.opacity ?? 1).toBeLessThan(1);
    const start = applySceneAnimations(scene, 0.01, "fade", 1, []);
    const titleStart = start.layers.find((layer) => layer.id === "title")!;
    expect(titleStart.opacity ?? 1).toBeLessThan(0.5);
    const bg = start.layers.find((layer) => layer.id === "bg")!;
    expect(bg.opacity ?? 1).toBe(1);
  });

  it.skipIf(!hasFfmpeg)("persists a storyboard and renders a multi-scene MP4 timeline with keyframes, transitions, narration/music sync and subtitle sidecars + representative frame review", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const ffmpeg = await engine.components.resolveBinary("ffmpeg");
      expect(ffmpeg).not.toBeNull();
      await setBrandKit(db, engine.layout, COMPANY_ID, {
        name: "Clínica Sorriso", language: "pt-BR", palette: HEALTH_PALETTE,
        fonts: { heading: "DM Serif Display", body: "Inter" },
      });
      const ad = await engine.artDirectionTool({ brief: { objective: "Avaliação gratuita", product: "Clínica odontológica", format: "9:16" }, segment: "health" }, runCtx());
      const fixtures = path.join(dataDir, "fixtures");
      await mkdir(fixtures, { recursive: true });
      const narrationPath = path.join(fixtures, "narration.wav");
      const musicPath = path.join(fixtures, "music.wav");
      await makeTone(ffmpeg!.path, narrationPath, 440, 1.5);
      await makeTone(ffmpeg!.path, musicPath, 220, 0.8);
      const storyboard = await engine.videoStoryboardTool({
        artDirectionId: ad.artDirectionId,
        name: "Reel Sorriso",
        width: 360, height: 640, fps: 6,
        scenes: [
          { id: "s1", title: "Seu sorriso novo começa aqui", narration: "Seu sorriso novo começa aqui.", onScreen: { title: "Seu sorriso novo começa aqui", subtitle: "Avaliação gratuita", eyebrow: "Odontologia estética", cta: "Agende agora" }, durationSeconds: 0.8, transition: "cut", motion: "slide-up", animations: [{ targetId: "main-copy-title", property: "x", from: 0, to: 12, startPct: 0, endPct: 100, easing: "ease-out" }] },
          { id: "s2", title: "Agende sua avaliação", narration: "Agende sua avaliação gratuita esta semana.", onScreen: { title: "Agende sua avaliação", subtitle: "Vagas limitadas", cta: "Agende agora" }, durationSeconds: 0.8, transition: "fade", transitionSeconds: 0.3, motion: "zoom" },
        ],
      }, runCtx());
      expect(storyboard.storyboardId).toBeTruthy();
      expect(storyboard.version).toBe(1);
      const summary = storyboard.summary as Record<string, unknown>;
      expect(summary.sceneCount).toBe(2);
      expect((summary.subtitles as Record<string, unknown>).cueCount).toBeGreaterThanOrEqual(2);
      const listed = await engine.sceneListTool({ kind: "timeline" }, runCtx());
      expect((listed.scenes as unknown[]).length).toBe(1);

      const rendered = await engine.renderVideoTimelineTool({
        storyboardId: storyboard.storyboardId,
        narration: { filePath: narrationPath },
        music: { filePath: musicPath },
        musicVolume: 0.22,
        format: "mp4",
        quality: "draft",
        videoCodec: "h264",
        filename: "reel-sorriso.mp4",
        review: true,
      }, runCtx());
      expect(rendered.jobStatus).toBe("succeeded");
      const artifacts = rendered.artifacts as Array<Record<string, unknown>>;
      expect(artifacts.length).toBeGreaterThanOrEqual(3);
      const video = await db.getArtifact(rendered.artifact ? (rendered.artifact as Record<string, unknown>).id as string : "");
      expect(video).not.toBeNull();
      expect(video!.contentType).toBe("video/mp4");
      expect(video!.attachmentId).toBeTruthy();
      expect(Number(rendered.framesRendered)).toBeGreaterThanOrEqual(8);
      expect(Number(rendered.durationSeconds)).toBeGreaterThan(1.2);
      expect(Number(rendered.durationSeconds)).toBeLessThan(2.2);
      expect((rendered.codec as Record<string, unknown>).hardwareAccelerated).toBeDefined();
      const metadata = video!.metadata as Record<string, unknown>;
      expect(metadata.renderer).toBe("scene-graph-timeline-v1");
      expect((metadata.audioTracks as Record<string, unknown>).narration).toBe(true);
      expect((metadata.audioTracks as Record<string, unknown>).music).toBe(true);
      expect((metadata.storyboard as Record<string, unknown>).sceneCount).toBe(2);
      const validation = await engine.validateArtifactTool({ source: { artifactId: video!.id }, expected: { width: 360, height: 640, minDurationSeconds: 1.2, maxDurationSeconds: 2.2, audioRequired: true } }, runCtx());
      const checks = validation.checks as Array<{ id: string; status: string }>;
      expect(checks.find((c) => c.id === "video_stream")?.status).toBe("pass");
      expect(checks.find((c) => c.id === "audio_stream")?.status).toBe("pass");
      expect(validation.passed).toBe(true);
      const srtArtifact = artifacts.find((a) => String(a.filename).endsWith(".srt"));
      const vttArtifact = artifacts.find((a) => String(a.filename).endsWith(".vtt"));
      expect(srtArtifact).toBeTruthy();
      expect(vttArtifact).toBeTruthy();
      const srtRow = await db.getArtifact(String(srtArtifact!.id));
      const srtContent = await readFile(srtRow!.filePath, "utf8");
      expect(srtContent).toMatch(/-->|\d\d:\d\d:\d\d/);
      expect(srtContent.toLowerCase()).toContain("sorriso");
      const review = rendered.visualReview as Record<string, unknown>;
      expect(review).toBeTruthy();
      expect((review.methods as Record<string, unknown>).multimodal).toBe("unavailable");
      expect(Number(review.analyzedFrames)).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(review.criticalFailures)).toBe(true);
      expect(db.visualReviews.size).toBeGreaterThanOrEqual(1);
    } finally {
      await cleanup();
    }
  });

  it.skipIf(!hasFfmpeg)("renders a timeline from inline storyboard without audio and burns subtitles when available", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const ad = await engine.artDirectionTool({ brief: { objective: "Campanha", product: "Produto", format: "1:1" }, segment: "tech" }, runCtx());
      const storyboard: VideoStoryboard = buildStoryboard({
        brand: defaultBrandKit(COMPANY_ID),
        plan: buildArtDirection({ companyId: COMPANY_ID, brand: defaultBrandKit(COMPANY_ID), segment: "tech", brief: { objective: "Campanha", product: "Produto", format: "1:1" } }),
        name: "Inline",
        width: 320, height: 320, fps: 4,
        scenes: [{ id: "s1", title: "Lançamento", narration: "Conheça a nova plataforma.", durationSeconds: 0.5, transition: "cut", motion: "none" }],
        artDirectionId: ad.artDirectionId as string,
      });
      const rendered = await engine.renderVideoTimelineTool({ storyboard, format: "webm", quality: "draft", review: false, filename: "inline.webm" }, runCtx());
      expect(rendered.jobStatus).toBe("succeeded");
      const artifact = await db.getArtifact((rendered.artifact as Record<string, unknown>).id as string);
      expect(artifact!.contentType).toBe("video/webm");
      const probe = await engine.validateArtifactTool({ source: { artifactId: artifact!.id }, expected: { width: 320, height: 320, minDurationSeconds: 0.3, maxDurationSeconds: 1.0 } }, runCtx());
      expect(probe.kind).toBe("video");
      const videoCheck = (probe.checks as Array<{ id: string; status: string }>).find((c) => c.id === "video_stream")?.status;
      expect(videoCheck).toBe("pass");
    } finally {
      await cleanup();
    }
  });
});
