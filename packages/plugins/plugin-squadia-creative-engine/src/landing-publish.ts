import { createHash, createHmac } from "node:crypto";
import { zipSync } from "fflate";
import { CreativeError } from "./errors.js";
import { landingRec as rec, landingStr as str, landingFirstStr as firstStr } from "./landing.js";

// ---------------------------------------------------------------------------
// Landing Page publication adapters (all optional; local adapter lives in the
// engine/filesystem and never needs a third-party account).
// ---------------------------------------------------------------------------

export const LANDING_PUBLISH_ADAPTERS = ["local", "cloudflare_pages", "vercel", "netlify", "s3", "custom_server"] as const;
export type LandingPublishAdapter = (typeof LANDING_PUBLISH_ADAPTERS)[number];

export interface LandingPublishFile {
  path: string;
  bytes: Uint8Array;
  contentType?: string;
}

export interface LandingPublishResult {
  ok: boolean;
  adapter: LandingPublishAdapter;
  deploymentId: string | null;
  url: string | null;
  filesUploaded: number;
  bytesUploaded: number;
  publishedAt: string;
  details: Record<string, unknown>;
  warnings: string[];
}

export interface ExternalPublishConfig {
  authorization: boolean;
  apiBaseUrl?: string;
  token?: string;
  siteName?: string;
  branch?: string;
  teamId?: string;
  projectName?: string;
  accountId?: string;
  siteId?: string;
  endpoint?: string;
  bucket?: string;
  region?: string;
  prefix?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  publicBaseUrl?: string;
  deployHookUrl?: string;
  webhookSecret?: string;
  commitMessage?: string;
}

function bytesOf(file: LandingPublishFile): Buffer {
  return Buffer.isBuffer(file.bytes) ? file.bytes : Buffer.from(file.bytes);
}

function contentTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".html")) return "text/html; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".woff2")) return "font/woff2";
  if (lower.endsWith(".ttf")) return "font/ttf";
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export function buildSiteZip(files: LandingPublishFile[]): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const file of files) {
    entries[file.path.replace(/^\/+/, "")] = [file.bytes, { level: /\.(png|jpe?g|webp|zip|ttf|otf|woff2?)$/i.test(file.path) ? 0 : 6 }];
  }
  return zipSync(entries);
}

// ---------------------------------------------------------------------------
// BLAKE3 (Cloudflare Pages direct upload asset hash requires BLAKE3).
// Compact pure-JS implementation of the official BLAKE3 tree hash.
// ---------------------------------------------------------------------------

const B3_IV = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
const B3_MSG_PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
const B3_CHUNK_START = 1;
const B3_CHUNK_END = 2;
const B3_PARENT = 4;
const B3_ROOT = 8;
const B3_BLOCK_LEN = 64;
const B3_CHUNK_LEN = 1024;

