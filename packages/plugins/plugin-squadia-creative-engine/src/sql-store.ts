import { DB_NAMESPACE } from "./constants.js";
import type {
  ArtifactRow,
  BrandKit,
  ComponentStateRow,
  CreativeDb,
  JobEventRow,
  JobPatch,
  JobRow,
  ProviderUsageRow,
  TemplateRow,
} from "./types.js";
import type { HostBridge } from "./types.js";
import { DB_NAMESPACE as _NS } from "./constants.js";

const T = {
  brands: `${DB_NAMESPACE}.creative_brand_kits`,
  templates: `${DB_NAMESPACE}.creative_templates`,
  jobs: `${DB_NAMESPACE}.creative_jobs`,
  jobEvents: `${DB_NAMESPACE}.creative_job_events`,
  artifacts: `${DB_NAMESPACE}.creative_artifacts`,
  components: `${DB_NAMESPACE}.creative_components`,
  usage: `${DB_NAMESPACE}.creative_provider_usage`,
};

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toISOString();
  }
  return new Date().toISOString();
}

function asIsoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : asIso(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function asJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function rowToBrand(row: Record<string, unknown>): BrandKit {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    name: String(row.name ?? "SquadIA"),
    language: String(row.language ?? "pt-BR"),
    palette: asJson(row.palette, {} as BrandKit["palette"]),
    fonts: asJson(row.fonts, {} as BrandKit["fonts"]),
    logos: asJson(row.logos, []),
    guidelines: row.guidelines === null || row.guidelines === undefined ? null : String(row.guidelines),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToTemplate(row: Record<string, unknown>): TemplateRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    slug: String(row.slug),
    name: String(row.name),
    kind: String(row.kind) as TemplateRow["kind"],
    description: row.description === null || row.description === undefined ? null : String(row.description),
    spec: asJson(row.spec, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToJob(row: Record<string, unknown>): JobRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    projectId: row.project_id === null || row.project_id === undefined ? null : String(row.project_id),
    runId: row.run_id === null || row.run_id === undefined ? null : String(row.run_id),
    agentId: row.agent_id === null || row.agent_id === undefined ? null : String(row.agent_id),
    toolName: String(row.tool_name),
    kind: String(row.kind),
    status: String(row.status) as JobRow["status"],
    progress: asNumber(row.progress),
    progressLabel: row.progress_label === null || row.progress_label === undefined ? null : String(row.progress_label),
    params: asJson(row.params, {}),
    result: row.result === null || row.result === undefined ? null : asJson(row.result, {}),
    error: row.error === null || row.error === undefined ? null : String(row.error),
    errorCode: row.error_code === null || row.error_code === undefined ? null : String(row.error_code),
    attempts: asNumber(row.attempts),
    maxAttempts: asNumber(row.max_attempts, 2),
    timeoutMs: asNumber(row.timeout_ms, 600000),
    cancelRequested: Boolean(row.cancel_requested),
    workDir: row.work_dir === null || row.work_dir === undefined ? null : String(row.work_dir),
    createdAt: asIso(row.created_at),
    startedAt: asIsoOrNull(row.started_at),
    finishedAt: asIsoOrNull(row.finished_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToEvent(row: Record<string, unknown>): JobEventRow {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    level: (String(row.level ?? "info") as JobEventRow["level"]),
    message: String(row.message ?? ""),
    data: row.data === null || row.data === undefined ? null : asJson(row.data, {}),
    createdAt: asIso(row.created_at),
  };
}

function rowToArtifact(row: Record<string, unknown>): ArtifactRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    issueId: row.issue_id === null || row.issue_id === undefined ? null : String(row.issue_id),
    jobId: row.job_id === null || row.job_id === undefined ? null : String(row.job_id),
    filename: String(row.filename),
    slug: String(row.slug),
    version: asNumber(row.version, 1),
    contentType: String(row.content_type),
    byteSize: asNumber(row.byte_size),
    sha256: String(row.sha256),
    filePath: String(row.file_path),
    attachmentId: row.attachment_id === null || row.attachment_id === undefined ? null : String(row.attachment_id),
    workProductId: row.work_product_id === null || row.work_product_id === undefined ? null : String(row.work_product_id),
    reviewState: String(row.review_state ?? "unreviewed") as ArtifactRow["reviewState"],
    metadata: asJson(row.metadata, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToComponent(row: Record<string, unknown>): ComponentStateRow {
  return {
    componentId: String(row.component_id),
    version: String(row.version),
    installPath: String(row.install_path),
    installSource: String(row.install_source),
    sha256: row.sha256 === null || row.sha256 === undefined ? null : String(row.sha256),
    license: String(row.license),
    status: String(row.status ?? "installed") as ComponentStateRow["status"],
    metadata: asJson(row.metadata, {}),
    installedAt: asIso(row.installed_at),
    updatedAt: asIso(row.updated_at),
  };
}

function rowToUsage(row: Record<string, unknown>): ProviderUsageRow {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    jobId: row.job_id === null || row.job_id === undefined ? null : String(row.job_id),
    providerId: String(row.provider_id),
    kind: String(row.kind),
    costCents: asNumber(row.cost_cents),
    status: String(row.status ?? "succeeded"),
    metadata: asJson(row.metadata, {}),
    createdAt: asIso(row.created_at),
  };
}

const JOB_COLUMNS = `id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at`;
const ARTIFACT_COLUMNS = `id, company_id, issue_id, job_id, filename, slug, version, content_type, byte_size, sha256, file_path, attachment_id, work_product_id, review_state, metadata, created_at, updated_at`;

export class SqlCreativeDb implements CreativeDb {
  private readonly host: HostBridge;

  constructor(host: HostBridge) {
    this.host = host;
  }

  async getBrandKit(companyId: string): Promise<BrandKit | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, name, language, palette, fonts, logos, guidelines, created_at, updated_at from ${T.brands} where company_id = $1 limit 1`,
      [companyId],
    );
    return rows[0] ? rowToBrand(rows[0]) : null;
  }

  async upsertBrandKit(brand: BrandKit): Promise<void> {
    await this.host.execute(
      `insert into ${T.brands} (id, company_id, name, language, palette, fonts, logos, guidelines, created_at, updated_at) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10) on conflict (company_id) do update set name = $3, language = $4, palette = $5::jsonb, fonts = $6::jsonb, logos = $7::jsonb, guidelines = $8, updated_at = $10`,
      [
        brand.id,
        brand.companyId,
        brand.name,
        brand.language,
        JSON.stringify(brand.palette),
        JSON.stringify(brand.fonts),
        JSON.stringify(brand.logos),
        brand.guidelines,
        brand.createdAt,
        brand.updatedAt,
      ],
    );
  }

  async listTemplates(companyId: string): Promise<TemplateRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, slug, name, kind, description, spec, created_at, updated_at from ${T.templates} where company_id = $1 order by slug asc`,
      [companyId],
    );
    return rows.map(rowToTemplate);
  }

  async upsertTemplate(template: TemplateRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.templates} (id, company_id, slug, name, kind, description, spec, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) on conflict (company_id, slug) do update set name = $4, kind = $5, description = $6, spec = $7::jsonb, updated_at = $9`,
      [
        template.id,
        template.companyId,
        template.slug,
        template.name,
        template.kind,
        template.description,
        JSON.stringify(template.spec),
        template.createdAt,
        template.updatedAt,
      ],
    );
  }

  async insertJob(job: JobRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.jobs} (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
      [
        job.id,
        job.companyId,
        job.issueId,
        job.projectId,
        job.runId,
        job.agentId,
        job.toolName,
        job.kind,
        job.status,
        job.progress,
        job.progressLabel,
        JSON.stringify(job.params),
        job.result === null ? null : JSON.stringify(job.result),
        job.error,
        job.errorCode,
        job.attempts,
        job.maxAttempts,
        job.timeoutMs,
        job.cancelRequested,
        job.workDir,
        job.createdAt,
        job.startedAt,
        job.finishedAt,
        job.updatedAt,
      ],
    );
  }

  async getJob(id: string): Promise<JobRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToJob(rows[0]) : null;
  }

  async listJobs(filter: {
    companyId?: string;
    issueId?: string;
    statuses?: JobRow["status"][];
    limit?: number;
  }): Promise<JobRow[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.companyId) {
      params.push(filter.companyId);
      where.push(`company_id = $${params.length}`);
    }
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const placeholders = filter.statuses.map((status) => {
        params.push(status);
        return `$${params.length}`;
      });
      where.push(`status in (${placeholders.join(", ")})`);
    }
    const limit = Math.max(1, Math.min(filter.limit ?? 50, 200));
    params.push(limit);
    const clause = where.length > 0 ? ` where ${where.join(" and ")}` : "";
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs}${clause} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToJob);
  }

  async updateJob(id: string, patch: JobPatch): Promise<boolean> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.status !== undefined) add("status", patch.status);
    if (patch.progress !== undefined) add("progress", patch.progress);
    if (patch.progressLabel !== undefined) add("progress_label", patch.progressLabel);
    if (patch.result !== undefined) add("result", patch.result === null ? null : JSON.stringify(patch.result), "::jsonb");
    if (patch.error !== undefined) add("error", patch.error);
    if (patch.errorCode !== undefined) add("error_code", patch.errorCode);
    if (patch.attempts !== undefined) add("attempts", patch.attempts);
    if (patch.cancelRequested !== undefined) add("cancel_requested", patch.cancelRequested);
    if (patch.workDir !== undefined) add("work_dir", patch.workDir);
    if (patch.startedAt !== undefined) add("started_at", patch.startedAt);
    if (patch.finishedAt !== undefined) add("finished_at", patch.finishedAt);
    if (patch.params !== undefined) add("params", JSON.stringify(patch.params), "::jsonb");
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return true;
    const result = await this.host.execute(
      `update ${T.jobs} set ${sets.join(", ")} where id = $1`,
      params,
    );
    return result.rowCount > 0;
  }

  async claimJob(id: string, startedAt: string, workDir: string | null): Promise<JobRow | null> {
    const result = await this.host.execute(
      `update ${T.jobs} set status = 'running', attempts = attempts + 1, started_at = $2, work_dir = $3, updated_at = $2, progress = 0, error = null, error_code = null where id = $1 and status = 'queued' and cancel_requested = false`,
      [id, startedAt, workDir],
    );
    if (result.rowCount <= 0) return null;
    return this.getJob(id);
  }

  async listRunningJobs(): Promise<JobRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${JOB_COLUMNS} from ${T.jobs} where status = 'running' order by created_at asc limit 200`,
    );
    return rows.map(rowToJob);
  }

  async addJobEvent(event: JobEventRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.jobEvents} (id, job_id, level, message, data, created_at) values ($1, $2, $3, $4, $5::jsonb, $6)`,
      [event.id, event.jobId, event.level, event.message, event.data === null ? null : JSON.stringify(event.data), event.createdAt],
    );
  }

  async listJobEvents(jobId: string, limit = 100): Promise<JobEventRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, job_id, level, message, data, created_at from ${T.jobEvents} where job_id = $1 order by created_at asc limit $2`,
      [jobId, Math.max(1, Math.min(limit, 500))],
    );
    return rows.map(rowToEvent);
  }

  async insertArtifact(artifact: ArtifactRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.artifacts} (id, company_id, issue_id, job_id, filename, slug, version, content_type, byte_size, sha256, file_path, attachment_id, work_product_id, review_state, metadata, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17)`,
      [
        artifact.id,
        artifact.companyId,
        artifact.issueId,
        artifact.jobId,
        artifact.filename,
        artifact.slug,
        artifact.version,
        artifact.contentType,
        artifact.byteSize,
        artifact.sha256,
        artifact.filePath,
        artifact.attachmentId,
        artifact.workProductId,
        artifact.reviewState,
        JSON.stringify(artifact.metadata),
        artifact.createdAt,
        artifact.updatedAt,
      ],
    );
  }

  async nextArtifactVersion(companyId: string, issueId: string | null, slug: string): Promise<number> {
    const rows = issueId
      ? await this.host.query<Record<string, unknown>>(
          `select coalesce(max(version), 0) as max_version from ${T.artifacts} where company_id = $1 and issue_id = $2 and slug = $3`,
          [companyId, issueId, slug],
        )
      : await this.host.query<Record<string, unknown>>(
          `select coalesce(max(version), 0) as max_version from ${T.artifacts} where company_id = $1 and issue_id is null and slug = $2`,
          [companyId, slug],
        );
    return asNumber(rows[0]?.max_version) + 1;
  }

  async getArtifact(id: string): Promise<ArtifactRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ARTIFACT_COLUMNS} from ${T.artifacts} where id = $1 limit 1`,
      [id],
    );
    return rows[0] ? rowToArtifact(rows[0]) : null;
  }

  async listArtifacts(filter: {
    companyId: string;
    issueId?: string | null;
    ids?: string[];
    limit?: number;
  }): Promise<ArtifactRow[]> {
    const params: unknown[] = [filter.companyId];
    const where = [`company_id = $1`];
    if (filter.issueId) {
      params.push(filter.issueId);
      where.push(`issue_id = $${params.length}`);
    }
    if (filter.ids && filter.ids.length > 0) {
      const placeholders = filter.ids.map((id) => {
        params.push(id);
        return `$${params.length}`;
      });
      where.push(`id in (${placeholders.join(", ")})`);
    }
    params.push(Math.max(1, Math.min(filter.limit ?? 50, 200)));
    const rows = await this.host.query<Record<string, unknown>>(
      `select ${ARTIFACT_COLUMNS} from ${T.artifacts} where ${where.join(" and ")} order by created_at desc limit $${params.length}`,
      params,
    );
    return rows.map(rowToArtifact);
  }

  async updateArtifact(id: string, patch: Partial<ArtifactRow>): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [id];
    const add = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (patch.reviewState !== undefined) add("review_state", patch.reviewState);
    if (patch.attachmentId !== undefined) add("attachment_id", patch.attachmentId);
    if (patch.workProductId !== undefined) add("work_product_id", patch.workProductId);
    if (patch.metadata !== undefined) add("metadata", JSON.stringify(patch.metadata), "::jsonb");
    if (patch.updatedAt !== undefined) add("updated_at", patch.updatedAt);
    if (sets.length === 0) return;
    await this.host.execute(`update ${T.artifacts} set ${sets.join(", ")} where id = $1`, params);
  }

  async getComponent(componentId: string): Promise<ComponentStateRow | null> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at from ${T.components} where component_id = $1 limit 1`,
      [componentId],
    );
    return rows[0] ? rowToComponent(rows[0]) : null;
  }

  async listComponents(): Promise<ComponentStateRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at from ${T.components} order by component_id asc`,
    );
    return rows.map(rowToComponent);
  }

  async upsertComponent(row: ComponentStateRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.components} (component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) on conflict (component_id) do update set version = $2, install_path = $3, install_source = $4, sha256 = $5, license = $6, status = $7, metadata = $8::jsonb, installed_at = $9, updated_at = $10`,
      [
        row.componentId,
        row.version,
        row.installPath,
        row.installSource,
        row.sha256,
        row.license,
        row.status,
        JSON.stringify(row.metadata),
        row.installedAt,
        row.updatedAt,
      ],
    );
  }

  async recordProviderUsage(row: ProviderUsageRow): Promise<void> {
    await this.host.execute(
      `insert into ${T.usage} (id, company_id, job_id, provider_id, kind, cost_cents, status, metadata, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        row.id,
        row.companyId,
        row.jobId,
        row.providerId,
        row.kind,
        row.costCents,
        row.status,
        JSON.stringify(row.metadata),
        row.createdAt,
      ],
    );
  }

  async listProviderUsage(jobId: string): Promise<ProviderUsageRow[]> {
    const rows = await this.host.query<Record<string, unknown>>(
      `select id, company_id, job_id, provider_id, kind, cost_cents, status, metadata, created_at from ${T.usage} where job_id = $1 order by created_at asc limit 100`,
      [jobId],
    );
    return rows.map(rowToUsage);
  }
}

// Keep a reference so a future rename of DB_NAMESPACE fails at type-check.
export const CREATIVE_DATABASE_NAMESPACE: string = _NS;
