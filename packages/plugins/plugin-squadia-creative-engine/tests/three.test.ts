import { describe, expect, it } from "vitest";
import {
  applyThreeEdits,
  assertThreeSecurity,
  buildThreeCompositionHtml,
  buildThreeEffectsPreset,
  buildThreeLightingPreset,
  buildThreeScene,
  exportThreeEditableBundle,
  exportThreeSceneJson,
  hashThreeScene,
  injectThreePreviewAssets,
  normalizeThreeScene,
  parseThreeInstruction,
  parseThreeModelMetadata,
  scanThreeSecurity,
  summarizeThreeScene,
  THREE_INTEROP_LIMITATIONS,
  THREE_RUNTIME_ASSET,
  THREE_SCENE_SCHEMA,
  type ThreeSceneDocument,
} from "../src/three.js";
import type { BrandKit } from "../src/types.js";

const brand: BrandKit = {
  id: "brand-1",
  companyId: "company-1",
  name: "SquadIA",
  language: "pt-BR",
  palette: { primary: "#D9A441", secondary: "#1E5B8F", accent: "#E8C477", background: "#0B101C", surface: "#141D2D", text: "#F4F7FC", muted: "#A9B6CA" },
  fonts: { heading: "Poppins", body: "Inter" },
  logos: [],
  guidelines: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const logoAsset = { assetId: "asset-logo", path: "assets/media/logo.png", filename: "logo.png", contentType: "image/png", role: "logo", sha256: "a".repeat(64) };

function build(template: string, prompt = "", extra: Record<string, unknown> = {}): ThreeSceneDocument {
  return buildThreeScene({
    name: `Cena ${template}`,
    prompt: prompt || `cena ${template}`,
    brief: { product: "Café Serra Alta", headline: "Café Serra Alta", subheadline: "Torra artesanal", callToAction: "Peça agora", mandatoryText: "100% arábica" },
    brand,
    template,
    width: 1280,
    height: 720,
    fps: 30,
    durationSeconds: 6,
    seed: 42,
    assets: [logoAsset],
    data: [{ label: "Aroma", value: 90 }, { label: "Corpo", value: 70 }],
    ...extra,
  });
}

function minimalGlb(json: Record<string, unknown>): Uint8Array {
  const jsonBytes = Buffer.from(JSON.stringify(json), "utf8");
  const padded = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
  const total = 12 + 8 + padded.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  return new Uint8Array(out);
}

describe("Three.js scene schema, security and generator", () => {
  it("normalizes a scene with schema squadia.3d.scene.v1 and clamps unsafe values", () => {
    const doc = normalizeThreeScene({
      name: "Teste",
      width: 999999,
      height: 10,
      durationSeconds: 9999,
      seed: -5,
      objects: [{ id: "a", type: "sphere", materialId: "missing", position: [1, 2, 3] }],
      materials: { m: { type: "shader", fragmentShader: "void main(){ gl_FragColor = vec4(1.0); }" } },
      lights: [{ id: "l", type: "spot", intensity: 99999 }],
      effects: [{ id: "b", type: "bloom", strength: 999 }],
      assets: [{ path: "https://cdn.example.com/model.glb" }],
    });
    expect(doc.schema).toBe(THREE_SCENE_SCHEMA);
    expect(doc.width).toBe(7680);
    expect(doc.height).toBe(64);
    expect(doc.durationSeconds).toBeLessThanOrEqual(120);
    expect(doc.seed).toBeGreaterThanOrEqual(1);
    expect(doc.objects[0]!.materialId).toBe("default");
    expect(doc.assets).toHaveLength(0); // remote asset path rejected by sanitizer
    expect(doc.lights[0]!.intensity).toBeLessThanOrEqual(100);
    expect(doc.effects[0]!.strength).toBeLessThanOrEqual(4);
    expect(scanThreeSecurity(doc).ok).toBe(true);
  });

  it("blocks unsafe shaders and remote assets with explicit findings", () => {
    const unsafeShader = {
      schema: THREE_SCENE_SCHEMA,
      materials: { bad: { type: "shader", fragmentShader: 'void main(){ fetch("https://evil.example/x"); }' } },
    };
    const scan = scanThreeSecurity(unsafeShader);
    expect(scan.ok).toBe(false);
    expect(scan.findings.some((f) => f.code === "unsafe_shader_code")).toBe(true);
    expect(() => assertThreeSecurity(unsafeShader)).toThrow(/segurança/i);
    const remoteAsset = { schema: THREE_SCENE_SCHEMA, assets: [{ path: "https://cdn.example.com/a.png" }] };
    expect(scanThreeSecurity(remoteAsset).findings.some((f) => f.code === "remote_asset_url")).toBe(true);
    const traversal = { schema: THREE_SCENE_SCHEMA, objects: [{ id: "m", type: "model", src: "assets/../secret.glb" }] };
    expect(scanThreeSecurity(traversal).findings.some((f) => f.code === "unsafe_asset_path")).toBe(true);
    const customPath = { schema: THREE_SCENE_SCHEMA, materials: { m: { type: "physical", map: "https://cdn.example.com/x.png" } } };
    expect(scanThreeSecurity(customPath).ok).toBe(false);
  });

  it.each(["logo", "product", "commercial", "packaging", "environment", "data", "abstract"])("generates a complete, valid and deterministic %s scene", (template) => {
    const doc = build(template);
    expect(doc.schema).toBe(THREE_SCENE_SCHEMA);
    expect(doc.template).toBe(template);
    expect(doc.objects.length).toBeGreaterThan(3);
    expect(doc.lights.length).toBeGreaterThan(0);
    expect(doc.camera.fov).toBeGreaterThan(10);
    expect(doc.animations.length).toBeGreaterThan(0);
    expect(doc.materials.default).toBeDefined();
    expect(scanThreeSecurity(doc).ok).toBe(true);
    const summary = summarizeThreeScene(doc);
    expect((summary.counts as Record<string, number>).objects).toBe(doc.objects.length);
    expect(summary.missingAssetRefs).toEqual([]);
    const again = build(template);
    expect(JSON.stringify(again.objects)).toBe(JSON.stringify(doc.objects));
    expect(JSON.stringify(again.animations)).toBe(JSON.stringify(doc.animations));
    expect(hashThreeScene(again)).toBe(hashThreeScene(doc));
  });

  it("preserves brand identity in packaging (logo asset, palette, mandatory text) and supports 360 spin", () => {
    const doc = build("packaging", "embalagem premium 360 da linha", { durationSeconds: 7 });
    const labelMaterial = Object.values(doc.materials).find((m) => m.label);
    expect(labelMaterial?.label?.logoAsset).toBe("assets/media/logo.png");
    expect(labelMaterial?.label?.title).toBe("Café Serra Alta");
    expect(String(labelMaterial?.label?.footer)).toContain("100% arábica");
    expect(labelMaterial?.label?.background).toBe(brand.palette.background.toLowerCase());
    const spin = doc.animations.find((a) => a.targetId === "packaging-group" && a.property === "rotation");
    expect(spin).toBeDefined();
    expect(spin!.keyframes.some((k) => Array.isArray(k.value) && Number(k.value[1]) === 360)).toBe(true);
  });

  it("generates original data-driven bars and custom shader material for abstract scenes", () => {
    const dataDoc = build("data", "infográfico 3D de indicadores");
    expect(dataDoc.objects.filter((o) => o.id.startsWith("bar-"))).toHaveLength(2);
    const abstract = build("abstract", "vfx abstrato com shader");
    expect(Object.values(abstract.materials).some((m) => m.type === "shader" && m.fragmentShader?.includes("uTime"))).toBe(true);
  });

  it("applies incremental edits preserving untouched objects/materials/lights/effects", () => {
    const doc = build("packaging", "embalagem premium");
    const originalObjectIds = doc.objects.map((o) => o.id);
    const originalLightIds = doc.lights.map((l) => l.id);
    const applied = applyThreeEdits(doc, [
      { type: "set_material", materialId: "packBody", material: { color: "#b87333", metalness: 0.95, roughness: 0.2 } },
      { type: "apply_lighting_preset", preset: "cinematic" },
      { type: "set_environment", preset: "neon" },
      { type: "set_effects", effects: buildThreeEffectsPreset("film") },
      { type: "update_object", objectId: "pack-body", patch: { position: [0.1, 0.2, 0] } },
      { type: "set_duration", durationSeconds: 9 },
    ]);
    expect(applied.changed.length).toBe(6);
    expect(applied.doc.materials.packbody?.color).toBe("#b87333");
    expect(applied.doc.lights.some((l) => l.id === "key" && l.type === "spot")).toBe(true);
    expect(applied.doc.environment.type).toBe("gradient");
    expect(applied.doc.effects.map((e) => e.type)).toContain("grain");
    expect(applied.doc.durationSeconds).toBe(9);
    // Objects not touched remain exactly equal (incremental edit, no rebuild).
    for (const id of originalObjectIds.filter((i) => i !== "pack-body")) {
      expect(applied.doc.objects.find((o) => o.id === id)).toEqual(doc.objects.find((o) => o.id === id));
    }
    expect(applied.preserved.objects).toBeGreaterThan(0);
    void originalLightIds;
  });

  it("clones a shared material when targeting one object and preserves the other object's material", () => {
    const doc = normalizeThreeScene({
      name: "Compartilhado",
      objects: [
        { id: "a", type: "box", materialId: "shared" },
        { id: "b", type: "box", materialId: "shared" },
      ],
      materials: { shared: { id: "shared", type: "physical", color: "#111111", metalness: 0.1, roughness: 0.5 } },
    });
    const applied = applyThreeEdits(doc, [{ type: "set_material", objectId: "a", material: { color: "#ff0000" } }]);
    const matA = applied.doc.materials[applied.doc.objects.find((o) => o.id === "a")!.materialId!];
    const matB = applied.doc.materials[applied.doc.objects.find((o) => o.id === "b")!.materialId!];
    expect(matA.color).toBe("#ff0000");
    expect(matB.color).toBe("#111111");
    expect(applied.doc.materials.shared?.color).toBe("#111111");
  });

  it("parses natural-language instructions into structured incremental operations", () => {
    const doc = build("product", "produto 3D");
    const opsColor = parseThreeInstruction("deixe o produto dourado e metálico, fundo #102030", doc);
    expect(opsColor.some((o) => o.type === "set_material")).toBe(true);
    expect(opsColor.some((o) => o.type === "set_environment")).toBe(true);
    const applied = applyThreeEdits(doc, opsColor);
    expect(Object.values(applied.doc.materials).some((m) => m.color === "#d4af37" && m.metalness === 0.95)).toBe(true);
    expect(applied.doc.environment.background).toBe("#102030");
    const opsLight = parseThreeInstruction("iluminação cinematográfica e efeitos neon", doc);
    expect(opsLight.some((o) => o.type === "apply_lighting_preset" && o.preset === "cinematic")).toBe(true);
    expect(opsLight.some((o) => o.type === "apply_effects_preset" && o.preset === "neon")).toBe(true);
    const opsSpin = parseThreeInstruction("gire 360 graus", doc);
    expect(opsSpin.some((o) => o.type === "set_animation")).toBe(true);
    const opsTitle = parseThreeInstruction('troque o título para "Edição especial"', doc);
    expect(opsTitle.some((o) => o.type === "set_overlay")).toBe(true);
    const opsCam = parseThreeInstruction("aproxime a câmera", doc);
    expect(opsCam.some((o) => o.type === "animate_camera")).toBe(true);
    const packDoc = build("packaging", "embalagem premium");
    const opsCap = parseThreeInstruction("deixe a tampa prateada e metálica", packDoc);
    const capEdit = applyThreeEdits(packDoc, opsCap);
    expect(capEdit.changed.some((c) => c.type === "set_material" && c.target === "packcap")).toBe(true);
    expect(capEdit.doc.materials.packcap?.color).toBe("#c0c5ce");
    expect(capEdit.doc.materials.packbody?.color).toBe(packDoc.materials.packbody?.color);
  });

  it("parses GLB/glTF metadata, accepts embedded resources and rejects remote/external resources", () => {
    const glb = minimalGlb({
      asset: { version: "2.0", generator: "Blender 4.2.9" },
      scenes: [{}],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [] }],
      materials: [{ name: "Gold" }],
      textures: [],
      images: [],
      animations: [{ channels: [] }],
      extensionsUsed: ["KHR_draco_mesh_compression"],
    });
    const meta = parseThreeModelMetadata(glb, "modelo.glb");
    expect(meta.container).toBe("glb");
    expect(meta.generator).toBe("Blender 4.2.9");
    expect(meta.meshes).toBe(1);
    expect(meta.materials).toBe(1);
    expect(meta.animations).toBe(1);
    expect(meta.compressed.draco).toBe(true);
    expect(meta.warnings.join(" ")).toMatch(/Draco/i);
    const remoteGltf = new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" }, buffers: [{ uri: "https://cdn.example.com/a.bin" }] }));
    expect(() => parseThreeModelMetadata(remoteGltf, "remote.gltf")).toThrow(/remoto|remote/i);
    const externalGltf = new TextEncoder().encode(JSON.stringify({ asset: { version: "2.0" }, buffers: [{ uri: "model.bin" }] }));
    expect(() => parseThreeModelMetadata(externalGltf, "external.gltf")).toThrow(/externo/i);
    expect(() => parseThreeModelMetadata(new Uint8Array([1, 2, 3]), "bad.glb")).toThrow();
  });

  it("builds a HyperFrames-compatible deterministic composition HTML without network, wall clock or CDN", () => {
    const doc = build("logo", "logo 3D animado");
    doc.overlay = [{ id: "ov-1", role: "headline", text: "<script>alert(1)</script>", start: 0.2, duration: 4, position: "bottom-left" }];
    const html = buildThreeCompositionHtml(doc, { "assets/media/logo.png": { base64: "iVBORw0KGgo=", contentType: "image/png" } });
    expect(html).toContain('data-composition-id="main"');
    expect(html).toContain('data-duration="6"');
    expect(html).toContain('<script src="assets/vendor/gsap.min.js"></script>');
    expect(html).toContain(`<script src="${THREE_RUNTIME_ASSET}"></script>`);
    expect(html).toContain("gsap.timeline({ paused: true })");
    expect(html).toContain('window.__timelines["main"] = tl');
    expect(html).toContain("SquadiaThree.mountComposition");
    expect(html).toContain("assets/media/logo.png");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/Math\.random|Date\.now|performance\.now|requestAnimationFrame|\bfetch\(/);
    const template = buildThreeCompositionHtml(doc, {}, { assetsPlaceholder: true });
    expect(template).toContain("/*__SQUADIA_THREE_ASSETS_JSON__*/{}");
    const injected = injectThreePreviewAssets(template, { "assets/media/logo.png": { base64: "QUJD", contentType: "image/png" } });
    expect(injected).not.toContain("/*__SQUADIA_THREE_ASSETS_JSON__*/{}");
    expect(injected).toContain('"assets/media/logo.png":{"base64":"QUJD"');
  });

  it("exports a self-contained editable ZIP bundle with scene3d, HTML, runtime, README and license/interop notices", () => {
    const doc = build("packaging", "embalagem premium");
    const html = buildThreeCompositionHtml(doc, {});
    const bundle = exportThreeEditableBundle({
      doc, html, assets: [{ path: "assets/media/logo.png", bytes: new Uint8Array([1, 2, 3]) }],
      runtimeBytes: new TextEncoder().encode("/* runtime */"), gsapBytes: new TextEncoder().encode("/* gsap */"),
      projectId: "p1", title: "Embalagem",
    });
    expect(bundle.filename).toMatch(/-three-editable\.zip$/);
    expect(bundle.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(bundle.includedAssets).toEqual(["assets/media/logo.png"]);
    expect(bundle.bytes.length).toBeGreaterThan(100);
    expect(THREE_INTEROP_LIMITATIONS.length).toBeGreaterThanOrEqual(4);
    expect(exportThreeSceneJson(doc)).toContain(THREE_SCENE_SCHEMA);
  });

  it("builds lighting and effects presets with bounded parameters", () => {
    for (const preset of ["studio", "product", "cinematic", "soft", "dramatic", "rim", "neon", "outdoor", "golden"]) {
      const lights = buildThreeLightingPreset(preset, brand.palette as unknown as Record<string, string>, [0, 1, 0]);
      expect(lights.length).toBeGreaterThanOrEqual(3);
      for (const light of lights) {
        expect(light.intensity).toBeGreaterThan(0);
        expect(light.intensity).toBeLessThan(10);
      }
    }
    for (const preset of ["clean", "product", "cinematic", "film", "neon", "soft", "none"]) {
      const effects = buildThreeEffectsPreset(preset);
      if (preset === "none") expect(effects).toHaveLength(0);
      else expect(effects.length).toBeGreaterThan(0);
    }
    expect(() => assertThreeSecurity({ schema: THREE_SCENE_SCHEMA, materials: { m: { type: "shader", fragmentShader: "void main(){ eval(1); }" } } })).toThrow();
  });
});
