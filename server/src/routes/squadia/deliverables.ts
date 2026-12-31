import {
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";

export const AGENCY_DELIVERABLES_FILE = "agency-deliverables.json";

export const DELIVERABLE_TYPES = [
  "briefing",
  "research",
  "strategy",
  "copy",
  "visual_direction",
  "creative",
  "video",
  "landing",
  "media_plan",
  "tracking",
  "report",
  "recommendation",
] as const;
export type DeliverableType = (typeof DELIVERABLE_TYPES)[number];

export type DeliverableStatus =
  | "draft"
  | "in_production"
  | "blocked"
  | "in_review"
  | "changes_requested"
  | "approved"
  | "rejected"
  | "superseded";

export interface DeliverableCheck {
  id: string;
  label: string;
  passed: boolean;
  detail?: string;
}

export interface DeliverableValidation {
  status: "pending" | "passed" | "failed";
  checkedAt: string | null;
  checks: DeliverableCheck[];
  notes: string | null;
}

export interface DeliverableHistoryEntry {
  at: string;
  from: DeliverableStatus | null;
  to: DeliverableStatus;
  actor: string;
  reason?: string;
}

export interface AgencyDeliverable {
  id: string;
  companyId: string | null;
  projectId: string | null;
  title: string;
  type: DeliverableType;
  version: number;
  status: DeliverableStatus;
  producerAgentKey: string | null;
  producerAgentId: string | null;
  brief: string;
  content: {
    summary: string;
    body: string;
    artifactIds: string[];
    urls: string[];
    fields: Record<string, unknown>;
  };
  contract: Record<string, unknown>;
  dependsOn: string[];
  acceptanceCriteria: string[];
  evidence: Record<string, unknown>;
  validation: DeliverableValidation;
  qa: {
    attempts: number;
    maxAttempts: number;
    costCents: number;
    maxCostCents: number;
    lastFailureReason: string | null;
  };
  supersedesId: string | null;
  supersededById: string | null;
  statusHistory: DeliverableHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateDeliverableInput {
  projectId?: string | null;
  title: string;
  type: DeliverableType;
  producerAgentKey?: string | null;
  producerAgentId?: string | null;
  brief?: string;
  content?: Partial<AgencyDeliverable["content"]>;
  contract?: Record<string, unknown>;
  dependsOn?: string[];
  acceptanceCriteria?: string[];
  validationEvidence?: Record<string, unknown>;
  maxAttempts?: number;
  costCents?: number;
  maxCostCents?: number;
  actor?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function hasText(value: unknown, min = 2): boolean {
  return typeof value === "string" && value.trim().length >= min;
}

function hasArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.some((entry) => typeof entry === "string" ? entry.trim().length > 0 : entry !== null && entry !== undefined);
}

function positiveNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function evidenceValue(deliverable: Pick<AgencyDeliverable, "evidence">, key: string): unknown {
  return deliverable.evidence[key];
}

function evidenceTrue(deliverable: Pick<AgencyDeliverable, "evidence">, key: string): boolean {
  const value = evidenceValue(deliverable, key);
  return value === true || value === "true" || value === "passed" || value === "ok";
}

export function runDeliverableChecks(
  deliverable: Pick<AgencyDeliverable, "type" | "brief" | "content" | "evidence" | "acceptanceCriteria">,
): DeliverableCheck[] {
  const f = deliverable.content.fields;
  const body = deliverable.content.body || deliverable.content.summary;
  const hasArtifacts = hasArray(deliverable.content.artifactIds) || hasArray(deliverable.content.urls);
  const checks: DeliverableCheck[] = [];
  const add = (id: string, label: string, passed: boolean, detail?: string) => {
    checks.push({ id, label, passed, ...(detail && !passed ? { detail } : {}) });
  };
  add("brief", "Briefing objetivo preenchido", hasText(deliverable.brief, 10), "Descreva o objetivo e o escopo do entregável.");
  add("deliverable-content", "Conteúdo ou arquivo entregue presente", hasText(body, 10) || hasArtifacts || Object.keys(f).length > 0, "Informe conteúdo, campos estruturados ou artefatos/URLs.");
  add("acceptance-criteria", "Critérios de aceite definidos", deliverable.acceptanceCriteria.length > 0 && deliverable.acceptanceCriteria.every((item) => hasText(item, 3)), "Liste ao menos um critério de aceite verificável.");

  switch (deliverable.type) {
    case "briefing":
      add("objective", "Objetivo do briefing", hasText(f.objective, 4));
      add("audience", "Público-alvo", hasText(f.audience, 3));
      add("offer", "Oferta descrita", hasText(f.offer, 3));
      break;
    case "research":
      add("sources", "Fontes citadas", hasArray(f.sources), "Informe as fontes verificáveis da pesquisa.");
      add("findings", "Achados principais", hasText(f.findings, 10) || hasText(body, 20));
      break;
    case "strategy":
      add("objective", "Objetivo da estratégia", hasText(f.objective, 4));
      add("positioning", "Posicionamento", hasText(f.positioning, 10));
      add("channels", "Canais definidos", hasArray(f.channels));
      break;
    case "copy":
      add("headline", "Título / promessa principal", hasText(f.headline, 4));
      add("copy-body", "Corpo da copy", hasText(f.body, 20) || hasText(body, 20));
      add("cta", "Chamada para ação", hasText(f.cta, 2));
      break;
    case "visual_direction":
      add("palette", "Paleta de cores", hasArray(f.palette) || hasText(f.palette, 3));
      add("typography", "Tipografia definida", hasText(f.typography, 3));
      add("references", "Referências visuais", hasArray(f.references) || hasText(f.references, 3));
      break;
    case "creative":
      add("concept", "Conceito criativo", hasText(f.concept, 6));
      add("aspect-ratio", "Proporção definida", hasText(f.aspectRatio, 3));
      add("visual-artifact", "Arquivo visual entregue", hasArray(deliverable.content.artifactIds), "Anexe o arquivo final da imagem/criativo como artefato.");
      add("visual-review", "Revisão visual registrada", evidenceTrue(deliverable, "visualReview"), "Registre a evidência de revisão visual (visualReview).");
      break;
    case "video":
      add("duration", "Duração informada", positiveNumber(f.durationSeconds));
      add("storyboard", "Roteiro / storyboard", hasText(f.storyboard, 10) || hasArray(f.storyboard));
      add("aspect-ratio", "Proporção definida", hasText(f.aspectRatio, 3));
      add("video-artifact", "Arquivo de vídeo entregue", hasArray(deliverable.content.artifactIds));
      add("playback-review", "Reprodução revisada", evidenceTrue(deliverable, "playbackReviewed"));
      break;
    case "landing":
      add("landing-destination", "URL ou arquivo da página", hasText(f.url, 4) || hasArtifacts);
      add("cta", "CTA principal", hasText(f.cta, 2));
      add("sections", "Seções da página", hasArray(f.sections) || hasText(f.sections, 10));
      add("mobile", "Revisão mobile registrada", evidenceTrue(deliverable, "mobileChecked"));
      add("tracking", "Rastreamento validado", evidenceTrue(deliverable, "trackingReady"));
      add("accessibility", "Acessibilidade revisada", evidenceTrue(deliverable, "accessibilityChecked"));
      break;
    case "media_plan":
      add("channels", "Canais do plano", hasArray(f.channels));
      add("budget", "Orçamento definido", positiveNumber(f.budgetCents));
      add("audience", "Público definido", hasText(f.audience, 3));
      add("measurement", "Plano de mensuração", hasText(f.measurement, 4) || hasArray(f.measurement));
      break;
    case "tracking":
      add("events", "Eventos rastreados", hasArray(f.events) || (hasText(f.utmSource, 2) && hasText(f.utmMedium, 2) && hasText(f.utmCampaign, 2)));
      add("verified", "Rastreamento verificado", evidenceTrue(deliverable, "verified"));
      break;
    case "report":
      add("period", "Período do relatório", hasText(f.period, 3));
      add("metrics", "Métricas apuradas", hasArray(f.metrics) || hasText(f.metrics, 3) || hasText(body, 20));
      break;
    case "recommendation":
      add("evidence", "Evidências da recomendação", hasText(f.evidence, 8) || hasArray(f.evidence));
      add("action", "Ação recomendada", hasText(f.action, 4));
      add("risk", "Riscos apontados", hasText(f.risk, 4));
      add("confidence", "Confiança informada", hasText(f.confidence, 2) || positiveNumber(f.confidence));
      break;
    default:
      break;
  }
  return checks;
}

export function listDeliverablesByProject(projectId: string | null): AgencyDeliverable[] {
  const rows = readAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE);
  return projectId ? rows.filter((row) => row.projectId === projectId) : rows;
}

export function listAgencyDeliverables(filters: {
  projectId?: string | null;
  type?: string | null;
  status?: string | null;
} = {}): AgencyDeliverable[] {
  return readAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE)
    .filter((row) => !filters.projectId || row.projectId === filters.projectId)
    .filter((row) => !filters.type || row.type === filters.type)
    .filter((row) => !filters.status || row.status === filters.status)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getAgencyDeliverable(id: string): AgencyDeliverable | null {
  return readAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE).find((row) => row.id === id) ?? null;
}

