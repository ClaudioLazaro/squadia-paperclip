import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMPANY_ID, FakeHost, createTestEngine } from "./helpers.js";

class StudioHubHost extends FakeHost {
  hubCalls = 0;
  async ensureCompanyArtifactsIssue(_companyId: string): Promise<string> {
    this.hubCalls += 1;
    return "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  }
}

describe("Creative Studio artifacts publishing", () => {
  it("publishes studio creations to the company Artifacts hub and backfills legacy artifacts", async () => {
    const host = new StudioHubHost();
    const { engine, db, cleanup } = await createTestEngine({ host });
    const tmp = await mkdtemp(path.join(os.tmpdir(), "studio-artifacts-test-"));
    try {
      const source = path.join(tmp, "studio-render.png");
      await writeFile(source, Buffer.from("858a3e3d-8e4f-4f6c-9b2a-000000000001", "hex"));
      const fresh = await engine.artifacts.registerFile({
        sourcePath: source,
        filename: "studio-render.png",
        contentType: "image/png",
        context: { companyId: COMPANY_ID },
        metadata: { tool: "creative_hyperframes_render", role: "deliverable" },
      });
      expect(fresh.issueId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      expect(fresh.delivery.attachmentStatus).toBe("attached");
      expect(fresh.attachmentId).toBeTruthy();
      expect(fresh.metadata.studioArtifactsHub).toBe(true);
      expect([...host.uploads.values()][0]!.input.issueId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");

      const legacyPath = path.join(tmp, "legacy-video.mp4");
      await writeFile(legacyPath, Buffer.from("legacy-video-bytes"));
      const now = new Date().toISOString();
      await db.insertArtifact({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        companyId: COMPANY_ID,
        issueId: null,
        jobId: null,
        filename: "legacy-video.mp4",
        slug: "legacy-video",
        version: 1,
        contentType: "video/mp4",
        byteSize: 17,
        sha256: "0".repeat(64),
        filePath: legacyPath,
        attachmentId: null,
        workProductId: null,
        reviewState: "unreviewed",
        metadata: { tool: "creative_hyperframes_render" },
        createdAt: now,
        updatedAt: now,
      });
      const summary = await engine.artifacts.backfillArtifactDeliveries(COMPANY_ID);
      expect(summary).toEqual({ published: 1, failed: 0, skipped: 0 });
      const backfilled = await db.getArtifact("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
      expect(backfilled?.issueId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      expect(backfilled?.attachmentId).toBeTruthy();
      expect(backfilled?.metadata.studioArtifactsHub).toBe(true);
      const second = await engine.artifacts.backfillArtifactDeliveries(COMPANY_ID);
      expect(second.published).toBe(0);

      const issueSource = path.join(tmp, "task-artifact.png");
      await writeFile(issueSource, Buffer.from("task-artifact-bytes"));
      const taskArtifact = await engine.artifacts.registerFile({
        sourcePath: issueSource,
        filename: "task-artifact.png",
        contentType: "image/png",
        context: { companyId: COMPANY_ID, issueId: "22222222-2222-4222-8222-222222222222" },
      });
      expect(taskArtifact.issueId).toBe("22222222-2222-4222-8222-222222222222");
      expect(taskArtifact.metadata.studioArtifactsHub).toBeUndefined();
      expect(taskArtifact.delivery.attachmentStatus).toBe("attached");
    } finally {
      await cleanup();
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