function rotr32(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function blake3Compress(cv: Uint32Array | number[], blockWords: Uint32Array | number[], counter: number, blockLen: number, flags: number): Uint32Array {
  const state = new Uint32Array(16);
  for (let i = 0; i < 8; i += 1) state[i] = cv[i]! >>> 0;
  state[8] = B3_IV[0]!;
  state[9] = B3_IV[1]!;
  state[10] = B3_IV[2]!;
  state[11] = B3_IV[3]!;
  state[12] = counter >>> 0;
  state[13] = Math.floor(counter / 0x100000000) >>> 0;
  state[14] = blockLen >>> 0;
  state[15] = flags >>> 0;
  const m = new Uint32Array(16);
  for (let i = 0; i < 16; i += 1) m[i] = (blockWords[i] ?? 0) >>> 0;
  const g = (a: number, b: number, c: number, d: number, mx: number, my: number) => {
    state[a] = (state[a]! + state[b]! + mx) >>> 0;
    state[d] = rotr32(state[d]! ^ state[a]!, 16);
    state[c] = (state[c]! + state[d]!) >>> 0;
    state[b] = rotr32(state[b]! ^ state[c]!, 12);
    state[a] = (state[a]! + state[b]! + my) >>> 0;
    state[d] = rotr32(state[d]! ^ state[a]!, 8);
    state[c] = (state[c]! + state[d]!) >>> 0;
    state[b] = rotr32(state[b]! ^ state[c]!, 7);
  };
  for (let round = 0; round < 7; round += 1) {
    g(0, 4, 8, 12, m[0]!, m[1]!);
    g(1, 5, 9, 13, m[2]!, m[3]!);
    g(2, 6, 10, 14, m[4]!, m[5]!);
    g(3, 7, 11, 15, m[6]!, m[7]!);
    g(0, 5, 10, 15, m[8]!, m[9]!);
    g(1, 6, 11, 12, m[10]!, m[11]!);
    g(2, 7, 8, 13, m[12]!, m[13]!);
    g(3, 4, 9, 14, m[14]!, m[15]!);
    if (round < 6) {
      const permuted = new Uint32Array(16);
      for (let i = 0; i < 16; i += 1) permuted[i] = m[B3_MSG_PERMUTATION[i]!]!;
      for (let i = 0; i < 16; i += 1) m[i] = permuted[i]!;
    }
  }
  const out = new Uint32Array(16);
  for (let i = 0; i < 8; i += 1) out[i] = (state[i]! ^ state[i + 8]!) >>> 0;
  for (let i = 0; i < 8; i += 1) out[i + 8] = (state[i + 8]! ^ cv[i]!) >>> 0;
  return out;
}

function wordsFromBytes(bytes: Uint8Array, offset: number, length: number): Uint32Array {
  const words = new Uint32Array(16);
  for (let i = 0; i < 16; i += 1) {
    const base = offset + i * 4;
    let word = 0;
    for (let b = 0; b < 4; b += 1) {
      const pos = base + b;
      const value = pos < offset + length ? bytes[pos] ?? 0 : 0;
      word |= value << (8 * b);
    }
    words[i] = word >>> 0;
  }
  return words;
}

function bytesFromWords(words: Uint32Array): Uint8Array {
  const out = new Uint8Array(words.length * 4);
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i]!;
    out[i * 4] = w & 0xff;
    out[i * 4 + 1] = (w >>> 8) & 0xff;
    out[i * 4 + 2] = (w >>> 16) & 0xff;
    out[i * 4 + 3] = (w >>> 24) & 0xff;
  }
  return out;
}

function chunkCV(chunk: Uint8Array, chunkCounter: number): Uint32Array {
  let cv = new Uint32Array(B3_IV);
  const blockCount = Math.max(1, Math.ceil(chunk.length / B3_BLOCK_LEN));
  for (let block = 0; block < blockCount; block += 1) {
    const offset = block * B3_BLOCK_LEN;
    const len = Math.min(B3_BLOCK_LEN, Math.max(0, chunk.length - offset));
    const words = wordsFromBytes(chunk, offset, chunk.length);
    let flags = 0;
    if (block === 0) flags |= B3_CHUNK_START;
    if (block === blockCount - 1) flags |= B3_CHUNK_END;
    const out = blake3Compress(cv, words, chunkCounter, len, flags);
    cv = out.slice(0, 8);
  }
  return new Uint32Array(cv);
}

function chunkRootOutput(chunk: Uint8Array, chunkCounter: number): Uint8Array {
  let cv = new Uint32Array(B3_IV);
  const blockCount = Math.max(1, Math.ceil(chunk.length / B3_BLOCK_LEN));
  for (let block = 0; block < blockCount; block += 1) {
    const offset = block * B3_BLOCK_LEN;
    const len = Math.min(B3_BLOCK_LEN, Math.max(0, chunk.length - offset));
    const words = wordsFromBytes(chunk, offset, chunk.length);
    let flags = 0;
    if (block === 0) flags |= B3_CHUNK_START;
    if (block === blockCount - 1) flags |= B3_CHUNK_END | B3_ROOT;
    const out = blake3Compress(cv, words, chunkCounter, len, flags);
    if (block === blockCount - 1) return bytesFromWords(out);
    cv = out.slice(0, 8);
  }
  return new Uint8Array(64);
}

function parentCV(left: Uint32Array, right: Uint32Array): Uint32Array {
  const block = new Uint32Array(16);
  block.set(left, 0);
  block.set(right, 8);
  return blake3Compress(B3_IV, block, 0, B3_BLOCK_LEN, B3_PARENT).slice(0, 8);
}

function parentRootOutput(left: Uint32Array, right: Uint32Array): Uint8Array {
  const block = new Uint32Array(16);
  block.set(left, 0);
  block.set(right, 8);
  return bytesFromWords(blake3Compress(B3_IV, block, 0, B3_BLOCK_LEN, B3_PARENT | B3_ROOT));
}

