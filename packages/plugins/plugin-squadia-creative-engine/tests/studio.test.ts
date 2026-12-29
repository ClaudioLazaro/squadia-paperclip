import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  defaultStudioTemplate,
  editStudioLayers,
  evaluateLayerProps,
  normalizeStudioDocument,
  registerStudioFonts,
  renderStudioFrame,
  studioDocumentSummary,
  studioFromOtio,
  studioToOtio,
} from "../src/studio.js";

function makePng(width: number, height: number, color: string): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  return canvas.toBuffer("image/png");
}

function baseDocument() {
  return normalizeStudioDocument({
    name: "Campanha teste",
    kind: "ad",
    width: 640,
    height: 480,
    fps: 30,
    durationMs: 2000,
    background: "linear-gradient(160deg, #0B101C 0%, #1E3A8A 100%)",
    layers: [
      {
        id: "accent",
        name: "Acento",
        type: "rect",
        x: 40,
        y: 40,
        width: 180,
        height: 80,
        radius: 18,
        fill: "radial-gradient(#A36AF1 0%, #5C94F2 100%)",
        keyframes: [
          { property: "x", timeMs: 0, value: 40, easing: "linear" },
          { property: "x", timeMs: 1000, value: 340, easing: "linear" },
        ],
        transitionIn: { type: "fade", durationMs: 400 },
      },
      {
        id: "circle",
        name: "Círculo mascarado",
        type: "ellipse",
        x: 420,
        y: 260,
        width: 160,
        height: 160,
        fill: "#59E4EA",
        mask: { type: "rect", x: 20, y: 20, width: 120, height: 120, radius: 12 },
      },
      {
        id: "title",
        name: "Título",
        type: "text",
        x: 40,
        y: 320,
        width: 540,
        height: 100,
        text: "Oferta especial",
        fontFamily: "Poppins",
        fontSize: 44,
        fontWeight: 700,
        color: "#F4F7FC",
        align: "left",
        verticalAlign: "middle",
        lineHeight: 1.1,
      },
      {
        id: "path",
        name: "Selo vetorial",
        type: "vector",
        x: 520,
        y: 40,
        width: 80,
        height: 80,
        viewBox: [0, 0, 100, 100],
        paths: [{ d: "M50 0 L61 35 L98 35 L68 57 L79 92 L50 70 L21 92 L32 57 L2 35 L39 35 Z", fill: "#F5B84B" }],
      },
    ],
    audio: [],
  });
}

