import type { Response } from "express";

/** Error that already carries the HTTP status the SquadIA API should return. */
export class SquadiaError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SquadiaError";
  }
}

/** Error returned by an upstream provider (Meta, Google, Evolution, CRM webhook). */
export class UpstreamHttpError extends SquadiaError {
  constructor(
    public readonly upstreamStatus: number,
    message: string,
    public readonly retryAfterMs: number | null = null,
  ) {
    super(mapUpstreamStatus(upstreamStatus), message);
    this.name = "UpstreamHttpError";
  }
}

function mapUpstreamStatus(upstreamStatus: number): number {
  if (upstreamStatus === 401 || upstreamStatus === 403) return 401;
  if (upstreamStatus === 429) return 429;
  if (upstreamStatus === 404) return 404;
  if (upstreamStatus >= 500) return 502;
  return 400;
}

export interface FetchJsonOptions {
  timeoutMs?: number;
  /**
   * How many extra attempts to make after a transient failure. Defaults to 2
   * for GET/HEAD (safe to repeat) and 0 for mutations. HTTP 429 is always
   * retried up to two times because the provider rejected the request before
   * processing it.
   */
  retries?: number;
  /** Label used in timeout/network error messages (defaults to the URL host). */
  label?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 2000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 2000);
  return null;
}

function hostLabel(url: string, label?: string): string {
  if (label) return label;
  try {
    return new URL(url).host;
  } catch {
    return "provedor";
  }
}

/**
 * `fetch` + JSON parsing with timeout, error normalization and bounded retry.
 * Never logs request headers so bearer tokens stay out of logs.
 */
export async function fetchJson<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {},
  opts: FetchJsonOptions = {},
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const idempotent = method === "GET" || method === "HEAD";
  const maxRetries = opts.retries ?? (idempotent ? 2 : 0);
  const timeoutMs = opts.timeoutMs ?? 15000;
  const label = hostLabel(url, opts.label);

  let attempt = 0;
  for (;;) {
    attempt += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: globalThis.Response;
    try {
      resp = await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      clearTimeout(timer);
      const aborted = err instanceof Error && err.name === "AbortError";
      const canRetry = idempotent && attempt <= maxRetries;
      if (!canRetry) {
        if (aborted) {
          throw new SquadiaError(504, `Tempo esgotado ao falar com ${label} (${Math.round(timeoutMs / 1000)}s).`);
        }
        const msg = err instanceof Error ? err.message : String(err);
        throw new SquadiaError(502, `Falha de rede ao falar com ${label}: ${msg}`);
      }
      await sleep(200 * attempt);
      continue;
    }

    let text: string;
    try {
      text = await resp.text();
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown = {};
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }

    if (resp.ok) return parsed as T;

    const obj = parsed as {
      error?: { message?: string; error_user_msg?: string; code?: number; status?: number };
      message?: string;
      error_description?: string;
      raw?: string;
    };
    const detail =
      obj.error?.error_user_msg ||
      obj.error?.message ||
      obj.message ||
      obj.error_description ||
      (typeof obj.raw === "string" ? obj.raw.slice(0, 240) : "") ||
      `HTTP ${resp.status}`;
    const message = `Erro HTTP ${resp.status}: ${detail}`;
    const retryAfterMs = parseRetryAfter(resp.headers.get("retry-after"));

    const isThrottled = resp.status === 429;
    const canRetry = isThrottled ? attempt <= 2 : idempotent && attempt <= maxRetries && resp.status >= 500;
    if (canRetry) {
      await sleep(retryAfterMs ?? 200 * attempt);
      continue;
    }
    throw new UpstreamHttpError(resp.status, message, retryAfterMs);
  }
}

/** Validates that a user-provided endpoint is an absolute http(s) URL. */
export function requireHttpUrl(raw: unknown, label: string, required = true): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) {
    if (required) throw new SquadiaError(400, `Informe ${label}.`);
    return "";
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new SquadiaError(400, `${label} não é uma URL válida.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SquadiaError(400, `${label} deve começar com http:// ou https://.`);
  }
  return value;
}

export function sendError(res: Response, err: unknown, fallbackStatus?: number): void {
  if (err instanceof SquadiaError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  const status = fallbackStatus ?? 500;
  res.status(status).json({ error: message });
}

export function asSquadiaError(err: unknown, fallbackStatus = 400): SquadiaError {
  if (err instanceof SquadiaError) return err;
  return new SquadiaError(fallbackStatus, err instanceof Error ? err.message : String(err));
}
