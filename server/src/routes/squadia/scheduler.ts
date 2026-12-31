import { companies, type Db } from "@paperclipai/db";
import { monitor } from "./monitor.js";
import { publishInstagramPost } from "./providers.js";
import { appendAudit, currentSquadiaCompanyId, loadSchedules, recordError, runWithSquadiaCompany, saveSchedules } from "./storage.js";
import { listAgencyOperations, runIdempotentOperation } from "./operations.js";

// Guard per company so concurrent manual/scheduler passes cannot race within
// a workspace, while different companies do not block each other.
const processingByCompany = new Set<string>();
const MAX_PUBLISH_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];

function retryDelayMs(attempts: number): number {
  return RETRY_DELAYS_MS[Math.min(Math.max(attempts - 1, 0), RETRY_DELAYS_MS.length - 1)]!;
}

/** Publishes every due scheduled post, honoring retry backoff and unknown-operation reconciliation. */
export async function processDueSchedules(now = Date.now()): Promise<number> {
  const scopeKey = currentSquadiaCompanyId() ?? "__legacy__";
  if (processingByCompany.has(scopeKey)) return 0;
  processingByCompany.add(scopeKey);
  let processed = 0;
  try {
    const list = loadSchedules();
    const due = list.filter((post) => {
      if (post.status === "pendente") return Date.parse(post.scheduledAt) <= now;
      if (post.status === "erro" && (post.attempts ?? 0) < MAX_PUBLISH_ATTEMPTS) {
        const next = post.nextAttemptAt ? Date.parse(post.nextAttemptAt) : 0;
        return Number.isFinite(next) && next <= now;
      }
      return false;
    });
    for (const post of due) {
      post.processedAt = new Date().toISOString();
      const attempts = (post.attempts ?? 0) + 1;
      post.attempts = attempts;
      try {
        const priorOperations = listAgencyOperations({ action: "instagram.schedule.publish", provider: "instagram" })
          .filter((operation) => operation.resourceId === post.id);
        const confirmed = priorOperations.find((operation) => operation.state === "confirmed" || operation.state === "reconciled");
        if (confirmed) {
          const response = confirmed.response as { id?: string } | null;
          post.status = "publicado";
          post.resultId = response?.id ?? confirmed.resourceId ?? "confirmed";
          post.error = null;
          post.nextAttemptAt = null;
          post.operationId = confirmed.id;
          appendAudit("instagram.schedule.recovered", { id: post.id, operationId: confirmed.id });
        } else if (priorOperations.some((operation) => operation.state === "unknown")) {
          post.status = "erro";
          post.error = "Publicação anterior com resultado incerto; reconcilie a operação antes de tentar novamente.";
          post.nextAttemptAt = new Date(now + retryDelayMs(attempts)).toISOString();
          appendAudit("instagram.schedule.awaiting_reconciliation", { id: post.id });
        } else {
          const executed = await runIdempotentOperation({
            idempotencyKey: `instagram-schedule:${post.id}:attempt-${attempts}`,
            action: "instagram.schedule.publish",
            provider: "instagram",
            resourceType: "instagram_schedule",
            resourceId: post.id,
            requestSummary: { postId: post.id, scheduledAt: post.scheduledAt },
            execute: async () => {
              const result = await publishInstagramPost(post.imageUrl, post.caption);
              return { result, resourceId: post.id, response: { id: result.id } };
            },
          });
          const result = executed.result as { id: string };
          post.status = "publicado";
          post.resultId = result.id;
          post.error = null;
          post.nextAttemptAt = null;
          post.operationId = executed.operation.id;
          appendAudit("instagram.schedule.published", { id: post.id, resultId: result.id, attempts });
        }
      } catch (err) {
        post.status = "erro";
        post.error = err instanceof Error ? err.message : String(err);
        post.nextAttemptAt = attempts < MAX_PUBLISH_ATTEMPTS ? new Date(now + retryDelayMs(attempts)).toISOString() : null;
        recordError("instagram.schedule", err);
        appendAudit("instagram.schedule.error", { id: post.id, attempts, retryAt: post.nextAttemptAt, error: post.error });
      }
      // Persist after each post so a crash mid-batch does not re-publish earlier ones.
      saveSchedules(list);
      processed += 1;
    }
    return processed;
  } finally {
    processingByCompany.delete(scopeKey);
  }
}

type SchedulerGlobal = typeof globalThis & { __squadiaSchedulerTimer?: NodeJS.Timeout };

export async function runCompanySchedulerPass(db?: Db): Promise<void> {
  if (!db) {
    await monitor().catch((err) => recordError("monitor", err));
    await processDueSchedules().catch((err) => recordError("scheduler", err));
    return;
  }
  const rows = await db.select({ id: companies.id }).from(companies);
  for (const row of rows) {
    await runWithSquadiaCompany(row.id, async () => {
      await monitor().catch((err) => recordError("monitor", err));
      await processDueSchedules().catch((err) => recordError("scheduler", err));
    }, { singleCompany: rows.length === 1 });
  }
}

export function startScheduler(db?: Db): void {
  if (process.env.SQUADIA_DISABLE_SCHEDULER === "1") return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  const g = globalThis as SchedulerGlobal;
  if (g.__squadiaSchedulerTimer) return;
  const raw = Number(process.env.SQUADIA_SCHEDULER_INTERVAL_MS ?? 30_000);
  const interval = Number.isFinite(raw) && raw >= 5_000 ? raw : 30_000;
  const timer = setInterval(() => {
    void runCompanySchedulerPass(db).catch((err) => recordError("scheduler", err));
  }, interval);
  timer.unref?.();
  g.__squadiaSchedulerTimer = timer;
}
