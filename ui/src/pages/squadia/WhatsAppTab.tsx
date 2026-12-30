import { useState } from "react";
import type { LeadStatus } from "@/api/squadia";
import { Button } from "@/components/ui/button";
import { CARD_CLS, INPUT_CLS, LABEL_CLS } from "./constants";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

const LEAD_STATUS_OPTIONS: Array<{ value: LeadStatus; label: string }> = [
  { value: "novo", label: "Novo" },
  { value: "em_atendimento", label: "Em atendimento" },
  { value: "qualificado", label: "Qualificado" },
  { value: "ganho", label: "Ganho" },
  { value: "perdido", label: "Perdido" },
];

export function WhatsAppTab({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const {
    waTo,
    setWaTo,
    waMessage,
    setWaMessage,
    waTemplate,
    setWaTemplate,
    waTemplates,
    handleLoadTemplates,
    handleSendWhatsApp,
    applyWhatsAppPreset,
    leads,
    leadForm,
    setLeadForm,
    savingLead,
    handleCreateLead,
    handleUpdateLeadStatus,
  } = squadia;

  const [search, find] = useState("");
  const [filter, choose] = useState("");
  const visible = leads.filter(
    (l) =>
      (!filter || l.status === filter) &&
      [l.name, l.phone, l.email, l.source].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="space-y-6">
      <div className={CARD_CLS}>
        <div className="mb-3">
          <h2 className="text-lg font-semibold">{tr("Contatos e vendas")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "Atualize o andamento de cada contato. Ao fechar uma venda, confirme o valor para incluí-la nos resultados.",
            )}
          </p>
        </div>
        {squadia.leadError && (
          <p role="alert">
            {tr("Falha ao atualizar contatos.")}{" "}
            <Button onClick={() => void squadia.loadLeads()}>{tr("Tentar novamente")}</Button>
          </p>
        )}
        <div className="mb-4 flex gap-2 flex-wrap">
          <input
            className={INPUT_CLS + " flex-1 basis-52"}
            type="search"
            aria-label={tr("Buscar contatos")}
            placeholder={tr("Buscar por nome, telefone ou e-mail")}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <select
            aria-label={tr("Filtrar por etapa")}
            className="rounded-lg border p-2 text-sm bg-background"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">{tr("Todas as etapas")}</option>
            {LEAD_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {tr(o.label)}
              </option>
            ))}
          </select>
          <Button variant="outline" onClick={() => void squadia.loadLeads()}>
            {tr("Atualizar")}
          </Button>
        </div>
        <details className="mb-3">
          <summary>{tr("Adicionar contato")}</summary>
          <form
            onSubmit={(e) => void handleCreateLead(e)}
            className="mb-4 grid grid-cols-1 gap-2 md:grid-cols-5 md:items-end"
          >
            <div>
              <label className={LABEL_CLS}>{tr("Nome")}</label>
              <input
                className={INPUT_CLS}
                placeholder={tr("Nome do contato")}
                aria-label={tr("Nome")}
                value={leadForm.name}
                onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("WhatsApp")}</label>
              <input
                className={INPUT_CLS}
                placeholder="(11) 99999-8888"
                aria-label={tr("WhatsApp")}
                value={leadForm.phone}
                onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("E-mail")}</label>
              <input
                className={INPUT_CLS}
                type="email"
                placeholder="lead@email.com"
                aria-label={tr("E-mail")}
                value={leadForm.email}
                onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Mensagem / interesse")}</label>
              <input
                className={INPUT_CLS}
                placeholder={tr("Quer saber sobre...")}
                aria-label={tr("Mensagem")}
                value={leadForm.message}
                onChange={(e) => setLeadForm({ ...leadForm, message: e.target.value })}
              />
            </div>
            <Button type="submit" disabled={savingLead}>
              {savingLead ? tr("Salvando...") : tr("Salvar contato")}
            </Button>
          </form>
        </details>

        {visible.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {squadia.leadError
              ? ""
              : leads.length
                ? tr("Nenhum contato encontrado. Revise os filtros.")
                : tr("Adicione o primeiro contato ou receba cadastros da sua página.")}
          </p>
        ) : (
          <div
            className="agency-list overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label={tr("Contatos e vendas")}
          >
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{tr("Nome")}</th>
                  <th className="py-2 pr-3">{tr("Contato")}</th>
                  <th className="py-2 pr-3">{tr("Origem")}</th>
                  <th className="py-2 pr-3">{tr("Recebido")}</th>
                  <th className="py-2">{tr("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((lead) => (
                  <tr key={lead.id} className="border-b border-border/60">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{lead.name || "Sem nome"}</div>
                      {lead.message && <div className="text-xs text-muted-foreground">{lead.message}</div>}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {lead.phone && <div>{lead.phone}</div>}
                      {lead.email && <div className="text-muted-foreground">{lead.email}</div>}
                    </td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">
                      {lead.source}
                      <select
                        className="block mt-1 max-w-44 rounded border bg-background p-1"
                        aria-label={tr("Campanha de origem") + " " + (lead.name || lead.id)}
                        value={lead.attribution?.campaignId ?? ""}
                        onChange={(e) =>
                          void handleUpdateLeadStatus(lead.id, lead.status, undefined, e.target.value)
                        }
                      >
                        <option value="">{tr("Sem atribuição")}</option>
                        {lead.attribution?.campaignId &&
                          !squadia.metaCampaigns.some((c) => c.id === lead.attribution?.campaignId) && (
                            <option value={lead.attribution.campaignId}>{lead.attribution.campaignId}</option>
                          )}
                        {squadia.metaCampaigns.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {lead.attribution?.variant && (
                        <span>
                          {tr("Variante")} {lead.attribution.variant}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">
                      {new Date(lead.createdAt).toLocaleString("pt-BR")}
                    </td>
                    <td className="py-2">
                      <select
                        aria-label={`Etapa de ${lead.name || lead.id}`}
                        className="rounded-lg border border-input bg-background px-2 py-1 text-xs"
                        value={lead.status}
                        onChange={(e) => {
                          const status = e.target.value as LeadStatus;
                          if (
                            lead.status === "ganho" &&
                            lead.sale &&
                            !window.confirm(tr("Retirar esta venda dos resultados?"))
                          )
                            return;
                          void handleUpdateLeadStatus(lead.id, status);
                        }}
                      >
                        {LEAD_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {tr(opt.label)}
                          </option>
                        ))}
                      </select>
                      {lead.status === "ganho" && (
                        <form
                          key={lead.sale?.cents ?? 0}
                          className="mt-2 flex flex-wrap items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const cents = Math.round(
                              Number(new FormData(e.currentTarget).get("amount")) * 100,
                            );
                            void handleUpdateLeadStatus(lead.id, "ganho", cents);
                          }}
                        >
                          <label className="text-xs">
                            {tr("Venda em R$")}
                            <input
                              className="block w-28 rounded border bg-background p-1"
                              name="amount"
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              defaultValue={lead.sale && !lead.sale.voidedAt ? lead.sale.cents / 100 : ""}
                            />
                          </label>
                          <Button size="sm" type="submit">
                            {lead.sale && !lead.sale.voidedAt ? tr("Atualizar") : tr("Confirmar venda")}
                          </Button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <details className={CARD_CLS}>
        <summary>{tr("Mensagens e modelos do WhatsApp")}</summary>{" "}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <form onSubmit={(e) => void handleSendWhatsApp(e)} className={`${CARD_CLS} space-y-3`}>
            <h2 className="text-base font-semibold">{tr("Enviar Mensagem no WhatsApp")}</h2>
            <div>
              <label className={LABEL_CLS}>{tr("Número com DDD")}</label>
              <input
                className={INPUT_CLS}
                required
                placeholder="(11) 99999-8888"
                value={waTo}
                onChange={(e) => setWaTo(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["boas-vindas", "d1", "d3", "d7"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyWhatsAppPreset(key)}
                  className="squadia-brand-pill rounded-full px-2.5 py-1 text-xs font-medium"
                >
                  {key === "boas-vindas" ? tr("Boas-vindas") : `Follow-up ${key.toUpperCase()}`}
                </button>
              ))}
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Mensagem")}</label>
              <textarea
                className={INPUT_CLS}
                rows={4}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                placeholder={tr("Digite sua mensagem...")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Template aprovado Meta (opcional)")}</label>
              <input
                className={INPUT_CLS}
                placeholder="hello_world"
                value={waTemplate}
                onChange={(e) => setWaTemplate(e.target.value)}
              />
            </div>
            <Button type="submit">{tr("Enviar pelo WhatsApp")}</Button>
          </form>

          <div className={`${CARD_CLS} space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">{tr("Templates Aprovados (Cloud API)")}</h2>
              <Button variant="outline" size="sm" onClick={() => void handleLoadTemplates()}>
                {tr("Carregar")}
              </Button>
            </div>
            {waTemplates.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {tr("Configure o WABA ID em Conexões para listar os templates aprovados da Meta.")}
              </p>
            ) : (
              <ul className="space-y-2 text-xs">
                {waTemplates.map((tpl) => (
                  <li
                    key={`${tpl.name}-${tpl.language}`}
                    className="flex items-center justify-between border-b border-border/60 pb-2"
                  >
                    <span className="font-medium">{tpl.name}</span>
                    <span className="text-muted-foreground">
                      {tpl.status} · {tpl.language}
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
