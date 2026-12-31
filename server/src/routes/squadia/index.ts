import { Router, type NextFunction, type Request, type Response } from "express";
import type { Db } from "@paperclipai/db";
import { registerCoreRoutes } from "./routes-core.js";
import { registerMarketingRoutes } from "./routes-marketing.js";
import { registerAgencyRoutes } from "./routes-agency.js";
import { registerOAuthRoutes, timingSafeEquals } from "./routes-oauth.js";
import { registerStudioRoutes } from "./routes-studio.js";
import { registerLandingPublicRoutes, registerLandingSummaryRoutes } from "./landing-public.js";
import { startScheduler } from "./scheduler.js";
import { syncProcessEnvFromIntegrations } from "./storage.js";
import { squadiaCompanyContextMiddleware } from "./company-context.js";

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
  const cookieHeader = String(req.headers.cookie ?? "");
  const sessionMatch = /(?:^|;\s*)squadia_session=([^;]+)/.exec(cookieHeader);
  if (sessionMatch) {
    try { cookieToken = decodeURIComponent(sessionMatch[1]!); } catch { cookieToken = sessionMatch[1]!; }
  }
  if (req.path.includes("/creative/hyperframes/")) {
    const previewMatch = /(?:^|;\s*)squadia_hf_preview=([^;]+)/.exec(cookieHeader);
    if (previewMatch) {
      let previewToken = "";
      try { previewToken = decodeURIComponent(previewMatch[1]!); } catch { previewToken = previewMatch[1]!; }
      if (!cookieToken) cookieToken = previewToken;
    }
  }
  if (req.path.includes("/creative/landing/projects/")) {
    const landingPreviewMatch = /(?:^|;\s*)squadia_landing_preview=([^;]+)/.exec(cookieHeader);
    if (landingPreviewMatch) {
      let previewToken = "";
      try { previewToken = decodeURIComponent(landingPreviewMatch[1]!); } catch { previewToken = landingPreviewMatch[1]!; }
      if (!cookieToken) cookieToken = previewToken;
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
  // Legacy unscoped mode (tests/CLI without a database) keeps the old env sync.
  // Company-scoped requests never copy one company's credentials into process.env.
  if (!db) syncProcessEnvFromIntegrations();
  // Public locally-published landing pages + lead/event intake must bypass the session guard.
  registerLandingPublicRoutes(router, db);
  router.use(sessionTokenGuard);
  if (db) {
    router.use(squadiaCompanyContextMiddleware(db));
  }
  registerLandingSummaryRoutes(router);
  registerCoreRoutes(router, { allowLegacyWebhook: !db, db });
  registerAgencyRoutes(router);
  registerOAuthRoutes(router);
  registerMarketingRoutes(router);
  registerStudioRoutes(router, db);
  startScheduler(db);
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