describe("Creative Studio document + Skia renderer", () => {
  it("registers bundled OFL fonts and validates/normalizes documents with limits", () => {
    const fonts = registerStudioFonts();
    expect(fonts.registered).toContain("Inter");
    expect(fonts.registered).toContain("Poppins");
    const doc = normalizeStudioDocument({
      width: 999_999,
      height: -5,
      layers: [
        { type: "rect", x: 10, y: 10, fill: "url(javascript:alert(1))", stroke: "javascript:x" },
        { type: "text", text: "a".repeat(100), fontSize: 99999 },
      ],
      audio: [{ source: { assetId: "abc" }, name: "Trilha" }],
    });
    expect(doc.width).toBe(8192);
    expect(doc.height).toBe(16);
    expect(doc.layers[0]!.fill).toBeUndefined();
    expect(doc.layers[0]!.stroke).toBeUndefined();
    expect(doc.layers[1]!.fontSize).toBe(2000);
    expect(doc.layers[1]!.text!.length).toBe(100);
    expect(doc.audio).toHaveLength(1);
  });

  it("renders a layered frame with gradients, masks, vectors, typography and transitions", async () => {
    const doc = baseDocument();
    const rendered = await renderStudioFrame(doc, { timeMs: 200 });
    expect(rendered.contentType).toBe("image/png");
    expect(rendered.width).toBe(640);
    expect(rendered.height).toBe(480);
    expect(rendered.layersRendered).toBe(4);
    expect(rendered.missingAssets).toEqual([]);
    expect(rendered.missingFonts).toEqual([]);
    const meta = await sharp(rendered.buffer).metadata();
    expect(meta.width).toBe(640);
    expect(meta.height).toBe(480);

    // Pixel probes prove real composition (not an empty canvas / description).
    const { data, info } = await sharp(rendered.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => {
      const idx = (y * info.width + x) * info.channels;
      return [data[idx]!, data[idx + 1]!, data[idx + 2]!];
    };
    const accent = pixel(160, 80);
    expect(accent[0]! + accent[1]! + accent[2]!).toBeGreaterThan(20);
    const circle = pixel(500, 300);
    expect(circle[2]!).toBeGreaterThan(150); // cyan-ish ellipse
    const star = pixel(560, 80);
    expect(star[0]!).toBeGreaterThan(150); // amber vector star

    // Animated x + fade-in produce a different frame at t=1000ms.
    const later = await renderStudioFrame(doc, { timeMs: 1000 });
    expect(later.buffer.equals(rendered.buffer)).toBe(false);
    const laterData = await sharp(later.buffer).ensureAlpha().raw().toBuffer();
    expect(laterData.equals(data)).toBe(false);
  });

  it("supports image layers, alpha masks, crop/fit and output formats/scale", async () => {
    const image = makePng(300, 200, "#E11D48");
    const doc = normalizeStudioDocument({
      width: 400,
      height: 300,
      background: "#000000",
      layers: [
        {
          id: "photo",
          type: "image",
          x: 50,
          y: 50,
          width: 300,
          height: 200,
          source: { dataUrl: `data:image/png;base64,${image.toString("base64")}` },
          fit: "cover",
          crop: { x: 0, y: 0, width: 0.5, height: 1 },
          effects: { shadow: { color: "rgba(0,0,0,0.4)", blur: 10, offsetX: 0, offsetY: 4 }, saturation: 1.1 },
        },
        {
          id: "masked",
          type: "rect",
          x: 250,
          y: 170,
          width: 100,
          height: 100,
          fill: "#22C55E",
          mask: { type: "alpha", source: { dataUrl: `data:image/png;base64,${image.toString("base64")}` }, width: 100, height: 100 },
        },
      ],
    });
    const result = await renderStudioFrame(doc, { format: "jpeg", quality: 0.8, scale: 0.5 });
    expect(result.contentType).toBe("image/jpeg");
    expect(result.width).toBe(200);
    expect(result.height).toBe(150);
    const meta = await sharp(result.buffer).metadata();
    expect(meta.format).toBe("jpeg");
    const webp = await renderStudioFrame(doc, { format: "webp" });
    expect(webp.contentType).toBe("image/webp");
    expect(webp.missingAssets).toEqual([]);
  });

  it("reports missing assets as placeholders instead of crashing", async () => {
    const doc = normalizeStudioDocument({
      width: 200,
      height: 200,
      layers: [{ id: "missing", type: "image", x: 0, y: 0, width: 200, height: 200, source: { assetId: "not-found" } }],
    });
    const rendered = await renderStudioFrame(doc, { resolver: async () => null });
    expect(rendered.missingAssets.length).toBe(1);
    expect(rendered.buffer.length).toBeGreaterThan(100);
  });

  it("evaluates keyframes with easing and transforms", () => {
    const doc = baseDocument();
    const accent = doc.layers[0]!;
    expect(evaluateLayerProps(accent, 0).x).toBe(40);
    expect(evaluateLayerProps(accent, 500).x).toBe(190);
    expect(evaluateLayerProps(accent, 1000).x).toBe(340);
    expect(evaluateLayerProps(accent, 5000).x).toBe(340);
  });
});

describe("Creative Studio structured editing", () => {
  it("adds, updates, reorders, duplicates and removes layers with keyframes", () => {
    const doc = defaultStudioTemplate("image", { name: "Marca", palette: { primary: "#112233", background: "#000000", text: "#ffffff", accent: "#ffaa00" } });
    const added = editStudioLayers(doc, "add", {
      layer: { id: "badge", name: "Selo", type: "star", x: 20, y: 20, width: 120, height: 120, fill: "#FFD166", sides: 6 },
    });
    const badge = added.layer!;
    expect(badge.type).toBe("star");
    const updated = editStudioLayers(added.document, "update", {
      layerId: badge.id,
      patch: { x: 90, keyframe: { property: "rotation", timeMs: 0, value: 0 } },
    });
    expect(updated.layer!.x).toBe(90);
    expect(updated.layer!.keyframes).toHaveLength(1);
    const rotated = editStudioLayers(updated.document, "update", {
      layerId: badge.id,
      patch: { keyframe: { property: "rotation", timeMs: 1000, value: 360, easing: "ease-in-out" } },
    });
    expect(rotated.layer!.keyframes).toHaveLength(2);
    const dup = editStudioLayers(rotated.document, "duplicate", { layerId: badge.id });
    expect(dup.document.layers).toHaveLength(rotated.document.layers.length + 1);
    const reordered = editStudioLayers(dup.document, "reorder", { layerId: dup.layerId!, index: 0 });
    expect(reordered.document.layers[0]!.id).toBe(dup.layerId);
    const removed = editStudioLayers(reordered.document, "remove", { layerId: dup.layerId! });
    expect(removed.document.layers.some((layer) => layer.id === dup.layerId)).toBe(false);
    expect(studioDocumentSummary(removed.document).layerCount).toBeGreaterThan(0);
  });
});

describe("OpenTimelineIO JSON import/export", () => {
  it("exports Timeline.1 and round-trips layers, timing, masks, keyframes, audio and metadata", () => {
    const doc = baseDocument();
    doc.audio = [{ id: "music", name: "Trilha", source: { assetId: "asset-music" }, startMs: 0, endMs: 2000, volume: 0.8, fadeInMs: 100, fadeOutMs: 200 }];
    doc.markers = [{ id: "m1", timeMs: 500, label: "Oferta" }];
    const otio = studioToOtio(doc);
    expect(otio.OTIO_SCHEMA).toBe("Timeline.1");
    const tracks = (otio.tracks as { children: Array<{ kind: string; children: unknown[] }> }).children;
    expect(tracks.some((track) => track.kind === "Video")).toBe(true);
    expect(tracks.some((track) => track.kind === "Audio")).toBe(true);
    const imported = studioFromOtio(otio);
    expect(imported.name).toBe(doc.name);
    expect(imported.width).toBe(640);
    expect(imported.height).toBe(480);
    expect(imported.layers).toHaveLength(doc.layers.length);
    expect(imported.layers.find((layer) => layer.id === "title")!.text).toBe("Oferta especial");
    expect(imported.layers.find((layer) => layer.id === "title")!.fontFamily).toBe("Poppins");
    expect(imported.layers.find((layer) => layer.id === "circle")!.mask!.type).toBe("rect");
    expect(imported.layers.find((layer) => layer.id === "accent")!.keyframes).toHaveLength(2);
    expect(imported.audio).toHaveLength(1);
    expect(imported.audio[0]!.source.assetId).toBe("asset-music");
    expect(imported.markers[0]!.label).toBe("Oferta");
  });

  it("imports external OTIO clips and transitions, ignoring remote media URLs", () => {
    const otio = {
      OTIO_SCHEMA: "Timeline.1",
      name: "Externo",
      metadata: { squadia_studio: { width: 1080, height: 1920, fps: 30 } },
      tracks: {
        OTIO_SCHEMA: "Stack.1",
        children: [
          {
            OTIO_SCHEMA: "Track.1",
            name: "V1",
            kind: "Video",
            children: [
              {
                OTIO_SCHEMA: "Clip.1",
                name: "Cena 1",
                source_range: { OTIO_SCHEMA: "TimeRange.1", duration: { OTIO_SCHEMA: "RationalTime.1", rate: 24, value: 48 } },
                media_reference: { OTIO_SCHEMA: "ExternalReference.1", target_url: "https://example.invalid/remote.png" },
                metadata: {},
                effects: [{ OTIO_SCHEMA: "Transition.1", transition_type: "SMPTE_Dissolve", in_offset: { value: 12 }, out_offset: { value: 12 } }],
              },
              { OTIO_SCHEMA: "Gap.1", name: "Gap", source_range: { duration: { value: 24 } }, metadata: {} },
              {
                OTIO_SCHEMA: "Clip.1",
                name: "Cena 2",
                source_range: { duration: { value: 24 } },
                media_reference: { OTIO_SCHEMA: "ExternalReference.1", target_url: "asset://asset-123" },
                metadata: {},
              },
            ],
          },
        ],
      },
    };
    const doc = studioFromOtio(otio);
    expect(doc.layers).toHaveLength(2);
    expect(doc.layers[0]!.source).toBeUndefined();
    expect(doc.layers[0]!.transitionIn?.durationMs).toBe(500);
    expect(doc.layers[0]!.endMs! - doc.layers[0]!.startMs!).toBe(2000);
    expect(doc.layers[1]!.startMs).toBe(3000);
    expect(doc.layers[1]!.source).toEqual({ assetId: "asset-123", mediaType: "image" });
    expect(() => studioFromOtio({ OTIO_SCHEMA: "Clip.1" })).toThrow(/OTIO/);
  });
});
