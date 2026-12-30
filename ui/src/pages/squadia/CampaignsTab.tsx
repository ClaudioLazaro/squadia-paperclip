import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { CARD_CLS, INPUT_CLS, LABEL_CLS, formatBRL } from "./constants";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

function ScheduleStatusBadge({ status }: { status: string }) {
  const tr = useSquadiaText();
  const styles: Record<string, string> = {
    pendente: "squadia-badge-pending",
    publicado: "squadia-badge-published",
    erro: "bg-destructive/10 text-destructive",
    cancelado: "bg-muted text-muted-foreground",
  };
  const labels: Record<string, string> = {
    pendente: "PENDENTE",
    publicado: "PUBLICADO",
    erro: "ERRO",
    cancelado: "CANCELADO",
  };
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status] ?? "bg-muted text-muted-foreground"}`}
    >
      {labels[status] ?? status.toUpperCase()}
    </span>
  );
}

export function CampaignsTab({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const {
    metaPeriod,
    setMetaPeriod,
    metaCampaigns,
    googleCampaigns,
    loadMeta,
    campObjective,
    setCampObjective,
    campName,
    setCampName,
    campBudget,
    setCampBudget,
    handleCreateCampaign,
    handleToggleCampaign,
    handleUpdateBudget,
    igImageUrl,
    setIgImageUrl,
    igCaption,
    setIgCaption,
    igScheduledAt,
    setIgScheduledAt,
    schedules,
    handlePublishInstagram,
    handleScheduleInstagram,
    handleCancelSchedule,
    handleRunDueSchedules,
    handleLoadGoogleCampaigns,
  } = squadia;

  const [editingBudgetId, setEditingBudgetId] = useState<string | null>(null);
  const [budgetValue, setBudgetValue] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  async function submitBudget(event: FormEvent, campaignId: string) {
    event.preventDefault();
    const campaign = metaCampaigns.find((c) => c.id === campaignId);
    if (!campaign) return;
    const ok = await handleUpdateBudget(campaign, Number(budgetValue.replace(",", ".")));
    if (ok) {
      setEditingBudgetId(null);
      setBudgetValue("");
    }
  }

  return (
    <div className="space-y-6">
      {squadia.state?.integrationsStatus.metaConfigured && (
        <>
          {" "}
          <div className={CARD_CLS}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{tr("Campanhas Meta Ads")}</h2>
              <div className="flex items-center gap-2">
                <select
                  className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                  aria-label={tr("Período")}
                  value={metaPeriod}
                  onChange={(e) => setMetaPeriod(e.target.value)}
                >
                  <option value="last_7d">{tr("Últimos 7 dias")}</option>
                  <option value="last_30d">{tr("Últimos 30 dias")}</option>
                  <option value="today">{tr("Hoje")}</option>
                  <option value="yesterday">{tr("Ontem")}</option>
                  <option value="this_month">{tr("Este mês")}</option>
                </select>
                <Button variant="outline" size="sm" onClick={() => void loadMeta(metaPeriod, false)}>
                  {tr("Atualizar")}
                </Button>
              </div>
            </div>
            <div
              className="agency-list overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label={tr("Campanhas Meta Ads")}
            >
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">{tr("Campanha")}</th>
                    <th className="py-2 pr-3">Objetivo</th>
                    <th className="py-2 pr-3">{tr("Status")}</th>
                    <th className="py-2 pr-3">{tr("Orçamento")}</th>
                    <th className="py-2">{tr("Ações")}</th>
                  </tr>
                </thead>
                <tbody>
                  {metaCampaigns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
                        {squadia.campaignError
                          ? tr("Falha ao carregar campanhas. Tente atualizar.")
                          : tr("Suas campanhas aparecerão aqui após a criação.")}
                      </td>
                    </tr>
                  ) : (
                    metaCampaigns.map((c) => (
                      <tr key={c.id} className="border-b border-border/60 align-top">
                        <td className="py-2.5 pr-3 font-medium">{c.name}</td>
                        <td className="py-2.5 pr-3 text-xs text-muted-foreground">
                          {tr(
                            (
                              {
                                OUTCOME_TRAFFIC: "Visitas ao site",
                                OUTCOME_LEADS: "Contatos",
                                OUTCOME_SALES: "Vendas",
                                OUTCOME_ENGAGEMENT: "Engajamento",
                                OUTCOME_AWARENESS: "Reconhecimento",
                              } as Record<string, string>
                            )[c.objective] ?? c.objective,
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs">
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${
                              c.status === "ACTIVE" ? "squadia-badge-published" : "squadia-badge-pending"
                            }`}
                          >
                            {c.effectiveStatus === "ACTIVE"
                              ? tr("Ativa na Meta")
                              : c.effectiveStatus === "PAUSED"
                                ? tr("Pausada")
                                : c.effectiveStatus}
                          </span>
                        </td>
                        <td data-label={tr("Orçamento")} className="py-2.5 pr-3 text-xs">
                          {editingBudgetId === c.id ? (
                            <form
                              onSubmit={(e) => void submitBudget(e, c.id)}
                              className="flex items-center gap-1"
                            >
                              <input
                                className="w-24 rounded-lg border border-input bg-background px-2 py-1 text-xs"
                                type="number"
                                min={5}
                                step="0.01"
                                aria-label={`Novo orçamento diário para ${c.name}`}
                                value={budgetValue}
                                onChange={(e) => setBudgetValue(e.target.value)}
                                autoFocus
                              />
                              <Button type="submit" size="sm">
                                {tr("Salvar")}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingBudgetId(null)}
                              >
                                {tr("Cancelar")}
                              </Button>
                            </form>
                          ) : c.lifetimeBudgetCents ? (
                            formatBRL(c.lifetimeBudgetCents / 100) + " total"
                          ) : c.dailyBudgetCents ? (
                            formatBRL(c.dailyBudgetCents / 100) + "/dia"
                          ) : (
                            "Conjunto"
                          )}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {confirmingId === c.id ? (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    setConfirmingId(null);
                                    void handleToggleCampaign(c);
                                  }}
                                >
                                  {tr("Confirmar gasto") +
                                    " · " +
                                    formatBRL((c.lifetimeBudgetCents || c.dailyBudgetCents || 0) / 100) +
                                    (c.lifetimeBudgetCents ? " total" : "/dia")}
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                                  {tr("Cancelar")}
                                </Button>
                              </>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  if (c.status !== "ACTIVE" && !c.dailyBudgetCents && !c.lifetimeBudgetCents)
                                    squadia.flash("err", "Confira e aprove o orçamento do conjunto na Meta.");
                                  else if (c.status !== "ACTIVE") setConfirmingId(c.id);
                                  else void handleToggleCampaign(c);
                                }}
                              >
                                {c.status === "ACTIVE" ? "Pausar" : "Ativar"}
                              </Button>
                            )}
                            {!c.lifetimeBudgetCents && editingBudgetId !== c.id && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setEditingBudgetId(c.id);
                                  setBudgetValue(
                                    c.dailyBudgetCents ? String(c.dailyBudgetCents / 100) : "50",
                                  );
                                }}
                              >
                                {tr("Orçamento")}
                              </Button>
                            )}
                          </div>
                          {confirmingId === c.id && (
                            <p className="squadia-metric-violet mt-1 text-xs">
                              {tr("Ativar inicia o investimento real desta campanha.")}
                            </p>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <details className={CARD_CLS}>
            <summary className="mb-4 cursor-pointer font-semibold">
              {tr("Avançado · criar apenas campanha pausada")}
            </summary>
            <div>
              <span className="squadia-badge-published rounded-full px-2.5 py-1 text-xs font-medium">
                {tr("Criada sempre em PAUSADO por segurança")}
              </span>
            </div>
            <form
              onSubmit={(e) => void handleCreateCampaign(e)}
              className="grid grid-cols-1 gap-3 md:grid-cols-4 md:items-end"
            >
              <div>
                <label className={LABEL_CLS}>{tr("Objetivo")}</label>
                <select
                  className={INPUT_CLS}
                  value={campObjective}
                  onChange={(e) => setCampObjective(e.target.value)}
                >
                  <option value="whatsapp">{tr("WhatsApp / Leads")}</option>
                  <option value="traffic">{tr("Tráfego para site")}</option>
                  <option value="sales">{tr("Vendas diretas")}</option>
                  <option value="engagement">{tr("Engajamento")}</option>
                  <option value="awareness">{tr("Reconhecimento")}</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLS}>{tr("Nome da campanha")}</label>
                <input
                  className={INPUT_CLS}
                  required
                  placeholder="[Leads] Oferta Principal"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{tr("Orçamento diário (R$)")}</label>
                <input
                  className={INPUT_CLS}
                  type="number"
                  min={5}
                  value={campBudget}
                  onChange={(e) => setCampBudget(e.target.value)}
                />
              </div>
              <Button type="submit">{tr("Criar em Pausado")}</Button>
            </form>
          </details>
        </>
      )}
      <details className={CARD_CLS}>
        <summary>{tr("Instagram e Google Ads")}</summary>{" "}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className={`${CARD_CLS} space-y-4`}>
            <h2 className="text-base font-semibold">{tr("Instagram")}</h2>
            <form onSubmit={(e) => void handlePublishInstagram(e)} className="space-y-3">
              <div>
                <label className={LABEL_CLS}>{tr("URL pública da imagem")}</label>
                <input
                  className={INPUT_CLS}
                  type="url"
                  required
                  placeholder="https://seusite.com/post.jpg"
                  value={igImageUrl}
                  onChange={(e) => setIgImageUrl(e.target.value)}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>{tr("Legenda")}</label>
                <textarea
                  className={INPUT_CLS}
                  rows={3}
                  value={igCaption}
                  onChange={(e) => setIgCaption(e.target.value)}
                  placeholder={tr("Legenda do post...")}
                />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[200px] flex-1">
                  <label className={LABEL_CLS} htmlFor="instagram-schedule-at">
                    {tr("Agendar para")}
                  </label>
                  <input
                    id="instagram-schedule-at"
                    className={INPUT_CLS}
                    type="datetime-local"
                    value={igScheduledAt}
                    onChange={(e) => setIgScheduledAt(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit">{tr("Publicar agora")}</Button>
                  <Button type="button" variant="outline" onClick={() => void handleScheduleInstagram()}>
                    {tr("Agendar")}
                  </Button>
                </div>
              </div>
            </form>

            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{tr("Posts agendados")}</h3>
                <Button variant="outline" size="sm" onClick={() => void handleRunDueSchedules()}>
                  {tr("Processar vencidos")}
                </Button>
              </div>
              {schedules.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {tr(
                    "Nenhum post agendado. O SquadIA publica automaticamente no horário marcado enquanto estiver aberto.",
                  )}
                </p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {schedules.map((post) => (
                    <li
                      key={post.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{post.caption || post.imageUrl}</div>
                        <div className="text-muted-foreground">
                          {new Date(post.scheduledAt).toLocaleString("pt-BR")}
                          {post.error ? ` · ${post.error}` : post.resultId ? ` · ID ${post.resultId}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <ScheduleStatusBadge status={post.status} />
                        {post.status === "pendente" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleCancelSchedule(post.id)}
                          >
                            {tr("Cancelar")}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className={`${CARD_CLS} space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">{tr("Google Ads")}</h2>
              <Button variant="outline" size="sm" onClick={() => void handleLoadGoogleCampaigns()}>
                {tr("Carregar")}
              </Button>
            </div>
            {googleCampaigns.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {tr("Conecte o Google Ads em Conexões & Negócio para acompanhar suas campanhas.")}
              </p>
            ) : (
              <ul className="space-y-2 text-xs">
                {googleCampaigns.map((gc) => (
                  <li key={gc.id} className="flex justify-between border-b border-border/60 pb-2">
                    <span className="font-medium">{gc.name}</span>
                    <span className="text-muted-foreground">
                      {formatBRL(gc.cost)} · {gc.clicks} cliques
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </details>{" "}
    </div>
  );
}
