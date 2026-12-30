// SquadIA Three.js browser runtime (bundled locally by esbuild into dist/three/squadia-three-runtime.min.js).
// Shared by the HyperFrames composition renderer and the Creative Studio interactive viewport.
// Deterministic composition mode never uses wall-clock time, timers or unseeded randomness.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const VERSION = THREE.REVISION;
const DEG2RAD = Math.PI / 180;

function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function asNum(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function asVec3(v, fallback = [0, 0, 0]) {
  if (!Array.isArray(v) || v.length < 3) return fallback;
  return [asNum(v[0], fallback[0]), asNum(v[1], fallback[1]), asNum(v[2], fallback[2])];
}
function colorOf(value, fallback = "#ffffff") {
  try { return new THREE.Color(value || fallback); } catch { return new THREE.Color(fallback); }
}
function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
function assetBytes(assets, path) {
  const entry = assets && path ? assets[path] : null;
  if (!entry) return null;
  if (entry.base64) return base64ToBytes(entry.base64);
  return null;
}
function assetMime(assets, path) {
  const entry = assets && path ? assets[path] : null;
  return entry && entry.contentType ? String(entry.contentType) : "";
}
function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "sync";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao decodificar imagem da textura"));
    img.src = url;
  });
}
function bytesToDataUrl(bytes, mime) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return `data:${mime || "application/octet-stream"};base64,${btoa(binary)}`;
}
function vecFrom(value, fallback = new THREE.Vector3()) {
  const arr = asVec3(value, [fallback.x, fallback.y, fallback.z]);
  return new THREE.Vector3(arr[0], arr[1], arr[2]);
}

const EASES = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - Math.pow(1 - t, 3),
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  backOut: (t) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
};
function easeFn(name) { return EASES[name] || EASES.easeInOut; }
function interpValue(a, b, t) {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => asNum(v) + (asNum(b[i]) - asNum(v)) * t);
  if (typeof a === "string" && typeof b === "string") {
    const ca = colorOf(a);
    const cb = colorOf(b);
    const out = ca.clone().lerp(cb, t);
    return `#${out.getHexString()}`;
  }
  return t < 0.5 ? a : b;
}
function sampleTrack(points, time) {
  if (!points || points.length === 0) return undefined;
  if (points.length === 1 || time <= points[0].time) return points[0].value;
  const last = points[points.length - 1];
  if (time >= last.time) return last.value;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].time <= time) lo = mid; else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const span = Math.max(1e-6, b.time - a.time);
  const raw = clamp((time - a.time) / span, 0, 1);
  const eased = easeFn(b.easing || "easeInOut")(raw);
  return interpValue(a.value, b.value, eased);
}

function geometryFor(spec) {
  const g = spec && typeof spec === "object" ? spec : { type: "box" };
  const p = g.params && typeof g.params === "object" ? g.params : g;
  const seg = (v, fb) => Math.max(1, Math.min(192, Math.round(asNum(v, fb))));
  const type = String(g.type || "box").toLowerCase();
  switch (type) {
    case "box": return new THREE.BoxGeometry(asNum(p.width, 1), asNum(p.height, 1), asNum(p.depth, 1), seg(p.segments, 1), seg(p.segments, 1), seg(p.segments, 1));
    case "roundedbox": return new RoundedBoxGeometry(asNum(p.width, 1), asNum(p.height, 1), asNum(p.depth, 1), Math.max(1, Math.min(12, Math.round(asNum(p.segments, 4)))), asNum(p.radius, 0.06));
    case "sphere": return new THREE.SphereGeometry(asNum(p.radius, 0.5), seg(p.widthSegments ?? p.segments, 48), seg(p.heightSegments ?? p.segments, 32));
    case "cylinder": return new THREE.CylinderGeometry(asNum(p.radiusTop ?? p.radius, 0.5), asNum(p.radiusBottom ?? p.radius, 0.5), asNum(p.height, 1), seg(p.radialSegments ?? p.segments, 48), seg(p.heightSegments, 1), p.openEnded === true);
    case "cone": return new THREE.ConeGeometry(asNum(p.radius, 0.5), asNum(p.height, 1), seg(p.radialSegments ?? p.segments, 48), seg(p.heightSegments, 1), p.openEnded === true);
    case "torus": return new THREE.TorusGeometry(asNum(p.radius, 0.6), asNum(p.tube, 0.18), seg(p.radialSegments, 24), seg(p.tubularSegments, 96), asNum(p.arc, Math.PI * 2));
    case "torusknot": return new THREE.TorusKnotGeometry(asNum(p.radius, 0.6), asNum(p.tube, 0.18), seg(p.tubularSegments, 128), seg(p.radialSegments, 24), Math.max(1, Math.round(asNum(p.p, 2))), Math.max(1, Math.round(asNum(p.q, 3))));
    case "plane": return new THREE.PlaneGeometry(asNum(p.width, 1), asNum(p.height, 1), seg(p.widthSegments, 1), seg(p.heightSegments, 1));
    case "circle": return new THREE.CircleGeometry(asNum(p.radius, 0.5), seg(p.segments, 48));
    case "ring": return new THREE.RingGeometry(asNum(p.innerRadius, 0.3), asNum(p.outerRadius, 0.5), seg(p.thetaSegments ?? p.segments, 64));
    case "capsule": return new THREE.CapsuleGeometry(asNum(p.radius, 0.3), asNum(p.length, 1), seg(p.capSegments, 8), seg(p.radialSegments, 24));
    case "dodecahedron": return new THREE.DodecahedronGeometry(asNum(p.radius, 0.6), Math.round(asNum(p.detail, 0)));
    case "icosahedron": return new THREE.IcosahedronGeometry(asNum(p.radius, 0.6), Math.round(asNum(p.detail, 0)));
    case "octahedron": return new THREE.OctahedronGeometry(asNum(p.radius, 0.6), Math.round(asNum(p.detail, 0)));
    case "tetrahedron": return new THREE.TetrahedronGeometry(asNum(p.radius, 0.6), Math.round(asNum(p.detail, 0)));
    case "lathe": {
      const pts = Array.isArray(p.points) ? p.points.map((pt) => new THREE.Vector2(asNum(pt[0], 0), asNum(pt[1], 0))) : [new THREE.Vector2(0.2, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(0.7, 0.4), new THREE.Vector2(0.5, 0.8), new THREE.Vector2(0.3, 1), new THREE.Vector2(0.22, 1.05), new THREE.Vector2(0, 1.05)];
      return new THREE.LatheGeometry(pts, seg(p.segments, 64));
    }
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

function shaderMaterial(spec, lights) {
  const vertex = String(spec.vertexShader || `varying vec3 vNormal; varying vec3 vPosition; void main(){ vNormal=normalize(normalMatrix*normal); vPosition=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`);
  const fragment = String(spec.fragmentShader || `uniform vec3 uColor; uniform vec3 uAccent; varying vec3 vNormal; varying vec3 vPosition; void main(){ float d=clamp(vNormal.y*0.5+0.5,0.0,1.0); vec3 c=mix(uColor,uAccent,d); gl_FragColor=vec4(c,1.0); }`);
  const uniforms = {};
  for (const [key, value] of Object.entries(spec.uniforms || {})) {
    if (typeof value === "number") uniforms[key] = { value };
    else if (Array.isArray(value) && value.length === 3) uniforms[key] = { value: new THREE.Vector3(asNum(value[0]), asNum(value[1]), asNum(value[2])) };
    else if (typeof value === "string") uniforms[key] = { value: new THREE.Color(value) };
  }
  if (!uniforms.uColor) uniforms.uColor = { value: colorOf(spec.color, "#6c5ce7") };
  if (!uniforms.uAccent) uniforms.uAccent = { value: colorOf(spec.emissive || spec.accent, "#00cec9") };
  if (!uniforms.uTime) uniforms.uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: String(spec.side || "front") === "double" ? THREE.DoubleSide : THREE.FrontSide,
    transparent: spec.transparent === true,
    wireframe: spec.wireframe === true,
  });
  mat.userData.squadiaKind = "shader";
  return mat;
}

function materialFromSpec(spec, ctx) {
  const s = spec && typeof spec === "object" ? spec : {};
  const kind = String(s.type || "physical").toLowerCase();
  let mat;
  if (kind === "shader") {
    mat = shaderMaterial(s, ctx);
  } else if (kind === "basic") {
    mat = new THREE.MeshBasicMaterial({ color: colorOf(s.color, "#cccccc"), toneMapped: s.toneMapped !== false, transparent: s.transparent === true, opacity: clamp(asNum(s.opacity, 1), 0, 1), wireframe: s.wireframe === true, side: s.side === "double" ? THREE.DoubleSide : THREE.FrontSide });
  } else if (kind === "standard") {
    mat = new THREE.MeshStandardMaterial({ color: colorOf(s.color, "#cccccc"), metalness: clamp(asNum(s.metalness, 0.1), 0, 1), roughness: clamp(asNum(s.roughness, 0.45), 0, 1), emissive: colorOf(s.emissive, "#000000"), emissiveIntensity: asNum(s.emissiveIntensity, 1), transparent: s.transparent === true, opacity: clamp(asNum(s.opacity, 1), 0, 1), side: s.side === "double" ? THREE.DoubleSide : s.side === "back" ? THREE.BackSide : THREE.FrontSide, flatShading: s.flatShading === true, wireframe: s.wireframe === true, envMapIntensity: asNum(s.envMapIntensity, 1) });
  } else {
    mat = new THREE.MeshPhysicalMaterial({
      color: colorOf(s.color, "#cccccc"),
      metalness: clamp(asNum(s.metalness, 0.15), 0, 1),
      roughness: clamp(asNum(s.roughness, 0.4), 0, 1),
      emissive: colorOf(s.emissive, "#000000"),
      emissiveIntensity: asNum(s.emissiveIntensity, 1),
      transparent: s.transparent === true || asNum(s.opacity, 1) < 1,
      opacity: clamp(asNum(s.opacity, 1), 0, 1),
      transmission: clamp(asNum(s.transmission, 0), 0, 1),
      thickness: asNum(s.thickness, 0),
      ior: clamp(asNum(s.ior, 1.5), 1, 2.333),
      clearcoat: clamp(asNum(s.clearcoat, 0), 0, 1),
      clearcoatRoughness: clamp(asNum(s.clearcoatRoughness, 0.1), 0, 1),
      sheen: clamp(asNum(s.sheen, 0), 0, 1),
      sheenColor: colorOf(s.sheenColor, "#ffffff"),
      iridescence: clamp(asNum(s.iridescence, 0), 0, 1),
      specularIntensity: clamp(asNum(s.specularIntensity, 1), 0, 1),
      flatShading: s.flatShading === true,
      wireframe: s.wireframe === true,
      side: s.side === "double" ? THREE.DoubleSide : s.side === "back" ? THREE.BackSide : THREE.FrontSide,
      envMapIntensity: asNum(s.envMapIntensity, 1),
    });
  }
  for (const mapKey of ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "alphaMap", "aoMap"]) {
    if (typeof s[mapKey] === "string" && s[mapKey]) {
      const texture = ctx.loadTexture(s[mapKey], { srgb: mapKey === "map" || mapKey === "emissiveMap" });
      if (texture) {
        mat[mapKey] = texture;
        if (s.mapRepeat && Array.isArray(s.mapRepeat)) {
          texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(asNum(s.mapRepeat[0], 1), asNum(s.mapRepeat[1], 1));
          texture.needsUpdate = true;
        }
      }
    }
  }
  if (s.label && typeof s.label === "object") {
    const labelTex = ctx.createLabelTexture(s.label);
    if (labelTex) {
      mat.map = labelTex;
      mat.color = new THREE.Color("#ffffff");
      mat.needsUpdate = true;
    }
  }
  mat.userData.squadiaMaterialId = s.id || "";
  return mat;
}