function subtreeCV(chunks: Uint8Array[], start: number, end: number): Uint32Array {
  if (end - start === 1) return chunkCV(chunks[start]!, start);
  const len = end - start;
  let split = 1;
  while (split * 2 < len) split *= 2;
  return parentCV(subtreeCV(chunks, start, start + split), subtreeCV(chunks, start + split, end));
}

function rootChunkTree(chunks: Uint8Array[], start: number, end: number): Uint8Array {
  if (end - start === 1) return chunkRootOutput(chunks[start]!, start);
  const len = end - start;
  let split = 1;
  while (split * 2 < len) split *= 2;
  return parentRootOutput(subtreeCV(chunks, start, start + split), subtreeCV(chunks, start + split, end));
}

/** Returns the full 32-byte BLAKE3 digest as lowercase hex. */
export function blake3Hex(input: Uint8Array | Buffer | string): string {
  const bytes = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  const chunks: Uint8Array[] = [];
  if (bytes.length === 0) chunks.push(new Uint8Array(0));
  else {
    for (let offset = 0; offset < bytes.length; offset += B3_CHUNK_LEN) {
      chunks.push(new Uint8Array(bytes.subarray(offset, Math.min(bytes.length, offset + B3_CHUNK_LEN))));
    }
  }
  const root = rootChunkTree(chunks, 0, chunks.length);
  return Buffer.from(root.subarray(0, 32)).toString("hex");
}

/** Cloudflare Pages asset hash: blake3_hex(base64(bytes) + extension).slice(0, 32). */
export function cloudflarePagesAssetHash(path: string, bytes: Uint8Array): string {
  const extMatch = /\.([A-Za-z0-9]+)$/.exec(path);
  const ext = extMatch ? extMatch[1]! : "";
  const payload = Buffer.from(bytes).toString("base64") + ext;
  return blake3Hex(payload).slice(0, 32);
}

// ---------------------------------------------------------------------------
// AWS Signature Version 4 (S3-compatible object storage)
// ---------------------------------------------------------------------------

function sha256HexBytes(data: Uint8Array | string): string {
  return createHash("sha256").update(typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data)).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function awsEncodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface AwsSignInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  date?: Date;
}

