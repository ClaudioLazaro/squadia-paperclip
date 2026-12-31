import crypto from "node:crypto";
import { SquadiaError, fetchJson } from "./errors.js";
import { syncStackPluginConnections } from "./plugin-sync.js";
import { appendAudit, currentSquadiaCompanyId, loadIntegrations, recordError, runWithSquadiaCompany, saveIntegrations } from "./storage.js";
import {
  GA4_SCOPE,
  GOOGLE_ADS_SCOPE,
  GOOGLE_OAUTH_AUTH_URL,
  GOOGLE_OAUTH_TOKEN_URL,
  META_GRAPH_BASE,
  META_OAUTH_DIALOG_URL,
  META_OAUTH_SCOPES,
  META_OAUTH_TOKEN_URL,
  type GoogleService,
} from "./types.js";

const STATE_TTL_MS = 10 * 60 * 1000;

interface OAuthState {
  kind: "google" | "meta";
  service?: GoogleService;
  verifier?: string;
  redirectUri: string;
  createdAt: number;
  companyId?: string;
}

const pendingStates = new Map<string, OAuthState>();

function pruneStates(now = Date.now()): void {
  for (const [key, value] of pendingStates) {
    if (now - value.createdAt > STATE_TTL_MS) pendingStates.delete(key);
  }
}

function base64Url(input: Buffer): string {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildGoogleAuthUrl(service: GoogleService, redirectUri: string): { url: string; state: string } {
  const cfg = loadIntegrations();
  const clientId = cfg.oauth.googleClientId.trim();
  const clientSecret = cfg.oauth.googleClientSecret.trim();
  if (!clientId || !clientSecret) {
    throw new SquadiaError(
      400,
      "Salve o Client ID e o Client Secret do Google (OAuth) em Conexões antes de conectar.",
    );
  }
  pruneStates();
  const state = crypto.randomBytes(16).toString("hex");
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash("sha256").update(verifier).digest());
  pendingStates.set(state, { kind: "google", service, verifier, redirectUri, createdAt: Date.now(), companyId: currentSquadiaCompanyId() ?? undefined });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: service === "google_ads" ? GOOGLE_ADS_SCOPE : GA4_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return { url: `${GOOGLE_OAUTH_AUTH_URL}?${params.toString()}`, state };
}

export function buildMetaAuthUrl(redirectUri: string): { url: string; state: string } {
  const cfg = loadIntegrations();
  const appId = cfg.oauth.metaAppId.trim();
  const appSecret = cfg.oauth.metaAppSecret.trim();
  if (!appId || !appSecret) {
    throw new SquadiaError(
      400,
      "Salve o App ID e o App Secret da Meta (OAuth) em Conexões antes de conectar.",
    );
  }
  pruneStates();
  const state = crypto.randomBytes(16).toString("hex");
  pendingStates.set(state, { kind: "meta", redirectUri, createdAt: Date.now(), companyId: currentSquadiaCompanyId() ?? undefined });
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: META_OAUTH_SCOPES,
    state,
  });
  return { url: `${META_OAUTH_DIALOG_URL}?${params.toString()}`, state };
}

function consumeState(state: string, kind: "google" | "meta"): OAuthState {
  pruneStates();
  const entry = pendingStates.get(state);
  if (!entry || entry.kind !== kind) {
    throw new SquadiaError(400, "Estado OAuth inválido ou expirado. Inicie a conexão novamente.");
  }
  pendingStates.delete(state);
  return entry;
}

export async function handleGoogleCallback(query: Record<string, unknown>): Promise<{ title: string; message: string }> {
  const error = typeof query.error === "string" ? query.error : "";
  if (error) {
    throw new SquadiaError(400, `Google recusou a autorização: ${error}`);
  }
  const state = typeof query.state === "string" ? query.state : "";
  const code = typeof query.code === "string" ? query.code : "";
  if (!state || !code) throw new SquadiaError(400, "Callback OAuth do Google incompleto.");
  const entry = consumeState(state, "google");
  const run = async () => {
    const service = entry.service ?? "ga4";
    const cfg = loadIntegrations();
    const body = new URLSearchParams({
      code,
      client_id: cfg.oauth.googleClientId.trim(),
      client_secret: cfg.oauth.googleClientSecret.trim(),
      redirect_uri: entry.redirectUri,
      grant_type: "authorization_code",
      ...(entry.verifier ? { code_verifier: entry.verifier } : {}),
    });
    const data = await fetchJson<{ access_token?: string; refresh_token?: string; expires_in?: number }>(
      GOOGLE_OAUTH_TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      },
      { retries: 1, label: "Google OAuth" },
    );
    const accessToken = String(data.access_token ?? "");
    if (!accessToken) throw new SquadiaError(502, "O Google não retornou o access token.");

    const fresh = loadIntegrations();
    const target = service === "google_ads" ? fresh.googleAds : fresh.ga4;
    target.accessToken = accessToken;
    if (data.refresh_token) target.refreshToken = String(data.refresh_token);
    target.tokenExpiresAt = data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : 0;
    saveIntegrations(fresh);
    appendAudit("oauth.google.callback", { service });

    return {
      title: "Google conectado",
      message:
        service === "google_ads"
          ? "Conta do Google Ads autorizada. Volte ao SquadIA e clique em Testar Ads."
          : "Conta do GA4 autorizada. Volte ao SquadIA e clique em Testar GA4.",
    };
  };
  return entry.companyId ? runWithSquadiaCompany(entry.companyId, run, { singleCompany: false }) : run();
}

