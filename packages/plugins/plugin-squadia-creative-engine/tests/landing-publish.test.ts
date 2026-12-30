import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  blake3Hex,
  buildSiteZip,
  cloudflarePagesAssetHash,
  normalizeAdapterName,
  publishToExternalAdapter,
  signAwsV4Request,
  type LandingPublishFile,
} from "../src/landing-publish.js";

const FILES: LandingPublishFile[] = [
  { path: "index.html", bytes: new TextEncoder().encode("<!doctype html><html><body><h1>Olá</h1></body></html>"), contentType: "text/html; charset=utf-8" },
  { path: "styles.css", bytes: new TextEncoder().encode("body{color:#111}"), contentType: "text/css; charset=utf-8" },
  { path: "app.js", bytes: new TextEncoder().encode("console.log('ok');"), contentType: "application/javascript; charset=utf-8" },
  { path: "assets-data.js", bytes: new TextEncoder().encode("window.__SQUADIA_LANDING_ASSETS__ = {};"), contentType: "application/javascript; charset=utf-8" },
];

interface RecordedRequest { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: Buffer }

let server: ReturnType<typeof createServer>;
let baseUrl = "";
const requests: RecordedRequest[] = [];
let cloudflareUploadedHashes: string[] = [];

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const body = await readBody(req);
      const url = req.url ?? "/";
      requests.push({ method: req.method ?? "GET", url, headers: req.headers, body });
      const json = (status: number, data: unknown) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(data));
      };
      const cfPrefix = "/cf/accounts/acc/pages/projects/proj";
      if (req.method === "GET" && url === `${cfPrefix}/upload-token`) return json(200, { success: true, result: { jwt: "cf-upload-jwt" } });
      if (req.method === "POST" && url === "/cf/pages/assets/check-missing") {
        const parsed = JSON.parse(body.toString("utf8")) as { hashes: string[] };
        // Report the first hash as missing so both cache-hit and upload paths run.
        return json(200, { success: true, result: parsed.hashes.slice(0, 1) });
      }
      if (req.method === "POST" && url === "/cf/pages/assets/upload") {
        const parsed = JSON.parse(body.toString("utf8")) as Array<{ key: string }>;
        cloudflareUploadedHashes = parsed.map((p) => p.key);
        return json(200, { success: true, result: null });
      }
      if (req.method === "POST" && url === "/cf/pages/assets/upsert-hashes") return json(200, { success: true, result: null });
      if (req.method === "POST" && url === `${cfPrefix}/deployments`) return json(200, { success: true, result: { id: "cf-deploy-1", url: "https://proj.pages.dev", stage: "success", aliases: ["https://proj.pages.dev"] } });
      if (req.method === "POST" && url === "/vercel/v13/deployments?teamId=team_1") return json(200, { id: "dpl_1", url: "meu-site.vercel.app", readyState: "QUEUED" });
      if (req.method === "POST" && url === "/vercel/v13/deployments") return json(200, { id: "dpl_2", url: "meu-site.vercel.app", readyState: "QUEUED" });
      if (req.method === "POST" && url === "/netlify/api/v1/sites/site123/deploys") return json(200, { id: "dep_1", ssl_url: "https://site123.netlify.app", state: "processing" });
      if (req.method === "PUT" && url.startsWith("/s3/bucket/")) return json(200, {});
      if (req.method === "POST" && url === "/custom/deploy") return json(200, { url: "https://sites.example.com/meu-site/", deploymentId: "custom-1" });
      return json(404, { error: "not found", path: url });
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Landing publish — crypto and zip", () => {
  it("computes BLAKE3 matching official vectors", () => {
    expect(blake3Hex("")).toBe("af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262");
    expect(blake3Hex("abc")).toBe("6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85");
    const long = new Uint8Array(4096).map((_, i) => i % 251);
    expect(blake3Hex(long)).toMatch(/^[a-f0-9]{64}$/);
    expect(blake3Hex(new Uint8Array(1025))).toMatch(/^[a-f0-9]{64}$/);
  });

  it("derives Cloudflare Pages asset hashes of 32 hex chars depending on path and bytes", () => {
    const bytes = new TextEncoder().encode("hello");
    const hashA = cloudflarePagesAssetHash("/index.html", bytes);
    expect(hashA).toMatch(/^[a-f0-9]{32}$/);
    expect(cloudflarePagesAssetHash("/index.html", bytes)).toBe(hashA);
    expect(cloudflarePagesAssetHash("/styles.css", bytes)).not.toBe(hashA);
    expect(cloudflarePagesAssetHash("/index.html", new TextEncoder().encode("hello!"))).not.toBe(hashA);
  });

  it("signs AWS SigV4 requests deterministically", () => {
    const headers = signAwsV4Request({
      method: "PUT", url: "https://s3.us-east-1.amazonaws.com/bucket/index.html",
      headers: { "content-type": "text/html", "x-amz-content-sha256": "UNSIGNED-PAYLOAD" },
      region: "us-east-1", service: "s3", accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret-example",
      date: new Date("2026-01-15T12:00:00Z"),
    });
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20260115\/us-east-1\/s3\/aws4_request, SignedHeaders=/);
    expect(headers.authorization).toMatch(/Signature=[a-f0-9]{64}$/);
    expect(headers["x-amz-date"]).toBe("20260115T120000Z");
    expect(headers["x-amz-content-sha256"]).toBe("UNSIGNED-PAYLOAD");
    const again = signAwsV4Request({
      method: "PUT", url: "https://s3.us-east-1.amazonaws.com/bucket/index.html",
      headers: { "content-type": "text/html", "x-amz-content-sha256": "UNSIGNED-PAYLOAD" },
      region: "us-east-1", service: "s3", accessKeyId: "AKIAEXAMPLE", secretAccessKey: "secret-example",
      date: new Date("2026-01-15T12:00:00Z"),
    });
    expect(again.authorization).toBe(headers.authorization);
  });

  it("builds a self-contained ZIP with all files", () => {
    const zip = buildSiteZip(FILES);
    const unpacked = unzipSync(zip);
    expect(Object.keys(unpacked).sort()).toEqual(["app.js", "assets-data.js", "index.html", "styles.css"]);
    expect(new TextDecoder().decode(unpacked["index.html"])).toContain("<h1>Olá</h1>");
  });

  it("normalizes adapter aliases and rejects unknown adapters", () => {
    expect(normalizeAdapterName("cloudflare")).toBe("cloudflare_pages");
    expect(normalizeAdapterName("s3-compatible")).toBe("s3");
    expect(normalizeAdapterName("self_hosted")).toBe("custom_server");
    expect(normalizeAdapterName("")).toBe("local");
    expect(() => normalizeAdapterName("ftp")).toThrow();
  });
});

