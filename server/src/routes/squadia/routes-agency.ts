import type { Request, Response, Router } from "express";
import { z } from "zod";
import { SquadiaError, sendError } from "./errors.js";
import { parseBody } from "./schemas.js";
import { appendAudit } from "./storage.js";
import {
  AGENCY_APPROVAL_TYPES,
  addAgencyApprovalComment,
  compareAgencyApprovals,
  consumeAgencyApproval,
  createAgencyApproval,
  decideAgencyApproval,
  getAgencyApproval,
  invalidateApprovalsForResource,
  listAgencyApprovals,
  type AgencyApprovalType,
} from "./approvals.js";
import {
  AGENCY_OBJECTIVES,
  createAgencyProject,
  duplicateAgencyProject,
  getAgencyProjectRaw,
  listAgencyProjectsWithProgress,
  transitionAgencyProject,
  updateAgencyProject,
  appendProjectTimeline,
} from "./projects.js";
import {
  DELIVERABLE_TYPES,
  approveAgencyDeliverable,
  createAgencyDeliverable,
  getAgencyDeliverable,
  listAgencyDeliverables,
  pendingDeliverablesReport,
  requestDeliverableChanges,
  setAgencyDeliverableDependencies,
  submitAgencyDeliverable,
  updateAgencyDeliverable,
  validateAgencyDeliverable,
  type DeliverableType,
} from "./deliverables.js";
import {
  MEMORY_KINDS,
  createAgencyMemoryEntry,
  deleteAgencyMemoryEntry,
  getAgencyMemoryEntry,
  listAgencyMemory,
  restoreAgencyMemoryVersion,
  updateAgencyMemoryEntry,
  type MemoryKind,
} from "./memory.js";
import {
  EXPERIMENT_METRICS,
  completeAgencyExperiment,
  createAgencyExperiment,
  evaluateAgencyExperiment,
  getAgencyExperiment,
  listAgencyExperiments,
  startAgencyExperiment,
  stopAgencyExperiment,
  type ExperimentMetric,
} from "./experiments.js";
import {
  getAgencyOperation,
  listAgencyOperations,
  markAgencyOperationReconciled,
  operationPendingReport,
} from "./operations.js";
import { loadIntegrations } from "./storage.js";
import { metaFetchJson, requireMeta } from "./providers.js";
import { META_GRAPH_BASE } from "./types.js";

function actorOf(req: Request): string {
  const actor = (req as unknown as { actor?: { type?: string; userId?: string | null; agentId?: string | null; id?: string | null } }).actor;
  if (!actor) return "local_operator";
  if (actor.type === "agent") return `agent:${actor.agentId ?? actor.id ?? "unknown"}`;
  if (actor.type === "user") return `user:${actor.userId ?? actor.id ?? "unknown"}`;
  return "local_operator";
}

const idParam = (req: Request) => String(req.params.id ?? "");

const projectCreateSchema = z.object({
  name: z.string().min(2).max(200),
  objective: z.string().min(2).max(60),
  offer: z.string().max(2000).optional(),
  audience: z.string().max(2000).optional(),
  location: z.string().max(1000).optional(),
  promise: z.string().max(2000).optional(),
  investmentCents: z.number().int().min(500).max(100_000_000),
  days: z.number().int().min(1).max(365),
  startDate: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  issueId: z.string().max(120).nullable().optional(),
  issueIdentifier: z.string().max(80).nullable().optional(),
  campaignName: z.string().max(200).nullable().optional(),
  planSummary: z.string().max(4000).optional(),
  status: z.string().max(40).optional(),
});

const projectPatchSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  campaignName: z.string().max(200).nullable().optional(),
  campaignId: z.string().max(200).nullable().optional(),
  issueId: z.string().max(120).nullable().optional(),
  issueIdentifier: z.string().max(80).nullable().optional(),
  planSummary: z.string().max(4000).optional(),
  deadline: z.string().nullable().optional(),
  investmentCents: z.number().int().min(500).max(100_000_000).optional(),
  days: z.number().int().min(1).max(365).optional(),
});

