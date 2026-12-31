import { companies, type Db } from "@paperclipai/db";
import { monitor } from "./monitor.js";
import { publishInstagramPost } from "./providers.js";
import { appendAudit, currentSquadiaCompanyId, loadSchedules, recordError, runWithSquadiaCompany, saveSchedules } from "./storage.js";

// Guard per company so concurrent manual/scheduler passes cannot race within
// a workspace, while different companies do not block each other.
const processingByCompany = new Set<string>();

/** Publishes every pending scheduled post whose time has arrived. */
export async function processDueSchedules(now = Date.now()): Promise<number> {
  const scopeKey = currentSquadiaCompanyId() ?? "__legacy__";
  if (processingByCompany.has(scopeKey)) return 0;
  processingByCompany.add(scopeKey);
  let processed = 0;
  try {
    const list = loadSchedules();
    const due = list.filter(
      (post) => post.status === "pendente" && Date.parse(post.scheduledAt) <= now,
    );
    for (const post of due) {
      post.processedAt = new Date().toISOString();
      try {
        const result = await publishInstagramPost(post.imageUrl, post.caption);
        post.status = "publicado";
        post.resultId = result.id;
        post.error = null;
        appendAudit("instagram.schedule.published", { id: post.id, resultId: result.id });
      } catch (err) {
        post.status = "erro";
        post.error = err instanceof Error ? err.message : String(err);
        recordError("instagram.schedule", err);
        appendAudit("instagram.schedule.error", { id: post.id, error: post.error });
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