describe("Landing publish — external adapters against a local stub server (protocol verification)", () => {
  it("requires explicit authorization", async () => {
    await expect(publishToExternalAdapter({ adapter: "vercel", files: FILES, config: { authorization: false, token: "t", siteName: "s" } })).rejects.toMatchObject({ code: "landing_publish_authorization_required" });
  });

  it("publishes to Vercel v13 deployments with inline files", async () => {
    requests.length = 0;
    const result = await publishToExternalAdapter({
      adapter: "vercel", files: FILES,
      config: { authorization: true, token: "vercel-token", siteName: "Meu Site", teamId: "team_1", apiBaseUrl: `${baseUrl}/vercel` },
    });
    expect(result.ok).toBe(true);
    expect(result.deploymentId).toBe("dpl_1");
    expect(result.url).toBe("https://meu-site.vercel.app");
    expect(result.filesUploaded).toBe(4);
    const req = requests[0]!;
    expect(req.headers.authorization).toBe("Bearer vercel-token");
    const payload = JSON.parse(req.body.toString("utf8")) as { name: string; files: Array<{ file: string; encoding: string }>; target: string };
    expect(payload.name).toBe("meu-site");
    expect(payload.target).toBe("production");
    expect(payload.files.map((f) => f.file)).toEqual(expect.arrayContaining(["index.html", "styles.css"]));
  });

  it("publishes to Netlify with a ZIP body", async () => {
    requests.length = 0;
    const result = await publishToExternalAdapter({
      adapter: "netlify", files: FILES,
      config: { authorization: true, token: "netlify-token", siteId: "site123", apiBaseUrl: `${baseUrl}/netlify` },
    });
    expect(result.ok).toBe(true);
    expect(result.deploymentId).toBe("dep_1");
    expect(result.url).toBe("https://site123.netlify.app");
    const req = requests[0]!;
    expect(req.headers.authorization).toBe("Bearer netlify-token");
    expect(req.headers["content-type"]).toBe("application/zip");
    const unpacked = unzipSync(new Uint8Array(req.body));
    expect(Object.keys(unpacked)).toContain("index.html");
  });

  it("publishes each file to S3-compatible storage with SigV4 headers", async () => {
    requests.length = 0;
    const result = await publishToExternalAdapter({
      adapter: "s3", files: FILES,
      config: { authorization: true, bucket: "bucket", region: "us-east-1", accessKeyId: "AKIA", secretAccessKey: "SECRET", endpoint: `${baseUrl}/s3`, prefix: "sites/meu", publicBaseUrl: "https://cdn.example.com" },
    });
    expect(result.ok).toBe(true);
    expect(result.filesUploaded).toBe(4);
    expect(result.url).toBe("https://cdn.example.com/sites/meu/index.html");
    expect(requests).toHaveLength(4);
    expect(requests.every((r) => r.method === "PUT")).toBe(true);
    expect(requests[0]!.url).toBe("/s3/bucket/sites/meu/index.html");
    expect(String(requests[0]!.headers.authorization)).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIA\//);
    expect(requests[0]!.headers["x-amz-content-sha256"]).toMatch(/^[a-f0-9]{64}$/);
  });

  it("uploads to a custom server endpoint with ZIP and auth header", async () => {
    requests.length = 0;
    const result = await publishToExternalAdapter({
      adapter: "custom_server", files: FILES,
      config: { authorization: true, endpoint: `${baseUrl}/custom/deploy`, token: "custom-token", siteName: "meu-site" },
    });
    expect(result.ok).toBe(true);
    expect(result.url).toBe("https://sites.example.com/meu-site/");
    const req = requests[0]!;
    expect(req.headers.authorization).toBe("Bearer custom-token");
    expect(req.headers["x-squadia-site"]).toBe("meu-site");
    expect(req.headers["content-type"]).toBe("application/zip");
    expect(Object.keys(unzipSync(new Uint8Array(req.body)))).toContain("app.js");
  });

  it("follows the Cloudflare Pages direct upload protocol with manifest and asset hash dedupe", async () => {
    requests.length = 0;
    cloudflareUploadedHashes = [];
    const result = await publishToExternalAdapter({
      adapter: "cloudflare_pages", files: FILES,
      config: { authorization: true, accountId: "acc", projectName: "proj", token: "cf-token", branch: "main", apiBaseUrl: `${baseUrl}/cf` },
    });
    expect(result.ok).toBe(true);
    expect(result.deploymentId).toBe("cf-deploy-1");
    expect(result.url).toBe("https://proj.pages.dev");
    expect(result.filesUploaded).toBe(4);
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /cf/accounts/acc/pages/projects/proj/upload-token",
      "POST /cf/pages/assets/check-missing",
      "POST /cf/pages/assets/upload",
      "POST /cf/pages/assets/upsert-hashes",
      "POST /cf/accounts/acc/pages/projects/proj/deployments",
    ]);
    expect(requests[0]!.headers.authorization).toBe("Bearer cf-token");
    expect(requests[1]!.headers.authorization).toBe("Bearer cf-upload-jwt");
    expect(cloudflareUploadedHashes).toHaveLength(1);
    const deployBody = requests[4]!.body.toString("utf8");
    expect(String(requests[4]!.headers["content-type"])).toMatch(/^multipart\/form-data; boundary=/);
    expect(deployBody).toContain('name="manifest"');
    expect(deployBody).toContain('"/index.html"');
    expect(deployBody).toContain('name="branch"');
    expect(deployBody).toContain("main");
  });
});
