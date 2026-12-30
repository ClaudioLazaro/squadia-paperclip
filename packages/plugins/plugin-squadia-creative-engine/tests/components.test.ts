import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync, zipSync, strToU8 } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  COMPONENT_CATALOG,
  ComponentManager,
  HYPERFRAMES_PACKAGES,
  resolvePlatformKey,
  type ComponentCatalogEntry,
} from "../src/components.js";
import { extractArchiveBuffer, extractTarGzBuffer } from "../src/archive.js";
import { layoutFor } from "../src/paths.js";
import { runProcess, spawnProcess } from "../src/process-runner.js";
import { MemoryCreativeDb } from "./helpers.js";

const platform = resolvePlatformKey();
const sha = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");

function makeTarGz(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512, 0);
    header.write(entry.name, 0, 100, "utf8");
    header.write("0000644\0", 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    header.write(`${entry.content.length.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
    header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, 12, "ascii");
    header.write("        ", 148, 8, "ascii");
    header.write("0", 156, 1, "ascii");
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    const padded = Buffer.alloc(Math.ceil(entry.content.length / 512) * 512, 0);
    entry.content.copy(padded);
    blocks.push(header, padded);
  }
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.from(gzipSync(Buffer.concat(blocks)));
}

describe("component installer", () => {
  let server: Server;
  let baseUrl = "";
  let payloads: Record<string, Buffer> = {};
  const zipBinaryName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";

  beforeAll(async () => {
    const zipArchive = Buffer.from(zipSync({
      [`pkg-1.0/bin/${zipBinaryName}`]: strToU8("#!/bin/sh\necho fake-ffmpeg-v1\n"),
      [`pkg-1.0/bin/${zipBinaryName === "ffmpeg.exe" ? "ffprobe.exe" : "ffprobe"}`]: strToU8("#!/bin/sh\necho fake-ffprobe\n"),
      "pkg-1.0/README.txt": strToU8("LGPL test fixture"),
    }));
    const tarArchive = makeTarGz([
      { name: "whisper-bin/whisper-cli", content: Buffer.from("#!/bin/sh\necho fake-whisper\n") },
    ]);
    const modelA = Buffer.from("fake-onnx-model-bytes");
    const modelB = Buffer.from("{\"sample_rate\":22050}");
    payloads = {
      "/ffmpeg.zip": zipArchive,
      "/whisper.tar.gz": tarArchive,
      "/voice.onnx": modelA,
      "/voice.onnx.json": modelB,
      "/tampered.zip": Buffer.from("not the expected bytes"),
    };
    server = createServer((req, res) => {
      const file = payloads[req.url ?? ""];
      if (!file) {
        res.statusCode = 404;
        res.end("not found");
        return;
      }
      res.setHeader("content-type", "application/octet-stream");
      res.setHeader("content-length", String(file.length));
      res.end(file);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function catalogFor(urlOverride?: Partial<Record<string, string>>): ComponentCatalogEntry[] {
    if (!platform) return [];
    const ffmpegCeiling = 50 * 1024 * 1024;
    return [
      {
        id: "ffmpeg",
        title: "FFmpeg teste",
        description: "fixture",
        kind: "tool",
        license: "LGPL-2.1-or-later",
        autoInstall: true,
        requiresAuthorization: false,
        heavy: false,
        approxBytes: payloads["/ffmpeg.zip"]!.length,
        provides: ["ffmpeg", "ffprobe"],
        platforms: {
          [platform]: {
            url: `${baseUrl}${urlOverride?.ffmpeg ?? "/ffmpeg.zip"}`,
            sha256: sha(payloads["/ffmpeg.zip"]!),
            size: payloads["/ffmpeg.zip"]!.length,
            archive: "zip",
            binaries: ["ffmpeg", "ffprobe"],
          },
        },
      },
      {
        id: "piper",
        title: "Piper teste",
        description: "fixture",
        kind: "tool",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: true,
        approxBytes: payloads["/whisper.tar.gz"]!.length,
        provides: ["piper"],
        platforms: {
          [platform]: {
            url: `${baseUrl}/whisper.tar.gz`,
            sha256: sha(payloads["/whisper.tar.gz"]!),
            size: payloads["/whisper.tar.gz"]!.length,
            archive: "tar.gz",
            binaries: ["whisper-cli"],
          },
        },
      },
      {
        id: "voice-test",
        title: "Voz teste",
        description: "fixture",
        kind: "voice",
        license: "MIT",
        autoInstall: false,
        requiresAuthorization: true,
        heavy: false,
        approxBytes: payloads["/voice.onnx"]!.length + payloads["/voice.onnx.json"]!.length,
        provides: ["piper-voice"],
        platforms: {
          [platform]: {
            url: `${baseUrl}/voice.onnx`,
            sha256: null,
            archive: "files",
            files: [
              { name: "voice.onnx", url: `${baseUrl}/voice.onnx`, sha256: sha(payloads["/voice.onnx"]!), size: payloads["/voice.onnx"]!.length },
              { name: "voice.onnx.json", url: `${baseUrl}/voice.onnx.json`, sha256: sha(payloads["/voice.onnx.json"]!), size: payloads["/voice.onnx.json"]!.length },
            ],
          },
        },
      },
    ];
  }

  it("requires authorization for heavy components, verifies SHA-256 and installs binaries", async () => {
    if (!platform) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-comp-"));
    const db = new MemoryCreativeDb();
    const manager = new ComponentManager({
      layout: layoutFor(dir),
      db,
      catalog: catalogFor(),
      platform,
      allowLoopbackHttp: true,
      autoInstallEssential: false,
    });
    try {
      await expect(manager.installComponent("piper")).rejects.toMatchObject({ code: "authorization_required" });
      const installed = await manager.installComponent("piper", { authorize: true });
      expect(installed.installed).toBe(true);
      expect(installed.alreadyInstalled).toBe(false);
      const state = await db.getComponent("piper");
      expect(state?.status).toBe("installed");
      expect(state?.sha256).toBe(sha(payloads["/whisper.tar.gz"]!));
      const binaries = state!.metadata.binaries as Record<string, string>;
      expect(binaries["whisper-cli"]).toBeTruthy();
      expect(await readFile(binaries["whisper-cli"]!, "utf8")).toContain("fake-whisper");
      const again = await manager.installComponent("piper", { authorize: true });
      expect(again.alreadyInstalled).toBe(true);

      const ffmpeg = await manager.installComponent("ffmpeg", {});
      expect(ffmpeg.installed).toBe(true);
      const ffmpegState = await db.getComponent("ffmpeg");
      const ffmpegBinaries = ffmpegState!.metadata.binaries as Record<string, string>;
      expect(ffmpegBinaries.ffmpeg).toBeTruthy();
      const resolved = await manager.resolveBinary("ffmpeg");
      expect(resolved?.source).toBe("managed");
      expect(resolved?.path).toBe(ffmpegBinaries.ffmpeg);
      if (process.platform !== "win32") {
        const info = await stat(ffmpegBinaries.ffmpeg!);
        expect(info.mode & 0o111).toBeGreaterThan(0);
      }
      const statuses = await manager.status();
      expect(statuses.find((s) => s.id === "ffmpeg")?.status).toBe("installed");
      expect(statuses.find((s) => s.id === "piper")?.installed).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects checksum mismatches and leaves no installed state", async () => {
    if (!platform) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-comp-bad-"));
    const db = new MemoryCreativeDb();
    const catalog = catalogFor({ ffmpeg: "/tampered.zip" });
    const manager = new ComponentManager({
      layout: layoutFor(dir),
      db,
      catalog,
      platform,
      allowLoopbackHttp: true,
      autoInstallEssential: false,
    });
    try {
      await expect(manager.installComponent("ffmpeg")).rejects.toMatchObject({ code: "integrity_check_failed" });
      expect(await db.getComponent("ffmpeg")).toBeNull();
      const ffmpeg = await manager.resolveBinary("ffmpeg");
      // system ffmpeg may exist on the host, but no managed install should be returned
      expect(ffmpeg?.source).not.toBe("managed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("installs multi-file model components and validates file integrity", async () => {
    if (!platform) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-comp-files-"));
    const db = new MemoryCreativeDb();
    const manager = new ComponentManager({
      layout: layoutFor(dir),
      db,
      catalog: catalogFor(),
      platform,
      allowLoopbackHttp: true,
      autoInstallEssential: false,
    });
    try {
      const result = await manager.installComponent("voice-test", { authorize: true });
      expect(result.installed).toBe(true);
      const files = result.status.metadata.files as Record<string, string>;
      expect(await readFile(files["voice.onnx"]!, "utf8")).toBe("fake-onnx-model-bytes");
      expect(JSON.parse(await readFile(files["voice.onnx.json"]!, "utf8")).sample_rate).toBe(22050);
      const status = (await manager.status()).find((s) => s.id === "voice-test");
      expect(status?.status).toBe("installed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects archive path traversal and extracts tar.gz archives safely", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-archive-"));
    try {
      const evilZip = Buffer.from(zipSync({ "../escape.txt": strToU8("evil") }));
      await expect(extractArchiveBuffer(evilZip, "evil.zip", dir)).rejects.toMatchObject({ code: "archive_unsafe_path" });
      const tarGz = makeTarGz([{ name: "pkg/bin/tool", content: Buffer.from("ok") }]);
      const files = await extractTarGzBuffer(tarGz, dir);
      expect(files.length).toBe(1);
      expect(await readFile(path.join(dir, "pkg/bin/tool"), "utf8")).toBe("ok");
      const evilTar = makeTarGz([{ name: "../evil.txt", content: Buffer.from("nope") }]);
      await expect(extractTarGzBuffer(evilTar, dir)).rejects.toMatchObject({ code: "archive_unsafe_path" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("process runner isolation", () => {
  it("spawns with a minimal environment and enforces timeouts", async () => {
    if (process.platform === "win32") return;
    const node = process.execPath;
    const envResult = await runProcess(node, ["-e", "console.log(process.env.SQUADIA_SECRET_TOKEN ?? 'absent')"], {
      env: { SQUADIA_SECRET_TOKEN: undefined },
      timeoutMs: 5000,
    });
    expect(envResult.stdout.trim()).toBe("absent");
    expect(envResult.stderr).not.toContain("SQUADIA_SECRET_TOKEN=");

    const timeout = await runProcess(node, ["-e", "setTimeout(()=>{}, 5000)"], { timeoutMs: 120 });
    expect(timeout.timedOut).toBe(true);
    expect(timeout.exitCode !== 0 || timeout.signal !== null).toBe(true);

    const controller = new AbortController();
    const handle = spawnProcess(node, ["-e", "setTimeout(()=>{}, 5000)"]);
    setTimeout(() => controller.abort(), 80);
    const aborted = await runProcess(node, ["-e", "setTimeout(()=>{}, 5000)"], { signal: controller.signal });
    expect(aborted.aborted).toBe(true);
    handle.kill();
  });

  it("reports spawn failures as structured errors", async () => {
    await expect(runProcess("/nonexistent/binary-squadia-test", [])).rejects.toMatchObject({ code: "process_spawn_failed" });
  });
});

describe("catalog integrity", () => {
  it("has pinned sha256 sizes and license metadata for every platform entry", async () => {
    const { COMPONENT_CATALOG } = await import("../src/components.js");
    for (const entry of COMPONENT_CATALOG) {
      expect(entry.license.length).toBeGreaterThan(2);
      expect(Object.keys(entry.platforms).length).toBeGreaterThan(0);
      for (const [platformKey, download] of Object.entries(entry.platforms)) {
        expect(platformKey).toMatch(/^(linux|darwin|win32)-(x64|arm64)$/);
        expect(download.url.startsWith("https://")).toBe(true);
        expect(download.sha256).toMatch(/^[0-9a-f]{64}$/);
        if (download.archive === "files") {
          expect(download.files && download.files.length).toBeGreaterThan(0);
          for (const file of download.files!) {
            expect(file.url.startsWith("https://")).toBe(true);
            expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
          }
        } else {
          expect(download.size).toBeGreaterThan(0);
          expect(download.sha256).toMatch(/^[0-9a-f]{64}$/);
        }
      }
    }
    const ffmpeg = COMPONENT_CATALOG.find((c) => c.id === "ffmpeg")!;
    expect(ffmpeg.license).toContain("LGPL");
    expect(ffmpeg.autoInstall).toBe(true);
  });
});

describe("component adoption after Master Reset (preserved runtime files)", () => {
  it("adopts a verified HyperFrames runtime already on disk without downloading again", async () => {
    if (!platform) return;
    const hyperframes = COMPONENT_CATALOG.find((entry) => entry.id === "hyperframes");
    const download = hyperframes?.platforms[platform] as { sha256?: string; runtime?: { kind?: string; packages?: Array<{ name: string; version: string }> } } | undefined;
    if (!hyperframes || !download || download.runtime?.kind !== "hyperframes" || !download.sha256) return;
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-comp-adopt-"));
    const db = new MemoryCreativeDb();
    const layout = layoutFor(dir);
    const version = download.sha256.slice(0, 12);
    const runtimeDir = path.join(layout.components, "hyperframes", version);
    const writeFileEnsured = async (rel: string, content = "stub") => {
      const target = path.join(runtimeDir, rel);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    };
    await writeFileEnsured("node/bin/node", "#!/bin/sh\nexit 0\n");
    await writeFileEnsured("node/bin/npm", "#!/bin/sh\nexit 0\n");
    await writeFileEnsured("node_modules/hyperframes/bin/hyperframes.mjs", "export {};");
    await writeFileEnsured("node_modules/@hyperframes/sdk/dist/index.js", "export {};");
    await writeFileEnsured("node_modules/@hyperframes/player/dist/hyperframes-player.js", "export {};");
    await writeFileEnsured("node_modules/gsap/dist/gsap.min.js", "export {};");
    await writeFileEnsured("browser/chrome-headless-shell/test/chrome-headless-shell", "#!/bin/sh\nexit 0\n");
    await writeFileEnsured("registry/.keep", "");
    for (const pkg of HYPERFRAMES_PACKAGES) {
      await writeFileEnsured(path.join("node_modules", ...pkg.name.split("/"), "package.json"), JSON.stringify({ name: pkg.name, version: pkg.version }));
    }
    let fetchCalled = 0;
    const manager = new ComponentManager({
      layout,
      db,
      platform,
      catalog: [hyperframes],
      fetchImpl: (async () => { fetchCalled += 1; throw new Error("download should not be attempted when adopting preserved files"); }) as unknown as typeof fetch,
      autoInstallEssential: false,
    });
    try {
      const result = await manager.installComponent("hyperframes", { authorize: true });
      expect(result.installed).toBe(true);
      expect(result.alreadyInstalled).toBe(true);
      expect(result.version).toBe(version);
      expect(result.installPath).toBe(runtimeDir);
      expect(fetchCalled).toBe(0);
      const state = await db.getComponent("hyperframes");
      expect(state?.status).toBe("installed");
      expect(state?.metadata.adoptedExisting).toBe(true);
      const resolved = await manager.resolveHyperframes();
      expect(resolved).not.toBeNull();
      expect(resolved?.installPath).toBe(runtimeDir);
      expect(resolved?.chromePath.endsWith("chrome-headless-shell")).toBe(true);
      expect(resolved?.version).toBe(version);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
