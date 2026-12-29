import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ComponentManager } from "./components.js";
import { CreativeError, errorMessageOf } from "./errors.js";
import { getFfmpegCapabilities, selectEncoders } from "./media.js";
import { mimeForExtension, newId, safeSegment, sanitizeFilename } from "./paths.js";
import { runProcess } from "./process-runner.js";
import type { JsonObject } from "./types.js";

export type BlenderOperation = "still" | "animation" | "export_blend" | "export_glb" | "export_gltf" | "export_obj" | "export_fbx" | "export_stl" | "scene_info";

export interface BlenderMaterialSpec {
  name?: string;
  baseColor: string | [number, number, number] | [number, number, number, number];
  metallic?: number;
  roughness?: number;
  emission?: string | [number, number, number];
  emissionStrength?: number;
  alpha?: number;
  transmission?: number;
  texture?: BlenderAssetRef;
}

export interface BlenderAssetRef {
  assetId?: string;
  artifactId?: string;
  attachmentId?: string;
  filePath?: string;
  dataBase64?: string;
  filename?: string;
}

export interface BlenderObjectSpec {
  name?: string;
  type:
    | "cube" | "sphere" | "uv_sphere" | "cylinder" | "cone" | "plane" | "torus" | "circle"
    | "text" | "mesh" | "import";
  location?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  dimensions?: [number, number, number];
  material?: BlenderMaterialSpec;
  vertices?: number[][];
  faces?: number[][];
  text?: string;
  extrude?: number;
  size?: number;
  importFormat?: "glb" | "gltf" | "obj" | "fbx" | "stl";
  importSource?: BlenderAssetRef;
  bevel?: { width?: number; segments?: number };
  subdivision?: number;
  array?: { count?: number; offset?: [number, number, number] };
  smooth?: boolean;
  keyframes?: BlenderKeyframeSpec[];
}

export interface BlenderKeyframeSpec {
  frame: number;
  location?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  energy?: number;
  lens?: number;
  easing?: "linear" | "bezier" | "constant";
}

export interface BlenderLightSpec {
  name?: string;
  type: "area" | "point" | "sun" | "spot";
  location?: [number, number, number];
  target?: [number, number, number];
  rotation?: [number, number, number];
  color?: string | [number, number, number];
  energy?: number;
  size?: number;
  spotSize?: number;
  keyframes?: BlenderKeyframeSpec[];
}

export interface BlenderCameraSpec {
  name?: string;
  location: [number, number, number];
  target: [number, number, number];
  lens?: number;
  type?: "perspective" | "ortho";
  orthoScale?: number;
  sensorWidth?: number;
  backgroundObject?: string;
  keyframes?: BlenderKeyframeSpec[];
}

export interface BlenderSceneSpec {
  schema: "squadia.blender.scene.v1";
  name: string;
  engine: "CYCLES" | "BLENDER_EEVEE_NEXT" | "BLENDER_WORKBENCH";
  device: "CPU" | "GPU";
  resolution: { width: number; height: number; percentage?: number };
  samples?: number;
  transparent?: boolean;
  colorMode?: "RGBA" | "RGB";
  frameRate?: number;
  world?: { color?: string | [number, number, number]; strength?: number; texture?: BlenderAssetRef };
  camera?: BlenderCameraSpec;
  objects: BlenderObjectSpec[];
  lights: BlenderLightSpec[];
  animation?: { frameStart?: number; frameEnd?: number; fps?: number; durationSeconds?: number };
  render?: {
    format: "PNG" | "JPEG" | "WEBP";
    quality?: number;
    frame?: number;
  };
  /** Export options for export_* operations. */
  export?: { applyModifiers?: boolean; selectedOnly?: boolean };
  metadata?: JsonObject;
}

export interface NormalizedBlenderScene extends BlenderSceneSpec {
  resolution: { width: number; height: number; percentage: number };
  samples: number;
  transparent: boolean;
  colorMode: "RGBA" | "RGB";
  frameRate: number;
  animation: { frameStart: number; frameEnd: number; fps: number; durationSeconds: number };
  render: { format: "PNG" | "JPEG" | "WEBP"; quality: number; frame: number };
}

const MAX_DIMENSION = 4096;
const MAX_OBJECTS = 300;
const MAX_LIGHTS = 32;
const MAX_KEYFRAMES = 240;
const MAX_ANIMATION_FRAMES = 1800;
const SAFE_NAME = /^[A-Za-z0-9_. -]{1,80}$/;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = asNumber(value);
  return num === undefined ? fallback : Math.max(min, Math.min(max, num));
}

function vec3(value: unknown, fallback: [number, number, number] = [0, 0, 0]): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const nums = value.slice(0, 3).map((v) => asNumber(v));
  if (nums.some((n) => n === undefined)) return fallback;
  return [Math.max(-1e5, Math.min(1e5, nums[0]!)), Math.max(-1e5, Math.min(1e5, nums[1]!)), Math.max(-1e5, Math.min(1e5, nums[2]!))];
}

function cleanName(value: unknown, fallback: string): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw && SAFE_NAME.test(raw)) return raw;
  return fallback;
}

function cleanMaterial(raw: unknown): BlenderMaterialSpec | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const baseColor = record.baseColor;
  let color: BlenderMaterialSpec["baseColor"] = "#cccccc";
  if (typeof baseColor === "string" || Array.isArray(baseColor)) color = baseColor as BlenderMaterialSpec["baseColor"];
  const material: BlenderMaterialSpec = {
    name: typeof record.name === "string" ? cleanName(record.name, "Material") : undefined,
    baseColor: color,
    metallic: clampNumber(record.metallic, 0, 1, 0),
    roughness: clampNumber(record.roughness, 0, 1, 0.5),
    emissionStrength: clampNumber(record.emissionStrength, 0, 50, 0),
    alpha: clampNumber(record.alpha, 0, 1, 1),
    transmission: clampNumber(record.transmission, 0, 1, 0),
  };
  if (record.emission !== undefined) material.emission = record.emission as BlenderMaterialSpec["emission"];
  if (record.texture && typeof record.texture === "object" && !Array.isArray(record.texture)) {
    material.texture = record.texture as BlenderAssetRef;
  }
  return material;
}

