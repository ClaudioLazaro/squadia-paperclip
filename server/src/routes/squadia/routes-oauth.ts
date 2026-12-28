import crypto from "node:crypto";
import type { Request, Response, Router } from "express";
import { SquadiaError, sendError } from "./errors.js";
import {
  buildGoogleAuthUrl,
  buildMetaAuthUrl,
  handleGoogleCallback,
  handleMetaCallback,
  oauthResultPage,
} from "./oauth.js";
import { oauthGoogleStartSchema, parseBody } from "./schemas.js";
import { appendAudit, recordError } from "./storage.js";

function redirectBase(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

function sendOAuthPage(res: Response, status: number, ok: boolean, title: string, message: string): void {
  res.status(status).type("html").send(oauthResultPage(ok, title, message));
}

export function registerOAuthRoutes(router: Router): void {
  router.post("/oauth/google/start", (req: Request, res: Response) => {
    try {
      const { service } = parseBody(oauthGoogleStartSchema, req.body);
      const redirectUri = `${redirectBase(req)}/api/squadia/oauth/google/callback`;
      const result = buildGoogleAuthUrl(service, redirectUri);
      appendAudit("oauth.google.start", { service });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/oauth/meta/start", (req: Request, res: Response) => {
    try {
      const redirectUri = `${redirectBase(req)}/api/squadia/oauth/meta/callback`;
      const result = buildMetaAuthUrl(redirectUri);
      appendAudit("oauth.meta.start", {});
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/oauth/google/callback", async (req: Request, res: Response) => {
    try {
      const result = await handleGoogleCallback(req.query as Record<string, unknown>);
      sendOAuthPage(res, 200, true, result.title, result.message);
    } catch (err) {
      recordError("oauth.google.callback", err);
      const message = err instanceof SquadiaError ? err.message : "Falha ao concluir a autorização do Google.";
      sendOAuthPage(res, 400, false, "Não foi possível conectar o Google", message);
    }
  });

  router.get("/oauth/meta/callback", async (req: Request, res: Response) => {
    try {
      const result = await handleMetaCallback(req.query as Record<string, unknown>);
      sendOAuthPage(res, 200, true, result.title, result.message);
    } catch (err) {
      recordError("oauth.meta.callback", err);
      const message = err instanceof SquadiaError ? err.message : "Falha ao concluir a autorização da Meta.";
      sendOAuthPage(res, 400, false, "Não foi possível conectar a Meta", message);
    }
  });
}

export function timingSafeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
