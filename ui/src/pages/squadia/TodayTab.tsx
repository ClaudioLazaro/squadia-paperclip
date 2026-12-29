import { FileBarChart, Plug, Repeat, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CARD_CLS, QUICK_PLAYBOOKS, SPECIALISTS, formatBRL } from "./constants";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

export function TodayTab({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const {
    navigate,
    state,
    metaInsights,
    metaPeriod,
    reports,
    generatingReport,
    handleGenerateReport,
    handleDispatchPlaybook,
  } = squadia;
  const st = state?.integrationsStatus;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={CARD_CLS}>
          <div className="text-xs text-muted-foreground">{tr("Gasto Meta Ads")} ({metaPeriod})</div>
          <div className="squadia-metric-cyan mt-1 text-2xl font-bold">
            {metaInsights ? formatBRL(metaInsights.spend) : "—"}
          </div>
          <div className="text-xs text-muted-foreground">
            {metaInsights ? tr("{count} impressões", { count: metaInsights.impressions }) : tr("Conecte a Meta")}
          </div>
        </div>
        <div className={CARD_CLS}>
          <div className="text-xs text-muted-foreground">{tr("Cliques & CTR")}</div>
          <div className="squadia-metric-blue mt-1 text-2xl font-bold">{metaInsights ? metaInsights.clicks : "—"}</div>
          <div className="text-xs text-muted-foreground">
            {metaInsights ? `CTR ${metaInsights.ctr.toFixed(2)}%` : tr("Métrica ao vivo")}
          </div>
        </div>
        <div className={CARD_CLS}>
          <div className="text-xs text-muted-foreground">{tr("Leads / Conversas")}</div>
          <div className="squadia-metric-violet mt-1 text-2xl font-bold">{metaInsights ? metaInsights.leads : "—"}</div>
          <div className="text-xs text-muted-foreground">
            {metaInsights && metaInsights.leads > 0
              ? `CPL ${formatBRL(metaInsights.cpl)}`
              : tr("Custo por lead")}
          </div>
        </div>
        <div className={CARD_CLS}>
          <div className="text-xs text-muted-foreground">{tr("Canais Conectados")}</div>
          <div className="squadia-metric-cyan mt-1 text-2xl font-bold">
            {st ? `${st.connectedCount} / ${st.totalCount}` : "0 / 5"}
          </div>
          <div className="text-xs text-muted-foreground">{tr("Meta, WhatsApp, Ads, GA4 e CRM")}</div>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">{tr("Seu Time de Especialistas")}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SPECIALISTS.map((sp) => (
            <article key={sp.slug} className={`${CARD_CLS} flex flex-col justify-between gap-3`}>
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="squadia-agent-tile size-10">
                    <img src={sp.icon} alt="" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{tr(sp.name)}</div>
                    <div className="text-xs text-muted-foreground">{tr(sp.subtitle)}</div>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{tr(sp.desc)}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={() => navigate("/chats")}
                >
                  {tr("Chat")}
                </Button>
                <Button
                  size="sm"
                  className="flex-1"
                  onClick={() =>
                    void handleDispatchPlaybook(
                      `Nova demanda para ${sp.name}`,
                      "Atenda esta solicitação usando os arquivos de contexto em context/*.md.",
                      sp.role,
                    )
                  }
                >
                  {tr("Pedir")}
                </Button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={`${CARD_CLS} lg:col-span-2`}>
          <h2 className="mb-3 text-base font-semibold">{tr("Ações Rápidas de 1 Clique")}</h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {QUICK_PLAYBOOKS.map((pb) => (
              <button
                key={pb.title}
                type="button"
                onClick={() => void handleDispatchPlaybook(pb.title, pb.desc, pb.agentRole)}
                className="squadia-quick-card rounded-xl border bg-card p-3.5 text-left"
              >
                <div className="text-sm font-semibold">{tr(pb.title)}</div>
                <div className="text-xs text-muted-foreground">{tr(pb.subtitle)}</div>
              </button>
            ))}
          </div>
        </div>

        <div className={`${CARD_CLS} flex flex-col justify-between gap-4`}>
          <div className="space-y-2">
            <h2 className="text-base font-semibold">{tr("Todo o poder da plataforma")}</h2>
            <p className="text-xs text-muted-foreground">
              {tr("Sua jornada guiada vive aqui, e todos os recursos avançados da SquadIA estão a 1 clique:")}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate("/apps")}>
              <Plug className="mr-1.5 size-4" />
              {tr("Catálogo de Plugins")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/routines")}>
              <Repeat className="mr-1.5 size-4" />
              {tr("Rotinas Automáticas")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/skills")}>
              <Sparkles className="mr-1.5 size-4" />
              {tr("Skills Instaladas")}
            </Button>
          </div>
        </div>
      </div>

      <section className={CARD_CLS}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">{tr("Relatórios de Resultados")}</h2>
            <p className="text-xs text-muted-foreground">
              {tr("Gera um resumo com Meta Ads e GA4 (quando conectados) e guarda um snapshot no histórico.")}
            </p>
          </div>
          <Button size="sm" disabled={generatingReport} onClick={() => void handleGenerateReport()}>
            <FileBarChart className="mr-1.5 size-4" />
            {generatingReport ? tr("Gerando...") : tr("Gerar relatório agora")}
          </Button>
        </div>
        {reports.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {tr('Nenhum relatório gerado ainda. Conecte Meta Ads ou GA4 e clique em "Gerar relatório agora".')}
          </p>
        ) : (
          <ul className="space-y-3">
            {reports.slice(0, 5).map((report) => (
              <li key={report.id} className="rounded-lg border border-border/60 p-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{new Date(report.createdAt).toLocaleString("pt-BR")}</span>
                  <span>Período: {report.datePreset}</span>
                </div>
                <p className="text-sm">{report.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
