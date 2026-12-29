import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createTestEngine, COMPANY_ID, runCtx } from "./helpers.js";

async function pngBytes(color = "#E11D48"): Promise<Buffer> {
  return sharp({ create: { width: 320, height: 320, channels: 4, background: color } }).png().toBuffer();
}

describe("Creative Memory & reference continuity", () => {
  it("persists scoped references with strict client/campaign isolation and explicit sharing", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const assetA = await engine.assets.save({
        companyId: COMPANY_ID,
        clientId: "client-a",
        campaignId: "campaign-a",
        kind: "product-photo",
        name: "Embalagem Café Aurora",
        bytes: await pngBytes("#7C3AED"),
        filename: "cafe-aurora.png",
        contentType: "image/png",
        status: "approved",
        approved: true,
      });
      const assetB = await engine.assets.save({
        companyId: COMPANY_ID,
        clientId: "client-b",
        kind: "product-photo",
        name: "Produto Cliente B",
        bytes: await pngBytes("#0EA5E9"),
        filename: "cliente-b.png",
        contentType: "image/png",
        status: "approved",
        approved: true,
      });

      const companyMemory = await engine.memorySaveTool({
        kind: "brand-identity",
        name: "Identidade compartilhada",
        scope: "company",
        content: { promptSuffix: "luz natural suave", styleTokens: ["minimalista", "editorial"], palette: ["#7C3AED", "#F59E0B"] },
        tags: ["marca"],
      }, runCtx());
      const memoryA = await engine.memorySaveTool({
        clientId: "client-a",
        campaignId: "campaign-a",
        kind: "product",
        name: "Café Aurora embalagem oficial",
        scope: "campaign",
        assetId: assetA.id,
        content: { promptSuffix: "preservar embalagem roxa com logotipo dourado", seed: 4242, lighting: "golden hour" },
        tags: ["produto", "café"],
      }, runCtx());
      const memoryClientA = await engine.memorySaveTool({
        clientId: "client-a",
        kind: "photo-style",
        name: "Estilo fotográfico cliente A",
        scope: "client",
        content: { styleTokens: ["fundo em tons terrosos"], camera: "50mm f2.8" },
      }, runCtx());
      const memoryB = await engine.memorySaveTool({
        clientId: "client-b",
        kind: "character",
        name: "Personagem cliente B",
        scope: "client",
        content: { promptSuffix: "personagem ruiva com jaqueta azul" },
      }, runCtx());

      const listA = await engine.memoryListTool(COMPANY_ID, { clientId: "client-a", campaignId: "campaign-a" });
      const idsA = (listA.memories as Array<{ id: string }>).map((item) => item.id);
      expect(idsA).toContain(companyMemory.memoryId);
      expect(idsA).toContain(memoryA.memoryId);
      expect(idsA).toContain(memoryClientA.memoryId);
      expect(idsA).not.toContain(memoryB.memoryId);

      const listACampaign2 = await engine.memoryListTool(COMPANY_ID, { clientId: "client-a", campaignId: "campaign-2" });
      const idsACampaign2 = (listACampaign2.memories as Array<{ id: string }>).map((item) => item.id);
      expect(idsACampaign2).toContain(companyMemory.memoryId);
      expect(idsACampaign2).toContain(memoryClientA.memoryId);
      expect(idsACampaign2).not.toContain(memoryA.memoryId); // campaign-scoped ref stays isolated

      const listB = await engine.memoryListTool(COMPANY_ID, { clientId: "client-b" });
      const idsB = (listB.memories as Array<{ id: string }>).map((item) => item.id);
      expect(idsB).toContain(companyMemory.memoryId);
      expect(idsB).toContain(memoryB.memoryId);
      expect(idsB).not.toContain(memoryA.memoryId);
      expect(idsB).not.toContain(memoryClientA.memoryId);

      // Explicit sharing grants access to a specific client only.
      await engine.memoryUpdateTool({ memoryId: memoryA.memoryId, sharedWith: ["client:client-b"] }, runCtx());
      const listBShared = await engine.memoryListTool(COMPANY_ID, { clientId: "client-b" });
      expect((listBShared.memories as Array<{ id: string }>).map((item) => item.id)).toContain(memoryA.memoryId);
      const listOther = await engine.memoryListTool(COMPANY_ID, { clientId: "client-c" });
      expect((listOther.memories as Array<{ id: string }>).map((item) => item.id)).not.toContain(memoryA.memoryId);

      // Cross-campaign asset reference without explicit authorization is rejected.
      await expect(engine.memorySaveTool({
        clientId: "client-a",
        campaignId: "campaign-2",
        kind: "product",
        name: "Tentativa cruzada de campanha",
        scope: "campaign",
        assetId: assetA.id,
      }, runCtx())).rejects.toMatchObject({ code: "reference_cross_campaign_forbidden" });

      // Cross-client asset reference without explicit authorization is rejected.
      await expect(engine.memorySaveTool({
        clientId: "client-b",
        kind: "product",
        name: "Tentativa cruzada",
        scope: "client",
        assetId: assetA.id,
      }, runCtx())).rejects.toMatchObject({ code: "reference_cross_client_forbidden" });
      const authorized = await engine.memorySaveTool({
        clientId: "client-b",
        kind: "product",
        name: "Uso autorizado",
        scope: "client",
        assetId: assetA.id,
        shareExistingAsset: true,
      }, runCtx());
      expect((authorized.memory as { content: { crossClientSharing?: { authorized?: boolean } } }).content.crossClientSharing?.authorized).toBe(true);

      // Direct get respects isolation.
      await expect(engine.memoryGetTool(COMPANY_ID, { memoryId: memoryClientA.memoryId, clientId: "client-b" })).rejects.toMatchObject({ code: "memory_forbidden" });
      const visibleGet = await engine.memoryGetTool(COMPANY_ID, { memoryId: memoryA.memoryId, clientId: "client-a", campaignId: "campaign-a" });
      expect((visibleGet.memory as { name: string }).name).toContain("Café Aurora");

      // Resolution returns style tokens, continuity and reference asset ids for pipelines.
      const resolved = await engine.memory.resolve({
        companyId: COMPANY_ID,
        clientId: "client-a",
        campaignId: "campaign-a",
        briefText: "anúncio de café especial",
        keywords: ["café", "produto"],
      });
      expect(resolved.referenceAssetIds).toContain(assetA.id);
      expect(resolved.styleTokens.join(" ")).toMatch(/luz natural suave|embalagem roxa/i);
      expect(resolved.continuity.seed).toBe(4242);
      expect(resolved.isolation.excludedOtherClients).toBeGreaterThanOrEqual(1);
      const memoryBAsset = await engine.assets.get(COMPANY_ID, assetB.id);
      expect(memoryBAsset.asset.id).toBe(assetB.id);
    } finally {
      await cleanup();
    }
  });
});
