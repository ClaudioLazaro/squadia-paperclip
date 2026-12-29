import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, unzipSync } from "fflate";
import { CreativeError } from "./errors.js";

const MAX_ENTRIES = 2000;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;

export interface ExtractOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
}

function safeEntryPath(destDir: string, entryName: string): string {
  const normalized = entryName.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new CreativeError("archive_unsafe_path", `Archive entry has an absolute path: ${entryName}`);
  }
  const resolved = path.resolve(destDir, normalized);
  const rel = path.relative(path.resolve(destDir), resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new CreativeError("archive_unsafe_path", `Archive entry escapes destination: ${entryName}`);
  }
  return resolved;
}

export function listZipEntries(buffer: Buffer): string[] {
  const files = unzipSync(new Uint8Array(buffer), {
    filter: (file) => !file.name.endsWith("/"),
  });
  return Object.keys(files);
}

export async function extractZipBuffer(
  buffer: Buffer,
  destDir: string,
  options: ExtractOptions = {},
): Promise<string[]> {
  const maxEntries = options.maxEntries ?? MAX_ENTRIES;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const files = unzipSync(new Uint8Array(buffer));
  const names = Object.keys(files);
  if (names.length > maxEntries) {
    throw new CreativeError("archive_too_many_entries", `Archive has ${names.length} entries (limit ${maxEntries})`);
  }
  let total = 0;
  const written: string[] = [];
  for (const name of names) {
    const data = files[name]!;
    total += data.length;
    if (total > maxTotalBytes) {
      throw new CreativeError("archive_too_large", "Archive expands beyond the allowed size limit");
    }
    const target = safeEntryPath(destDir, name);
    if (name.endsWith("/")) {
      await mkdir(target, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(data));
    written.push(target);
  }
  return written;
}

/**
 * Minimal ustar/GNU/PAX tar reader. Returns extracted regular files.
 */
export async function extractTarBuffer(
  buffer: Buffer,
  destDir: string,
  options: ExtractOptions = {},
): Promise<string[]> {
  const maxEntries = options.maxEntries ?? MAX_ENTRIES;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const written: string[] = [];
  let offset = 0;
  let count = 0;
  let total = 0;
  let paxPath: string | null = null;
  let globalPaxPath: string | null = null;

  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((byte) => byte === 0)) break;

    const rawName = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
    const sizeField = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
    const size = sizeField ? parseInt(sizeField, 8) : 0;
    if (!Number.isFinite(size) || size < 0) {
      throw new CreativeError("archive_corrupt", "Invalid tar entry size");
    }
    const typeFlag = String.fromCharCode(header[156] ?? 48);
    const prefix = header.subarray(345, 500).toString("utf8").replace(/\0.*$/, "");
    const dataStart = offset;
    const dataEnd = dataStart + size;
    if (dataEnd > buffer.length) {
      throw new CreativeError("archive_corrupt", "Truncated tar archive");
    }
    const data = buffer.subarray(dataStart, dataEnd);
    offset = dataStart + Math.ceil(size / 512) * 512;

    count += 1;
    if (count > maxEntries) {
      throw new CreativeError("archive_too_many_entries", `Archive has more than ${maxEntries} entries`);
    }

    if (typeFlag === "x" || typeFlag === "g") {
      // PAX extended header: parse "len key=value\n" records.
      const text = data.toString("utf8");
      let cursor = 0;
      while (cursor < text.length) {
        const space = text.indexOf(" ", cursor);
        if (space < 0) break;
        const length = parseInt(text.slice(cursor, space), 10);
        if (!Number.isFinite(length) || length <= 0) break;
        const record = text.slice(space + 1, cursor + length - 1);
        const eq = record.indexOf("=");
        if (eq > 0) {
          const key = record.slice(0, eq);
          const value = record.slice(eq + 1);
          if (key === "path") {
            if (typeFlag === "x") paxPath = value;
            else globalPaxPath = value;
          }
        }
        cursor += length;
      }
      continue;
    }

    let name = rawName;
    if (prefix && rawName) name = `${prefix}/${rawName}`;
    if (typeFlag === "x" && paxPath) name = paxPath;
    if (globalPaxPath) name = globalPaxPath;
    paxPath = null;

    if (typeFlag === "5") {
      await mkdir(safeEntryPath(destDir, name), { recursive: true });
      continue;
    }
    if (typeFlag === "0" || typeFlag === "\0" || typeFlag === "7") {
      total += data.length;
      if (total > maxTotalBytes) {
        throw new CreativeError("archive_too_large", "Archive expands beyond the allowed size limit");
      }
      const target = safeEntryPath(destDir, name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, Buffer.from(data));
      written.push(target);
    }
    // Symlinks/hardlinks/devices are intentionally skipped.
  }
  return written;
}

export async function extractTarGzBuffer(
  buffer: Buffer,
  destDir: string,
  options: ExtractOptions = {},
): Promise<string[]> {
  let tar: Buffer;
  try {
    tar = Buffer.from(gunzipSync(buffer));
  } catch (err) {
    throw new CreativeError("archive_corrupt", `Invalid gzip archive: ${err instanceof Error ? err.message : String(err)}`);
  }
  return extractTarBuffer(tar, destDir, options);
}

export async function extractGzipSingleFile(
  buffer: Buffer,
  destPath: string,
): Promise<void> {
  let gunzipped: Buffer;
  try {
    gunzipped = Buffer.from(gunzipSync(buffer));
  } catch (err) {
    throw new CreativeError("archive_corrupt", `Invalid gzip file: ${err instanceof Error ? err.message : String(err)}`);
  }
  await mkdir(path.dirname(destPath), { recursive: true });
  await writeFile(destPath, gunzipped);
}

export async function extractArchiveBuffer(
  buffer: Buffer,
  filename: string,
  destDir: string,
  options: ExtractOptions = {},
): Promise<string[]> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".zip")) return extractZipBuffer(buffer, destDir, options);
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return extractTarGzBuffer(buffer, destDir, options);
  if (lower.endsWith(".tar")) return extractTarBuffer(buffer, destDir, options);
  if (lower.endsWith(".gz")) {
    const stem = path.basename(filename).replace(/\.gz$/i, "");
    const target = safeEntryPath(destDir, stem);
    await extractGzipSingleFile(buffer, target);
    return [target];
  }
  throw new CreativeError("archive_unsupported", `Unsupported archive format: ${filename}`);
}
