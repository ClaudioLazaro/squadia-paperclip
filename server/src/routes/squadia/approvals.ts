import {
  agencyHash,
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";

export const AGENCY_APPROVALS_FILE = "agency-approvals.json";

export const AGENCY_APPROVAL_TYPES = [
  "strategy",
  "budget",
  "creative",
  "video",
  "landing",
  "publication",
  "campaign_activation",
  "spend_change",
  "automation",
  "deliverable",
] as const;
export type AgencyApprovalType = (typeof AGENCY_APPROVAL_TYPES)[number];

export type AgencyApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "invalidated"
  | "expired"
  | "cancelled";

export interface AgencyApprovalComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface AgencyApprovalDecision {
  at: string;
  decision: "approve" | "reject" | "request_changes" | "cancel";
  note: string | null;
  actor: string;
}

export interface AgencyApproval {
  id: string;
  companyId: string | null;
  type: AgencyApprovalType;
  title: string;
  objective: string;
  ownerAgentId: string | null;
  ownerAgentKey: string | null;
  resourceType: string;
  resourceId: string;
  version: number;
  status: AgencyApprovalStatus;
  impact: string;
  costCents: number | null;
  currency: string;
  deadline: string | null;
  preview: Record<string, unknown>;
  conditions: Record<string, unknown>;
  fingerprint: string;
  comments: AgencyApprovalComment[];
  decisions: AgencyApprovalDecision[];
  consumedAt: string | null;
  consumedBy: string | null;
  invalidatedAt: string | null;
  invalidationReason: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAgencyApprovalInput {
  type: AgencyApprovalType;
  title: string;
  objective?: string;
  ownerAgentId?: string | null;
  ownerAgentKey?: string | null;
  resourceType: string;
  resourceId: string;
  impact?: string;
  costCents?: number | null;
  currency?: string;
  deadline?: string | null;
  preview?: Record<string, unknown>;
  conditions?: Record<string, unknown>;
  expiresAt?: string | null;
  requestedBy?: string;
}

function approvalFingerprint(input: {
  type: AgencyApprovalType;
  resourceType: string;
  resourceId: string;
  conditions: Record<string, unknown>;
}): string {
  return agencyHash({
    type: input.type,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    conditions: input.conditions,
  });
}

export function approvalIsTerminal(status: AgencyApprovalStatus): boolean {
  return status !== "pending" && status !== "approved";
}

export function listAgencyApprovals(filters: {
  status?: string | null;
  type?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
} = {}): AgencyApproval[] {
  return readAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE)
    .filter((approval) => !filters.status || approval.status === filters.status)
    .filter((approval) => !filters.type || approval.type === filters.type)
    .filter((approval) => !filters.resourceType || approval.resourceType === filters.resourceType)
    .filter((approval) => !filters.resourceId || approval.resourceId === filters.resourceId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAgencyApproval(id: string): AgencyApproval | null {
  return readAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE).find((entry) => entry.id === id) ?? null;
}

export function createAgencyApproval(input: CreateAgencyApprovalInput): AgencyApproval {
  const conditions = input.conditions ?? {};
  const now = agencyNow();
  return mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => {
    const sameResource = rows.filter(
      (row) => row.type === input.type
        && row.resourceType === input.resourceType
        && row.resourceId === input.resourceId,
    );
    const version = sameResource.reduce((max, row) => Math.max(max, row.version), 0) + 1;
    // Any new version or changed condition supersedes prior open approvals for
    // the exact same resource: an old approval can never authorize new terms.
    const superseded = rows.map((row) => {
      if (
        row.type === input.type
        && row.resourceType === input.resourceType
        && row.resourceId === input.resourceId
        && (row.status === "pending" || row.status === "approved")
      ) {
        return {
          ...row,
          status: "invalidated" as const,
          invalidatedAt: now,
          invalidationReason: `Nova versão (v${version}) criada para o mesmo recurso.`,
          updatedAt: now,
        };
      }
      return row;
    });
    const approval: AgencyApproval = {
      id: agencyId("apr"),
      companyId: currentAgencyCompanyId(),
      type: input.type,
      title: input.title.trim().slice(0, 200),
      objective: (input.objective ?? "").trim().slice(0, 2000),
      ownerAgentId: input.ownerAgentId?.trim() || null,
      ownerAgentKey: input.ownerAgentKey?.trim() || null,
      resourceType: input.resourceType.trim().slice(0, 80),
      resourceId: input.resourceId.trim().slice(0, 240),
      version,
      status: "pending",
      impact: (input.impact ?? "").trim().slice(0, 2000),
      costCents: input.costCents ?? null,
      currency: (input.currency ?? "BRL").trim().toUpperCase().slice(0, 8) || "BRL",
      deadline: input.deadline?.trim() || null,
      preview: input.preview ?? {},
      conditions,
      fingerprint: approvalFingerprint({
        type: input.type,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        conditions,
      }),
      comments: [],
      decisions: [],
      consumedAt: null,
      consumedBy: null,
      invalidatedAt: null,
      invalidationReason: null,
      expiresAt: input.expiresAt ?? null,
      createdAt: now,
      updatedAt: now,
    };
    return { rows: [approval, ...superseded].slice(0, 500), result: approval };
  });
}

export function decideAgencyApproval(
  id: string,
  decision: "approve" | "reject" | "request_changes" | "cancel",
  actor: string,
  note?: string,
): AgencyApproval {
  return mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Aprovação não encontrada.");
    const current = rows[index]!;
    const now = agencyNow();
    if (current.consumedAt) {
      throw new SquadiaError(409, "Aprovação já consumida por uma operação externa.");
    }
    if (decision === "approve" || decision === "request_changes" || decision === "reject") {
      if (current.status !== "pending" && current.status !== "changes_requested") {
        throw new SquadiaError(409, `Aprovação em estado "${current.status}" não pode ser decidida.`);
      }
    }
    if (current.expiresAt && Date.parse(current.expiresAt) < Date.now() && decision === "approve") {
      const expired: AgencyApproval = { ...current, status: "expired", updatedAt: now };
      rows[index] = expired;
      return { rows, result: expired };
    }
    const status: AgencyApprovalStatus =
      decision === "approve"
        ? "approved"
        : decision === "reject"
          ? "rejected"
          : decision === "cancel"
            ? "cancelled"
            : "changes_requested";
    const updated: AgencyApproval = {
      ...current,
      status,
      decisions: [
        ...current.decisions,
        { at: now, decision, note: (note ?? "").trim().slice(0, 2000) || null, actor },
      ].slice(-100),
      updatedAt: now,
    };
    rows[index] = updated;
    return { rows, result: updated };
  });
}

