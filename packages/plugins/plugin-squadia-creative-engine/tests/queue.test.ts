import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CreativeError } from "../src/errors.js";
import { JobQueue, type JobExecutor } from "../src/job-queue.js";
import { layoutFor } from "../src/paths.js";
import type { JobRow } from "../src/types.js";
import { MemoryCreativeDb, COMPANY_ID } from "./helpers.js";

async function makeQueue(options: {
  db?: MemoryCreativeDb;
  executors: Record<string, JobExecutor>;
  concurrency?: number;
}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "creative-queue-"));
  const db = options.db ?? new MemoryCreativeDb();
  const queue = new JobQueue({
    db,
    layout: layoutFor(dir),
    executors: new Map(Object.entries(options.executors)),
    concurrency: options.concurrency ?? 2,
    pollIntervalMs: 25,
  });
  return {
    dir,
    db,
    queue,
    cleanup: async () => {
      queue.dispose();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("persistent job queue", () => {
  it("falls back to concurrency 2 when given NaN/undefined", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "creative-queue-nan-"));
    const db = new MemoryCreativeDb();
    const queue = new JobQueue({
      db,
      layout: layoutFor(dir),
      executors: new Map([["work", async () => ({ ok: true })]]),
      concurrency: Number(undefined) as unknown as number,
      pollIntervalMs: 25,
    });
    try {
      const job = await queue.enqueue({ companyId: COMPANY_ID, toolName: "work", kind: "work", params: {} });
      const finished = await queue.wait(job.id, 5000);
      expect(finished.status).toBe("succeeded");
    } finally {
      queue.dispose();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("runs a job, tracks progress and persists result events", async () => {
    const { queue, db, cleanup } = await makeQueue({
      executors: {
        demo: async (_job, ctx) => {
          await ctx.report(40, "meio");
          await ctx.log("info", "etapa intermediária", { step: 1 });
          return { value: 42 };
        },
      },
    });
    try {
      const job = await queue.enqueue({
        companyId: COMPANY_ID,
        toolName: "demo_tool",
        kind: "demo",
        params: { a: 1 },
      });
      const finished = await queue.wait(job.id, 5000);
      expect(finished.status).toBe("succeeded");
      expect(finished.result).toEqual({ value: 42 });
      expect(finished.progress).toBe(100);
      const events = await db.listJobEvents(job.id);
      expect(events.some((e) => e.message.includes("etapa intermediária"))).toBe(true);
      expect(events.some((e) => e.message === "Job concluído")).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("marks executor errors as failed with code and message", async () => {
    const { queue, cleanup } = await makeQueue({
      executors: {
        bad: async () => {
          throw new CreativeError("authorization_required", "precisa autorização", { componentId: "piper" });
        },
      },
    });
    try {
      const job = await queue.enqueue({ companyId: COMPANY_ID, toolName: "bad", kind: "bad", params: {} });
      const finished = await queue.wait(job.id, 5000);
      expect(finished.status).toBe("failed");
      expect(finished.errorCode).toBe("authorization_required");
      expect(finished.error).toContain("autorização");
    } finally {
      await cleanup();
    }
  });

  it("enforces timeouts and aborts the job signal", async () => {
    let aborted = false;
    const { queue, cleanup } = await makeQueue({
      executors: {
        slow: async (_job, ctx) => {
          ctx.signal.addEventListener("abort", () => {
            aborted = true;
          });
          await sleep(2500);
          return { ok: true };
        },
      },
    });
    try {
      const job = await queue.enqueue({ companyId: COMPANY_ID, toolName: "slow", kind: "slow", params: {}, timeoutMs: 1000 });
      const finished = await queue.wait(job.id, 6000);
      expect(finished.status).toBe("timed_out");
      expect(finished.errorCode).toBe("job_timeout");
      expect(aborted).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("cancels running and queued jobs", async () => {
    const { queue, db, cleanup } = await makeQueue({
      concurrency: 1,
      executors: {
        blocker: async (_job, ctx) => {
          await new Promise<void>((resolve) => {
            if (ctx.signal.aborted) resolve();
            ctx.signal.addEventListener("abort", () => resolve(), { once: true });
          });
          throw new CreativeError("job_canceled", "Cancelado pelo usuário");
        },
        never: async () => ({ ok: true }),
      },
    });
    try {
      const first = await queue.enqueue({ companyId: COMPANY_ID, toolName: "blocker", kind: "blocker", params: {} });
      for (let i = 0; i < 50; i += 1) {
        const row = await db.getJob(first.id);
        if (row?.status === "running") break;
        await sleep(20);
      }
      const queued = await queue.enqueue({ companyId: COMPANY_ID, toolName: "never", kind: "never", params: {} });
      const canceledQueued = await queue.cancel(queued.id);
      expect(canceledQueued?.status).toBe("canceled");
      const canceledFirst = await queue.cancel(first.id);
      expect(canceledFirst?.cancelRequested).toBe(true);
      const finished = await queue.wait(first.id, 5000);
      expect(finished.status).toBe("canceled");
    } finally {
      await cleanup();
    }
  });

  it("respects the concurrency limit", async () => {
    let active = 0;
    let maxActive = 0;
    const { queue, cleanup } = await makeQueue({
      concurrency: 1,
      executors: {
        work: async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await sleep(80);
          active -= 1;
          return { ok: true };
        },
      },
    });
    try {
      const jobs = await Promise.all([0, 1, 2].map(() => queue.enqueue({ companyId: COMPANY_ID, toolName: "work", kind: "work", params: {} })));
      await queue.drain(8000);
      for (const job of jobs) {
        expect((await queue.get(job.id))?.status).toBe("succeeded");
      }
      expect(maxActive).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it("recovers interrupted running jobs after a restart", async () => {
    const db = new MemoryCreativeDb();
    const now = new Date().toISOString();
    const base: JobRow = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      companyId: COMPANY_ID,
      issueId: null,
      projectId: null,
      runId: null,
      agentId: null,
      toolName: "work",
      kind: "work",
      status: "running",
      progress: 55,
      progressLabel: "quase",
      params: {},
      result: null,
      error: null,
      errorCode: null,
      attempts: 1,
      maxAttempts: 2,
      timeoutMs: 60_000,
      cancelRequested: false,
      workDir: "/tmp/old",
      createdAt: now,
      startedAt: now,
      finishedAt: null,
      updatedAt: now,
    };
    await db.insertJob(base);
    const exhausted: JobRow = {
      ...base,
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      attempts: 2,
      maxAttempts: 2,
    };
    await db.insertJob(exhausted);
    const canceled: JobRow = {
      ...base,
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      status: "queued",
      cancelRequested: true,
    };
    await db.insertJob(canceled);
    const { queue, cleanup } = await makeQueue({
      db,
      executors: { work: async () => ({ recovered: true }) },
    });
    try {
      const result = await queue.recoverInterrupted();
      expect(result.requeued).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.canceled).toBe(1);
      expect((await db.getJob(base.id))?.status).toBe("queued");
      expect((await db.getJob(exhausted.id))?.status).toBe("failed");
      expect((await db.getJob(exhausted.id))?.errorCode).toBe("interrupted_by_restart");
      expect((await db.getJob(canceled.id))?.status).toBe("canceled");
      queue.kick();
      const finished = await queue.wait(base.id, 5000);
      expect(finished.status).toBe("succeeded");
      expect(finished.attempts).toBe(2);
      expect(finished.result).toEqual({ recovered: true });
    } finally {
      await cleanup();
    }
  });
});