export function signAwsV4Request(input: AwsSignInput): Record<string, string> {
  const service = input.service ?? "s3";
  const url = new URL(input.url);
  const now = input.date ?? new Date();
  const amzDate = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const dateStamp = amzDate.slice(0, 8);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers)) headers[k.toLowerCase()] = v.trim();
  headers["host"] = url.host;
  headers["x-amz-date"] = amzDate;
  if (input.sessionToken) headers["x-amz-security-token"] = input.sessionToken;
  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]!.replace(/\s+/g, " ")}\n`).join("");
  const signedHeaders = sortedKeys.join(";");
  const canonicalUri = url.pathname.split("/").map((seg) => awsEncodeRfc3986(decodeURIComponent(seg))).join("/") || "/";
  const queryEntries = Array.from(url.searchParams.entries()).map(([k, v]) => [awsEncodeRfc3986(k), awsEncodeRfc3986(v)] as [string, string]).sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = queryEntries.map(([k, v]) => `${k}=${v}`).join("&");
  const payloadHash = headers["x-amz-content-sha256"] ?? sha256HexBytes("");
  const canonicalRequest = `${input.method.toUpperCase()}\n${canonicalUri}\n${canonicalQuery}\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${input.region}/${service}/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256HexBytes(canonicalRequest)}`;
  const kDate = hmac(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  const out: Record<string, string> = {};
  for (const k of sortedKeys) out[k] = headers[k]!;
  out.authorization = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return out;
}

// ---------------------------------------------------------------------------
// Provider adapters
// ---------------------------------------------------------------------------

async function responseJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text().catch(() => "");
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

function requireConfig(config: ExternalPublishConfig, keys: Array<keyof ExternalPublishConfig>, adapter: string): void {
  const missing = keys.filter((key) => !str(config[key]));
  if (missing.length > 0) throw new CreativeError("landing_publish_config_missing", `Publicação ${adapter}: configure ${missing.join(", ")}.`, { missing });
}

function withTimeout(ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

async function publishVercel(files: LandingPublishFile[], config: ExternalPublishConfig, fetchImpl: typeof fetch): Promise<LandingPublishResult> {
  requireConfig(config, ["token", "siteName"], "vercel");
  const base = (config.apiBaseUrl || "https://api.vercel.com").replace(/\/+$/, "");
  const name = (config.siteName || "landing-page").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "landing-page";
  const vercelFiles = files.map((file) => {
    const binary = /\.(png|jpe?g|webp|gif|ttf|otf|woff2?|zip|wasm)$/i.test(file.path);
    const buf = bytesOf(file);
    return {
      file: file.path,
      data: binary ? buf.toString("base64") : buf.toString("utf8"),
      encoding: binary ? "base64" : "utf-8",
    };
  });
  const url = `${base}/v13/deployments${config.teamId ? `?teamId=${encodeURIComponent(config.teamId)}` : ""}`;
  const timeout = withTimeout(120_000);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        files: vercelFiles,
        target: "production",
        projectSettings: { framework: null, buildCommand: null, outputDirectory: null, installCommand: null },
        ...(config.commitMessage ? { meta: { githubCommitMessage: config.commitMessage } } : {}),
      }),
      signal: timeout.signal,
    });
  } finally {
    timeout.clear();
  }
  const data = await responseJson(res);
  if (!res.ok) {
    const err = rec(data.error);
    throw new CreativeError("landing_publish_failed", `Vercel recusou a publicação (${res.status}): ${firstStr(err.message, data.raw) || "erro desconhecido"}`);
  }
  const id = firstStr(data.id, data.uid) || null;
  const deploymentUrl = firstStr(data.url);
  return {
    ok: true,
    adapter: "vercel",
    deploymentId: id,
    url: deploymentUrl ? (deploymentUrl.startsWith("http") ? deploymentUrl : `https://${deploymentUrl}`) : null,
    filesUploaded: files.length,
    bytesUploaded: files.reduce((sum, f) => sum + f.bytes.length, 0),
    publishedAt: new Date().toISOString(),
    details: { readyState: data.readyState ?? null, name, inspectorUrl: data.inspectorUrl ?? null },
    warnings: [],
  };
}

async function publishNetlify(files: LandingPublishFile[], config: ExternalPublishConfig, fetchImpl: typeof fetch): Promise<LandingPublishResult> {
  requireConfig(config, ["token", "siteId"], "netlify");
  const base = (config.apiBaseUrl || "https://api.netlify.com").replace(/\/+$/, "");
  const zip = buildSiteZip(files);
  const timeout = withTimeout(120_000);
  let res: Response;
  try {
    res = await fetchImpl(`${base}/api/v1/sites/${encodeURIComponent(config.siteId!)}/deploys`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/zip" },
      body: new Uint8Array(zip),
      signal: timeout.signal,
    });
  } finally {
    timeout.clear();
  }
  const data = await responseJson(res);
  if (!res.ok) {
    throw new CreativeError("landing_publish_failed", `Netlify recusou a publicação (${res.status}): ${firstStr(data.message, data.error, data.raw) || "erro desconhecido"}`);
  }
  return {
    ok: true,
    adapter: "netlify",
    deploymentId: firstStr(data.id, data.deploy_id) || null,
    url: firstStr(data.ssl_url, data.url, data.deploy_ssl_url) || null,
    filesUploaded: files.length,
    bytesUploaded: files.reduce((sum, f) => sum + f.bytes.length, 0),
    publishedAt: new Date().toISOString(),
    details: { state: data.state ?? null, zipBytes: zip.length, branch: config.branch ?? null },
    warnings: [],
  };
}

