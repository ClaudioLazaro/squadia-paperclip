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
import { consumeAgencyApproval, invalidateApprovalsForResource } from "./approvals.js";
import { runIdempotentOperation } from "./operations.js";
import { appendProjectTimeline, getAgencyProjectRaw, updateAgencyProject } from "./projects.js";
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
      const touchModel = req.query.touchModel === "first" ? "first" : "last";
      const rawWindow = req.query.attributionWindowDays !== undefined ? Number(req.query.attributionWindowDays) : undefined;
      if (rawWindow !== undefined && (!Number.isInteger(rawWindow) || rawWindow < 1 || rawWindow > 180)) {
        throw new SquadiaError(400, "Janela de atribuição deve ser um inteiro entre 1 e 180 dias.");
      }
      res.json(await fetchPerformance(String(req.query.datePreset ?? "last_7d"), {
        touchModel,
        attributionWindowDays: rawWindow,
      }));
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
      const executed = await runIdempotentOperation({
        idempotencyKey: input.idempotencyKey,
        action: "meta.campaign.create",
        provider: "meta",
        resourceType: "meta_campaign",
        requestSummary: {
          name: input.name,
          objective: input.objective ?? "whatsapp",
          dailyBudgetBrl: input.dailyBudgetBrl ?? null,
          projectId: input.projectId ?? null,
        },
        execute: async () => {
          const created = await createMetaCampaign({
            name: input.name,
            objective: input.objective ?? "whatsapp",
            dailyBudgetBrl: input.dailyBudgetBrl,
          });
          return { result: created, resourceId: created.id, response: created };
        },
      });
      const created = executed.result as { id: string; name: string; objective: string; status: string };
      if (input.projectId && getAgencyProjectRaw(input.projectId)) {
        updateAgencyProject(input.projectId, { campaignId: created.id, campaignName: created.name }, "local_operator");
        appendProjectTimeline(input.projectId, "campaign_created", `Campanha criada pausada: ${created.name}`, `ID Meta: ${created.id}`, "local_operator");
      }
      appendAudit("meta.campaign.create", {
        id: created.id,
        name: created.name,
        objective: created.objective,
        replayed: executed.replayed,
      });
      res.json(created);
    } catch (err) {
      recordError("meta.campaign.create", err);
      sendError(res, err);
    }
  });

  router.post("/meta/campaigns/:id/status", async (req: Request, res: Response) => {
    try {
      const campaignId = String(req.params.id);
      const { active, approvedCents, approvalId, idempotencyKey } = parseBody(campaignStatusSchema, req.body);
      if (active) {
        if (!approvedCents) throw new SquadiaError(400, "Confirme o orçamento antes de ativar.");
        await verifyActivation(campaignId, approvedCents);
      }
      const result = await runIdempotentOperation({
        idempotencyKey,
        action: active ? "meta.campaign.activate" : "meta.campaign.pause",
        provider: "meta",
        resourceType: "meta_campaign",
        resourceId: campaignId,
        requestSummary: { campaignId, active, approvedCents: approvedCents ?? null, expectedStatus: active ? "ACTIVE" : "PAUSED" },
        execute: async () => {
          if (active) {
            consumeAgencyApproval({
              id: approvalId,
              type: "campaign_activation",
              resourceType: "meta_campaign",
              resourceId: campaignId,
              conditions: { mode: "activate", campaignId, active: true, approvedCents },
            });
          }
          const changed = await setMetaCampaignStatus(campaignId, active);
          return { result: changed, resourceId: campaignId, response: changed };
        },
      });
      invalidateApprovalsForResource(
        "meta_campaign",
        campaignId,
        active ? "Campanha ativada; mudanças posteriores exigem nova aprovação." : "Campanha pausada; aprovações anteriores invalidadas.",
        { types: ["campaign_activation", "spend_change"] },
      );
      appendAudit("meta.campaign.status", { id: campaignId, status: (result.result as { status: string }).status, replayed: result.replayed });
      res.json(result.result);
    } catch (err) {
      recordError("meta.campaign.status", err);
      sendError(res, err);
    }
  });

  router.post("/meta/campaigns/:id/budget", async (req: Request, res: Response) => {
    try {
      const campaignId = String(req.params.id);
      const { dailyBudgetBrl, approvedCents, approvalId, idempotencyKey } = parseBody(campaignBudgetSchema, req.body);
      if (Math.round(dailyBudgetBrl * 100) !== approvedCents)
        throw new SquadiaError(409, "Confirme o novo valor.");
      const executed = await runIdempotentOperation({
        idempotencyKey,
        action: "meta.campaign.budget",
        provider: "meta",
        resourceType: "meta_campaign",
        resourceId: campaignId,
        requestSummary: { campaignId, dailyBudgetBrl, approvedCents, expectedBudgetCents: approvedCents },
        execute: async () => {
          consumeAgencyApproval({
            id: approvalId,
            type: "spend_change",
            resourceType: "meta_campaign",
            resourceId: campaignId,
            conditions: { mode: "budget", campaignId, approvedCents, dailyBudgetBrl },
          });
          const changed = await setMetaCampaignBudget(campaignId, dailyBudgetBrl);
          return { result: changed, resourceId: campaignId, response: changed };
        },
      });
      invalidateApprovalsForResource(
        "meta_campaign",
        campaignId,
        "Orçamento alterado; aprovações anteriores invalidadas.",
        { types: ["campaign_activation", "spend_change", "budget"] },
      );
      const result = executed.result as { ok: true; dailyBudgetCents: number };
      appendAudit("meta.campaign.budget", {
        id: campaignId,
        dailyBudgetCents: result.dailyBudgetCents,
        replayed: executed.replayed,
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
      const { imageUrl, caption, approvalId, idempotencyKey } = parseBody(instagramPublishSchema, req.body);
      const normalizedImage = imageUrl.trim();
      const normalizedCaption = (caption ?? "").trim();
      const executed = await runIdempotentOperation({
        idempotencyKey,
        action: "instagram.publish",
        provider: "instagram",
        resourceType: "instagram_post",
        requestSummary: { imageUrl: normalizedImage, captionLength: normalizedCaption.length },
        execute: async () => {
          consumeAgencyApproval({
            id: approvalId,
            type: "publication",
            resourceType: "instagram_post",
            resourceId: "feed",
            conditions: { mode: "publish", imageUrl: normalizedImage, caption: normalizedCaption },
          });
          const result = await publishInstagramPost(normalizedImage, normalizedCaption);
          return { result, resourceId: result.id, response: result };
        },
      });
      appendAudit("instagram.publish", { id: (executed.result as { id: string }).id, replayed: executed.replayed });
      res.json(executed.result);
    } catch (err) {
      recordError("instagram.publish", err);
      sendError(res, err);
    }
  });

  router.get("/instagram/schedules", (_req: Request, res: Response) => {
    res.json({ schedules: loadSchedules().slice().reverse() });
  });

  router.post("/instagram/schedules", async (req: Request, res: Response) => {
    try {
      const input = parseBody(instagramScheduleSchema, req.body);
      const when = new Date(input.scheduledAt);
      if (Number.isNaN(when.getTime())) {
        throw new SquadiaError(400, "Data/hora do agendamento inválida.");
      }
      const normalizedImage = input.imageUrl.trim();
      const normalizedCaption = (input.caption ?? "").trim();
      const scheduledAt = when.toISOString();
      const executed = await runIdempotentOperation({
        idempotencyKey: input.idempotencyKey,
        action: "instagram.schedule.create",
        provider: "instagram",
        resourceType: "instagram_schedule",
        requestSummary: { imageUrl: normalizedImage, captionLength: normalizedCaption.length, scheduledAt },
        execute: async () => {
          consumeAgencyApproval({
            id: input.approvalId,
            type: "publication",
            resourceType: "instagram_schedule",
            resourceId: "schedule",
            conditions: { mode: "schedule", imageUrl: normalizedImage, caption: normalizedCaption, scheduledAt },
          });
          const post = createSchedule({
            imageUrl: normalizedImage,
            caption: normalizedCaption,
            scheduledAt,
            approvalId: input.approvalId ?? null,
          });
          return { result: post, resourceId: post.id, response: { schedule: post } };
        },
      });
      const post = executed.result as ReturnType<typeof createSchedule>;
      appendAudit("instagram.schedule.create", { id: post.id, scheduledAt: post.scheduledAt, replayed: executed.replayed });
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
      const normalized = {
        to: input.to.trim(),
        message: (input.message ?? "").trim(),
        templateName: input.templateName ?? null,
        languageCode: input.languageCode ?? "",
      };
      const executed = await runIdempotentOperation({
        idempotencyKey: input.idempotencyKey,
        action: "whatsapp.send",
        provider: "whatsapp",
        resourceType: "whatsapp_message",
        requestSummary: { to: normalized.to, templateName: normalized.templateName, messageLength: normalized.message.length },
        execute: async () => {
          consumeAgencyApproval({
            id: input.approvalId,
            type: "publication",
            resourceType: "whatsapp_message",
            resourceId: "send",
            conditions: { mode: "send", ...normalized },
          });
          const result = await sendWhatsApp({
            to: normalized.to,
            message: normalized.message,
            templateName: normalized.templateName ?? undefined,
            languageCode: normalized.languageCode || undefined,
          });
          return { result, resourceId: result.messageId ?? null, response: result };
        },
      });
      const result = executed.result as Awaited<ReturnType<typeof sendWhatsApp>>;
      appendAudit("whatsapp.send", { to: result.to, provider: result.provider, messageId: result.messageId, replayed: executed.replayed });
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
