import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  blenderSceneSummary,
  encodeBlenderAnimationFrames,
  normalizeBlenderScene,
  runBlenderOperation,
} from "../src/blender.js";
import { COMPONENT_CATALOG, ComponentManager, findOnPath, resolvePlatformKey } from "../src/components.js";
import { COMPANY_ID, createTestEngine, runCtx } from "./helpers.js";

const FAKE_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAvElEQVR4nOXOMQEAIAzAsCqYWoTgmMnIwZE/zbnvZ+mAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YCWDmjpgJYOaOmAlg5o6YC2BocR8MjHOs0AAAAASUVORK5CYII=";

const FAKE_BLENDER = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
function arg(name) {
  const index = args.indexOf("--" + name);
  return index >= 0 ? args[index + 1] : undefined;
}
const specPath = arg("spec");
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const inputs = fs.existsSync("inputs") ? fs.readdirSync("inputs") : [];
fs.writeFileSync(path.join(process.cwd(), "fake-invocation.json"), JSON.stringify({
  args,
  cwd: process.cwd(),
  spec,
  inputs,
  scriptPresent: fs.existsSync("build_scene.py"),
}, null, 2));
const mode = arg("mode");
const png = Buffer.from(${JSON.stringify(FAKE_PNG_BASE64)}, "base64");
if (mode === "still") {
  const out = arg("output");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, png);
} else if (mode === "animation") {
  const out = arg("output");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "frame_0001.png"), png);
  fs.writeFileSync(path.join(out, "frame_0002.png"), png);
} else if (mode === "export") {
  const out = arg("export");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, "FAKE-BLENDER-" + (arg("export-format") || "bin"));
}
console.log("SQUADIA_BLENDER_RESULT:" + JSON.stringify({ mode, engine: spec.engine, files: ["fake"] }));
`;

function baseScene() {
  return {
    name: "Produto 3D",
    engine: "BLENDER_EEVEE_NEXT",
    device: "CPU",
    resolution: { width: 512, height: 512 },
    samples: 16,
    transparent: false,
    world: { color: "#0B101C", strength: 0.6 },
    camera: { location: [4, -4, 3], target: [0, 0, 0.5], lens: 50 },
    objects: [
      {
        name: "Caixa",
        type: "cube",
        location: [0, 0, 0.5],
        dimensions: [1, 1, 1],
        material: { name: "Cartão", baseColor: "#E8D8B8", roughness: 0.6, metallic: 0 },
        bevel: { width: 0.04, segments: 2 },
        keyframes: [
          { frame: 1, rotation: [0, 0, 0], location: [0, 0, 0.5] },
          { frame: 24, rotation: [0, 0, 90], location: [0.2, 0, 0.6], easing: "ease-in-out" },
        ],
      },
      { name: "Esfera", type: "sphere", location: [1.4, 0, 0.5], scale: [0.8, 0.8, 0.8], material: { baseColor: "#22D3EE", metallic: 0.2, roughness: 0.25 } },
      { name: "Plano", type: "plane", location: [0, 0, 0], scale: [8, 8, 1] },
    ],
    lights: [
      { name: "Key", type: "area", location: [3, -3, 5], target: [0, 0, 0.5], energy: 500, size: 3, color: "#FFFFFF" },
      { name: "Rim", type: "point", location: [-2, 2, 3], energy: 150, color: "#F59E0B" },
    ],
    animation: { fps: 24, durationSeconds: 1 },
    render: { format: "PNG", quality: 90, frame: 12 },
  };
}

async function makeFakeBlender(): Promise<{ dir: string; binary: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "fake-blender-"));
  const binary = path.join(dir, "blender");
  await writeFile(binary, FAKE_BLENDER, "utf8");
  await chmod(binary, 0o755);
  return {
    dir,
    binary,
    cleanup: async () => { await rm(dir, { recursive: true, force: true }); },
  };
}

async function findFile(root: string, name: string): Promise<string | null> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isFile() && entry.name === name) return full;
    if (entry.isDirectory()) {
      const nested = await findFile(full, name);
      if (nested) return nested;
    }
  }
  return null;
}

describe("Blender headless structured integration", () => {
  it("exposes an authorized, checksum-pinned Blender 4.2 LTS component for Linux/Windows/macOS", async () => {
    const entry = COMPONENT_CATALOG.find((component) => component.id === "blender");
    expect(entry).toBeTruthy();
    expect(entry!.kind).toBe("runtime");
    expect(entry!.requiresAuthorization).toBe(true);
    expect(entry!.heavy).toBe(true);
    expect(entry!.license).toContain("GPL-3.0");
    expect(entry!.homepage).toBe("https://www.blender.org/");
    for (const platform of ["linux-x64", "win32-x64", "darwin-arm64", "darwin-x64"] as const) {
      const download = entry!.platforms[platform];
      expect(download, platform).toBeTruthy();
      expect(download!.url.startsWith("https://download.blender.org/release/Blender4.2/")).toBe(true);
      expect(download!.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(download!.size).toBeGreaterThan(300_000_000);
      expect(download!.binaries).toEqual(["blender"]);
    }
    expect(entry!.platforms["darwin-arm64"]!.archive).toBe("dmg");

    const tmp = await mkdtemp(path.join(os.tmpdir(), "blender-catalog-"));
    try {
      const manager = new ComponentManager({ layout: (await import("../src/paths.js")).layoutFor(tmp), platform: "linux-x64", autoInstallEssential: false });
      const status = await manager.status();
      const blender = status.find((item) => item.id === "blender")!;
      expect(blender.platformSupported).toBe(true);
      expect(blender.installed).toBe(false);
      expect(blender.requiresAuthorization).toBe(true);
      await expect(manager.installComponent("blender", { authorize: false })).rejects.toMatchObject({ code: "authorization_required" });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("validates scene specs, limits animation frames and reports summaries", () => {
    const normalized = normalizeBlenderScene(baseScene());
    expect(normalized.objects).toHaveLength(3);
    expect(normalized.camera?.lens).toBe(50);
    expect(normalized.animation.frameEnd).toBe(24);
    expect(normalized.render.frame).toBe(12);
    const summary = blenderSceneSummary(baseScene());
    expect(summary).toMatchObject({ engine: "BLENDER_EEVEE_NEXT", objects: 3, lights: 2, animatedFrames: 24, fps: 24 });
    expect(() => normalizeBlenderScene({ objects: [{ name: "Mesh ruim", type: "mesh", vertices: [[0, 0, 0]], faces: [] }] })).toThrow(/mesh/i);
    expect(() => normalizeBlenderScene({ world: "x", objects: [{ type: "import", name: "x" }] })).toThrow(/importSource/);
    const clamped = normalizeBlenderScene({ animation: { durationSeconds: 60, frameEnd: 100000 } });
    expect(clamped.animation.frameEnd).toBeLessThanOrEqual(1800);
  });

  it("fails with actionable component_required when Blender is not installed", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "blender-missing-"));
    try {
      const layout = (await import("../src/paths.js")).layoutFor(tmp);
      const manager = new ComponentManager({ layout, platform: "linux-x64", autoInstallEssential: false, env: { ...process.env, SQUADIA_BLENDER_PATH: "" } });
      const workDir = path.join(tmp, "work");
      await import("node:fs/promises").then((fs) => fs.mkdir(workDir, { recursive: true }));
      await expect(runBlenderOperation({
        companyId: COMPANY_ID,
        operation: "still",
        scene: baseScene(),
        components: manager,
        workDir,
      })).rejects.toMatchObject({ code: "component_required", details: expect.objectContaining({ componentId: "blender" }) });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("runs isolated headless render with real asset copying and hardened flags (mock Blender binary)", async () => {
    const fake = await makeFakeBlender();
    const { engine, db, dataDir, cleanup } = await createTestEngine({ env: { SQUADIA_BLENDER_PATH: fake.binary } });
    try {
      const modelBytes = Buffer.from("FAKE-GLB-MODEL-CONTENT");
      const modelAsset = await engine.assetLibrarySave(
        { kind: "3d-model", name: "Modelo oficial", bytesBase64: modelBytes.toString("base64"), filename: "modelo.glb", contentType: "model/gltf-binary" },
        runCtx(),
      );
      const textureBytes = Buffer.from(FAKE_PNG_BASE64, "base64");
      const textureAsset = await engine.assetLibrarySave(
        { kind: "texture", name: "Textura madeira", bytesBase64: textureBytes.toString("base64"), filename: "madeira.png", contentType: "image/png" },
        runCtx(),
      );
      const scene = {
        ...baseScene(),
        objects: [
          ...baseScene().objects,
          {
            name: "Importado",
            type: "import",
            importFormat: "glb",
            importSource: { assetId: modelAsset.assetId },
            location: [0, 1, 0],
            scale: [1, 1, 1],
          } as Record<string, unknown>,
        ],
      };
      (scene.objects[0] as Record<string, unknown>).material = {
        ...(scene.objects[0] as { material: Record<string, unknown> }).material,
        texture: { assetId: textureAsset.assetId },
      };

      const rendered = await engine.blenderRender({ scene, operation: "still", outputFormat: "png", name: "Render produto", filename: "produto.png" }, runCtx());
      const artifact = rendered.artifact as Record<string, unknown>;
      expect(artifact.contentType).toBe("image/png");
      expect(artifact.filename).toBe("produto.png");
      const storedArtifact = db.artifacts.get(String(artifact.id))!;
      expect(storedArtifact.metadata).toMatchObject({ tool: "creative_blender_render", blender: true, operation: "still" });
      const asset = rendered.asset as Record<string, unknown>;
      expect(asset.kind).toBe("image");
      expect(asset.provenance).toMatchObject({ source: "blender", tool: "creative_blender_render", operation: "still" });
      expect(asset.status).toBe("draft");
      expect(rendered.engine).toBe("BLENDER_EEVEE_NEXT");

      // Inspect the isolated workspace actually used by the fake binary.
      const invocationPath = await findFile(path.join(dataDir, "jobs"), "fake-invocation.json");
      expect(invocationPath).toBeTruthy();
      const invocation = JSON.parse(await readFile(invocationPath!, "utf8")) as {
        args: string[];
        cwd: string;
        spec: Record<string, unknown>;
        inputs: string[];
        scriptPresent: boolean;
      };
      expect(invocation.args).toEqual(expect.arrayContaining(["-b", "--factory-startup", "--disable-autoexec", "-noaudio", "--python-exit-code", "1"]));
      expect(invocation.cwd).toContain(path.join(dataDir, "jobs"));
      expect(invocation.cwd).not.toBe(process.cwd());
      expect(invocation.scriptPresent).toBe(true);
      expect(invocation.inputs.length).toBeGreaterThanOrEqual(2);
      const specObjects = invocation.spec.objects as Array<Record<string, unknown>>;
      const imported = specObjects.find((object) => object.type === "import")!;
      expect(String(imported.import_path)).toMatch(/^inputs\//);
      expect(JSON.stringify(invocation.spec)).not.toContain(String(dataDir));
      expect(JSON.stringify(invocation.spec)).not.toContain(modelAsset.assetId as string);
      const workspaceInput = path.join(invocation.cwd, String(imported.import_path));
      expect((await readFile(workspaceInput)).equals(modelBytes)).toBe(true);
      const firstMaterial = specObjects[0]!.material as Record<string, unknown>;
      expect(String(firstMaterial.texture_path)).toMatch(/^inputs\//);
      const scriptText = await readFile(path.join(invocation.cwd, "build_scene.py"), "utf8");
      expect(scriptText).toContain("SQUADIA_BLENDER_RESULT");
      expect(scriptText).toContain("read_factory_settings");
    } finally {
      await cleanup();
      await fake.cleanup();
    }
  }, 60_000);

  it("exports .blend/GLB and renders animation frames encoded by FFmpeg", async () => {
    const fake = await makeFakeBlender();
    const { engine, db, cleanup } = await createTestEngine({ env: { SQUADIA_BLENDER_PATH: fake.binary } });
    try {
      const exported = await engine.blenderExport({ scene: baseScene(), format: "glb", filename: "produto.glb", name: "Produto GLB" }, runCtx());
      const artifact = exported.artifact as Record<string, unknown>;
      expect(artifact.contentType).toBe("model/gltf-binary");
      expect(artifact.filename).toBe("produto.glb");
      const stored = db.artifacts.get(String(artifact.id))!;
      expect(await readFile(stored.filePath, "utf8")).toBe("FAKE-BLENDER-glb");
      expect((exported.asset as Record<string, unknown>).kind).toBe("3d-model");
      expect((exported.asset as Record<string, unknown>).provenance).toMatchObject({ source: "blender", exportFormat: "glb" });

      const blend = await engine.blenderExport({ scene: baseScene(), format: "blend", filename: "cena.blend", saveToLibrary: false }, runCtx());
      expect((blend.artifact as Record<string, unknown>).contentType).toBe("application/x-blender");
      expect(db.artifacts.get(String((blend.artifact as Record<string, unknown>).id))!.filename).toBe("cena.blend");

      const ffmpegPath = await findOnPath(["ffmpeg"]);
      if (ffmpegPath) {
        const animation = await engine.blenderRender({ scene: baseScene(), operation: "animation", filename: "produto.mp4", name: "Animação produto" }, runCtx());
        expect((animation.artifact as Record<string, unknown>).contentType).toBe("video/mp4");
        expect(animation.frames).toBe(2);
        expect((animation.asset as Record<string, unknown>).kind).toBe("video");
        const videoPath = db.artifacts.get(String((animation.artifact as Record<string, unknown>).id))!.filePath;
        const bytes = await readFile(videoPath);
        expect(bytes.length).toBeGreaterThan(200);
        expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
      }
    } finally {
      await cleanup();
      await fake.cleanup();
    }
  }, 120_000);

  it("encodes numbered Blender frames via FFmpeg when available", async () => {
    const ffmpegPath = await findOnPath(["ffmpeg"]);
    if (!ffmpegPath) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "blender-frames-"));
    try {
      const framesDir = path.join(dir, "frames");
      await import("node:fs/promises").then((fs) => fs.mkdir(framesDir, { recursive: true }));
      const png = Buffer.from(FAKE_PNG_BASE64, "base64");
      // Use a real 64x64 PNG so libx264 accepts the frames.
      const sharp = (await import("sharp")).default;
      const realPng = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 14, g: 116, b: 144, alpha: 1 } } }).png().toBuffer();
      void png;
      await writeFile(path.join(framesDir, "frame_0001.png"), realPng);
      await writeFile(path.join(framesDir, "frame_0002.png"), realPng);
      const layout = (await import("../src/paths.js")).layoutFor(dir);
      const manager = new ComponentManager({ layout, platform: resolvePlatformKey(), autoInstallEssential: false });
      const out = path.join(dir, "out.mp4");
      const encoded = await encodeBlenderAnimationFrames(
        [path.join(framesDir, "frame_0001.png"), path.join(framesDir, "frame_0002.png")],
        out,
        24,
        manager,
        { workDir: dir },
      );
      expect(encoded.frames).toBe(2);
      expect(encoded.bytes).toBeGreaterThan(200);
      const bytes = await readFile(out);
      expect(bytes.subarray(4, 8).toString("ascii")).toBe("ftyp");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
