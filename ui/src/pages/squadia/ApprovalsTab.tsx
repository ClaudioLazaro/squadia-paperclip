import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSquadiaText } from "@/i18n/squadia-text";
import { squadiaApi, type AgencyApproval } from "@/api/squadia";
import { CARD_CLS, formatBRL } from "./constants";

const STATUS_LABELS: Record<AgencyApproval["status"], string> = {
  pending: "Aguardando decisão",
  approved: "Aprovada",
  rejected: "Rejeitada",
  changes_requested: "Ajustes solicitados",
  invalidated: "Invalidada",
  expired: "Expirada",
  cancelled: "Cancelada",
};

const TYPE_LABELS: Record<string, string> = {
  strategy: "Estratégia / plano",
  budget: "Orçamento",
  creative: "Criativo",
  video: "Vídeo",
  landing: "Landing page",
  publication: "Publicação",
  campaign_activation: "Ativação de campanha",
  spend_change: "Alteração de gasto",
  automation: "Automação",
  deliverable: "Entregável",
};

function statusTone(status: AgencyApproval["status"]): string {
  if (status === "pending" || status === "changes_requested") return "squadia-badge-pending";
  if (status === "approved") return "squadia-badge-published";
  if (status === "invalidated" || status === "rejected" || status === "expired") return "bg-destructive/10 text-destructive";
  return "bg-muted text-muted-foreground";
}