function cleanAssetRef(raw: unknown): BlenderAssetRef | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const ref: BlenderAssetRef = {};
  for (const key of ["assetId", "artifactId", "attachmentId", "filePath", "dataBase64", "filename"] as const) {
    if (typeof record[key] === "string" && (record[key] as string).trim()) ref[key] = (record[key] as string).slice(0, 30 * 1024 * 1024);
  }
  return Object.keys(ref).length > 0 ? ref : undefined;
}

function cleanKeyframes(raw: unknown): BlenderKeyframeSpec[] | undefined {
  const list = asArray(raw)
    .map((entry) => {
      const record = asRecord(entry);
      const frame = asNumber(record.frame);
      if (frame === undefined) return null;
      const keyframe: BlenderKeyframeSpec = { frame: Math.max(0, Math.min(100_000, Math.round(frame))) };
      if (record.location !== undefined) keyframe.location = vec3(record.location);
      if (record.rotation !== undefined) keyframe.rotation = vec3(record.rotation);
      if (record.scale !== undefined) keyframe.scale = vec3(record.scale, [1, 1, 1]);
      if (asNumber(record.energy) !== undefined) keyframe.energy = Math.max(0, Math.min(1_000_000, asNumber(record.energy)!));
      if (asNumber(record.lens) !== undefined) keyframe.lens = Math.max(1, Math.min(500, asNumber(record.lens)!));
      if (["linear", "bezier", "constant"].includes(String(record.easing))) keyframe.easing = record.easing as BlenderKeyframeSpec["easing"];
      return keyframe;
    })
    .filter((entry): entry is BlenderKeyframeSpec => Boolean(entry))
    .slice(0, MAX_KEYFRAMES);
  return list.length > 0 ? list : undefined;
}