export function addAgencyApprovalComment(id: string, actor: string, body: string): AgencyApproval {
  const trimmed = body.trim();
  if (!trimmed) throw new SquadiaError(400, "Escreva um comentário.");
  return mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Aprovação não encontrada.");
    const current = rows[index]!;
    const updated: AgencyApproval = {
      ...current,
      comments: [
        ...current.comments,
        { id: agencyId("cmt"), author: actor, body: trimmed.slice(0, 4000), createdAt: agencyNow() },
      ].slice(-200),
      updatedAt: agencyNow(),
    };
    rows[index] = updated;
    return { rows, result: updated };
  });
}

/** Invalidates pending/approved authorizations whose resource or terms changed. */
export function invalidateApprovalsForResource(
  resourceType: string,
  resourceId: string,
  reason: string,
  options: { types?: AgencyApprovalType[] } = {},
): number {
  return mutateAgencyCollection<AgencyApproval, number>(AGENCY_APPROVALS_FILE, (rows) => {
    const now = agencyNow();
    let count = 0;
    const next = rows.map((row) => {
      if (
        row.resourceType === resourceType
        && row.resourceId === resourceId
        && (row.status === "pending" || row.status === "approved")
        && !row.consumedAt
        && (!options.types || options.types.includes(row.type))
      ) {
        count += 1;
        return {
          ...row,
          status: "invalidated" as const,
          invalidatedAt: now,
          invalidationReason: reason.slice(0, 500),
          updatedAt: now,
        };
      }
      return row;
    });
    return { rows: next, result: count };
  });
}

