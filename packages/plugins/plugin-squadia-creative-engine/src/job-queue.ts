import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_JOB_TIMEOUT_MS,
  MAX_JOB_TIMEOUT_MS,
  TERMINAL_JOB_STATUSES,
  type JobStatus,
} from "./constants.js";
import { CreativeError, errorCodeOf, errorMessageOf } from "./errors.js";
import { newId, nowIso, type DataLayout } from "./paths.js";
import type { CreativeDb, HostLogger, JobPatch, JobRow, JsonObject } from "./types.js";

export interface JobExecutionContext {
  job: JobRow;
  signal: AbortSignal;
  workDir: string;
  report(progress: number, label?: string): Promise<void>;
  log(level: "info" | "warn" | "error", message: string, data?: JsonObject): Promise<void>;
}

export type JobExecutor = (job: JobRow, ctx: JobExecutionContext) => Promise<JsonObject>;

export interface EnqueueJobInput {
  companyId: string;
  issueId?: string | null;
  projectId?: string | null;
  runId?: string | null;
  agentId?: string | null;
  toolName: string;
  kind: string;
  params: JsonObject;
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface JobQueueOptions {
  db: CreativeDb;
  layout: DataLayout;
  executors: Map<string, JobExecutor>;
  concurrency?: number;
  logger?: HostLogger;
  pollIntervalMs?: number;
}

interface ActiveJob {
  controller: AbortController;
  timedOut: boolean;
  canceledByUser: boolean;
  timer: NodeJS.Timeout;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class JobQueue {
  private readonly db: CreativeDb;
  private readonly layout: DataLayout;
  private readonly executors: Map<string, JobExecutor>;
  private readonly concurrency: number;
  private readonly logger?: HostLogger;
  private readonly pollIntervalMs: number;
  private readonly active = new Map<string, ActiveJob>();
  private disposed = false;
  private pumpScheduled = false;

  constructor(options: JobQueueOptions) {
    this.db = options.db;
    this.layout = options.layout;
    this.executors = options.executors;
    const requestedConcurrency = Number(options.concurrency ?? 2);
    this.concurrency = Number.isFinite(requestedConcurrency)
      ? Math.max(1, Math.min(Math.floor(requestedConcurrency), 8))
      : 2;
    this.logger = options.logger;
    this.pollIntervalMs = options.pollIntervalMs ?? 150;
  }

  get activeCount(): number {
    return this.active.size;
  }

  dispose(): void {
    this.disposed = true;
    for (const active of this.active.values()) {
      clearTimeout(active.timer);
      active.controller.abort();
    }
  }

  private async addEvent(
    jobId: string,
    level: "info" | "warn" | "error",
    message: string,
    data: JsonObject | null = null,
  ): Promise<void> {
    try {
      await this.db.addJobEvent({
        id: newId(),
        jobId,
        level,
        message: message.slice(0, 2000),
        data,
        createdAt: nowIso(),
      });
    } catch (err) {
      this.logger?.warn(`Falha ao registrar evento do job ${jobId}: ${errorMessageOf(err)}`);
    }
  }

  async recoverInterrupted(): Promise<{ requeued: number; failed: number; canceled: number }> {
    let requeued = 0;
    let failed = 0;
    let canceled = 0;
    const running = await this.db.listRunningJobs();
    for (const job of running) {
      if (this.active.has(job.id)) continue;
      const now = nowIso();
      if (job.cancelRequested) {
        await this.db.updateJob(job.id, {
          status: "canceled",
          finishedAt: now,
          updatedAt: now,
          errorCode: "job_canceled",
          error: "Cancelado pelo usuário",
        });
        await this.addEvent(job.id, "info", "Job cancelado durante recuperação de reinício");
        canceled += 1;
        continue;
      }
      if (job.attempts < job.maxAttempts) {
        await this.db.updateJob(job.id, {
          status: "queued",
          progress: 0,
          progressLabel: "Reenfileirado após reinício",
          startedAt: null,
          workDir: null,
          error: null,
          errorCode: null,
          updatedAt: now,
        });
        await this.addEvent(job.id, "warn", "Job interrompido por reinício do worker; reenfileirado", {
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
        });
        requeued += 1;
      } else {
        await this.db.updateJob(job.id, {
          status: "failed",
          finishedAt: now,
          updatedAt: now,
          error: "Interrompido por reinício do worker após esgotar tentativas",
          errorCode: "interrupted_by_restart",
        });
        await this.addEvent(job.id, "error", "Job falhou: interrompido por reinício após esgotar tentativas");
        failed += 1;
      }
    }
    // Queued jobs whose cancellation was requested while no worker was running.
    const queued = await this.db.listJobs({ statuses: ["queued"], limit: 200 });
    for (const job of queued) {
      if (!job.cancelRequested) continue;
      const now = nowIso();
      await this.db.updateJob(job.id, {
        status: "canceled",
        finishedAt: now,
        updatedAt: now,
        errorCode: "job_canceled",
        error: "Cancelado pelo usuário",
      });
      canceled += 1;
    }
    return { requeued, failed, canceled };
  }

  async enqueue(input: EnqueueJobInput): Promise<JobRow> {
    if (!this.executors.has(input.kind)) {
      throw new CreativeError("unknown_job_kind", `Tipo de job desconhecido: ${input.kind}`);
    }
    const now = nowIso();
    const timeoutMs = Math.max(1000, Math.min(input.timeoutMs ?? DEFAULT_JOB_TIMEOUT_MS, MAX_JOB_TIMEOUT_MS));
    const job: JobRow = {
      id: newId(),
      companyId: input.companyId,
      issueId: input.issueId ?? null,
      projectId: input.projectId ?? null,
      runId: input.runId ?? null,
      agentId: input.agentId ?? null,
      toolName: input.toolName,
      kind: input.kind,
      status: "queued",
      progress: 0,
      progressLabel: "Na fila",
      params: input.params,
      result: null,
      error: null,
      errorCode: null,
      attempts: 0,
      maxAttempts: Math.max(1, Math.min(input.maxAttempts ?? 2, 5)),
      timeoutMs,
      cancelRequested: false,
      workDir: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };
    await this.db.insertJob(job);
    await this.addEvent(job.id, "info", "Job enfileirado", { kind: job.kind });
    this.kick();
    return job;
  }

  async get(jobId: string): Promise<JobRow | null> {
    return this.db.getJob(jobId);
  }

  async wait(jobId: string, timeoutMs: number): Promise<JobRow> {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    this.kick();
    let job = await this.db.getJob(jobId);
    if (!job) throw new CreativeError("job_not_found", `Job não encontrado: ${jobId}`);
    while (!TERMINAL_JOB_STATUSES.has(job.status) && Date.now() < deadline) {
      await sleep(Math.min(this.pollIntervalMs, Math.max(20, deadline - Date.now())));
      const next = await this.db.getJob(jobId);
      if (!next) break;
      job = next;
      if (!TERMINAL_JOB_STATUSES.has(job.status)) this.kick();
    }
    return job;
  }

  async cancel(jobId: string): Promise<JobRow | null> {
    const job = await this.db.getJob(jobId);
    if (!job) return null;
    if (TERMINAL_JOB_STATUSES.has(job.status)) return job;
    const now = nowIso();
    if (job.status === "queued" && !this.active.has(jobId)) {
      await this.db.updateJob(jobId, {
        cancelRequested: true,
        status: "canceled",
        finishedAt: now,
        updatedAt: now,
        errorCode: "job_canceled",
        error: "Cancelado pelo usuário",
      });
      await this.addEvent(jobId, "info", "Job cancelado antes de iniciar");
      return this.db.getJob(jobId);
    }
    const active = this.active.get(jobId);
    if (active) {
      active.canceledByUser = true;
      active.controller.abort();
      await this.db.updateJob(jobId, { cancelRequested: true, updatedAt: now });
      await this.addEvent(jobId, "info", "Cancelamento solicitado");
      return this.db.getJob(jobId);
    }
    await this.db.updateJob(jobId, {
      cancelRequested: true,
      status: "canceled",
      finishedAt: now,
      updatedAt: now,
      errorCode: "job_canceled",
      error: "Cancelado pelo usuário",
    });
    await this.addEvent(jobId, "info", "Job cancelado (sem execução ativa neste worker)");
    return this.db.getJob(jobId);
  }

  /** Request processing of queued jobs without blocking. */
  kick(): void {
    if (this.disposed || this.pumpScheduled) return;
    this.pumpScheduled = true;
    setImmediate(() => {
      this.pumpScheduled = false;
      void this.pump().catch((err) => {
        this.logger?.warn(`Falha no processador de jobs: ${errorMessageOf(err)}`);
      });
    });
  }

  private async pump(): Promise<void> {
    if (this.disposed) return;
    while (!this.disposed && this.active.size < this.concurrency) {
      const queued = await this.db.listJobs({ statuses: ["queued"], limit: 25 });
      const next = queued
        .filter((job) => !this.active.has(job.id) && !job.cancelRequested)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) break;
      if (!this.executors.has(next.kind)) {
        const now = nowIso();
        await this.db.updateJob(next.id, {
          status: "failed",
          finishedAt: now,
          updatedAt: now,
          error: `Executor não registrado para o tipo ${next.kind}`,
          errorCode: "executor_missing",
        });
        continue;
      }
      const workDir = path.join(this.layout.jobs, next.id, "work");
      await mkdir(path.join(workDir, ".tmp"), { recursive: true });
      await mkdir(path.join(workDir, ".cache"), { recursive: true });
      await mkdir(path.join(workDir, ".config"), { recursive: true });
      const startedAt = nowIso();
      const claimed = await this.db.claimJob(next.id, startedAt, workDir);
      if (!claimed) continue;
      this.startJob(claimed, workDir);
    }
  }