export function normalizeBlenderScene(raw: unknown): NormalizedBlenderScene {
  const record = asRecord(raw);
  const resolutionRaw = asRecord(record.resolution);
  const width = Math.round(clampNumber(resolutionRaw.width ?? record.width, 16, MAX_DIMENSION, 1024));
  const height = Math.round(clampNumber(resolutionRaw.height ?? record.height, 16, MAX_DIMENSION, 1024));
  const fps = Math.round(clampNumber(record.frameRate ?? asRecord(record.animation).fps, 1, 60, 24));
  const animationRaw = asRecord(record.animation);
  const durationSeconds = clampNumber(animationRaw.durationSeconds, 0.1, 60, 1);
  const frameStart = Math.round(clampNumber(animationRaw.frameStart, 0, MAX_ANIMATION_FRAMES, 1));
  const defaultEnd = frameStart + Math.max(1, Math.round(durationSeconds * fps)) - 1;
  const frameEnd = Math.round(clampNumber(animationRaw.frameEnd, frameStart, MAX_ANIMATION_FRAMES, Math.min(MAX_ANIMATION_FRAMES, defaultEnd)));
  if (frameEnd - frameStart + 1 > MAX_ANIMATION_FRAMES) {
    throw new CreativeError("blender_animation_too_long", `Animação limitada a ${MAX_ANIMATION_FRAMES} frames.`);
  }
  const engines = ["CYCLES", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH", "BLENDER_EEVEE"];
  const engineRaw = engines.includes(String(record.engine)) ? String(record.engine) : "BLENDER_EEVEE_NEXT";
  const engine: NormalizedBlenderScene["engine"] = engineRaw === "BLENDER_EEVEE" ? "BLENDER_EEVEE_NEXT" : engineRaw as NormalizedBlenderScene["engine"];
  const device = String(record.device).toUpperCase() === "GPU" ? "GPU" : "CPU";
  const worldRaw = asRecord(record.world);
  const world = worldRaw && Object.keys(worldRaw).length > 0
    ? {
        color: worldRaw.color as string | [number, number, number] | undefined,
        strength: clampNumber(worldRaw.strength, 0, 100, 1),
        texture: cleanAssetRef(worldRaw.texture),
      }
    : { color: "#0b101c" as string, strength: 0.6 };
  const cameraRaw = asRecord(record.camera);
  let camera: BlenderCameraSpec | undefined;
  if (Object.keys(cameraRaw).length > 0) {
    camera = {
      name: cleanName(cameraRaw.name, "Camera"),
      location: vec3(cameraRaw.location, [4, -4, 3]),
      target: vec3(cameraRaw.target, [0, 0, 0.5]),
      lens: clampNumber(cameraRaw.lens, 10, 300, 50),
      type: cameraRaw.type === "ortho" ? "ortho" : "perspective",
      orthoScale: clampNumber(cameraRaw.orthoScale, 0.1, 1000, 6),
      sensorWidth: clampNumber(cameraRaw.sensorWidth, 10, 100, 36),
      backgroundObject: typeof cameraRaw.backgroundObject === "string" ? cleanName(cameraRaw.backgroundObject, "") : undefined,
      keyframes: cleanKeyframes(cameraRaw.keyframes),
    };
  }
  const objects: BlenderObjectSpec[] = [];
  const allowedTypes: BlenderObjectSpec["type"][] = [
    "cube", "sphere", "uv_sphere", "cylinder", "cone", "plane", "torus", "circle",
    "text", "mesh", "import",
  ];
  for (const entry of asArray(record.objects).slice(0, MAX_OBJECTS)) {
    const obj = asRecord(entry);
    const type = allowedTypes.includes(obj.type as BlenderObjectSpec["type"]) ? obj.type as BlenderObjectSpec["type"] : "cube";
    const spec: BlenderObjectSpec = {
      name: cleanName(obj.name, `${type}_${objects.length + 1}`),
      type,
      location: vec3(obj.location),
      rotation: vec3(obj.rotation),
      scale: vec3(obj.scale, [1, 1, 1]),
      smooth: obj.smooth === true,
      keyframes: cleanKeyframes(obj.keyframes),
    };
    if (obj.dimensions !== undefined) spec.dimensions = vec3(obj.dimensions);
    const material = cleanMaterial(obj.material);
    if (material) spec.material = material;
    if (type === "mesh") {
      spec.vertices = asArray(obj.vertices)
        .filter((v): v is number[] => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n)))
        .slice(0, 20_000) as number[][];
      spec.faces = asArray(obj.faces)
        .filter((f): f is number[] => Array.isArray(f) && f.length >= 3 && f.length <= 8 && f.every((n) => Number.isInteger(n) && Number(n) >= 0))
        .slice(0, 20_000) as number[][];
      if (spec.vertices.length < 3 || spec.faces.length === 0) {
        throw new CreativeError("blender_invalid_mesh", `Objeto mesh "${spec.name}" precisa de vertices (>=3) e faces válidas.`);
      }
    }
    if (type === "text") {
      spec.text = typeof obj.text === "string" ? obj.text.slice(0, 1000) : "SquadIA";
      spec.extrude = clampNumber(obj.extrude, 0, 10, 0.05);
      spec.size = clampNumber(obj.size, 0.05, 100, 1);
    }
    if (type === "import") {
      spec.importSource = cleanAssetRef(obj.importSource ?? obj.source);
      if (!spec.importSource) throw new CreativeError("blender_import_source_required", `Objeto import "${spec.name}" requer importSource.`);
      const format = String(obj.importFormat ?? "").toLowerCase();
      spec.importFormat = ["glb", "gltf", "obj", "fbx", "stl"].includes(format)
        ? format as BlenderObjectSpec["importFormat"]
        : inferImportFormat(spec.importSource.filename);
    }
    if (obj.bevel && typeof obj.bevel === "object") {
      const bevel = obj.bevel as Record<string, unknown>;
      spec.bevel = { width: clampNumber(bevel.width, 0, 10, 0.05), segments: Math.round(clampNumber(bevel.segments, 1, 8, 2)) };
    }
    if (asNumber(obj.subdivision) !== undefined) spec.subdivision = Math.round(clampNumber(obj.subdivision, 0, 4, 0));
    if (obj.array && typeof obj.array === "object") {
      const array = obj.array as Record<string, unknown>;
      spec.array = { count: Math.round(clampNumber(array.count, 1, 100, 2)), offset: vec3(array.offset, [1.2, 0, 0]) };
    }
    objects.push(spec);
  }
  const lights: BlenderLightSpec[] = [];
  const allowedLights = ["area", "point", "sun", "spot"];
  for (const entry of asArray(record.lights).slice(0, MAX_LIGHTS)) {
    const light = asRecord(entry);
    const type = allowedLights.includes(String(light.type)) ? light.type as BlenderLightSpec["type"] : "area";
    lights.push({
      name: cleanName(light.name, `Light_${lights.length + 1}`),
      type,
      location: vec3(light.location, [3, -3, 5]),
      target: vec3(light.target, [0, 0, 0]),
      color: (light.color && (typeof light.color === "string" || Array.isArray(light.color))) ? light.color as BlenderLightSpec["color"] : "#ffffff",
      energy: clampNumber(light.energy, 0, 100_000, 300),
      size: clampNumber(light.size, 0.01, 100, 2),
      spotSize: clampNumber(light.spotSize, 1, 180, 45),
      keyframes: cleanKeyframes(light.keyframes),
    });
  }
  const renderRaw = asRecord(record.render);
  const format = ["PNG", "JPEG", "WEBP"].includes(String(renderRaw.format).toUpperCase())
    ? String(renderRaw.format).toUpperCase() as "PNG" | "JPEG" | "WEBP"
    : "PNG";
  return {
    schema: "squadia.blender.scene.v1",
    name: cleanName(record.name, "SquadIA Scene"),
    engine,
    device,
    resolution: { width, height, percentage: Math.round(clampNumber(resolutionRaw.percentage, 10, 100, 100)) },
    samples: Math.round(clampNumber(record.samples, 1, 1024, engine === "CYCLES" ? 64 : 32)),
    transparent: record.transparent === true,
    colorMode: record.colorMode === "RGB" ? "RGB" : "RGBA",
    frameRate: fps,
    world,
    camera,
    objects,
    lights,
    animation: { frameStart, frameEnd, fps, durationSeconds: Math.max(durationSeconds, (frameEnd - frameStart + 1) / fps) },
    render: { format, quality: Math.round(clampNumber(renderRaw.quality, 1, 100, 90)), frame: Math.round(clampNumber(renderRaw.frame, frameStart, frameEnd, frameStart)) },
    export: {
      applyModifiers: asRecord(record.export).applyModifiers !== false,
      selectedOnly: asRecord(record.export).selectedOnly === true,
    },
    metadata: asRecord(record.metadata) as JsonObject,
  };
}

function inferImportFormat(filename: string | undefined): "glb" | "gltf" | "obj" | "fbx" | "stl" {
  const ext = path.extname(filename ?? "").toLowerCase();
  if (ext === ".gltf") return "gltf";
  if (ext === ".obj") return "obj";
  if (ext === ".fbx") return "fbx";
  if (ext === ".stl") return "stl";
  return "glb";
}