async function publishS3(files: LandingPublishFile[], config: ExternalPublishConfig, fetchImpl: typeof fetch): Promise<LandingPublishResult> {
  requireConfig(config, ["bucket", "region", "accessKeyId", "secretAccessKey"], "s3");
  const endpoint = (config.endpoint || `https://s3.${config.region}.amazonaws.com`).replace(/\/+$/, "");
  const prefix = str(config.prefix).replace(/^\/+|\/+$/g, "");
  const uploaded: string[] = [];
  let totalBytes = 0;
  for (const file of files) {
    const rel = file.path.replace(/^\/+/, "");
    const key = prefix ? `${prefix}/${rel}` : rel;
    const targetUrl = `${endpoint}/${encodeURIComponent(config.bucket!)}/${key.split("/").map(encodeURIComponent).join("/")}`;
    const bytes = bytesOf(file);
    const contentType = file.contentType || contentTypeForPath(file.path);
    const payloadHash = sha256HexBytes(bytes);
    const signed = signAwsV4Request({
      method: "PUT",
      url: targetUrl,
      headers: { "content-type": contentType, "x-amz-content-sha256": payloadHash },
      region: config.region!, service: "s3", accessKeyId: config.accessKeyId!, secretAccessKey: config.secretAccessKey!, sessionToken: config.sessionToken,
    });
    const timeout = withTimeout(60_000);
    let res: Response;
    try {
      res = await fetchImpl(targetUrl, { method: "PUT", headers: signed, body: new Uint8Array(bytes), signal: timeout.signal });
    } finally {
      timeout.clear();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new CreativeError("landing_publish_failed", `S3 recusou ${file.path} (${res.status}): ${text.slice(0, 300)}`);
    }
    uploaded.push(key);
    totalBytes += bytes.length;
  }
  const publicBase = (config.publicBaseUrl || `${endpoint}/${config.bucket}`).replace(/\/+$/, "");
  return {
    ok: true,
    adapter: "s3",
    deploymentId: uploaded.length > 0 ? `s3:${sha256HexBytes(uploaded.sort().join("|")).slice(0, 16)}` : null,
    url: `${publicBase}/${prefix ? `${prefix}/` : ""}index.html`,
    filesUploaded: uploaded.length,
    bytesUploaded: totalBytes,
    publishedAt: new Date().toISOString(),
    details: { endpoint, bucket: config.bucket, prefix: prefix || null, keys: uploaded.slice(0, 60) },
    warnings: [],
  };
}

async function publishCustomServer(files: LandingPublishFile[], config: ExternalPublishConfig, fetchImpl: typeof fetch): Promise<LandingPublishResult> {
  requireConfig(config, ["endpoint"], "custom_server");
  const endpoint = str(config.endpoint);
  if (!/^https?:\/\//i.test(endpoint)) throw new CreativeError("landing_publish_config_invalid", "custom_server.endpoint deve ser http(s).");
  const zip = buildSiteZip(files);
  const sha = sha256HexBytes(zip);
  const timeout = withTimeout(120_000);
  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/zip",
        "X-SquadIA-Publish": "landing-page",
        "X-SquadIA-Site": config.siteName || "landing-page",
        "X-SquadIA-SHA256": sha,
        ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        ...(config.webhookSecret ? { "X-SquadIA-Secret": config.webhookSecret } : {}),
      },
      body: new Uint8Array(zip),
      signal: timeout.signal,
    });
  } finally {
    timeout.clear();
  }
  const data = await responseJson(res);
  if (!res.ok) {
    throw new CreativeError("landing_publish_failed", `Servidor próprio recusou a publicação (${res.status}): ${firstStr(data.message, data.error, data.raw) || "erro desconhecido"}`);
  }
  return {
    ok: true,
    adapter: "custom_server",
    deploymentId: firstStr(data.deploymentId, data.id) || `upload:${sha.slice(0, 16)}`,
    url: firstStr(data.url, data.siteUrl) || endpoint,
    filesUploaded: files.length,
    bytesUploaded: zip.length,
    publishedAt: new Date().toISOString(),
    details: { zipSha256: sha, zipBytes: zip.length, response: data },
    warnings: [],
  };
}

