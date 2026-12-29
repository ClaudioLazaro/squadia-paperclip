import { access, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { BUNDLED_FONTS, bundledFontCatalog, bundledFontDir, bundledFontFilePath, bundledFontFiles, fontStack, loadBundledFont, measureText, resolveBundledFontFamily } from "../src/fonts.js";
import { COMPONENT_CATALOG, type PlatformKey } from "../src/components.js";
import { resolveDataDir, layoutFor } from "../src/paths.js";
import { createTestEngine, runCtx } from "./helpers.js";

describe("bundled licensed fonts & cross-platform distribution", () => {
  it("ships every OFL font face and license file inside the package", async () => {
    const dir = bundledFontDir();
    expect(dir.length).toBeGreaterThan(0);
    const files = bundledFontFiles();
    expect(files.length).toBe(BUNDLED_FONTS.length);
    for (const face of BUNDLED_FONTS) {
      const p = bundledFontFilePath(face);
      await expect(access(p)).resolves.toBeUndefined();
      const head = await readFile(p);
      expect(head.length).toBeGreaterThan(40_000);
      expect(face.license).toBe("OFL-1.1");
      const loaded = await loadBundledFont(face.family, face.weight);
      expect(loaded.font.numGlyphs).toBeGreaterThan(100);
      expect(loaded.fallback).toBe(false);
      expect(loaded.resolvedFamily).toBe(face.family);
    }
    const catalog = bundledFontCatalog();
    expect(catalog.map((entry) => entry.family).sort()).toEqual(["Bebas Neue", "DM Serif Display", "Inter", "Poppins"]);
    const inter = catalog.find((entry) => entry.family === "Inter")!;
    expect(inter.weights).toEqual(expect.arrayContaining([400, 600, 700, 800]));
    for (const licenseFile of ["OFL-Inter.txt", "OFL-Poppins.txt", "OFL-DMSerifDisplay.txt", "OFL-BebasNeue.txt"]) {
      const text = await readFile(`${dir}/${licenseFile}`, "utf8");
      expect(text.length).toBeGreaterThan(500);
      expect(text).toMatch(/SIL OPEN FONT LICENSE|Open Font License|Copyright/i);
    }
  });

  it("resolves aliases and generates deterministic fallback stacks for sans/serif/condensed", async () => {
    expect(resolveBundledFontFamily("Inter Display")).toBe("Inter");
    expect(resolveBundledFontFamily("DM Serif")).toBe("DM Serif Display");
    expect(resolveBundledFontFamily("bebas")).toBe("Bebas Neue");
    expect(resolveBundledFontFamily("Unknown Font")).toBeNull();
    expect(fontStack("DM Serif Display")).toContain("'DM Serif Display'");
    expect(fontStack("DM Serif Display")).toContain("serif");
    expect(fontStack("Bebas Neue")).toContain("'Bebas Neue'");
    expect(fontStack("Inter")).toContain("'Poppins'");
    const a = await measureText("Precisão e qualidade", { fontFamily: "Poppins", fontSize: 48, fontWeight: 700 });
    const b = await measureText("Precisão e qualidade", { fontFamily: "Poppins", fontSize: 48, fontWeight: 700 });
    expect(a).toBe(b);
    expect(a).toBeGreaterThan(100);
    // Metrics fallback is explicit for custom client fonts.
    const fallbackLoaded = await loadBundledFont("Fonte-do-Cliente", 700);
    expect(fallbackLoaded.fallback).toBe(true);
    expect(fallbackLoaded.resolvedFamily).toBe("Inter");
  });

  it("provides essential video/audio components across Linux, Windows and macOS (x64/arm64) and data dirs per platform", async () => {
    const ffmpeg = COMPONENT_CATALOG.find((entry) => entry.id === "ffmpeg")!;
    const platformKeys: PlatformKey[] = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64", "win32-arm64"];
    for (const platformKey of platformKeys) {
      const download = ffmpeg.platforms[platformKey];
      expect(download, `ffmpeg platform ${platformKey}`).toBeTruthy();
      expect(download!.url.startsWith("https://")).toBe(true);
      expect(download!.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(ffmpeg.license).toContain("LGPL");
    const layout = layoutFor("/tmp/creative-data");
    expect(layout.components).toBe("/tmp/creative-data/components");
    expect(layout.artifacts).toBe("/tmp/creative-data/artifacts");
    expect(resolveDataDir(undefined, { SQUADIA_CREATIVE_DATA_DIR: "/tmp/custom-creative" })).toBe("/tmp/custom-creative");
    expect(() => resolveDataDir("relative/path", {})).toThrow(/absolute path/);
    const { engine, cleanup } = await createTestEngine();
    try {
      const info = await engine.systemInfo(runCtx().companyId);
      expect(Array.isArray(info.bundledFonts)).toBe(true);
      expect((info.bundledFonts as unknown[]).length).toBeGreaterThanOrEqual(4);
      expect(info.engineVersion).toBe("0.3.0");
      expect(JSON.stringify(info.localProviders)).toContain("pattern");
    } finally {
      await cleanup();
    }
  });
});
