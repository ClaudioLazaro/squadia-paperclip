import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  derivePluginDatabaseNamespace,
  validatePluginMigrationStatement,
  validatePluginRuntimeExecute,
  validatePluginRuntimeQuery,
} from "../../../../server/src/services/plugin-database.js";
import { DB_NAMESPACE, PLUGIN_ID } from "../src/constants.js";
import { SqlCreativeDb } from "../src/sql-store.js";
import type { HostBridge } from "../src/types.js";
import { COMPANY_ID, FakeHost } from "./helpers.js";

const CORE_TABLES = ["companies", "projects", "issues", "agents", "heartbeat_runs"] as const;

describe("plugin database SQL compatibility", () => {
  it("derives the documented namespace and every migration statement validates", async () => {
    expect(derivePluginDatabaseNamespace(PLUGIN_ID, "squadia_creative")).toBe(DB_NAMESPACE);
    const migrations = await Promise.all([
      readFile(new URL("../migrations/001_creative_engine.sql", import.meta.url), "utf8"),
      readFile(new URL("../migrations/002_creative_engine_v2.sql", import.meta.url), "utf8"),
      readFile(new URL("../migrations/003_creative_studio.sql", import.meta.url), "utf8"),
    ]);
    const statements = migrations.flatMap((migration) => migration
      .split(/;\s*(?:\n|$)/)
      .map((s) => s.trim())
      .filter(Boolean));
    expect(statements.length).toBeGreaterThanOrEqual(10);
    for (const statement of statements) {
      expect(() => validatePluginMigrationStatement(`${statement};`, DB_NAMESPACE, CORE_TABLES)).not.toThrow();
    }
  });

  it("all runtime queries and mutations pass the Paperclip plugin SQL validators", async () => {
    const validated: string[] = [];
    const host = new FakeHost();
    const wrapped: HostBridge = {
      companyConfig: (companyId) => host.companyConfig(companyId),
      resolveSecret: (ref, options) => host.resolveSecret(ref, options),
      uploadAttachment: (input) => host.uploadAttachment(input),
      getAttachmentContent: (attachmentId, companyId, options) => host.getAttachmentContent(attachmentId, companyId, options),
      requestConfirmation: (issueId, interaction, companyId, options) => host.requestConfirmation!(issueId, interaction, companyId, options),
      logActivity: (entry) => host.logActivity!(entry),
      fetch: (url, init) => host.fetch!(url, init),
      resolveIssueForRun: (runId, companyId) => host.resolveIssueForRun(runId, companyId),
      logger: host.logger,
      query: async <T = Record<string, unknown>>(sql: string, params?: unknown[]) => {
        validatePluginRuntimeQuery(sql, DB_NAMESPACE, CORE_TABLES);
        validated.push(sql);
        void params;
        return [] as T[];
      },
      execute: async (sql: string, params?: unknown[]) => {
        validatePluginRuntimeExecute(sql, DB_NAMESPACE);
        validated.push(sql);
        void params;
        return { rowCount: 1 };
      },
    };
    const db = new SqlCreativeDb(wrapped);
    const now = new Date().toISOString();
    await db.getBrandKit(COMPANY_ID);
    await db.upsertBrandKit({
      id: "b1",
      companyId: COMPANY_ID,
      name: "SquadIA",
      language: "pt-BR",
      palette: { primary: "#5C94F2", secondary: "#59E4EA", accent: "#A36AF1", background: "#0B101C", surface: "#141D2D", text: "#F4F7FC", muted: "#A9B6CA" },
      fonts: { heading: "Inter", body: "Inter" },
      logos: [],
      guidelines: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.listTemplates(COMPANY_ID);
    await db.upsertTemplate({
      id: "t1",
      companyId: COMPANY_ID,
      slug: "ad-square",
      name: "Anúncio",
      kind: "image",
      description: null,
      spec: { width: 1080 },
      createdAt: now,
      updatedAt: now,
    });
    await db.insertJob({
      id: "j1",
      companyId: COMPANY_ID,
      issueId: null,
      projectId: null,
      runId: null,
      agentId: null,
      toolName: "creative_generate_image",
      kind: "image.generate",
      status: "queued",
      progress: 0,
      progressLabel: null,
      params: {},
      result: null,
      error: null,
      errorCode: null,
      attempts: 0,
      maxAttempts: 2,
      timeoutMs: 60000,
      cancelRequested: false,
      workDir: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    });
    await db.getJob("j1");
    await db.listJobs({ companyId: COMPANY_ID, statuses: ["queued", "running"], limit: 10 });
    await db.updateJob("j1", { status: "running", progress: 10, progressLabel: "x", result: { a: 1 }, params: { b: 2 }, updatedAt: now });
    await db.claimJob("j1", now, "/tmp/work");
    await db.listRunningJobs();
    await db.addJobEvent({ id: "e1", jobId: "j1", level: "info", message: "ok", data: { x: 1 }, createdAt: now });
    await db.listJobEvents("j1", 10);
    await db.insertArtifact({
      id: "a1",
      companyId: COMPANY_ID,
      issueId: null,
      jobId: null,
      filename: "f.png",
      slug: "f",
      version: 1,
      contentType: "image/png",
      byteSize: 10,
      sha256: "abc",
      filePath: "/tmp/f.png",
      attachmentId: null,
      workProductId: null,
      reviewState: "unreviewed",
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    await db.nextArtifactVersion(COMPANY_ID, null, "f");
    await db.nextArtifactVersion(COMPANY_ID, "22222222-2222-4222-8222-222222222222", "f");
    await db.getArtifact("a1");
    await db.listArtifacts({ companyId: COMPANY_ID, ids: ["a1", "a2"], limit: 5 });
    await db.updateArtifact("a1", { reviewState: "approved", metadata: { x: 1 }, updatedAt: now });
    await db.getComponent("ffmpeg");
    await db.listComponents();
    await db.upsertComponent({
      componentId: "ffmpeg",
      version: "v1",
      installPath: "/tmp",
      installSource: "https://example.invalid",
      sha256: "abc",
      license: "LGPL",
      status: "installed",
      metadata: { binaries: {} },
      installedAt: now,
      updatedAt: now,
    });
    await db.recordProviderUsage({ id: "u1", companyId: COMPANY_ID, jobId: null, providerId: "openai", kind: "image", costCents: 0, status: "succeeded", metadata: {}, createdAt: now });
    await db.listProviderUsage("j1");
    await db.insertArtDirection({ id: "ad1", companyId: COMPANY_ID, issueId: null, name: "Direção", segment: "health", brief: { objective: "x" }, plan: { schema: "squadia.art-direction.v1" }, createdAt: now, updatedAt: now });
    await db.getArtDirection("ad1");
    await db.listArtDirections({ companyId: COMPANY_ID, issueId: null, limit: 5 });
    await db.insertScene({ id: "sc1", companyId: COMPANY_ID, issueId: null, artDirectionId: "ad1", sceneKey: "hero", version: 1, parentSceneId: null, name: "Hero", kind: "image", width: 1080, height: 1080, scene: { schema: "squadia.scene.v1", layers: [] }, layoutAudit: { ok: true }, createdAt: now });
    await db.getScene("sc1");
    await db.listScenes({ companyId: COMPANY_ID, sceneKey: "hero", kind: "image", limit: 5 });
    await db.nextSceneVersion(COMPANY_ID, "hero");
    await db.insertVisualReview({ id: "vr1", companyId: COMPANY_ID, artifactId: "a1", sceneId: "sc1", score: 90, passed: true, threshold: 85, rubric: {}, criticalFailures: [], evidence: { evidence: [] }, methods: { deterministic: true }, createdAt: now });
    await db.listVisualReviews({ companyId: COMPANY_ID, artifactId: "a1", sceneId: "sc1", limit: 5 });
    // Creative Studio, Asset Library & Production Pipeline (migration 003)
    await db.insertStudioProject({ id: "sp1", companyId: COMPANY_ID, clientId: "c1", campaignId: "camp1", name: "Projeto", kind: "ad", width: 1080, height: 1080, fps: 30, durationMs: 1000, version: 1, status: "draft", document: { schema: "squadia.studio.v1", layers: [] }, thumbnailArtifactId: null, createdBy: null, createdAt: now, updatedAt: now });
    await db.updateStudioProject("sp1", { name: "Projeto 2", status: "rendered", document: { schema: "squadia.studio.v1", layers: [] }, version: 2, thumbnailArtifactId: "a1", updatedAt: now });
    await db.getStudioProject("sp1");
    await db.listStudioProjects({ companyId: COMPANY_ID, clientId: "c1", campaignId: "camp1", kind: "ad", status: "rendered", search: "Proj", limit: 5 });
    await db.insertStudioVersion({ id: "sv1", projectId: "sp1", companyId: COMPANY_ID, version: 1, document: { schema: "squadia.studio.v1", layers: [] }, sha256: "abc", summary: { layerCount: 0 }, createdAt: now });
    await db.listStudioVersions("sp1", COMPANY_ID, 10);
    await db.insertAsset({ id: "as1", companyId: COMPANY_ID, clientId: "c1", campaignId: "camp1", kind: "product-photo", name: "Produto", description: "Foto", tags: ["produto"], status: "draft", filename: "p.png", contentType: "image/png", byteSize: 10, sha256: "abc", filePath: "/tmp/p.png", width: 100, height: 100, durationMs: null, metadata: {}, provenance: { source: "manual" }, license: { type: "owned" }, version: 1, parentId: null, approved: false, createdBy: null, createdAt: now, updatedAt: now });
    await db.updateAsset("as1", { status: "approved", approved: true, tags: ["produto", "oficial"], metadata: { x: 1 }, provenance: { source: "manual" }, license: { type: "owned", commercialUse: true }, version: 2, updatedAt: now });
    await db.getAsset("as1");
    await db.listAssets({ companyId: COMPANY_ID, clientId: "c1", campaignId: "camp1", kinds: ["product-photo"], statuses: ["approved"], tags: ["produto", "oficial"], approved: true, search: "Prod", limit: 10 });
    await db.insertAssetVersion({ id: "av1", assetId: "as1", companyId: COMPANY_ID, version: 1, filePath: "/tmp/p.png", sha256: "abc", byteSize: 10, provenance: { source: "manual" }, license: { type: "owned" }, createdAt: now });
    await db.listAssetVersions("as1", COMPANY_ID, 10);
    await db.insertProductionRun({ id: "pr1", companyId: COMPANY_ID, clientId: "c1", campaignId: "camp1", issueId: null, projectId: "sp1", name: "Execução", brief: { objective: "x" }, spec: { threshold: 85 }, status: "queued", currentStage: "briefing", attempts: 0, maxAttempts: 3, costCents: 0, maxCostCents: 100, deadlineAt: now, result: null, createdAt: now, updatedAt: now, startedAt: null, finishedAt: null });
    await db.updateProductionRun("pr1", { status: "running", currentStage: "composition", attempts: 1, costCents: 12, maxCostCents: 200, projectId: "sp1", deadlineAt: now, result: { ok: true }, updatedAt: now, startedAt: now });
    await db.getProductionRun("pr1");
    await db.listProductionRuns({ companyId: COMPANY_ID, issueId: null, status: "running", limit: 5 });
    await db.insertProductionStep({ id: "ps1", runId: "pr1", companyId: COMPANY_ID, stage: "visual_review", attempt: 1, status: "needs_revision", score: 78, details: { score: 78 }, startedAt: now, finishedAt: now });
    await db.listProductionSteps("pr1", COMPANY_ID, 20);
    await db.deleteStudioProject("sp1", COMPANY_ID);
    expect(validated.length).toBeGreaterThanOrEqual(50);
  });

  it("resolves the issue for a run through the core heartbeat_runs read table", () => {
    const sql = "select issue_id from public.heartbeat_runs where id = $1 and company_id = $2 limit 1";
    expect(() => validatePluginRuntimeQuery(sql, DB_NAMESPACE, CORE_TABLES)).not.toThrow();
    expect(() => validatePluginRuntimeQuery(sql, DB_NAMESPACE, ["companies"])).toThrow();
  });
});
