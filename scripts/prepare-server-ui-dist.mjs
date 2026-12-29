#!/usr/bin/env node
// prepare-server-ui-dist.mjs — Cross-platform Build UI and copy into server/ui-dist.
// Keeps @paperclipai/server publish artifacts self-contained for static UI serving.
// When PAPERCLIP_RELEASE_REUSE_UI_DIST=1 and ui/dist already exists, reuse that
// output instead of rebuilding it again inside the release packaging flow.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_DIST = path.join(REPO_ROOT, "ui", "dist");
const SERVER_UI_DIST = path.join(REPO_ROOT, "server", "ui-dist");

function resolvePnpmInvocation(env = process.env, nodeExecPath = process.execPath) {
  const npmExecPath = env.npm_execpath?.trim();
  if (npmExecPath && npmExecPath.toLowerCase().includes("pnpm")) {
    if (/\.(cjs|mjs|js)$/i.test(npmExecPath)) {
      return { command: nodeExecPath, argsPrefix: [npmExecPath] };
    }
    return { command: npmExecPath, argsPrefix: [] };
  }
  return { command: "pnpm", argsPrefix: [] };
}

function buildUi() {
  const pnpm = resolvePnpmInvocation();
  const result = spawnSync(
    pnpm.command,
    [...pnpm.argsPrefix, "--dir", REPO_ROOT, "--filter", "@paperclipai/ui", "build"],
    {
      stdio: "inherit",
      cwd: REPO_ROOT,
      // A bare `pnpm` on Windows is pnpm.cmd, which needs the shell to resolve.
      shell: pnpm.command === "pnpm" && process.platform === "win32",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const reuseEnv = (process.env.PAPERCLIP_RELEASE_REUSE_UI_DIST ?? "").trim().toLowerCase();
const shouldReuse = ["1", "true", "yes"].includes(reuseEnv);

if (shouldReuse && fs.existsSync(path.join(UI_DIST, "index.html"))) {
  console.log("  -> Reusing existing @paperclipai/ui dist output");
} else {
  console.log("  -> Building @paperclipai/ui...");
  buildUi();
}

if (!fs.existsSync(path.join(UI_DIST, "index.html"))) {
  console.error(`Error: UI build output missing at ${path.join(UI_DIST, "index.html")}`);
  process.exit(1);
}

fs.rmSync(SERVER_UI_DIST, { recursive: true, force: true });
fs.cpSync(UI_DIST, SERVER_UI_DIST, { recursive: true });
console.log("  -> Copied ui/dist to server/ui-dist");
