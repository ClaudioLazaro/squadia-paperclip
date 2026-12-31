import { Button } from "@/components/ui/button";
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
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="text-muted-foreground">{tr("Diretório de dados")}</div>
            <code className="block break-all rounded-lg bg-muted px-2 py-1">{diagnostics.app.dataDir}</code>
            <div className="text-muted-foreground">{tr("Diretório de contexto")}</div>
            <code className="block break-all rounded-lg bg-muted px-2 py-1">{diagnostics.app.contextDir}</code>
          </div>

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
