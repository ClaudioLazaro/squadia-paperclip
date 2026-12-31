import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useSquadiaText } from "@/i18n/squadia-text";
import {
  squadiaApi,
  type AgencyExperiment,
  type AgencyExperimentEvaluation,
} from "@/api/squadia";
import { CARD_CLS, INPUT_CLS } from "./constants";

const DECISION_LABELS: Record<string, string> = {
  not_started: "Não iniciado",
  collecting: "Coletando dados",
  winner: "Vencedor identificado",
  no_difference: "Sem diferença estatística",
  inconclusive: "Inconclusivo",
  invalid: "Inválido",
};

const METRIC_LABELS: Record<string, string> = {
  sale_rate: "Taxa de venda",
  qualified_rate: "Taxa de qualificação",
  revenue_per_contact: "Receita líquida por contato",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  running: "Em andamento",
  stopped: "Encerrado",
  completed: "Concluído",
};

export function ExperimentsPanel() {
  const tr = useSquadiaText();
  const [experiments, setExperiments] = useState<AgencyExperiment[]>([]);
  const [evaluations, setEvaluations] = useState<Record<string, AgencyExperimentEvaluation>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    hypothesis: "",
    metric: "sale_rate",
    page: "",
    controlLabel: "Controle",
    controlWeight: "50",
    variantLabel: "Variante",
    variantWeight: "50",
    minSample: "20",
    minDays: "7",
    maxDays: "30",
    confidence: "95",
    minLift: "5",
  });

  const load = useCallback(async () => {
    try {
      const response = await squadiaApi.listExperiments();
      setExperiments(response.experiments);
      const entries = await Promise.all(
        response.experiments.map(async (experiment) => {
          try {
            const result = await squadiaApi.evaluateExperiment(experiment.id);
            return [experiment.id, result.evaluation] as const;
          } catch {
            return null;
          }
        }),
      );
      setEvaluations(Object.fromEntries(entries.filter((entry): entry is readonly [string, AgencyExperimentEvaluation] => entry !== null)));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    const controlWeight = Number(form.controlWeight);
    const variantWeight = Number(form.variantWeight);
    setBusy(true);
    try {
      await squadiaApi.createExperiment({
        name: form.name.trim(),
        hypothesis: form.hypothesis.trim(),
        primaryMetric: form.metric,
        page: form.page.trim() || null,
        variants: [
          { key: "controle", label: form.controlLabel.trim(), isControl: true, weightPercent: controlWeight },
          { key: "variante", label: form.variantLabel.trim(), isControl: false, weightPercent: variantWeight },
        ],
        minimumSamplePerVariant: Number(form.minSample),
        minimumDays: Number(form.minDays),
        maximumDays: Number(form.maxDays),
        confidenceThreshold: Number(form.confidence) / 100,
        minimumRelativeLift: Number(form.minLift) / 100,
      });
      setOpen(false);
      setForm({ ...form, name: "", hypothesis: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function action(id: string, actionName: "start" | "stop" | "complete") {
    setBusy(true);
    try {
      if (actionName === "start") await squadiaApi.startExperiment(id);
      else if (actionName === "stop") {
        const reason = window.prompt(tr("Motivo para encerrar o experimento")) ?? "";
        if (!reason.trim()) {
          setBusy(false);
          return;
        }
        await squadiaApi.stopExperiment(id, reason.trim());
      } else await squadiaApi.completeExperiment(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function metricValue(metric: AgencyExperiment["primaryMetric"], value: number | null): string {
    if (value === null) return "—";
    if (metric === "revenue_per_contact") return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    return (value * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
  }

  function pct(value: number | null): string {
    return value === null ? "—" : (value * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
  }

  return (
    <section className={CARD_CLS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{tr("Experimentos controlados (A/B)")}</h2>
          <p className="text-xs text-muted-foreground">
            {tr("Hipótese, controle, variante, métrica, amostra mínima, período e critérios de parada definidos antes de declarar vencedor.")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setOpen((value) => !value)}>
            {open ? tr("Fechar") : tr("Novo experimento")}
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>{tr("Atualizar")}</Button>
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}

      {open && (
        <form className="mt-3 space-y-3 rounded-lg border p-3" onSubmit={(event) => void create(event)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              {tr("Nome")}
              <input className={INPUT_CLS} required minLength={2} maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Métrica principal")}
              <select className={INPUT_CLS} value={form.metric} onChange={(event) => setForm({ ...form, metric: event.target.value })}>
                {Object.entries(METRIC_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{tr(label)}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            {tr("Hipótese testável")}
            <textarea className={INPUT_CLS} rows={2} required minLength={8} value={form.hypothesis} onChange={(event) => setForm({ ...form, hypothesis: event.target.value })} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              {tr("Controle")}
              <input className={INPUT_CLS} required value={form.controlLabel} onChange={(event) => setForm({ ...form, controlLabel: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Peso controle (%)")}
              <input className={INPUT_CLS} type="number" min={1} max={99} required value={form.controlWeight} onChange={(event) => setForm({ ...form, controlWeight: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Página / filtro (opcional)")}
              <input className={INPUT_CLS} value={form.page} onChange={(event) => setForm({ ...form, page: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Variante")}
              <input className={INPUT_CLS} required value={form.variantLabel} onChange={(event) => setForm({ ...form, variantLabel: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Peso variante (%)")}
              <input className={INPUT_CLS} type="number" min={1} max={99} required value={form.variantWeight} onChange={(event) => setForm({ ...form, variantWeight: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Amostra mínima por variante")}
              <input className={INPUT_CLS} type="number" min={2} required value={form.minSample} onChange={(event) => setForm({ ...form, minSample: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Dias mínimos")}
              <input className={INPUT_CLS} type="number" min={1} required value={form.minDays} onChange={(event) => setForm({ ...form, minDays: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Dias máximos")}
              <input className={INPUT_CLS} type="number" min={1} required value={form.maxDays} onChange={(event) => setForm({ ...form, maxDays: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Confiança mínima (%)")}
              <input className={INPUT_CLS} type="number" min={80} max={99.9} step="0.1" required value={form.confidence} onChange={(event) => setForm({ ...form, confidence: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Lift relativo mínimo (%)")}
              <input className={INPUT_CLS} type="number" min={0} step="0.1" required value={form.minLift} onChange={(event) => setForm({ ...form, minLift: event.target.value })} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            {tr("Os pesos precisam somar 100%. As variantes são reconhecidas pela etiqueta registrada em attribution.variant nos contatos.")}
          </p>
          <Button type="submit" size="sm" disabled={busy}>{busy ? tr("Salvando…") : tr("Criar experimento")}</Button>
        </form>
      )}

      {loading ? (
        <p role="status" className="mt-3 text-xs text-muted-foreground">{tr("Carregando experimentos…")}</p>
      ) : experiments.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {tr("Nenhum experimento ainda. Crie um teste com hipótese, amostra e critério de parada antes de comparar variantes.")}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {experiments.map((experiment) => {
            const evaluation = evaluations[experiment.id];
            return (
              <article key={experiment.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <strong className="text-sm break-words">{experiment.name}</strong>
                    <div className="text-xs text-muted-foreground">
                      {tr(STATUS_LABELS[experiment.status])} · {tr(METRIC_LABELS[experiment.primaryMetric])} · {experiment.variants.map((variant) => `${variant.label} ${variant.weightPercent}%`).join(" vs ")}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {experiment.status === "draft" && (
                      <Button size="sm" disabled={busy} onClick={() => void action(experiment.id, "start")}>{tr("Iniciar")}</Button>
                    )}
                    {experiment.status === "running" && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void action(experiment.id, "stop")}>{tr("Encerrar")}</Button>
                    )}
                    {(evaluation?.decision === "winner" || evaluation?.decision === "no_difference") && experiment.status !== "completed" && (
                      <Button size="sm" disabled={busy} onClick={() => void action(experiment.id, "complete")}>{tr("Concluir com resultado")}</Button>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-sm">{experiment.hypothesis}</p>
                {evaluation && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <strong>{tr("Resultado")}: {tr(DECISION_LABELS[evaluation.decision] ?? evaluation.decision)}</strong>
                      <span className="text-xs text-muted-foreground">
                        {evaluation.elapsedDays} {tr("dias decorridos")} · {tr("amostra mínima")} {evaluation.minimumSampleReached ? tr("atingida") : tr("pendente")} · {tr("período mínimo")} {evaluation.minimumDaysReached ? tr("atingido") : tr("pendente")}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b text-muted-foreground">
                          <tr>
                            <th className="py-1 pr-2">{tr("Variante")}</th>
                            <th className="py-1 pr-2">{tr("Contatos")}</th>
                            <th className="py-1 pr-2">{tr("Vendas")}</th>
                            <th className="py-1 pr-2">{tr("Métrica")}</th>
                            <th className="py-1 pr-2">Lift</th>
                            <th className="py-1">Confiança</th>
                          </tr>
                        </thead>
                        <tbody>
                          {evaluation.variants.map((variant) => (
                            <tr key={variant.key} className="border-b border-border/50">
                              <td className="py-1 pr-2 font-medium">{variant.label}{variant.isControl ? ` (${tr("controle")})` : ""}{variant.isWinner ? " ★" : ""}</td>
                              <td className="py-1 pr-2">{variant.contacts}</td>
                              <td className="py-1 pr-2">{variant.sales}</td>
                              <td className="py-1 pr-2">{metricValue(experiment.primaryMetric, variant.metricValue)}</td>
                              <td className="py-1 pr-2">{pct(variant.liftVsControl)}</td>
                              <td className="py-1">{pct(variant.confidenceVsControl)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="rounded-lg border border-dashed p-2 text-xs">
                      <p><strong>{tr("Recomendação")}:</strong> {evaluation.recommendation.reason}</p>
                      <p className="mt-1"><strong>{tr("Risco")}:</strong> {evaluation.recommendation.risk}</p>
                      {evaluation.recommendation.evidence.length > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer font-medium">{tr("Evidências")}</summary>
                          <ul className="mt-1 space-y-1">
                            {evaluation.recommendation.evidence.map((line, index) => (
                              <li key={index}>• {line}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
