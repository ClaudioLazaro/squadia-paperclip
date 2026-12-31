import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useSquadiaText } from "@/i18n/squadia-text";
import {
  squadiaApi,
  type AgencyDeliverable,
  type AgencyObjective,
  type AgencyProject,
  type DeliverableType,
  type MetaCampaign,
  type PendingDeliverableReport,
} from "@/api/squadia";
import { CARD_CLS, INPUT_CLS, formatBRL } from "./constants";

const STATUS_LABELS: Record<AgencyProject["status"], string> = {
  draft: "Rascunho",
  awaiting_approval: "Aguardando aprovação",
  planned: "Planejado",
  active: "Em execução",
  paused: "Pausado",
  in_review: "Em revisão",
  completed: "Concluído",
  cancelled: "Cancelado",
};

const DELIVERABLE_TYPE_LABELS: Record<DeliverableType, string> = {
  briefing: "Briefing",
  research: "Pesquisa",
  strategy: "Estratégia",
  copy: "Copy",
  visual_direction: "Direção visual",
  creative: "Criativo (imagem)",
  video: "Vídeo",
  landing: "Landing page",
  media_plan: "Plano de mídia",
  tracking: "Rastreamento",
  report: "Relatório",
  recommendation: "Recomendação",
};

const DELIVERABLE_STATUS_LABELS: Record<AgencyDeliverable["status"], string> = {
  draft: "Rascunho",
  in_production: "Em produção",
  blocked: "Bloqueado",
  in_review: "Em revisão",
  changes_requested: "Ajustes solicitados",
  approved: "Aprovado",
  rejected: "Rejeitado",
  superseded: "Substituído",
};

interface FieldSpec { key: string; label: string; kind?: "text" | "number" | "list" | "area"; placeholder?: string }

