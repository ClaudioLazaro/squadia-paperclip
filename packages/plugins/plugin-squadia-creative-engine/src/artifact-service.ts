import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { CreativeError, errorMessageOf } from "./errors.js";
import {
  mimeForExtension,
  newId,
  nowIso,
  sanitizeFilename,
  sha256Hex,
  slugFromFilename,
  type DataLayout,
} from "./paths.js";
import type { ArtifactRow, CreativeDb, HostBridge, HostLogger, JsonObject } from "./types.js";

export interface ArtifactContext {
  companyId: string;
  issueId?: string | null;
  jobId?: string | null;
  runId?: string | null;
  agentId?: string | null;
}

export interface SaveArtifactInput {
  sourcePath: string;
  filename: string;
  contentType?: string;
  context: ArtifactContext;
  slug?: string;
  attach?: boolean;
  reviewState?: ArtifactRow["reviewState"];
  metadata?: JsonObject;
}

export interface ArtifactWithDelivery extends ArtifactRow {
  delivery: {
    attached: boolean;
    attachmentStatus: "attached" | "failed" | "skipped_no_issue" | "skipped_attachment_only";
    attachmentError: string | null;
  };
}

export class ArtifactService {
  private readonly db: CreativeDb;
  private readonly host: HostBridge;
  private readonly layout: DataLayout;
  private readonly logger?: HostLogger;

  constructor(options: { db: CreativeDb; host: HostBridge; layout: DataLayout; logger?: HostLogger }) {
    this.db = options.db;
    this.host = options.host;
    this.layout = options.layout;
    this.logger = options.logger;
  }

  async registerFile(input: SaveArtifactInput): Promise<ArtifactWithDelivery> {
    const sourceInfo = await stat(input.sourcePath).catch(() => null);
    if (!sourceInfo || !sourceInfo.isFile()) {
      throw new CreativeError("file_not_found", `Arquivo de artefato não encontrado: ${input.sourcePath}`);
    }
    if (sourceInfo.size <= 0) {
      throw new CreativeError("empty_artifact", "Arquivo de artefato está vazio");
    }
    const filename = sanitizeFilename(input.filename, "artifact");
    const contentType = input.contentType || mimeForExtension(filename);
    const bytes = await readFile(input.sourcePath);
    const sha256 = sha256Hex(bytes);
    const slug = input.slug ? slugFromFilename(input.slug) : slugFromFilename(filename);
    const version = await this.db.nextArtifactVersion(input.context.companyId, input.context.issueId ?? null, slug);
    const companyDir = path.join(this.layout.artifacts, input.context.companyId.replace(/[^\w-]/g, "_"));
    await mkdir(companyDir, { recursive: true });
    const ext = path.extname(filename);
    const storedName = `${slug}-v${version}-${sha256.slice(0, 10)}${ext || ""}`;
    const storedPath = path.join(companyDir, storedName);
    await copyFile(input.sourcePath, storedPath);

    const now = nowIso();
    const artifact: ArtifactRow = {
      id: newId(),
      companyId: input.context.companyId,
      issueId: input.context.issueId ?? null,
      jobId: input.context.jobId ?? null,
      filename,
      slug,
      version,
      contentType,
      byteSize: bytes.length,
      sha256,
      filePath: storedPath,
      attachmentId: null,
      workProductId: null,
      reviewState: input.reviewState ?? "unreviewed",
      metadata: {
        ...(input.metadata ?? {}),
        runId: input.context.runId ?? null,
        agentId: input.context.agentId ?? null,
        originalSourcePath: input.sourcePath,
      },
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insertArtifact(artifact);

    let attachmentStatus: ArtifactWithDelivery["delivery"]["attachmentStatus"] = "skipped_attachment_only";
    let attachmentError: string | null = null;
    let attached = false;
    const issueId = input.context.issueId ?? null;
    const shouldAttach = input.attach !== false;
    if (!shouldAttach) {
      attachmentStatus = "skipped_attachment_only";
    } else if (!issueId) {
      attachmentStatus = "skipped_no_issue";
    } else {
      try {
        const uploaded = await this.host.uploadAttachment({
          companyId: input.context.companyId,
          issueId,
          originalFilename: filename,
          contentType,
          filePath: storedPath,
          createdByAgentId: input.context.agentId ?? null,
          createdByRunId: input.context.runId ?? null,
        });
        artifact.attachmentId = uploaded.attachmentId;
        artifact.workProductId = uploaded.artifactWorkProductId;
        artifact.updatedAt = nowIso();
        await this.db.updateArtifact(artifact.id, {
          attachmentId: artifact.attachmentId,
          workProductId: artifact.workProductId,
          updatedAt: artifact.updatedAt,
        });
        attachmentStatus = "attached";
        attached = true;
      } catch (err) {
        attachmentError = errorMessageOf(err);
        attachmentStatus = "failed";
        this.logger?.warn(`Falha ao anexar artefato ${filename} à issue ${issueId}: ${attachmentError}`);
        artifact.metadata = {
          ...artifact.metadata,
          attachmentError,
          attachmentAttemptedAt: nowIso(),
        };
        await this.db.updateArtifact(artifact.id, {
          metadata: artifact.metadata,
          updatedAt: nowIso(),
        });
      }
    }
    return {
      ...artifact,
      delivery: { attached, attachmentStatus, attachmentError },
    };
  }

  async setReviewState(artifactIds: string[], state: ArtifactRow["reviewState"]): Promise<ArtifactRow[]> {
    const updated: ArtifactRow[] = [];
    for (const id of artifactIds) {
      const row = await this.db.getArtifact(id);
      if (!row) continue;
      await this.db.updateArtifact(id, { reviewState: state, updatedAt: nowIso() });
      updated.push({ ...row, reviewState: state });
    }
    return updated;
  }
}
