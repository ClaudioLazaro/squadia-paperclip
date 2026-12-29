import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { CreativeError, errorMessageOf } from "./errors.js";
import {
  allowedSourceRoots,
  assertAllowedSourcePath,
  mimeForExtension,
  newId,
  nowIso,
  safeSegment,
  sanitizeFilename,
  sha256Hex,
  slugFromFilename,
  type DataLayout,
} from "./paths.js";
import type { StudioSourceRef } from "./studio.js";
import type {
  CreativeAssetFilter,
  CreativeAssetRow,
  CreativeAssetVersionRow,
  CreativeDb,
  HostBridge,
  HostLogger,
  JsonObject,
} from "./types.js";

export const ASSET_KINDS = [
  "brand-kit",
  "design-tokens",
  "product-photo",
  "character",
  "moodboard",
  "style",
  "3d-model",
  "texture",
  "material",
  "font",
  "logo",
  "icon",
  "graphic",
  "template",
  "editable-project",
  "prompt",
  "mask",
  "composition-reference",
  "reference",
  "image",
  "video",
  "audio",
  "document",
  "other",
] as const;

export type AssetKind = (typeof ASSET_KINDS)[number];

export const ASSET_STATUSES = ["draft", "approved", "archived"] as const;

export interface AssetLicenseInput {
  type?: string;
  holder?: string;
  url?: string;
  restrictions?: string;
  commercialUse?: boolean | null;
  attributionRequired?: boolean | null;
}

export interface SaveAssetInput {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  kind: string;
  name: string;
  description?: string | null;
  tags?: string[];
  status?: CreativeAssetRow["status"];
  approved?: boolean;
  filePath?: string;
  bytes?: Buffer;
  filename?: string;
  contentType?: string;
  metadata?: JsonObject;
  provenance?: JsonObject;
  license?: AssetLicenseInput;
  createdBy?: string | null;
  parentId?: string | null;
  /** Store generation parameters/prompts without a binary file (workflow/prompt assets). */
  textContent?: string;
}

export interface AssetContextInfo {
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  metadata?: JsonObject;
}

const MAX_ASSET_BYTES = 512 * 1024 * 1024;

function normalizeKind(kind: string): string {
  const clean = String(kind ?? "").trim().toLowerCase().replace(/[_\s]+/g, "-");
  if ((ASSET_KINDS as readonly string[]).includes(clean)) return clean;
  return clean ? clean.slice(0, 40) : "reference";
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((tag) => String(tag ?? "").trim().toLowerCase()).filter((tag) => tag.length > 0 && tag.length <= 60))].slice(0, 50);
}

function normalizeLicense(raw: unknown): JsonObject {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const license: JsonObject = {
    type: typeof record.type === "string" ? record.type.slice(0, 120) : "unspecified",
    holder: typeof record.holder === "string" ? record.holder.slice(0, 200) : null,
    url: typeof record.url === "string" ? record.url.slice(0, 500) : null,
    restrictions: typeof record.restrictions === "string" ? record.restrictions.slice(0, 1000) : null,
    commercialUse: typeof record.commercialUse === "boolean" ? record.commercialUse : null,
    attributionRequired: typeof record.attributionRequired === "boolean" ? record.attributionRequired : null,
  };
  return license;
}

function sanitizeProvenanceValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, 4000);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth > 4) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((entry) => sanitizeProvenanceValue(entry, depth + 1)).filter((entry) => entry !== null);
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 80) break;
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) continue;
      const clean = sanitizeProvenanceValue(entry, depth + 1);
      if (clean === null || clean === undefined) continue;
      output[key] = clean;
      count += 1;
    }
    return output;
  }
  return null;
}

function normalizeProvenance(raw: unknown): JsonObject {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const sanitized = sanitizeProvenanceValue(record) as JsonObject;
  const provenance: JsonObject = { ...sanitized };
  if (provenance.source === undefined || provenance.source === null || provenance.source === "") provenance.source = "manual";
  return provenance;
}

async function probeMedia(filePath: string, contentType: string): Promise<AssetContextInfo> {
  const info: AssetContextInfo = {};
  try {
    if (contentType.startsWith("image/")) {
      const meta = await sharp(filePath, { limitInputPixels: 100_000_000 }).metadata().catch(() => null);
      if (meta) {
        info.width = meta.width ?? null;
        info.height = meta.height ?? null;
        info.metadata = { format: meta.format ?? null, hasAlpha: Boolean(meta.hasAlpha) };
      }
    }
  } catch {
    // Media probing is best-effort and must never block saving an asset.
  }
  return info;
}

