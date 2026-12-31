import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { fetchPerformance } from "./media-plan.js";
import {
  appendAudit,
  loadIntegrations,
  newId,
  resolveSquadiaDataDir,
  saveReport,
  writeFileAtomic,
  recordError,
  currentSquadiaCompanyId,
} from "./storage.js";
import { requireMeta, metaFetchJson } from "./providers.js";
import { META_GRAPH_BASE } from "./types.js";
import { SquadiaError } from "./errors.js";

export const ruleSchema = z.object({
  weekly: z.boolean(),
  limits: z
    .array(
      z.object({
        id: z.string().regex(/^\d+$/),
        cents: z.number().int().positive().max(100000000),
      }),
    )
    .max(100),
});
type Rules = z.infer<typeof ruleSchema> & { lastReport?: string };
function file() {
  const { accountId } = requireMeta(loadIntegrations());
  if (!/^act_\d+$/.test(accountId))
    throw new SquadiaError(400, "Conta de anúncios inválida.");
  return path.join(resolveSquadiaDataDir(), "monitor-" + accountId + ".json");
}
export function rules(): Rules {
  const target = file();
  if (!fs.existsSync(target)) return { weekly: false, limits: [] };
  return ruleSchema
    .extend({ lastReport: z.string().optional() })
    .parse(JSON.parse(fs.readFileSync(target, "utf8")));
}
export function configure(input: z.infer<typeof ruleSchema>) {
  const next = { ...input, lastReport: rules().lastReport };
  writeFileAtomic(file(), JSON.stringify(next));
  appendAudit("monitor.approved", input);
  return next;
}
export function executive(data: Awaited<ReturnType<typeof fetchPerformance>>) {
  const t = data.totals;
  const money = (n: number) =>
    (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  if (!data.start) return "Sem dados de veiculação para o período.";
  return [
    data.start + " a " + data.end + " · " + data.timeZone,
    "Investimento " + money(t.spend),
    t.contacts + " contatos atribuídos",
    t.sales + " vendas confirmadas",
    t.contacts
      ? "Receita registrada " + money(t.revenue)
      : "Receita sem atribuição",
    t.missing + " vendas sem valor",
    t.unmatched + " contatos sem correspondência",
    ...data.campaigns
      .slice(0, 10)
      .map(
        (c) =>
          c.name +
          " — " +
          c.sales +
          " vendas, retorno " +
          (c.roas === null ? "indisponível" : c.roas.toFixed(2) + "×"),
      ),
  ].join(" · ");
}
// Throttle and mutual exclusion are tracked per company so every workspace
// gets its own monitoring pass instead of one company starving the others.
const monitorState = new Map<string, { running: boolean; nextCheck: number }>();
export async function monitor(now = Date.now()) {
  const scopeKey = currentSquadiaCompanyId() ?? "__legacy__";
  let state = monitorState.get(scopeKey);
  if (!state) {
    state = { running: false, nextCheck: 0 };
    monitorState.set(scopeKey, state);
  }
  if (state.running || now < state.nextCheck) return;
  const cfg = loadIntegrations();
  if (!cfg.meta.accessToken || !cfg.meta.adAccountId) return;
  state.running = true;
  state.nextCheck = now + 300000;
  try {
    const target = file();
    const current = rules();
    if (current.limits.length) {
      const data = await fetchPerformance("today");
      for (const { id, cents } of current.limits) {
        const row = data.campaigns.find((c) => c.id === id);
        if (
          !row ||
          row.spend < cents ||
          file() !== target ||
          !rules().limits.some((l) => l.id === id && l.cents === cents)
        )
          continue;
        try {
          const url = META_GRAPH_BASE + "/" + id;
          const before = await metaFetchJson(
            url + "?fields=status,account_id",
            {},
            cfg,
          );
          if (
            before.status !== "ACTIVE" ||
            "act_" + before.account_id !== requireMeta(cfg).accountId ||
            file() !== target ||
            !rules().limits.some((l) => l.id === id && l.cents === cents)
          )
            continue;
          await metaFetchJson(
            url,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "PAUSED" }),
            },
            cfg,
          );
          appendAudit("monitor.pause", { id, cents, observed: row.spend });
        } catch (e) {
          recordError("monitor.pause", e);
        }
      }
    }
    if (
      current.weekly &&
      (!current.lastReport ||
        now - Date.parse(current.lastReport) >= 7 * 86400000)
    ) {
      const snapshot = await fetchPerformance("last_7d");
      if (file() !== target || !rules().weekly) return;
      const createdAt = new Date(now).toISOString();
      saveReport({
        id: newId(),
        createdAt,
        datePreset: "last_7d",
        meta: null,
        ga4: null,
        errors: [],
        summary: executive(snapshot),
      });
      writeFileAtomic(
        target,
        JSON.stringify({ ...rules(), lastReport: createdAt }),
      );
    }
  } finally {
    state.running = false;
  }
}
