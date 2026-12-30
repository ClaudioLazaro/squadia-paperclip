import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLeadWebhookUrl, getSquadiaSessionToken, squadiaApi } from "./squadia";

describe("squadia api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("captures the session token from the URL once, strips it and sends it as a header", async () => {
    const store = new Map<string, string>();
    const replaced: string[] = [];
    const href = "http://127.0.0.1:4321/squadia?__squadia_token=tok-abc&tab=hoje";
    const url = new URL(href);
    const fakeWindow = {
      location: {
        origin: "http://127.0.0.1:4321",
        href,
        get pathname() {
          return url.pathname;
        },
        get search() {
          return url.search;
        },
        get hash() {
          return url.hash;
        },
      },
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
      history: {
        replaceState: (_state: unknown, _title: string, next: string) => {
          replaced.push(next);
        },
      },
    };
    vi.stubGlobal("window", fakeWindow);

    expect(getSquadiaSessionToken()).toBe("tok-abc");
    expect(store.get("squadia.sessionToken")).toBe("tok-abc");
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toBe("/squadia?tab=hoje");

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await squadiaApi.getState();
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe("/api/squadia/state");
    expect((init.headers as Record<string, string>)["x-squadia-token"]).toBe("tok-abc");
  });

  it("recaptures the token when the webview URL gains it after the first API call", async () => {
    vi.resetModules();
    const store = new Map<string, string>();
    const local = new Map<string, string>();
    const replaced: string[] = [];
    let href = "http://127.0.0.1:4321/squadia";
    const fakeWindow = {
      location: {
        get href() {
          return href;
        },
      },
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
      localStorage: {
        getItem: (k: string) => local.get(k) ?? null,
        setItem: (k: string, v: string) => {
          local.set(k, v);
        },
      },
      history: {
        replaceState: (_state: unknown, _title: string, next: string) => {
          replaced.push(next);
          href = `http://127.0.0.1:4321${next}`;
        },
      },
    };
    vi.stubGlobal("window", fakeWindow);
    const mod = await import("./squadia");
    expect(mod.getSquadiaSessionToken()).toBe("");
    href = "http://127.0.0.1:4321/squadia?__squadia_token=tok-late";
    expect(mod.getSquadiaSessionToken()).toBe("tok-late");
    expect(store.get("squadia.sessionToken")).toBe("tok-late");
    expect(local.get("squadia.sessionToken")).toBe("tok-late");
    expect(replaced.at(-1)).toBe("/squadia");
  });

  it("builds an encoded lead webhook URL", () => {
    expect(buildLeadWebhookUrl("a b&c")).toBe(
      "http://127.0.0.1/api/squadia/webhooks/lead?key=a%20b%26c",
    );
  });
});