export class AssetLibraryService {
  private readonly db: CreativeDb;
  private readonly host: HostBridge;
  private readonly layout: DataLayout;
  private readonly env: NodeJS.ProcessEnv;
  private readonly logger?: HostLogger;

  constructor(options: { db: CreativeDb; host: HostBridge; layout: DataLayout; env?: NodeJS.ProcessEnv; logger?: HostLogger }) {
    this.db = options.db;
    this.host = options.host;
    this.layout = options.layout;
    this.env = options.env ?? process.env;
    this.logger = options.logger;
  }

  private companyDir(companyId: string, clientId?: string | null, campaignId?: string | null): string {
    return path.join(
      this.layout.assets,
      safeSegment(companyId, "company"),
      safeSegment(clientId ?? "no-client", "no-client"),
      safeSegment(campaignId ?? "no-campaign", "no-campaign"),
    );
  }

  async save(input: SaveAssetInput): Promise<CreativeAssetRow> {
    if (!input.companyId) throw new CreativeError("company_required", "companyId é obrigatório para salvar um ativo.");
    const kind = normalizeKind(input.kind);
    const name = String(input.name ?? "").trim().slice(0, 180) || "Ativo";
    const dir = this.companyDir(input.companyId, input.clientId, input.campaignId);
    await mkdir(dir, { recursive: true });

    let sourcePath: string | null = null;
    let tempTextPath: string | null = null;
    let filename = sanitizeFilename(input.filename ?? `${slugFromFilename(name)}.bin`, "asset");
    let contentType = input.contentType || mimeForExtension(filename);
    let bytes: Buffer;

    if (input.bytes) {
      bytes = input.bytes;
      if (bytes.length === 0) throw new CreativeError("empty_asset", "Arquivo do ativo está vazio.");
      if (bytes.length > MAX_ASSET_BYTES) throw new CreativeError("asset_too_large", "Ativo excede o limite de 512 MB.");
      if (!input.contentType && filename.endsWith(".bin")) {
        contentType = mimeForExtension(filename);
      }
    } else if (input.filePath) {
      sourcePath = await assertAllowedSourcePath(input.filePath, allowedSourceRoots(this.layout, this.env), "asset source file");
      const info = await stat(sourcePath);
      if (!info.isFile()) throw new CreativeError("asset_source_invalid", "Origem do ativo precisa ser um arquivo.");
      if (info.size === 0) throw new CreativeError("empty_asset", "Arquivo do ativo está vazio.");
      if (info.size > MAX_ASSET_BYTES) throw new CreativeError("asset_too_large", "Ativo excede o limite de 512 MB.");
      filename = sanitizeFilename(input.filename ?? path.basename(sourcePath), "asset");
      contentType = input.contentType || mimeForExtension(filename);
      bytes = await readFile(sourcePath);
    } else if (typeof input.textContent === "string") {
      bytes = Buffer.from(input.textContent, "utf8");
      if (!filename.endsWith(".txt") && !filename.endsWith(".json") && !filename.endsWith(".md")) {
        filename = `${slugFromFilename(name)}.txt`;
      }
      contentType = input.contentType || "text/plain; charset=utf-8";
    } else {
      throw new CreativeError("asset_file_required", "Informe filePath, bytes ou textContent para salvar um ativo.");
    }

    const sha = sha256Hex(bytes);
    const ext = path.extname(filename).slice(0, 12);
    const stem = slugFromFilename(filename);
    const storedName = `${stem}-${sha.slice(0, 12)}${ext}`;
    const storedPath = path.join(dir, storedName);
    if (sourcePath) await copyFile(sourcePath, storedPath);
    else await writeFile(storedPath, bytes);
    void tempTextPath;

    const probed = await probeMedia(storedPath, contentType);
    const now = nowIso();
    const status: CreativeAssetRow["status"] = input.status && (ASSET_STATUSES as readonly string[]).includes(input.status)
      ? input.status
      : (ASSET_KINDS as readonly string[]).includes(kind) && ["brand-kit", "design-tokens", "product-photo", "logo", "material", "font"].includes(kind)
        ? "draft"
        : "draft";
    const approved = input.approved === true || status === "approved";
    const row: CreativeAssetRow = {
      id: newId(),
      companyId: input.companyId,
      clientId: input.clientId?.trim() || null,
      campaignId: input.campaignId?.trim() || null,
      kind,
      name,
      description: input.description?.slice(0, 4000) ?? null,
      tags: normalizeTags(input.tags),
      status,
      filename,
      contentType,
      byteSize: bytes.length,
      sha256: sha,
      filePath: storedPath,
      width: probed.width ?? null,
      height: probed.height ?? null,
      durationMs: null,
      metadata: { ...(probed.metadata ?? {}), ...(input.metadata ?? {}) },
      provenance: normalizeProvenance(input.provenance),
      license: normalizeLicense(input.license),
      version: 1,
      parentId: input.parentId ?? null,
      approved,
      createdBy: input.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insertAsset(row);
    await this.db.insertAssetVersion({
      id: newId(),
      assetId: row.id,
      companyId: row.companyId,
      version: 1,
      filePath: storedPath,
      sha256: sha,
      byteSize: bytes.length,
      provenance: row.provenance,
      license: row.license,
      createdAt: now,
    });
    this.logger?.info(`Ativo salvo na biblioteca: ${row.kind} ${row.name} (${row.id})`);
    return row;
  }

  async get(companyId: string, assetId: string): Promise<{ asset: CreativeAssetRow; versions: CreativeAssetVersionRow[] }> {
    const asset = await this.db.getAsset(assetId);
    if (!asset || asset.companyId !== companyId) {
      throw new CreativeError("asset_not_found", `Ativo não encontrado: ${assetId}`);
    }
    const versions = await this.db.listAssetVersions(assetId, companyId, 50);
    return { asset, versions };
  }

  async list(filter: CreativeAssetFilter): Promise<CreativeAssetRow[]> {
    return this.db.listAssets(filter);
  }

  async update(
    companyId: string,
    assetId: string,
    patch: Partial<Pick<CreativeAssetRow, "name" | "description" | "tags" | "status" | "approved" | "kind" | "metadata" | "license" | "provenance" | "clientId" | "campaignId">>,
  ): Promise<CreativeAssetRow> {
    const existing = await this.db.getAsset(assetId);
    if (!existing || existing.companyId !== companyId) {
      throw new CreativeError("asset_not_found", `Ativo não encontrado: ${assetId}`);
    }
    const now = nowIso();
    const next: Partial<CreativeAssetRow> = { updatedAt: now };
    if (patch.name !== undefined) next.name = String(patch.name).trim().slice(0, 180) || existing.name;
    if (patch.description !== undefined) next.description = patch.description ? String(patch.description).slice(0, 4000) : null;
    if (patch.tags !== undefined) next.tags = normalizeTags(patch.tags);
    if (patch.kind !== undefined) next.kind = normalizeKind(patch.kind);
    if (patch.clientId !== undefined) next.clientId = patch.clientId ? String(patch.clientId).slice(0, 120) : null;
    if (patch.campaignId !== undefined) next.campaignId = patch.campaignId ? String(patch.campaignId).slice(0, 120) : null;
    if (patch.status !== undefined && (ASSET_STATUSES as readonly string[]).includes(patch.status)) {
      next.status = patch.status;
      next.approved = patch.status === "approved" ? true : patch.status === "archived" ? false : patch.approved ?? existing.approved;
    } else if (patch.approved !== undefined) {
      next.approved = patch.approved;
      next.status = patch.approved ? "approved" : existing.status === "approved" ? "draft" : existing.status;
    }
    if (patch.metadata !== undefined) next.metadata = { ...existing.metadata, ...patch.metadata };
    if (patch.license !== undefined) next.license = normalizeLicense({ ...existing.license, ...patch.license });
    if (patch.provenance !== undefined) next.provenance = normalizeProvenance({ ...existing.provenance, ...patch.provenance });
    await this.db.updateAsset(assetId, next);
    return (await this.db.getAsset(assetId))!;
  }

  async approve(companyId: string, assetId: string): Promise<CreativeAssetRow> {
    return this.update(companyId, assetId, { status: "approved", approved: true });
  }

  async archive(companyId: string, assetId: string): Promise<CreativeAssetRow> {
    return this.update(companyId, assetId, { status: "archived", approved: false });
  }

  async newVersion(
    companyId: string,
    assetId: string,
    input: { filePath?: string; bytes?: Buffer; filename?: string; contentType?: string; provenance?: JsonObject; license?: AssetLicenseInput; metadata?: JsonObject },
  ): Promise<{ asset: CreativeAssetRow; version: CreativeAssetVersionRow }> {
    const existing = await this.db.getAsset(assetId);
    if (!existing || existing.companyId !== companyId) {
      throw new CreativeError("asset_not_found", `Ativo não encontrado: ${assetId}`);
    }
    if (!input.bytes && !input.filePath) {
      throw new CreativeError("asset_file_required", "Informe filePath ou bytes para criar nova versão do ativo.");
    }
    let bytes: Buffer;
    let filename = sanitizeFilename(input.filename ?? existing.filename, "asset");
    let contentType = input.contentType || existing.contentType || mimeForExtension(filename);
    if (input.bytes) bytes = input.bytes;
    else {
      const sourcePath = await assertAllowedSourcePath(input.filePath!, allowedSourceRoots(this.layout, this.env), "asset version source");
      bytes = await readFile(sourcePath);
    }
    if (bytes.length === 0) throw new CreativeError("empty_asset", "Arquivo da nova versão está vazio.");
    if (bytes.length > MAX_ASSET_BYTES) throw new CreativeError("asset_too_large", "Ativo excede o limite de 512 MB.");
    const sha = sha256Hex(bytes);
    const dir = this.companyDir(existing.companyId, existing.clientId, existing.campaignId);
    await mkdir(dir, { recursive: true });
    const ext = path.extname(filename).slice(0, 12) || path.extname(existing.filename).slice(0, 12);
    const version = existing.version + 1;
    const storedPath = path.join(dir, `${slugFromFilename(filename)}-v${version}-${sha.slice(0, 12)}${ext}`);
    await writeFile(storedPath, bytes);
    const probed = await probeMedia(storedPath, contentType);
    const now = nowIso();
    const provenance = normalizeProvenance({ ...existing.provenance, ...(input.provenance ?? {}) });
    const license = normalizeLicense({ ...existing.license, ...(input.license ?? {}) });
    const patch: Partial<CreativeAssetRow> = {
      filename,
      contentType,
      byteSize: bytes.length,
      sha256: sha,
      filePath: storedPath,
      width: probed.width ?? existing.width,
      height: probed.height ?? existing.height,
      metadata: { ...existing.metadata, ...(probed.metadata ?? {}), ...(input.metadata ?? {}) },
      provenance,
      license,
      version,
      status: "draft",
      approved: false,
      updatedAt: now,
    };
    await this.db.updateAsset(assetId, patch);
    const versionRow: CreativeAssetVersionRow = {
      id: newId(),
      assetId,
      companyId,
      version,
      filePath: storedPath,
      sha256: sha,
      byteSize: bytes.length,
      provenance,
      license,
      createdAt: now,
    };
    await this.db.insertAssetVersion(versionRow);
    return { asset: (await this.db.getAsset(assetId))!, version: versionRow };
  }

  /**
   * Resolve a Studio source reference to bytes. Enforces company scoping for
   * library assets/artifacts and the allowed-roots policy for file paths.
   */
  async resolveSource(companyId: string, source: StudioSourceRef): Promise<{ bytes: Buffer; contentType?: string; sha256?: string } | null> {
    try {
      if (source.assetId) {
        const asset = await this.db.getAsset(source.assetId);
        if (!asset || asset.companyId !== companyId) {
          throw new CreativeError("asset_not_found", `Ativo ${source.assetId} não encontrado nesta empresa.`);
        }
        const bytes = await readFile(asset.filePath);
        return { bytes, contentType: asset.contentType, sha256: asset.sha256 };
      }
      if (source.artifactId) {
        const artifact = await this.db.getArtifact(source.artifactId);
        if (!artifact || artifact.companyId !== companyId) {
          throw new CreativeError("artifact_not_found", `Artefato ${source.artifactId} não encontrado nesta empresa.`);
        }
        const bytes = await readFile(artifact.filePath);
        return { bytes, contentType: artifact.contentType, sha256: artifact.sha256 };
      }
      if (source.attachmentId) {
        const content = await this.host.getAttachmentContent(source.attachmentId, companyId, { maxBytes: 200 * 1024 * 1024 });
        if (!content) throw new CreativeError("attachment_not_found", `Anexo ${source.attachmentId} não encontrado.`);
        return { bytes: Buffer.from(content.contentBase64, "base64"), contentType: content.contentType, sha256: content.sha256 };
      }
      if (source.filePath) {
        const resolved = await assertAllowedSourcePath(source.filePath, allowedSourceRoots(this.layout, this.env), "studio source file");
        const bytes = await readFile(resolved);
        return { bytes, contentType: mimeForExtension(resolved), sha256: sha256Hex(bytes) };
      }
      if (source.dataBase64) {
        const bytes = Buffer.from(source.dataBase64, "base64");
        return { bytes, sha256: sha256Hex(bytes) };
      }
      if (source.dataUrl) {
        const match = /^data:([^;]+);base64,(.*)$/s.exec(source.dataUrl);
        if (match) {
          const bytes = Buffer.from(match[2]!, "base64");
          return { bytes, contentType: match[1], sha256: sha256Hex(bytes) };
        }
      }
    } catch (err) {
      this.logger?.warn(`Falha ao resolver fonte de ativo: ${errorMessageOf(err)}`);
      if (err instanceof CreativeError) throw err;
      throw new CreativeError("asset_resolve_failed", `Não foi possível ler a fonte do ativo: ${errorMessageOf(err)}`);
    }
    return null;
  }
}