const TYPE_SPECS: Record<DeliverableType, { fields: FieldSpec[]; evidence: FieldSpec[]; note: string }> = {
  briefing: {
    fields: [
      { key: "objective", label: "Objetivo" },
      { key: "audience", label: "Público" },
      { key: "offer", label: "Oferta" },
    ],
    evidence: [],
    note: "Define objetivo, público e oferta antes da produção.",
  },
  research: {
    fields: [
      { key: "sources", label: "Fontes (uma por linha ou vírgula)", kind: "list" },
      { key: "findings", label: "Achados principais", kind: "area" },
    ],
    evidence: [],
    note: "Pesquisa precisa de fontes verificáveis e achados.",
  },
  strategy: {
    fields: [
      { key: "objective", label: "Objetivo" },
      { key: "positioning", label: "Posicionamento", kind: "area" },
      { key: "channels", label: "Canais", kind: "list" },
    ],
    evidence: [],
    note: "Estratégia liga objetivo, posicionamento e canais.",
  },
  copy: {
    fields: [
      { key: "headline", label: "Título / promessa" },
      { key: "body", label: "Corpo da copy", kind: "area" },
      { key: "cta", label: "CTA" },
    ],
    evidence: [],
    note: "Copy precisa de promessa, corpo e chamada para ação.",
  },
  visual_direction: {
    fields: [
      { key: "palette", label: "Paleta", kind: "list" },
      { key: "typography", label: "Tipografia" },
      { key: "references", label: "Referências", kind: "list" },
    ],
    evidence: [],
    note: "Direção visual define paleta, tipografia e referências.",
  },
  creative: {
    fields: [
      { key: "concept", label: "Conceito" },
      { key: "aspectRatio", label: "Proporção (ex.: 1:1)" },
    ],
    evidence: [{ key: "visualReview", label: "Revisão visual concluída" }],
    note: "Anexe o ID do artefato/imagem e registre a revisão visual.",
  },
  video: {
    fields: [
      { key: "durationSeconds", label: "Duração (segundos)", kind: "number" },
      { key: "storyboard", label: "Roteiro / storyboard", kind: "area" },
      { key: "aspectRatio", label: "Proporção (ex.: 9:16)" },
    ],
    evidence: [{ key: "playbackReviewed", label: "Reprodução revisada" }],
    note: "Vídeo exige duração, storyboard, arquivo e reprodução revisada.",
  },
  landing: {
    fields: [
      { key: "url", label: "URL da página" },
      { key: "cta", label: "CTA principal" },
      { key: "sections", label: "Seções", kind: "list" },
    ],
    evidence: [
      { key: "mobileChecked", label: "Revisão mobile concluída" },
      { key: "trackingReady", label: "Rastreamento validado" },
      { key: "accessibilityChecked", label: "Acessibilidade revisada" },
    ],
    note: "Landing precisa de destino, CTA, seções, mobile, rastreamento e acessibilidade.",
  },
  media_plan: {
    fields: [
      { key: "channels", label: "Canais", kind: "list" },
      { key: "budgetCents", label: "Orçamento (centavos)", kind: "number" },
      { key: "audience", label: "Público" },
      { key: "measurement", label: "Mensuração", kind: "area" },
    ],
    evidence: [],
    note: "Plano de mídia define canais, orçamento, público e mensuração.",
  },
  tracking: {
    fields: [
      { key: "events", label: "Eventos", kind: "list" },
      { key: "utmSource", label: "utm_source" },
      { key: "utmMedium", label: "utm_medium" },
      { key: "utmCampaign", label: "utm_campaign" },
    ],
    evidence: [{ key: "verified", label: "Rastreamento verificado" }],
    note: "Informe eventos ou UTMs e marque a verificação.",
  },
  report: {
    fields: [
      { key: "period", label: "Período" },
      { key: "metrics", label: "Métricas", kind: "list" },
    ],
    evidence: [],
    note: "Relatório precisa de período e métricas.",
  },
  recommendation: {
    fields: [
      { key: "evidence", label: "Evidências", kind: "area" },
      { key: "action", label: "Ação recomendada", kind: "area" },
      { key: "risk", label: "Riscos" },
      { key: "confidence", label: "Confiança" },
    ],
    evidence: [],
    note: "Recomendação precisa de evidência, ação, risco e confiança.",
  },
};

function splitList(value: string): string[] {
  return value.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean);
}

function statusTone(status: string): string {
  if (status === "approved" || status === "active" || status === "completed") return "squadia-badge-published";
  if (status === "changes_requested" || status === "blocked" || status === "cancelled" || status === "rejected") return "bg-destructive/10 text-destructive";
  if (status === "awaiting_approval" || status === "in_review" || status === "in_production" || status === "planned") return "squadia-badge-pending";
  return "bg-muted text-muted-foreground";
}

