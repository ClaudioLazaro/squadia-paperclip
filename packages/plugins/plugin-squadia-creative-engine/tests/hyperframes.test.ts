import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildArtDirection } from "../src/art-direction.js";
import { defaultBrandKit } from "../src/brand.js";
import { getCatalogEntry, HYPERFRAMES_PACKAGES } from "../src/components.js";
import { TOOLS } from "../src/constants.js";
import { CreativeError } from "../src/errors.js";
import {
  applyHyperframesEdits,
  assertHyperframesSecurity,
  buildHyperframesProject,
  exportHyperframesProjectBundle,
  HYPERFRAMES_CHROME_VERSION,
  HYPERFRAMES_CURATED_REGISTRY,
  HYPERFRAMES_GSAP_VERSION,
  HYPERFRAMES_NODE_VERSION,
  HYPERFRAMES_REGISTRY_COMMIT,
  HYPERFRAMES_SUPPORTED_PLATFORMS,
  HYPERFRAMES_VERSION,
  hyperframesPreviewEmbed,
  hyperframesRuntimeEnv,
  hyperframesTimelineToOtio,
  mapHyperframesFont,
  materializeHyperframesProject,
  normalizeHyperframesDocument,
  normalizeHyperframesTimeline,
  parseHyperframesInstruction,
  parseHyperframesProgressLine,
  sanitizeRegistryItemHtml,
  scanHyperframesSecurity,
  type HyperframesDocument,
  type HyperframesRuntime,
} from "../src/hyperframes.js";
import { orchestrateCreativePlan, type OrchestrationCapabilities } from "../src/orchestrator.js";
import { MultimodalProviderGateway } from "../src/provider-gateway.js";
import { COMPANY_ID, FakeHost, MemoryCreativeDb } from "./helpers.js";

function sampleDoc(overrides: Partial<HyperframesDocument> = {}): HyperframesDocument {
  return normalizeHyperframesDocument({
    name: "Teste",
    width: 1280,
    height: 720,
    fps: 30,
    durationSeconds: 4,
    files: {
      "index.html": `<!doctype html><html><body><div data-composition-id="main" data-start="0" data-duration="4" data-width="1280" data-height="720"><div class="clip" data-start="0" data-duration="4" data-track-index="0" id="scene-1">Olá</div></div><script src="assets/vendor/gsap.min.js"></script></body></html>`,
    },
    ...overrides,
  });
}

function fakeRuntime(gsapPath: string): HyperframesRuntime {
  return {
    nodePath: process.execPath,
    npmPath: "",
    cliPath: "",
    sdkEntry: "",
    playerEntry: "",
    gsapPath,
    chromePath: "",
    registryDir: "",
    installPath: path.dirname(gsapPath),
    version: HYPERFRAMES_VERSION,
    sourceCommit: HYPERFRAMES_REGISTRY_COMMIT,
    packageVersions: { hyperframes: HYPERFRAMES_VERSION },
  };
}

const brand = defaultBrandKit("11111111-1111-4111-8111-111111111111");

function capabilities(overrides: Partial<OrchestrationCapabilities> = {}): OrchestrationCapabilities {
  return {
    hardware: { tier: "workstation", gpuDetected: false },
    engines: { studio: true, ffmpeg: true, blender: false, comfyui: false, piper: false, whisper: false, hyperframes: true },
    providers: [],
    externalProvidersEnabled: false,
    allowPaidProviders: false,
    textProviders: [],
    ...overrides,
  };
}

function artFor(brief: Record<string, unknown>, format = "16:9") {
  return buildArtDirection({ companyId: brand.companyId, brand, brief: { ...brief, format } as never, segment: "retail" });
}

