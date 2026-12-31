import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { companies } from "@paperclipai/db";
import { assertCompanyAccess } from "../authz.js";
import {
  initializeCompanyContextDir,
  migrateLegacySquadiaData,
  resolveSquadiaBaseDataDir,
  runWithSquadiaCompany,
} from "./storage.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requestedCompanyId(req: Request): string | null {
  const candidates = [
    req.get("x-squadia-company-id"),
    typeof req.query.companyId === "string" ? req.query.companyId : null,
    req.body && typeof req.body === "object" && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>).companyId
      : null,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
  }
  return null;
}

/**
 * Resolves, authorizes and binds the company scope for SquadIA core routes.
 * The desktop session token authenticates the local operator; when Paperclip
 * also attaches an actor, its company permissions are enforced as well. A
 * missing header is accepted only when the instance has a single company.
 */
export function squadiaCompanyContextMiddleware(db: Db) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Public/self-authenticated endpoints resolve their own company scope.
      if (
        req.path === "/oauth/google/callback"
        || req.path === "/oauth/meta/callback"
        || req.path === "/webhooks/lead"
      ) {
        next();
        return;
      }
      const rows = await db.select({ id: companies.id }).from(companies);
      const companyIds = rows.map((row) => row.id);
      let companyId = requestedCompanyId(req);
      if (!companyId) {
        if (companyIds.length !== 1) {
          res.status(400).json({
            error: "Selecione a empresa (companyId) antes de acessar os dados da agência.",
          });
          return;
        }
        companyId = companyIds[0]!;
      } else if (!UUID_RE.test(companyId)) {
        res.status(400).json({ error: "companyId inválido." });
        return;
      }
      if (!companyIds.includes(companyId)) {
        const [exists] = await db
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.id, companyId))
          .limit(1);
        if (!exists) {
          res.status(404).json({ error: "Empresa não encontrada." });
          return;
        }
        companyIds.push(companyId);
      }
      if (req.actor && req.actor.type !== "none") {
        try {
          assertCompanyAccess(req, companyId);
        } catch {
          res.status(403).json({ error: "Sem acesso aos dados desta empresa." });
          return;
        }
      }
      const singleCompany = companyIds.length === 1;
      if (singleCompany) {
        migrateLegacySquadiaData({
          baseDataDir: resolveSquadiaBaseDataDir(),
          companyId,
        });
      }
      runWithSquadiaCompany(companyId, () => {
        initializeCompanyContextDir(companyId);
        next();
      }, { singleCompany });
    } catch (err) {
      next(err);
    }
  };
}
