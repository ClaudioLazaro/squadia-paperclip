import { createHash, randomUUID } from "node:crypto";
import { mkdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CreativeError } from "./errors.js";

export interface DataLayout {
  root: string;
  components: string;
  jobs: string;
  artifacts: string;
  brands: string;
  tmp: string;
  assets: string;
  studio: string;
}

export function defaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const platform = process.platform;
  if (platform === "win32") {
    const base = env.LOCALAPPDATA || env.APPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "com.squadia.desktop", "creative-engine");
  }
  if (platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "com.squadia.desktop", "creative-engine");
  }
  const xdg = env.XDG_DATA_HOME && env.XDG_DATA_HOME.trim()
    ? env.XDG_DATA_HOME.trim()
    : path.join(os.homedir(), ".local", "share");
  return path.join(xdg, "com.squadia.desktop", "creative-engine");
}

export function resolveDataDir(configured?: string, env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.SQUADIA_CREATIVE_DATA_DIR?.trim();
  if (fromEnv) {
    if (!path.isAbsolute(fromEnv)) {
      throw new CreativeError("invalid_data_dir", "SQUADIA_CREATIVE_DATA_DIR must be an absolute path");
    }
    return path.resolve(fromEnv);
  }
  const fromConfig = typeof configured === "string" ? configured.trim() : "";
  if (fromConfig) {
    if (!path.isAbsolute(fromConfig)) {
      throw new CreativeError("invalid_data_dir", "dataDir configuration must be an absolute path");
    }
    return path.resolve(fromConfig);
  }
  return defaultDataDir(env);
}

export function layoutFor(root: string): DataLayout {
  const resolved = path.resolve(root);
  return {
    root: resolved,
    components: path.join(resolved, "components"),
    jobs: path.join(resolved, "jobs"),
    artifacts: path.join(resolved, "artifacts"),
    brands: path.join(resolved, "brands"),
    tmp: path.join(resolved, "tmp"),
    assets: path.join(resolved, "assets"),
    studio: path.join(resolved, "studio"),
  };
}

export async function ensureLayout(layout: DataLayout): Promise<void> {
  await Promise.all([
    mkdir(layout.root, { recursive: true }),
    mkdir(layout.components, { recursive: true }),
    mkdir(layout.jobs, { recursive: true }),
    mkdir(layout.artifacts, { recursive: true }),
    mkdir(layout.brands, { recursive: true }),
    mkdir(layout.tmp, { recursive: true }),
    mkdir(layout.assets, { recursive: true }),
    mkdir(layout.studio, { recursive: true }),
  ]);
}

export function safeSegment(value: string, fallback = "item"): string {
  const cleaned = String(value ?? "")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

export function sanitizeFilename(input: string, fallbackBase = "artifact", defaultExt = ""): string {
  const raw = String(input ?? "").replace(/\\/g, "/");
  const base = path.posix.basename(raw).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  let safe = base
    .replace(/[<>:"|?*]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .slice(0, 140)
    .trim();
  if (!safe) safe = fallbackBase;
  if (defaultExt && !path.extname(safe)) safe = `${safe}${defaultExt}`;
  return safe;
}

export function slugFromFilename(filename: string): string {
  const stem = path.basename(filename, path.extname(filename));
  return safeSegment(stem, "artifact").toLowerCase().slice(0, 60);
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function isPathInside(root: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export async function assertPathInside(root: string, candidate: string, label = "path"): Promise<string> {
  const resolvedRoot = await realpath(root).catch(() => path.resolve(root));
  const resolvedCandidate = path.resolve(candidate);
  if (!isPathInside(resolvedRoot, resolvedCandidate)) {
    throw new CreativeError("path_not_allowed", `${label} must stay inside the Creative Engine data directory`);
  }
  return resolvedCandidate;
}

export async function assertExistingFile(candidate: string, label = "file"): Promise<string> {
  const resolved = path.resolve(candidate);
  const info = await stat(resolved).catch(() => null);
  if (!info || !info.isFile()) {
    throw new CreativeError("file_not_found", `${label} not found: ${resolved}`);
  }
  return resolved;
}

export function newId(): string {
  return randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function allowedSourceRoots(layout: DataLayout, env: NodeJS.ProcessEnv = process.env): string[] {
  const roots = [layout.root];
  const extra = env.SQUADIA_CREATIVE_ALLOWED_ROOTS;
  if (extra) {
    for (const part of extra.split(path.delimiter)) {
      const trimmed = part.trim();
      if (trimmed && path.isAbsolute(trimmed)) roots.push(path.resolve(trimmed));
    }
  }
  return roots;
}

export async function assertAllowedSourcePath(
  candidate: string,
  roots: string[],
  label = "source file",
): Promise<string> {
  const resolved = await assertExistingFile(candidate, label);
  const real = await realpath(resolved).catch(() => resolved);
  const allowed = roots.some((root) => isPathInside(root, resolved) || isPathInside(root, real));
  if (!allowed) {
    throw new CreativeError(
      "path_not_allowed",
      `${label} must be inside the Creative Engine data directory or an authorized SQUADIA_CREATIVE_ALLOWED_ROOTS directory. Attach the file to the issue and pass attachmentId instead.`,
    );
  }
  return resolved;
}

export function mimeForExtension(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".gif": return "image/gif";
    case ".svg": return "image/svg+xml";
    case ".mp4":
    case ".m4v": return "video/mp4";
    case ".webm": return "video/webm";
    case ".mov": return "video/quicktime";
    case ".mp3": return "audio/mpeg";
    case ".wav": return "audio/wav";
    case ".ogg": return "audio/ogg";
    case ".m4a": return "audio/mp4";
    case ".aac": return "audio/aac";
    case ".flac": return "audio/flac";
    case ".pdf": return "application/pdf";
    case ".md": return "text/markdown";
    case ".txt": return "text/plain";
    case ".html":
    case ".htm": return "text/html";
    case ".json": return "application/json";
    case ".csv": return "text/csv";
    case ".srt": return "text/plain";
    case ".vtt": return "text/plain";
    case ".zip": return "application/zip";
    case ".docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case ".xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    default: return "application/octet-stream";
  }
}