const BLENDER_SCRIPT = String.raw`
import bpy, bmesh, json, math, os, sys
from mathutils import Vector

def log(msg):
    print("SQUADIA_BLENDER_LOG:", msg, flush=True)

def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    out = {}
    i = 0
    while i < len(argv):
        if argv[i].startswith("--") and i + 1 < len(argv):
            out[argv[i][2:]] = argv[i + 1]
            i += 2
        else:
            i += 1
    return out

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def parse_color(value, default=(0.8, 0.8, 0.8, 1.0)):
    if isinstance(value, (list, tuple)):
        vals = [float(x) for x in value[:4]]
        while len(vals) < 3:
            vals.append(1.0)
        if len(vals) == 3:
            vals.append(1.0)
        return tuple(vals)
    if isinstance(value, str):
        s = value.strip()
        if s.startswith("#"):
            h = s[1:]
            if len(h) == 3:
                h = "".join(ch * 2 for ch in h)
            if len(h) == 6:
                h = h + "ff"
            try:
                r = int(h[0:2], 16) / 255.0
                g = int(h[2:4], 16) / 255.0
                b = int(h[4:6], 16) / 255.0
                a = int(h[6:8], 16) / 255.0 if len(h) == 8 else 1.0
                return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), a)
            except Exception:
                pass
    return default

def look_at(obj, location, target):
    loc = Vector(location)
    tgt = Vector(target)
    direction = tgt - loc
    if direction.length < 1e-6:
        direction = Vector((0, 0, -1))
    obj.location = loc
    obj.rotation_mode = 'XYZ'
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

def make_material(spec, workdir):
    name = spec.get("name") or "Material"
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    color = parse_color(spec.get("baseColor", "#cccccc"))
    bsdf.inputs["Base Color"].default_value = color
    def set_input(names, value):
        for key in names:
            if key in bsdf.inputs:
                try:
                    bsdf.inputs[key].default_value = value
                    return
                except Exception:
                    pass
    set_input(["Metallic"], float(spec.get("metallic", 0.0)))
    set_input(["Roughness"], float(spec.get("roughness", 0.5)))
    set_input(["Alpha"], float(spec.get("alpha", 1.0)))
    set_input(["Transmission Weight", "Transmission"], float(spec.get("transmission", 0.0)))
    if spec.get("emission") is not None:
        emit = parse_color(spec.get("emission"))
        set_input(["Emission Color", "Emission"], emit)
        set_input(["Emission Strength"], float(spec.get("emissionStrength", 1.0)))
    tex_rel = spec.get("texture_path")
    if tex_rel:
        tex_path = os.path.join(workdir, tex_rel)
        if os.path.isfile(tex_path):
            img_node = nodes.new("ShaderNodeTexImage")
            img_node.image = bpy.data.images.load(tex_path, check_existing=True)
            mat.node_tree.links.new(img_node.outputs["Color"], bsdf.inputs["Base Color"])
    if float(spec.get("alpha", 1.0)) < 0.999:
        try:
            mat.blend_method = 'BLEND'
        except Exception:
            pass
    return mat

def assign_material(obj, mat):
    if mat is None or obj.data is None:
        return
    try:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    except Exception:
        pass

def set_dimensions(obj, dims):
    if not dims:
        return
    try:
        for i in range(3):
            if dims[i] is not None and dims[i] > 0:
                obj.scale[i] = dims[i]
    except Exception:
        pass

def build_primitive(spec, workdir):
    t = spec.get("type", "cube")
    loc = spec.get("location", [0, 0, 0])
    rot = spec.get("rotation", [0, 0, 0])
    scale = spec.get("scale", [1, 1, 1])
    obj = None
    if t == "cube":
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
        obj = bpy.context.active_object
    elif t in ("sphere", "uv_sphere"):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, segments=32, ring_count=16, location=loc)
        obj = bpy.context.active_object
    elif t == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1, vertices=48, location=loc)
        obj = bpy.context.active_object
    elif t == "cone":
        bpy.ops.mesh.primitive_cone_add(radius1=0.5, radius2=0.0, depth=1, vertices=48, location=loc)
        obj = bpy.context.active_object
    elif t == "plane":
        bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
        obj = bpy.context.active_object
    elif t == "torus":
        bpy.ops.mesh.primitive_torus_add(major_radius=0.5, minor_radius=0.18, major_segments=48, minor_segments=16, location=loc)
        obj = bpy.context.active_object
    elif t == "circle":
        bpy.ops.mesh.primitive_circle_add(radius=0.5, vertices=48, fill_type='NGON', location=loc)
        obj = bpy.context.active_object
    elif t == "text":
        curve = bpy.data.curves.new(type='FONT', name=spec.get("name", "Text"))
        curve.body = str(spec.get("text", "SquadIA"))
        curve.size = float(spec.get("size", 1.0))
        curve.extrude = float(spec.get("extrude", 0.05))
        obj = bpy.data.objects.new(spec.get("name", "Text"), curve)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
    elif t == "mesh":
        mesh = bpy.data.meshes.new(spec.get("name", "Mesh"))
        verts = [tuple(float(x) for x in v) for v in spec.get("vertices", [])]
        faces = [tuple(int(i) for i in f) for f in spec.get("faces", [])]
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(spec.get("name", "Mesh"), mesh)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
    elif t == "import":
        fmt = spec.get("importFormat", "glb")
        rel = spec.get("import_path")
        if not rel:
            raise RuntimeError("import object without import_path")
        filepath = os.path.join(workdir, rel)
        before = set(bpy.data.objects)
        if fmt in ("glb", "gltf"):
            bpy.ops.import_scene.gltf(filepath=filepath)
        elif fmt == "obj":
            if hasattr(bpy.ops.wm, "obj_import"):
                bpy.ops.wm.obj_import(filepath=filepath)
            else:
                bpy.ops.import_scene.obj(filepath=filepath)
        elif fmt == "fbx":
            bpy.ops.import_scene.fbx(filepath=filepath)
        elif fmt == "stl":
            if hasattr(bpy.ops.wm, "stl_import"):
                bpy.ops.wm.stl_import(filepath=filepath)
            else:
                bpy.ops.import_mesh.stl(filepath=filepath)
        else:
            raise RuntimeError("unsupported import format: " + str(fmt))
        imported = [o for o in bpy.data.objects if o not in before]
        roots = [o for o in imported if o.parent is None]
        for root in roots:
            root.location = Vector(root.location) + Vector(loc)
            root.rotation_euler = [math.radians(a) for a in rot]
            root.scale = Vector(root.scale) * Vector(scale)
        bpy.context.view_layer.update()
        return roots[0] if roots else None
    if obj is None:
        return None
    obj.name = spec.get("name", obj.name)
    obj.rotation_mode = 'XYZ'
    obj.rotation_euler = [math.radians(a) for a in rot]
    if t != "text":
        obj.scale = scale
    set_dimensions(obj, spec.get("dimensions"))
    for poly in getattr(obj.data, "polygons", []) if obj.data else []:
        poly.use_smooth = bool(spec.get("smooth", False))
    if spec.get("bevel"):
        b = obj.modifiers.new(name="Bevel", type='BEVEL')
        b.width = float(spec["bevel"].get("width", 0.05))
        b.segments = int(spec["bevel"].get("segments", 2))
    if spec.get("subdivision"):
        m = obj.modifiers.new(name="Subdivision", type='SUBSURF')
        m.levels = int(spec["subdivision"])
        m.render_levels = int(spec["subdivision"])
    if spec.get("array"):
        arr = spec["array"]
        m = obj.modifiers.new(name="Array", type='ARRAY')
        m.count = int(arr.get("count", 2))
        off = arr.get("offset", [1.2, 0, 0])
        m.use_relative_offset = False
        m.use_constant_offset = True
        m.constant_offset_displace = (float(off[0]), float(off[1]), float(off[2]))
    return obj

def apply_keyframes(target, keyframes, is_light=False, is_camera=False, obj=None):
    if not keyframes:
        return
    for kf in keyframes:
        frame = int(kf.get("frame", 0))
        if "location" in kf:
            target.location = [float(x) for x in kf["location"]]
            target.keyframe_insert(data_path="location", frame=frame)
        if "rotation" in kf:
            target.rotation_mode = 'XYZ'
            target.rotation_euler = [math.radians(float(a)) for a in kf["rotation"]]
            target.keyframe_insert(data_path="rotation_euler", frame=frame)
        if "scale" in kf and hasattr(target, "scale") and not is_light and not is_camera:
            target.scale = [float(x) for x in kf["scale"]]
            target.keyframe_insert(data_path="scale", frame=frame)
        if is_light and "energy" in kf and target.data:
            target.data.energy = float(kf["energy"])
            target.data.keyframe_insert(data_path="energy", frame=frame)
        if is_camera and "lens" in kf and target.data:
            target.data.lens = float(kf["lens"])
            target.data.keyframe_insert(data_path="lens", frame=frame)
    easing = next((kf.get("easing") for kf in keyframes if kf.get("easing")), None)
    if easing and target.animation_data and target.animation_data.action:
        mode = {"linear": "LINEAR", "bezier": "BEZIER", "constant": "CONSTANT"}.get(easing, "BEZIER")
        for fc in target.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = mode

def main():
    args = parse_args()
    spec_path = args.get("spec")
    if not spec_path or not os.path.isfile(spec_path):
        raise RuntimeError("scene spec not found")
    workdir = os.path.dirname(os.path.abspath(spec_path))
    with open(spec_path, "r", encoding="utf-8") as f:
        spec = json.load(f)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    engine = spec.get("engine", "BLENDER_EEVEE_NEXT")
    try:
        scene.render.engine = engine
    except Exception:
        try:
            scene.render.engine = 'BLENDER_EEVEE' if engine == 'BLENDER_EEVEE_NEXT' else 'CYCLES'
        except Exception:
            scene.render.engine = 'BLENDER_WORKBENCH'
    if scene.render.engine == 'CYCLES':
        scene.cycles.device = 'GPU' if spec.get("device") == "GPU" else 'CPU'
        scene.cycles.samples = int(spec.get("samples", 64))
        try:
            scene.cycles.use_denoising = True
        except Exception:
            pass
    else:
        try:
            scene.eevee.taa_render_samples = int(spec.get("samples", 32))
        except Exception:
            pass
    res = spec.get("resolution", {})
    scene.render.resolution_x = int(res.get("width", 1024))
    scene.render.resolution_y = int(res.get("height", 1024))
    scene.render.resolution_percentage = int(res.get("percentage", 100))
    scene.render.film_transparent = bool(spec.get("transparent", False))
    scene.render.image_settings.color_mode = spec.get("colorMode", "RGBA")
    render_spec = spec.get("render", {})
    fmt = render_spec.get("format", "PNG")
    scene.render.image_settings.file_format = "PNG" if fmt == "PNG" else ("JPEG" if fmt == "JPEG" else "WEBP")
    if fmt == "JPEG":
        scene.render.image_settings.quality = int(render_spec.get("quality", 90))
    anim = spec.get("animation", {})
    scene.render.fps = int(anim.get("fps", spec.get("frameRate", 24)))
    scene.frame_start = int(anim.get("frameStart", 1))
    scene.frame_end = int(anim.get("frameEnd", scene.frame_start))

    # World
    world_spec = spec.get("world") or {}
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs["Color"].default_value = parse_color(world_spec.get("color", "#0b101c"))
        bg.inputs["Strength"].default_value = float(world_spec.get("strength", 0.6))
        wtex = world_spec.get("texture_path")
        if wtex:
            wpath = os.path.join(workdir, wtex)
            if os.path.isfile(wpath):
                env = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
                env.image = bpy.data.images.load(wpath, check_existing=True)
                world.node_tree.links.new(env.outputs["Color"], bg.inputs["Color"])

    # Materials cache
    materials = {}
    def get_material(mspec):
        if not mspec:
            return None
        key = json.dumps(mspec, sort_keys=True)
        if key not in materials:
            materials[key] = make_material(mspec, workdir)
        return materials[key]

    # Objects
    for ospec in spec.get("objects", []):
        obj = build_primitive(ospec, workdir)
        if obj is None:
            continue
        mat = get_material(ospec.get("material"))
        if mat:
            assign_material(obj, mat)
        apply_keyframes(obj, ospec.get("keyframes"), obj=obj)

    # Lights
    for lspec in spec.get("lights", []):
        ltype = lspec.get("type", "area")
        data = bpy.data.lights.new(name=lspec.get("name", "Light"), type=ltype.upper())
        data.energy = float(lspec.get("energy", 300))
        data.color = parse_color(lspec.get("color", "#ffffff"))[:3]
        if ltype == "area":
            data.size = float(lspec.get("size", 2))
        if ltype == "spot":
            data.spot_size = math.radians(float(lspec.get("spotSize", 45)))
        obj = bpy.data.objects.new(lspec.get("name", "Light"), data)
        bpy.context.collection.objects.link(obj)
        look_at(obj, lspec.get("location", [3, -3, 5]), lspec.get("target", [0, 0, 0]))
        apply_keyframes(obj, lspec.get("keyframes"), is_light=True)

    # Camera
    cam_spec = spec.get("camera")
    if cam_spec:
        cam_data = bpy.data.cameras.new(cam_spec.get("name", "Camera"))
        cam_data.lens = float(cam_spec.get("lens", 50))
        cam_data.sensor_width = float(cam_spec.get("sensorWidth", 36))
        if cam_spec.get("type") == "ortho":
            cam_data.type = 'ORTHO'
            cam_data.ortho_scale = float(cam_spec.get("orthoScale", 6))
        cam = bpy.data.objects.new(cam_spec.get("name", "Camera"), cam_data)
        bpy.context.collection.objects.link(cam)
        look_at(cam, cam_spec.get("location", [4, -4, 3]), cam_spec.get("target", [0, 0, 0.5]))
        apply_keyframes(cam, cam_spec.get("keyframes"), is_camera=True)
        scene.camera = cam
    elif not scene.camera:
        cam_data = bpy.data.cameras.new("AutoCamera")
        cam_data.lens = 50
        cam = bpy.data.objects.new("AutoCamera", cam_data)
        bpy.context.collection.objects.link(cam)
        look_at(cam, [4.5, -4.5, 3.2], [0, 0, 0.4])
        scene.camera = cam

    mode = args.get("mode", "still")
    output = args.get("output")
    result = {"mode": mode, "objects": len(bpy.context.scene.objects), "engine": scene.render.engine, "files": []}

    # Optional export
    export_path = args.get("export")
    export_format = args.get("export-format")
    if export_path and export_format:
        os.makedirs(os.path.dirname(export_path), exist_ok=True)
        if export_format == "blend":
            bpy.ops.wm.save_as_mainfile(filepath=export_path)
        elif export_format in ("glb", "gltf"):
            kwargs = {"filepath": export_path, "export_format": "GLB" if export_format == "glb" else "GLTF_SEPARATE"}
            if spec.get("export", {}).get("applyModifiers", True):
                kwargs["export_apply"] = True
            bpy.ops.export_scene.gltf(**kwargs)
        elif export_format == "obj":
            if hasattr(bpy.ops.wm, "obj_export"):
                bpy.ops.wm.obj_export(filepath=export_path, apply_modifiers=True)
            else:
                bpy.ops.export_scene.obj(filepath=export_path, use_mesh_modifiers=True)
        elif export_format == "fbx":
            bpy.ops.export_scene.fbx(filepath=export_path, use_mesh_modifiers=True)
        elif export_format == "stl":
            bpy.ops.wm.stl_export(filepath=export_path, apply_modifiers=True)
        if os.path.isfile(export_path):
            result["files"].append(os.path.basename(export_path))

    if mode == "still":
        frame = int(render_spec.get("frame", scene.frame_start))
        scene.frame_set(frame)
        os.makedirs(os.path.dirname(output), exist_ok=True)
        scene.render.filepath = output
        bpy.ops.render.render(write_still=True)
        if not os.path.isfile(output):
            raise RuntimeError("render output not created: " + output)
        result["files"].append(os.path.basename(output))
        result["frame"] = frame
    elif mode == "animation":
        frame_dir = output
        os.makedirs(frame_dir, exist_ok=True)
        scene.render.filepath = os.path.join(frame_dir, "frame_")
        scene.render.image_settings.file_format = "PNG"
        bpy.ops.render.render(animation=True)
        files = sorted(f for f in os.listdir(frame_dir) if f.endswith(".png"))
        result["files"] = files
        result["frames"] = len(files)
    elif mode == "scene_info":
        result["objects"] = len(bpy.context.scene.objects)
        result["materials"] = len(bpy.data.materials)
        result["engine"] = scene.render.engine

    print("SQUADIA_BLENDER_RESULT:" + json.dumps(result), flush=True)

try:
    main()
except Exception as exc:
    print("SQUADIA_BLENDER_ERROR:" + str(exc), flush=True)
    sys.exit(1)
`;

