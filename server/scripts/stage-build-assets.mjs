#!/usr/bin/env node
// stage-build-assets.mjs — Cross-platform equivalent of the shell copy/printf
// steps at the end of the server build. Copies runtime assets into dist/ and
// writes the routines-catalog re-export shim so the vendored runner resolves on
// Linux, macOS and Windows.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(SERVER_ROOT, "..");
const DIST = path.join(SERVER_ROOT, "dist");

function copyContents(source, dest) {
  if (!fs.existsSync(source)) {
    throw new Error(`Required build asset source missing: ${source}`);
  }
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(source, dest, { recursive: true, force: true });
}

copyContents(
  path.join(SERVER_ROOT, "src", "onboarding-assets"),
  path.join(DIST, "onboarding-assets"),
);
copyContents(
  path.join(SERVER_ROOT, "src", "built-ins"),
  path.join(DIST, "built-ins"),
);
copyContents(
  path.join(SERVER_ROOT, "src", "services", "scripts"),
  path.join(DIST, "services", "scripts"),
);
copyContents(
  path.join(REPO_ROOT, "packages", "paperclip-runner", "dist"),
  path.join(DIST, "vendor", "paperclip-runner"),
);
copyContents(
  path.join(REPO_ROOT, "packages", "routines-catalog", "dist", "src"),
  path.join(DIST, "vendor", "routines-catalog", "src"),
);
copyContents(
  path.join(REPO_ROOT, "packages", "routines-catalog", "dist", "generated"),
  path.join(DIST, "vendor", "routines-catalog", "generated"),
);
copyContents(
  path.join(REPO_ROOT, "packages", "routines-catalog", "catalog"),
  path.join(DIST, "vendor", "routines-catalog", "catalog"),
);

const shimPath = path.join(DIST, "vendor", "routines-catalog", "index.js");
fs.mkdirSync(path.dirname(shimPath), { recursive: true });
fs.writeFileSync(shimPath, 'export * from "./src/index.js";\n');

const runnerScripts = path.join(REPO_ROOT, "packages", "paperclip-runner", "scripts");
for (const fileName of [
  "install-copilot-assets.mjs",
  "materialize-copilot-binary.mjs",
  "copilot-inner-distribution.mjs",
]) {
  fs.copyFileSync(path.join(runnerScripts, fileName), path.join(DIST, fileName));
}

console.log("Staged server dist runtime assets.");