const projectTransitionSchema = z.object({
  action: z.enum(["approve", "start", "pause", "resume", "review", "complete", "cancel", "reopen"]),
  note: z.string().max(2000).optional(),
});

const deliverableCreateSchema = z.object({
  projectId: z.string().max(120).nullable().optional(),
  title: z.string().min(2).max(200),
  type: z.enum(DELIVERABLE_TYPES),
  producerAgentKey: z.string().max(80).nullable().optional(),
  producerAgentId: z.string().max(120).nullable().optional(),
  brief: z.string().max(4000).optional(),
  content: z.object({
    summary: z.string().max(4000).optional(),
    body: z.string().max(100_000).optional(),
    artifactIds: z.array(z.string().max(200)).max(200).optional(),
    urls: z.array(z.string().max(2048)).max(100).optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  }).optional(),
  contract: z.record(z.string(), z.unknown()).optional(),
  dependsOn: z.array(z.string().max(120)).max(200).optional(),
  acceptanceCriteria: z.array(z.string().max(500)).max(50).optional(),
  validationEvidence: z.record(z.string(), z.unknown()).optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  costCents: z.number().int().min(0).optional(),
  maxCostCents: z.number().int().min(0).optional(),
});

const deliverablePatchSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  brief: z.string().max(4000).optional(),
  content: z.object({
    summary: z.string().max(4000).optional(),
    body: z.string().max(100_000).optional(),
    artifactIds: z.array(z.string().max(200)).max(200).optional(),
    urls: z.array(z.string().max(2048)).max(100).optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
  }).optional(),
  contract: z.record(z.string(), z.unknown()).optional(),
  acceptanceCriteria: z.array(z.string().max(500)).max(50).optional(),
  validationEvidence: z.record(z.string(), z.unknown()).optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  costCents: z.number().int().min(0).optional(),
  maxCostCents: z.number().int().min(0).optional(),
});

const approvalCreateSchema = z.object({
  type: z.enum(AGENCY_APPROVAL_TYPES),
  title: z.string().min(2).max(200),
  objective: z.string().max(2000).optional(),
  ownerAgentId: z.string().max(120).nullable().optional(),
  ownerAgentKey: z.string().max(80).nullable().optional(),
  resourceType: z.string().min(2).max(80),
  resourceId: z.string().min(1).max(240),
  impact: z.string().max(2000).optional(),
  costCents: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  currency: z.string().max(8).optional(),
  deadline: z.string().nullable().optional(),
  preview: z.record(z.string(), z.unknown()).optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  expiresAt: z.string().nullable().optional(),
});

const approvalDecideSchema = z.object({
  decision: z.enum(["approve", "reject", "request_changes", "cancel"]),
  note: z.string().max(2000).optional(),
});

const memoryCreateSchema = z.object({
  kind: z.enum(MEMORY_KINDS),
  title: z.string().min(2).max(200),
  content: z.string().min(2).max(20_000),
  source: z.string().max(500).optional(),
  tags: z.array(z.string().max(80)).max(30).optional(),
  artifactRefs: z.array(z.string().max(240)).max(50).optional(),
});

