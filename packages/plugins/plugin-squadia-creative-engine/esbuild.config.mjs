import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { createPluginBundlerPresets } from "@paperclipai/plugin-sdk/bundlers";

// Native and large runtime libraries stay external and resolve from the
// plugin package's node_modules (the workspace mirror ships them).
const runtimeExternals = ["sharp", "@resvg/resvg-js", "@napi-rs/canvas", "pdf-lib", "docx", "pptxgenjs"];
const presets = createPluginBundlerPresets({});
const workerOptions = {
  ...presets.esbuild.worker,
  external: [...(presets.esbuild.worker.external ?? []), ...runtimeExternals],
};
const manifestCtx = await esbuild.context(presets.esbuild.manifest);
const workerCtx = await esbuild.context(workerOptions);

await Promise.all([manifestCtx.rebuild(), workerCtx.rebuild()]);
await Promise.all([manifestCtx.dispose(), workerCtx.dispose()]);

// Ship the licensed OFL fonts inside dist/fonts so the bundled worker resolves
// them identically on Linux, Windows and macOS (no system font dependency).
const here = path.dirname(fileURLToPath(import.meta.url));
const assetsFonts = path.join(here, "assets", "fonts");
const distFonts = path.join(here, "dist", "fonts");
await rm(distFonts, { recursive: true, force: true });
await mkdir(distFonts, { recursive: true });
await cp(assetsFonts, distFonts, { recursive: true });

// Bundle the local Three.js browser runtime (no CDN, no runtime network access).
// The same IIFE is embedded by HyperFrames compositions and loaded by the
// Creative Studio interactive viewport.
const distThree = path.join(here, "dist", "three");
await rm(distThree, { recursive: true, force: true });
await mkdir(distThree, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(here, "src", "three-runtime.js")],
  outfile: path.join(distThree, "squadia-three-runtime.min.js"),
  bundle: true,
  format: "iife",
  globalName: "SquadiaThree",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  legalComments: "inline",
  // Draco/KTX2 addons build default decoder URLs with import.meta.url at module
  // evaluation. They are replaced at runtime with local paths; this sentinel
  // only keeps the module initialization valid in a classic browser bundle.
  define: { "import.meta.url": '"https://squadia.invalid/three-runtime/"' },
  logLevel: "warning",
});
// Local Draco/KTX2 decoders for GLB compressed assets. Uncompressed GLB is the
// default local-first path; these enable DRACOLoader/KTX2Loader without any CDN.
const threeLibs = path.join(here, "node_modules", "three", "examples", "jsm", "libs");
for (const [sub, src] of [["draco", path.join(threeLibs, "draco", "gltf")], ["basis", path.join(threeLibs, "basis")]]) {
  try {
    await cp(src, path.join(distThree, sub), { recursive: true });
  } catch (err) {
    console.warn(`Aviso: decoders ${sub} do Three.js não copiados: ${err instanceof Error ? err.message : String(err)}`);
  }
}
console.log("plugin-squadia-creative-engine built (fonts in dist/fonts, Three runtime + decoders in dist/three)");