function multipartFormData(fields: Array<{ name: string; value: string | Uint8Array; filename?: string; contentType?: string }>): { body: Buffer; contentType: string } {
  const boundary = `----squadia-landing-${createHash("sha256").update(String(Date.now()) + Math.random()).digest("hex").slice(0, 24)}`;
  const parts: Buffer[] = [];
  for (const field of fields) {
    let header = `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"`;
    if (field.filename) header += `; filename="${field.filename.replace(/"/g, "")}"`;
    header += "\r\n";
    if (field.contentType) header += `Content-Type: ${field.contentType}\r\n`;
    header += "\r\n";
    parts.push(Buffer.from(header, "utf8"));
    parts.push(Buffer.isBuffer(field.value) ? field.value : typeof field.value === "string" ? Buffer.from(field.value, "utf8") : Buffer.from(field.value));
    parts.push(Buffer.from("\r\n", "utf8"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function publishCloudflarePages(files: LandingPublishFile[], config: ExternalPublishConfig, fetchImpl: typeof fetch): Promise<LandingPublishResult> {
  requireConfig(config, ["accountId", "projectName", "token"], "cloudflare_pages");
  const base = (config.apiBaseUrl || "https://api.cloudflare.com/client/v4").replace(/\/+$/, "");
  const accountId = config.accountId!;
  const projectName = config.projectName!;
  const apiToken = config.token!;
  const warnings: string[] = [];
  // Deployment metadata files are deployment form fields, not uploaded assets.
  const specialNames = new Set(["_headers", "_redirects", "_routes.json"]);
  const assetFiles = files.filter((f) => !specialNames.has(f.path.replace(/^\/+/, "")));
  const specialFiles = files.filter((f) => specialNames.has(f.path.replace(/^\/+|\/+$/g, "")));
  const timeout = withTimeout(180_000);
  try {
    const tokenRes = await fetchImpl(`${base}/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}/upload-token`, {
      headers: { Authorization: `Bearer ${apiToken}` }, signal: timeout.signal,
    });
    const tokenJson = await responseJson(tokenRes);
    if (!tokenRes.ok || tokenJson.success === false) {
      throw new CreativeError("landing_publish_failed", `Cloudflare Pages recusou o upload-token (${tokenRes.status}): ${JSON.stringify(rec(tokenJson.errors)).slice(0, 300)}`);
    }
    const jwt = firstStr(rec(tokenJson.result).jwt);
    if (!jwt) throw new CreativeError("landing_publish_failed", "Cloudflare Pages não retornou o JWT de upload.");
    const hashes = new Map<string, { path: string; bytes: Buffer; hash: string; contentType: string }>();
    for (const file of assetFiles) {
      const bytes = bytesOf(file);
      const hash = cloudflarePagesAssetHash(file.path, bytes);
      if (!hashes.has(hash)) hashes.set(hash, { path: file.path, bytes, hash, contentType: file.contentType || contentTypeForPath(file.path) });
    }
    const allHashes = [...hashes.keys()];
    const checkRes = await fetchImpl(`${base}/pages/assets/check-missing`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ hashes: allHashes }),
      signal: timeout.signal,
    });
    const checkJson = await responseJson(checkRes);
    if (!checkRes.ok || checkJson.success === false) throw new CreativeError("landing_publish_failed", `Cloudflare Pages check-missing falhou (${checkRes.status}).`);
    const missing = Array.isArray(checkJson.result) ? (checkJson.result as string[]) : allHashes;
    const toUpload = missing.map((h) => hashes.get(h)).filter((entry): entry is { path: string; bytes: Buffer; hash: string; contentType: string } => Boolean(entry));
    for (let i = 0; i < toUpload.length; i += 50) {
      const batch = toUpload.slice(i, i + 50).map((entry) => ({
        key: entry.hash,
        value: entry.bytes.toString("base64"),
        metadata: { contentType: entry.contentType },
        base64: true,
      }));
      const uploadRes = await fetchImpl(`${base}/pages/assets/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
        signal: timeout.signal,
      });
      const uploadJson = await responseJson(uploadRes);
      if (!uploadRes.ok || uploadJson.success === false) {
        throw new CreativeError("landing_publish_failed", `Cloudflare Pages upload falhou (${uploadRes.status}): ${JSON.stringify(rec(uploadJson.result) || uploadJson.errors).slice(0, 300)}`);
      }
    }
    const upsertRes = await fetchImpl(`${base}/pages/assets/upsert-hashes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ hashes: allHashes }),
      signal: timeout.signal,
    });
    const upsertJson = await responseJson(upsertRes);
    if (!upsertRes.ok || upsertJson.success === false) throw new CreativeError("landing_publish_failed", `Cloudflare Pages upsert-hashes falhou (${upsertRes.status}).`);
    const manifest: Record<string, string> = {};
    for (const file of assetFiles) {
      const clean = file.path.replace(/^\/+/, "");
      manifest[`/${clean}`] = cloudflarePagesAssetHash(file.path, bytesOf(file));
    }
    const formFields: Array<{ name: string; value: string | Uint8Array; filename?: string; contentType?: string }> = [
      { name: "manifest", value: JSON.stringify(manifest) },
      ...(config.branch ? [{ name: "branch", value: config.branch }] : []),
      ...specialFiles.map((f) => {
        const clean = f.path.replace(/^\/+/, "");
        return { name: clean, value: f.bytes, filename: clean, contentType: "text/plain" };
      }),
    ];
    const multipart = multipartFormData(formFields);
    const deployRes = await fetchImpl(`${base}/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}/deployments`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": multipart.contentType },
      body: new Uint8Array(multipart.body),
      signal: timeout.signal,
    });
    const deployJson = await responseJson(deployRes);
    if (!deployRes.ok || deployJson.success === false) {
      throw new CreativeError("landing_publish_failed", `Cloudflare Pages recusou o deployment (${deployRes.status}): ${JSON.stringify(rec(deployJson.errors)).slice(0, 300)}`);
    }
    const result = rec(deployJson.result);
    const aliases = Array.isArray(result.aliases) ? result.aliases : [];
    const url = firstStr(result.url, aliases[0]) || null;
    if (result.stage === "failure") warnings.push("Cloudflare retornou stage=failure; verifique o painel do projeto.");
    return {
      ok: true,
      adapter: "cloudflare_pages",
      deploymentId: firstStr(result.id) || null,
      url: url ? (url.startsWith("http") ? url : `https://${url}`) : null,
      filesUploaded: assetFiles.length,
      bytesUploaded: assetFiles.reduce((sum, f) => sum + f.bytes.length, 0),
      publishedAt: new Date().toISOString(),
      details: { projectName, accountId: `${accountId.slice(0, 4)}…`, uploadedHashes: toUpload.length, cacheHitHashes: allHashes.length - toUpload.length, manifestEntries: Object.keys(manifest).length, stage: result.stage ?? null, environment: result.environment ?? null },
      warnings,
    };
  } finally {
    timeout.clear();
  }
}