describe("HyperFrames component, pins and platforms", () => {
  it("declares 9 native tools and keeps the manifest aligned", () => {
    const hfTools = Object.values(TOOLS).filter((name) => name.startsWith("creative_hyperframes_"));
    expect(hfTools).toHaveLength(9);
    expect(hfTools).toEqual(expect.arrayContaining([
      "creative_hyperframes_create", "creative_hyperframes_edit", "creative_hyperframes_preview",
      "creative_hyperframes_render", "creative_hyperframes_validate", "creative_hyperframes_snapshot",
      "creative_hyperframes_timeline", "creative_hyperframes_catalog_search", "creative_hyperframes_export",
    ]));
  });

  it("registers HyperFrames as an optional authorized managed runtime with pinned integrity", () => {
    const entry = getCatalogEntry("hyperframes");
    expect(entry).toBeTruthy();
    expect(entry!.kind).toBe("runtime");
    expect(entry!.autoInstall).toBe(false);
    expect(entry!.requiresAuthorization).toBe(true);
    expect(entry!.license).toMatch(/Apache-2\.0/);
    expect(entry!.license).toMatch(/GSAP Standard/);
    expect(Object.keys(entry!.platforms).sort()).toEqual([...HYPERFRAMES_SUPPORTED_PLATFORMS].sort());
    expect(HYPERFRAMES_SUPPORTED_PLATFORMS).toHaveLength(5);
    expect(entry!.platforms["win32-arm64"]).toBeUndefined();
    for (const platform of HYPERFRAMES_SUPPORTED_PLATFORMS) {
      const download = entry!.platforms[platform as keyof NonNullable<typeof entry>["platforms"]];
      expect(download).toBeTruthy();
      expect(download!.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(download!.size).toBeGreaterThan(30_000_000);
      const runtime = download!.runtime as { kind: string; node: { sha256: string; size: number }; packages: Array<{ name: string; version: string }>; gsapVersion: string; chromeVersion: string; registryCommit: string };
      expect(runtime.kind).toBe("hyperframes");
      expect(runtime.node.sha256).toBe(download!.sha256);
      expect(runtime.node.size).toBe(download!.size);
      expect(runtime.gsapVersion).toBe(HYPERFRAMES_GSAP_VERSION);
      expect(runtime.chromeVersion).toBe(HYPERFRAMES_CHROME_VERSION);
      expect(runtime.registryCommit).toBe(HYPERFRAMES_REGISTRY_COMMIT);
      expect(runtime.packages).toEqual(HYPERFRAMES_PACKAGES);
    }
    expect(HYPERFRAMES_NODE_VERSION).toBe("22.19.0");
    expect(HYPERFRAMES_VERSION).toBe("0.10.82");
    expect(HYPERFRAMES_GSAP_VERSION).toBe("3.15.0");
    expect(HYPERFRAMES_CHROME_VERSION).toBe("158.0.8127.107");
    expect(HYPERFRAMES_PACKAGES.map((p) => p.name)).toEqual(["hyperframes", "@hyperframes/sdk", "@hyperframes/player", "@hyperframes/producer", "@hyperframes/engine", "gsap"]);
    expect(HYPERFRAMES_CURATED_REGISTRY.every((item) => item.namespace === "blocks" || item.namespace === "components")).toBe(true);
  });
});

describe("HyperFrames security sandbox", () => {
  it("blocks remote resources, network APIs, dynamic code, Tauri bridge, iframes and storage", () => {
    const cases: Array<[string, string, string]> = [
      ['<script src="https://cdn.example.com/x.js"></script>', "index.html", "remote_script"],
      ['<link rel="stylesheet" href="https://cdn.example.com/x.css">', "index.html", "remote_stylesheet"],
      ['<img src="https://cdn.example.com/x.png">', "index.html", "remote_media"],
      ["<style>.a{background:url(https://x.test/a.png)}</style>", "index.html", "css_remote_url"],
      ["@import url('https://x.test/a.css');", "scene.css", "css_import_remote"],
      ["<script>fetch('https://x.test')</script>", "index.html", "network_fetch"],
      ["<script>const fs=require('fs')</script>", "index.html", "node_require"],
      ["<script>eval('1+1')</script>", "index.html", "dynamic_code"],
      ["<script>window.__TAURI__.fs.readFile()</script>", "index.html", "tauri_bridge"],
      ["<script>window.parent.postMessage('x','*')</script>", "index.html", "parent_escape"],
      ["<script>localStorage.getItem('k')</script>", "index.html", "storage_access"],
      ["<iframe src=\"local.html\"></iframe>", "index.html", "iframe_forbidden"],
      ["<base href=\"/\">", "index.html", "base_tag_forbidden"],
    ];
    for (const [code, file, expected] of cases) {
      const doc = normalizeHyperframesDocument({
        name: "Malo",
        files: {
          "index.html": `<!doctype html><html><body><div data-composition-id="main" data-start="0" data-duration="1" data-width="100" data-height="100"></div>${file === "index.html" ? code : ""}<script src="assets/vendor/gsap.min.js"></script></body></html>`,
          ...(file !== "index.html" ? { [file]: code } : {}),
        },
      });
      const scan = scanHyperframesSecurity(doc);
      expect(scan.ok, `${expected} deveria bloquear`).toBe(false);
      expect(scan.findings.map((f) => f.code)).toContain(expected);
      expect(() => assertHyperframesSecurity(doc)).toThrowError(CreativeError);
      try {
        assertHyperframesSecurity(doc);
      } catch (err) {
        expect((err as CreativeError).code).toBe("hyperframes_security_blocked");
      }
    }
  });

  it("blocks javascript: URLs and missing index.html, and sanitizes remote registry snippets", () => {
    const doc = normalizeHyperframesDocument({ name: "X", files: { "index.html": "<a href=\"javascript:alert(1)\">x</a>" } });
    expect(scanHyperframesSecurity(doc).findings.map((f) => f.code)).toContain("javascript_url");
    expect(scanHyperframesSecurity(normalizeHyperframesDocument({ name: "Vazio", files: { "a.css": "body{}" } })).findings.map((f) => f.code)).toContain("missing_index");
    const sanitized = sanitizeRegistryItemHtml('<script src="https://cdn.test/gsap.min.js"></script><style>.x{background:url(https://cdn.test/a.png)}</style><div class="x">ok</div>');
    expect(sanitized).not.toMatch(/https?:\/\//);
    expect(sanitized).not.toContain("<script");
    expect(sanitized).toContain("ok");
  });

  it("uses a telemetry-off, network-restricted, isolated runtime environment", () => {
    const runtime = fakeRuntime("/tmp/gsap.min.js");
    const env = hyperframesRuntimeEnv(runtime, { BROWSER: "x" });
    expect(env.HYPERFRAMES_NO_TELEMETRY).toBe("1");
    expect(env.DO_NOT_TRACK).toBe("1");
    expect(env.HYPERFRAMES_NO_UPDATE_CHECK).toBe("1");
    expect(env.HYPERFRAMES_SKIP_SKILLS).toBe("1");
    expect(env.HYPERFRAMES_NO_AUTO_INSTALL).toBe("1");
    expect(env.PRODUCER_RESTRICT_PAGE_NETWORK).toBe("1");
    expect(env.HYPERFRAMES_BROWSER_PATH).toBe(runtime.chromePath);
    expect(env.BROWSER).toBe("x");
  });
});

describe("HyperFrames project generator, timeline and edits", () => {
  it("generates an offline-safe multi-scene composition with local GSAP and deterministic hash", () => {
    const input = {
      name: "Anúncio Café",
      width: 1080,
      height: 1080,
      fps: 30,
      durationSeconds: 6,
      brief: { headline: "Colheita 2026", subheadline: "Café Serra Alta", callToAction: "Peça agora", product: "Café" },
      brand,
      scenes: [
        { id: "abertura", type: "title" as const, eyebrow: "Novo", title: "Colheita 2026", subtitle: "Café Serra Alta" },
        { id: "dados", type: "chart" as const, title: "Cresceu 32%", data: [{ label: "2024", value: 10 }, { label: "2025", value: 18 }, { label: "2026", value: 32 }] },
        { id: "cta", type: "cta" as const, title: "Peça agora", cta: "Peça agora", footer: "SquadIA" },
      ],
      components: ["grain-overlay"],
    };
    const doc = buildHyperframesProject(input);
    expect(doc.schema).toBe("squadia.hyperframes.v1");
    expect(doc.files["index.html"]).toBeTruthy();
    expect(doc.files["index.html"]).toContain("assets/vendor/gsap.min.js");
    expect(doc.files["index.html"]).not.toMatch(/https?:\/\//);
    expect(Object.keys(doc.files).filter((f) => f.startsWith("compositions/")).length).toBe(3);
    expect(doc.files["index.html"]).toContain("data-composition-src");
    expect(doc.files["index.html"]).toContain("__timelines");
    expect(scanHyperframesSecurity(doc).ok).toBe(true);
    expect(doc.sceneIds?.length).toBe(3);
    const again = buildHyperframesProject(input);
    expect(again.sourceHash).toBe(doc.sourceHash);
    // Fonts are mapped to bundled OFL fonts.
    expect(mapHyperframesFont("Bebas Neue", "heading")).toBe("League Gothic");
    expect(mapHyperframesFont("DM Serif Display", "heading")).toBe("Playfair Display");
    expect(mapHyperframesFont("Inter", "body")).toBe("Inter");
    // Normalization rejects path traversal and unsupported extensions.
    const normalized = normalizeHyperframesDocument({ name: "n", files: { "../evil.js": "x", "/abs.js": "x", "ok.html": "<div></div>", "a.exe": "x" } });
    expect(normalized.files["ok.html"]).toBe("<div></div>");
    expect(Object.keys(normalized.files)).toEqual(["ok.html"]);
  });

  it("parses natural-language edits and exposes timeline/OTIO with documented limits", () => {
    const doc = sampleDoc();
    const ops = parseHyperframesInstruction('Troque o título para "Nova oferta" e deixe o fundo #0b1220', doc);
    expect(ops.some((op) => op.type === "set_text" && op.target === "role:headline" && op.text === "Nova oferta")).toBe(true);
    expect(ops.some((op) => op.type === "set_background" && op.value === "#0b1220")).toBe(true);
    const colorOps = parseHyperframesInstruction("cor do título para #ffcc00", doc);
    expect(colorOps.some((op) => op.type === "set_style" && op.style?.color === "#ffcc00")).toBe(true);
    expect(parseHyperframesInstruction("   ", doc)).toEqual([]);

    const raw = {
      timeline: {
        duration: 6,
        tracks: [
          { kind: "graphics", rows: [{ id: "scene-1", kind: "div", start: 0, duration: 2, file: "scenes/scene-1.html" }, { id: "scene-2", kind: "div", start: 2, duration: 4, file: "scenes/scene-2.html" }] },
          { kind: "audio", rows: [{ id: "music", kind: "audio", start: 0, duration: 6, src: "assets/music.wav" }] },
        ],
      },
    };
    const timeline = normalizeHyperframesTimeline(raw, { projectId: "p1", name: "Teste", fps: 30, width: 1280, height: 720 });
    expect(timeline.schema).toBe("squadia.hyperframes-timeline.v1");
    expect(timeline.clips).toHaveLength(3);
    expect(timeline.clips.find((c) => c.id === "music")?.trackKind).toBe("audio");
    expect(timeline.sourceOfTruth).toMatch(/HTML\/CSS\/JS/);
    expect(timeline.notes.join(" ")).toMatch(/OTIO/);
    const otio = hyperframesTimelineToOtio(timeline, doc);
    expect(otio.OTIO_SCHEMA).toBe("Timeline.1");
    const stack = otio.tracks as { children: Array<{ kind: string; children: unknown[] }> };
    expect(stack.children.map((t) => t.kind)).toEqual(["Video", "Audio"]);
    expect(stack.children[0]!.children.length).toBeGreaterThanOrEqual(2);
    const meta = (otio.metadata as { squadia_hyperframes: { sourceOfTruth: string; limitations: string[] } }).squadia_hyperframes;
    expect(meta.sourceOfTruth).toMatch(/HTML\/CSS\/JS/);
    expect(meta.limitations.join(" ")).toMatch(/tweens GSAP/i);
    expect(meta.limitations.join(" ")).toMatch(/OTIO.*não reconstitui/i);
  });

  it("materializes and exports an editable ZIP bundle with local assets and notices", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "hf-test-"));
    try {
      const gsapDir = path.join(tmp, "runtime");
      await mkdir(gsapDir, { recursive: true });
      const gsapPath = path.join(gsapDir, "gsap.min.js");
      await writeFile(gsapPath, "/* gsap stub for bundle test */", "utf8");
      const runtime = fakeRuntime(gsapPath);
      const doc = buildHyperframesProject({
        name: "Exportável",
        width: 640,
        height: 360,
        durationSeconds: 3,
        brief: { headline: "Olá", callToAction: "Clique" },
        brand,
      });
      const out = path.join(tmp, "project");
      const materialized = await materializeHyperframesProject(doc, runtime, out);
      expect(materialized.files).toContain("index.html");
      expect(materialized.files).toContain("assets/vendor/gsap.min.js");
      const bundle = await exportHyperframesProjectBundle(doc, runtime, { projectId: "p-export", title: "Exportável" });
      expect(bundle.filename).toMatch(/\.zip$/);
      expect(bundle.sha256).toMatch(/^[0-9a-f]{64}$/);
      const entries = unzipSync(bundle.bytes);
      const names = Object.keys(entries);
      expect(names.some((n) => n.endsWith("/source/index.html"))).toBe(true);
      expect(names.some((n) => n.endsWith("/source/assets/vendor/gsap.min.js"))).toBe(true);
      expect(names.some((n) => n.endsWith("/hyperframes.json"))).toBe(true);
      expect(names.some((n) => n.endsWith("/meta.json"))).toBe(true);
      expect(names.some((n) => n.endsWith("/README.md"))).toBe(true);
      expect(names.some((n) => n.endsWith("/THIRD_PARTY_NOTICES.md"))).toBe(true);
      const notices = names.find((n) => n.endsWith("/THIRD_PARTY_NOTICES.md"))!;
      expect(strFromU8(entries[notices]!)).toMatch(/GSAP/);
      expect(hyperframesPreviewEmbed({ projectId: "p-export", width: 640, height: 360 })).toContain("/api/squadia/creative/hyperframes/projects/p-export/view/index.html");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("parses @hf-progress lines and rejects edits when the SDK runtime is invalid", async () => {
    expect(parseHyperframesProgressLine("@hf-progress {\"code\":\"frame\",\"done\":3,\"total\":12,\"pct\":25}")).toEqual({ code: "frame", done: 3, total: 12, pct: 25 });
    expect(parseHyperframesProgressLine("Rendering frame 50%")).toMatchObject({ code: "progress", pct: 50 });
    expect(parseHyperframesProgressLine("qualquer coisa")).toBeNull();
    await expect(applyHyperframesEdits(sampleDoc(), [{ type: "set_background", value: "#000000" }], fakeRuntime("/nonexistent/gsap.min.js"))).rejects.toMatchObject({ code: "hyperframes_runtime_invalid" });
  });
});

describe("HyperFrames orchestration routing", () => {
  const brief = {
    objective: "Crie um motion graphic institucional de 6s com tipografia cinética e dados animados",
    product: "SquadIA",
    headline: "Produção inteligente",
    callToAction: "Conheça",
  };

  it("selects HyperFrames dynamically when motion-graphics cues and capability are present", async () => {
    const plan = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1920, height: 1080, fps: 30, durationMs: 6000, quality: "standard", renderEngine: "auto" },
      brand,
      artDirection: artFor(brief),
      capabilities: capabilities(),
    });
    expect(plan.video?.engine).toBe("hyperframes");
    expect(plan.tasks.some((task) => task.type === "render_video" && task.engine === "hyperframes")).toBe(true);
    expect(plan.tasks.some((task) => task.type === "review_video")).toBe(true);
  });

  it("falls back explicitly when HyperFrames is unavailable and respects studio override", async () => {
    const missing = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1920, height: 1080, fps: 30, durationMs: 6000, quality: "standard" },
      brand,
      artDirection: artFor(brief),
      capabilities: capabilities({ engines: { studio: true, ffmpeg: true, blender: false, comfyui: false, piper: false, whisper: false, hyperframes: false } }),
    });
    expect(missing.video?.engine).toBe("studio");
    expect(missing.video?.engine ?? "studio").not.toBe("hyperframes");
    expect(missing.limitations.join(" ")).toMatch(/HyperFrames/);
    const studio = await orchestrateCreativePlan({
      companyId: brand.companyId,
      brief,
      spec: { kind: "video", width: 1920, height: 1080, fps: 30, durationMs: 6000, quality: "standard", renderEngine: "studio" },
      brand,
      artDirection: artFor(brief),
      capabilities: capabilities(),
    });
    expect(studio.video?.engine).toBe("studio");
    expect(studio.tasks.some((task) => task.engine === "hyperframes")).toBe(false);
  });
});

