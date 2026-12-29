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
console.log("plugin-squadia-creative-engine built (fonts bundled in dist/fonts)");
