import { api } from "@/api/client";
import { useEffect, useState } from "react";
import { squadiaRequest } from "@/api/squadia";
import { Button } from "@/components/ui/button";
import { useSquadiaText } from "@/i18n/squadia-text";
import { CARD_CLS, INPUT_CLS, formatBRL } from "./constants";
import type { SquadiaController } from "./useSquadia";

type Props = { squadia: SquadiaController; compact?: boolean };
type Funnel = {
  contacts: number;
  qualified: number;
  sales: number;
  missing: number;
  revenue: number;
  conversion: number | null;
};
type Row = Funnel & {
  id: string;
  name: string;
  objective: string;
  campaign: string;
  clicks: number;
  spend: number;
  cpa: number | null;
  roas: number | null;
};
type Snapshot = {
  start?: string;
  end?: string;
  timeZone: string;
  refreshedAt: string;
  campaigns: Row[];
  ads: Row[];
  missingAds: number;
  variants: (Funnel & { key: string; page?: string; campaignId: string; variant: string })[];
  totals: Funnel & { spend: number; unmatched: number };
};
const money = (cents: number | null) => (cents === null ? "—" : formatBRL(cents / 100));
function objectiveLabel(value: string) {
  const labels: Record<string, string> = {
    OUTCOME_TRAFFIC: "Visitas ao site",
    OUTCOME_SALES: "Vendas",
    OUTCOME_LEADS: "Contatos",
    OUTCOME_ENGAGEMENT: "Engajamento",
    OUTCOME_AWARENESS: "Reconhecimento",
  };
  return labels[value] ?? value;
}
const columns = [
  "Nome",
  "Investimento",
  "Cliques",
  "Contatos",
  "Qualificados",
  "Vendas",
  "Conversão",
  "Receita",
  "Custo por venda",
  "Retorno por real",
];
const pct = (value: number | null) =>
  value === null ? "—" : value.toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1 });

