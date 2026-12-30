import { monitor } from "./monitor.js";
import { publishInstagramPost } from "./providers.js";
import { appendAudit, loadSchedules, recordError, saveSchedules } from "./storage.js";

let processing = false;

/** Publishes every pending scheduled post whose time has arrived. */
export async function processDueSchedules(now = Date.now()): Promise<number> {
  if (processing) return 0;
  processing = true;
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
    processing = false;
  }
}

type SchedulerGlobal = typeof globalThis & { __squadiaSchedulerTimer?: NodeJS.Timeout };

export function startScheduler(): void {
  if (process.env.SQUADIA_DISABLE_SCHEDULER === "1") return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  const g = globalThis as SchedulerGlobal;
  if (g.__squadiaSchedulerTimer) return;
  const raw = Number(process.env.SQUADIA_SCHEDULER_INTERVAL_MS ?? 30_000);
  const interval = Number.isFinite(raw) && raw >= 5_000 ? raw : 30_000;
  const timer = setInterval(() => {
    void monitor().catch(err=>recordError("monitor",err));
    void processDueSchedules().catch((err) => recordError("scheduler", err));
  }, interval);
  timer.unref?.();
  g.__squadiaSchedulerTimer = timer;
}
