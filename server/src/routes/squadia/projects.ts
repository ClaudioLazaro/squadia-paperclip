import {
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";
import { listDeliverablesByProject } from "./deliverables.js";

export const AGENCY_PROJECTS_FILE = "agency-projects.json";

export const AGENCY_OBJECTIVES = [
  { key: "sales", label: "Vender mais", guidance: "Compare custo por venda e receita confirmada; teste ofertas com prova real." },
  { key: "leads", label: "Receber contatos", guidance: "Formulário curto, benefício claro e acompanhamento rápido dos contatos qualificados." },
  { key: "appointments", label: "Agendar atendimentos", guidance: "Horários visíveis, confirmação automática e métrica de agendamentos confirmados." },
  { key: "awareness", label: "Divulgar minha marca", guidance: "Diferencial claro e consistência visual; compare alcance e frequência antes de repetir." },
  { key: "retention", label: "Recuperar clientes", guidance: "Condição de retorno com consentimento e mensuração de recompras." },
  { key: "promotion", label: "Divulgar uma promoção", guidance: "Preço, prazo e condição explícitos; acompanhe pedidos pelo código da oferta." },
  { key: "launch", label: "Lançar produto ou serviço", guidance: "Pesquisa, promessa, prova, sequência de conteúdo e landing de espera lista." },
  { key: "traffic", label: "Gerar visitas ao site ou loja", guidance: "Oferta de entrada, destino rastreável com UTMs e página rápida no celular." },
  { key: "authority", label: "Fortalecer autoridade e conteúdo", guidance: "Pauta editorial, provas verificáveis e calendário de conteúdo orgânico." },
  { key: "recurring_revenue", label: "Aumentar recompra e recorrência", guidance: "Oferta de continuidade, onboarding e acompanhamento de retenção." },
] as const;

export type AgencyObjectiveKey = (typeof AGENCY_OBJECTIVES)[number]["key"];

export type AgencyProjectStatus =
  | "draft"
  | "awaiting_approval"
  | "planned"
  | "active"
  | "paused"
  | "in_review"
  | "completed"
  | "cancelled";

export interface AgencyProjectTimelineEvent {
  id: string;
  at: string;
  type: string;
  title: string;
  detail?: string;
  actor?: string;
}

export interface AgencyProject {
  id: string;
  companyId: string | null;
  name: string;
  objective: AgencyObjectiveKey;
  context: {
    offer: string;
    audience: string;
    location: string;
    promise?: string;
  };
  investmentCents: number;
  days: number;
  startDate: string | null;
  deadline: string | null;
  ownerAgentKey: string;
  status: AgencyProjectStatus;
  issueId: string | null;
  issueIdentifier: string | null;
  campaignName: string | null;
  campaignId: string | null;
  planSummary: string;
  timeline: AgencyProjectTimelineEvent[];
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface AgencyProjectWithProgress extends AgencyProject {
  progress: {
    total: number;
    approved: number;
    inProduction: number;
    pendingApproval: number;
    blocked: number;
    percent: number;
  };
  nextAction: { key: string; label: string } | null;
}

const VALID_TRANSITIONS: Record<AgencyProjectStatus, AgencyProjectStatus[]> = {
  draft: ["awaiting_approval", "planned", "cancelled"],
  awaiting_approval: ["planned", "awaiting_approval", "cancelled"],
  planned: ["active", "paused", "in_review", "cancelled"],
  active: ["paused", "in_review", "completed", "cancelled"],
  paused: ["active", "in_review", "cancelled"],
  in_review: ["active", "completed", "cancelled"],
  completed: ["in_review"],
  cancelled: ["draft"],
};

const ACTION_TARGETS: Record<string, AgencyProjectStatus[]> = {
  approve: ["planned"],
  start: ["active"],
  pause: ["paused"],
  resume: ["active"],
  review: ["in_review"],
  complete: ["completed"],
  cancel: ["cancelled"],
  reopen: ["draft", "planned"],
};

export function objectiveByKey(key: string) {
  return AGENCY_OBJECTIVES.find((entry) => entry.key === key) ?? null;
}

export function listAgencyProjectsRaw(): AgencyProject[] {
  return readAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAgencyProjectRaw(id: string): AgencyProject | null {
  return readAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE).find((entry) => entry.id === id) ?? null;
}

function event(type: string, title: string, detail?: string, actor?: string): AgencyProjectTimelineEvent {
  return {
    id: agencyId("evt"),
    at: agencyNow(),
    type,
    title,
    ...(detail ? { detail } : {}),
    ...(actor ? { actor } : {}),
  };
}

export interface CreateAgencyProjectInput {
  name: string;
  objective: AgencyObjectiveKey;
  offer?: string;
  audience?: string;
  location?: string;
  promise?: string;
  investmentCents: number;
  days: number;
  startDate?: string | null;
  deadline?: string | null;
  issueId?: string | null;
  issueIdentifier?: string | null;
  campaignName?: string | null;
  planSummary?: string;
  status?: AgencyProjectStatus;
  actor?: string;
}

export function createAgencyProject(input: CreateAgencyProjectInput): AgencyProject {
  const now = agencyNow();
  const objective = objectiveByKey(input.objective);
  if (!objective) throw new SquadiaError(400, "Objetivo de campanha inválido.");
  const name = input.name.trim().slice(0, 200);
  if (name.length < 2) throw new SquadiaError(400, "Informe um nome de projeto com pelo menos 2 caracteres.");
  if (!Number.isInteger(input.investmentCents) || input.investmentCents < 500 || input.investmentCents > 100_000_000) {
    throw new SquadiaError(400, "Investimento deve ficar entre R$ 5 e R$ 1.000.000.");
  }
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365) {
    throw new SquadiaError(400, "Duração deve ficar entre 1 e 365 dias.");
  }
  const status = input.status ?? "awaiting_approval";
  const startDate = input.startDate ?? now;
  const deadline = input.deadline ?? new Date(Date.parse(startDate) + input.days * 86_400_000).toISOString();
  return mutateAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE, (rows) => {
    const project: AgencyProject = {
      id: agencyId("prj"),
      companyId: currentAgencyCompanyId(),
      name,
      objective: input.objective,
      context: {
        offer: (input.offer ?? "").trim().slice(0, 2000),
        audience: (input.audience ?? "").trim().slice(0, 2000),
        location: (input.location ?? "").trim().slice(0, 1000),
        ...(input.promise ? { promise: input.promise.trim().slice(0, 2000) } : {}),
      },
      investmentCents: input.investmentCents,
      days: input.days,
      startDate,
      deadline,
      ownerAgentKey: "ceo-estrategista",
      status,
      issueId: input.issueId?.trim() || null,
      issueIdentifier: input.issueIdentifier?.trim() || null,
      campaignName: input.campaignName?.trim() || null,
      campaignId: null,
      planSummary: (input.planSummary ?? objective.guidance).slice(0, 4000),
      timeline: [
        event(
          "project_created",
          "Projeto criado",
          `${objective.label} · ${(input.investmentCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em ${input.days} dias`,
          input.actor ?? "local_operator",
        ),
      ],
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    return { rows: [project, ...rows].slice(0, 300), result: project };
  });
}

export function updateAgencyProject(
  id: string,
  patch: Partial<Pick<AgencyProject, "name" | "campaignName" | "campaignId" | "issueId" | "issueIdentifier" | "planSummary" | "deadline" | "investmentCents" | "days">>,
  actor = "local_operator",
): AgencyProject {
  return mutateAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Projeto não encontrado.");
    const current = rows[index]!;
    if (current.status === "completed" || current.status === "cancelled") {
      throw new SquadiaError(409, `Projeto ${current.status === "completed" ? "concluído" : "cancelado"} não pode ser editado sem reabrir.`);
    }
    const next: AgencyProject = {
      ...current,
      ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
      timeline: [
        ...current.timeline,
        event("project_updated", "Projeto atualizado", Object.keys(patch).join(", "), actor),
      ].slice(-200),
      updatedAt: agencyNow(),
      version: current.version + 1,
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function transitionAgencyProject(
  id: string,
  action: "approve" | "start" | "pause" | "resume" | "review" | "complete" | "cancel" | "reopen",
  note?: string,
  actor = "local_operator",
): AgencyProject {
  return mutateAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Projeto não encontrado.");
    const current = rows[index]!;
    const targets = ACTION_TARGETS[action];
    if (!targets) throw new SquadiaError(400, "Ação de projeto inválida.");
    // `pause`/`resume`/`start` map to deterministic targets independent of source.
    const target = action === "pause"
      ? "paused"
      : action === "resume"
        ? "active"
        : action === "start"
          ? "active"
          : action === "approve"
            ? "planned"
            : action === "review"
              ? "in_review"
              : action === "complete"
                ? "completed"
                : action === "cancel"
                  ? "cancelled"
                  : "planned";
    const allowed = VALID_TRANSITIONS[current.status]?.includes(target);
    if (!allowed) {
      throw new SquadiaError(409, `Ação "${action}" não permitida a partir do estado "${current.status}".`);
    }
    if (action === "cancel" && !(note ?? "").trim()) {
      throw new SquadiaError(400, "Informe o motivo do cancelamento.");
    }
    const titles: Record<string, string> = {
      approve: "Plano aprovado",
      start: "Execução iniciada",
      pause: "Projeto pausado",
      resume: "Projeto retomado",
      review: "Projeto enviado para revisão",
      complete: "Projeto concluído",
      cancel: "Projeto cancelado",
      reopen: "Projeto reaberto",
    };
    const next: AgencyProject = {
      ...current,
      status: target,
      timeline: [
        ...current.timeline,
        event(`project_${action}`, titles[action] ?? action, note?.trim().slice(0, 2000), actor),
      ].slice(-200),
      updatedAt: agencyNow(),
      version: current.version + 1,
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function appendProjectTimeline(
  id: string,
  type: string,
  title: string,
  detail?: string,
  actor?: string,
): void {
  mutateAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) return { rows, result: rows[0] as AgencyProject };
    const current = rows[index]!;
    const next: AgencyProject = {
      ...current,
      timeline: [...current.timeline, event(type, title, detail, actor)].slice(-200),
      updatedAt: agencyNow(),
      version: current.version + 1,
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function duplicateAgencyProject(id: string, actor = "local_operator"): AgencyProject {
  const source = getAgencyProjectRaw(id);
  if (!source) throw new SquadiaError(404, "Projeto não encontrado.");
  const now = agencyNow();
  const copy: AgencyProject = {
    ...source,
    id: agencyId("prj"),
    companyId: currentAgencyCompanyId(),
    name: `${source.name} (cópia)`.slice(0, 200),
    status: "draft",
    issueId: null,
    issueIdentifier: null,
    campaignId: null,
    timeline: [event("project_duplicated", "Projeto duplicado", `Origem: ${source.name}`, actor)],
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  return mutateAgencyCollection<AgencyProject>(AGENCY_PROJECTS_FILE, (rows) => ({
    rows: [copy, ...rows].slice(0, 300),
    result: copy,
  }));
}

export function projectProgress(projectId: string): AgencyProjectWithProgress["progress"] {
  const rows = listDeliverablesByProject(projectId);
  const total = rows.length;
  const approved = rows.filter((row) => row.status === "approved").length;
  const inProduction = rows.filter((row) => ["draft", "in_production", "in_review"].includes(row.status)).length;
  const blocked = rows.filter((row) => row.status === "blocked" || row.status === "changes_requested").length;
  const pendingApproval = rows.filter((row) => row.status === "in_review").length;
  return {
    total,
    approved,
    inProduction,
    pendingApproval,
    blocked,
    percent: total === 0 ? 0 : Math.round((approved / total) * 100),
  };
}

export function listAgencyProjectsWithProgress(): AgencyProjectWithProgress[] {
  return listAgencyProjectsRaw().map((project) => {
    const progress = projectProgress(project.id);
    let nextAction: AgencyProjectWithProgress["nextAction"] = null;
    if (project.status === "awaiting_approval") nextAction = { key: "approve_plan", label: "Revisar e aprovar plano" };
    else if (project.status === "draft") nextAction = { key: "send_for_approval", label: "Enviar plano para aprovação" };
    else if (project.status === "planned") nextAction = { key: "start", label: "Iniciar execução" };
    else if (project.status === "active" && progress.blocked > 0) nextAction = { key: "resolve_blocked", label: "Resolver entregáveis com ajustes" };
    else if (project.status === "active") nextAction = { key: "follow_up", label: "Acompanhar entregáveis e campanha" };
    else if (project.status === "in_review") nextAction = { key: "complete", label: "Revisar e concluir projeto" };
    else if (project.status === "paused") nextAction = { key: "resume", label: "Retomar projeto" };
    return { ...project, progress, nextAction };
  });
}