/**
 * Consumes an approved authorization exactly once. The caller must supply the
 * canonical terms it is about to execute; if they differ from what the user
 * approved (budget, price, resource version, payload), the operation is denied.
 */
export function consumeAgencyApproval(input: {
  id: string | null | undefined;
  type: AgencyApprovalType;
  resourceType: string;
  resourceId: string;
  conditions: Record<string, unknown>;
  actor?: string;
}): AgencyApproval {
  const id = (input.id ?? "").trim();
  if (!id) {
    throw new SquadiaError(409, "Aprovação obrigatória ausente para esta operação externa.");
  }
  const current = getAgencyApproval(id);
  if (!current) throw new SquadiaError(404, "Aprovação não encontrada.");
  const now = agencyNow();
  if (current.type !== input.type || current.resourceType !== input.resourceType || current.resourceId !== input.resourceId) {
    throw new SquadiaError(409, "Aprovação não corresponde a este recurso ou operação.");
  }
  if (current.status !== "approved") {
    throw new SquadiaError(409, `Aprovação em estado "${current.status}" não autoriza a operação.`);
  }
  if (current.consumedAt) throw new SquadiaError(409, "Aprovação já utilizada.");
  if (current.expiresAt && Date.parse(current.expiresAt) < Date.now()) {
    mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => ({
      rows: rows.map((row) => (row.id === id ? { ...row, status: "expired" as const, updatedAt: now } : row)),
      result: rows.find((row) => row.id === id) as AgencyApproval,
    }));
    throw new SquadiaError(409, "Aprovação expirada.");
  }
  const expected = approvalFingerprint({
    type: current.type,
    resourceType: current.resourceType,
    resourceId: current.resourceId,
    conditions: input.conditions,
  });
  if (expected !== current.fingerprint) {
    mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => ({
      rows: rows.map((row) => (row.id === id
        ? {
            ...row,
            status: "invalidated" as const,
            invalidatedAt: now,
            invalidationReason: "Condições ou versão atuais diferentes das aprovadas.",
            updatedAt: now,
          }
        : row)),
      result: rows.find((row) => row.id === id) as AgencyApproval,
    }));
    throw new SquadiaError(409, "As condições mudaram desde a aprovação. Solicite uma nova aprovação.");
  }
  return mutateAgencyCollection<AgencyApproval>(AGENCY_APPROVALS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Aprovação não encontrada.");
    const latest = rows[index]!;
    if (latest.status !== "approved") throw new SquadiaError(409, `Aprovação em estado "${latest.status}" não autoriza a operação.`);
    if (latest.consumedAt) throw new SquadiaError(409, "Aprovação já utilizada.");
    const updated: AgencyApproval = {
      ...latest,
      consumedAt: now,
      consumedBy: input.actor ?? "local_operator",
      updatedAt: now,
    };
    rows[index] = updated;
    return { rows, result: updated };
  });
}

export function compareAgencyApprovals(leftId: string, rightId: string): {
  left: AgencyApproval;
  right: AgencyApproval;
  differences: Array<{ field: string; left: unknown; right: unknown }>;
} {
  const left = getAgencyApproval(leftId);
  const right = getAgencyApproval(rightId);
  if (!left || !right) throw new SquadiaError(404, "Aprovação não encontrada.");
  const fields = ["type", "title", "objective", "impact", "costCents", "currency", "deadline", "conditions", "preview", "version"] as const;
  const differences = fields
    .filter((field) => JSON.stringify(left[field]) !== JSON.stringify(right[field]))
    .map((field) => ({ field, left: left[field], right: right[field] }));
  return { left, right, differences };
}