export type BlenderAssetResolver = (source: BlenderAssetRef, info: { kind: "import" | "texture"; filename?: string }) => Promise<{ bytes: Buffer; filename?: string; contentType?: string } | null>;

export interface BlenderRunOptions {
  companyId: string;
  operation: BlenderOperation;
  scene: unknown;
  outputPath?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  components: ComponentManager;
  workDir: string;
  resolveAsset?: BlenderAssetResolver;
  onProgress?: (progress: number, label?: string) => void | Promise<void>;
}

export interface BlenderRunResult {
  operation: BlenderOperation;
  scene: NormalizedBlenderScene;
  files: string[];
  primaryOutput: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  engine: string;
  blenderVersion: string | null;
}

async function materializeAsset(
  ref: BlenderAssetRef | undefined,
  kind: "import" | "texture",
  workspace: string,
  resolveAsset: BlenderAssetResolver | undefined,
  index: number,
): Promise<string | undefined> {
  if (!ref) return undefined;
  if (!resolveAsset) throw new CreativeError("blender_asset_resolver_missing", "Resolver de assets ausente para importar arquivo no Blender.");
  const resolved = await resolveAsset(ref, { kind, filename: ref.filename });
  if (!resolved?.bytes?.length) throw new CreativeError("blender_asset_unavailable", `Não foi possível resolver o arquivo para Blender: ${ref.filename ?? ref.assetId ?? ref.artifactId ?? "inline"}`);
  const original = sanitizeFilename(resolved.filename ?? ref.filename ?? (kind === "import" ? `model-${index}.glb` : `texture-${index}.png`), kind);
  const safe = `${String(index).padStart(2, "0")}-${safeSegment(original, kind)}${path.extname(original) ? "" : kind === "import" ? ".glb" : ".png"}`;
  const dir = path.join(workspace, "inputs");
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, safe);
  await writeFile(target, resolved.bytes);
  return path.posix.join("inputs", safe);
}

