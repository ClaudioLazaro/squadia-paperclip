import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { COMPONENT_CATALOG, ComponentManager, resolvePlatformKey } from "../src/components.js";
import { ensureLayout, layoutFor } from "../src/paths.js";
import { COMPANY_ID, createTestEngine, nowForTest, runCtx } from "./helpers.js";

describe("managed ComfyUI runtime component", () => {
  it("declares pinned uv + ComfyUI archive hashes for all six platforms with authorization required", async () => {
    const entry = COMPONENT_CATALOG.find((component) => component.id === "comfyui");
    expect(entry).toBeTruthy();
    expect(entry!.kind).toBe("runtime");
    expect(entry!.installer).toBe("comfyui");
    expect(entry!.requiresAuthorization).toBe(true);
    expect(entry!.heavy).toBe(true);
    expect(entry!.license).toContain("GPL-3.0");
    expect(entry!.approxBytes).toBeGreaterThan(1_000_000_000);
    for (const platform of ["linux-x64", "linux-arm64", "win32-x64", "win32-arm64", "darwin-arm64", "darwin-x64"] as const) {
      const download = entry!.platforms[platform];
      expect(download, platform).toBeTruthy();
      const runtime = download!.runtime!;
      expect(runtime.kind).toBe("comfyui");
      if (runtime.kind !== "comfyui") throw new Error("expected comfyui runtime");
      expect(runtime.uv.url.startsWith("https://github.com/astral-sh/uv/releases/download/0.14.0/")).toBe(true);
      expect(runtime.uv.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(runtime.uv.size).toBeGreaterThan(10_000_000);
      expect(runtime.comfy.url).toContain("codeload.github.com/comfyanonymous/ComfyUI/zip/b4856d12a93d5521c5722d80b903a47550947e9a");
      expect(runtime.comfy.sha256).toBe("f52eb1352e7813169ee143a18cf2b3198a30708f58cb25dd7e619ad77557f2f7");
      expect(runtime.comfy.commit).toBe("b4856d12a93d5521c5722d80b903a47550947e9a");
    }
    const tmp = await mkdtemp(path.join(os.tmpdir(), "comfyui-catalog-"));
    try {
      await ensureLayout(layoutFor(tmp));
      const manager = new ComponentManager({ layout: layoutFor(tmp), platform: "linux-x64", autoInstallEssential: false });
      await expect(manager.installComponent("comfyui", { authorize: false })).rejects.toMatchObject({ code: "authorization_required" });
      const catalog = await manager.status();
      const comfy = catalog.find((item) => item.id === "comfyui")!;
      expect(comfy.platformSupported).toBe(true);
      expect(comfy.requiresAuthorization).toBe(true);
      expect(comfy.approxBytes).toBe(entry!.approxBytes);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("auto-starts an installed managed ComfyUI launcher and exposes it as a multimodal provider", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "managed-comfy-"));
    const png = await sharp({ create: { width: 48, height: 48, channels: 4, background: { r: 245, g: 158, b: 11, alpha: 1 } } }).png().toBuffer();
    const launcher = path.join(dir, process.platform === "win32" ? "start-comfyui.bat" : "start-comfyui.sh");
    const script = `#!/usr/bin/env node
const http = require("node:http");
const png = Buffer.from(${JSON.stringify(png.toString("base64"))}, "base64");
const port = Number(process.env.COMFYUI_PORT);
let lastPrompt = null;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const url = req.url || "";
    if (req.method === "GET" && url === "/system_stats") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ system: { os: "linux", managed: true }, devices: [] }));
      return;
    }
    if (req.method === "POST" && url === "/prompt") {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      lastPrompt = body.prompt;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ prompt_id: "managed-p1" }));
      return;
    }
    if (req.method === "GET" && url === "/history/managed-p1") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ "managed-p1": { outputs: { "7": { images: [{ filename: "managed.png", subfolder: "", type: "output" }] } } } }));
      return;
    }
    if (req.method === "GET" && url.startsWith("/view")) {
      res.setHeader("content-type", "image/png");
      res.end(png);
      return;
    }
    res.statusCode = 404;
    res.end("not found");
  });
});
server.listen(port, "127.0.0.1");
`;
    await writeFile(launcher, script, "utf8");
    await chmod(launcher, 0o755);
    const host = new (await import("./helpers.js")).FakeHost({ configs: { [COMPANY_ID]: { externalProvidersEnabled: true, allowPaidProviders: false } } });
    const { engine, db, cleanup } = await createTestEngine({ host });
    try {
      db.components.set("comfyui", {
        componentId: "comfyui",
        version: "test",
        installPath: dir,
        installSource: "test",
        sha256: null,
        license: "GPL-3.0-only",
        status: "installed",
        metadata: { binaries: { comfyui: launcher }, runtime: "comfyui" },
        installedAt: nowForTest(),
        updatedAt: nowForTest(),
      });
      const resolved = await engine.components.resolveManagedComfyUi();
      expect(resolved?.launcherPath).toBe(launcher);
      const caps = await engine.providerCapabilities(COMPANY_ID);
      const configured = caps.configured as Array<Record<string, unknown>>;
      const managed = configured.find((entry) => entry.id === "comfyui-managed");
      expect(managed).toBeTruthy();
      expect(managed).toMatchObject({ type: "comfyui", kind: "image", available: true });
      expect(String(managed!.baseUrl)).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect((managed!.operations as string[])).toEqual(expect.arrayContaining(["text_to_image", "inpainting", "image_to_video", "upscaling"]));

      const result = await engine.mediaGenerate(
        { operation: "text_to_image", providerId: "comfyui-managed", prompt: "fundo limpo para produto", width: 512, height: 512, seed: 5 },
        runCtx(),
      );
      expect(result.providerId).toBe("comfyui-managed");
      expect(result.contentType).toBe("image/png");
      expect((result.asset as Record<string, unknown>).provenance).toMatchObject({ providerType: "comfyui", providerId: "comfyui-managed", operation: "text_to_image" });
    } finally {
      await cleanup();
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