describe("Provider Gateway keyless local LLM", () => {
  it("permite provedor OpenAI-compatível em loopback sem secretRef para planejamento por LLM", async () => {
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += String(chunk); });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}") as { messages?: unknown[] };
        expect(Array.isArray(parsed.messages)).toBe(true);
        expect(req.headers.authorization).toBeUndefined();
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ choices: [{ message: { content: "{\"headline\":\"Teste local\"}" } }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const db = new MemoryCreativeDb();
      const gateway = new MultimodalProviderGateway({ host: new FakeHost(), db });
      const config = {
        externalProvidersEnabled: true,
        providers: [{ id: "local-llm", kind: "text" as const, type: "openai" as const, baseUrl: `http://127.0.0.1:${port}/v1`, model: "local-qwen", costPerCallCents: 0 }],
      };
      const result = await gateway.generateText(config, { prompt: "Crie um título", systemPrompt: "Responda JSON" }, { companyId: COMPANY_ID, jobId: "job-local", workDir: "/tmp" });
      expect(result.providerId).toBe("local-llm");
      expect(result.model).toBe("local-qwen");
      expect(result.text).toContain("Teste local");
      expect(db.usage.filter((row) => row.jobId === "job-local").length).toBe(1);
      const remote = { ...config, providers: [{ ...config.providers[0]!, baseUrl: "https://api.example.com/v1" }] };
      await expect(gateway.generateText(remote, { prompt: "Sem chave" }, { companyId: COMPANY_ID, jobId: "job-remote", workDir: "/tmp" })).rejects.toMatchObject({ code: "provider_secret_required" });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