  private startJob(job: JobRow, workDir: string): void {
    const controller = new AbortController();
    const active: ActiveJob = { controller, timedOut: false, canceledByUser: false, timer: setTimeout(() => undefined, 0) };
    clearTimeout(active.timer);
    active.timer = setTimeout(() => {
      active.timedOut = true;
      controller.abort(new CreativeError("job_timeout", `Job excedeu o tempo limite de ${job.timeoutMs} ms`));
    }, job.timeoutMs);
    active.timer.unref?.();
    this.active.set(job.id, active);
    void this.executeJob(job, workDir, active).finally(() => {
      clearTimeout(active.timer);
      this.active.delete(job.id);
      this.kick();
    });
  }

  private async executeJob(job: JobRow, workDir: string, active: ActiveJob): Promise<void> {
    const executor = this.executors.get(job.kind)!;
    try {
      const report = async (progress: number, label?: string) => {
        const clamped = Math.max(0, Math.min(100, Math.round(progress * 10) / 10));
        const patch: JobPatch = { progress: clamped, updatedAt: nowIso() };
        if (label !== undefined) patch.progressLabel = label.slice(0, 200);
        await this.db.updateJob(job.id, patch).catch(() => undefined);
      };
      await report(1, "Iniciando");
      const result = await executor(job, {
        job,
        signal: active.controller.signal,
        workDir,
        report,
        log: (level, message, data) => this.addEvent(job.id, level, message, data ?? null),
      });
      if (active.canceledByUser || active.controller.signal.aborted && !active.timedOut) {
        await this.finish(job.id, "canceled", {
          error: "Cancelado pelo usuário",
          errorCode: "job_canceled",
        });
        return;
      }
      if (active.timedOut) {
        await this.finish(job.id, "timed_out", {
          error: `Tempo limite excedido (${job.timeoutMs} ms)`,
          errorCode: "job_timeout",
        });
        return;
      }
      await this.db.updateJob(job.id, { progress: 100, updatedAt: nowIso() });
      await this.finish(job.id, "succeeded", { result });
      await this.addEvent(job.id, "info", "Job concluído");
    } catch (err) {
      const current = await this.db.getJob(job.id);
      const canceled = active.canceledByUser || current?.cancelRequested === true ||
        (err instanceof CreativeError && err.code === "job_canceled");
      if (canceled) {
        await this.finish(job.id, "canceled", {
          error: "Cancelado pelo usuário",
          errorCode: "job_canceled",
        });
        await this.addEvent(job.id, "info", "Job cancelado");
        return;
      }
      if (active.timedOut || (err instanceof CreativeError && err.code === "job_timeout")) {
        await this.finish(job.id, "timed_out", {
          error: `Tempo limite excedido (${job.timeoutMs} ms)`,
          errorCode: "job_timeout",
        });
        await this.addEvent(job.id, "error", "Job excedeu o tempo limite");
        return;
      }
      const code = errorCodeOf(err);
      const message = errorMessageOf(err);
      await this.finish(job.id, "failed", { error: message.slice(0, 4000), errorCode: code });
      await this.addEvent(job.id, "error", `Job falhou: ${message}`, { code });
      this.logger?.warn(`Job ${job.id} (${job.kind}) falhou: ${message}`);
    }
  }

  private async finish(
    jobId: string,
    status: JobStatus,
    fields: { result?: JsonObject; error?: string; errorCode?: string },
  ): Promise<void> {
    const now = nowIso();
    const patch: JobPatch = {
      status,
      finishedAt: now,
      updatedAt: now,
    };
    if (fields.result !== undefined) {
      patch.result = fields.result;
      patch.progress = 100;
      patch.progressLabel = "Concluído";
    }
    if (fields.error !== undefined) patch.error = fields.error;
    if (fields.errorCode !== undefined) patch.errorCode = fields.errorCode;
    await this.db.updateJob(jobId, patch);
  }

  /** Wait until no local job is active and no queued job remains (tests/tools). */
  async drain(timeoutMs = 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    this.kick();
    while (Date.now() < deadline) {
      const queued = await this.db.listJobs({ statuses: ["queued"], limit: 5 });
      if (this.active.size === 0 && queued.length === 0) return;
      this.kick();
      await sleep(Math.min(50, Math.max(10, deadline - Date.now())));
    }
    throw new CreativeError("queue_drain_timeout", "Tempo esgotado aguardando a fila esvaziar");
  }
}
