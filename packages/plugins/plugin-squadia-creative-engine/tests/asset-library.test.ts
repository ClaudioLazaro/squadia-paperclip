import { createHash } from "node:crypto";
import { access, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createTestEngine, runCtx, COMPANY_ID } from "./helpers.js";

async function png(width = 120, height = 120, color = "#0E7490"): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();
}

describe("Creative Asset Library", () => {
  it("persists assets segregated by company/client/campaign with provenance, license, hash and versions", async () => {
    const { engine, db, dataDir, cleanup } = await createTestEngine();
    try {
      const original = await png(320, 240, "#0E7490");
      const saved = await engine.assetLibrarySave(
        {
          kind: "product-photo",
          name: "Foto original do produto",
          description: "Foto oficial de estúdio",
          tags: ["Produto", "Oficial", "produto"],
          clientId: "cliente-a",
          campaignId: "campanha-verao",
          bytesBase64: original.toString("base64"),
          filename: "produto-oficial.png",
          contentType: "image/png",
          provenance: { source: "manual", photographer: "Estúdio X", capturedAt: "2026-01-10" },
          license: { type: "owned", holder: "Cliente A", commercialUse: true, attributionRequired: false },
        },
        runCtx(),
      );
      const asset = saved.asset as Record<string, unknown>;
      expect(saved.assetId).toBeTruthy();
      expect(saved.version).toBe(1);
      expect(asset.kind).toBe("product-photo");
      expect(asset.status).toBe("draft");
      expect(asset.approved).toBe(false);
      expect(asset.width).toBe(320);
      expect(asset.height).toBe(240);
      expect(asset.byteSize).toBe(original.length);
      expect(asset.tags).toEqual(["produto", "oficial"]);
      expect(asset.provenance).toMatchObject({ source: "manual", photographer: "Estúdio X" });
      expect(asset.license).toMatchObject({ type: "owned", holder: "Cliente A", commercialUse: true });
      expect(asset.sha256).toBe(createHash("sha256").update(original).digest("hex"));
      expect(asset.filePath).toBeUndefined();
      const stored = db.assets.get(String(saved.assetId))!;
      const storedPath = stored.filePath;
      expect(storedPath).toContain(path.join(dataDir, "assets", COMPANY_ID, "cliente-a", "campanha-verao"));
      expect(path.basename(storedPath)).toMatch(/^produto-oficial-[0-9a-f]{12}\.png$/);
      expect((await stat(storedPath)).size).toBe(original.length);

      const approved = await engine.assetLibraryUpdate({ assetId: saved.assetId, action: "approve" }, runCtx());
      expect((approved.asset as Record<string, unknown>).status).toBe("approved");
      expect((approved.asset as Record<string, unknown>).approved).toBe(true);

      const listed = await engine.assetLibraryList(COMPANY_ID, { approved: true, kinds: ["product-photo"], tags: ["produto"], search: "original" });
      expect((listed.assets as unknown[]).length).toBe(1);
      expect((await engine.assetLibraryList(COMPANY_ID, { clientId: "cliente-b" })).assets).toEqual([]);
      expect((await engine.assetLibraryList(COMPANY_ID, { campaignId: "outra" })).assets).toEqual([]);

      // New version keeps history and returns to draft for re-approval.
      const revision = await png(640, 480, "#22D3EE");
      const versioned = await engine.assetLibraryUpdate(
        {
          assetId: saved.assetId,
          action: "new_version",
          bytesBase64: revision.toString("base64"),
          filename: "produto-oficial-v2.png",
          contentType: "image/png",
          provenance: { source: "manual", retouchedBy: "Designer Y" },
        },
        runCtx(),
      );
      expect((versioned.asset as Record<string, unknown>).version).toBe(2);
      expect((versioned.asset as Record<string, unknown>).approved).toBe(false);
      expect((versioned.asset as Record<string, unknown>).width).toBe(640);
      const got = await engine.assetLibraryGet(COMPANY_ID, { assetId: saved.assetId });
      const versions = got.versions as Array<Record<string, unknown>>;
      expect(versions).toHaveLength(2);
      expect(versions[0]!.version).toBe(2);
      expect(versions[1]!.version).toBe(1);
      await access(storedPath);
      await access(db.assets.get(String(saved.assetId))!.filePath);
      expect((await engine.assetLibraryGet(COMPANY_ID, { assetId: saved.assetId })).versions).toHaveLength(2);

      const archived = await engine.assetLibraryUpdate({ assetId: saved.assetId, action: "archive" }, runCtx());
      expect((archived.asset as Record<string, unknown>).status).toBe("archived");
      expect((archived.asset as Record<string, unknown>).approved).toBe(false);
    } finally {
      await cleanup();
    }
  });

  it("stores prompt/workflow text assets, updates metadata, and enforces company scoping on resolution", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const prompt = await engine.assetLibrarySave(
        {
          kind: "prompt",
          name: "Prompt aprovado de estúdio",
          textContent: JSON.stringify({ prompt: "fotografia de produto em fundo claro", seed: 42, workflow: "flux" }),
          tags: ["prompt", "aprovado"],
          status: "approved",
          provenance: { source: "manual", model: "exemplo" },
          license: { type: "internal", commercialUse: true },
        },
        runCtx(),
      );
      const asset = prompt.asset as Record<string, unknown>;
      expect(asset.kind).toBe("prompt");
      expect(asset.contentType).toContain("text/plain");
      const bytes = await engine.assets.resolveSource(COMPANY_ID, { assetId: String(prompt.assetId) });
      expect(bytes).toBeTruthy();
      expect(Buffer.from(bytes!.bytes).toString("utf8")).toContain("fundo claro");
      await expect(engine.assets.resolveSource("99999999-9999-4999-8999-999999999999", { assetId: String(prompt.assetId) })).rejects.toThrow(/não encontrado/i);

      const updated = await engine.assetLibraryUpdate(
        {
          assetId: prompt.assetId,
          action: "update",
          name: "Prompt oficial atualizado",
          description: "Revisado pelo diretor criativo",
          tags: ["prompt", "oficial"],
          license: { type: "internal", holder: "Cliente", commercialUse: true, restrictions: "Uso apenas neste cliente" },
          metadata: { seed: 42, sampler: "euler" },
        },
        runCtx(),
      );
      const next = updated.asset as Record<string, unknown>;
      expect(next.name).toBe("Prompt oficial atualizado");
      expect(next.tags).toEqual(["prompt", "oficial"]);
      expect(next.license).toMatchObject({ restrictions: "Uso apenas neste cliente" });
      expect(next.metadata).toMatchObject({ seed: 42, sampler: "euler" });
    } finally {
      await cleanup();
    }
  });

  it("saves artifacts as library assets by reference and reports invalid sources", async () => {
    const { engine, cleanup } = await createTestEngine();
    try {
      const original = await png(64, 64, "#F59E0B");
      const saved = await engine.assetLibrarySave(
        { kind: "logo", name: "Símbolo", bytesBase64: original.toString("base64"), filename: "logo.png", contentType: "image/png" },
        runCtx(),
      );
      const copy = await engine.assetLibrarySave(
        { kind: "logo", name: "Símbolo (cópia aprovada)", copyOfAssetId: saved.assetId, approved: true, tags: ["logo"] },
        runCtx(),
      );
      expect(copy.assetId).not.toBe(saved.assetId);
      expect((copy.asset as Record<string, unknown>).approved).toBe(true);
      expect((copy.asset as Record<string, unknown>).provenance).toMatchObject({ copiedFromAssetId: saved.assetId });
      await expect(
        engine.assetLibrarySave({ kind: "image", name: "Vazio", source: { filePath: "/etc/passwd" } }, runCtx()),
      ).rejects.toThrow();
    } finally {
      await cleanup();
    }
  });
});