export async function publishToExternalAdapter(input: {
  adapter: Exclude<LandingPublishAdapter, "local">;
  files: LandingPublishFile[];
  config: ExternalPublishConfig;
  fetchImpl?: typeof fetch;
}): Promise<LandingPublishResult> {
  if (input.config.authorization !== true) {
    throw new CreativeError("landing_publish_authorization_required", "Publicação externa exige autorização explícita do usuário (authorize=true).", { adapter: input.adapter });
  }
  if (input.files.length === 0) throw new CreativeError("landing_publish_empty", "Nenhum arquivo para publicar.");
  for (const file of input.files) {
    if (file.path.includes("..") || file.path.startsWith("/") || file.path.includes("\0")) {
      throw new CreativeError("landing_publish_invalid_path", `Caminho inválido no pacote de publicação: ${file.path}`);
    }
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  switch (input.adapter) {
    case "vercel": return publishVercel(input.files, input.config, fetchImpl);
    case "netlify": return publishNetlify(input.files, input.config, fetchImpl);
    case "s3": return publishS3(input.files, input.config, fetchImpl);
    case "custom_server": return publishCustomServer(input.files, input.config, fetchImpl);
    case "cloudflare_pages": return publishCloudflarePages(input.files, input.config, fetchImpl);
    default:
      throw new CreativeError("landing_publish_unknown_adapter", `Adaptador de publicação desconhecido: ${String(input.adapter)}`);
  }
}

export function normalizeAdapterName(value: unknown): LandingPublishAdapter {
  const raw = str(value).toLowerCase().replace(/[-\s]+/g, "_");
  if (raw === "cloudflare" || raw === "cloudflare_pages" || raw === "pages") return "cloudflare_pages";
  if (raw === "vercel") return "vercel";
  if (raw === "netlify") return "netlify";
  if (raw === "s3" || raw === "r2" || raw === "s3_compatible" || raw === "s3-compatible") return "s3";
  if (raw === "custom" || raw === "custom_server" || raw === "self_hosted" || raw === "server") return "custom_server";
  if (raw === "" || raw === "local" || raw === "squadia" || raw === "studio") return "local";
  throw new CreativeError("landing_publish_unknown_adapter", `Adaptador de publicação desconhecido: ${raw}. Use ${LANDING_PUBLISH_ADAPTERS.join(", ")}.`);
}
