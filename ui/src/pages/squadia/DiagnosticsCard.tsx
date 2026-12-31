import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { squadiaApi, type AgencyOperation } from "@/api/squadia";
import { CARD_CLS } from "./constants";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function DiagnosticsCard({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const { diagnostics, loadingDiagnostics, loadDiagnostics } = squadia;
  const [operations, setOperations] = useState<AgencyOperation[]>([]);
  const [operationError, setOperationError] = useState("");
  const [reconciling, setReconciling] = useState<string | null>(null);

  useEffect(() => {
    if (!diagnostics) return;
    let live = true;
    void squadiaApi.listOperations()
      .then((response) => {
        if (live) setOperations(response.operations.filter((operation) => ["requested", "unknown", "failed"].includes(operation.state)).slice(0, 10));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [diagnostics]);

  async function reconcile(operation: AgencyOperation) {
    setReconciling(operation.id);
    setOperationError("");
    try {
      await squadiaApi.reconcileOperation(operation.id);
      const response = await squadiaApi.listOperations();
      setOperations(response.operations.filter((entry) => ["requested", "unknown", "failed"].includes(entry.state)).slice(0, 10));
      await loadDiagnostics();
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : String(error));
    } finally {
      setReconciling(null);
    }
  }

  return (
    <section className={CARD_CLS}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{tr("Diagnóstico do Aplicativo")}</h2>
          <p className="text-xs text-muted-foreground">
            {tr("Versão, caminhos de dados, cifragem de segredos, erros recentes e trilha de auditoria.")}
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={loadingDiagnostics} onClick={() => void loadDiagnostics()}>
          {loadingDiagnostics ? tr("Carregando...") : tr("Atualizar diagnóstico")}
        </Button>
      </div>

      {!diagnostics ? (
        <p className="text-xs text-muted-foreground">
          {tr('Clique em "Atualizar diagnóstico" para carregar as informações técnicas.')}
        </p>
      ) : (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border/60 p-3">
              <div className="text-muted-foreground">{tr("Versão / Node")}</div>
              <div className="mt-0.5 font-medium">
                {diagnostics.app.version} · {diagnostics.app.node}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 p-3">
              <div className="text-muted-foreground">{tr("Tempo no ar")}</div>
              <div className="mt-0.5 font-medium">{formatUptime(diagnostics.app.uptimeSeconds)}</div>
            </div>
            <div className="rounded-lg border border-border/60 p-3">
              <div className="text-muted-foreground">{tr("Segredos cifrados em disco")}</div>
              <div className="mt-0.5 font-medium">
                {diagnostics.app.encryptionEnabled ? "Sim (AES-256-GCM)" : "Não (defina a chave mestra)"}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 p-3">
              <div className="text-muted-foreground">{tr("Leads · Agendamentos · Relatórios")}</div>
              <div className="mt-0.5 font-medium">
                {diagnostics.counts.leads} · {diagnostics.counts.schedules} · {diagnostics.counts.reports}
              </div>
            </div>
          </div>

          {(diagnostics.operations || diagnostics.creative || diagnostics.resources) && (
            <div>
              <h3 className="mb-1 font-semibold">{tr("Recursos locais, operações e produção")}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {diagnostics.resources && (
                  <div className="rounded-lg border border-border/60 p-2">
                    <div className="text-muted-foreground">{tr("Memória do processo / disco livre")}</div>
                    <div className="font-medium">
                      {(diagnostics.resources.rssBytes / 1024 / 1024).toFixed(0)} MB
                      {diagnostics.resources.diskFreeBytes !== null
                        ? ` · ${(diagnostics.resources.diskFreeBytes / 1024 ** 3).toFixed(1)} GB`
                        : ""}
                    </div>
                    <div className="text-muted-foreground">
                      {diagnostics.resources.dataDirWritable ? tr("Diretório de dados gravável") : tr("Diretório de dados sem escrita")}
                    </div>
                  </div>
                )}
                {diagnostics.operations && (
                  <div className="rounded-lg border border-border/60 p-2">
                    <div className="text-muted-foreground">{tr("Operações externas")}</div>
                    <div className="font-medium">
                      {diagnostics.operations.requested} {tr("em andamento")} · {diagnostics.operations.unknown} {tr("incertas")} · {diagnostics.operations.failed} {tr("falhas")}
                    </div>
                  </div>
                )}
                {diagnostics.creative && (
                  <div className="rounded-lg border border-border/60 p-2">
                    <div className="text-muted-foreground">{tr("Render / artefatos")}</div>
                    <div className="font-medium">
                      {diagnostics.creative.jobs.succeeded}/{diagnostics.creative.jobs.total} {tr("jobs ok")} · {diagnostics.creative.artifacts.total} {tr("artefatos")}
                    </div>
                    <div className="text-muted-foreground">
                      {tr("Duração média")}: {diagnostics.creative.jobs.avgDurationSeconds === null ? "—" : formatUptime(diagnostics.creative.jobs.avgDurationSeconds)} · {tr("Custo")}: {(diagnostics.creative.costs.totalCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                    </div>
                  </div>
                )}
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Agência")}</div>
                  <div className="font-medium">
                    {diagnostics.counts.projects ?? 0} {tr("projetos")} · {diagnostics.counts.deliverables ?? 0} {tr("entregáveis")} · {diagnostics.counts.approvalsPending ?? 0} {tr("aprovações pendentes")}
                  </div>
                  <div className="text-muted-foreground">
                    {diagnostics.counts.memoryEntries ?? 0} {tr("memórias")} · {tr("sem telemetria externa")}
                  </div>
                </div>
              </div>
              {diagnostics.creative && diagnostics.creative.recentJobs.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer">{tr("Jobs de render recentes")}</summary>
                  <ul className="mt-1 space-y-1">
                    {diagnostics.creative.recentJobs.slice(0, 8).map((job) => (
                      <li key={job.id}>
                        {job.toolName} · {job.status} · {job.durationSeconds === null ? "—" : `${job.durationSeconds}s`}
                        {job.projectId ? ` · ${tr("projeto")} ${job.projectId}` : ""}
                        {job.createdAt ? ` · ${new Date(job.createdAt).toLocaleString("pt-BR")}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {diagnostics.runs && (
            <div>
              <h3 className="mb-1 font-semibold">{tr("Execuções de agentes (últimas 200)")}</h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Total")}</div>
                  <div className="font-medium">{diagnostics.runs.total}</div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Concluídas")}</div>
                  <div className="font-medium">{diagnostics.runs.succeeded}</div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Falhas / interrupções")}</div>
                  <div className="font-medium">
                    {diagnostics.runs.failed + diagnostics.runs.interrupted + diagnostics.runs.timedOut}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Duração média")}</div>
                  <div className="font-medium">
                    {diagnostics.runs.avgDurationSeconds === null
                      ? "—"
                      : formatUptime(diagnostics.runs.avgDurationSeconds)}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Latência P50 / P95 / P99")}</div>
                  <div className="font-medium">
                    {[diagnostics.runs.p50DurationSeconds, diagnostics.runs.p95DurationSeconds, diagnostics.runs.p99DurationSeconds]
                      .map((value) => (value === null || value === undefined ? "—" : formatUptime(value)))
                      .join(" / ")}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Fila média / processos ativos")}</div>
                  <div className="font-medium">
                    {diagnostics.runs.avgQueueSeconds === null || diagnostics.runs.avgQueueSeconds === undefined
                      ? "—"
                      : formatUptime(diagnostics.runs.avgQueueSeconds)}
                    {" · "}
                    {diagnostics.runs.activeProcessCount ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 p-2">
                  <div className="text-muted-foreground">{tr("Tokens entrada / saída / cache")}</div>
                  <div className="font-medium">
                    {(diagnostics.runs.totalInputTokens ?? 0).toLocaleString("pt-BR")}
                    {" / "}
                    {(diagnostics.runs.totalOutputTokens ?? 0).toLocaleString("pt-BR")}
                    {" / "}
                    {(diagnostics.runs.totalCachedInputTokens ?? 0).toLocaleString("pt-BR")}
                  </div>
                  <div className="text-muted-foreground">
                    {tr("Custo médio/tarefa")}: {diagnostics.runs.avgCostUsdPerTask === null || diagnostics.runs.avgCostUsdPerTask === undefined
                      ? "—"
                      : `US$ ${diagnostics.runs.avgCostUsdPerTask.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`}
                    {" · "}
                    {tr("Dependências pendentes")}: {diagnostics.runs.pendingDependencies ?? "—"}
                  </div>
                </div>
              </div>
              {(diagnostics.runs.topFailureReasons?.length ?? 0) > 0 && (
                <div className="mt-2">
                  <h4 className="mb-1 font-semibold">{tr("Principais falhas")}</h4>
                  <ul className="flex flex-wrap gap-2">
                    {diagnostics.runs.topFailureReasons!.map((reason) => (
                      <li key={reason.code} className="rounded border border-border/60 px-2 py-1">
                        <code>{reason.code}</code> · {reason.count}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {(diagnostics.runs.activeRuns?.length ?? 0) > 0 && (
                <div className="mt-2">
                  <h4 className="mb-1 font-semibold">{tr("Execuções ativas")}</h4>
                  <ul className="space-y-1">
                    {diagnostics.runs.activeRuns!.map((run) => (
                      <li key={run.id} className="rounded-lg border border-border/60 p-2">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">{run.stage}</span>
                          <span className="text-muted-foreground">
                            {run.status}
                            {run.elapsedSeconds !== null ? ` · ${formatUptime(run.elapsedSeconds)}` : ""}
                          </span>
                        </div>
                        <div className="text-muted-foreground">
                          {tr("Tarefa")}: {run.issueId ?? "—"}
                          {run.lastActivityAt ? ` · ${tr("última atividade")} ${new Date(run.lastActivityAt).toLocaleTimeString("pt-BR")}` : ""}
                          {run.failureReason ? ` · ${tr("motivo")}: ${run.failureReason}` : ""}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="space-y-1">
            <div className="text-muted-foreground">{tr("Diretório de dados")}</div>
            <code className="block break-all rounded-lg bg-muted px-2 py-1">{diagnostics.app.dataDir}</code>
            <div className="text-muted-foreground">{tr("Diretório de contexto")}</div>
            <code className="block break-all rounded-lg bg-muted px-2 py-1">{diagnostics.app.contextDir}</code>
          </div>

          {operations.length > 0 && (
            <div>
              <h3 className="mb-1 font-semibold">{tr("Operações externas pendentes ou incertas")}</h3>
              {operationError && <p role="alert" className="text-destructive">{operationError}</p>}
              <ul className="space-y-1">
                {operations.map((operation) => (
                  <li key={operation.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 p-2">
                    <span className="break-words">
                      <strong>{operation.action}</strong> · {operation.provider} · {operation.state}
                      {operation.error ? ` · ${operation.error}` : ""}
                    </span>
                    {operation.state === "unknown" && (
                      <Button variant="outline" size="sm" disabled={reconciling === operation.id} onClick={() => void reconcile(operation)}>
                        {reconciling === operation.id ? tr("Reconciliando…") : tr("Reconciliar")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="mb-1 font-semibold">{tr("Erros recentes")}</h3>
            {diagnostics.recentErrors.length === 0 ? (
              <p className="text-muted-foreground">{tr("Nenhum erro registrado desde o início do servidor.")}</p>
            ) : (
              <ul className="space-y-1">
                {diagnostics.recentErrors.slice(-8).reverse().map((err, idx) => (
                  <li key={`${err.ts}-${idx}`} className="rounded-lg border border-destructive/30 bg-destructive/5 p-2">
                    <div className="text-muted-foreground">
                      {new Date(err.ts).toLocaleString("pt-BR")} · {err.context}
                    </div>
                    <div>{err.message}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="mb-1 font-semibold">{tr("Últimas ações (auditoria)")}</h3>
            {diagnostics.recentAudit.length === 0 ? (
              <p className="text-muted-foreground">{tr("Nenhuma ação registrada ainda.")}</p>
            ) : (
              <ul className="space-y-1">
                {diagnostics.recentAudit.slice(0, 10).map((entry, idx) => (
                  <li key={`${entry.ts}-${idx}`} className="flex flex-wrap justify-between gap-2 border-b border-border/60 pb-1">
                    <span className="font-medium">{entry.action}</span>
                    <span className="text-muted-foreground">
                      {new Date(entry.ts).toLocaleString("pt-BR")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
