import { describe, expect, it, vi } from "vitest";
import type { ConnectorToolRunContext } from "@paperclipai/plugin-sdk";
import { createStackHandlers, META_GRAPH_BASE } from "../src/handlers.js";

function ctx(settings: Record<string, unknown>, secret = "token-123"): ConnectorToolRunContext {
  return {
    connection: {
      id: "conn-1",
      appSlug: "app",
      methodKey: "access_token",
      grantId: "grant-1",
      settings,
      credential: { kind: "api_key", value: secret },
    },
  } as unknown as ConnectorToolRunContext;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("squadia stack handlers", () => {
  it("lists Meta campaigns using normalized ad account and bearer token", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          {
            id: "c1",
            name: "Campanha",
            objective: "OUTCOME_LEADS",
            status: "PAUSED",
            effective_status: "PAUSED",
            daily_budget: "5000",
          },
        ],
      }),
    );
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["meta-ads:meta_list_campaigns"]({}, ctx({ adAccountId: "123-456" }));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `${META_GRAPH_BASE}/act_123456/campaigns?fields=id,name,objective,status,effective_status,daily_budget,lifetime_budget,created_time&limit=50`,
    );
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-123");
    expect(
      (result.data as { campaigns: Array<{ dailyBudgetCents: number }> }).campaigns[0]!.dailyBudgetCents,
    ).toBe(5000);
  });

  it("creates Meta campaigns always PAUSED with mapped objective", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: "new-1" }));
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["meta-ads:meta_create_campaign"](
      { name: "Leads WhatsApp", objective: "whatsapp", dailyBudgetBrl: 50 },
      ctx({ adAccountId: "act_1" }),
    );
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe(`${META_GRAPH_BASE}/act_1/campaigns`);
    expect(JSON.parse(String(call[1].body))).toMatchObject({
      status: "PAUSED",
      objective: "OUTCOME_LEADS",
      daily_budget: "5000",
    });
    expect(result.data).toEqual({
      id: "new-1",
      name: "Leads WhatsApp",
      objective: "OUTCOME_LEADS",
      status: "PAUSED",
    });
  });

  it("counts leads separately from conversations and purchases", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          {
            spend: "100",
            impressions: "1000",
            clicks: "50",
            ctr: "5",
            cpc: "2",
            actions: [
              { action_type: "lead", value: "10" },
              { action_type: "omni_purchase", value: "3" },
              { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "5" },
            ],
          },
        ],
      }),
    );
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["meta-ads:meta_get_insights"](
      { datePreset: "last_30d" },
      ctx({ adAccountId: "1" }),
    );
    expect(result.data).toMatchObject({
      datePreset: "last_30d",
      spend: 100,
      leads: 10,
      conversations: 5,
      purchases: 3,
      cpl: 10,
    });
  });

  it("requires desktop approval before spending", async () => {
    const fetchMock = vi.fn();
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const account = ctx({ adAccountId: "1" });
    await expect(
      handlers["meta-ads:meta_set_campaign_status"]({ campaignId: "11", active: true }, account),
    ).rejects.toThrow(/Campanhas/);
    const proposal = await handlers["meta-ads:meta_set_campaign_budget"](
      { campaignId: "11", dailyBudgetBrl: 20 },
      account,
    );
    expect(proposal.data).toMatchObject({ approved: false, proposedCents: 2000 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects Meta budget below the minimum", async () => {
    const fetchMock = vi.fn();
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    await expect(
      handlers["meta-ads:meta_set_campaign_budget"](
        { campaignId: "c1", dailyBudgetBrl: 1 },
        ctx({ adAccountId: "1" }),
      ),
    ).rejects.toThrow(/mínimo/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("publishes an Instagram post via container + publish", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ id: "container-1" }))
      .mockResolvedValueOnce(jsonResponse({ id: "media-1" }));
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["instagram:instagram_publish_post"](
      { imageUrl: "https://cdn.example.com/a.jpg", caption: "Oi" },
      ctx({ instagramAccountId: "ig_1" }),
    );
    expect(result.data).toEqual({ id: "media-1", creationId: "container-1" });
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(`${META_GRAPH_BASE}/ig_1/media`);
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe(`${META_GRAPH_BASE}/ig_1/media_publish`);
  });

  it("sends WhatsApp Cloud text with Brazilian phone normalization", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ messages: [{ id: "wamid.1" }] }));
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["whatsapp:whatsapp_send_text"](
      { to: "(11) 99999-8888", message: "Olá" },
      ctx({ phoneNumberId: "pn1" }, "wa-token"),
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${META_GRAPH_BASE}/pn1/messages`);
    expect(JSON.parse(String(init.body))).toMatchObject({
      to: "5511999998888",
      type: "text",
      text: { body: "Olá" },
    });
    expect(result.data).toEqual({ provider: "cloud_api", to: "5511999998888", messageId: "wamid.1" });
  });

  it("sends WhatsApp Evolution text with apikey header", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ key: { id: "EVO1" } }));
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    const result = await handlers["whatsapp:whatsapp_evolution_send_text"](
      { to: "11999998888", message: "Oi" },
      ctx({ evolutionUrl: "https://evo.example.com/", evolutionInstance: "inst" }, "evo-key"),
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://evo.example.com/message/sendText/inst");
    expect((init.headers as Record<string, string>).apikey).toBe("evo-key");
    expect(result.data).toEqual({ provider: "evolution", to: "5511999998888", messageId: "EVO1" });
  });

  it("returns provider error details as errors", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { message: "Invalid OAuth access token" } }, 401),
    );
    const handlers = createStackHandlers(fetchMock as unknown as typeof fetch);
    await expect(handlers["meta-ads:meta_list_campaigns"]({}, ctx({ adAccountId: "1" }))).rejects.toThrow(
      "Erro HTTP 401: Invalid OAuth access token",
    );
  });
});
