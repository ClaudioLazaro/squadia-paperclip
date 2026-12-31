import {
  agencyHash,
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";

export const AGENCY_OPERATIONS_FILE = "agency-operations.json";

export type OperationState = "requested" | "confirmed" | "failed" | "unknown" | "reconciled";

export interface AgencyOperation {
  id: string;
  companyId: string | null;
  idempotencyKey: string;
  action: string;
  provider: string;
  resourceType: string;
  resourceId: string | null;
  state: OperationState;
  requestHash: string;
  requestSummary: Record<string, unknown>;
  response: unknown;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  reconciledAt: string | null;
}

const inflight = new Map<string, Promise<{ operation: AgencyOperation; result: unknown; replayed: boolean }>>();

function scopedKey(key: string): string {
  return `${currentAgencyCompanyId() ?? "legacy"}:${key}`;
}

export function listAgencyOperations(filters: {
  state?: string | null;
  action?: string | null;
  provider?: string | null;
} = {}): AgencyOperation[] {
  return readAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE)
    .filter((row) => !filters.state || row.state === filters.state)
    .filter((row) => !filters.action || row.action === filters.action)
    .filter((row) => !filters.provider || row.provider === filters.provider)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAgencyOperation(id: string): AgencyOperation | null {
  return readAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE).find((row) => row.id === id) ?? null;
}

function safeError(error: unknown): string {
  if (error instanceof SquadiaError) return error.message.slice(0, 1000);
  if (error instanceof Error) return error.message.replace(/(bearer\s+|token[=:]\s*)[^\s,;]+/gi, "$1[redacted]").slice(0, 1000);
  return String(error).slice(0, 1000);
}

function classifyFailure(error: unknown): "failed" | "unknown" {
  if (error instanceof SquadiaError) {
    return error.status >= 500 || error.status === 408 || error.status === 429 ? "unknown" : "failed";
  }
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (/timeout|timed out|econnreset|econnrefused|network|fetch failed|socket|aborted|502|503|504/.test(message)) return "unknown";
  return "failed";
}

function updateOperationState(
  id: string,
  patch: Partial<Pick<AgencyOperation, "state" | "response" | "error" | "resourceId" | "confirmedAt" | "reconciledAt" | "attempts">>,
): AgencyOperation {
  return mutateAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Operação não encontrada.");
    const next: AgencyOperation = { ...rows[index]!, ...patch, updatedAt: agencyNow() };
    rows[index] = next;
    return { rows, result: next };
  });
}

export interface RunIdempotentInput<T> {
  idempotencyKey?: string | null;
  action: string;
  provider: string;
  resourceType: string;
  resourceId?: string | null;
  /** Non-sensitive summary stored for auditing; never include credentials. */
  requestSummary?: Record<string, unknown>;
  execute: () => Promise<{ result: T; resourceId?: string | null; response?: unknown }>;
}

/**
 * Executes an external-effect operation under an idempotency key. Confirmed
 * results replay without calling the provider again; ambiguous failures are
 * persisted as `unknown` for reconciliation instead of being reported as done.
 */
export async function runIdempotentOperation<T>(
  input: RunIdempotentInput<T>,
): Promise<{ operation: AgencyOperation; result: T; replayed: boolean }> {
  const key = (input.idempotencyKey ?? "").trim() || agencyId("auto");
  const requestHash = agencyHash({
    action: input.action,
    provider: input.provider,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    summary: input.requestSummary ?? {},
  });
  const scope = scopedKey(key);
  const existingInflight = inflight.get(scope);
  if (existingInflight) {
    const done = await existingInflight;
    if (done.operation.requestHash !== requestHash) {
      throw new SquadiaError(409, "A chave de idempotência já está em uso com outro pedido.");
    }
    return { operation: done.operation, result: done.result as T, replayed: true };
  }
  const existing = readAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE)
    .find((row) => row.idempotencyKey === key);
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new SquadiaError(409, "A chave de idempotência já foi usada com parâmetros diferentes.");
    }
    if (existing.state === "confirmed" || existing.state === "reconciled") {
      return { operation: existing, result: existing.response as T, replayed: true };
    }
    throw new SquadiaError(
      409,
      existing.state === "unknown"
        ? "Operação anterior teve resultado incerto; reconcilie antes de repetir."
        : existing.state === "requested"
          ? "Operação com esta chave já está em andamento."
          : `Operação anterior falhou (${existing.error ?? "erro desconhecido"}); gere uma nova chave após corrigir o problema.`,
    );
  }

  const operation = mutateAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE, (rows) => {
    const now = agencyNow();
    const created: AgencyOperation = {
      id: agencyId("op"),
      companyId: currentAgencyCompanyId(),
      idempotencyKey: key,
      action: input.action,
      provider: input.provider,
      resourceType: input.resourceType,
      resourceId: input.resourceId?.trim() || null,
      state: "requested",
      requestHash,
      requestSummary: input.requestSummary ?? {},
      response: null,
      error: null,
      attempts: 1,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
      reconciledAt: null,
    };
    return { rows: [created, ...rows].slice(0, 1000), result: created };
  });

  const promise = (async () => {
    try {
      const executed = await input.execute();
      const updated = updateOperationState(operation.id, {
        state: "confirmed",
        response: executed.response ?? executed.result,
        resourceId: executed.resourceId?.trim() || operation.resourceId,
        confirmedAt: agencyNow(),
        error: null,
      });
      return { operation: updated, result: executed.result, replayed: false };
    } catch (error) {
      const state = classifyFailure(error);
      updateOperationState(operation.id, {
        state,
        error: safeError(error),
        attempts: operation.attempts,
      });
      throw error;
    }
  })();
  inflight.set(scope, promise as Promise<{ operation: AgencyOperation; result: unknown; replayed: boolean }>);
  try {
    return await promise;
  } finally {
    inflight.delete(scope);
  }
}

export function markAgencyOperationReconciled(
  id: string,
  outcome: { state: "confirmed" | "failed"; response?: unknown; error?: string },
): AgencyOperation {
  const current = getAgencyOperation(id);
  if (!current) throw new SquadiaError(404, "Operação não encontrada.");
  if (current.state !== "unknown") {
    throw new SquadiaError(409, `Somente operações em estado "unknown" precisam de reconciliação (atual: ${current.state}).`);
  }
  return updateOperationState(id, {
    state: outcome.state === "confirmed" ? "reconciled" : "failed",
    response: outcome.response ?? current.response,
    error: outcome.state === "failed" ? (outcome.error ?? "Falha confirmada na reconciliação") : null,
    reconciledAt: outcome.state === "confirmed" ? agencyNow() : null,
  });
}

export function operationPendingReport(projectId?: string | null): {
  pending: AgencyOperation[];
  unknown: AgencyOperation[];
  failed: AgencyOperation[];
  projectId: string | null;
} {
  const rows = readAgencyCollection<AgencyOperation>(AGENCY_OPERATIONS_FILE);
  const filtered = projectId
    ? rows.filter((row) => String(row.requestSummary.projectId ?? "") === projectId)
    : rows;
  return {
    projectId: projectId ?? null,
    pending: filtered.filter((row) => row.state === "requested"),
    unknown: filtered.filter((row) => row.state === "unknown"),
    failed: filtered.filter((row) => row.state === "failed"),
  };
}
