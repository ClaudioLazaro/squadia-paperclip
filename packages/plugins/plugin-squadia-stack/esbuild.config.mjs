import esbuild from "esbuild";
import { createPluginBundlerPresets } from "@paperclipai/plugin-sdk/bundlers";

const presets = createPluginBundlerPresets({});
const manifestCtx = await esbuild.context(presets.esbuild.manifest);
const workerCtx = await esbuild.context(presets.esbuild.worker);

await Promise.all([manifestCtx.rebuild(), workerCtx.rebuild()]);
await Promise.all([manifestCtx.dispose(), workerCtx.dispose()]);
console.log("plugin-squadia-stack built");
