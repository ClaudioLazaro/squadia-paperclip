import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createTestEngine, runCtx } from "./helpers.js";

const hasChromium = await (async () => {
  const { findOnPath } = await import("../src/components.js");
  return Boolean(await findOnPath(["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"]));
})();

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#59E4EA"/><stop offset="50%" stop-color="#5C94F2"/><stop offset="100%" stop-color="#A36AF1"/></linearGradient></defs>
  <rect width="640" height="360" fill="#0B101C"/>
  <rect x="0" y="0" width="640" height="360" fill="url(#g)" opacity="0.85"/>
  <text x="40" y="200" font-family="DejaVu Sans, Arial, sans-serif" font-size="48" font-weight="700" fill="#F4F7FC">SquadIA Creative</text>
</svg>`;

const SAMPLE_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#0B101C;color:#F4F7FC;font-family:DejaVu Sans,Arial,sans-serif}
main{padding:48px}.tag{color:#59E4EA;font-weight:700;letter-spacing:2px}
h1{font-size:52px;margin:16px 0;line-height:1.05}p{color:#A9B6CA;font-size:22px}
</style></head><body><main><div class="tag">SQUADIA</div><h1>Proposta comercial</h1><p>Crescimento previsível com inteligência operacional.</p></main></body></html>`;

describe("creative render", () => {
  it("renders SVG to PNG, WebP and PDF artifacts", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const png = await engine.renderTool({ svg: SAMPLE_SVG, format: "png", filename: "banner.png" }, runCtx());
      expect(png.jobStatus).toBe("succeeded");
      const pngArtifact = await db.getArtifact((png.artifact as Record<string, unknown>).id as string);
      const meta = await sharp(await readFile(pngArtifact!.filePath)).metadata();
      expect(meta.width).toBe(640);
      expect(meta.height).toBe(360);
      expect(meta.format).toBe("png");

      const webp = await engine.renderTool({ svg: SAMPLE_SVG, format: "webp", width: 320, filename: "banner.webp" }, runCtx());
      const webpArtifact = await db.getArtifact((webp.artifact as Record<string, unknown>).id as string);
      expect(webpArtifact!.contentType).toBe("image/webp");
      const webpMeta = await sharp(await readFile(webpArtifact!.filePath)).metadata();
      expect(webpMeta.width).toBe(320);
      expect(webpMeta.height).toBe(180);

      const pdf = await engine.renderTool({ svg: SAMPLE_SVG, format: "pdf", filename: "banner.pdf" }, runCtx());
      const pdfArtifact = await db.getArtifact((pdf.artifact as Record<string, unknown>).id as string);
      const validation = await engine.validateArtifactTool({ source: { artifactId: pdfArtifact!.id }, expected: { pages: 1 } }, runCtx());
      expect(validation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it.skipIf(!hasChromium)("renders HTML to JPEG and PDF through isolated headless Chromium", async () => {
    const { engine, db, cleanup } = await createTestEngine();
    try {
      const jpeg = await engine.renderTool(
        { html: SAMPLE_HTML, format: "jpeg", width: 800, height: 450, quality: 85, filename: "landing.jpg" },
        runCtx(),
      );
      expect(jpeg.jobStatus).toBe("succeeded");
      const jpegArtifact = await db.getArtifact((jpeg.artifact as Record<string, unknown>).id as string);
      expect(jpegArtifact!.contentType).toBe("image/jpeg");
      const meta = await sharp(await readFile(jpegArtifact!.filePath)).metadata();
      expect(meta.width).toBe(800);
      expect(meta.height).toBe(450);
      const stats = await sharp(await readFile(jpegArtifact!.filePath)).stats();
      // A blank white page would have very high mean and near-zero stddev.
      expect(stats.channels[0]!.mean).toBeLessThan(120);
      expect(stats.channels[0]!.stdev).toBeGreaterThan(5);

      const pdf = await engine.renderTool(
        { html: SAMPLE_HTML, format: "pdf", width: 800, height: 450, filename: "landing.pdf" },
        runCtx(),
      );
      expect(pdf.jobStatus).toBe("succeeded");
      const pdfArtifact = await db.getArtifact((pdf.artifact as Record<string, unknown>).id as string);
      const bytes = await readFile(pdfArtifact!.filePath);
      expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      const validation = await engine.validateArtifactTool({ source: { artifactId: pdfArtifact!.id } }, runCtx());
      expect(validation.passed).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("blocks reading files outside authorized roots", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      await expect(
        engine.validateArtifactTool({ source: { filePath: "/etc/passwd" } }, runCtx()),
      ).rejects.toMatchObject({ code: "path_not_allowed" });
      await expect(
        engine.registerArtifactTool({ source: { filePath: "/etc/hosts" } }, runCtx()),
      ).rejects.toMatchObject({ code: "path_not_allowed" });
    } finally {
      await cleanup();
    }
  });
});
