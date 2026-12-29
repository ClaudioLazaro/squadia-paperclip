import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { findOnPath } from "../src/components.js";
import { COMPANY_ID, FakeHost, createTestEngine, runCtx } from "./helpers.js";

describe("Creative Studio agent tools (engine integration)", () => {
  it("creates, saves, edits layers, versions, restores, archives and deletes projects", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const created = await engine.studioProjectCreate(
        {
          name: "Lançamento",
          kind: "story",
          clientId: "cliente-a",
          campaignId: "campanha-1",
          palette: { primary: "#0E7490", accent: "#F59E0B", background: "#082F49", text: "#F0F9FF" },
        },
        runCtx(),
      );
      const project = created.project as Record<string, unknown>;
      expect(project.name).toBe("Lançamento");
      expect(project.kind).toBe("story");
      expect(project.width).toBe(1080);
      expect(project.height).toBe(1920);
      expect(project.version).toBe(1);
      expect((created.summary as Record<string, unknown>).layerCount).toBeGreaterThanOrEqual(3);
      expect([...db.studioVersions].filter((version) => version.projectId === project.id)).toHaveLength(1);

      const projectId = String(project.id);
      const added = await engine.studioLayerEdit(
        {
          projectId,
          action: "add",
          layer: {
            id: "oferta",
            name: "Selo de oferta",
            type: "rect",
            x: 80,
            y: 900,
            width: 400,
            height: 110,
            radius: 55,
            fill: "#F59E0B",
            keyframes: [
              { property: "opacity", timeMs: 0, value: 0, easing: "ease-out" },
              { property: "opacity", timeMs: 600, value: 1, easing: "ease-in-out" },
            ],
          },
        },
        runCtx(),
      );
      expect(added.layerId).toBe("oferta");
      expect(added.version).toBe(2);
      const updated = await engine.studioLayerEdit(
        { projectId, action: "update", layerId: "oferta", patch: { x: 120, keyframe: { property: "rotation", timeMs: 0, value: 0 } } },
        runCtx(),
      );
      expect((updated.layer as Record<string, unknown>).x).toBe(120);
      expect(((updated.layer as Record<string, unknown>).keyframes as unknown[]).length).toBe(3);
      expect(updated.version).toBe(3);

      const saved = await engine.studioProjectSave(
        { projectId, name: "Lançamento revisado", background: "#000814", note: "ajuste de fundo" },
        runCtx(),
      );
      expect(saved.version).toBe(4);
      expect((saved.project as Record<string, unknown>).name).toBe("Lançamento revisado");

      const versionList = await engine.studioVersionTool({ projectId, action: "list" }, runCtx());
      expect((versionList.versions as unknown[]).length).toBe(4);
      const restored = await engine.studioVersionTool({ projectId, action: "restore", version: 1 }, runCtx());
      expect(restored.version).toBe(5);
      expect(restored.restoredFrom).toBe(1);
      const restoredDoc = restored.document as { name: string; layers: Array<{ id: string }> };
      expect(restoredDoc.name).toBe("Lançamento");
      expect(restoredDoc.layers.some((layer) => layer.id === "oferta")).toBe(false);

      const got = await engine.studioProjectGet(COMPANY_ID, { projectId });
      expect((got.versions as unknown[]).length).toBe(5);
      expect((got.project as Record<string, unknown>).version).toBe(5);

      const list = await engine.studioProjectList(COMPANY_ID, { clientId: "cliente-a", campaignId: "campanha-1", kind: "story", search: "Lanç" });
      expect((list.projects as unknown[]).length).toBe(1);
      expect((await engine.studioProjectList(COMPANY_ID, { clientId: "outro" })).projects).toEqual([]);

      const archived = await engine.studioProjectDelete({ projectId, archive: true }, runCtx());
      expect(archived.archived).toBe(true);
      expect((archived.project as Record<string, unknown>).status).toBe("archived");
      const deleted = await engine.studioProjectDelete({ projectId }, runCtx());
      expect(deleted.deleted).toBe(true);
      await expect(engine.studioProjectGet(COMPANY_ID, { projectId })).rejects.toMatchObject({ code: "studio_project_not_found" });
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("renders stills with library assets, updates thumbnail, and exports OTIO for re-import", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const logoPng = await sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 245, g: 184, b: 75, alpha: 1 } } }).png().toBuffer();
      const logo = await engine.assetLibrarySave(
        { kind: "logo", name: "Logo oficial", bytesBase64: logoPng.toString("base64"), filename: "logo.png", contentType: "image/png", approved: true },
        runCtx(),
      );
      const created = await engine.studioProjectCreate(
        {
          name: "Anúncio com logo",
          kind: "ad",
          width: 800,
          height: 800,
          layers: [
            { id: "bg", name: "Fundo", type: "rect", x: 0, y: 0, width: 800, height: 800, fill: "linear-gradient(160deg, #082F49 0%, #0E7490 100%)" },
            { id: "logo", name: "Logo", type: "image", x: 60, y: 60, width: 300, height: 100, source: { assetId: logo.assetId }, fit: "contain" },
            { id: "title", name: "Título", type: "text", x: 60, y: 360, width: 680, height: 160, text: "Oferta de verão", fontFamily: "Poppins", fontSize: 78, fontWeight: 700, color: "#F0F9FF" },
            { id: "star", name: "Estrela", type: "star", x: 600, y: 560, width: 120, height: 120, fill: "#F59E0B", sides: 7 },
          ],
        },
        runCtx(),
      );
      const projectId = String((created.project as Record<string, unknown>).id);
      const rendered = await engine.studioRender({ projectId, format: "png", filename: "anuncio.png", saveToLibrary: true, timeMs: 0 }, runCtx());
      expect(rendered.missingAssets).toEqual([]);
      expect(rendered.missingFonts).toEqual([]);
      expect(rendered.width).toBe(800);
      expect(rendered.height).toBe(800);
      const artifact = rendered.artifact as Record<string, unknown>;
      expect(artifact.filename).toBe("anuncio.png");
      expect(artifact.contentType).toBe("image/png");
      const stored = db.artifacts.get(String(artifact.id))!;
      const meta = await sharp(await readFile(stored.filePath)).metadata();
      expect(meta.width).toBe(800);
      expect(meta.height).toBe(800);
      const savedAsset = rendered.asset as Record<string, unknown>;
      expect(savedAsset.kind).toBe("image");
      expect(savedAsset.provenance).toMatchObject({ source: "studio", studioProjectId: projectId });
      const row = await db.getStudioProject(projectId);
      expect(row!.thumbnailArtifactId).toBe(String(artifact.id));
      expect(row!.status).toBe("rendered");

      const scaled = await engine.studioRender({ projectId, format: "jpeg", quality: 0.8, scale: 0.25, filename: "thumb.jpg", saveToLibrary: false }, runCtx());
      expect(scaled.width).toBe(200);
      expect(scaled.contentType).toBe("image/jpeg");
      expect((await sharp(await readFile(db.artifacts.get(String((scaled.artifact as Record<string, unknown>).id))!.filePath)).metadata()).format).toBe("jpeg");

      const exported = await engine.studioOtioExport({ projectId, registerArtifact: true, filename: "anuncio.otio" }, runCtx());
      expect(exported.otio).toMatchObject({ OTIO_SCHEMA: "Timeline.1" });
      expect((exported.summary as Record<string, unknown>).clipCount).toBe(4);
      const otioArtifact = exported.artifact as Record<string, unknown>;
      expect(otioArtifact.filename).toBe("anuncio.otio");
      expect(otioArtifact.contentType).toBe("application/json");
      const otioFile = db.artifacts.get(String(otioArtifact.id))!.filePath;
      expect(JSON.parse(await readFile(otioFile, "utf8")).OTIO_SCHEMA).toBe("Timeline.1");

      const imported = await engine.studioOtioImport({ source: { artifactId: otioArtifact.id }, name: "Anúncio importado" }, runCtx());
      expect(imported.projectId).toBeTruthy();
      const importedRow = await db.getStudioProject(String(imported.projectId));
      expect(importedRow!.name).toBe("Anúncio importado");
      const importedDoc = importedRow!.document as { layers: Array<{ id: string; type: string; text?: string; source?: Record<string, unknown> }> };
      expect(importedDoc.layers.find((layer) => layer.id === "title")!.text).toBe("Oferta de verão");
      expect(importedDoc.layers.find((layer) => layer.id === "logo")!.source).toMatchObject({ assetId: logo.assetId });
      expect(importedDoc.layers.find((layer) => layer.id === "star")!.type).toBe("star");
    } finally {
      await cleanup();
    }
  }, 60_000);

  it("exports video from Studio when FFmpeg is available", async () => {
    const ffmpegPath = await findOnPath(["ffmpeg"]);
    if (!ffmpegPath) return;
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const created = await engine.studioProjectCreate(
        {
          name: "Clipe",
          kind: "video",
          width: 320,
          height: 240,
          fps: 10,
          durationMs: 500,
          background: "#082F49",
          layers: [
            { id: "box", name: "Caixa", type: "rect", x: 20, y: 40, width: 120, height: 120, fill: "#F59E0B", keyframes: [{ property: "x", timeMs: 0, value: 20, easing: "linear" }, { property: "x", timeMs: 500, value: 180, easing: "linear" }] },
            { id: "title", name: "Título", type: "text", x: 20, y: 170, width: 280, height: 50, text: "Clipe teste", fontFamily: "Inter", fontSize: 28, fontWeight: 700, color: "#F0F9FF" },
          ],
        },
        runCtx(),
      );
      const projectId = String((created.project as Record<string, unknown>).id);
      const result = await engine.studioRender({ projectId, exportVideo: true, durationMs: 500, fps: 10, filename: "clipe.mp4", saveToLibrary: false }, runCtx());
      expect(result.contentType).toBe("video/mp4");
      expect(result.frames).toBe(5);
      const stored = db.artifacts.get(String((result.artifact as Record<string, unknown>).id))!;
      const info = await stat(stored.filePath);
      expect(info.size).toBeGreaterThan(500);
      const bytes = await readFile(stored.filePath);
      expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
      expect(stored.metadata).toMatchObject({ studio: true, studioProjectId: projectId, frames: 5, fps: 10, durationMs: 500 });
    } finally {
      await cleanup();
    }
  }, 120_000);

  it("muxes multiple audio tracks with offset/volume/fades into exported video", async () => {
    const ffmpegPath = await findOnPath(["ffmpeg"]);
    const ffprobePath = await findOnPath(["ffprobe"]);
    if (!ffmpegPath || !ffprobePath) return;
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const wav = (seconds: number, freq: number): Buffer => {
        const sampleRate = 8000;
        const samples = Math.floor(seconds * sampleRate);
        const dataSize = samples * 2;
        const buffer = Buffer.alloc(44 + dataSize);
        buffer.write("RIFF", 0, "ascii"); buffer.writeUInt32LE(36 + dataSize, 4); buffer.write("WAVE", 8, "ascii");
        buffer.write("fmt ", 12, "ascii"); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
        buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
        buffer.write("data", 36, "ascii"); buffer.writeUInt32LE(dataSize, 40);
        for (let i = 0; i < samples; i += 1) buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 6000), 44 + i * 2);
        return buffer;
      };
      const voice = await engine.assetLibrarySave({ kind: "audio", name: "Narração", bytesBase64: wav(0.4, 440).toString("base64"), filename: "voice.wav", contentType: "audio/wav", approved: true }, runCtx());
      const music = await engine.assetLibrarySave({ kind: "audio", name: "Trilha", bytesBase64: wav(0.5, 220).toString("base64"), filename: "music.wav", contentType: "audio/wav", approved: true }, runCtx());
      const created = await engine.studioProjectCreate({
        name: "Clipe com áudio",
        kind: "video",
        width: 160,
        height: 120,
        fps: 10,
        durationMs: 500,
        background: "#082F49",
        layers: [{ id: "box", type: "rect", x: 20, y: 20, width: 60, height: 60, fill: "#F59E0B" }],
        audio: [
          { id: "voice", name: "Narração", source: { assetId: voice.assetId }, startMs: 0, endMs: 400, volume: 0.9, fadeInMs: 40, fadeOutMs: 60 },
          { id: "music", name: "Trilha", source: { assetId: music.assetId }, startMs: 100, endMs: 500, volume: 0.35, fadeInMs: 30, fadeOutMs: 80 },
        ],
      }, runCtx());
      const projectId = String((created.project as Record<string, unknown>).id);
      const result = await engine.studioRender({ projectId, exportVideo: true, durationMs: 500, fps: 10, filename: "clipe-audio.mp4", saveToLibrary: false }, runCtx());
      expect(result.audioMuxed).toBe(true);
      expect(result.frames).toBe(5);
      const stored = db.artifacts.get(String((result.artifact as Record<string, unknown>).id))!;
      const probe = execFileSync(ffprobePath, ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", stored.filePath], { encoding: "utf8" });
      expect(probe).toContain("video");
      expect(probe).toContain("audio");
    } finally {
      await cleanup();
    }
  }, 120_000);

  it("reports hardware, capabilities, Studio/Blender status and recommends engines by goal/hardware/budget", async () => {
    const config = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      maxCostCentsPerJob: 0,
      providers: [
        { id: "fal", kind: "image", type: "fal", secretRef: { type: "secret_ref", secretId: "fal-key" }, costPerCallCents: 15 },
      ],
    };
    const host = new FakeHost({ configs: { [COMPANY_ID]: config }, secrets: { "fal-key": "x" } });
    const { engine, cleanup } = await createTestEngine({ host });
    try {
      const info = await engine.systemInfo(COMPANY_ID);
      expect(info.engineVersion).toBe("0.3.0");
      expect(info.hardware).toMatchObject({ platform: process.platform, arch: process.arch });
      expect((info.capabilityReport as Record<string, unknown>).capabilities).toBeTruthy();
      expect(info.studio).toMatchObject({ renderer: "skia (@napi-rs/canvas)", otio: expect.stringContaining("Timeline.1") });
      expect(info.blender).toHaveProperty("available");
      expect((info.gatewayProviders as unknown[]).length).toBeGreaterThanOrEqual(1);

      const photo = await engine.recommendEngine(COMPANY_ID, { goal: "foto publicitária realista de produto com logotipo exato", preserveProduct: true, preserveLogo: true, budgetCents: 10 });
      const photoRecs = photo.recommendations as Array<Record<string, unknown>>;
      expect(photoRecs.some((rec) => rec.engine === "fal" && rec.availability === "needs_authorization_or_budget" && String(rec.reason).includes("fidelidade"))).toBe(true);
      expect(photoRecs.some((rec) => rec.engine === "studio" && rec.mode === "local_deterministic" && String(rec.reason).includes("fidelidade"))).toBe(true);

      const threeD = await engine.recommendEngine(COMPANY_ID, { goal: "render 3D de produto em Blender com animação" });
      const recs3d = threeD.recommendations as Array<Record<string, unknown>>;
      expect(recs3d[0]).toMatchObject({ engine: "blender", availability: "requires_component_install" });
      expect((threeD.analysis as Record<string, unknown>).needs3d).toBe(true);
      expect(threeD.decisionRules as string[]).toEqual(expect.arrayContaining([expect.stringContaining("Blender")]));

      const video = await engine.recommendEngine(COMPANY_ID, { goal: "vídeo institucional animado para redes sociais", quality: "high" });
      const recsVideo = video.recommendations as Array<Record<string, unknown>>;
      expect(recsVideo.some((rec) => rec.engine === "studio+ffmpeg" && rec.mode === "local_studio_video")).toBe(true);

      const draft = await engine.recommendEngine(COMPANY_ID, { goal: "banner promocional", quality: "draft" });
      expect((draft.recommendations as Array<Record<string, unknown>>)[0]).toMatchObject({ engine: "studio", mode: "local_deterministic" });
    } finally {
      await cleanup();
    }
  }, 60_000);
});
