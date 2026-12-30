import { rules, configure, ruleSchema } from "./monitor.js";
import { verifyActivation, fetchPerformance, prepareMedia, planSchema } from "./media-plan.js";
import type { Request, Response, Router } from "express";
import { SquadiaError, sendError } from "./errors.js";
import {
  createMetaCampaign,
  fetchGa4Summary,
  fetchMetaInsights,
  listGoogleAdsCampaigns,
  listMetaCampaigns,
  listWhatsAppTemplates,
  publishInstagramPost,
  sendWhatsApp,
  setMetaCampaignBudget,
  setMetaCampaignStatus,
} from "./providers.js";
import {
  campaignBudgetSchema,
  campaignStatusSchema,
  instagramPublishSchema,
  instagramScheduleSchema,
  metaCampaignSchema,
  parseBody,
  whatsappSendSchema,
} from "./schemas.js";
import { appendAudit, cancelSchedule, createSchedule, loadSchedules, recordError } from "./storage.js";
import { processDueSchedules } from "./scheduler.js";

export function registerMarketingRoutes(router: Router): void {
  // -------------------------------------------------------------------------
  // Meta Ads
  // -------------------------------------------------------------------------

  router.get("/meta/monitor", (_req: Request, res: Response) => {
    try {
      res.json(rules());
    } catch (e) {
      sendError(res, e);
    }
  });
  router.post("/meta/monitor", (req: Request, res: Response) => {
    try {
      res.json(configure(parseBody(ruleSchema, req.body)));
    } catch (e) {
      sendError(res, e);
    }
  });
  router.get("/meta/performance", async (req: Request, res: Response) => {
    try {
      res.json(await fetchPerformance(String(req.query.datePreset ?? "last_7d")));
    } catch (e) {
      sendError(res, e);
    }
  });
  router.post("/meta/prepare", async (req: Request, res: Response) => {
    try {
      res.status(201).json(await prepareMedia(parseBody(planSchema, req.body)));
    } catch (e) {
      sendError(res, e);
    }
  });

  router.get("/meta/campaigns", async (_req: Request, res: Response) => {
    try {
      res.json({ campaigns: await listMetaCampaigns() });
    } catch (err) {
      recordError("meta.campaigns", err);
      sendError(res, err);
    }
  });

  router.get("/meta/insights", async (req: Request, res: Response) => {
    try {
      const preset = String(req.query.datePreset ?? "last_7d");
      res.json(await fetchMetaInsights(preset));
    } catch (err) {
      recordError("meta.insights", err);
      sendError(res, err);
    }
  });

  router.post("/meta/campaigns", async (req: Request, res: Response) => {
    try {
      const input = parseBody(metaCampaignSchema, req.body);
      const created = await createMetaCampaign({
        name: input.name,
        objective: input.objective ?? "whatsapp",
        dailyBudgetBrl: input.dailyBudgetBrl,
      });
      appendAudit("meta.campaign.create", {
        id: created.id,
        name: created.name,
        objective: created.objective,
      });
      res.json(created);
    } catch (err) {
      recordError("meta.campaign.create", err);
      sendError(res, err);
    }
  });

  router.post("/meta/campaigns/:id/status", async (req: Request, res: Response) => {
    try {
      const { active, approvedCents } = parseBody(campaignStatusSchema, req.body);
      if (active) {
        if (!approvedCents) throw new SquadiaError(400, "Confirme o orçamento antes de ativar.");
        await verifyActivation(String(req.params.id), approvedCents);
      }
      const result = await setMetaCampaignStatus(String(req.params.id), active);
      appendAudit("meta.campaign.status", { id: String(req.params.id), status: result.status });
      res.json(result);
    } catch (err) {
      recordError("meta.campaign.status", err);
      sendError(res, err);
    }
  });

  router.post("/meta/campaigns/:id/budget", async (req: Request, res: Response) => {
    try {
      const { dailyBudgetBrl, approvedCents } = parseBody(campaignBudgetSchema, req.body);
      if (Math.round(dailyBudgetBrl * 100) !== approvedCents)
        throw new SquadiaError(409, "Confirme o novo valor.");
      const result = await setMetaCampaignBudget(String(req.params.id), dailyBudgetBrl);
      appendAudit("meta.campaign.budget", {
        id: String(req.params.id),
        dailyBudgetCents: result.dailyBudgetCents,
      });
      res.json(result);
    } catch (err) {
      recordError("meta.campaign.budget", err);
      sendError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Instagram
  // -------------------------------------------------------------------------

  router.post("/instagram/publish", async (req: Request, res: Response) => {
    try {
      const { imageUrl, caption } = parseBody(instagramPublishSchema, req.body);
      const result = await publishInstagramPost(imageUrl, caption ?? "");
      appendAudit("instagram.publish", { id: result.id });
      res.json(result);
    } catch (err) {
      recordError("instagram.publish", err);
      sendError(res, err);
    }
  });

  router.get("/instagram/schedules", (_req: Request, res: Response) => {
    res.json({ schedules: loadSchedules().slice().reverse() });
  });

  router.post("/instagram/schedules", (req: Request, res: Response) => {
    try {
      const input = parseBody(instagramScheduleSchema, req.body);
      const when = new Date(input.scheduledAt);
      if (Number.isNaN(when.getTime())) {
        throw new SquadiaError(400, "Data/hora do agendamento inválida.");
      }
      const post = createSchedule({
        imageUrl: input.imageUrl.trim(),
        caption: (input.caption ?? "").trim(),
        scheduledAt: when.toISOString(),
      });
      appendAudit("instagram.schedule.create", { id: post.id, scheduledAt: post.scheduledAt });
      res.status(201).json({ schedule: post });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.delete("/instagram/schedules/:id", (req: Request, res: Response) => {
    try {
      const post = cancelSchedule(String(req.params.id));
      if (!post) throw new SquadiaError(404, "Agendamento não encontrado ou já processado.");
      appendAudit("instagram.schedule.cancel", { id: post.id });
      res.json({ schedule: post });
    } catch (err) {
      sendError(res, err);
    }
  });

  router.post("/instagram/schedules/run-due", async (_req: Request, res: Response) => {
    try {
      const processed = await processDueSchedules();
      res.json({ processed });
    } catch (err) {
      sendError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // WhatsApp
  // -------------------------------------------------------------------------

  router.post("/whatsapp/send", async (req: Request, res: Response) => {
    try {
      const input = parseBody(whatsappSendSchema, req.body);
      const result = await sendWhatsApp(input);
      appendAudit("whatsapp.send", { to: result.to, provider: result.provider, messageId: result.messageId });
      res.json(result);
    } catch (err) {
      recordError("whatsapp.send", err);
      sendError(res, err);
    }
  });

  router.get("/whatsapp/templates", async (_req: Request, res: Response) => {
    try {
      res.json({ templates: await listWhatsAppTemplates() });
    } catch (err) {
      recordError("whatsapp.templates", err);
      sendError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Google Ads + GA4
  // -------------------------------------------------------------------------

  router.get("/google-ads/campaigns", async (_req: Request, res: Response) => {
    try {
      res.json({ campaigns: await listGoogleAdsCampaigns() });
    } catch (err) {
      recordError("google_ads.campaigns", err);
      sendError(res, err);
    }
  });

  router.get("/ga4/summary", async (_req: Request, res: Response) => {
    try {
      res.json(await fetchGa4Summary());
    } catch (err) {
      recordError("ga4.summary", err);
      sendError(res, err);
    }
  });
}
