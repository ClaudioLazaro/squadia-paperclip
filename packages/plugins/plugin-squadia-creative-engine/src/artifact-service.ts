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
  private readonly delivering = new Set<string>();

  constructor(options: { db: CreativeDb; host: HostBridge; layout: DataLayout; logger?: HostLogger }) {
    this.db = options.db;
    this.host = options.host;
    this.layout = options.layout;
    this.logger = options.logger;
  }

  /**
   * Studio creations have no issue of their own; publish them to a per-company
   * "Estúdio Criativo — Artefatos" issue so the host Artifacts projection shows
   * every creative artifact alongside task deliverables.
   */
  private async resolveDeliveryIssue(context: ArtifactContext): Promise<{ issueId: string | null; hub: boolean }> {
    if (context.issueId) return { issueId: context.issueId, hub: false };
    if (context.runId && this.host.resolveIssueForRun) {
      try {
        const runIssueId = await this.host.resolveIssueForRun(context.runId, context.companyId);
        if (runIssueId) return { issueId: runIssueId, hub: false };
      } catch {
        // Fall through to the Studio hub issue.
      }
    }
    if (!this.host.ensureCompanyArtifactsIssue) return { issueId: null, hub: false };
    try {
      const issueId = await this.host.ensureCompanyArtifactsIssue(context.companyId);
      return { issueId, hub: true };
    } catch (err) {
      this.logger?.warn(`Falha ao resolver a issue de artefatos do Estúdio Criativo: ${errorMessageOf(err)}`);
      return { issueId: null, hub: false };
    }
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
    const deliveryTarget = await this.resolveDeliveryIssue(input.context);
    const deliveryIssueId = deliveryTarget.issueId;
    const version = await this.db.nextArtifactVersion(input.context.companyId, deliveryIssueId, slug);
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
      issueId: deliveryIssueId,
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
        ...(deliveryTarget.hub ? { studioArtifactsHub: true, studioArtifactsHubIssueId: deliveryIssueId } : {}),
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
    const issueId = deliveryIssueId;
    const shouldAttach = input.attach !== false;
    if (!shouldAttach) {
      attachmentStatus = "skipped_attachment_only";
    } else if (!issueId) {
      attachmentStatus = "skipped_no_issue";
    } else {
      this.delivering.add(artifact.id);
      try {
        const upload = async (withRunAttribution: boolean) => this.host.uploadAttachment({
          companyId: input.context.companyId,
          issueId,
          originalFilename: filename,
          contentType,
          filePath: storedPath,
          createdByAgentId: withRunAttribution ? (input.context.agentId ?? null) : null,
          createdByRunId: withRunAttribution ? (input.context.runId ?? null) : null,
        });
        let uploaded: Awaited<ReturnType<typeof upload>>;
        try {
          uploaded = await upload(true);
        } catch (err) {
          // The Studio hub issue may differ from a run's issue; retry as a plain
          // attachment so the creation still reaches Artifacts.
          if (!deliveryTarget.hub || (!input.context.agentId && !input.context.runId)) throw err;
          uploaded = await upload(false);
        }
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
      } finally {
        this.delivering.delete(artifact.id);
      }
    }
    return {
      ...artifact,
      delivery: { attached, attachmentStatus, attachmentError },
    };
  }

  /**
   * Publish already-registered Studio artifacts that have no host attachment
   * yet. Safe and idempotent: rows with attachmentId/workProductId are skipped.
   */
  async backfillArtifactDeliveries(companyId: string, limit = 500): Promise<{ published: number; failed: number; skipped: number }> {
    const summary = { published: 0, failed: 0, skipped: 0 };
    if (!this.host.ensureCompanyArtifactsIssue) return summary;
    let rows: ArtifactRow[] = [];
    try {
      rows = await this.db.listArtifacts({ companyId, missingDelivery: true, limit });
    } catch (err) {
      this.logger?.warn(`Falha ao listar artefatos sem entrega: ${errorMessageOf(err)}`);
      return summary;
    }
    if (rows.length === 0) return summary;
    let hubIssueId: string;
    try {
      hubIssueId = await this.host.ensureCompanyArtifactsIssue(companyId);
    } catch (err) {
      this.logger?.warn(`Falha ao preparar issue de artefatos do Estúdio: ${errorMessageOf(err)}`);
      summary.skipped = rows.length;
      return summary;
    }
    for (const artifact of rows) {
      if (artifact.attachmentId || artifact.workProductId || this.delivering.has(artifact.id)) {
        summary.skipped += 1;
        continue;
      }
      const info = await stat(artifact.filePath).catch(() => null);
      if (!info || !info.isFile() || info.size <= 0) {
        summary.skipped += 1;
        continue;
      }
      const issueId = artifact.issueId ?? hubIssueId;
      this.delivering.add(artifact.id);
      try {
        const uploaded = await this.host.uploadAttachment({
          companyId,
          issueId,
          originalFilename: artifact.filename,
          contentType: artifact.contentType || mimeForExtension(artifact.filename),
          filePath: artifact.filePath,
          createdByAgentId: null,
          createdByRunId: null,
        });
        const updatedAt = nowIso();
        await this.db.updateArtifact(artifact.id, {
          issueId,
          attachmentId: uploaded.attachmentId,
          workProductId: uploaded.artifactWorkProductId,
          updatedAt,
          metadata: {
            ...artifact.metadata,
            studioArtifactsHub: !artifact.issueId,
            studioArtifactsHubIssueId: issueId,
            publishedToCompanyArtifactsAt: updatedAt,
          },
        });
        summary.published += 1;
      } catch (err) {
        summary.failed += 1;
        this.logger?.warn(`Falha ao publicar artefato ${artifact.filename} (${artifact.id}) em Artefatos: ${errorMessageOf(err)}`);
      } finally {
        this.delivering.delete(artifact.id);
      }
    }
    return summary;
  }

  async backfillAllCompaniesArtifacts(): Promise<{ companies: number; published: number; failed: number; skipped: number }> {
    const totals = { companies: 0, published: 0, failed: 0, skipped: 0 };
    if (!this.host.ensureCompanyArtifactsIssue) return totals;
    let companies: Array<{ id?: unknown }> = [];
    try {
      companies = await this.host.query<{ id?: unknown }>("select id from public.companies limit 100");
    } catch (err) {
      this.logger?.warn(`Falha ao listar empresas para backfill de artefatos: ${errorMessageOf(err)}`);
      return totals;
    }
    for (const company of companies) {
      const companyId = String(company.id ?? "").trim();
      if (!companyId) continue;
      totals.companies += 1;
      const summary = await this.backfillArtifactDeliveries(companyId);
      totals.published += summary.published;
      totals.failed += summary.failed;
      totals.skipped += summary.skipped;
    }
    return totals;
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
