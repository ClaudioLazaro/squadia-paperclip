import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { configureWorkspaceAcpxProviderRoot } from "../services/acpx-provider-root.js";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function workspaceFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "acpx-provider-root-"));
  directories.push(root);
  mkdirSync(path.join(root, "node_modules", ".pnpm"), { recursive: true });
  mkdirSync(path.join(root, "server", "node_modules"), { recursive: true });
  writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - server\n");
  writeFileSync(path.join(root, "server", "package.json"), JSON.stringify({ name: "@paperclipai/server" }));
  const canonical = realpathSync(root);
  return { root: canonical, serverDir: path.join(canonical, "server") };
}

describe("configureWorkspaceAcpxProviderRoot", () => {
  it("binds the workspace root for a pnpm workspace server package", () => {
    const { root, serverDir } = workspaceFixture();
    const env: NodeJS.ProcessEnv = {};
    expect(configureWorkspaceAcpxProviderRoot({ serverDir, env })).toBe(true);
    expect(env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT).toBe(root);
    expect(env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_MANIFEST).toBe(path.join(root, "server", "package.json"));
  });

  it("never overrides an explicit operator binding", () => {
    const { serverDir } = workspaceFixture();
    const env: NodeJS.ProcessEnv = {
      PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT: "/explicit/root",
      PAPERCLIP_ACPX_PROVIDER_PACKAGE_MANIFEST: "/explicit/root/package.json",
    };
    expect(configureWorkspaceAcpxProviderRoot({ serverDir, env })).toBe(false);
    expect(env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT).toBe("/explicit/root");
  });

  it("does nothing outside a complete pnpm workspace layout", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "acpx-provider-root-missing-"));
    directories.push(root);
    const env: NodeJS.ProcessEnv = {};
    expect(configureWorkspaceAcpxProviderRoot({ serverDir: path.join(root, "server"), env })).toBe(false);
    expect(env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT).toBeUndefined();
  });
});
