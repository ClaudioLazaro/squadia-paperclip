import { Router, type NextFunction, type Request, type Response } from "express";
import type { Db } from "@paperclipai/db";
import { registerCoreRoutes } from "./routes-core.js";
import { registerMarketingRoutes } from "./routes-marketing.js";
import { registerOAuthRoutes, timingSafeEquals } from "./routes-oauth.js";
import { registerStudioRoutes } from "./routes-studio.js";
import { startScheduler } from "./scheduler.js";
import { syncProcessEnvFromIntegrations } from "./storage.js";

/** Routes that are authenticated by their own mechanism (OAuth state / webhook key). */
const PUBLIC_PATHS = new Set([
  "/webhooks/lead",
  "/oauth/google/callback",
  "/oauth/meta/callback",
]);

function sessionTokenGuard(req: Request, res: Response, next: NextFunction): void {
  const expected = (process.env.SQUADIA_SESSION_TOKEN ?? "").trim();
  if (!expected) {
    next();
    return;
  }
  if (PUBLIC_PATHS.has(req.path)) {
    next();
    return;
  }
  let cookieToken = "";
  if (req.path.includes("/creative/hyperframes/")) {
    const cookieHeader = String(req.headers.cookie ?? "");
    const match = /(?:^|;\s*)squadia_hf_preview=([^;]+)/.exec(cookieHeader);
    if (match) {
      try { cookieToken = decodeURIComponent(match[1]!); } catch { cookieToken = match[1]!; }
    }
  }
  const provided = String(req.get("x-squadia-token") ?? req.query.token ?? cookieToken ?? "").trim();
  if (!provided || !timingSafeEquals(provided, expected)) {
    res.status(401).json({ error: "Sessão SquadIA inválida ou expirada." });
    return;
  }
  next();
}

export function squadiaRoutes(db?: Db) {
  const router = Router();
  // Make stored integration credentials available to agent child processes
  // (in memory only — no plaintext .env is written by default).
  syncProcessEnvFromIntegrations();
  router.use(sessionTokenGuard);
  registerCoreRoutes(router);
  registerOAuthRoutes(router);
  registerMarketingRoutes(router);
  registerStudioRoutes(router, db);
  startScheduler();
  return router;
}

export type {
  BusinessContextForm,
  IntegrationsConfig,
  Ga4Config,
  GoogleAdsConfig,
  MetaConfig,
  OAuthConfig,
  WhatsAppConfig,
} from "./types.js";