export async function runBlenderOperation(options: BlenderRunOptions): Promise<BlenderRunResult> {
  const scene = normalizeBlenderScene(options.scene);
  const resolved = await options.components.resolveBinary("blender");
  if (!resolved) {
    throw new CreativeError(
      "component_required",
      "Blender não está instalado. Instale o componente \"blender\" com creative_components_install (requer authorize=true; ~350 MB, licença GPL-3.0) ou defina SQUADIA_BLENDER_PATH.",
      { binary: "blender", componentId: "blender", requiresAuthorization: true },
    );
  }
  const workspace = path.join(options.workDir, `blender-${newId().slice(0, 8)}`);
  await mkdir(workspace, { recursive: true });
  await mkdir(path.join(workspace, "inputs"), { recursive: true });
  await mkdir(path.join(workspace, "frames"), { recursive: true });

  const scriptPath = path.join(workspace, "build_scene.py");
  await writeFile(scriptPath, BLENDER_SCRIPT, "utf8");

  // Copy referenced assets into the isolated workspace and rewrite paths.
  const prepared: NormalizedBlenderScene = JSON.parse(JSON.stringify(scene)) as NormalizedBlenderScene;
  let assetIndex = 0;
  for (const object of prepared.objects) {
    if (object.type === "import" && object.importSource) {
      const rel = await materializeAsset(object.importSource, "import", workspace, options.resolveAsset, assetIndex++);
      (object as BlenderObjectSpec & { import_path?: string }).import_path = rel;
      delete (object as { importSource?: unknown }).importSource;
    }
    const material = object.material as (BlenderMaterialSpec & { texture_path?: string }) | undefined;
    if (material?.texture) {
      const rel = await materializeAsset(material.texture, "texture", workspace, options.resolveAsset, assetIndex++);
      material.texture_path = rel;
      delete material.texture;
    }
  }
  if (prepared.world) {
    const worldAny = prepared.world as { texture?: BlenderAssetRef; texture_path?: string };
    if (worldAny.texture) {
      const rel = await materializeAsset(worldAny.texture, "texture", workspace, options.resolveAsset, assetIndex++);
      worldAny.texture_path = rel;
      delete worldAny.texture;
    }
  }
  const specPath = path.join(workspace, "scene.json");
  await writeFile(specPath, JSON.stringify(prepared), "utf8");

  const modeMap: Record<BlenderOperation, string> = {
    still: "still",
    animation: "animation",
    scene_info: "scene_info",
    export_blend: "export",
    export_glb: "export",
    export_gltf: "export",
    export_obj: "export",
    export_fbx: "export",
    export_stl: "export",
  };
  const exportFormatMap: Partial<Record<BlenderOperation, string>> = {
    export_blend: "blend",
    export_glb: "glb",
    export_gltf: "gltf",
    export_obj: "obj",
    export_fbx: "fbx",
    export_stl: "stl",
  };
  const extensionMap: Record<string, string> = {
    PNG: ".png", JPEG: ".jpg", WEBP: ".webp",
  };
  const outputPath = options.outputPath
    ? path.resolve(options.outputPath)
    : path.join(
        workspace,
        options.operation === "animation"
          ? "frames"
          : `render.${(extensionMap[prepared.render.format] ?? ".png").slice(1)}`,
      );
  const args = [
    "-b",
    "--factory-startup",
    "--disable-autoexec",
    "-noaudio",
    "--python-exit-code", "1",
    "--python", scriptPath,
    "--",
    "--spec", specPath,
    "--mode", modeMap[options.operation],
  ];
  if (options.operation === "still" || options.operation === "animation") {
    args.push("--output", outputPath);
  }
  if (options.operation === "animation") {
    // The Python result uses output as frames directory.
  }
  const exportFormat = exportFormatMap[options.operation];
  if (exportFormat) {
    args.push("--export", outputPath, "--export-format", exportFormat);
  }
  await options.onProgress?.(5, `Blender: ${options.operation}`);
  const started = Date.now();
  const timeoutMs = Math.max(5_000, Math.min(options.timeoutMs ?? 300_000, 30 * 60_000));
  const result = await runProcess(resolved.path, args, {
    cwd: workspace,
    timeoutMs,
    signal: options.signal,
    maxOutputBytes: 1024 * 1024,
  });
  if (result.timedOut) {
    throw new CreativeError("blender_timeout", `Blender excedeu o tempo limite (${timeoutMs} ms).`, { operation: options.operation });
  }
  if (result.exitCode !== 0) {
    const errorLine = /SQUADIA_BLENDER_ERROR:(.*)/.exec(result.stdout + "\n" + result.stderr)?.[1]?.trim()
      ?? result.stderr.trim().split(/\r?\n/).slice(-4).join(" | ");
    throw new CreativeError("blender_failed", `Blender falhou (exit ${result.exitCode}): ${errorLine.slice(0, 600)}`, {
      operation: options.operation,
      workspace: path.basename(workspace),
    });
  }
  const marker = /SQUADIA_BLENDER_RESULT:(\{.*\})/.exec(result.stdout);
  let parsed: { files?: string[]; engine?: string; objects?: number } = {};
  if (marker) {
    try {
      parsed = JSON.parse(marker[1]!) as typeof parsed;
    } catch {
      parsed = {};
    }
  }
  const files: string[] = [];
  if (options.operation === "animation") {
    const entries = await readdir(outputPath).catch(() => [] as string[]);
    for (const entry of entries.filter((name) => name.endsWith(".png")).sort()) {
      files.push(path.join(outputPath, entry));
    }
  } else if (options.operation === "still" || exportFormat) {
    const info = await stat(outputPath).catch(() => null);
    if (!info || !info.isFile()) {
      throw new CreativeError("blender_output_missing", `Blender não produziu o arquivo esperado (${path.basename(outputPath)}).`, { operation: options.operation });
    }
    files.push(outputPath);
  }
  void parsed;
  return {
    operation: options.operation,
    scene: prepared,
    files,
    primaryOutput: files[0] ?? null,
    stdout: result.stdout.slice(-4000),
    stderr: result.stderr.slice(-4000),
    durationMs: Date.now() - started,
    engine: compiledEngineName(prepared.engine),
    blenderVersion: null,
  };
}

