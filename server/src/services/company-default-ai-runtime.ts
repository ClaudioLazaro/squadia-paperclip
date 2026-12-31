import { and, eq, ne, sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import {
  agents,
  companyFastResponses,
  connectionGrants,
  toolConnectionInstalls,
  toolConnections,
} from "@paperclipai/db";
import {
  OPENCODE_PROVIDER_CREDENTIAL_ENV_KEYS,
  aiConnectionMetadataSchema,
  aiRoutingModel,
  aiRuntimeConnectionBindingSchema,
  isAiConnectionCompatible,
  type AiConnectionMetadata,
  type AiProvider,
  type AiProviderRouting,
} from "@paperclipai/shared";
import { DEFAULT_CLAUDE_LOCAL_MODEL } from "@paperclipai/adapter-claude-local";

/**
 * Metadata marker written when an agent receives the company's fast-response
 * connection/model because nothing else configured its Harness/Runtime. It lets
 * later reads distinguish an inherited default from an explicit user choice so
 * changing the company default can follow through without overwriting agents
 * someone configured by hand.
 */
export const COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY = "companyDefaultAiRuntime";
export const COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY = "companyDefaultAiRuntimeDiagnostic";

const INHERITED_AUTH_ENV_KEYS = new Set<string>([
  ...Object.values(OPENCODE_PROVIDER_CREDENTIAL_ENV_KEYS).flat(),
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_MODEL",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "ANTHROPIC_BEDROCK_BASE_URL",
  "COPILOT_GITHUB_TOKEN",
  "GEMINI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GEMINI_BASE_URL",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "CODEX_HOME",
  "OPENAI_BASE_URL",
  "OPENROUTER_API_KEY",
  "XAI_API_KEY",
  "GROK_API_KEY",
  "GROK_HOME",
  "XAI_BASE_URL",
  "OPENCODE_AUTH_JSON",
  "OPENCODE_CONFIG_CONTENT",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_DIR",
  "PAPERCLIP_OPENCODE_PROVIDERS",
]);

interface InheritedMarker {
  source: "company_fast_response";
  connectionId: string;
  grantId: string;
  provider: AiProvider;
  method: "api_key";
  model: string;
  adapterType: string;
  runnerProvider: string | null;
  acpxAgent: string | null;
}

export interface ResolvedCompanyDefaultAiRuntime {
  companyId: string;
  connectionId: string;
  grantId: string;
  connectionName: string;
  model: string;
  metadata: AiConnectionMetadata;
  routing?: AiProviderRouting;
}

export type CompanyDefaultAiRuntimeUnavailableCode =
  | "connection_missing"
  | "grant_missing"
  | "grant_not_shared"
  | "grant_inactive"
  | "connection_disabled"
  | "connection_unhealthy"
  | "connection_incompatible"
  | "connection_not_installed";

export type CompanyDefaultAiRuntimeInspection =
  | { status: "unconfigured" }
  | {
      status: "unavailable";
      code: CompanyDefaultAiRuntimeUnavailableCode;
      message: string;
      connectionId?: string | null;
      grantId?: string | null;
    }
  | { status: "active"; runtime: ResolvedCompanyDefaultAiRuntime };

export interface CompanyDefaultAiRuntimeAgentInput {
  adapterType?: string | null;
  adapterConfig?: unknown;
  runtimeConfig?: unknown;
  metadata?: unknown;
}

export interface AppliedCompanyDefaultAiRuntime {
  adapterType: string;
  adapterConfig: Record<string, unknown>;
  runtimeConfig: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function hasNonEmptyEnvBinding(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  const record = asRecord(value);
  if (!record) return false;
  if (record.type === "plain") return typeof record.value === "string" && record.value.trim().length > 0;
  if (record.type === "secret_ref") return typeof record.secretId === "string" && record.secretId.trim().length > 0;
  if (record.type === "user_secret_ref") return typeof record.key === "string" && record.key.trim().length > 0;
  return Object.keys(record).length > 0;
}

function hasExplicitProviderAuthEnv(adapterConfig: Record<string, unknown>): boolean {
  const env = asRecord(adapterConfig.env);
  if (!env) return false;
  return Object.entries(env).some(
    ([key, value]) => INHERITED_AUTH_ENV_KEYS.has(key) && hasNonEmptyEnvBinding(value),
  );
}

function isEligibleDefaultHarness(adapterType: string | null | undefined, adapterConfig: Record<string, unknown>): boolean {
  if (adapterType === "claude_local") return true;
  if (adapterType !== "paperclip_runner") return false;
  const provider = asNonEmptyString(adapterConfig.provider);
  const acpxAgent = asNonEmptyString(adapterConfig.acpxAgent);
  return (provider === null || provider === "acpx") && (acpxAgent === null || acpxAgent === "claude");
}

function isDefaultClaudeModel(model: unknown): boolean {
  const normalized = asNonEmptyString(model);
  return normalized === null || normalized === DEFAULT_CLAUDE_LOCAL_MODEL;
}

function parseMarker(metadata: unknown): InheritedMarker | null {
  const record = asRecord(asRecord(metadata)?.[COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]);
  if (!record) return null;
  if (record.source !== "company_fast_response") return null;
  const connectionId = asNonEmptyString(record.connectionId);
  const grantId = asNonEmptyString(record.grantId);
  const provider = asNonEmptyString(record.provider);
  const method = asNonEmptyString(record.method);
  const model = asNonEmptyString(record.model);
  const adapterType = asNonEmptyString(record.adapterType);
  if (!connectionId || !grantId || !provider || method !== "api_key" || !model || !adapterType) return null;
  if (!["anthropic", "openai", "openrouter", "xai", "github", "google"].includes(provider)) return null;
  return {
    source: "company_fast_response",
    connectionId,
    grantId,
    provider: provider as AiProvider,
    method,
    model,
    adapterType,
    runnerProvider: asNonEmptyString(record.runnerProvider),
    acpxAgent: asNonEmptyString(record.acpxAgent),
  };
}

function sameBinding(
  left: unknown,
  right: Pick<InheritedMarker, "connectionId" | "grantId" | "provider" | "method">,
): boolean {
  const parsed = aiRuntimeConnectionBindingSchema.safeParse(left);
  if (!parsed.success || parsed.data.mode !== "shared") return false;
  return (
    parsed.data.connectionId === right.connectionId
    && parsed.data.grantId === right.grantId
    && parsed.data.provider === right.provider
    && parsed.data.method === right.method
  );
}

function isFollowingCompanyDefault(
  agent: CompanyDefaultAiRuntimeAgentInput,
  marker: InheritedMarker,
): boolean {
  const config = asRecord(agent.adapterConfig) ?? {};
  const runtime = asRecord(agent.runtimeConfig) ?? {};
  if (!sameBinding(runtime.aiConnection, marker)) return false;
  return (
    agent.adapterType === marker.adapterType
    && asNonEmptyString(config.model) === marker.model
    && asNonEmptyString(config.provider) === marker.runnerProvider
    && asNonEmptyString(config.acpxAgent) === marker.acpxAgent
  );
}

/**
 * The agent never chose a Harness/Runtime: default Claude harness, default
 * model, no managed binding and no provider credential overrides in env.
 */
export function isAgentRuntimeUnconfigured(
  agent: CompanyDefaultAiRuntimeAgentInput,
): boolean {
  const config = asRecord(agent.adapterConfig) ?? {};
  const runtime = asRecord(agent.runtimeConfig) ?? {};
  if (runtime.aiConnection !== undefined && runtime.aiConnection !== null) return false;
  if (!isEligibleDefaultHarness(agent.adapterType, config)) return false;
  if (hasExplicitProviderAuthEnv(config)) return false;
  return isDefaultClaudeModel(config.model);
}

export function shouldApplyCompanyDefaultAiRuntime(
  agent: CompanyDefaultAiRuntimeAgentInput,
): boolean {
  const marker = parseMarker(agent.metadata);
  if (marker && isFollowingCompanyDefault(agent, marker)) return true;
  return isAgentRuntimeUnconfigured(agent);
}

function modelForHarness(
  resolved: ResolvedCompanyDefaultAiRuntime,
  adapterType: string,
  adapterConfig: Record<string, unknown>,
): string {
  const runningOnPaperclipAcpx = adapterType === "paperclip_runner"
    && asNonEmptyString(adapterConfig.provider) === "acpx";
  if (resolved.routing && !runningOnPaperclipAcpx) {
    // Paperclip Runner adapters normalize the routed model prefix at run time.
    return aiRoutingModel(resolved.routing, adapterType, resolved.model);
  }
  return resolved.model;
}

/**
 * Apply the resolved company default to one agent when its harness can use it.
 * Returns null when the agent's harness is incompatible with the connection.
 */
export function applyCompanyDefaultAiRuntime(
  agent: CompanyDefaultAiRuntimeAgentInput,
  resolved: ResolvedCompanyDefaultAiRuntime,
): AppliedCompanyDefaultAiRuntime | null {
  const adapterType = agent.adapterType ?? null;
  if (!adapterType) return null;
  if (resolved.metadata.method !== "api_key") return null;
  const adapterConfig = asRecord(agent.adapterConfig) ?? {};
  const runtimeConfig = asRecord(agent.runtimeConfig) ?? {};
  const metadata = asRecord(agent.metadata) ?? {};
  const model = modelForHarness(resolved, adapterType, adapterConfig);
  if (!model) return null;
  if (
    !isAiConnectionCompatible(
      resolved.metadata,
      adapterType,
      model,
      adapterConfig.provider,
      adapterConfig.acpxAgent,
    )
  ) {
    return null;
  }
  const binding = {
    mode: "shared" as const,
    provider: resolved.metadata.provider,
    method: "api_key" as const,
    connectionId: resolved.connectionId,
    grantId: resolved.grantId,
  };
  if (!aiRuntimeConnectionBindingSchema.safeParse(binding).success) return null;
  const marker: InheritedMarker = {
    source: "company_fast_response",
    connectionId: resolved.connectionId,
    grantId: resolved.grantId,
    provider: resolved.metadata.provider,
    method: "api_key",
    model,
    adapterType,
    runnerProvider: asNonEmptyString(adapterConfig.provider),
    acpxAgent: asNonEmptyString(adapterConfig.acpxAgent),
  };
  const nextMetadata: Record<string, unknown> = {
    ...metadata,
    [COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]: marker,
  };
  delete nextMetadata[COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY];
  return {
    adapterType,
    adapterConfig: { ...adapterConfig, model },
    runtimeConfig: { ...runtimeConfig, aiConnection: binding },
    metadata: nextMetadata,
  };
}

/**
 * Inspect the company default AI runtime configured in Settings → Connections
 * → Fast response. Returns an explicit diagnostic when a configured default is
 * no longer usable so inherited agents can explain why they are unavailable.
 */
export async function inspectCompanyDefaultAiRuntime(
  db: Db,
  companyId: string,
): Promise<CompanyDefaultAiRuntimeInspection> {
  const [fast] = await db
    .select()
    .from(companyFastResponses)
    .where(eq(companyFastResponses.companyId, companyId))
    .limit(1);
  if (!fast || !fast.enabled || !fast.connectionId || !fast.grantId) {
    return { status: "unconfigured" };
  }
  const model = asNonEmptyString(fast.model);
  if (!model) {
    return {
      status: "unavailable",
      code: "connection_incompatible",
      message: "A Resposta rápida da empresa está sem modelo configurado.",
      connectionId: fast.connectionId,
      grantId: fast.grantId,
    };
  }
  const unavailable = (
    code: CompanyDefaultAiRuntimeUnavailableCode,
    message: string,
  ): CompanyDefaultAiRuntimeInspection => ({
    status: "unavailable",
    code,
    message,
    connectionId: fast.connectionId,
    grantId: fast.grantId,
  });
  const [connection] = await db
    .select()
    .from(toolConnections)
    .where(and(eq(toolConnections.companyId, companyId), eq(toolConnections.id, fast.connectionId)))
    .limit(1);
  if (!connection) {
    return unavailable("connection_missing", "A conexão de IA configurada não existe mais.");
  }
  const [grant] = await db
    .select()
    .from(connectionGrants)
    .where(and(
      eq(connectionGrants.companyId, companyId),
      eq(connectionGrants.id, fast.grantId),
      eq(connectionGrants.connectionId, connection.id),
    ))
    .limit(1);
  if (!grant) {
    return unavailable("grant_missing", "A autorização da conexão de IA não existe mais.");
  }
  if (connection.connectionPurpose !== "ai") {
    return unavailable("connection_incompatible", "A conexão configurada não é uma conexão de IA.");
  }
  if (grant.kind !== "organization") {
    return unavailable("grant_not_shared", "A conexão padrão precisa ser compartilhada com toda a empresa.");
  }
  if (grant.status !== "active") {
    return unavailable("grant_inactive", "A autorização da conexão de IA foi revogada ou está inativa.");
  }
  if (!connection.enabled || connection.status !== "active") {
    return unavailable("connection_disabled", "A conexão de IA está desabilitada ou inativa.");
  }
  if (connection.healthStatus !== "ok") {
    return unavailable("connection_unhealthy", "A conexão de IA está expirada, desconectada ou precisa ser reconectada.");
  }
  const parsedMetadata = aiConnectionMetadataSchema.safeParse(connection.config.ai);
  if (!parsedMetadata.success) {
    return unavailable("connection_incompatible", "Os metadados da conexão de IA são inválidos.");
  }
  const metadata = parsedMetadata.data;
  if (metadata.method !== "api_key") {
    return unavailable("connection_incompatible", "A conexão padrão precisa usar autenticação por API key.");
  }
  if (metadata.routing?.kind === "plugin" || metadata.routing?.kind === "microsoft-foundry") {
    return unavailable("connection_incompatible", "Este tipo de conexão não pode ser herdado automaticamente.");
  }
  if (fast.provider && metadata.provider !== fast.provider) {
    return unavailable("connection_incompatible", "O provedor da conexão não corresponde à configuração da Resposta rápida.");
  }
  const [companyInstall] = await db
    .select({ id: toolConnectionInstalls.id })
    .from(toolConnectionInstalls)
    .where(
      and(
        eq(toolConnectionInstalls.companyId, companyId),
        eq(toolConnectionInstalls.connectionId, connection.id),
        eq(toolConnectionInstalls.targetType, "company"),
        eq(toolConnectionInstalls.targetId, companyId),
      ),
    )
    .limit(1);
  if (!companyInstall) {
    return unavailable("connection_not_installed", "A conexão de IA não está instalada para os agentes da empresa.");
  }
  return {
    status: "active",
    runtime: {
      companyId,
      connectionId: connection.id,
      grantId: grant.id,
      connectionName: connection.name,
      model,
      metadata,
      routing: metadata.routing,
    },
  };
}

export async function resolveCompanyDefaultAiRuntime(
  db: Db,
  companyId: string,
): Promise<ResolvedCompanyDefaultAiRuntime | null> {
  const inspection = await inspectCompanyDefaultAiRuntime(db, companyId);
  return inspection.status === "active" ? inspection.runtime : null;
}

function appliedMatchesCurrentAgent(
  agent: {
    adapterType: string | null;
    adapterConfig: Record<string, unknown>;
    runtimeConfig: Record<string, unknown>;
    metadata: Record<string, unknown> | null;
  },
  applied: AppliedCompanyDefaultAiRuntime,
): boolean {
  const currentConfig = asRecord(agent.adapterConfig) ?? {};
  const currentRuntime = asRecord(agent.runtimeConfig) ?? {};
  if (agent.adapterType !== applied.adapterType) return false;
  if (asNonEmptyString(currentConfig.model) !== asNonEmptyString(applied.adapterConfig.model)) return false;
  const currentBinding = aiRuntimeConnectionBindingSchema.safeParse(currentRuntime.aiConnection);
  const nextBinding = aiRuntimeConnectionBindingSchema.safeParse(applied.runtimeConfig.aiConnection);
  if (!currentBinding.success || !nextBinding.success) return false;
  if (
    currentBinding.data.mode !== "shared"
    || nextBinding.data.mode !== "shared"
    || currentBinding.data.connectionId !== nextBinding.data.connectionId
    || currentBinding.data.grantId !== nextBinding.data.grantId
    || currentBinding.data.provider !== nextBinding.data.provider
    || currentBinding.data.method !== nextBinding.data.method
  ) return false;
  const currentMarker = parseMarker(agent.metadata);
  const nextMarker = parseMarker(applied.metadata);
  if (!currentMarker || !nextMarker) return false;
  if (asRecord(agent.metadata)?.[COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY] !== undefined) return false;
  return (
    currentMarker.source === nextMarker.source
    && currentMarker.connectionId === nextMarker.connectionId
    && currentMarker.grantId === nextMarker.grantId
    && currentMarker.provider === nextMarker.provider
    && currentMarker.method === nextMarker.method
    && currentMarker.model === nextMarker.model
    && currentMarker.adapterType === nextMarker.adapterType
    && currentMarker.runnerProvider === nextMarker.runnerProvider
    && currentMarker.acpxAgent === nextMarker.acpxAgent
  );
}

export interface ReconcileCompanyDefaultAiRuntimesResult {
  companies: number;
  scanned: number;
  updated: number;
  skipped: number;
  diagnosed: number;
  errors: number;
}

function diagnosticMatches(metadata: unknown, diagnostic: Record<string, unknown>): boolean {
  const current = asRecord(asRecord(metadata)?.[COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY]);
  return Boolean(
    current
    && current.state === diagnostic.state
    && current.code === diagnostic.code
    && current.message === diagnostic.message,
  );
}

async function reconcileCompanyLocked(
  tx: Db,
  companyId: string,
  inspection: CompanyDefaultAiRuntimeInspection,
  result: ReconcileCompanyDefaultAiRuntimesResult,
): Promise<void> {
  const agentRows = await tx
    .select({
      id: agents.id,
      adapterType: agents.adapterType,
      adapterConfig: agents.adapterConfig,
      runtimeConfig: agents.runtimeConfig,
      metadata: agents.metadata,
      lifecycleState: agents.lifecycleState,
      lifecycleHolds: agents.lifecycleHolds,
    })
    .from(agents)
    .where(and(eq(agents.companyId, companyId), ne(agents.status, "terminated")));
  for (const agent of agentRows) {
    result.scanned += 1;
    if (
      agent.lifecycleHolds?.includes("setup")
      || agent.lifecycleState === "terminated"
      || agent.lifecycleState === "rejected"
      || agent.lifecycleState === "terminating"
      || agent.lifecycleState === "cleaning_up"
    ) {
      continue;
    }
    if (inspection.status === "unavailable") {
      const marker = parseMarker(agent.metadata);
      if (!marker || marker.connectionId !== inspection.connectionId || marker.grantId !== inspection.grantId) {
        continue;
      }
      const diagnostic = {
        state: "unavailable",
        code: inspection.code,
        message: inspection.message,
      };
      if (diagnosticMatches(agent.metadata, diagnostic)) continue;
      const metadata = asRecord(agent.metadata) ?? {};
      await tx
        .update(agents)
        .set({
          metadata: { ...metadata, [COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY]: diagnostic },
          updatedAt: new Date(),
        })
        .where(and(eq(agents.id, agent.id), eq(agents.companyId, companyId)));
      result.diagnosed += 1;
      continue;
    }
    if (inspection.status !== "active") continue;
    if (!shouldApplyCompanyDefaultAiRuntime(agent)) continue;
    const applied = applyCompanyDefaultAiRuntime(agent, inspection.runtime);
    if (!applied) {
      result.skipped += 1;
      continue;
    }
    const current = {
      adapterType: agent.adapterType,
      adapterConfig: asRecord(agent.adapterConfig) ?? {},
      runtimeConfig: asRecord(agent.runtimeConfig) ?? {},
      metadata: asRecord(agent.metadata),
    };
    if (appliedMatchesCurrentAgent(current, applied)) continue;
    await tx
      .update(agents)
      .set({
        adapterConfig: applied.adapterConfig,
        runtimeConfig: applied.runtimeConfig,
        metadata: applied.metadata,
        harnessVerifiedDigest: null,
        harnessVerifiedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(agents.id, agent.id), eq(agents.companyId, companyId)));
    result.updated += 1;
  }
}

/**
 * Idempotently assign the company fast-response connection/model to every
 * unconfigured agent (and follow later default changes for agents that still
 * carry the inherited marker). Explicit harness/runtime choices are untouched.
 * Reconciliation is serialized per company with a transaction-scoped advisory
 * lock so startup, settings saves and concurrent requests cannot race.
 */
export async function reconcileCompanyDefaultAiRuntimes(
  db: Db,
  options: { companyId?: string } = {},
): Promise<ReconcileCompanyDefaultAiRuntimesResult> {
  const result: ReconcileCompanyDefaultAiRuntimesResult = {
    companies: 0,
    scanned: 0,
    updated: 0,
    skipped: 0,
    diagnosed: 0,
    errors: 0,
  };
  const fastRows = await db
    .select({ companyId: companyFastResponses.companyId })
    .from(companyFastResponses)
    .where(options.companyId ? eq(companyFastResponses.companyId, options.companyId) : undefined);
  for (const { companyId } of fastRows) {
    result.companies += 1;
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`squadia-company-default-ai:${companyId}`}))`);
        const inspection = await inspectCompanyDefaultAiRuntime(tx as unknown as Db, companyId);
        await reconcileCompanyLocked(tx as unknown as Db, companyId, inspection, result);
      });
    } catch (error) {
      result.errors += 1;
      console.error(
        `company default AI runtime reconciliation failed for company ${companyId}`,
        error,
      );
    }
  }
  return result;
}
