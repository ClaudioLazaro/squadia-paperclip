import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { countLandingLeads, finishLandingLead, reserveLandingLead } from "../routes/squadia/landing-lead-store.js";
import { describe, expect, it } from "vitest";
import { __landingPublicTestHelpers } from "../routes/squadia/landing-public.js";

const { validateForwardUrl, EVENT_ALLOWLIST, FORBIDDEN_EVENT_KEYS, sanitizeEventProps, contentTypeForStatic } = __landingPublicTestHelpers;

describe("Landing public routes helpers", () => {
  it("validates webhook forwarding URLs and blocks metadata/credential leaks", () => {
    expect(validateForwardUrl("https://hooks.example.com/lead").url).toBe("https://hooks.example.com/lead");
    // Local-first webhook receivers (n8n, internal CRM) on loopback are allowed.
    expect(validateForwardUrl("http://127.0.0.1:5678/webhook/lead").url).toBe("http://127.0.0.1:5678/webhook/lead");
    expect(validateForwardUrl("http://169.254.169.254/latest/meta-data").url).toBeNull();
    expect(validateForwardUrl("http://metadata.google.internal/computeMetadata").reason).toBe("host_blocked");
    expect(validateForwardUrl("http://100.100.100.200/latest").reason).toBe("host_blocked");
    expect(validateForwardUrl("file:///etc/passwd").reason).toBe("protocol_not_allowed");
    expect(validateForwardUrl("https://user:pass@hooks.example.com/x").reason).toBe("credentials_in_url");
    expect(validateForwardUrl("not a url").reason).toBe("invalid_url");
  });

  it("allows the events actually emitted by the landing runtime and rejects unknown events", () => {
    for (const name of ["page_view", "cta_click", "form_start", "form_step", "lead_submit", "form_error", "tab_click", "menu_filter", "three_ready", "three_finish_change", "whatsapp_click"]) {
      expect(EVENT_ALLOWLIST.has(name)).toBe(true);
    }
    expect(EVENT_ALLOWLIST.has("evil_event")).toBe(false);
  });

  it("strips PII from event properties and enforces scalar limits", () => {
    expect(FORBIDDEN_EVENT_KEYS.test("email")).toBe(true);
    expect(FORBIDDEN_EVENT_KEYS.test("phone")).toBe(true);
    const cleaned = sanitizeEventProps({
      label: "Agendar demonstração",
      email: "lead@example.com",
      phone: "11999999999",
      nested: { ok: true, name: "Fulana", depth: { too: "deep" } },
      long: "x".repeat(500),
    });
    expect(cleaned.label).toBe("Agendar demonstração");
    expect(cleaned.email).toBeUndefined();
    expect(cleaned.phone).toBeUndefined();
    expect((cleaned.nested as Record<string, unknown>).name).toBeUndefined();
    expect((cleaned.nested as Record<string, unknown>).ok).toBe(true);
    expect(String(cleaned.long).length).toBe(200);
  });

  it("only serves allowlisted static landing files (never site.json or arbitrary paths)", () => {
    expect(contentTypeForStatic("index.html")).toContain("text/html");
    expect(contentTypeForStatic("styles.css")).toContain("text/css");
    expect(contentTypeForStatic("app.js")).toContain("application/javascript");
    expect(contentTypeForStatic("assets-data.js")).toContain("application/javascript");
    expect(contentTypeForStatic("assets/brand/logo.png")).toBe("image/png");
    expect(contentTypeForStatic("assets/fonts/Inter-Regular.ttf")).toBe("font/ttf");
    expect(contentTypeForStatic("assets/vendor/three/squadia-three-runtime.min.js")).toContain("application/javascript");
    expect(contentTypeForStatic("site.json")).toBeNull();
    expect(contentTypeForStatic("landing.json")).toBeNull();
    expect(contentTypeForStatic("../secret.txt")).toBeNull();
  });
});

describe("Landing lead intake", () => {
  it("routes by published form and preserves legacy policy", () => {
    const resolve = __landingPublicTestHelpers.resolveFormRoute;
    const meta = { assignSdr: true, forms: [
      { id: "demo", assignSdr: true }, { id: "info", assignSdr: false, webhookUrl: "https://hooks.example.org/info" },
    ] };
    expect(resolve(meta, "info").assignSdr).toBe(false);
    expect(resolve(meta, "info").webhookUrl).toBe("https://hooks.example.org/info");
    expect(resolve(meta, "demo").assignSdr).toBe(true);
    expect(() => resolve(meta, "missing")).toThrow();
    expect(resolve({ assignSdr: false }, null).assignSdr).toBe(false);
  });

  it("imports the previous JSON once and handles retries and out-of-order completions", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "landing-leads-"));
    try {
      const file = path.join(dir, "site.json");
      writeFileSync(file, JSON.stringify([{ id: "old" }]));
      expect(reserveLandingLead(file, { id: "a" })).toBe(true);
      expect(reserveLandingLead(file, { id: "b" })).toBe(true);
      expect(reserveLandingLead(file, { id: "a" })).toBe(false);
      finishLandingLead(file, { id: "b", status: "sent" });
      finishLandingLead(file, { id: "a", status: "sent" });
      expect(countLandingLeads(file)).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
