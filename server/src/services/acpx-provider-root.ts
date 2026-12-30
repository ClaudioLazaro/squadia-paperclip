import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

/**
 * The ACPX verifier only accepts provider packages resolved inside its bound
 * package root. A pnpm workspace (and SquadIA's workspace mirror runtime) stores
 * the owning server at `<workspace>/server` while hoisted dependencies live in
 * `<workspace>/node_modules/.pnpm`, outside `<workspace>/server`. Bind the
 * verifier to the trusted workspace root when the standard workspace layout is
 * present, unless an operator already supplied an explicit authority.
 */
export function configureWorkspaceAcpxProviderRoot(input: {
  serverDir: string;
  env?: NodeJS.ProcessEnv;
}): boolean {
  const env = input.env ?? process.env;
  if (env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT !== undefined) return false;
  const serverDir = path.resolve(input.serverDir);
  const workspaceRoot = path.resolve(serverDir, "..");
  try {
    if (
      !existsSync(path.join(workspaceRoot, "pnpm-workspace.yaml"))
      || !existsSync(path.join(serverDir, "package.json"))
      || !existsSync(path.join(workspaceRoot, "node_modules"))
      || !existsSync(path.join(serverDir, "node_modules"))
    ) {
      return false;
    }
    const canonicalRoot = realpathSync(workspaceRoot);
    const canonicalManifest = realpathSync(path.join(serverDir, "package.json"));
    const relative = path.relative(canonicalRoot, canonicalManifest);
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return false;
    }
    env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_ROOT = canonicalRoot;
    env.PAPERCLIP_ACPX_PROVIDER_PACKAGE_MANIFEST = canonicalManifest;
    return true;
  } catch {
    return false;
  }
}