function createCanvasLabelTexture(label, ctx) {
  const width = clamp(Math.round(asNum(label.width, 1024)), 64, 4096);
  const height = clamp(Math.round(asNum(label.height, 1024)), 64, 4096);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const bg = String(label.background || "#111827");
  const accent = String(label.accent || "#e8c477");
  const ink = String(label.textColor || "#ffffff");
  const grad = g.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, label.gradientTo || bg);
  g.fillStyle = grad; g.fillRect(0, 0, width, height);
  if (label.border !== false) {
    g.strokeStyle = accent; g.lineWidth = Math.max(4, Math.round(width * 0.018));
    g.strokeRect(width * 0.035, height * 0.035, width * 0.93, height * 0.93);
  }
  if (label.accentBand) {
    g.fillStyle = accent; g.fillRect(0, height * 0.78, width, height * 0.045);
  }
  const drawImage = async (img) => {
    const maxW = width * 0.62;
    const scale = Math.min(maxW / img.width, (height * 0.3) / img.height, 1);
    const w = img.width * scale; const h = img.height * scale;
    g.drawImage(img, (width - w) / 2, height * 0.12, w, h);
  };
  const logo = label.logoAsset && ctx.imageElement(label.logoAsset) ? ctx.imageElement(label.logoAsset) : null;
  if (logo) drawImage(logo);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = ink;
  const title = String(label.title || "");
  if (title) {
    const size = clamp(Math.round(width * asNum(label.titleScale, 0.115)), 24, 260);
    g.font = `800 ${size}px Poppins, Inter, InterVariable, Arial, sans-serif`;
    const lines = title.split("\n");
    const startY = height * (label.subtitle ? 0.53 : 0.6);
    lines.forEach((line, i) => g.fillText(line, width / 2, startY + i * size * 1.05, width * 0.86));
  }
  const subtitle = String(label.subtitle || "");
  if (subtitle) {
    const size = clamp(Math.round(width * asNum(label.subtitleScale, 0.052)), 16, 120);
    g.font = `600 ${size}px Poppins, Inter, InterVariable, Arial, sans-serif`;
    g.fillStyle = accent;
    g.fillText(subtitle, width / 2, height * 0.72, width * 0.82);
  }
  const tiny = String(label.footer || "");
  if (tiny) {
    g.font = `400 ${Math.max(12, Math.round(width * 0.032))}px Poppins, Inter, InterVariable, Arial, sans-serif`;
    g.fillStyle = ink;
    g.globalAlpha = 0.8;
    g.fillText(tiny, width / 2, height * 0.9, width * 0.8);
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = ctx.maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildEffects(sceneDoc, ctx) {
  const defs = Array.isArray(sceneDoc.effects) ? sceneDoc.effects.filter((e) => e && e.enabled !== false) : [];
  if (defs.length === 0) return { composer: null, passes: [], effectState: {} };
  const composer = new EffectComposer(ctx.renderer);
  composer.setPixelRatio(1);
  composer.setSize(ctx.width, ctx.height);
  const renderPass = new RenderPass(ctx.scene, ctx.camera);
  composer.addPass(renderPass);
  const effectState = {};
  const passes = [];
  for (const def of defs) {
    const type = String(def.type || "").toLowerCase();
    const id = String(def.id || `${type}-${passes.length}`);
    if (type === "bloom") {
      const pass = new UnrealBloomPass(new THREE.Vector2(ctx.width, ctx.height), asNum(def.strength, 0.6), asNum(def.radius, 0.45), asNum(def.threshold, 0.72));
      composer.addPass(pass);
      effectState[id] = { kind: "bloom", pass, params: { strength: asNum(def.strength, 0.6), radius: asNum(def.radius, 0.45), threshold: asNum(def.threshold, 0.72) } };
      passes.push(pass);
    } else if (type === "dof" || type === "bokeh") {
      const pass = new BokehPass(ctx.scene, ctx.camera, { focus: asNum(def.focus, 6), aperture: asNum(def.aperture, 0.0002), maxblur: asNum(def.maxBlur ?? def.maxblur, 0.012) });
      composer.addPass(pass);
      effectState[id] = { kind: "dof", pass, params: { focus: asNum(def.focus, 6), aperture: asNum(def.aperture, 0.0002), maxblur: asNum(def.maxBlur ?? def.maxblur, 0.012) } };
      passes.push(pass);
    } else {
      const typeShader = type === "vignette" ? {
        uniforms: { tDiffuse: { value: null }, uDarkness: { value: asNum(def.darkness, 0.55) }, uSmoothness: { value: asNum(def.smoothness, 0.45) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
        fragmentShader: "uniform sampler2D tDiffuse; uniform float uDarkness; uniform float uSmoothness; varying vec2 vUv; void main(){ vec4 c=texture2D(tDiffuse,vUv); float d=distance(vUv,vec2(0.5)); float v=smoothstep(0.75, uSmoothness - 0.15, d * (0.7 + uDarkness)); gl_FragColor=vec4(c.rgb * mix(1.0 - uDarkness, 1.0, v), c.a); }",
      } : type === "grain" || type === "filmgrain" ? {
        uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uIntensity: { value: asNum(def.intensity, 0.14) }, uSeed: { value: asNum(def.seed, 1337) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
        fragmentShader: "uniform sampler2D tDiffuse; uniform float uTime; uniform float uIntensity; uniform float uSeed; varying vec2 vUv; float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed * 0.001) * 43758.5453); } void main(){ vec4 c=texture2D(tDiffuse,vUv); float n=hash(vUv * vec2(1920.0, 1080.0) + floor(uTime * 24.0) * 13.37); gl_FragColor=vec4(c.rgb + (n - 0.5) * uIntensity, c.a); }",
      } : type === "chromatic" || type === "chromaticaberration" ? {
        uniforms: { tDiffuse: { value: null }, uAmount: { value: asNum(def.amount, 0.0025) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
        fragmentShader: "uniform sampler2D tDiffuse; uniform float uAmount; varying vec2 vUv; void main(){ vec2 dir=vUv-0.5; float d=length(dir); vec2 off=dir*d*uAmount; float r=texture2D(tDiffuse,vUv+off).r; vec4 c=texture2D(tDiffuse,vUv); float b=texture2D(tDiffuse,vUv-off).b; gl_FragColor=vec4(r, c.g, b, c.a); }",
      } : {
        uniforms: { tDiffuse: { value: null }, uContrast: { value: asNum(def.contrast, 1.06) }, uSaturation: { value: asNum(def.saturation, 1.06) }, uBrightness: { value: asNum(def.brightness, 1) }, uTemperature: { value: asNum(def.temperature, 0.02) } },
        vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
        fragmentShader: "uniform sampler2D tDiffuse; uniform float uContrast; uniform float uSaturation; uniform float uBrightness; uniform float uTemperature; varying vec2 vUv; void main(){ vec4 c=texture2D(tDiffuse,vUv); vec3 col=c.rgb; col=(col-0.5)*uContrast+0.5; float l=dot(col, vec3(0.2126,0.7152,0.0722)); col=mix(vec3(l), col, uSaturation); col.r += uTemperature; col.b -= uTemperature; gl_FragColor=vec4(clamp(col*uBrightness,0.0,1.0), c.a); }",
      };
      const pass = new ShaderPass(typeShader);
      pass.uniforms.__squadiaType = undefined;
      composer.addPass(pass);
      effectState[id] = { kind: type || "grade", pass, params: { ...def } };
      passes.push(pass);
    }
  }
  composer.addPass(new OutputPass());
  return { composer, passes, effectState };
}

function lightFromSpec(spec, ctx) {
  const s = spec && typeof spec === "object" ? spec : {};
  const type = String(s.type || "directional").toLowerCase();
  let light;
  if (type === "ambient") light = new THREE.AmbientLight(colorOf(s.color, "#ffffff"), asNum(s.intensity, 0.4));
  else if (type === "hemisphere") light = new THREE.HemisphereLight(colorOf(s.color ?? s.skyColor, "#bfd8ff"), colorOf(s.groundColor, "#2b1d10"), asNum(s.intensity, 0.6));
  else if (type === "point") light = new THREE.PointLight(colorOf(s.color, "#ffffff"), asNum(s.intensity, 1), asNum(s.distance, 0), asNum(s.decay, 2));
  else if (type === "spot") {
    light = new THREE.SpotLight(colorOf(s.color, "#ffffff"), asNum(s.intensity, 1), asNum(s.distance, 0), asNum(s.angle, 45) * DEG2RAD, asNum(s.penumbra, 0.35), asNum(s.decay, 2));
    light.target = new THREE.Object3D();
    light.target.position.copy(vecFrom(s.target, new THREE.Vector3(0, 0.8, 0)));
    ctx.scene.add(light.target);
  } else {
    light = new THREE.DirectionalLight(colorOf(s.color, "#ffffff"), asNum(s.intensity, 1.6));
    light.target = new THREE.Object3D();
    light.target.position.copy(vecFrom(s.target, new THREE.Vector3(0, 0.8, 0)));
    ctx.scene.add(light.target);
  }
  light.name = s.name || s.id || type;
  if (s.position) light.position.copy(vecFrom(s.position));
  const castShadow = s.castShadow === true || (s.castShadow !== false && (type === "directional" || type === "spot" || type === "point"));
  if (light.isDirectionalLight || light.isSpotLight || light.isPointLight) {
    light.castShadow = castShadow;
    const mapSize = clamp(Math.round(asNum(s.shadowMapSize, 1024)), 256, 4096);
    if (light.shadow) {
      light.shadow.mapSize.set(mapSize, mapSize);
      light.shadow.bias = asNum(s.shadowBias, -0.0004);
      if (light.shadow.camera && light.isDirectionalLight) {
        const d = asNum(s.shadowRadiusBounds, 6);
        light.shadow.camera.left = -d; light.shadow.camera.right = d; light.shadow.camera.top = d; light.shadow.camera.bottom = -d;
        light.shadow.camera.near = 0.1; light.shadow.camera.far = asNum(s.shadowFar, 40);
      }
    }
  }
  light.userData.squadiaId = s.id || "";
  return light;
}

function environmentSetup(sceneDoc, ctx) {
  const env = sceneDoc.environment && typeof sceneDoc.environment === "object" ? sceneDoc.environment : {};
  const type = String(env.type || "studio").toLowerCase();
  const bgColor = colorOf(env.background || env.color || sceneDoc.background || "#0b1020");
  let backdrop = null;
  if (type === "color") {
    ctx.scene.background = bgColor;
  } else if (type === "gradient") {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 512;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, String(env.skyColor || env.top || "#1b2440"));
      grad.addColorStop(0.55, String(env.background || env.horizon || "#0b1020"));
      grad.addColorStop(1, String(env.groundColor || "#05070d"));
      g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    ctx.scene.background = tex;
    backdrop = tex;
  } else if (type === "hdri" && typeof env.asset === "string") {
    const preloaded = ctx.images && ctx.images.get(env.asset) ? ctx.images.get(env.asset).texture : null;
    if (preloaded) {
      try {
        preloaded.mapping = THREE.EquirectangularReflectionMapping;
        ctx.scene.background = env.background === false ? bgColor : preloaded;
        ctx.scene.environment = preloaded;
        backdrop = preloaded;
      } catch {
        ctx.warnings.push("HDRI não pôde ser aplicado; usando ambiente de estúdio.");
      }
    } else {
      ctx.warnings.push(`HDRI ${env.asset} ausente ou inválido; usando ambiente de estúdio.`);
    }
  } else {
    ctx.scene.background = bgColor;
  }
  if (!ctx.scene.environment) {
    const pmrem = new THREE.PMREMGenerator(ctx.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    ctx.scene.environment = envTex;
    ctx.envTarget = pmrem;
  }
  if (typeof ctx.scene.environmentIntensity === "number") ctx.scene.environmentIntensity = asNum(env.intensity, 0.85);
  if (env.fog && typeof env.fog === "object") {
    const fog = env.fog;
    ctx.scene.fog = new THREE.Fog(colorOf(fog.color, env.background || "#0b1020"), asNum(fog.near, 8), asNum(fog.far, 30));
  }
  return backdrop;
}

function createObjectSpec(spec, materials, ctx) {
  const obj = spec && typeof spec === "object" ? spec : {};
  const getMat = (id) => {
    if (!id) return null;
    if (materials instanceof Map) return materials.get(id) || null;
    return materials[id] || null;
  };
  let root;
  if (obj.type === "group") {
    root = new THREE.Group();
  } else if (obj.type === "model") {
    const bytes = assetBytes(ctx.assets, obj.src || obj.path);
    if (!bytes) throw new Error(`Modelo ${obj.src || obj.path || "(sem caminho)"} não encontrado`);
    const loader = new GLTFLoader();
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath("assets/vendor/three/draco/");
      loader.setDRACOLoader(draco);
    } catch { /* Draco é opcional */ }
    try {
      const ktx2 = new KTX2Loader();
      ktx2.setTranscoderPath("assets/vendor/three/basis/");
      ktx2.detectSupport(ctx.renderer);
      loader.setKTX2Loader(ktx2);
    } catch { /* KTX2 é opcional */ }
    root = new THREE.Group();
    return awaitGltf(loader, bytes).then((gltfResult) => {
      root.add(gltfResult.scene);
      root.userData.squadiaModelInfo = { scenes: gltfResult.scenes?.length || 1, animations: gltfResult.animations?.length || 0 };
      // Aplica override de material por nome quando solicitado no documento da cena.
      if (obj.materialOverride) {
        const overrideMat = getMat(obj.materialOverride);
        if (overrideMat) root.traverse((child) => { if (child.isMesh) child.material = overrideMat; });
      }
      return root;
    });
  } else if (obj.type === "points" || obj.type === "particles") {
    const p = obj.params || obj;
    const count = clamp(Math.round(asNum(p.count, 800)), 1, 60000);
    const rand = mulberry32(asNum(p.seed ?? ctx.sceneDoc.render?.seed ?? 7, 7));
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const baseColor = colorOf(p.color, "#a5b4fc");
    const accent = colorOf(p.accent || p.color2, "#22d3ee");
    const shape = String(p.shape || "sphere").toLowerCase();
    const radius = asNum(p.radius, 3);
    for (let i = 0; i < count; i += 1) {
      const r = radius * Math.pow(rand(), 0.55);
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      let x, y, z;
      if (shape === "ring") {
        const a = (i / count) * Math.PI * 2 + rand() * 0.12;
        const rr = radius * (0.72 + rand() * 0.28);
        x = Math.cos(a) * rr; y = (rand() - 0.5) * radius * 0.28; z = Math.sin(a) * rr;
      } else if (shape === "rain") {
        x = (rand() - 0.5) * radius * 2; y = rand() * radius * 2; z = (rand() - 0.5) * radius * 2;
      } else {
        x = r * Math.sin(phi) * Math.cos(theta); y = r * Math.cos(phi); z = r * Math.sin(phi) * Math.sin(theta);
      }
      positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
      const mix = rand();
      colors[i * 3] = baseColor.r + (accent.r - baseColor.r) * mix;
      colors[i * 3 + 1] = baseColor.g + (accent.g - baseColor.g) * mix;
      colors[i * 3 + 2] = baseColor.b + (accent.b - baseColor.b) * mix;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({ size: asNum(p.size, 0.05), vertexColors: p.vertexColors !== false, color: p.vertexColors === false ? baseColor : 0xffffff, transparent: true, opacity: clamp(asNum(p.opacity, 0.85), 0, 1), blending: p.blending === "additive" ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, sizeAttenuation: p.sizeAttenuation !== false });
    root = new THREE.Points(geo, mat);
  } else if (obj.type === "text") {
    const text = String(obj.text || obj.params?.text || "SQUADIA");
    const matSpec = getMat(obj.materialId) || getMat(obj.material) || { color: obj.color || "#ffffff", roughness: 0.35, metalness: 0.2 };
    const tex = createCanvasLabelTexture({ width: 1024, height: 512, background: obj.background || "#00000000", accent: obj.accent || "#ffffff", textColor: matSpec.color || "#ffffff", title: text, titleScale: asNum(obj.params?.titleScale, 0.24), border: false }, ctx);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: asNum(obj.opacity, 1), side: THREE.DoubleSide, depthWrite: false });
    root = new THREE.Mesh(new THREE.PlaneGeometry(asNum(obj.width, 2.4), asNum(obj.height, 1.2)), mat);
  } else {
    const geo = geometryFor(obj.geometry || { type: obj.type || "box", params: obj.params || {} });
    const matId = obj.materialId || obj.material || "default";
    const mat = getMat(matId) || getMat("default") || materials.default || new THREE.MeshPhysicalMaterial({ color: colorOf(obj.color, "#a0a8c0"), roughness: 0.45, metalness: 0.2 });
    root = new THREE.Mesh(geo, mat);
  }
  root.name = obj.name || obj.id || "object";
  root.userData.squadiaId = obj.id || obj.name || "";
  root.userData.squadiaKind = obj.type || "primitive";
  if (obj.position) root.position.copy(vecFrom(obj.position));
  if (obj.rotation) { const r = asVec3(obj.rotation); root.rotation.set(r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD); }
  if (obj.scale) {
    if (Array.isArray(obj.scale)) root.scale.copy(vecFrom(obj.scale, new THREE.Vector3(1, 1, 1)));
    else { const s = asNum(obj.scale, 1); root.scale.set(s, s, s); }
  }
  if (obj.visible === false) root.visible = false;
  root.castShadow = obj.castShadow !== false && obj.type !== "points" && obj.type !== "particles" && obj.type !== "group" && obj.type !== "text";
  root.receiveShadow = obj.receiveShadow !== false && obj.type !== "points" && obj.type !== "particles" && obj.type !== "group" && obj.type !== "text";
  if (obj.instances && typeof obj.instances === "object" && root.isMesh) {
    const inst = obj.instances;
    const count = clamp(Math.round(asNum(inst.count, 6)), 1, 500);
    const mesh = new THREE.InstancedMesh(root.geometry, root.material, count);
    const rand = mulberry32(asNum(inst.seed ?? ctx.sceneDoc.render?.seed ?? 13, 13));
    const dummy = new THREE.Object3D();
    const mode = String(inst.mode || "ring").toLowerCase();
    const radius = asNum(inst.radius, 2.4);
    for (let i = 0; i < count; i += 1) {
      if (mode === "grid") {
        const cols = Math.ceil(Math.sqrt(count));
        const spacing = asNum(inst.spacing, 1.1);
        dummy.position.set(((i % cols) - (cols - 1) / 2) * spacing, 0, (Math.floor(i / cols) - (Math.ceil(count / cols) - 1) / 2) * spacing);
      } else if (mode === "line") {
        const spacing = asNum(inst.spacing, 1.1);
        dummy.position.set((i - (count - 1) / 2) * spacing, 0, 0);
      } else if (mode === "scatter") {
        dummy.position.set((rand() - 0.5) * radius * 2, (rand() - 0.5) * asNum(inst.height ?? inst.spread ?? 0.6), (rand() - 0.5) * radius * 2);
      } else {
        const a = (i / count) * Math.PI * 2;
        dummy.position.set(Math.cos(a) * radius, asNum(inst.y, 0), Math.sin(a) * radius);
        dummy.rotation.y = -a + Math.PI / 2;
      }
      dummy.rotation.x = asNum(inst.rotationX, 0) * DEG2RAD + (rand() - 0.5) * asNum(inst.jitterRotation, 0);
      dummy.rotation.y += asNum(inst.rotationY, 0) * DEG2RAD + (rand() - 0.5) * asNum(inst.jitterRotation, 0);
      const s = 1 + (rand() - 0.5) * asNum(inst.jitterScale, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData = root.userData;
    mesh.castShadow = obj.castShadow !== false; mesh.receiveShadow = obj.receiveShadow !== false;
    return mesh;
  }
  if (obj.lod && typeof obj.lod === "object" && root.isMesh && Array.isArray(obj.lod.distances)) {
    const lod = new THREE.LOD();
    lod.addLevel(root, 0);
    const lowSpec = { ...obj, geometry: { ...(obj.geometry || {}), params: { ...((obj.geometry && obj.geometry.params) || {}), ...(obj.lod.lowParams || { segments: 12, widthSegments: 16, heightSegments: 12, radialSegments: 16 }) } } };
    const lowGeo = geometryFor(lowSpec.geometry);
    const lowMesh = new THREE.Mesh(lowGeo, root.material);
    lowMesh.castShadow = root.castShadow; lowMesh.receiveShadow = root.receiveShadow;
    lod.addLevel(lowMesh, asNum(obj.lod.distances[0], 10));
    lod.userData = root.userData;
    lod.position.copy(root.position); lod.rotation.copy(root.rotation); lod.scale.copy(root.scale);
    return lod;
  }
  return root;
}

// GLTFLoader.parse may return synchronously but wrap defensively in a Promise helper.
function awaitGltf(loader, bytes) {
  return new Promise((resolve, reject) => {
    try {
      loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "", (gltf) => resolve(gltf), (err) => reject(err));
    } catch (err) { reject(err); }
  });
}

export function capabilities() {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  let webgl2 = false;
  let rendererName = null;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    webgl2 = Boolean(gl);
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      rendererName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }
  } catch { /* ignore */ }
  return { three: VERSION, webgl2, webgpu: Boolean(nav && nav.gpu), renderer: rendererName, hardwareConcurrency: nav?.hardwareConcurrency ?? null, deviceMemory: nav?.deviceMemory ?? null };
}

export async function createController(options = {}) {
  const doc = options.sceneDoc || options.scene || {};
  const assets = options.assets || {};
  const renderSpec = doc.render && typeof doc.render === "object" ? doc.render : {};
  const width = clamp(Math.round(asNum(options.width ?? doc.width, 1280)), 16, 8192);
  const height = clamp(Math.round(asNum(options.height ?? doc.height, 720)), 16, 8192);
  const duration = Math.max(0.1, asNum(doc.durationSeconds, 5));
  let canvas = options.canvas || null;
  let container = options.container || null;
  if (!canvas) {
    if (!container) throw new Error("Canvas ou container obrigatório para o runtime Three.js");
    canvas = document.createElement("canvas");
    canvas.style.width = "100%"; canvas.style.height = "100%"; canvas.style.display = "block";
    container.appendChild(canvas);
  }
  canvas.width = width; canvas.height = height;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: renderSpec.antialias !== false, alpha: renderSpec.alpha === true, preserveDrawingBuffer: true, powerPreference: renderSpec.powerPreference || "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const tone = String(renderSpec.toneMapping || "aces_filmic").toLowerCase();
  renderer.toneMapping = tone === "linear" ? THREE.NoToneMapping : tone === "reinhard" ? THREE.ReinhardToneMapping : tone === "cineon" ? THREE.CineonToneMapping : tone === "agx" ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = asNum(renderSpec.exposure, 1.05);
  renderer.shadowMap.enabled = renderSpec.shadows !== false && renderSpec.shadows !== "off";
  renderer.shadowMap.type = renderSpec.shadows === "basic" ? THREE.BasicShadowMap : renderSpec.shadows === "vsm" ? THREE.VSMShadowMap : THREE.PCFShadowMap;
  renderer.autoClear = true;
  const warnings = [];
  const scene = new THREE.Scene();
  const textures = new Map();
  const images = new Map();
  const materialInstances = new Map();
  const objectMap = new Map();
  const lightsMap = new Map();
  const effectsParamState = {};
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
  const ctx = {
    THREE, renderer, scene, assets, images, warnings, sceneDoc: doc, width, height, maxAnisotropy,
    loadTexture(path, opts = {}) {
      if (!path) return null;
      if (textures.has(path)) return textures.get(path);
      const bytes = assetBytes(assets, path);
      if (!bytes) { warnings.push(`Textura ${path} ausente.`); return null; }
      const mime = assetMime(assets, path) || (path.toLowerCase().endsWith(".png") ? "image/png" : path.toLowerCase().endsWith(".webp") ? "image/webp" : path.toLowerCase().endsWith(".hdr") ? "image/vnd.radiance" : "image/jpeg");
      const img = images.get(path);
      if (!img) { warnings.push(`Textura ${path} ainda não carregada.`); return null; }
      let tex;
      if (opts.hdri) {
        tex = img.texture || null;
      } else {
        tex = new THREE.Texture(img.element);
        tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.flipY = true;
        tex.anisotropy = maxAnisotropy;
        tex.needsUpdate = true;
      }
      if (tex) textures.set(path, tex);
      return tex || null;
    },
    imageElement(path) { const img = images.get(path); return img && img.element ? img.element : null; },
    createLabelTexture(label) { return createCanvasLabelTexture(label, ctx); },
  };

  // Preload image assets (and HDRI data) deterministically before building the scene.
  for (const [path, entry] of Object.entries(assets)) {
    if (!entry || !entry.base64) continue;
    const mime = assetMime(assets, path) || "";
    const lower = path.toLowerCase();
    if (lower.endsWith(".hdr") || mime.includes("radiance") || mime.includes("hdri")) {
      try {
        const bytes = assetBytes(assets, path);
        const tex = new HDRLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        tex.mapping = THREE.EquirectangularReflectionMapping;
        images.set(path, { texture: tex });
      } catch (err) { warnings.push(`HDRI ${path}: ${err && err.message ? err.message : err}`); }
    } else if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
      try {
        const bytes = assetBytes(assets, path);
        const url = bytesToDataUrl(bytes, mime || "image/png");
        const element = await loadImageElement(url);
        images.set(path, { element });
      } catch (err) { warnings.push(`Imagem ${path}: ${err && err.message ? err.message : err}`); }
    }
  }

  // Environment + background.
  environmentSetup(doc, ctx);
  scene.background = scene.background || colorOf(doc.background, "#0b1020");

  // Materials.
  const materialSpecs = doc.materials && typeof doc.materials === "object" ? doc.materials : {};
  for (const [id, spec] of Object.entries(materialSpecs)) {
    const mat = materialFromSpec({ ...(spec && typeof spec === "object" ? spec : {}), id }, ctx);
    materialInstances.set(id, mat);
  }
  materialInstances.set("default", materialInstances.get("default") || new THREE.MeshPhysicalMaterial({ color: "#a0a8c0", roughness: 0.45, metalness: 0.2 }));

  // Lights.
  for (const spec of Array.isArray(doc.lights) ? doc.lights : []) {
    const light = lightFromSpec(spec, ctx);
    scene.add(light);
    lightsMap.set(spec.id || light.name, light);
  }

  // Camera.
  const camSpec = doc.camera && typeof doc.camera === "object" ? doc.camera : {};
  const camera = new THREE.PerspectiveCamera(asNum(camSpec.fov, 38), width / height, asNum(camSpec.near, 0.05), asNum(camSpec.far, 200));
  camera.position.copy(vecFrom(camSpec.position, new THREE.Vector3(4.6, 3.2, 6.4)));
  const initialTarget = vecFrom(camSpec.target, new THREE.Vector3(0, 0.9, 0));
  camera.lookAt(initialTarget);
  camera.userData.squadiaId = "camera";
  ctx.camera = camera;

  // Objects (resolve model promises sequentially for deterministic ordering).
  const objectSpecs = Array.isArray(doc.objects) ? doc.objects : [];
  for (const spec of objectSpecs) {
    try {
      const obj3d = await createObjectSpec(spec, materialInstances, ctx);
      const looked = await obj3d;
      if (looked) {
        const id = spec.id || spec.name || `object-${objectMap.size}`;
        const parent = spec.parentId ? objectMap.get(spec.parentId) : null;
        if (parent) parent.add(looked); else scene.add(looked);
        objectMap.set(id, looked);
      }
    } catch (err) {
      warnings.push(`Objeto ${spec && (spec.id || spec.name) || "?"}: ${err && err.message ? err.message : err}`);
    }
  }

  // Effects composer.
  const fx = buildEffects(doc, { ...ctx, renderer, scene, camera, width, height });
  const composer = fx.composer;
  const effectState = fx.effectState;
  for (const [id, state] of Object.entries(effectState)) effectsParamState[id] = { ...state.params };

  // Base state snapshots for deterministic animation evaluation.
  const baseObjects = new Map();
  for (const [id, obj] of objectMap) {
    baseObjects.set(id, { position: obj.position.clone(), rotation: obj.rotation.clone(), scale: obj.scale.clone(), visible: obj.visible });
  }
  const baseMaterials = new Map();
  for (const [id, mat] of materialInstances) {
    baseMaterials.set(id, {
      color: mat.color ? mat.color.clone() : null,
      emissive: mat.emissive ? mat.emissive.clone() : null,
      emissiveIntensity: typeof mat.emissiveIntensity === "number" ? mat.emissiveIntensity : null,
      metalness: typeof mat.metalness === "number" ? mat.metalness : null,
      roughness: typeof mat.roughness === "number" ? mat.roughness : null,
      opacity: typeof mat.opacity === "number" ? mat.opacity : null,
      transmission: typeof mat.transmission === "number" ? mat.transmission : null,
      clearcoat: typeof mat.clearcoat === "number" ? mat.clearcoat : null,
      envMapIntensity: typeof mat.envMapIntensity === "number" ? mat.envMapIntensity : null,
    });
  }
  const baseLights = new Map();
  for (const [id, light] of lightsMap) baseLights.set(id, { color: light.color ? light.color.clone() : null, intensity: light.intensity, position: light.position.clone() });
  const baseCamera = { position: camera.position.clone(), target: initialTarget.clone(), fov: camera.fov, near: camera.near, far: camera.far };
  const baseEffects = JSON.parse(JSON.stringify(effectsParamState));

  // Compile animations into property tracks.
  const animations = Array.isArray(doc.animations) ? doc.animations : [];
  const tracks = animations.map((anim) => {
    const a = anim && typeof anim === "object" ? anim : {};
    const kfs = (Array.isArray(a.keyframes) ? a.keyframes : []).map((kf) => ({ ...kf, time: asNum(kf.time, 0) })).sort((x, y) => x.time - y.time);
    const props = {};
    for (const kf of kfs) {
      for (const [key, value] of Object.entries(kf)) {
        if (key === "time" || key === "easing") continue;
        if (value === undefined || value === null) continue;
        (props[key] ||= []).push({ time: kf.time, value, easing: kf.easing || "easeInOut" });
      }
    }
    return { id: a.id || "", targetType: String(a.targetType || "object"), targetId: String(a.targetId || a.target || ""), property: a.property ? String(a.property) : null, props, duration: asNum(a.duration, duration) };
  });

  function applyValue(targetType, targetId, key, value) {
    if (targetType === "object") {
      const obj = objectMap.get(targetId);
      if (!obj) return;
      if (key === "position") obj.position.copy(vecFrom(value, obj.position));
      else if (key === "rotation") { const r = asVec3(value); obj.rotation.set(r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD); }
      else if (key === "scale") { if (Array.isArray(value)) obj.scale.copy(vecFrom(value, new THREE.Vector3(1, 1, 1))); else { const s = asNum(value, 1); obj.scale.set(s, s, s); } }
      else if (key === "visible") obj.visible = value !== false && value !== 0;
      else if (key === "color") { const mat = obj.material; if (mat && mat.color) mat.color.copy(colorOf(value, "#ffffff")); }
      else if (key === "emissive") { const mat = obj.material; if (mat && mat.emissive) mat.emissive.copy(colorOf(value, "#000000")); }
      else if (key === "metalness" || key === "roughness" || key === "opacity" || key === "emissiveIntensity" || key === "transmission" || key === "clearcoat" || key === "envMapIntensity") { if (obj.material && key in obj.material) obj.material[key] = asNum(value, obj.material[key] ?? 0); }
    } else if (targetType === "camera") {
      if (key === "position") camera.position.copy(vecFrom(value, camera.position));
      else if (key === "target") { baseCamera.__animatedTarget = vecFrom(value, baseCamera.target); }
      else if (key === "fov") { camera.fov = asNum(value, camera.fov); camera.updateProjectionMatrix(); }
      else if (key === "zoom") { camera.zoom = asNum(value, 1); camera.updateProjectionMatrix(); }
    } else if (targetType === "light") {
      const light = lightsMap.get(targetId);
      if (!light) return;
      if (key === "position") light.position.copy(vecFrom(value, light.position));
      else if (key === "color") { if (light.color) light.color.copy(colorOf(value, "#ffffff")); }
      else if (key === "intensity") light.intensity = asNum(value, light.intensity);
      else if (key === "target" && light.target) light.target.position.copy(vecFrom(value, light.target.position));
      else if (key === "angle") light.angle = asNum(value, 45) * DEG2RAD;
      else if (key === "distance") light.distance = asNum(value, 0);
    } else if (targetType === "material") {
      const mat = materialInstances.get(targetId);
      if (!mat) return;
      if (key === "color" && mat.color) mat.color.copy(colorOf(value, "#ffffff"));
      else if (key === "emissive" && mat.emissive) mat.emissive.copy(colorOf(value, "#000000"));
      else if (key === "metalness" || key === "roughness" || key === "opacity" || key === "emissiveIntensity" || key === "transmission" || key === "clearcoat" || key === "clearcoatRoughness" || key === "envMapIntensity" || key === "ior" || key === "sheen" || key === "wireframe") {
        if (key === "wireframe") mat.wireframe = value === true || value === 1;
        else if (key in mat) mat[key] = asNum(value, mat[key] ?? 0);
      } else if (mat.uniforms && key in mat.uniforms) {
        const uniform = mat.uniforms[key];
        if (uniform && uniform.value && typeof uniform.value === "object") {
          if (uniform.value.isColor) uniform.value.copy(colorOf(value, "#ffffff"));
          else if (uniform.value.isVector3) uniform.value.copy(vecFrom(value));
        } else if (uniform) uniform.value = asNum(value, uniform.value);
      }
    } else if (targetType === "effect") {
      const state = effectState[targetId];
      if (!state) return;
      if (state.kind === "bloom") {
        if (key === "strength") state.pass.strength = asNum(value, state.pass.strength);
        else if (key === "radius") state.pass.radius = asNum(value, state.pass.radius);
        else if (key === "threshold") state.pass.threshold = asNum(value, state.pass.threshold);
      } else if (state.kind === "dof") {
        if (state.pass.uniforms && state.pass.uniforms.focus) state.pass.uniforms.focus.value = asNum(value, state.pass.uniforms.focus.value);
        if (state.pass.uniforms && state.pass.uniforms.aperture) state.pass.uniforms.aperture.value = asNum(value, state.pass.uniforms.aperture.value);
        if (state.pass.uniforms && state.pass.uniforms.maxblur) state.pass.uniforms.maxblur.value = asNum(value, state.pass.uniforms.maxblur.value);
      } else if (state.pass.uniforms) {
        const map = { strength: "uIntensity", threshold: "uThreshold", darkness: "uDarkness", smoothness: "uSmoothness", amount: "uAmount", intensity: "uIntensity", contrast: "uContrast", saturation: "uSaturation", brightness: "uBrightness", temperature: "uTemperature" };
        const uname = map[key] || key;
        if (state.pass.uniforms[uname]) state.pass.uniforms[uname].value = typeof value === "number" ? value : value;
      }
    }
  }

  function resetBase() {
    for (const [id, obj] of objectMap) {
      const b = baseObjects.get(id);
      if (!b) continue;
      obj.position.copy(b.position); obj.rotation.copy(b.rotation); obj.scale.copy(b.scale); obj.visible = b.visible;
    }
    for (const [id, mat] of materialInstances) {
      const b = baseMaterials.get(id);
      if (!b) continue;
      if (b.color && mat.color) mat.color.copy(b.color);
      if (b.emissive && mat.emissive) mat.emissive.copy(b.emissive);
      for (const k of ["emissiveIntensity", "metalness", "roughness", "opacity", "transmission", "clearcoat", "envMapIntensity"]) {
        if (b[k] !== null && k in mat) mat[k] = b[k];
      }
    }
    for (const [id, light] of lightsMap) {
      const b = baseLights.get(id);
      if (!b) continue;
      if (b.color && light.color) light.color.copy(b.color);
      light.intensity = b.intensity; light.position.copy(b.position);
    }
    camera.position.copy(baseCamera.position);
    camera.fov = baseCamera.fov; camera.near = baseCamera.near; camera.far = baseCamera.far; camera.zoom = 1;
    camera.updateProjectionMatrix();
    camera.lookAt(baseCamera.target);
    delete baseCamera.__animatedTarget;
    for (const [id, state] of Object.entries(effectState)) {
      const bp = baseEffects[id] || {};
      if (state.kind === "bloom") { state.pass.strength = asNum(bp.strength, 0.6); state.pass.radius = asNum(bp.radius, 0.45); state.pass.threshold = asNum(bp.threshold, 0.72); }
      else if (state.kind === "dof" && state.pass.uniforms) {
        if (state.pass.uniforms.focus) state.pass.uniforms.focus.value = asNum(bp.focus, 6);
        if (state.pass.uniforms.aperture) state.pass.uniforms.aperture.value = asNum(bp.aperture, 0.0002);
        if (state.pass.uniforms.maxblur) state.pass.uniforms.maxblur.value = asNum(bp.maxblur ?? bp.maxBlur, 0.012);
      } else if (state.pass.uniforms) {
        for (const [key, value] of Object.entries(bp)) {
          if (typeof value === "number" && state.pass.uniforms[key] && state.pass.uniforms[key].value !== null && typeof state.pass.uniforms[key].value === "number") state.pass.uniforms[key].value = value;
        }
        const map = { strength: "uIntensity", darkness: "uDarkness", smoothness: "uSmoothness", amount: "uAmount", intensity: "uIntensity", contrast: "uContrast", saturation: "uSaturation", brightness: "uBrightness", temperature: "uTemperature" };
        for (const [key, value] of Object.entries(bp)) {
          const uname = map[key] || key;
          if (state.pass.uniforms[uname] && typeof value === "number") state.pass.uniforms[uname].value = value;
        }
      }
    }
  }

  let currentTime = 0;
  let selectionHelper = null;
  function clearSelectionHelper() {
    if (selectionHelper) {
      scene.remove(selectionHelper);
      if (selectionHelper.geometry) selectionHelper.geometry.dispose();
      if (selectionHelper.material) selectionHelper.material.dispose();
      selectionHelper = null;
    }
  }
  function applyAnimations(time) {
    resetBase();
    const t = clamp(asNum(time, 0), 0, duration);
    for (const track of tracks) {
      const tt = track.duration && track.duration > 0 ? t % track.duration : t;
      if (track.property) {
        const pts = track.props[track.property] || track.props.value;
        const val = sampleTrack(pts, tt);
        if (val !== undefined) applyValue(track.targetType, track.targetId, track.property, val);
      } else {
        for (const [key, pts] of Object.entries(track.props)) {
          const val = sampleTrack(pts, tt);
          if (val !== undefined) applyValue(track.targetType, track.targetId, key, val);
        }
      }
    }
    const target = baseCamera.__animatedTarget || baseCamera.target;
    camera.lookAt(target);
    for (const pass of fx.passes) {
      if (pass.uniforms && pass.uniforms.uTime) pass.uniforms.uTime.value = t;
    }
    for (const mat of materialInstances.values()) {
      if (mat && mat.userData && mat.userData.squadiaKind === "shader" && mat.uniforms && mat.uniforms.uTime) {
        mat.uniforms.uTime.value = t;
      }
    }
  }

  function renderAt(time) {
    currentTime = clamp(asNum(time, 0), 0, duration);
    applyAnimations(currentTime);
    if (selectionHelper) selectionHelper.update();
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  // Interactive controls (only created for Studio viewport, never in deterministic composition mode).
  let controls = null;
  if (options.interactive) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1;
    controls.maxDistance = 60;
    controls.update();
    controls.addEventListener("change", () => { if (options.onRender) options.onRender(); });
  }

  const controller = {
    version: VERSION,
    interactive: Boolean(options.interactive),
    renderer,
    scene,
    camera,
    controls,
    warnings,
    duration,
    width,
    height,
    sceneDoc: doc,
    get contextLost() { return Boolean(controller._contextLost); },
    _contextLost: false,
    get time() { return currentTime; },
    seek(time) { renderAt(time); return currentTime; },
    render() { renderAt(currentTime); },
    resetToTime() { return currentTime; },
    applyScene(nextDoc) { /* reload handled by caller recreating controller */ controller.sceneDoc = nextDoc; },
    getObject(id) { return objectMap.get(id) || null; },
    getMaterial(id) { return materialInstances.get(id) || null; },
    setMaterial(id, patch) {
      const key = String(id || "");
      const mat = materialInstances.get(key);
      const base = baseMaterials.get(key);
      if (!mat) return false;
      const p = patch && typeof patch === "object" ? patch : {};
      if (p.color && mat.color) {
        const nextColor = colorOf(p.color, "#ffffff");
        mat.color.copy(nextColor);
        if (base && base.color) base.color.copy(nextColor);
      }
      if (p.emissive && mat.emissive) {
        const nextEmissive = colorOf(p.emissive, "#000000");
        mat.emissive.copy(nextEmissive);
        if (base && base.emissive) base.emissive.copy(nextEmissive);
      }
      for (const prop of ["metalness", "roughness", "opacity", "emissiveIntensity", "clearcoat", "clearcoatRoughness", "envMapIntensity"]) {
        if (typeof p[prop] === "number" && prop in mat) {
          mat[prop] = p[prop];
          if (base && prop in base && base[prop] !== null) base[prop] = p[prop];
        }
      }
      if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial || mat.isShaderMaterial) mat.needsUpdate = true;
      return true;
    },
    getLight(id) { return lightsMap.get(id) || null; },
    getIds() { return { objects: [...objectMap.keys()], materials: [...materialInstances.keys()], lights: [...lightsMap.keys()] }; },
    async exportGLB() {
      const exporter = new GLTFExporter();
      applyAnimations(0);
      return await new Promise((resolve, reject) => {
        exporter.parse(scene, (result) => resolve(result), (err) => reject(err), { binary: true, onlyVisible: true });
      });
    },
    getStats() {
      renderer.info.autoReset = false;
      renderer.info.reset();
      if (composer) composer.render(); else renderer.render(scene, camera);
      const info = renderer.info;
      renderer.info.autoReset = true;
      let meshes = 0; let points = 0; let instances = 0;
      scene.traverse((o) => { if (o.isMesh) meshes += 1; if (o.isPoints) points += 1; if (o.isInstancedMesh) instances += o.count; });
      const gl = renderer.getContext();
      let gpu = null;
      try { const ext = gl.getExtension("WEBGL_debug_renderer_info"); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch { /* ignore */ }
      return {
        three: VERSION,
        webglVersion: gl ? gl.getParameter(gl.VERSION) : null,
        glslVersion: gl ? gl.getParameter(gl.SHADING_LANGUAGE_VERSION) : null,
        gpu,
        webgpuAvailable: typeof navigator !== "undefined" && Boolean(navigator.gpu),
        objects: scene.children.length,
        meshes,
        points,
        instances,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs ? info.programs.length : 0,
        renderCalls: info.render.calls,
        triangles: info.render.triangles,
        canvas: { width, height },
        durationSeconds: duration,
        effects: Object.keys(effectState),
        materials: materialInstances.size,
        lights: lightsMap.size,
        warnings: [...warnings],
      };
    },
    raycast(ndcX, ndcY) {
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      const hits = raycaster.intersectObjects(scene.children.filter((o) => !o.userData || !o.userData.squadiaSelection), true);
      for (const hit of hits) {
        let node = hit.object;
        while (node) {
          if (node.userData && node.userData.squadiaId) return node.userData.squadiaId;
          node = node.parent;
        }
      }
      return null;
    },
    select(id) {
      clearSelectionHelper();
      const obj = objectMap.get(id);
      if (!obj) return null;
      selectionHelper = new THREE.BoxHelper(obj, new THREE.Color("#5C94F2"));
      selectionHelper.userData.squadiaSelection = true;
      scene.add(selectionHelper);
      renderAt(currentTime);
      return id;
    },
    clearSelection() {
      clearSelectionHelper();
      renderAt(currentTime);
    },
    resize(w, h) {
      const nw = clamp(Math.round(asNum(w, width)), 16, 8192);
      const nh = clamp(Math.round(asNum(h, height)), 16, 8192);
      renderer.setSize(nw, nh, false);
      camera.aspect = nw / nh; camera.updateProjectionMatrix();
      if (composer) composer.setSize(nw, nh);
      if (controls) controls.update();
      renderAt(currentTime);
    },
    dispose() {
      if (controller._raf) cancelAnimationFrame(controller._raf);
      clearSelectionHelper();
      if (controller._cleanupListeners) controller._cleanupListeners();
      if (controls) controls.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (const mat of mats) {
          for (const val of Object.values(mat)) if (val && val.isTexture) val.dispose();
          mat.dispose();
        }
      });
      for (const tex of textures.values()) tex.dispose();
      for (const img of images.values()) {
        if (img && img.texture) img.texture.dispose();
      }
      if (ctx.envTarget) ctx.envTarget.dispose();
      if (composer && composer.dispose) composer.dispose();
      renderer.dispose();
      if (options.disposeCanvas !== false && !options.canvas) canvas.remove();
    },
  };

  // Playback loop: interactive viewport mode only. Composition mode is driven exclusively by GSAP seek.
  if (options.interactive) {
    let playing = false;
    let startWall = 0;
    let startTime = 0;
    const tick = () => {
      if (!playing) return;
      const elapsed = (performance.now() - startWall) / 1000;
      const t = (startTime + elapsed) % duration;
      renderAt(t);
      if (options.onTime) options.onTime(t);
      controller._raf = requestAnimationFrame(tick);
    };
    controller.play = () => {
      if (playing) return;
      playing = true; startWall = performance.now(); startTime = currentTime;
      if (controls) controls.autoRotate = false;
      controller._raf = requestAnimationFrame(tick);
    };
    controller.pause = () => { playing = false; if (controller._raf) cancelAnimationFrame(controller._raf); controller._raf = null; };
    controller.isPlaying = () => playing;
    controller.setTime = (t) => { currentTime = clamp(asNum(t, 0), 0, duration); renderAt(currentTime); if (options.onTime) options.onTime(currentTime); };
    const onLost = (event) => { event.preventDefault(); controller._contextLost = true; playing = false; if (options.onContextLost) options.onContextLost(); };
    const onRestored = () => { controller._contextLost = false; renderAt(currentTime); if (options.onContextRestored) options.onContextRestored(); };
    canvas.addEventListener("webglcontextlost", onLost, false);
    canvas.addEventListener("webglcontextrestored", onRestored, false);
    controller._cleanupListeners = () => { canvas.removeEventListener("webglcontextlost", onLost); canvas.removeEventListener("webglcontextrestored", onRestored); };
  }

  renderAt(0);
  controller.ready = true;
  return controller;
}

export async function mountViewport(container, sceneDoc, assets, options = {}) {
  const controller = await createController({ ...options, sceneDoc, assets, container, interactive: true, disposeCanvas: true });
  return controller;
}

export async function mountComposition(options = {}) {
  const controller = await createController({ ...options, interactive: false, disposeCanvas: false });
  return controller;
}

export { THREE, VERSION };