function DeliverableForm({
  projectId,
  onCreated,
  onCancel,
}: {
  projectId: string;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const tr = useSquadiaText();
  const [type, setType] = useState<DeliverableType>("copy");
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [artifactIds, setArtifactIds] = useState("");
  const [urls, setUrls] = useState("");
  const [criteria, setCriteria] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const spec = TYPE_SPECS[type];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const structured: Record<string, unknown> = {};
    for (const field of spec.fields) {
      const raw = (fields[field.key] ?? "").trim();
      if (!raw) continue;
      if (field.kind === "number") structured[field.key] = Number(raw);
      else if (field.kind === "list") structured[field.key] = splitList(raw);
      else structured[field.key] = raw;
    }
    try {
      await squadiaApi.createDeliverable({
        projectId,
        title: title.trim(),
        type,
        brief: brief.trim(),
        content: {
          summary: summary.trim(),
          body: body.trim(),
          artifactIds: splitList(artifactIds),
          urls: splitList(urls),
          fields: structured,
        },
        acceptanceCriteria: splitList(criteria),
        validationEvidence: Object.fromEntries(spec.evidence.filter((e) => evidence[e.key]).map((e) => [e.key, true])),
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => void submit(event)}>
      <h4 className="font-semibold">{tr("Novo entregável com contrato tipado")}</h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {tr("Tipo")}
          <select className={INPUT_CLS} value={type} onChange={(event) => { setType(event.target.value as DeliverableType); setFields({}); setEvidence({}); }}>
            {(Object.keys(DELIVERABLE_TYPE_LABELS) as DeliverableType[]).map((key) => (
              <option key={key} value={key}>{tr(DELIVERABLE_TYPE_LABELS[key])}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {tr("Título")}
          <input className={INPUT_CLS} required minLength={2} maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
      </div>
      <label className="block text-sm">
        {tr("Briefing / escopo")}
        <textarea className={INPUT_CLS} rows={2} required value={brief} onChange={(event) => setBrief(event.target.value)} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {tr("Resumo")}
          <input className={INPUT_CLS} value={summary} onChange={(event) => setSummary(event.target.value)} />
        </label>
        <label className="text-sm">
          {tr("Critérios de aceite (linhas ou vírgulas)")}
          <input className={INPUT_CLS} value={criteria} onChange={(event) => setCriteria(event.target.value)} />
        </label>
      </div>
      <label className="block text-sm">
        {tr("Conteúdo principal")}
        <textarea className={INPUT_CLS} rows={3} value={body} onChange={(event) => setBody(event.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">{tr(spec.note)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {spec.fields.map((field) => (
          <label key={field.key} className="text-sm">
            {tr(field.label)}
            {field.kind === "area" ? (
              <textarea
                className={INPUT_CLS}
                rows={2}
                value={fields[field.key] ?? ""}
                onChange={(event) => setFields({ ...fields, [field.key]: event.target.value })}
              />
            ) : (
              <input
                className={INPUT_CLS}
                type={field.kind === "number" ? "number" : "text"}
                placeholder={field.placeholder}
                value={fields[field.key] ?? ""}
                onChange={(event) => setFields({ ...fields, [field.key]: event.target.value })}
              />
            )}
          </label>
        ))}
        <label className="text-sm">
          {tr("IDs de artefatos (vírgula)")}
          <input className={INPUT_CLS} value={artifactIds} onChange={(event) => setArtifactIds(event.target.value)} />
        </label>
        <label className="text-sm">
          {tr("URLs entregues (vírgula)")}
          <input className={INPUT_CLS} value={urls} onChange={(event) => setUrls(event.target.value)} />
        </label>
      </div>
      {spec.evidence.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{tr("Evidências de validação")}</legend>
          {spec.evidence.map((item) => (
            <label key={item.key} className="mr-4 inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(evidence[item.key])}
                onChange={(event) => setEvidence({ ...evidence, [item.key]: event.target.checked })}
              />
              {tr(item.label)}
            </label>
          ))}
        </fieldset>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? tr("Salvando…") : tr("Criar entregável")}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{tr("Cancelar")}</Button>
      </div>
    </form>
  );
}

export function ProjectsTab({ metaConnected = false }: { metaConnected?: boolean } = {}) {
  const tr = useSquadiaText();
  const [projects, setProjects] = useState<AgencyProject[]>([]);
  const [objectives, setObjectives] = useState<AgencyObjective[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<{
    project: AgencyProject;
    deliverables: AgencyDeliverable[];
    approvals: Array<{ id: string; status: string; title: string; version: number }>;
    experiments: Array<{ id: string; name: string; status: string }>;
  } | null>(null);
  const [report, setReport] = useState<PendingDeliverableReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showDeliverableForm, setShowDeliverableForm] = useState(false);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [campaigns, setCampaigns] = useState<MetaCampaign[]>([]);
  const [projectForm, setProjectForm] = useState({
    name: "",
    objective: "sales",
    offer: "",
    audience: "",
    location: "",
    investmentBrl: "1500",
    days: "30",
  });

  const loadProjects = useCallback(async () => {
    try {
      const response = await squadiaApi.listProjects();
      setProjects(response.projects);
      setObjectives(response.objectives);
      setSelectedId((current) => current || response.projects[0]?.id || "");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (projectId: string) => {
    if (!projectId) {
      setDetail(null);
      setReport(null);
      return;
    }
    try {
      const [projectDetail, pending] = await Promise.all([
        squadiaApi.getProject(projectId),
        squadiaApi.getPendingDeliverables(projectId),
      ]);
      setDetail(projectDetail);
      setReport(pending);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);
  useEffect(() => {
    if (!metaConnected) {
      setCampaigns([]);
      return;
    }
    void squadiaApi.listMetaCampaigns().then((response) => setCampaigns(response.campaigns)).catch(() => undefined);
  }, [metaConnected]);
  useEffect(() => {
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const objectiveLabels = useMemo(
    () => Object.fromEntries(objectives.map((objective) => [objective.key, objective.label])),
    [objectives],
  );

  async function transition(action: string) {
    if (!selectedId) return;
    let note: string | undefined;
    if (action === "cancel") {
      const reason = window.prompt(tr("Motivo do cancelamento do projeto"));
      if (!reason?.trim()) return;
      note = reason.trim();
    }
    setBusy(true);
    try {
      await squadiaApi.transitionProject(selectedId, action, note);
      await loadProjects();
      await loadDetail(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateProject() {
    if (!selectedId) return;
    setBusy(true);
    try {
      const duplicate = await squadiaApi.duplicateProject(selectedId);
      await loadProjects();
      setSelectedId(duplicate.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function createProject(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const created = await squadiaApi.createProject({
        name: projectForm.name.trim(),
        objective: projectForm.objective,
        offer: projectForm.offer.trim(),
        audience: projectForm.audience.trim(),
        location: projectForm.location.trim(),
        investmentCents: Math.round(Number(projectForm.investmentBrl.replace(",", ".")) * 100),
        days: Number(projectForm.days),
        status: "draft",
      });
      setShowProjectForm(false);
      setProjectForm({ name: "", objective: "sales", offer: "", audience: "", location: "", investmentBrl: "1500", days: "30" });
      await loadProjects();
      setSelectedId(created.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function deliverableAction(id: string, action: "validate" | "submit" | "approve" | "changes") {
    setBusy(true);
    try {
      if (action === "validate") await squadiaApi.validateDeliverable(id);
      else if (action === "submit") await squadiaApi.submitDeliverable(id);
      else if (action === "approve") await squadiaApi.approveDeliverable(id);
      else {
        const reason = window.prompt(tr("Descreva o ajuste necessário neste entregável"));
        if (!reason?.trim()) {
          setBusy(false);
          return;
        }
        const result = await squadiaApi.requestDeliverableChanges(id, reason.trim());
        if (result.impactedDependents.length > 0) {
          window.alert(`${result.impactedDependents.length} entregável(is) dependente(s) foram identificados e bloqueados para revisão.`);
        }
      }
      await Promise.all([loadDetail(selectedId), loadProjects()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const project = detail?.project;
  const progress = project?.progress ?? { total: 0, approved: 0, inProduction: 0, pendingApproval: 0, blocked: 0, percent: 0 };

  return (
    <div className="space-y-5">
      <section className={CARD_CLS}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tr("Central de projetos e campanhas")}</h2>
            <p className="text-sm text-muted-foreground">
              {tr("Visão consolidada com estado real, progresso dos entregáveis, linha do tempo e ações de pausar, retomar, revisar, cancelar ou duplicar.")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowProjectForm((value) => !value)}>
              {tr("Novo projeto")}
            </Button>
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void loadProjects()}>
              {tr("Atualizar")}
            </Button>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        {showProjectForm && (
          <form className="mt-4 grid gap-3 rounded-lg border p-4 sm:grid-cols-2" onSubmit={(event) => void createProject(event)}>
            <label className="text-sm">
              {tr("Nome do projeto")}
              <input className={INPUT_CLS} required minLength={2} maxLength={200} value={projectForm.name} onChange={(event) => setProjectForm({ ...projectForm, name: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Objetivo")}
              <select className={INPUT_CLS} value={projectForm.objective} onChange={(event) => setProjectForm({ ...projectForm, objective: event.target.value })}>
                {(objectives.length > 0 ? objectives : [{ key: "sales", label: "Vender mais", guidance: "" }]).map((objective) => (
                  <option key={objective.key} value={objective.key}>{tr(objective.label)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              {tr("Oferta")}
              <input className={INPUT_CLS} value={projectForm.offer} onChange={(event) => setProjectForm({ ...projectForm, offer: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Público")}
              <input className={INPUT_CLS} value={projectForm.audience} onChange={(event) => setProjectForm({ ...projectForm, audience: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Investimento (R$)")}
              <input className={INPUT_CLS} type="number" min={5} step="0.01" required value={projectForm.investmentBrl} onChange={(event) => setProjectForm({ ...projectForm, investmentBrl: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Duração (dias)")}
              <input className={INPUT_CLS} type="number" min={1} max={365} required value={projectForm.days} onChange={(event) => setProjectForm({ ...projectForm, days: event.target.value })} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" size="sm" disabled={busy}>{tr("Criar projeto")}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowProjectForm(false)}>{tr("Cancelar")}</Button>
            </div>
          </form>
        )}
      </section>

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">{tr("Carregando projetos…")}</p>
      ) : projects.length === 0 ? (
        <section className={CARD_CLS}>
          <p className="text-sm text-muted-foreground">
            {tr("Nenhum projeto ainda. Crie um projeto ou planeje uma campanha na aba Campanhas para acompanhar tudo aqui.")}
          </p>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
          <div className="space-y-2">
            {projects.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                aria-current={selectedId === item.id ? "true" : undefined}
                className={`w-full rounded-xl border p-3 text-left ${selectedId === item.id ? "border-primary bg-primary/5" : "bg-card"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-sm break-words">{item.name}</strong>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${statusTone(item.status)}`}>
                    {tr(STATUS_LABELS[item.status])}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">{tr(objectiveLabels[item.objective] ?? item.objective)}</div>
                <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${item.progress?.percent ?? 0}%` }} />
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {formatBRL(item.investmentCents / 100)} · {item.days} {tr("dias")}
                </div>
              </button>
            ))}
          </div>

          {project && (
            <div className="space-y-4">
              <section className={CARD_CLS}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">{project.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {tr(STATUS_LABELS[project.status])} · v{project.version} · {formatBRL(project.investmentCents / 100)} · {project.days} {tr("dias")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {project.status === "awaiting_approval" && (
                      <Button size="sm" disabled={busy} onClick={() => void transition("approve")}>{tr("Aprovar plano")}</Button>
                    )}
                    {project.status === "draft" && (
                      <Button size="sm" disabled={busy} onClick={() => void transition("approve")}>{tr("Aprovar plano")}</Button>
                    )}
                    {project.status === "planned" && (
                      <Button size="sm" disabled={busy} onClick={() => void transition("start")}>{tr("Iniciar execução")}</Button>
                    )}
                    {project.status === "active" && (
                      <>
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => void transition("pause")}>{tr("Pausar")}</Button>
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => void transition("review")}>{tr("Revisar")}</Button>
                      </>
                    )}
                    {project.status === "paused" && (
                      <Button size="sm" disabled={busy} onClick={() => void transition("resume")}>{tr("Retomar")}</Button>
                    )}
                    {project.status === "in_review" && (
                      <Button size="sm" disabled={busy} onClick={() => void transition("complete")}>{tr("Concluir")}</Button>
                    )}
                    {project.status !== "completed" && project.status !== "cancelled" && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void transition("cancel")}>{tr("Cancelar")}</Button>
                    )}
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void duplicateProject()}>{tr("Duplicar")}</Button>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span>{tr("Progresso real dos entregáveis")}</span>
                    <strong>{progress.percent}% · {progress.approved}/{progress.total}</strong>
                  </div>
                  <div className="h-2 rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${progress.percent}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {progress.total === 0
                      ? tr("Nenhum entregável registrado ainda.")
                      : `${progress.inProduction} ${tr("em produção")} · ${progress.pendingApproval} ${tr("em revisão")} · ${progress.blocked} ${tr("bloqueados/ajustes")}`}
                  </p>
                </div>

                {project.campaignId && (() => {
                  const campaign = campaigns.find((item) => item.id === project.campaignId);
                  if (!campaign) {
                    return (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {tr("Campanha vinculada")}: {project.campaignName || project.campaignId}
                      </p>
                    );
                  }
                  return (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-xs">
                      <span>
                        <strong>{campaign.name}</strong> ·{" "}
                        {campaign.status === "ACTIVE" ? tr("Ativa na Meta") : campaign.effectiveStatus === "PAUSED" ? tr("Pausada") : campaign.effectiveStatus}
                        {campaign.dailyBudgetCents ? ` · ${formatBRL(campaign.dailyBudgetCents / 100)}/dia` : ""}
                        {campaign.lifetimeBudgetCents ? ` · ${formatBRL(campaign.lifetimeBudgetCents / 100)} total` : ""}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          if (campaign.status !== "ACTIVE") {
                            const cents = (campaign.lifetimeBudgetCents || campaign.dailyBudgetCents || 0);
                            if (!cents || !window.confirm(`${tr("Aprovar ativação desta campanha?")} ${formatBRL(cents / 100)}`)) return;
                          }
                          setBusy(true);
                          try {
                            await squadiaApi.toggleMetaCampaign(
                              campaign.id,
                              campaign.status !== "ACTIVE",
                              campaign.lifetimeBudgetCents || campaign.dailyBudgetCents || undefined,
                            );
                            const refreshed = await squadiaApi.listMetaCampaigns();
                            setCampaigns(refreshed.campaigns);
                            await loadDetail(selectedId);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : String(err));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {campaign.status === "ACTIVE" ? tr("Pausar campanha") : tr("Ativar campanha com aprovação")}
                      </Button>
                    </div>
                  );
                })()}

                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-muted-foreground">{tr("Oferta")}: </dt><dd className="inline">{project.context.offer || "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">{tr("Público")}: </dt><dd className="inline">{project.context.audience || "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">{tr("Campanha")}: </dt><dd className="inline">{project.campaignName || "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">{tr("Solicitação")}: </dt><dd className="inline">{project.issueIdentifier || project.issueId || "—"}</dd></div>
                </dl>
                {project.nextAction && (
                  <p className="mt-2 text-sm"><strong>{tr("Próxima ação")}: </strong>{tr(project.nextAction.label)}</p>
                )}
              </section>

              <section className={CARD_CLS}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">{tr("Entregáveis e controle de qualidade")}</h3>
                  <Button size="sm" variant="outline" onClick={() => setShowDeliverableForm((value) => !value)}>
                    {tr("Adicionar entregável")}
                  </Button>
                </div>
                {showDeliverableForm && (
                  <div className="mt-3">
                    <DeliverableForm
                      projectId={project.id}
                      onCreated={() => {
                        setShowDeliverableForm(false);
                        void loadDetail(selectedId);
                        void loadProjects();
                      }}
                      onCancel={() => setShowDeliverableForm(false)}
                    />
                  </div>
                )}
                {report && report.pending.length > 0 && (
                  <div className="mt-3 rounded-lg border border-dashed p-3">
                    <h4 className="text-sm font-semibold">{tr("Relatório objetivo de pendências")}</h4>
                    <ul className="mt-1 space-y-1 text-xs">
                      {report.pending.map((item) => (
                        <li key={item.id}>• {item.title} — {item.reason} ({item.attempts}/{item.maxAttempts} {tr("tentativas")})</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-3 space-y-3">
                  {detail.deliverables.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{tr("Nenhum entregável tipado criado para este projeto.")}</p>
                  ) : (
                    detail.deliverables.map((deliverable) => (
                      <article key={deliverable.id} className="rounded-lg border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="text-sm break-words">{deliverable.title}</strong>
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{tr(DELIVERABLE_TYPE_LABELS[deliverable.type])}</span>
                              <span className={`rounded-full px-2 py-0.5 text-xs ${statusTone(deliverable.status)}`}>
                                {tr(DELIVERABLE_STATUS_LABELS[deliverable.status])}
                              </span>
                              <span className="text-xs text-muted-foreground">v{deliverable.version}</span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{deliverable.brief}</p>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            QA {deliverable.qa.attempts}/{deliverable.qa.maxAttempts}
                          </span>
                        </div>
                        {deliverable.dependsOn.length > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {tr("Depende de")}: {deliverable.dependsOn.map((dep) => detail.deliverables.find((row) => row.id === dep)?.title ?? dep).join(", ")}
                          </p>
                        )}
                        {deliverable.validation.checkedAt && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-medium">
                              {tr("Checklist de qualidade")} · {deliverable.validation.status === "passed" ? tr("aprovado") : tr("reprovado")}
                            </summary>
                            <ul className="mt-1 space-y-1 text-xs">
                              {deliverable.validation.checks.map((check) => (
                                <li key={check.id} className={check.passed ? "text-foreground" : "text-destructive"}>
                                  {check.passed ? "✓" : "✗"} {tr(check.label)}{!check.passed && check.detail ? ` — ${check.detail}` : ""}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {deliverable.qa.lastFailureReason && (
                          <p className="mt-1 text-xs text-destructive">{deliverable.qa.lastFailureReason}</p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" disabled={busy || deliverable.status === "approved"} onClick={() => void deliverableAction(deliverable.id, "validate")}>
                            {tr("Validar QA")}
                          </Button>
                          <Button variant="outline" size="sm" disabled={busy || deliverable.validation.status !== "passed" || deliverable.status === "approved"} onClick={() => void deliverableAction(deliverable.id, "submit")}>
                            {tr("Enviar para revisão")}
                          </Button>
                          <Button size="sm" disabled={busy || deliverable.validation.status !== "passed" || deliverable.status === "approved"} onClick={() => void deliverableAction(deliverable.id, "approve")}>
                            {tr("Aprovar entregável")}
                          </Button>
                          <Button variant="ghost" size="sm" disabled={busy || deliverable.status === "approved"} onClick={() => void deliverableAction(deliverable.id, "changes")}>
                            {tr("Solicitar ajustes")}
                          </Button>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>

              <div className="grid gap-4 md:grid-cols-2">
                <section className={CARD_CLS}>
                  <h3 className="text-sm font-semibold">{tr("Linha do tempo")}</h3>
                  <ol className="mt-2 space-y-2 text-xs">
                    {[...project.timeline].reverse().map((entry) => (
                      <li key={entry.id} className="border-l-2 pl-2">
                        <strong>{tr(entry.title)}</strong>
                        <div className="text-muted-foreground">{new Date(entry.at).toLocaleString("pt-BR")}{entry.actor ? ` · ${entry.actor}` : ""}</div>
                        {entry.detail && <div>{entry.detail}</div>}
                      </li>
                    ))}
                  </ol>
                </section>
                <section className={CARD_CLS}>
                  <h3 className="text-sm font-semibold">{tr("Aprovações e experimentos vinculados")}</h3>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {tr("Aprovações")}: {detail.approvals.length > 0 ? detail.approvals.map((approval) => `${approval.title} (v${approval.version}, ${approval.status})`).join(" · ") : "—"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tr("Experimentos")}: {detail.experiments.length > 0 ? detail.experiments.map((experiment) => `${experiment.name} (${experiment.status})`).join(" · ") : "—"}
                  </p>
                </section>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