function compiledEngineName(engine: NormalizedBlenderScene["engine"]): string {
  return engine;
}

export async function encodeBlenderAnimationFrames(
  frames: string[],
  outputPath: string,
  fps: number,
  components: ComponentManager,
  options: { signal?: AbortSignal; onProgress?: (p: number, label?: string) => void | Promise<void>; workDir?: string } = {},
): Promise<{ outputPath: string; bytes: number; frames: number }> {
  if (frames.length === 0) throw new CreativeError("blender_no_frames", "Nenhum frame renderizado pelo Blender.");
  const ffmpeg = await components.ensureBinary("ffmpeg", { signal: options.signal });
  const capabilities = await getFfmpegCapabilities(ffmpeg.path);
  const primaryEncoder = selectEncoders(capabilities, { format: "mp4", quality: "standard", hardwareAcceleration: "auto" });
  let softwareEncoder: typeof primaryEncoder | null = null;
  try {
    softwareEncoder = selectEncoders(capabilities, { format: "mp4", quality: "standard", hardwareAcceleration: "none" });
  } catch {
    softwareEncoder = null;
  }
  const encodersToTry = primaryEncoder.hardwareAccelerated && softwareEncoder && softwareEncoder.videoEncoder !== primaryEncoder.videoEncoder
    ? [primaryEncoder, softwareEncoder]
    : [primaryEncoder];
  const dir = path.dirname(frames[0]!);
  const pattern = path.join(dir, "frame_%04d.png");
  // Blender names frames frame_0001.png; verify numbering before starting.
  const firstNum = Number(/frame_(\d+)\.png$/.exec(path.basename(frames[0]!))?.[1] ?? "1");
  const startNumber = Number.isFinite(firstNum) ? firstNum : 1;
  await options.onProgress?.(80, "Codificando animação Blender");
  let lastFailure = "erro desconhecido";
  for (const encoder of encodersToTry) {
    const qualityArgs = [...encoder.qualityArgs];
    if (!qualityArgs.includes("-pix_fmt") && encoder.videoCodecName !== "mpeg4") qualityArgs.push("-pix_fmt", "yuv420p");
    const args = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-framerate", String(fps),
      "-start_number", String(startNumber),
      "-i", pattern,
      "-c:v", encoder.videoEncoder, ...qualityArgs,
      "-movflags", "+faststart",
      outputPath,
    ];
    const result = await runProcess(ffmpeg.path, args, {
      cwd: options.workDir ?? dir,
      timeoutMs: 10 * 60_000,
      signal: options.signal,
      maxOutputBytes: 256 * 1024,
    });
    if (result.exitCode === 0) {
      lastFailure = "";
      break;
    }
    lastFailure = (result.stderr || result.stdout || `ffmpeg exit ${result.exitCode}`).slice(0, 400);
  }
  if (lastFailure) {
    throw new CreativeError("blender_encode_failed", `FFmpeg falhou ao codificar frames do Blender: ${lastFailure}`, {
      encodersTried: encodersToTry.map((entry) => entry.videoEncoder),
    });
  }
  const info = await stat(outputPath);
  return { outputPath, bytes: info.size, frames: frames.length };
}

export function blenderSceneSummary(scene: unknown): JsonObject {
  const normalized = normalizeBlenderScene(scene);
  return {
    name: normalized.name,
    engine: normalized.engine,
    device: normalized.device,
    resolution: normalized.resolution,
    samples: normalized.samples,
    objects: normalized.objects.length,
    lights: normalized.lights.length,
    hasCamera: Boolean(normalized.camera),
    animatedFrames: normalized.animation.frameEnd - normalized.animation.frameStart + 1,
    fps: normalized.animation.fps,
    imports: normalized.objects.filter((o) => o.type === "import").length,
    materials: normalized.objects.filter((o) => o.material).length,
    estimatedComplexity: normalized.objects.length + normalized.lights.length * 2 + (normalized.engine === "CYCLES" ? normalized.samples / 10 : 0),
  };
}