export async function handleMetaCallback(query: Record<string, unknown>): Promise<{ title: string; message: string }> {
  const error = typeof query.error === "string" ? query.error : "";
  if (error) {
    const description = typeof query.error_description === "string" ? `: ${query.error_description}` : "";
    throw new SquadiaError(400, `Meta recusou a autorização: ${error}${description}`);
  }
  const state = typeof query.state === "string" ? query.state : "";
  const code = typeof query.code === "string" ? query.code : "";
  if (!state || !code) throw new SquadiaError(400, "Callback OAuth da Meta incompleto.");
  const entry = consumeState(state, "meta");
  const run = async () => {
    const cfg = loadIntegrations();
    const appId = cfg.oauth.metaAppId.trim();
    const appSecret = cfg.oauth.metaAppSecret.trim();
    const exchangeUrl =
      `${META_OAUTH_TOKEN_URL}?client_id=${encodeURIComponent(appId)}` +
      `&client_secret=${encodeURIComponent(appSecret)}` +
      `&redirect_uri=${encodeURIComponent(entry.redirectUri)}` +
      `&code=${encodeURIComponent(code)}`;
    const shortLived = await fetchJson<{ access_token?: string }>(exchangeUrl, {}, { retries: 1, label: "Meta OAuth" });
    let accessToken = String(shortLived.access_token ?? "");
    let expiresIn = 0;

    if (accessToken) {
      try {
        const longUrl =
          `${META_OAUTH_TOKEN_URL}?grant_type=fb_exchange_token` +
          `&client_id=${encodeURIComponent(appId)}` +
          `&client_secret=${encodeURIComponent(appSecret)}` +
          `&fb_exchange_token=${encodeURIComponent(accessToken)}`;
        const longLived = await fetchJson<{ access_token?: string; expires_in?: number }>(
          longUrl,
          {},
          { retries: 1, label: "Meta OAuth" },
        );
        if (longLived.access_token) {
          accessToken = String(longLived.access_token);
          expiresIn = Number(longLived.expires_in ?? 0);
        }
      } catch {
        // Long-lived exchange is best effort; the short-lived token still works.
      }
    }
    if (!accessToken) throw new SquadiaError(502, "A Meta não retornou o access token.");

    const fresh = loadIntegrations();
    fresh.meta.accessToken = accessToken;
    fresh.meta.tokenExpiresAt = expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0;

    // Best effort: discover the first ad account / Instagram business account.
    try {
      const me = await fetchJson<{ id?: string; name?: string }>(
        `${META_GRAPH_BASE}/me/accounts?fields=id,name,instagram_business_account,adaccounts&limit=5`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
        { retries: 0, label: "Meta" },
      );
      void me;
    } catch {
      // Discovery is optional; the user can still fill IDs manually.
    }

    saveIntegrations(fresh);
    appendAudit("oauth.meta.callback", { expiresIn });
    try {
      await syncStackPluginConnections({ force: true, companyId: entry.companyId });
    } catch (err) {
      recordError("oauth.plugin-sync", err);
    }
    return {
      title: "Meta conectada",
      message: "Token da Meta salvo. Volte ao SquadIA, preencha Conta de Anúncios/Instagram se necessário e clique em Testar.",
    };
  };
  return entry.companyId ? runWithSquadiaCompany(entry.companyId, run, { singleCompany: false }) : run();
}

export function oauthResultPage(ok: boolean, title: string, message: string): string {
  const accent = ok ? "#059669" : "#dc2626";
  const safeTitle = title.replace(/[<>&]/g, "");
  const safeMessage = message.replace(/[<>&]/g, "");
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — SquadIA</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; background:#0f172a; color:#f8fafc; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; padding:24px; }
    .card { max-width:440px; width:100%; background:#111c33; border:1px solid rgba(148,163,184,.2); border-radius:16px; padding:32px; text-align:center; }
    h1 { font-size:20px; margin:0 0 8px; color:${accent}; }
    p { font-size:14px; color:#94a3b8; line-height:1.5; margin:0 0 20px; }
    a { display:inline-block; background:#4f46e5; color:#fff; text-decoration:none; padding:10px 18px; border-radius:10px; font-size:14px; font-weight:600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <a href="/squadia">Voltar ao SquadIA</a>
  </div>
  <script>setTimeout(function(){ try { window.close(); } catch (e) {} }, 4000);</script>
</body>
</html>`;
}

/** Clears pending OAuth states (used by tests). */
export function resetOAuthStates(): void {
  pendingStates.clear();
}