const memoryPatchSchema = z.object({
  kind: z.enum(MEMORY_KINDS).optional(),
  title: z.string().min(2).max(200).optional(),
  content: z.string().min(2).max(20_000).optional(),
  source: z.string().max(500).optional(),
  tags: z.array(z.string().max(80)).max(30).optional(),
  artifactRefs: z.array(z.string().max(240)).max(50).optional(),
  status: z.enum(["active", "archived"]).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

const experimentCreateSchema = z.object({
  name: z.string().min(2).max(200),
  hypothesis: z.string().min(8).max(2000),
  projectId: z.string().max(120).nullable().optional(),
  page: z.string().max(240).nullable().optional(),
  primaryMetric: z.enum(EXPERIMENT_METRICS as [ExperimentMetric, ...ExperimentMetric[]]).optional(),
  variants: z.array(z.object({
    key: z.string().max(80).optional(),
    label: z.string().min(1).max(120),
    isControl: z.boolean().optional(),
    weightPercent: z.number().min(0).max(100),
  })).min(2).max(8),
  minimumSamplePerVariant: z.number().int().min(2).max(100_000).optional(),
  minimumDays: z.number().int().min(1).max(365).optional(),
  maximumDays: z.number().int().min(1).max(365).optional(),
  confidenceThreshold: z.number().min(0.8).max(0.9999).optional(),
  minimumRelativeLift: z.number().min(0).max(10).optional(),
});

const operationReconcileSchema = z.object({
  state: z.enum(["confirmed", "failed"]).optional(),
  response: z.unknown().optional(),
  error: z.string().max(1000).optional(),
});

export function registerAgencyRoutes(router: Router): void {
  // -----------------------------------------------------------------------
  // Overview (home / diagnostics)
  // -----------------------------------------------------------------------
  router.get("/agency/overview", (_req: Request, res: Response) => {
    try {
      const projects = listAgencyProjectsWithProgress();
      const approvals = listAgencyApprovals();
      const deliverables = pendingDeliverablesReport();
      const operations = operationPendingReport();
      res.json({
        generatedAt: new Date().toISOString(),
        projects: {
          total: projects.length,
          active: projects.filter((project) => project.status === "active").length,
          awaitingApproval: projects.filter((project) => project.status === "awaiting_approval").length,
          paused: projects.filter((project) => project.status === "paused").length,
          inReview: projects.filter((project) => project.status === "in_review").length,
          recent: projects.slice(0, 5).map((project) => ({
            id: project.id,
            name: project.name,
            objective: project.objective,
            status: project.status,
            progress: project.progress,
            nextAction: project.nextAction,
            updatedAt: project.updatedAt,
          })),
        },
        approvals: {
          pending: approvals.filter((approval) => approval.status === "pending").length,
          changesRequested: approvals.filter((approval) => approval.status === "changes_requested").length,
          approved: approvals.filter((approval) => approval.status === "approved").length,
          recentPending: approvals.filter((approval) => approval.status === "pending" || approval.status === "changes_requested").slice(0, 5),
        },
        deliverables: {
          pending: deliverables.total,
          blocked: deliverables.pending.filter((item) => item.status === "blocked").length,
          failed: deliverables.pending.filter((item) => item.status === "changes_requested" || item.status === "rejected").length,
          items: deliverables.pending.slice(0, 5),
        },
        operations: {
          requested: operations.pending.length,
          unknown: operations.unknown.length,
          failed: operations.failed.length,
        },
        memory: { total: listAgencyMemory().length },
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Projects
  // -----------------------------------------------------------------------
  router.get("/agency/projects", (_req: Request, res: Response) => {
    try {
      res.json({ projects: listAgencyProjectsWithProgress(), objectives: AGENCY_OBJECTIVES });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/projects", (req: Request, res: Response) => {
    try {
      const input = parseBody(projectCreateSchema, req.body);
      const project = createAgencyProject({
        ...input,
        objective: input.objective as (typeof AGENCY_OBJECTIVES)[number]["key"],
        status: input.status as undefined,
        actor: actorOf(req),
      });
      appendAudit("agency.project.create", { id: project.id, objective: project.objective });
      res.status(201).json({ project });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/projects/:id", (req: Request, res: Response) => {
    try {
      const project = listAgencyProjectsWithProgress().find((entry) => entry.id === idParam(req));
      if (!project) throw new SquadiaError(404, "Projeto não encontrado.");
      res.json({
        project,
        deliverables: listAgencyDeliverables({ projectId: project.id }),
        approvals: listAgencyApprovals({ resourceType: "project", resourceId: project.id }),
        experiments: listAgencyExperiments().filter((experiment) => experiment.projectId === project.id),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/agency/projects/:id", (req: Request, res: Response) => {
    try {
      const project = updateAgencyProject(idParam(req), parseBody(projectPatchSchema, req.body), actorOf(req));
      res.json({ project });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/projects/:id/transition", (req: Request, res: Response) => {
    try {
      const input = parseBody(projectTransitionSchema, req.body);
      const project = transitionAgencyProject(idParam(req), input.action, input.note, actorOf(req));
      appendAudit("agency.project.transition", { id: project.id, action: input.action, status: project.status });
      res.json({ project });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/projects/:id/duplicate", (req: Request, res: Response) => {
    try {
      const project = duplicateAgencyProject(idParam(req), actorOf(req));
      appendAudit("agency.project.duplicate", { id: project.id, sourceId: idParam(req) });
      res.status(201).json({ project });
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Deliverables (typed contracts + QA)
  // -----------------------------------------------------------------------
  router.get("/agency/deliverables", (req: Request, res: Response) => {
    try {
      res.json({
        deliverables: listAgencyDeliverables({
          projectId: typeof req.query.projectId === "string" ? req.query.projectId : null,
          type: typeof req.query.type === "string" ? req.query.type : null,
          status: typeof req.query.status === "string" ? req.query.status : null,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/deliverables/pending-report", (req: Request, res: Response) => {
    try {
      res.json(pendingDeliverablesReport(typeof req.query.projectId === "string" ? req.query.projectId : null));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/deliverables", (req: Request, res: Response) => {
    try {
      const input = parseBody(deliverableCreateSchema, req.body);
      const deliverable = createAgencyDeliverable({ ...input, type: input.type as DeliverableType, actor: actorOf(req) });
      if (deliverable.projectId && getAgencyProjectRaw(deliverable.projectId)) {
        appendProjectTimeline(deliverable.projectId, "deliverable_created", `Entregável criado: ${deliverable.title}`, `${deliverable.type} v${deliverable.version}`, actorOf(req));
      }
      appendAudit("agency.deliverable.create", { id: deliverable.id, type: deliverable.type });
      res.status(201).json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/deliverables/:id", (req: Request, res: Response) => {
    try {
      const deliverable = getAgencyDeliverable(idParam(req));
      if (!deliverable) throw new SquadiaError(404, "Entregável não encontrado.");
      res.json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/agency/deliverables/:id", (req: Request, res: Response) => {
    try {
      const deliverable = updateAgencyDeliverable(idParam(req), { ...parseBody(deliverablePatchSchema, req.body), actor: actorOf(req) });
      res.json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.put("/agency/deliverables/:id/dependencies", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({
        blockedByDeliverableIds: z.array(z.string().max(120)).max(200).optional(),
        addDeliverableIds: z.array(z.string().max(120)).max(200).optional(),
        removeDeliverableIds: z.array(z.string().max(120)).max(200).optional(),
      }), req.body);
      const deliverable = setAgencyDeliverableDependencies(idParam(req), input, actorOf(req));
      res.json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/deliverables/:id/validate", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ notes: z.string().max(2000).optional() }), req.body);
      const deliverable = validateAgencyDeliverable(idParam(req), input.notes, actorOf(req));
      if (deliverable.projectId && getAgencyProjectRaw(deliverable.projectId)) {
        appendProjectTimeline(
          deliverable.projectId,
          "deliverable_validated",
          `QA ${deliverable.validation.status === "passed" ? "aprovou" : "reprovou"}: ${deliverable.title}`,
          deliverable.qa.lastFailureReason ?? undefined,
          actorOf(req),
        );
      }
      appendAudit("agency.deliverable.validate", { id: deliverable.id, status: deliverable.validation.status, attempts: deliverable.qa.attempts });
      res.json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/deliverables/:id/submit", (req: Request, res: Response) => {
    try {
      const deliverable = submitAgencyDeliverable(idParam(req), actorOf(req));
      if (deliverable.projectId && getAgencyProjectRaw(deliverable.projectId)) {
        appendProjectTimeline(deliverable.projectId, "deliverable_submitted", `Entregável em revisão: ${deliverable.title}`, undefined, actorOf(req));
      }
      res.json({ deliverable });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/deliverables/:id/approve", (req: Request, res: Response) => {
    try {
      const deliverable = approveAgencyDeliverable(idParam(req), actorOf(req));
      if (deliverable.projectId && getAgencyProjectRaw(deliverable.projectId)) {
        appendProjectTimeline(deliverable.projectId, "deliverable_approved", `Entregável aprovado: ${deliverable.title}`, `v${deliverable.version}`, actorOf(req));
      }
      appendAudit("agency.deliverable.approve", { id: deliverable.id });
      res.json({ deliverable, unblocked: listAgencyDeliverables({ projectId: deliverable.projectId }).filter((row) => row.status === "in_production") });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/deliverables/:id/request-changes", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ reason: z.string().min(2).max(2000) }), req.body);
      const result = requestDeliverableChanges(idParam(req), input.reason, actorOf(req));
      appendAudit("agency.deliverable.changes_requested", { id: idParam(req), impacted: result.impactedDependents.length });
      for (const impactedId of result.impactedDependents) {
        const impacted = getAgencyDeliverable(impactedId);
        if (impacted?.projectId && getAgencyProjectRaw(impacted.projectId)) {
          appendProjectTimeline(impacted.projectId, "deliverable_blocked", `Dependência alterada: ${impacted.title}`, `Motivo: ${input.reason}`, actorOf(req));
        }
      }
      res.json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Approvals
  // -----------------------------------------------------------------------
  router.get("/agency/approvals", (req: Request, res: Response) => {
    try {
      res.json({
        approvals: listAgencyApprovals({
          status: typeof req.query.status === "string" ? req.query.status : null,
          type: typeof req.query.type === "string" ? req.query.type : null,
          resourceType: typeof req.query.resourceType === "string" ? req.query.resourceType : null,
          resourceId: typeof req.query.resourceId === "string" ? req.query.resourceId : null,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/approvals/compare", (req: Request, res: Response) => {
    try {
      const left = String(req.query.left ?? "");
      const right = String(req.query.right ?? "");
      if (!left || !right) throw new SquadiaError(400, "Informe as duas aprovações para comparar.");
      res.json(compareAgencyApprovals(left, right));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/approvals", (req: Request, res: Response) => {
    try {
      const input = parseBody(approvalCreateSchema, req.body);
      const approval = createAgencyApproval({ ...input, type: input.type as AgencyApprovalType, requestedBy: actorOf(req) });
      appendAudit("agency.approval.create", { id: approval.id, type: approval.type, resourceId: approval.resourceId, version: approval.version });
      res.status(201).json({ approval });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/approvals/:id", (req: Request, res: Response) => {
    try {
      const approval = getAgencyApproval(idParam(req));
      if (!approval) throw new SquadiaError(404, "Aprovação não encontrada.");
      res.json({ approval });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/approvals/:id/decide", (req: Request, res: Response) => {
    try {
      const input = parseBody(approvalDecideSchema, req.body);
      let approval = decideAgencyApproval(idParam(req), input.decision, actorOf(req), input.note);
      if (approval.status === "expired") throw new SquadiaError(409, "Aprovação expirada. Solicite uma nova.");
      if (input.decision === "approve" && approval.resourceType === "project" && getAgencyProjectRaw(approval.resourceId)) {
        try {
          const project = transitionAgencyProject(approval.resourceId, "approve", `Aprovação ${approval.id} (v${approval.version})`, actorOf(req));
          appendAudit("agency.project.approved", { id: project.id, approvalId: approval.id });
        } catch (transitionError) {
          // The approval decision remains recorded; surface non-fatal project
          // transition conflicts in the response rather than losing the decision.
          appendAudit("agency.approval.project_transition_failed", { approvalId: approval.id, message: transitionError instanceof Error ? transitionError.message : String(transitionError) });
        }
      }
      appendAudit("agency.approval.decide", { id: approval.id, decision: input.decision, status: approval.status });
      res.json({ approval });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/approvals/:id/invalidate", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ reason: z.string().min(2).max(500).optional() }), req.body);
      const approval = getAgencyApproval(idParam(req));
      if (!approval) throw new SquadiaError(404, "Aprovação não encontrada.");
      const count = invalidateApprovalsForResource(approval.resourceType, approval.resourceId, input.reason ?? "Invalidada manualmente.");
      res.json({ approval: getAgencyApproval(approval.id), invalidated: count });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/approvals/:id/comments", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ body: z.string().min(1).max(4000) }), req.body);
      const approval = addAgencyApprovalComment(idParam(req), actorOf(req), input.body);
      res.status(201).json({ approval });
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Memory
  // -----------------------------------------------------------------------
  router.get("/agency/memory", (req: Request, res: Response) => {
    try {
      res.json({
        entries: listAgencyMemory({
          kind: typeof req.query.kind === "string" ? req.query.kind : null,
          q: typeof req.query.q === "string" ? req.query.q : null,
          includeArchived: req.query.includeArchived === "true",
        }),
        kinds: MEMORY_KINDS,
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/memory", (req: Request, res: Response) => {
    try {
      const input = parseBody(memoryCreateSchema, req.body);
      const entry = createAgencyMemoryEntry({ ...input, kind: input.kind as MemoryKind, actor: actorOf(req) });
      appendAudit("agency.memory.create", { id: entry.id, kind: entry.kind, version: entry.version });
      res.status(201).json({ entry });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/memory/:id", (req: Request, res: Response) => {
    try {
      const entry = getAgencyMemoryEntry(idParam(req));
      if (!entry) throw new SquadiaError(404, "Memória não encontrada.");
      res.json({ entry });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/agency/memory/:id", (req: Request, res: Response) => {
    try {
      const input = parseBody(memoryPatchSchema, req.body);
      const entry = updateAgencyMemoryEntry(idParam(req), {
        ...input,
        kind: input.kind as MemoryKind | undefined,
        actor: actorOf(req),
      });
      appendAudit("agency.memory.update", { id: entry.id, version: entry.version });
      res.json({ entry });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/memory/:id/restore", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ version: z.number().int().min(1) }), req.body);
      const entry = restoreAgencyMemoryVersion(idParam(req), input.version, actorOf(req));
      res.json({ entry });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete("/agency/memory/:id", (req: Request, res: Response) => {
    try {
      const existing = getAgencyMemoryEntry(idParam(req));
      if (!existing) throw new SquadiaError(404, "Memória não encontrada.");
      deleteAgencyMemoryEntry(existing.id);
      appendAudit("agency.memory.delete", { id: existing.id, title: existing.title });
      res.json({ ok: true, id: existing.id });
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Experiments
  // -----------------------------------------------------------------------
  router.get("/agency/experiments", (_req: Request, res: Response) => {
    try {
      res.json({ experiments: listAgencyExperiments(), metrics: EXPERIMENT_METRICS });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/experiments", (req: Request, res: Response) => {
    try {
      const input = parseBody(experimentCreateSchema, req.body);
      const experiment = createAgencyExperiment({
        ...input,
        primaryMetric: input.primaryMetric as ExperimentMetric | undefined,
        variants: input.variants.map((variant) => ({
          key: variant.key ?? variant.label,
          label: variant.label,
          isControl: variant.isControl ?? false,
          weightPercent: variant.weightPercent,
        })),
      });
      appendAudit("agency.experiment.create", { id: experiment.id, metric: experiment.primaryMetric });
      res.status(201).json({ experiment });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/experiments/:id", (req: Request, res: Response) => {
    try {
      const experiment = getAgencyExperiment(idParam(req));
      if (!experiment) throw new SquadiaError(404, "Experimento não encontrado.");
      res.json({ experiment });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/experiments/:id/start", (req: Request, res: Response) => {
    try {
      const experiment = startAgencyExperiment(idParam(req));
      appendAudit("agency.experiment.start", { id: experiment.id });
      res.json({ experiment });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/experiments/:id/stop", (req: Request, res: Response) => {
    try {
      const input = parseBody(z.object({ reason: z.string().max(500).optional() }), req.body);
      const experiment = stopAgencyExperiment(idParam(req), input.reason);
      appendAudit("agency.experiment.stop", { id: experiment.id, reason: input.reason });
      res.json({ experiment });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/experiments/:id/evaluate", (req: Request, res: Response) => {
    try {
      res.json({ evaluation: evaluateAgencyExperiment(idParam(req)) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/experiments/:id/complete", (req: Request, res: Response) => {
    try {
      const result = completeAgencyExperiment(idParam(req), actorOf(req));
      appendAudit("agency.experiment.complete", { id: result.experiment.id, decision: result.evaluation.decision, winner: result.evaluation.winnerKey });
      res.json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // Operations ledger
  // -----------------------------------------------------------------------
  router.get("/agency/operations", (req: Request, res: Response) => {
    try {
      res.json({
        operations: listAgencyOperations({
          state: typeof req.query.state === "string" ? req.query.state : null,
          action: typeof req.query.action === "string" ? req.query.action : null,
          provider: typeof req.query.provider === "string" ? req.query.provider : null,
        }),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get("/agency/operations/pending-report", (req: Request, res: Response) => {
    try {
      res.json(operationPendingReport(typeof req.query.projectId === "string" ? req.query.projectId : null));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/agency/operations/:id/reconcile", async (req: Request, res: Response) => {
    try {
      const operation = getAgencyOperation(idParam(req));
      if (!operation) throw new SquadiaError(404, "Operação não encontrada.");
      const input = parseBody(operationReconcileSchema, req.body);
      let outcome: { state: "confirmed" | "failed"; response?: unknown; error?: string };
      if (input.state) {
        outcome = { state: input.state, response: input.response, error: input.error };
      } else if (operation.provider === "meta" && operation.resourceType === "meta_campaign" && operation.resourceId) {
        const cfg = loadIntegrations();
        requireMeta(cfg);
        const campaign = await metaFetchJson<Record<string, unknown>>(
          `${META_GRAPH_BASE}/${encodeURIComponent(operation.resourceId)}?fields=status,daily_budget,lifetime_budget`,
          {},
          cfg,
        );
        const expectedStatus = typeof operation.requestSummary.expectedStatus === "string" ? operation.requestSummary.expectedStatus : null;
        const expectedBudgetCents = typeof operation.requestSummary.expectedBudgetCents === "number" ? operation.requestSummary.expectedBudgetCents : null;
        const observedBudget = Number(campaign.daily_budget ?? campaign.lifetime_budget ?? 0);
        const statusMatches = !expectedStatus || String(campaign.status) === expectedStatus;
        const budgetMatches = expectedBudgetCents === null || observedBudget === expectedBudgetCents;
        outcome = statusMatches && budgetMatches
          ? { state: "confirmed", response: { reconciledFrom: "meta", status: campaign.status, dailyBudget: observedBudget } }
          : { state: "failed", error: "Estado na Meta diferente do solicitado durante a reconciliação." };
      } else {
        throw new SquadiaError(409, "Reconciliação automática indisponível para este provedor; informe o resultado confirmado.");
      }
      const reconciled = markAgencyOperationReconciled(operation.id, outcome);
      appendAudit("agency.operation.reconcile", { id: reconciled.id, state: reconciled.state });
      res.json({ operation: reconciled });
    } catch (error) {
      sendError(res, error);
    }
  });

  // -----------------------------------------------------------------------
  // System capabilities / local observability metadata
  // -----------------------------------------------------------------------
  router.get("/system/capabilities", (_req: Request, res: Response) => {
    res.json({
      mode: "local_first",
      telemetry: { external: false, consentRequired: true },
      appOpenRequired: [
        "scheduler_instagram",
        "monitor_meta",
        "landing_public_routes",
        "lead_webhook",
        "oauth_callbacks",
        "provider_api_calls",
        "reconciliation_worker",
      ],
      optionalForwarding: ["landing_form_webhook", "landing_crm_webhook", "landing_analytics_webhook", "lead_webhook"],
      guarantees: {
        companyScope: true,
        externalOperationsRequireApproval: true,
        unknownOperationNeverReportedAsComplete: true,
        durableRuns: "paperclip_native",
      },
    });
  });
}