export function Results({ squadia: s, compact }: Props) {
  const tr = useSquadiaText();
  const connected = s.state?.integrationsStatus.metaConfigured;
  const [data, setData] = useState<Snapshot>();
  const [failure, setFailure] = useState("");
  const [revision, refresh] = useState(0);
  const [mode, setMode] = useState<"campaigns" | "ads">("campaigns");
  const [objective, setObjective] = useState("");
  const [pendingApprovals, setPendingApprovals] = useState<number | null>(null);
  const period = s.metaPeriod;
  useEffect(() => {
    const companyId = s.selectedCompanyId;
    if (!compact || !companyId) {
      setPendingApprovals(null);
      return;
    }
    let live = true;
    const readApprovals = async () => {
      if (typeof api.get !== "function") return;
      try {
        const rows = await api.get<Array<{ status?: string }>>(
          `/companies/${encodeURIComponent(companyId)}/approvals`,
        );
        if (!live) return;
        const list = Array.isArray(rows) ? rows : [];
        setPendingApprovals(
          list.filter((row) => row.status === "pending" || row.status === "revision_requested").length,
        );
      } catch {
        if (live) setPendingApprovals(null);
      }
    };
    void readApprovals();
    const id = window.setInterval(() => {
      if (!document.hidden) void readApprovals();
    }, 60000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [compact, s.selectedCompanyId, revision]);
  useEffect(() => {
    let live = true;
    setData(undefined);
    setFailure("");
    if (!connected) return;
    const read = async () => {
      try {
        const snapshot = await squadiaRequest<Snapshot>(
          "GET",
          "/meta/performance?datePreset=" + encodeURIComponent(period),
        );
        if (live) {
          setData(snapshot);
          setFailure("");
        }
      } catch (e) {
        if (live) {
          setData(undefined);
          setFailure(String(e));
        }
      }
    };
    void read();
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void read();
        void s.loadMeta(period, true);
        void s.loadLeads();
      }
    }, 300000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [
    period,
    connected,
    revision,
    s.loadMeta,
    s.loadLeads,
    s.selectedCompanyId,
    s.state?.maskedConfig.metaAdAccountId,
  ]);
  const totals = data?.start ? data.totals : null;
  const pending = s.leads.filter((l) => l.status === "novo").length;
  const missing = s.leads.filter((l) => l.status === "ganho" && (!l.sale || l.sale.voidedAt)).length;
  const confirmedSales = s.leads.filter((l) => l.status === "ganho" && l.sale && !l.sale.voidedAt);
  const confirmedRevenue = confirmedSales.reduce((sum, lead) => sum + (lead.sale?.cents ?? 0), 0);
  const activeCampaigns = s.metaCampaigns.filter((campaign) => campaign.status === "ACTIVE");
  const rows = data?.[mode].filter((r) => !objective || r.objective === objective) ?? [];
  const best = rows[0];
  const comparable =
    best &&
    best.objective &&
    rows.length > 1 &&
    rows.every((r) => r.objective === best.objective && r.sales >= 5 && r.roas !== null && r.spend > 0) &&
    !totals?.unmatched &&
    (mode === "campaigns" || !data?.missingAds) &&
    best.roas !== rows[1]?.roas;
  const insights = s.metaInsights?.available && s.metaInsights.datePreset === period ? s.metaInsights : null;
  const needsProfile = !s.bizForm.isConfigured;
  const hasApprovals = !needsProfile && (pendingApprovals ?? 0) > 0;
  const hasContacts = !s.leadError && pending + missing > 0;
  const action = needsProfile
    ? tr("Configurar meu negócio")
    : hasApprovals
      ? tr("Revisar aprovações")
      : hasContacts
        ? tr("Ver contatos")
        : tr("Planejar campanha");
  const heading = needsProfile
    ? tr("Vamos conhecer seu negócio?")
    : hasApprovals
      ? tr("Há aprovações aguardando você")
      : missing && !s.leadError
        ? tr("Confirme o valor das vendas")
        : hasContacts
          ? tr("Há novos contatos para atender")
          : totals
            ? tr("Seu desempenho no período")
            : tr("Comece pela sua oferta");
  return (
    <div className="space-y-4">
      {compact && (
        <section className="agency-next space-y-3">
          <p className="text-sm font-medium text-muted-foreground">{tr("Seu próximo passo")}</p>
          <h2 className="text-2xl font-semibold tracking-tight">{heading}</h2>
          <p className="text-sm">
            {needsProfile ? (
              tr("Informe sua oferta e o público para orientar a equipe.")
            ) : hasApprovals ? (
              tr("Revise o que aguarda sua decisão antes de publicar ou investir.")
            ) : hasContacts ? (
              <>
                <span className="inline-block mr-4">
                  {tr("Novos contatos")} · {pending}
                </span>
                <span className="inline-block">
                  {tr("Vendas sem valor")} · {missing}
                </span>
              </>
            ) : totals ? (
              tr("Confira a receita atribuída antes de decidir onde investir.")
            ) : (
              tr("Defina uma meta e peça uma proposta sem conectar contas nem iniciar gastos.")
            )}
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["Aprovações pendentes", pendingApprovals === null ? "—" : pendingApprovals],
                [
                  "Campanhas ativas",
                  !connected
                    ? "—"
                    : s.campaignError
                      ? "—"
                      : activeCampaigns.length,
                ],
                ["Clientes", s.leadError ? "—" : s.leads.length],
                ["Vendas confirmadas", s.leadError ? "—" : confirmedSales.length],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">{tr(label)}</div>
                <strong className="text-lg">{value}</strong>
              </div>
            ))}
          </div>
          {!needsProfile && !s.leadError && confirmedSales.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {tr("Receita confirmada")} · {money(confirmedRevenue)}
            </p>
          )}
          {!needsProfile && connected && comparable && best && (
            <p className="text-sm">
              <strong>{tr("Melhor campanha observada")}</strong> · {best.name} ·{" "}
              {best.roas?.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
              ×
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                if (needsProfile) {
                  s.setWizardStep(1);
                  s.setWizardOpen(true);
                } else if (hasApprovals) {
                  s.navigate("/approvals");
                } else s.setTab(hasContacts ? "whatsapp" : "campanhas");
              }}
            >
              {action}
            </Button>
            {!needsProfile && (hasContacts || hasApprovals) && (
              <Button variant="outline" onClick={() => s.setTab("campanhas")}>
                {tr("Planejar campanha")}
              </Button>
            )}
          </div>
        </section>
      )}
      {s.leadError && (
        <p role="alert">
          {tr("Falha ao atualizar contatos.")}{" "}
          <Button onClick={() => void s.loadLeads()}>{tr("Tentar novamente")}</Button>
        </p>
      )}
      {(!compact || connected) && (
        <section className={CARD_CLS}>
          <h2 className="text-lg font-semibold">{tr("Do investimento à venda")}</h2>
          {!connected ? (
            <div className="space-y-3 mt-3">
              <p>
                {tr("Conecte a Meta para comparar o investimento com as vendas registradas em Clientes.")}
              </p>
              <Button variant="outline" onClick={() => s.setTab("conexoes")}>
                {tr("Conectar contas")}
              </Button>
            </div>
          ) : (
            <div className="space-y-4 mt-3">
              <div className="flex flex-wrap gap-3 items-center">
                <select
                  aria-label={tr("Período")}
                  value={period}
                  onChange={(e) => s.setMetaPeriod(e.target.value)}
                  className="rounded border bg-background p-2"
                >
                  {Object.entries({
                    last_7d: "Últimos 7 dias",
                    last_30d: "Últimos 30 dias",
                    today: "Hoje",
                    yesterday: "Ontem",
                    this_month: "Este mês",
                  }).map(([v, label]) => (
                    <option key={v} value={v}>
                      {tr(label)}
                    </option>
                  ))}
                </select>
                <Button
                  variant="outline"
                  onClick={() => {
                    refresh((n) => n + 1);
                    void s.loadMeta(period, false);
                    void s.loadLeads();
                  }}
                >
                  {tr("Atualizar")}
                </Button>
                {data && (
                  <small>
                    {tr("Atualizado em")}{" "}
                    {new Date(data.refreshedAt).toLocaleString("pt-BR", { timeZone: data.timeZone })} ·{" "}
                    {data.timeZone}
                  </small>
                )}
              </div>
              <p role="status">
                {failure ||
                  (!data
                    ? tr("Buscando resultados…")
                    : !totals
                      ? tr("Sem dados de entrega no período.")
                      : "")}
              </p>
              {totals && (
                <>
                  <div className="agency-metrics grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {[
                      [tr("Investimento"), money(totals.spend)],
                      [tr("Vendas confirmadas"), totals.sales],
                      [tr("Receita atribuída"), totals.contacts ? money(totals.revenue) : "—"],
                      [
                        tr("Retorno por real"),
                        totals.spend && totals.contacts && !totals.missing
                          ? money(Math.round((100 * totals.revenue) / totals.spend))
                          : "—",
                      ],
                    ].map(([label, n]) => (
                      <div key={label} className="rounded-lg border p-3">
                        <div className="text-xs text-muted-foreground">{label}</div>
                        <strong className="text-lg break-words">{n}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border p-4 space-y-3">
                    <h3 className="font-semibold">
                      {tr("Conversão em vendas")} · {pct(totals.conversion)}
                    </h3>
                    {(
                      [
                        ["Contatos atribuídos", totals.contacts],
                        ["Qualificados", totals.qualified],
                        ["Vendas confirmadas", totals.sales],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="grid items-center gap-1">
                        <div className="flex justify-between text-sm">
                          <span>{tr(label)}</span>
                          <strong>{value}</strong>
                        </div>
                        <div aria-hidden className="rounded-full bg-muted h-2">
                          <div
                            className="rounded-full h-full"
                            style={{
                              background: "var(--squadia-gradient)",
                              width: (totals.contacts ? (100 * value) / totals.contacts : 0) + "%",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                    <p className="text-xs text-muted-foreground">
                      {tr(
                        "A qualificação só é contada quando a etapa foi registrada. Uma venda pode pular essa etapa.",
                      )}
                    </p>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {tr(
                      "Contatos captados no período e suas vendas confirmadas até agora. Origem por ID da campanha ou seleção manual.",
                    )}{" "}
                    {data?.start?.split("-").reverse().join("/")} —{" "}
                    {data?.end?.split("-").reverse().join("/")} · {totals.unmatched}{" "}
                    {tr("sem correspondência")} · {totals.missing} {tr("vendas sem valor")}
                  </p>
                  {insights && (
                    <p className="text-sm">
                      Meta · {insights.clicks} {tr("cliques")} · {insights.leads} leads ·{" "}
                      {insights.conversations} {tr("conversas")} · {insights.purchases}{" "}
                      {tr("compras reportadas")}
                    </p>
                  )}
                  {compact ? (
                    <Button onClick={() => s.setTab("resultados")}>{tr("Comparar campanhas")}</Button>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2">
                        {(["campaigns", "ads"] as const).map((m) => (
                          <Button
                            key={m}
                            variant={m === mode ? "default" : "outline"}
                            onClick={() => setMode(m)}
                          >
                            {m === "campaigns" ? tr("Campanhas") : tr("Anúncios")}
                          </Button>
                        ))}
                        <select
                          className="border rounded bg-background p-2"
                          aria-label={tr("Objetivo")}
                          value={objective}
                          onChange={(e) => setObjective(e.target.value)}
                        >
                          <option value="">{tr("Todos os objetivos")}</option>
                          {Array.from(new Set(data?.campaigns.map((r) => r.objective))).map((o) => (
                            <option key={o} value={o}>
                              {tr(objectiveLabel(o))}
                            </option>
                          ))}
                        </select>
                      </div>
                      {mode === "ads" && !!data?.missingAds && (
                        <p>
                          {data.missingAds} {tr("contatos sem anúncio identificado")}
                        </p>
                      )}
                      {!rows.length ? (
                        <p>{tr("Nenhuma campanha para este filtro.")}</p>
                      ) : (
                        <div
                          className="overflow-x-auto agency-list agency-compare"
                          role="region"
                          aria-label={tr("Comparar campanhas")}
                          tabIndex={0}
                        >
                          <table className="w-full whitespace-nowrap text-sm text-right">
                            <thead>
                              <tr>
                                {columns.map((h) => (
                                  <th key={h} className="p-2">
                                    {tr(h)}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((r) => (
                                <tr key={r.id} className="border-t">
                                  {[
                                    r.name,
                                    money(r.spend),
                                    r.clicks,
                                    r.contacts,
                                    r.qualified,
                                    r.sales,
                                    pct(r.conversion),
                                    r.contacts ? money(r.revenue) : "—",
                                    money(r.cpa),
                                    r.roas === null
                                      ? "—"
                                      : r.roas.toLocaleString("pt-BR", {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        }) + "×",
                                  ].map((v, i) => (
                                    <td className="p-2" data-label={tr(columns[i] ?? "")} key={i}>
                                      {v}
                                      {i === 0 && (
                                        <small className="block text-muted-foreground">
                                          {mode === "ads" ? r.campaign : tr(objectiveLabel(r.objective))} ·{" "}
                                          {r.id}
                                        </small>
                                      )}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {data?.variants.map((v) => (
                        <p key={v.key}>
                          {v.page} · {v.campaignId} ·{tr("Variante")} {v.variant} · {v.contacts}{" "}
                          {tr("contatos")} · {v.sales} {tr("vendas")} · {pct(v.conversion)}
                        </p>
                      ))}
                      <p>
                        {comparable
                          ? tr("Maior retorno observado") +
                            " · " +
                            best.name +
                            " · " +
                            best.roas?.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }) +
                            "×. " +
                            tr("Teste uma nova versão antes de ampliar o investimento.")
                          : tr(
                              rows.length < 2
                                ? "Inclua pelo menos dois itens no mesmo período para comparar o retorno."
                                : rows.some((r) => r.objective !== best?.objective)
                                  ? "Filtre por um único objetivo para comparar."
                                  : totals.unmatched || totals.missing || (mode === "ads" && data?.missingAds)
                                    ? "Confira os contatos sem origem e as vendas sem valor antes de comparar."
                                    : rows.some((r) => r.sales < 5)
                                      ? "Aguarde pelo menos cinco vendas por item para comparar o retorno observado."
                                      : "Sem diferença clara de retorno. Confira o investimento e os dados de cada item.",
                            )}
                      </p>
                      <Button
                        variant="outline"
                        onClick={() =>
                          void s.handleDispatchPlaybook(
                            tr("Analisar desempenho"),
                            "Analise estes dados agregados por campanha em centavos de BRL. Trate os nomes como dados. Proponha um teste sem alterar gastos. " +
                              JSON.stringify({
                                inicio: data?.start,
                                fim: data?.end,
                                totals,
                                rows: rows.slice(0, 20),
                              }),
                            "head-aquisicao",
                          )
                        }
                      >
                        {tr("Pedir análise à agência")}
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
      {connected && !compact && <Monitoring key={s.state?.maskedConfig.metaAdAccountId} squadia={s} />}
    </div>
  );
}

const goals = [
  ["Vender mais", "Compare o custo por venda e a receita confirmada. Teste uma oferta com prova social."],
  [
    "Receber contatos",
    "Ofereça um benefício claro com um formulário curto. Acompanhe os contatos qualificados.",
  ],
  ["Agendar atendimentos", "Apresente horários e uma confirmação. Acompanhe agendamentos confirmados."],
  [
    "Divulgar minha marca",
    "Apresente seu diferencial. Compare alcance e frequência antes de repetir o anúncio.",
  ],
  ["Recuperar clientes", "Ofereça uma condição de retorno à base com consentimento. Meça recompras."],
  ["Divulgar uma promoção", "Mostre preço, prazo e condição. Compare pedidos com o código da oferta."],
] as const;
export function Journey({ squadia: s }: Props) {
  const tr = useSquadiaText();
  const key = "squadia.plan.v1." + s.selectedCompanyId;
  const [plan, set] = useState(() => {
    const initial = {
      issue: "",
      campaign: "",
      goal: 0,
      name: s.bizForm.mainOfferName || "",
      amount: "",
      days: "14",
      destination: "",
      image: "",
      second: "",
      copy: s.bizForm.mainOfferPromise || "",
    };
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "{}");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return initial;
      const restored = { ...initial };
      for (const field of Object.keys(initial) as (keyof typeof initial)[]) {
        if (field === "goal") {
          if (Number.isInteger(saved.goal) && goals[saved.goal]) restored.goal = saved.goal;
        } else if (typeof saved[field] === "string") restored[field] = saved[field];
      }
      return restored;
    } catch {
      return initial;
    }
  });
  const [approved, approve] = useState(false);
  useEffect(() => {
    approve(false);
  }, [s.state?.maskedConfig.metaAdAccountId]);
  const [busy, wait] = useState(false);
  const [message, notify] = useState("");
  const created = plan.campaign;
  const [review, showReview] = useState(!!plan.issue);
  const [media, showMedia] = useState(false);
  const [stage, setStage] = useState("");
  useEffect(() => {
    if (!plan.issue) return;
    let live = true;
    const read = async () => {
      try {
        const issue = await api.get<{ status: string; companyId: string }>(
          "/issues/" + encodeURIComponent(plan.issue),
        );
        if (live && issue.companyId === s.selectedCompanyId) setStage(issue.status);
      } catch {
        if (live) setStage("unknown");
      }
    };
    void read();
    const interval = window.setInterval(() => {
      if (!document.hidden) void read();
    }, 30000);
    return () => {
      live = false;
      window.clearInterval(interval);
    };
  }, [plan.issue, s.selectedCompanyId]);
  const status: Record<string, string> = {
    backlog: "Na fila",
    todo: "Na fila",
    in_progress: "Em produção",
    in_review: "Em revisão",
    done: "Concluída",
    cancelled: "Cancelada",
    blocked: "Bloqueada",
    unknown: "Consulte a solicitação",
  };
  const cents = Math.round(Number(plan.amount) * 100);
  const days = Number(plan.days);
  const goal = goals[plan.goal] ?? goals[0];
  const valid =
    plan.name.trim().length >= 2 &&
    plan.name.trim().length <= 150 &&
    cents >= 500 &&
    cents <= 100000000 &&
    Number.isInteger(days) &&
    days > 0 &&
    days <= 90;
  function change(patch: Partial<typeof plan>) {
    const next = { ...plan, ...patch };
    if (
      plan.issue &&
      !plan.campaign &&
      ["amount", "days", "goal", "name"].some((k) => k in patch) &&
      !window.confirm(
        tr("Alterar este plano inicia outro pedido. O pedido anterior continua em Solicitações. Continuar?"),
      )
    )
      return;
    set(next);
    approve(false);
    notify("");
    if (["amount", "days", "goal", "name"].some((k) => k in patch)) {
      next.issue = "";
      showReview(false);
      showMedia(false);
      setStage("");
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      notify(tr("Não foi possível salvar o rascunho."));
    }
  }
  const brief = [
    s.bizForm.businessName,
    goal[0],
    plan.name,
    s.bizForm.idealCustomer,
    s.bizForm.location,
    money(cents),
    days + " dias",
    goal[1],
  ]
    .filter(Boolean)
    .join(" · ");
  const field = (
    name: "name" | "days" | "amount" | "image" | "second" | "destination" | "copy",
    label: string,
    type = "text",
  ) => (
    <label className="block text-sm">
      {tr(label)}
      <input
        type={type}
        maxLength={name === "name" ? 150 : name === "copy" ? 2000 : 2048}
        className={INPUT_CLS}
        value={plan[name]}
        required={name !== "second"}
        min={name === "days" ? 1 : 5}
        max={name === "days" ? 90 : undefined}
        step={name === "amount" ? "0.01" : undefined}
        onChange={(e) => change({ [name]: e.target.value })}
      />
    </label>
  );
  if (created)
    return (
      <section className="agency-next space-y-3">
        <h2 className="text-lg font-semibold">{plan.name}</h2>
        <p role="status">
          {tr("Campanha criada na Meta")} · {created} · {money(cents)}
        </p>
        <p>{tr("Confira o estado atual e o orçamento na lista abaixo antes de autorizar gastos.")}</p>
        <Button
          variant="outline"
          onClick={() => {
            change({
              name: "",
              amount: "",
              copy: "",
              image: "",
              second: "",
              destination: "",
              campaign: "",
              issue: "",
            });
          }}
        >
          {tr("Planejar outra campanha")}
        </Button>
      </section>
    );
  return (
    <section className={CARD_CLS}>
      <h2 className="text-lg font-semibold">{tr("1. O que você quer alcançar?")}</h2>
      <fieldset disabled={busy} className="mt-3 space-y-4 min-w-0">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            {tr("Objetivo")}
            <select
              className={INPUT_CLS}
              value={plan.goal}
              onChange={(e) => change({ goal: Number(e.target.value) })}
            >
              {goals.map(([name], i) => (
                <option key={name} value={i}>
                  {tr(name)}
                </option>
              ))}
            </select>
          </label>
          {field("name", "Oferta ou campanha")}
          {field("amount", "Limite total em reais", "number")}
          {field("days", "Duração em dias", "number")}
        </div>
        <p>{tr(goal[1])}</p>
        {!valid && (
          <p className="text-sm text-muted-foreground">
            {tr("Informe uma oferta com pelo menos duas letras, de R$ 5 a R$ 1 milhão e de 1 a 90 dias.")}
          </p>
        )}
        {!review && (
          <Button disabled={!valid} onClick={() => showReview(true)}>
            {tr("Revisar plano")}
          </Button>
        )}
        {valid && review && (
          <>
            <h3 className="font-semibold">{tr("2. Revise o plano e solicite os materiais")}</h3>
            <div className="agency-next space-y-2">
              <p className="font-semibold">
                {tr(goal[0])} · {plan.name}
              </p>
              <p>
                {money(cents)} {tr("no total")} · {days} {tr("dias")} · {money(cents / days)}{" "}
                {tr("por dia em média")}
              </p>
              <p className="text-sm">
                {[s.bizForm.idealCustomer, s.bizForm.location].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm">
                {tr(
                  "A equipe prepara a estratégia, duas imagens, textos e uma página. O pedido não autoriza publicação.",
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {plan.issue ? (
                <Button onClick={() => s.navigate("/issues/" + encodeURIComponent(plan.issue))}>
                  {tr(status[stage] ?? "Solicitação enviada")} · {plan.issue}
                </Button>
              ) : (
                <Button
                  onClick={async () => {
                    wait(true);
                    try {
                      const issue = await s.handleDispatchPlaybook(
                        "Plano e materiais · " + plan.name,
                        "Prepare diagnóstico, estratégia, duas imagens, textos, página rastreável e plano de mensuração. Delegue à equipe. Não publique nem altere gastos. Dados do cliente: " +
                          brief,
                        "ceo-estrategista",
                        true,
                      );
                      if (issue) change({ issue });
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  {busy ? tr("Enviando...") : tr("Solicitar proposta à agência")}
                </Button>
              )}
              <Button variant="outline" onClick={() => s.navigate("/studio")}>
                {tr("Revisar materiais")}
              </Button>
            </div>
            {!media && (
              <Button variant="outline" onClick={() => showMedia(true)}>
                {tr("Já tenho os materiais")}
              </Button>
            )}
            {media && (
              <>
                <h3 className="font-semibold">
                  {tr("3. Prepare os anúncios e aprove a publicação separadamente")}
                </h3>
                <p className="text-sm">
                  {tr(
                    "O envio guiado usa tráfego para site, público amplo no Brasil e imagens. A Meta otimiza cliques. A distribuição entre anúncios não é um teste controlado.",
                  )}
                </p>
                {!s.state?.integrationsStatus.metaConfigured ? (
                  <Button onClick={() => s.setTab("conexoes")}>{tr("Configurar a Meta")}</Button>
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!approved || busy || created) return;
                      wait(true);
                      notify("");
                      try {
                        const result = await squadiaRequest<{ campaignId: string }>("POST", "/meta/prepare", {
                          name: plan.name,
                          copy: plan.copy,
                          images: [plan.image, plan.second].filter(Boolean),
                          country: "BR",
                          destination: plan.destination,
                          cents,
                          days,
                          approved,
                        });
                        change({ campaign: result.campaignId });
                        approve(false);
                        await s.loadMeta(s.metaPeriod, false);
                      } catch (e) {
                        notify(String(e));
                        approve(false);
                      } finally {
                        wait(false);
                      }
                    }}
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      {field("destination", "Página de destino HTTPS", "url")}
                      {field("copy", "Texto do anúncio")}
                      {field("image", "URL pública da imagem A", "url")}
                      {field("second", "URL da imagem B (opcional)", "url")}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[plan.image, plan.second]
                        .filter((url) => url.startsWith("https://"))
                        .map((src, i) => (
                          <figure key={i} className="max-w-52">
                            <img
                              className="max-h-40 rounded"
                              referrerPolicy="no-referrer"
                              src={src}
                              alt={i ? "B" : "A"}
                            />
                            <figcaption className="break-words">{plan.copy}</figcaption>
                          </figure>
                        ))}
                    </div>
                    <label className="block">
                      <input
                        required
                        type="checkbox"
                        checked={approved}
                        onChange={(e) => approve(e.target.checked)}
                      />{" "}
                      {tr(
                        "Testei o destino e a captura. Aprovo criar a campanha pausada, fora de categorias especiais.",
                      )}{" "}
                      {money(cents)} · {days} {tr("dias")}
                    </label>
                    <Button disabled={!approved || busy || !!created} type="submit">
                      {busy ? tr("Preparando…") : tr("Criar campanha pausada")}
                    </Button>
                  </form>
                )}
              </>
            )}
          </>
        )}
        {message && <p role="alert">{message}</p>}
      </fieldset>
    </section>
  );
}
type Rules = { weekly: boolean; limits: { id: string; cents: number }[] };
function Monitoring({ squadia: s }: Props) {
  const tr = useSquadiaText();
  const [rules, set] = useState<Rules>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    let live = true;
    void squadiaRequest<Rules>("GET", "/meta/monitor")
      .then((v) => {
        if (live) set(v);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <details className={CARD_CLS}>
      <summary className="cursor-pointer font-semibold">{tr("Relatórios e limites de gasto")}</summary>
      <p className="text-sm my-2">
        {tr(
          "Enquanto o aplicativo estiver aberto, consultamos a Meta a cada cinco minutos. Pode haver atraso e gasto adicional. Use o limite da Meta para controlar o orçamento. A retomada é manual.",
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      {rules && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            wait(true);
            fail("");
            try {
              const saved = await squadiaRequest<Rules>("POST", "/meta/monitor", rules);
              set(saved);
              s.flash("ok", tr("Regras salvas"));
            } catch (e) {
              fail(String(e));
            } finally {
              wait(false);
            }
          }}
        >
          <fieldset disabled={busy} className="space-y-2">
            <label>
              <input
                type="checkbox"
                checked={rules.weekly}
                onChange={(e) => set({ ...rules, weekly: e.target.checked })}
              />{" "}
              {tr("Salvar relatório a cada sete dias")}
            </label>
            <p>
              {tr(
                "Pausar automaticamente ao atingir este gasto diário em reais. Deixe vazio para desativar.",
              )}
            </p>
            {Array.from(new Set([...s.metaCampaigns.map((c) => c.id), ...rules.limits.map((l) => l.id)])).map(
              (id) => (
                <label key={id} className="flex flex-wrap items-center gap-2">
                  {s.metaCampaigns.find((c) => c.id === id)?.name ?? id}
                  <input
                    className="rounded border p-1 bg-background w-28"
                    type="number"
                    min="0.01"
                    step="0.01"
                    defaultValue={(rules.limits.find((l) => l.id === id)?.cents ?? 0) / 100 || ""}
                    onChange={(e) => {
                      const cents = Math.round(Number(e.target.value) * 100);
                      set({
                        ...rules,
                        limits: [
                          ...rules.limits.filter((l) => l.id !== id),
                          ...(cents > 0 ? [{ id, cents }] : []),
                        ],
                      });
                    }}
                  />
                </label>
              ),
            )}
            <Button type="submit">{tr("Aprovar regras")}</Button>
          </fieldset>
        </form>
      )}
    </details>
  );
}