export function ApprovalsTab() {
  const tr = useSquadiaText();
  const [approvals, setApprovals] = useState<AgencyApproval[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
  const [comparison, setComparison] = useState<Array<{ field: string; left: unknown; right: unknown }> | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await squadiaApi.listApprovals();
      setApprovals(response.approvals);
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

  const visible = useMemo(
    () => approvals.filter((approval) => filter === "all" || approval.status === "pending" || approval.status === "changes_requested"),
    [approvals, filter],
  );
  const pendingCount = approvals.filter((approval) => approval.status === "pending" || approval.status === "changes_requested").length;

  async function decide(approval: AgencyApproval, decision: "approve" | "reject" | "request_changes" | "cancel") {
    let note: string | undefined;
    if (decision === "approve") {
      const changeNote = approval.type === "strategy" ? window.prompt(tr("Observação da aprovação (opcional)")) : undefined;
      if (changeNote === null) return;
      note = changeNote || undefined;
    } else {
      const message =
        decision === "request_changes"
          ? tr("Descreva o ajuste solicitado")
          : decision === "reject"
            ? tr("Motivo da rejeição")
            : tr("Motivo do cancelamento");
      const value = window.prompt(message);
      if (!value?.trim()) return;
      note = value.trim();
    }
    setBusyId(approval.id);
    try {
      await squadiaApi.decideApproval(approval.id, decision, note);
      setComparison(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function invalidate(approval: AgencyApproval) {
    const reason = window.prompt(tr("Motivo da invalidação"));
    if (!reason?.trim()) return;
    setBusyId(approval.id);
    try {
      await squadiaApi.invalidateApproval(approval.id, reason.trim());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function submitComment(approvalId: string) {
    if (!comment.trim()) return;
    setBusyId(approvalId);
    try {
      await squadiaApi.commentApproval(approvalId, comment.trim());
      setComment("");
      setCommentFor(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function compare() {
    if (!compareLeft || !compareRight || compareLeft === compareRight) return;
    try {
      const result = await squadiaApi.compareApprovals(compareLeft, compareRight);
      setComparison(result.differences);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-5">
      <section className={CARD_CLS}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tr("Central de aprovações")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr(
                "Revise versão, objetivo, impacto, custo, prazo e condições antes de aprovar. Mudanças no recurso invalidam aprovações anteriores.",
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant={filter === "pending" ? "default" : "outline"} size="sm" onClick={() => setFilter("pending")}>
              {tr("Pendentes")} · {pendingCount}
            </Button>
            <Button variant={filter === "all" ? "default" : "outline"} size="sm" onClick={() => setFilter("all")}>
              {tr("Todas")}
            </Button>
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
              {tr("Atualizar")}
            </Button>
          </div>
        </div>

        {approvals.length >= 2 && (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t pt-4">
            <label className="text-xs">
              {tr("Comparar A")}
              <select
                className="mt-1 block rounded-lg border bg-background p-2 text-sm"
                value={compareLeft}
                onChange={(event) => setCompareLeft(event.target.value)}
              >
                <option value="">{tr("Selecione")}</option>
                {approvals.map((approval) => (
                  <option key={approval.id} value={approval.id}>
                    {approval.title} · v{approval.version} · {STATUS_LABELS[approval.status]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              {tr("Comparar B")}
              <select
                className="mt-1 block rounded-lg border bg-background p-2 text-sm"
                value={compareRight}
                onChange={(event) => setCompareRight(event.target.value)}
              >
                <option value="">{tr("Selecione")}</option>
                {approvals.map((approval) => (
                  <option key={approval.id} value={approval.id}>
                    {approval.title} · v{approval.version} · {STATUS_LABELS[approval.status]}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" size="sm" disabled={!compareLeft || !compareRight || compareLeft === compareRight} onClick={() => void compare()}>
              {tr("Comparar")}
            </Button>
            {comparison && (
              <div className="w-full overflow-x-auto">
                {comparison.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{tr("Sem diferenças nos campos comparados.")}</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-muted-foreground">
                        <th className="py-1 pr-2">{tr("Campo")}</th>
                        <th className="py-1 pr-2">A</th>
                        <th className="py-1">B</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.map((diff) => (
                        <tr key={diff.field} className="border-b border-border/50">
                          <td className="py-1 pr-2 font-medium">{diff.field}</td>
                          <td className="py-1 pr-2 break-words">{JSON.stringify(diff.left)}</td>
                          <td className="py-1 break-words">{JSON.stringify(diff.right)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      </section>

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">{tr("Carregando aprovações…")}</p>
      ) : visible.length === 0 ? (
        <section className={CARD_CLS}>
          <p className="text-sm text-muted-foreground">
            {filter === "pending"
              ? tr("Nenhuma aprovação pendente. Planos, orçamentos, publicações e criativos aparecerão aqui antes de qualquer efeito externo.")
              : tr("Nenhuma aprovação registrada ainda.")}
          </p>
        </section>
      ) : (
        visible.map((approval) => {
          const canDecide = approval.status === "pending" || approval.status === "changes_requested";
          const busy = busyId === approval.id;
          return (
            <article key={approval.id} className={`${CARD_CLS} space-y-3`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold break-words">{approval.title}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusTone(approval.status)}`}>
                      {tr(STATUS_LABELS[approval.status])}
                    </span>
                    <span className="text-xs text-muted-foreground">v{approval.version}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr(TYPE_LABELS[approval.type] ?? approval.type)} · {approval.resourceType}:{approval.resourceId}
                  </p>
                </div>
                {approval.costCents !== null && (
                  <strong className="text-sm">
                    {formatBRL(approval.costCents / 100)} {approval.currency !== "BRL" ? approval.currency : ""}
                  </strong>
                )}
              </div>

              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div><span className="text-muted-foreground">{tr("Objetivo")}: </span>{approval.objective || "—"}</div>
                <div><span className="text-muted-foreground">{tr("Impacto")}: </span>{approval.impact || "—"}</div>
                <div><span className="text-muted-foreground">{tr("Responsável")}: </span>{approval.ownerAgentKey || approval.ownerAgentId || tr("Operador local")}</div>
                <div><span className="text-muted-foreground">{tr("Prazo")}: </span>{approval.deadline ? new Date(approval.deadline).toLocaleString("pt-BR") : "—"}</div>
              </div>

              {(Object.keys(approval.preview).length > 0 || Object.keys(approval.conditions).length > 0) && (
                <div className="grid gap-3 md:grid-cols-2">
                  {Object.keys(approval.preview).length > 0 && (
                    <details open>
                      <summary className="cursor-pointer text-sm font-medium">{tr("Prévia e diferenças")}</summary>
                      <pre className="mt-2 max-h-56 overflow-auto rounded-lg border bg-muted/40 p-2 text-xs whitespace-pre-wrap break-words">
                        {JSON.stringify(approval.preview, null, 2)}
                      </pre>
                    </details>
                  )}
                  {Object.keys(approval.conditions).length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-sm font-medium">{tr("Condições aprovadas")}</summary>
                      <pre className="mt-2 max-h-56 overflow-auto rounded-lg border bg-muted/40 p-2 text-xs whitespace-pre-wrap break-words">
                        {JSON.stringify(approval.conditions, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              )}

              {approval.invalidationReason && (
                <p className="text-xs text-destructive">{tr("Inválida porque")}: {approval.invalidationReason}</p>
              )}
              {approval.consumedAt && (
                <p className="text-xs text-muted-foreground">
                  {tr("Utilizada em")} {new Date(approval.consumedAt).toLocaleString("pt-BR")} · {approval.consumedBy}
                </p>
              )}

              {canDecide && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => void decide(approval, "approve")}>
                    {tr("Aprovar")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void decide(approval, "request_changes")}>
                    {tr("Solicitar ajustes")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void decide(approval, "reject")}>
                    {tr("Rejeitar")}
                  </Button>
                </div>
              )}
              {!canDecide && (approval.status === "pending" || approval.status === "approved") && !approval.consumedAt && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void invalidate(approval)}>
                    {tr("Invalidar")}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void decide(approval, "cancel")}>
                    {tr("Cancelar")}
                  </Button>
                </div>
              )}

              <div className="space-y-2 border-t pt-3">
                {approval.decisions.length > 0 && (
                  <ul className="space-y-1 text-xs">
                    {approval.decisions.map((decision, index) => (
                      <li key={`${decision.at}-${index}`}>
                        <strong>{decision.decision}</strong> · {decision.actor} · {new Date(decision.at).toLocaleString("pt-BR")}
                        {decision.note ? ` · ${decision.note}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                {approval.comments.length > 0 && (
                  <ul className="space-y-1 text-xs">
                    {approval.comments.map((entry) => (
                      <li key={entry.id} className="rounded border p-2">
                        <strong>{entry.author}</strong> · {new Date(entry.createdAt).toLocaleString("pt-BR")}
                        <div className="break-words">{entry.body}</div>
                      </li>
                    ))}
                  </ul>
                )}
                {commentFor === approval.id ? (
                  <form
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitComment(approval.id);
                    }}
                  >
                    <textarea
                      className="w-full rounded-lg border bg-background p-2 text-sm"
                      rows={2}
                      maxLength={4000}
                      aria-label={tr("Comentário")}
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={busy || !comment.trim()}>{tr("Comentar")}</Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setCommentFor(null)}>{tr("Cancelar")}</Button>
                    </div>
                  </form>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => { setCommentFor(approval.id); setComment(""); }}>
                    {tr("Adicionar comentário")}
                  </Button>
                )}
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}