function assertDependencyGraph(rows: AgencyDeliverable[], id: string, blockerIds: string[]): void {
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const blockerId of blockerIds) {
    if (blockerId === id) throw new SquadiaError(409, "Um entregável não pode depender de si mesmo.");
    if (!byId.has(blockerId)) throw new SquadiaError(404, `Entregável bloqueador não encontrado: ${blockerId}`);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (currentId: string) => {
    if (currentId === id) throw new SquadiaError(409, "Dependência circular entre entregáveis.");
    if (visited.has(currentId)) return;
    if (visiting.has(currentId)) throw new SquadiaError(409, "Dependência circular entre entregáveis.");
    visiting.add(currentId);
    const row = byId.get(currentId);
    for (const dependency of row?.dependsOn ?? []) visit(dependency);
    visiting.delete(currentId);
    visited.add(currentId);
  };
  for (const blockerId of blockerIds) visit(blockerId);
}

function historyEntry(from: DeliverableStatus | null, to: DeliverableStatus, actor: string, reason?: string): DeliverableHistoryEntry {
  return { at: agencyNow(), from, to, actor, ...(reason ? { reason } : {}) };
}

export function createAgencyDeliverable(input: CreateDeliverableInput): AgencyDeliverable {
  const title = input.title.trim().slice(0, 200);
  if (title.length < 2) throw new SquadiaError(400, "Informe um título para o entregável.");
  if (!DELIVERABLE_TYPES.includes(input.type)) throw new SquadiaError(400, "Tipo de entregável inválido.");
  const contentInput = input.content ?? {};
  const fields = asRecord(contentInput.fields);
  const dependsOn = [...new Set((input.dependsOn ?? []).map((id) => id.trim()).filter(Boolean))];
  const now = agencyNow();
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    assertDependencyGraph(rows, "__new__", dependsOn);
    const status: DeliverableStatus = dependsOn.length > 0 ? "blocked" : "draft";
    const deliverable: AgencyDeliverable = {
      id: agencyId("dlv"),
      companyId: currentAgencyCompanyId(),
      projectId: input.projectId?.trim() || null,
      title,
      type: input.type,
      version: 1,
      status,
      producerAgentKey: input.producerAgentKey?.trim() || null,
      producerAgentId: input.producerAgentId?.trim() || null,
      brief: (input.brief ?? "").trim().slice(0, 4000),
      content: {
        summary: typeof contentInput.summary === "string" ? contentInput.summary.slice(0, 4000) : "",
        body: typeof contentInput.body === "string" ? contentInput.body.slice(0, 100_000) : "",
        artifactIds: Array.isArray(contentInput.artifactIds) ? contentInput.artifactIds.filter((v): v is string => typeof v === "string").slice(0, 200) : [],
        urls: Array.isArray(contentInput.urls) ? contentInput.urls.filter((v): v is string => typeof v === "string").slice(0, 100) : [],
        fields,
      },
      contract: asRecord(input.contract),
      dependsOn,
      acceptanceCriteria: (input.acceptanceCriteria ?? []).map((value) => value.trim()).filter(Boolean).slice(0, 50),
      evidence: asRecord(input.validationEvidence),
      validation: { status: "pending", checkedAt: null, checks: [], notes: null },
      qa: {
        attempts: 0,
        maxAttempts: Math.max(1, Math.min(20, Math.trunc(input.maxAttempts ?? 3))),
        costCents: Math.max(0, Math.trunc(input.costCents ?? 0)),
        maxCostCents: Math.max(0, Math.trunc(input.maxCostCents ?? 100_000)),
        lastFailureReason: null,
      },
      supersedesId: null,
      supersededById: null,
      statusHistory: [historyEntry(null, status, input.actor ?? "local_operator")],
      createdAt: now,
      updatedAt: now,
    };
    return { rows: [deliverable, ...rows].slice(0, 1000), result: deliverable };
  });
}

