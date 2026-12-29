import esbuild from "esbuild";
import { createPluginBundlerPresets } from "@paperclipai/plugin-sdk/bundlers";

// Native and large runtime libraries stay external and resolve from the
// plugin package's node_modules (the workspace mirror ships them).
const runtimeExternals = ["sharp", "@resvg/resvg-js", "pdf-lib", "docx", "pptxgenjs"];
const presets = createPluginBundlerPresets({});
const workerOptions = {
  ...presets.esbuild.worker,
  external: [...(presets.esbuild.worker.external ?? []), ...runtimeExternals],
};
const manifestCtx = await esbuild.context(presets.esbuild.manifest);
const workerCtx = await esbuild.context(workerOptions);

await Promise.all([manifestCtx.rebuild(), workerCtx.rebuild()]);
await Promise.all([manifestCtx.dispose(), workerCtx.dispose()]);
console.log("plugin-squadia-creative-engine built");
