import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MultimodalProviderGateway } from "../src/provider-gateway.js";
import { createTestEngine, FakeHost, MemoryCreativeDb, COMPANY_ID, runCtx } from "./helpers.js";

async function pngBytes(color: string): Promise<Buffer> {
  return sharp({ create: { width: 256, height: 256, channels: 4, background: color } }).png().toBuffer();
}

describe("Provider Gateway governance & orchestration LLM configuration", () => {
  it("supports per-operation models, configurable provider fallback and aggregated usage observability", async () => {
    const db = new MemoryCreativeDb();
    const host = new FakeHost({ secrets: { "primary-key": "p-secret", "backup-key": "b-secret" } });
    const imageBytes = await pngBytes("#16A34A");
    const calls: string[] = [];
    host.fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      calls.push(target);
      if (target.includes("primary.local")) {
        return new Response(JSON.stringify({ error: { message: "upstream unavailable" } }), { status: 503, headers: { "content-type": "application/json" } });
      }
      if (target.includes("backup.local")) {
        const body = JSON.parse(String(init?.body)) as { contents?: unknown };
        void body;
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: imageBytes.toString("base64") } }] } }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error(`unexpected URL ${target}`);
    }) as typeof fetch;
    const gateway = new MultimodalProviderGateway({ host, db });
    const config = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      providers: [
        {
          id: "primary",
          kind: "image" as const,
          type: "openai" as const,
          baseUrl: "https://primary.local/v1",
          secretRef: "primary-key",
          model: "generic-model",
          models: { text_to_image: "primary-op-model" },
          fallbackProviderIds: ["backup"],
          costPerCallCents: 0,
        },
        {
          id: "backup",
          kind: "image" as const,
          type: "gemini" as const,
          baseUrl: "https://backup.local/v1beta",
          secretRef: "backup-key",
          model: "gemini-backup-model",
          costPerCallCents: 0,
        },
      ],
    };
    const estimate = gateway.estimateOperationCost(config, "text_to_image", "primary");
    expect(estimate).toMatchObject({ providerId: "primary", model: "primary-op-model", costCents: 0, available: true });

    const result = await gateway.executeOperation(config, {
      operation: "text_to_image",
      providerId: "primary",
      prompt: "Produto em fundo limpo",
      width: 512,
      height: 512,
    }, { companyId: COMPANY_ID, jobId: "job-fallback", workDir: "/tmp", authorizeSpend: false });
    expect(result.providerId).toBe("backup");
    expect(result.providerType).toBe("gemini");
    expect(result.contentType).toBe("image/png");
    expect(result.bytes?.length).toBeGreaterThan(50);
    expect(result.metadata.fallbackUsed).toBe(true);
    expect(result.metadata.primaryProviderId).toBe("primary");
    expect(result.metadata.model).toBe("gemini-backup-model");
    expect(calls[0]).toContain("primary.local");
    expect(calls[1]).toContain("backup.local");
    const usage = await db.listProviderUsage("job-fallback");
    expect(usage.map((row) => `${row.providerId}:${row.status}`).sort()).toEqual(["backup:succeeded", "primary:failed"]);

    // No fallback configured means fail fast without silently trying other providers.
    const soloConfig = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      providers: [{
        id: "solo",
        kind: "image" as const,
        type: "openai" as const,
        baseUrl: "https://primary.local/v1",
        secretRef: "primary-key",
        model: "solo-model",
        costPerCallCents: 0,
      }],
    };
    const beforeCalls = calls.length;
    await expect(gateway.executeOperation(soloConfig, {
      operation: "text_to_image",
      providerId: "solo",
      prompt: "teste",
    }, { companyId: COMPANY_ID, jobId: "job-solo", workDir: "/tmp" })).rejects.toMatchObject({ code: "provider_request_failed" });
    expect(calls.length).toBe(beforeCalls + 1);

    // Engine usage tool aggregates the recorded calls.
    const { engine, cleanup } = await createTestEngine({ db, host });
    try {
      const summary = await engine.providerUsageTool(COMPANY_ID, { jobId: "job-fallback" });
      const totals = summary.summary as { totalCalls: number; totalSucceeded: number; totalFailed: number; totalCostCents: number; byProvider: Array<{ providerId: string; calls: number }> };
      expect(totals.totalCalls).toBe(2);
      expect(totals.totalSucceeded).toBe(1);
      expect(totals.totalFailed).toBe(1);
      expect(totals.totalCostCents).toBe(0);
      expect(totals.byProvider.map((entry) => entry.providerId).sort()).toEqual(["backup", "primary"]);
    } finally {
      await cleanup();
    }
  });

  it("uses a configured text LLM for creative planning via OpenAI-compatible endpoint and records usage", async () => {
    const db = new MemoryCreativeDb();
    const host = new FakeHost({ secrets: { "text-key": "secret-text-key" } });
    let captured: { url: string; body: Record<string, unknown> } | null = null;
    host.fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> };
      const planJson = {
        concept: { name: "Sol da Manhã", bigIdea: "Energia que começa no café", narrative: "Despertar com aroma e sabor", visualStyle: "editorial quente", tone: "acolhedor" },
        copy: { headline: "Seu café, mais especial", body: "Torra artesanal entregue em casa.", callToAction: "Assinar agora" },
        reviewCriteria: ["Estética acolhedora"],
      };
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify(planJson) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    host.configs[COMPANY_ID] = {
      externalProvidersEnabled: true,
      allowPaidProviders: false,
      openaiBaseUrl: "https://text-mock.local/v1",
      openaiApiKey: "text-key",
      openaiTextModel: "planner-model-x",
    };
    const { engine, cleanup } = await createTestEngine({ host, db });
    try {
      await engine.brandSet(COMPANY_ID, {
        name: "Café Aurora",
        palette: { primary: "#7C3AED", secondary: "#A78BFA", accent: "#F59E0B", background: "#1E1B4B", surface: "#312E81", text: "#F5F3FF", muted: "#C4B5FD" },
        fonts: { heading: "Poppins", body: "Inter" },
      });
      const result = await engine.orchestrateTool({
        name: "Campanha Café",
        brief: { objective: "Campanha de assinatura de café especial", product: "Café Aurora", callToAction: "Assinar" },
        spec: { kind: "ad", width: 1080, height: 1080 },
      }, runCtx());
      const plan = result.plan as { planning: { method: string; providerId?: string; model?: string }; concept: { name: string; bigIdea: string }; copy: { headline: string; callToAction: string }; tasks: unknown[] };
      expect(plan.planning.method).toBe("llm");
      expect(plan.planning.providerId).toBe("openai");
      expect(plan.planning.model).toBe("planner-model-x");
      expect(plan.concept.name).toBe("Sol da Manhã");
      expect(plan.concept.bigIdea).toBe("Energia que começa no café");
      expect(plan.copy.headline).toBe("Seu café, mais especial");
      expect(plan.copy.callToAction).toBe("Assinar agora");
      expect(plan.tasks.length).toBeGreaterThan(0);
      expect(captured).toBeTruthy();
      expect(captured!.url).toBe("https://text-mock.local/v1/chat/completions");
      expect(captured!.body.model).toBe("planner-model-x");
      const messages = captured!.body.messages as Array<{ role: string; content: string }>;
      expect(messages.some((message) => message.content.includes("Campanha de assinatura de café especial"))).toBe(true);

      const usage = await engine.providerUsageTool(COMPANY_ID, {});
      const summary = usage.summary as { byProvider: Array<{ providerId: string; operations: Record<string, number> }> };
      expect(summary.byProvider.some((entry) => entry.providerId === "openai" && entry.operations.text_generation === 1)).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it("does not spend on paid planning LLM without explicit authorization and explains the deterministic fallback", async () => {
    const db = new MemoryCreativeDb();
    const host = new FakeHost({ secrets: { paidKey: "paid-secret" } });
    let called = 0;
    host.fetchImpl = (async () => {
      called += 1;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    host.configs[COMPANY_ID] = {
      externalProvidersEnabled: true,
      allowPaidProviders: true,
      maxCostCentsPerJob: 200,
      providers: [{
        id: "paid-text",
        kind: "text",
        type: "openai",
        baseUrl: "https://paid-text.local/v1",
        secretRef: "paidKey",
        model: "premium-planner",
        costPerCallCents: 50,
      }],
    };
    const { engine, cleanup } = await createTestEngine({ host, db });
    try {
      const blocked = await engine.orchestrateTool({
        brief: { objective: "Campanha de padaria artesanal", product: "Pão da Casa" },
        spec: { kind: "ad", authorizeSpend: false },
      }, runCtx());
      const blockedPlan = blocked.plan as { planning: { method: string }; limitations: string[] };
      expect(blockedPlan.planning.method).toBe("rules");
      expect(blockedPlan.limitations.join(" ")).toMatch(/authorizeSpend|não utilizado/i);
      expect(called).toBe(0);

      // With explicit authorization, the paid planner gets used and usage cost is recorded.
      host.fetchImpl = (async () => new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ concept: { name: "Forno Quente", bigIdea: "Tradição diária" }, copy: { headline: "Pão quentinho", callToAction: "Peça agora" } }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
      const allowed = await engine.orchestrateTool({
        brief: { objective: "Campanha de padaria artesanal", product: "Pão da Casa" },
        spec: { kind: "ad", authorizeSpend: true, maxCostCents: 200 },
      }, runCtx());
      const allowedPlan = allowed.plan as { planning: { method: string }; concept: { name: string } };
      expect(allowedPlan.planning.method).toBe("llm");
      expect(allowedPlan.concept.name).toBe("Forno Quente");
      const usage = await engine.providerUsageTool(COMPANY_ID, {});
      expect((usage.summary as { totalCostCents: number }).totalCostCents).toBe(50);
    } finally {
      await cleanup();
    }
  });
});
