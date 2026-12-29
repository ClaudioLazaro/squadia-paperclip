import { describe, expect, it } from "vitest";
import { pluginManifestV1Schema } from "../../../../packages/shared/src/validators/plugin.js";
import { pluginCapabilityValidator } from "../../../../server/src/services/plugin-capability-validator.js";
import { PLUGIN_ID, TOOLS } from "../src/constants.js";
import manifest from "../src/manifest.js";

describe("creative engine manifest", () => {
  it("passes the Paperclip manifest schema and capability consistency checks", () => {
    const parsed = pluginManifestV1Schema.safeParse(manifest);
    if (!parsed.success) {
      console.error(parsed.error.issues.slice(0, 10));
    }
    expect(parsed.success).toBe(true);
    const validator = pluginCapabilityValidator();
    const capabilityCheck = validator.validateManifestCapabilities(manifest as never);
    expect(capabilityCheck.allowed).toBe(true);
  });

  it("declares every tool exactly once with schema and description", () => {
    const names = (manifest.tools ?? []).map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual(Object.values(TOOLS).sort());
    for (const tool of manifest.tools ?? []) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.parametersSchema.type).toBe("object");
    }
    expect(manifest.id).toBe(PLUGIN_ID);
    expect(manifest.capabilities).toContain("issue.attachments.write");
    expect(manifest.database?.namespaceSlug).toBe("squadia_creative");
    expect(manifest.database?.coreReadTables).toContain("heartbeat_runs");
  });
});
