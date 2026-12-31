import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  agents,
  authUsers,
  closeRegisteredClients,
  companies,
  companyFastResponses,
  companyMemberships,
  connectionGrants,
  createDb,
  toolApplications,
  toolConnectionInstalls,
  toolConnections,
} from "@paperclipai/db";
import {
  COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY,
  COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY,
  applyCompanyDefaultAiRuntime,
  inspectCompanyDefaultAiRuntime,
  isAgentRuntimeUnconfigured,
  reconcileCompanyDefaultAiRuntimes,
  shouldApplyCompanyDefaultAiRuntime,
  type ResolvedCompanyDefaultAiRuntime,
} from "../services/company-default-ai-runtime.js";
import { startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { agentRoutes } from "../routes/agents.js";
import { errorHandler } from "../middleware/index.js";

let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
const externalTestDatabaseUrl = process.env.PAPERCLIP_TEST_DATABASE_URL?.trim();
let db: ReturnType<typeof createDb>;

beforeAll(async () => {
  if (externalTestDatabaseUrl) db = createDb(externalTestDatabaseUrl);
  else {
    database = await startEmbeddedPostgresTestDatabase("paperclip-company-default-ai-");
    db = createDb(database.connectionString);
  }
}, 90_000);

afterAll(async () => {
  if (externalTestDatabaseUrl) await closeRegisteredClients(externalTestDatabaseUrl);
  await db?.$client.end();
  await database?.cleanup();
  vi.unstubAllEnvs();
});

const deepseekRouting = {
  kind: "deepseek" as const,
  protocol: "chat" as const,
  auth: "bearer" as const,
  models: [],
};

function resolvedDeepSeek(overrides: Partial<ResolvedCompanyDefaultAiRuntime> = {}): ResolvedCompanyDefaultAiRuntime {
  return {
    companyId: randomUUID(),
    connectionId: randomUUID(),
    grantId: randomUUID(),
    connectionName: "Company DeepSeek",
    model: "deepseek-flash",
    metadata: {
      provider: "openai",
      method: "api_key",
      routing: deepseekRouting,
    },
    routing: deepseekRouting,
    ...overrides,
  };
}

describe("company default AI runtime helpers", () => {
  it("recognizes only genuinely unconfigured default Claude agents", () => {
    expect(isAgentRuntimeUnconfigured({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" },
      runtimeConfig: {},
    })).toBe(true);
    expect(isAgentRuntimeUnconfigured({
      adapterType: "claude_local",
      adapterConfig: { model: "" },
      runtimeConfig: {},
    })).toBe(true);
    expect(isAgentRuntimeUnconfigured({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-sonnet-5-5" },
      runtimeConfig: {},
    })).toBe(false);
    expect(isAgentRuntimeUnconfigured({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5", env: { ANTHROPIC_API_KEY: "fixture" } },
      runtimeConfig: {},
    })).toBe(false);
    expect(isAgentRuntimeUnconfigured({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" },
      runtimeConfig: { aiConnection: { provider: "openai", method: "api_key", mode: "responsible_user" } },
    })).toBe(false);
    expect(isAgentRuntimeUnconfigured({
      adapterType: "codex_local",
      adapterConfig: { model: "gpt-6.1-sol" },
      runtimeConfig: {},
    })).toBe(false);
  });

  it("applies the company connection and model without disturbing unrelated config", () => {
    const resolved = resolvedDeepSeek();
    const applied = applyCompanyDefaultAiRuntime({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5", cwd: "/tmp/agent" },
      runtimeConfig: { heartbeat: { enabled: false } },
      metadata: { source: "import" },
    }, resolved);
    expect(applied).not.toBeNull();
    expect(applied!.adapterConfig).toEqual({
      provider: "acpx",
      acpxAgent: "claude",
      model: "deepseek-flash",
      cwd: "/tmp/agent",
    });
    expect(applied!.runtimeConfig).toEqual({
      heartbeat: { enabled: false },
      aiConnection: {
        mode: "shared",
        provider: "openai",
        method: "api_key",
        connectionId: resolved.connectionId,
        grantId: resolved.grantId,
      },
    });
    expect(applied!.metadata).toMatchObject({
      source: "import",
      [COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]: {
        source: "company_fast_response",
        connectionId: resolved.connectionId,
        grantId: resolved.grantId,
        model: "deepseek-flash",
        adapterType: "paperclip_runner",
      },
    });
    expect(shouldApplyCompanyDefaultAiRuntime({
      adapterType: "paperclip_runner",
      adapterConfig: applied!.adapterConfig,
      runtimeConfig: applied!.runtimeConfig,
      metadata: applied!.metadata,
    })).toBe(true);
    // Explicit edits after inheritance make the marker stale and stop following.
    expect(shouldApplyCompanyDefaultAiRuntime({
      adapterType: "paperclip_runner",
      adapterConfig: { ...applied!.adapterConfig, model: "claude-sonnet-5-5" },
      runtimeConfig: applied!.runtimeConfig,
      metadata: applied!.metadata,
    })).toBe(false);
  });

  it("declines harnesses incompatible with the company connection", () => {
    const resolved = resolvedDeepSeek({
      metadata: { provider: "openai", method: "api_key" },
      routing: undefined,
    });
    expect(applyCompanyDefaultAiRuntime({
      adapterType: "paperclip_runner",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" },
      runtimeConfig: {},
    }, resolved)).toBeNull();
  });
});

async function companyFixture() {
  const companyId = randomUUID();
  const userId = `owner-${companyId}`;
  const connectionId = randomUUID();
  const grantId = randomUUID();
  const applicationId = randomUUID();
  await db.insert(authUsers).values({
    id: userId,
    name: "Company owner",
    email: `${userId}@example.test`,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await db.insert(companies).values({
    id: companyId,
    name: "Default runtime test",
    issuePrefix: `D${companyId.slice(0, 7)}`,
    defaultResponsibleUserId: userId,
  });
  await db.insert(companyMemberships).values({
    companyId,
    principalType: "user",
    principalId: userId,
    membershipRole: "owner",
    status: "active",
  });
  await db.insert(toolApplications).values({
    id: applicationId,
    companyId,
    name: `AI ${companyId}`,
    applicationKey: `ai-${companyId}`,
    type: "rest_api",
  });
  await db.insert(toolConnections).values({
    id: connectionId,
    companyId,
    applicationId,
    name: "Company DeepSeek",
    uid: `company-deepseek-${companyId}`,
    connectionPurpose: "ai",
    transport: "runtime_auth",
    authKind: "api_key",
    status: "active",
    enabled: true,
    healthStatus: "ok",
    config: {
      ai: {
        provider: "openai",
        method: "api_key",
        routing: deepseekRouting,
      },
    },
  });
  await db.insert(connectionGrants).values({
    id: grantId,
    companyId,
    connectionId,
    kind: "organization",
    status: "active",
    isDefault: true,
    createdByUserId: userId,
  });
  await db.insert(toolConnectionInstalls).values({
    companyId,
    connectionId,
    targetType: "company",
    targetId: companyId,
    createdByUserId: userId,
  });
  await db.insert(companyFastResponses).values({
    companyId,
    connectionId,
    grantId,
    model: "deepseek-flash",
    provider: "openai",
    enabled: true,
    allowSponsored: true,
  });
  return { companyId, userId, connectionId, grantId };
}

async function insertAgent(companyId: string, overrides: {
  name: string;
  adapterConfig?: Record<string, unknown>;
  runtimeConfig?: Record<string, unknown>;
  metadata?: Record<string, unknown> | null;
}) {
  const id = randomUUID();
  await db.insert(agents).values({
    id,
    companyId,
    name: overrides.name,
    role: "engineer",
    adapterType: "paperclip_runner",
    adapterConfig: overrides.adapterConfig ?? { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" },
    runtimeConfig: overrides.runtimeConfig ?? {},
    metadata: overrides.metadata ?? null,
  });
  return id;
}

async function getAgent(id: string) {
  const [row] = await db.select().from(agents).where(eq(agents.id, id));
  return row!;
}

describe("reconcileCompanyDefaultAiRuntimes", () => {
  it("backfills unconfigured agents, follows later default changes, and never overwrites explicit choices", async () => {
    const f = await companyFixture();
    const inheritedId = await insertAgent(f.companyId, { name: "Unconfigured specialist" });
    const explicitModelId = await insertAgent(f.companyId, {
      name: "Explicit model specialist",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-sonnet-5-5" },
    });
    const explicitEnvId = await insertAgent(f.companyId, {
      name: "Explicit env specialist",
      adapterConfig: { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5", env: { ANTHROPIC_API_KEY: "fixture" } },
    });
    const explicitBindingId = await insertAgent(f.companyId, {
      name: "Explicit binding specialist",
      runtimeConfig: {
        aiConnection: {
          mode: "shared",
          provider: "openai",
          method: "api_key",
          connectionId: f.connectionId,
          grantId: f.grantId,
        },
      },
      metadata: { source: "manual" },
    });

    const first = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(first).toMatchObject({ companies: 1, updated: 1, skipped: 0, errors: 0 });

    const inherited = await getAgent(inheritedId);
    expect(inherited.adapterConfig).toMatchObject({ model: "deepseek-flash", provider: "acpx", acpxAgent: "claude" });
    expect(inherited.runtimeConfig).toMatchObject({
      aiConnection: {
        mode: "shared",
        provider: "openai",
        method: "api_key",
        connectionId: f.connectionId,
        grantId: f.grantId,
      },
    });
    expect(inherited.metadata).toMatchObject({
      [COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]: {
        source: "company_fast_response",
        connectionId: f.connectionId,
        grantId: f.grantId,
        model: "deepseek-flash",
      },
    });
    expect((await getAgent(explicitModelId)).adapterConfig).toMatchObject({ model: "claude-sonnet-5-5" });
    expect((await getAgent(explicitModelId)).runtimeConfig).not.toHaveProperty("aiConnection");
    expect((await getAgent(explicitEnvId)).adapterConfig).toMatchObject({ model: "claude-opus-5-5" });
    expect((await getAgent(explicitBindingId)).metadata).toEqual({ source: "manual" });

    const second = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(second.updated).toBe(0);

    await db.update(companyFastResponses).set({ model: "deepseek-chat" }).where(eq(companyFastResponses.companyId, f.companyId));
    const third = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(third.updated).toBe(1);
    expect((await getAgent(inheritedId)).adapterConfig).toMatchObject({ model: "deepseek-chat" });
    expect((await getAgent(explicitModelId)).adapterConfig).toMatchObject({ model: "claude-sonnet-5-5" });
    expect((await getAgent(explicitBindingId)).adapterConfig).toMatchObject({ model: "claude-opus-5-5" });
  });

  it("stops applying when the grant is not an active organization-wide grant", async () => {
    const f = await companyFixture();
    const agentId = await insertAgent(f.companyId, { name: "Unconfigured specialist" });
    await db.update(connectionGrants).set({
      kind: "user",
      isDefault: false,
      subjectUserId: f.userId,
    }).where(eq(connectionGrants.id, f.grantId));
    const result = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(result.updated).toBe(0);
    expect((await getAgent(agentId)).adapterConfig).toMatchObject({ model: "claude-opus-5-5" });
  });
});

describe("agent creation inherits the company default AI runtime", () => {
  it("fills an unconfigured new agent from fast response while preserving explicit models", async () => {
    const f = await companyFixture();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).actor = { type: "board", userId: f.userId, source: "session", isInstanceAdmin: true, companyIds: [f.companyId] };
      next();
    });
    app.use("/api", agentRoutes(db));
    app.use(errorHandler);

    const inheritedRes = await request(app)
      .post(`/api/companies/${f.companyId}/agents`)
      .send({ name: "Novo agente sem runtime", role: "engineer", adapterType: "claude_local", adapterConfig: {} });
    expect(inheritedRes.status, JSON.stringify(inheritedRes.body)).toBe(201);
    expect(inheritedRes.body.adapterConfig).toMatchObject({ model: "deepseek-flash" });
    expect(inheritedRes.body.runtimeConfig.aiConnection).toMatchObject({
      mode: "shared",
      provider: "openai",
      method: "api_key",
      connectionId: f.connectionId,
      grantId: f.grantId,
    });
    expect(inheritedRes.body.metadata).toMatchObject({
      [COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]: { source: "company_fast_response", model: "deepseek-flash" },
    });

    const explicitRes = await request(app)
      .post(`/api/companies/${f.companyId}/agents`)
      .send({
        name: "Agente com modelo explícito",
        role: "engineer",
        adapterType: "claude_local",
        adapterConfig: { model: "claude-sonnet-5-5" },
      });
    expect(explicitRes.status, JSON.stringify(explicitRes.body)).toBe(201);
    expect(explicitRes.body.adapterConfig).toMatchObject({ model: "claude-sonnet-5-5" });
    expect(explicitRes.body.runtimeConfig.aiConnection).toBeUndefined();
  });
});

describe("company default AI runtime diagnostics and update inheritance", () => {
  it("diagnoses disabled connections, preserves agent config, and clears the diagnostic when healthy again", async () => {
    const f = await companyFixture();
    const agentId = await insertAgent(f.companyId, { name: "Unconfigured specialist" });
    expect((await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId })).updated).toBe(1);

    await db.update(toolConnections).set({ enabled: false }).where(eq(toolConnections.id, f.connectionId));
    const inspection = await inspectCompanyDefaultAiRuntime(db, f.companyId);
    expect(inspection).toMatchObject({ status: "unavailable", code: "connection_disabled" });
    const down = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(down).toMatchObject({ updated: 0, diagnosed: 1, errors: 0 });
    const diagnosed = await getAgent(agentId);
    expect(diagnosed.adapterConfig).toMatchObject({ model: "deepseek-flash" });
    expect(diagnosed.metadata).toMatchObject({
      [COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY]: {
        state: "unavailable",
        code: "connection_disabled",
        message: "A conexão de IA está desabilitada ou inativa.",
      },
    });
    // Idempotent while still broken.
    expect((await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId })).diagnosed).toBe(0);

    await db.update(toolConnections).set({ enabled: true }).where(eq(toolConnections.id, f.connectionId));
    const back = await reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId });
    expect(back.updated).toBe(1);
    const recovered = await getAgent(agentId);
    expect((recovered.metadata as Record<string, unknown>)[COMPANY_DEFAULT_AI_RUNTIME_DIAGNOSTIC_KEY]).toBeUndefined();
  });

  it("serializes concurrent reconciliation without duplicating updates", async () => {
    const f = await companyFixture();
    await insertAgent(f.companyId, { name: "Unconfigured specialist" });
    const results = await Promise.all([
      reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId }),
      reconcileCompanyDefaultAiRuntimes(db, { companyId: f.companyId }),
    ]);
    expect(results.reduce((total, result) => total + result.updated, 0)).toBe(1);
    expect(results.every((result) => result.errors === 0)).toBe(true);
  });

  it("applies the company default when an agent update leaves its runtime unconfigured", async () => {
    const f = await companyFixture();
    const agentId = await insertAgent(f.companyId, { name: "Unconfigured specialist" });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).actor = { type: "board", userId: f.userId, source: "session", isInstanceAdmin: true, companyIds: [f.companyId] };
      next();
    });
    app.use("/api", agentRoutes(db));
    app.use(errorHandler);

    const response = await request(app)
      .patch(`/api/agents/${agentId}`)
      .send({ title: "Especialista atualizado" });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.adapterConfig).toMatchObject({ model: "deepseek-flash" });
    expect(response.body.runtimeConfig.aiConnection).toMatchObject({
      mode: "shared",
      connectionId: f.connectionId,
      grantId: f.grantId,
    });
    expect(response.body.metadata).toMatchObject({
      [COMPANY_DEFAULT_AI_RUNTIME_MARKER_KEY]: { source: "company_fast_response", model: "deepseek-flash" },
    });
  });
});
