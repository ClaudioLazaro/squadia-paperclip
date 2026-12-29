import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { CreativeError } from "./errors.js";
import {
  allowedSourceRoots,
  assertAllowedSourcePath,
  mimeForExtension,
  newId,
  sanitizeFilename,
  sha256Hex,
  type DataLayout,
} from "./paths.js";
import type { CreativeDb, HostBridge } from "./types.js";

export interface SourceRefInput {
  attachmentId?: string | null;
  artifactId?: string | null;
  filePath?: string | null;
  dataBase64?: string | null;
  filename?: string | null;
}

export interface ResolvedSource {
  filePath: string;
  filename: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  source: "attachment" | "artifact" | "file" | "inline";
  artifactId?: string | null;
  attachmentId?: string | null;
  bytes?: Buffer;
}

export interface SourceResolverDeps {
  db: CreativeDb;
  host: HostBridge;
  layout: DataLayout;
  env?: NodeJS.ProcessEnv;
  maxInlineBytes?: number;
}

export function pickSourceInput(value: unknown): SourceRefInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const source: SourceRefInput = {
    attachmentId: typeof record.attachmentId === "string" ? record.attachmentId : null,
    artifactId: typeof record.artifactId === "string" ? record.artifactId : null,
    filePath: typeof record.filePath === "string" ? record.filePath : null,
    dataBase64: typeof record.dataBase64 === "string" ? record.dataBase64 : null,
    filename: typeof record.filename === "string" ? record.filename : null,
  };
  if (!source.attachmentId && !source.artifactId && !source.filePath && !source.dataBase64) return null;
  return source;
}

export function sourceInputCount(source: SourceRefInput): number {
  return [source.attachmentId, source.artifactId, source.filePath, source.dataBase64].filter(Boolean).length;
}

export async function resolveSource(
  source: SourceRefInput,
  deps: SourceResolverDeps,
  options: { companyId: string; workDir: string },
): Promise<ResolvedSource> {
  const count = sourceInputCount(source);
  if (count === 0) {
    throw new CreativeError("source_required", "Informe uma origem: attachmentId, artifactId, filePath ou dataBase64");
  }
  if (count > 1) {
    throw new CreativeError("source_ambiguous", "Informe apenas uma origem por vez (attachmentId, artifactId, filePath ou dataBase64)");
  }
  if (source.artifactId) {
    const artifact = await deps.db.getArtifact(source.artifactId);
    if (!artifact || artifact.companyId !== options.companyId) {
      throw new CreativeError("artifact_not_found", `Artefato não encontrado: ${source.artifactId}`);
    }
    const info = await stat(artifact.filePath).catch(() => null);
    if (!info || !info.isFile()) {
      throw new CreativeError("artifact_file_missing", "Arquivo do artefato não está mais disponível no disco");
    }
    return {
      filePath: artifact.filePath,
      filename: artifact.filename,
      contentType: artifact.contentType,
      byteSize: artifact.byteSize,
      sha256: artifact.sha256,
      source: "artifact",
      artifactId: artifact.id,
      attachmentId: artifact.attachmentId,
    };
  }
  if (source.attachmentId) {
    const content = await deps.host.getAttachmentContent(source.attachmentId, options.companyId, {
      maxBytes: 10 * 1024 * 1024,
    });
    if (!content) {
      throw new CreativeError("attachment_not_found", `Anexo não encontrado: ${source.attachmentId}`);
    }
    const filename = sanitizeFilename(content.originalFilename || `${source.attachmentId}`, "attachment");
    const dir = path.join(options.workDir, "inputs");
    await mkdir(dir, { recursive: true });
    const target = path.join(dir, `${source.attachmentId.slice(0, 8)}-${filename}`);
    const bytes = Buffer.from(content.contentBase64, "base64");
    await writeFile(target, bytes);
    return {
      filePath: target,
      filename,
      contentType: content.contentType,
      byteSize: bytes.length,
      sha256: sha256Hex(bytes),
      source: "attachment",
      attachmentId: source.attachmentId,
      bytes,
    };
  }
  if (source.filePath) {
    const roots = allowedSourceRoots(deps.layout, deps.env);
    const resolved = await assertAllowedSourcePath(source.filePath, roots, "source file");
    const info = await stat(resolved);
    const bytes = await readFile(resolved);
    const filename = sanitizeFilename(source.filename || path.basename(resolved), "source");
    return {
      filePath: resolved,
      filename,
      contentType: mimeForExtension(filename),
      byteSize: info.size,
      sha256: sha256Hex(bytes),
      source: "file",
      bytes,
    };
  }
  const maxBytes = deps.maxInlineBytes ?? 20 * 1024 * 1024;
  const bytes = Buffer.from(source.dataBase64 ?? "", "base64");
  if (bytes.length <= 0) throw new CreativeError("source_empty", "dataBase64 vazio ou inválido");
  if (bytes.length > maxBytes) {
    throw new CreativeError("source_too_large", `dataBase64 excede o limite de ${maxBytes} bytes; anexe o arquivo e use attachmentId`);
  }
  const filename = sanitizeFilename(source.filename || `inline-${newId().slice(0, 8)}.bin`, "inline");
  const dir = path.join(options.workDir, "inputs");
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, `${newId().slice(0, 8)}-${filename}`);
  await writeFile(target, bytes);
  return {
    filePath: target,
    filename,
    contentType: mimeForExtension(filename),
    byteSize: bytes.length,
    sha256: sha256Hex(bytes),
    source: "inline",
    bytes,
  };
}