export interface UpdateDeliverableInput {
  title?: string;
  brief?: string;
  content?: Partial<AgencyDeliverable["content"]>;
  contract?: Record<string, unknown>;
  acceptanceCriteria?: string[];
  validationEvidence?: Record<string, unknown>;
  maxAttempts?: number;
  costCents?: number;
  maxCostCents?: number;
  actor?: string;
}

export function updateAgencyDeliverable(id: string, patch: UpdateDeliverableInput): AgencyDeliverable {
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
    const current = rows[index]!;
    if (current.status === "approved") {
      throw new SquadiaError(409, "Entregável aprovado é imutável; crie uma nova versão ou altere o fluxo antes de aprovar.");
    }
    const contentInput = patch.content ?? {};
    const changed = Boolean(patch.title !== undefined || patch.brief !== undefined || patch.content !== undefined || patch.contract !== undefined || patch.acceptanceCriteria !== undefined || patch.validationEvidence !== undefined);
    const nextContent: AgencyDeliverable["content"] = {
      summary: contentInput.summary !== undefined ? String(contentInput.summary).slice(0, 4000) : current.content.summary,
      body: contentInput.body !== undefined ? String(contentInput.body).slice(0, 100_000) : current.content.body,
      artifactIds: contentInput.artifactIds !== undefined
        ? contentInput.artifactIds.filter((v): v is string => typeof v === "string").slice(0, 200)
        : current.content.artifactIds,
      urls: contentInput.urls !== undefined
        ? contentInput.urls.filter((v): v is string => typeof v === "string").slice(0, 100)
        : current.content.urls,
      fields: contentInput.fields !== undefined ? asRecord(contentInput.fields) : current.content.fields,
    };
    const evidence = patch.validationEvidence !== undefined
      ? { ...current.evidence, ...asRecord(patch.validationEvidence) }
      : current.evidence;
    const next: AgencyDeliverable = {
      ...current,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 200) : current.title,
      brief: patch.brief !== undefined ? patch.brief.trim().slice(0, 4000) : current.brief,
      content: nextContent,
      contract: patch.contract !== undefined ? asRecord(patch.contract) : current.contract,
      acceptanceCriteria: patch.acceptanceCriteria !== undefined
        ? patch.acceptanceCriteria.map((value) => value.trim()).filter(Boolean).slice(0, 50)
        : current.acceptanceCriteria,
      evidence,
      version: changed ? current.version + 1 : current.version,
      validation: changed
        ? { status: "pending", checkedAt: null, checks: [], notes: null }
        : current.validation,
      qa: {
        ...current.qa,
        attempts: patch.maxAttempts !== undefined ? current.qa.attempts : current.qa.attempts,
        maxAttempts: patch.maxAttempts !== undefined ? Math.max(1, Math.min(20, Math.trunc(patch.maxAttempts))) : current.qa.maxAttempts,
        costCents: patch.costCents !== undefined ? Math.max(0, Math.trunc(patch.costCents)) : current.qa.costCents,
        maxCostCents: patch.maxCostCents !== undefined ? Math.max(0, Math.trunc(patch.maxCostCents)) : current.qa.maxCostCents,
      },
      status: changed && current.status === "in_review" ? "in_production" : current.status,
      statusHistory: changed
        ? [...current.statusHistory, historyEntry(current.status, current.status === "in_review" ? "in_production" : current.status, patch.actor ?? "local_operator", "Conteúdo revisado (nova versão)")].slice(-200)
        : current.statusHistory,
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function validateAgencyDeliverable(id: string, notes?: string, actor = "local_operator"): AgencyDeliverable {
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
    const current = rows[index]!;
    if (current.status === "approved" || current.status === "rejected" || current.status === "superseded") {
      throw new SquadiaError(409, `Entregável em estado "${current.status}" não pode ser revalidado.`);
    }
    const checks = runDeliverableChecks(current);
    const passed = checks.every((check) => check.passed);
    const attempts = current.qa.attempts + 1;
    const costExceeded = current.qa.maxCostCents > 0 && current.qa.costCents > current.qa.maxCostCents;
    const attemptsExceeded = attempts > current.qa.maxAttempts;
    const firstFailure = checks.find((check) => !check.passed);
    const validation: DeliverableValidation = {
      status: passed && !costExceeded ? "passed" : "failed",
      checkedAt: agencyNow(),
      checks,
      notes: notes?.trim().slice(0, 2000) || null,
    };
    let status: DeliverableStatus = current.status === "blocked" ? "blocked" : passed ? "in_review" : "changes_requested";
    let failureReason: string | null = null;
    if (!passed) {
      failureReason = firstFailure ? `${firstFailure.label}: ${firstFailure.detail ?? "requisito não atendido"}` : "Checklist não atendido.";
    }
    if (costExceeded) {
      failureReason = "Limite de custo de QA excedido.";
      status = "rejected";
    } else if (attemptsExceeded && !passed) {
      failureReason = `Limite de tentativas de QA (${current.qa.maxAttempts}) atingido. ${failureReason}`;
      status = "rejected";
    }
    const next: AgencyDeliverable = {
      ...current,
      validation,
      status,
      qa: {
        ...current.qa,
        attempts,
        lastFailureReason: failureReason,
      },
      statusHistory: status !== current.status
        ? [...current.statusHistory, historyEntry(current.status, status, actor, failureReason ?? undefined)].slice(-200)
        : current.statusHistory,
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function setAgencyDeliverableDependencies(
  id: string,
  input: { blockedByDeliverableIds?: string[]; addDeliverableIds?: string[]; removeDeliverableIds?: string[] },
  actor = "local_operator",
): AgencyDeliverable {
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
    const current = rows[index]!;
    const nextDeps = new Set(input.blockedByDeliverableIds ?? current.dependsOn);
    for (const blocker of input.addDeliverableIds ?? []) nextDeps.add(blocker.trim());
    for (const blocker of input.removeDeliverableIds ?? []) nextDeps.delete(blocker.trim());
    const dependsOn = [...nextDeps].filter(Boolean);
    assertDependencyGraph(rows, id, dependsOn);
    const blocking = rows.filter((row) => dependsOn.includes(row.id) && row.status !== "approved");
    const status: DeliverableStatus = blocking.length > 0 && current.status !== "approved" ? "blocked" : current.status === "blocked" ? "draft" : current.status;
    const next: AgencyDeliverable = {
      ...current,
      dependsOn,
      status,
      statusHistory: status !== current.status
        ? [...current.statusHistory, historyEntry(current.status, status, actor, "Dependências atualizadas")].slice(-200)
        : current.statusHistory,
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

function unblockReadyDependents(rows: AgencyDeliverable[], actor: string): AgencyDeliverable[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows.map((row) => {
    if (row.status !== "blocked") return row;
    const allApproved = row.dependsOn.length > 0 && row.dependsOn.every((dependencyId) => byId.get(dependencyId)?.status === "approved");
    if (!allApproved) return row;
    return {
      ...row,
      status: "in_production" as const,
      statusHistory: [...row.statusHistory, historyEntry("blocked", "in_production", actor, "Dependências concluídas")].slice(-200),
      updatedAt: agencyNow(),
    };
  });
}

export function submitAgencyDeliverable(id: string, actor = "local_operator"): AgencyDeliverable {
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
    const current = rows[index]!;
    if (current.status === "approved") throw new SquadiaError(409, "Entregável já aprovado.");
    const checks = runDeliverableChecks(current);
    if (current.validation.status !== "passed" || !checks.every((check) => check.passed)) {
      throw new SquadiaError(409, "Valide o entregável com sucesso antes de enviar para aprovação.");
    }
    const pendingDeps = current.dependsOn.filter((dependencyId) => rows.find((row) => row.id === dependencyId)?.status !== "approved");
    if (pendingDeps.length > 0) {
      throw new SquadiaError(409, `Entregável depende de entregáveis ainda não aprovados: ${pendingDeps.join(", ")}`);
    }
    const next: AgencyDeliverable = {
      ...current,
      status: "in_review",
      statusHistory: [...current.statusHistory, historyEntry(current.status, "in_review", actor)].slice(-200),
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function approveAgencyDeliverable(id: string, actor = "local_operator"): AgencyDeliverable {
  return mutateAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
    const current = rows[index]!;
    const checks = runDeliverableChecks(current);
    if (current.validation.status !== "passed" || !checks.every((check) => check.passed)) {
      throw new SquadiaError(409, "Entregável precisa de validação aprovada antes da aprovação final.");
    }
    const pendingDeps = current.dependsOn.filter((dependencyId) => rows.find((row) => row.id === dependencyId)?.status !== "approved");
    if (pendingDeps.length > 0) {
      throw new SquadiaError(409, "Todos os bloqueadores precisam estar aprovados antes de concluir este entregável.");
    }
    const next: AgencyDeliverable = {
      ...current,
      status: "approved",
      statusHistory: [...current.statusHistory, historyEntry(current.status, "approved", actor)].slice(-200),
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    rows = unblockReadyDependents(rows, actor);
    return { rows, result: rows.find((row) => row.id === id) ?? next };
  });
}

export function requestDeliverableChanges(
  id: string,
  reason: string,
  actor = "local_operator",
): { deliverable: AgencyDeliverable; impactedDependents: string[] } {
  const trimmed = reason.trim();
  if (!trimmed) throw new SquadiaError(400, "Informe o motivo do ajuste.");
  return mutateAgencyCollection<AgencyDeliverable, { deliverable: AgencyDeliverable; impactedDependents: string[] }>(
    AGENCY_DELIVERABLES_FILE,
    (rows) => {
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) throw new SquadiaError(404, "Entregável não encontrado.");
      const current = rows[index]!;
      const reopenedFromApproved = current.status === "approved";
      const changed: AgencyDeliverable = {
        ...current,
        version: reopenedFromApproved ? current.version + 1 : current.version,
        status: "changes_requested",
        validation: { ...current.validation, status: "pending", checkedAt: null, checks: [], notes: trimmed },
        qa: { ...current.qa, lastFailureReason: trimmed.slice(0, 1000) },
        statusHistory: [...current.statusHistory, historyEntry(current.status, "changes_requested", actor, trimmed.slice(1000))].slice(-200),
        updatedAt: agencyNow(),
      };
      rows[index] = changed;
      // Any dependent deliverable, direct or transitive, becomes stale/blocked
      // until the adjusted upstream is revalidated and approved.
      const impacted = new Set<string>();
      let frontier = [id];
      while (frontier.length > 0) {
        const next: string[] = [];
        for (const row of rows) {
          if (row.id !== id && row.dependsOn.some((dep) => frontier.includes(dep)) && !impacted.has(row.id)) {
            impacted.add(row.id);
            next.push(row.id);
          }
        }
        frontier = next;
      }
      const marked = rows.map((row) => {
        if (!impacted.has(row.id) || row.status === "approved" || row.status === "rejected" || row.status === "superseded") return row;
        if (row.status === "blocked") return row;
        return {
          ...row,
          status: "blocked" as const,
          validation: { ...row.validation, status: "pending" as const, checkedAt: null, checks: [] },
          statusHistory: [...row.statusHistory, historyEntry(row.status, "blocked", actor, `Dependência alterada: ${id}`)].slice(-200),
          updatedAt: agencyNow(),
        };
      });
      marked[index] = changed;
      return { rows: marked, result: { deliverable: changed, impactedDependents: [...impacted] } };
    },
  );
}

export interface PendingDeliverableReport {
  projectId: string | null;
  generatedAt: string;
  total: number;
  pending: Array<{
    id: string;
    title: string;
    type: DeliverableType;
    status: DeliverableStatus;
    reason: string;
    failedChecks: string[];
    pendingDependencies: string[];
    attempts: number;
    maxAttempts: number;
  }>;
}

export function pendingDeliverablesReport(projectId?: string | null): PendingDeliverableReport {
  const rows = (projectId ? listDeliverablesByProject(projectId) : readAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE))
    .filter((row) => row.status !== "approved" && row.status !== "superseded");
  const byId = new Map(readAgencyCollection<AgencyDeliverable>(AGENCY_DELIVERABLES_FILE).map((row) => [row.id, row]));
  return {
    projectId: projectId ?? null,
    generatedAt: agencyNow(),
    total: rows.length,
    pending: rows.map((row) => {
      const pendingDependencies = row.dependsOn.filter((dep) => byId.get(dep)?.status !== "approved");
      const failedChecks = row.validation.checks.filter((check) => !check.passed).map((check) => check.label);
      let reason = "Aguardando validação";
      if (row.status === "changes_requested") reason = row.qa.lastFailureReason || "Ajustes solicitados";
      else if (row.status === "blocked") reason = pendingDependencies.length > 0 ? `Aguardando dependências: ${pendingDependencies.join(", ")}` : "Bloqueado por dependência";
      else if (row.status === "rejected") reason = row.qa.lastFailureReason || "Rejeitado no controle de qualidade";
      else if (row.status === "in_review") reason = "Aguardando aprovação final";
      else if (row.validation.status === "failed") reason = row.qa.lastFailureReason || failedChecks[0] || "Checklist não atendido";
      return {
        id: row.id,
        title: row.title,
        type: row.type,
        status: row.status,
        reason,
        failedChecks,
        pendingDependencies,
        attempts: row.qa.attempts,
        maxAttempts: row.qa.maxAttempts,
      };
    }),
  };
}
