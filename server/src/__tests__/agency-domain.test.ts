import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPaperclipEnv } from "@paperclipai/adapter-utils/server-utils";
import { runWithSquadiaCompany } from "../routes/squadia/storage.js";
import {
  addAgencyApprovalComment,
  compareAgencyApprovals,
  consumeAgencyApproval,
  createAgencyApproval,
  decideAgencyApproval,
  getAgencyApproval,
  invalidateApprovalsForResource,
  listAgencyApprovals,
} from "../routes/squadia/approvals.js";
import {
  approveAgencyDeliverable,
  createAgencyDeliverable,
  getAgencyDeliverable,
  pendingDeliverablesReport,
  requestDeliverableChanges,
  setAgencyDeliverableDependencies,
  submitAgencyDeliverable,
  updateAgencyDeliverable,
  validateAgencyDeliverable,
} from "../routes/squadia/deliverables.js";
import {
  createAgencyProject,
  duplicateAgencyProject,
  listAgencyProjectsWithProgress,
  transitionAgencyProject,
  updateAgencyProject,
} from "../routes/squadia/projects.js";
import {
  createAgencyMemoryEntry,
  deleteAgencyMemoryEntry,
  listAgencyMemory,
  restoreAgencyMemoryVersion,
  updateAgencyMemoryEntry,
} from "../routes/squadia/memory.js";
import {
  completeAgencyExperiment,
  createAgencyExperiment,
  evaluateAgencyExperiment,
  startAgencyExperiment,
  stopAgencyExperiment,
} from "../routes/squadia/experiments.js";
import {
  getAgencyOperation,
  listAgencyOperations,
  markAgencyOperationReconciled,
  runIdempotentOperation,
} from "../routes/squadia/operations.js";
import { createLead, loadLeads, updateLeadStatus } from "../routes/squadia/storage.js";
import { performance, type MediaRow } from "../routes/squadia/performance.js";

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const mediaRow: MediaRow = {
  campaign_id: "11",
  campaign_name: "Campanha",
  objective: "OUTCOME_SALES",
  ad_id: "44",
  ad_name: "Anúncio",
  date_start: "2026-12-01",
  date_stop: "2026-12-31",
  spend: "100",
  clicks: "50",
  impressions: "1000",
};

function baseProject(overrides: Partial<Parameters<typeof createAgencyProject>[0]> = {}) {
  return createAgencyProject({
    name: "Pizzaria do Bairro",
    objective: "sales",
    offer: "Combo pizza",
    audience: "Famílias",
    location: "Morumbi",
    investmentCents: 150000,
    days: 30,
    ...overrides,
  });
}

describe("agency domain modules", () => {
  let tmpDir: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agency-domain-"));
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    vi.stubEnv("SQUADIA_CONTEXT_DIR", path.join(tmpDir, "context"));
    delete process.env.SQUADIA_SYNC_ENV;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("drives project lifecycle, real progress, timeline, duplication and validation", () => {
    const project = runWithSquadiaCompany(COMPANY_A, () => baseProject());
    expect(project.status).toBe("awaiting_approval");
    expect(() => runWithSquadiaCompany(COMPANY_A, () => createAgencyProject({
      name: "Inválido", objective: "sales", investmentCents: 100, days: 30,
    }))).toThrow(/Investimento/);

    const planned = runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "approve", "ok"));
    expect(planned.status).toBe("planned");
    const active = runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "start"));
    expect(active.status).toBe("active");
    const paused = runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "pause"));
    expect(paused.status).toBe("paused");
    const resumed = runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "resume"));
    expect(resumed.status).toBe("active");
    expect(() => runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "cancel", ""))).toThrow(/motivo/);
    const cancelled = runWithSquadiaCompany(COMPANY_A, () => transitionAgencyProject(project.id, "cancel", "Cliente desistiu"));
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.timeline.some((event) => event.type === "project_cancel")).toBe(true);

    const duplicated = runWithSquadiaCompany(COMPANY_A, () => duplicateAgencyProject(project.id));
    expect(duplicated.status).toBe("draft");
    expect(duplicated.campaignId).toBeNull();
    expect(duplicated.name).toContain("cópia");
    const updated = runWithSquadiaCompany(COMPANY_A, () => updateAgencyProject(duplicated.id, { campaignName: "Nova" }));
    expect(updated.version).toBe(2);
    expect(runWithSquadiaCompany(COMPANY_A, () => listAgencyProjectsWithProgress()[0]?.progress.total)).toBe(0);
  });

  it("runs produce → validate → fix → revalidate → approve with typed checklist and attempt limits", () => {
    const project = runWithSquadiaCompany(COMPANY_A, () => baseProject());
    const copy = runWithSquadiaCompany(COMPANY_A, () => createAgencyDeliverable({
      projectId: project.id,
      title: "Copy da oferta",
      type: "copy",
      brief: "Escrever copy da oferta de combo de pizza para famílias.",
      acceptanceCriteria: ["Promessa clara", "CTA direto"],
      content: { fields: { headline: "Pizza quentinha em 30 minutos" } },
    }));
    const failed = runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(copy.id));
    expect(failed.validation.status).toBe("failed");
    expect(failed.status).toBe("changes_requested");
    expect(failed.qa.attempts).toBe(1);
    expect(failed.qa.lastFailureReason).toContain("Corpo da copy");

    const fixed = runWithSquadiaCompany(COMPANY_A, () => updateAgencyDeliverable(copy.id, {
      content: { fields: { headline: "Pizza quentinha em 30 minutos", body: "Combo completo para duas pessoas com entrega rápida e massa artesanal.", cta: "Pedir agora" } },
    }));
    expect(fixed.version).toBe(2);
    const passed = runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(copy.id));
    expect(passed.validation.status).toBe("passed");
    expect(passed.status).toBe("in_review");
    const submitted = runWithSquadiaCompany(COMPANY_A, () => submitAgencyDeliverable(copy.id));
    expect(submitted.status).toBe("in_review");
    const approved = runWithSquadiaCompany(COMPANY_A, () => approveAgencyDeliverable(copy.id));
    expect(approved.status).toBe("approved");
    expect(runWithSquadiaCompany(COMPANY_A, () => listAgencyProjectsWithProgress().find((p) => p.id === project.id)?.progress.percent)).toBe(100);
  });

  it("blocks dependent deliverables until prerequisites are approved and flags impact on change requests", () => {
    const project = runWithSquadiaCompany(COMPANY_A, () => baseProject());
    const creativeFields = {
      concept: "Mesa com pizza e família",
      aspectRatio: "1:1",
    };
    const brief = runWithSquadiaCompany(COMPANY_A, () => createAgencyDeliverable({
      projectId: project.id,
      title: "Briefing",
      type: "briefing",
      brief: "Briefing completo da oferta.",
      acceptanceCriteria: ["Objetivo", "Público"],
      content: { fields: { objective: "Vender combos", audience: "Famílias", offer: "Combo pizza" } },
    }));
    runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(brief.id));
    runWithSquadiaCompany(COMPANY_A, () => approveAgencyDeliverable(brief.id));

    const creative = runWithSquadiaCompany(COMPANY_A, () => createAgencyDeliverable({
      projectId: project.id,
      title: "Criativo",
      type: "creative",
      brief: "Criar criativo 1:1 com prova visual.",
      acceptanceCriteria: ["Conceito", "Arquivo"],
      dependsOn: [brief.id],
      content: { artifactIds: ["asset-1"], fields: creativeFields },
      validationEvidence: { visualReview: true },
    }));
    expect(creative.status).toBe("blocked");
    expect(() => runWithSquadiaCompany(COMPANY_A, () => setAgencyDeliverableDependencies(creative.id, { addDeliverableIds: [creative.id] }))).toThrow(/si mesmo/);
    expect(() => runWithSquadiaCompany(COMPANY_A, () => setAgencyDeliverableDependencies(brief.id, { addDeliverableIds: [creative.id] }))).toThrow(/circular/);
    // A new blocker must prevent approval/submission.
    const copy = runWithSquadiaCompany(COMPANY_A, () => createAgencyDeliverable({
      projectId: project.id,
      title: "Legenda",
      type: "copy",
      brief: "Legenda para o criativo.",
      acceptanceCriteria: ["CTA"],
      content: { fields: { headline: "Combo", body: "Uma legenda completa para o anúncio de combo de pizza.", cta: "Peça" } },
    }));
    runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(copy.id));
    runWithSquadiaCompany(COMPANY_A, () => setAgencyDeliverableDependencies(copy.id, { addDeliverableIds: [creative.id] }));
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyDeliverable(copy.id)?.status)).toBe("blocked");
    expect(() => runWithSquadiaCompany(COMPANY_A, () => approveAgencyDeliverable(copy.id))).toThrow(/bloqueadores/i);

    // Complete the creative, which unblocks the copy.
    runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(creative.id));
    runWithSquadiaCompany(COMPANY_A, () => approveAgencyDeliverable(creative.id));
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyDeliverable(copy.id)?.status)).toBe("in_production");

    // A change request propagates to transitive dependents.
    const impacted = runWithSquadiaCompany(COMPANY_A, () => requestDeliverableChanges(creative.id, "Trocar a pizza da foto"));
    expect(impacted.impactedDependents).toEqual([copy.id]);
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyDeliverable(copy.id)?.status)).toBe("blocked");
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyDeliverable(creative.id)?.status)).toBe("changes_requested");
    const report = runWithSquadiaCompany(COMPANY_A, () => pendingDeliverablesReport(project.id));
    expect(report.total).toBe(2);
    expect(report.pending.every((item) => item.reason.length > 0)).toBe(true);
  });

  it("enforces QA attempt and cost limits with an objective pending reason", () => {
    const deliverable = runWithSquadiaCompany(COMPANY_A, () => createAgencyDeliverable({
      title: "Landing incompleta",
      type: "landing",
      brief: "Criar landing page da oferta.",
      acceptanceCriteria: ["CTA"],
      maxAttempts: 2,
      costCents: 10,
      maxCostCents: 5,
      content: { fields: { cta: "Pedir" } },
    }));
    const result = runWithSquadiaCompany(COMPANY_A, () => validateAgencyDeliverable(deliverable.id));
    expect(result.status).toBe("rejected");
    expect(result.qa.lastFailureReason).toContain("Limite de custo");
  });

  it("versions and invalidates approvals, validates exact conditions and consumes once", () => {
    const first = runWithSquadiaCompany(COMPANY_A, () => createAgencyApproval({
      type: "campaign_activation",
      title: "Ativar campanha",
      resourceType: "meta_campaign",
      resourceId: "4401",
      costCents: 5000,
      conditions: { mode: "activate", campaignId: "4401", approvedCents: 5000 },
      preview: { budget: 50 },
    }));
    expect(first.version).toBe(1);
    const decided = runWithSquadiaCompany(COMPANY_A, () => decideAgencyApproval(first.id, "approve", "user:1", "ok"));
    expect(decided.status).toBe("approved");
    expect(() => runWithSquadiaCompany(COMPANY_A, () => consumeAgencyApproval({
      id: first.id,
      type: "campaign_activation",
      resourceType: "meta_campaign",
      resourceId: "4401",
      conditions: { mode: "activate", campaignId: "4401", approvedCents: 9000 },
    }))).toThrow(/condições/i);
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyApproval(first.id)?.status)).toBe("invalidated");

    const second = runWithSquadiaCompany(COMPANY_A, () => createAgencyApproval({
      type: "campaign_activation",
      title: "Ativar campanha",
      resourceType: "meta_campaign",
      resourceId: "4401",
      costCents: 5000,
      conditions: { mode: "activate", campaignId: "4401", approvedCents: 5000 },
    }));
    expect(second.version).toBe(2);
    runWithSquadiaCompany(COMPANY_A, () => decideAgencyApproval(second.id, "approve", "user:1"));
    const consumed = runWithSquadiaCompany(COMPANY_A, () => consumeAgencyApproval({
      id: second.id,
      type: "campaign_activation",
      resourceType: "meta_campaign",
      resourceId: "4401",
      conditions: { mode: "activate", campaignId: "4401", approvedCents: 5000 },
    }));
    expect(consumed.consumedAt).toBeTruthy();
    expect(() => runWithSquadiaCompany(COMPANY_A, () => consumeAgencyApproval({
      id: second.id,
      type: "campaign_activation",
      resourceType: "meta_campaign",
      resourceId: "4401",
      conditions: { mode: "activate", campaignId: "4401", approvedCents: 5000 },
    }))).toThrow(/já utilizada/);

    const third = runWithSquadiaCompany(COMPANY_A, () => createAgencyApproval({
      type: "strategy",
      title: "Outro plano",
      resourceType: "project",
      resourceId: "prj1",
      conditions: { mode: "plan" },
    }));
    runWithSquadiaCompany(COMPANY_A, () => addAgencyApprovalComment(third.id, "user:1", "Revisar oferta"));
    const compare = runWithSquadiaCompany(COMPANY_A, () => compareAgencyApprovals(second.id, third.id));
    expect(compare.differences.some((diff) => diff.field === "type")).toBe(true);
    const invalidated = runWithSquadiaCompany(COMPANY_A, () => invalidateApprovalsForResource("project", "prj1", "Plano alterado"));
    expect(invalidated).toBe(1);
    expect(runWithSquadiaCompany(COMPANY_A, () => listAgencyApprovals({ status: "invalidated" })).length).toBeGreaterThanOrEqual(2);
  });

  it("isolates approvals and memory per company", () => {
    runWithSquadiaCompany(COMPANY_A, () => createAgencyMemoryEntry({
      kind: "identity", title: "Pizzaria A", content: "Massa artesanal", tags: ["pizza"],
    }));
    runWithSquadiaCompany(COMPANY_B, () => createAgencyMemoryEntry({
      kind: "identity", title: "Clínica B", content: "Odontologia", tags: ["saude"],
    }));
    expect(runWithSquadiaCompany(COMPANY_A, () => listAgencyMemory().map((entry) => entry.title))).toEqual(["Pizzaria A"]);
    expect(runWithSquadiaCompany(COMPANY_B, () => listAgencyMemory().map((entry) => entry.title))).toEqual(["Clínica B"]);
    runWithSquadiaCompany(COMPANY_A, () => createAgencyApproval({
      type: "strategy", title: "Plano A", resourceType: "project", resourceId: "p1", conditions: {},
    }));
    expect(runWithSquadiaCompany(COMPANY_B, () => listAgencyApprovals())).toHaveLength(0);
  });

  it("versions, corrects, restores and deletes memory and writes the company context digest", () => {
    const created = runWithSquadiaCompany(COMPANY_A, () => createAgencyMemoryEntry({
      kind: "offer", title: "Oferta principal", content: "Combo por R$ 79", tags: ["combo"],
    }));
    expect(created.version).toBe(1);
    const updated = runWithSquadiaCompany(COMPANY_A, () => updateAgencyMemoryEntry(created.id, {
      content: "Combo por R$ 89 com borda grátis", actor: "user:1",
    }));
    expect(updated.version).toBe(2);
    expect(updated.history).toHaveLength(2);
    expect(() => runWithSquadiaCompany(COMPANY_A, () => updateAgencyMemoryEntry(created.id, {
      content: "Conflito", expectedVersion: 1,
    }))).toThrow(/mudou/);
    const restored = runWithSquadiaCompany(COMPANY_A, () => restoreAgencyMemoryVersion(created.id, 1, "user:1"));
    expect(restored.version).toBe(3);
    expect(restored.content).toBe("Combo por R$ 79");
    const digestPath = path.join(
      tmpDir, "squadia", "companies", COMPANY_A, "context", "memory.md",
    );
    expect(fs.existsSync(digestPath)).toBe(true);
    expect(fs.readFileSync(digestPath, "utf8")).toContain("Oferta principal");
    runWithSquadiaCompany(COMPANY_A, () => deleteAgencyMemoryEntry(created.id));
    expect(runWithSquadiaCompany(COMPANY_A, () => listAgencyMemory())).toHaveLength(0);
    expect(fs.readFileSync(digestPath, "utf8")).toContain("Nenhuma memória");
  });

  it("evaluates controlled experiments only after sample and time criteria, with deterministic stats", () => {
    const experiment = runWithSquadiaCompany(COMPANY_A, () => createAgencyExperiment({
      name: "Oferta A/B",
      hypothesis: "Combo com borda grátis aumenta a taxa de venda.",
      primaryMetric: "sale_rate",
      variants: [
        { key: "controle", label: "Controle", isControl: true, weightPercent: 50 },
        { key: "variante", label: "Variante", isControl: false, weightPercent: 50 },
      ],
      minimumSamplePerVariant: 4,
      minimumDays: 1,
      maximumDays: 10,
      confidenceThreshold: 0.9,
      minimumRelativeLift: 0.2,
    }));
    expect(runWithSquadiaCompany(COMPANY_A, () => evaluateAgencyExperiment(experiment.id)).decision).toBe("not_started");
    runWithSquadiaCompany(COMPANY_A, () => startAgencyExperiment(experiment.id));
    const leads = runWithSquadiaCompany(COMPANY_A, () => {
      const created: string[] = [];
      for (let i = 0; i < 4; i += 1) {
        const control = createLead({ name: `C${i}`, attribution: { variant: "controle", campaignId: "11" } });
        created.push(control.id);
        const variant = createLead({ name: `V${i}`, attribution: { variant: "variante", campaignId: "11" } });
        created.push(variant.id);
      }
      return created;
    });
    expect(leads.length).toBe(8);
    // No sales yet → collecting.
    expect(runWithSquadiaCompany(COMPANY_A, () => evaluateAgencyExperiment(experiment.id)).decision).toBe("collecting");
    // Variant sells 4/4, control 1/4.
    runWithSquadiaCompany(COMPANY_A, () => {
      const all = loadLeads();
      const variantLeads = all.filter((lead) => lead.attribution?.variant === "variante");
      const controlLeads = all.filter((lead) => lead.attribution?.variant === "controle");
      for (const lead of variantLeads) updateLeadStatus(lead.id, "ganho", 10000);
      updateLeadStatus(controlLeads[0]!.id, "ganho", 10000);
    });
    // Fake the start date to satisfy minimumDays once.
    const experimentFile = path.join(tmpDir, "squadia", "companies", COMPANY_A, "agency-experiments.json");
    const rows = JSON.parse(fs.readFileSync(experimentFile, "utf8"));
    rows[0].startAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    fs.writeFileSync(experimentFile, JSON.stringify(rows));
    const evaluation = runWithSquadiaCompany(COMPANY_A, () => evaluateAgencyExperiment(experiment.id));
    expect(evaluation.minimumSampleReached).toBe(true);
    expect(evaluation.minimumDaysReached).toBe(true);
    expect(evaluation.decision).toBe("winner");
    expect(evaluation.winnerKey).toBe("variante");
    expect(evaluation.recommendation.action).toBe("stop_winner");
    expect(evaluation.recommendation.risk.length).toBeGreaterThan(10);
    const completed = runWithSquadiaCompany(COMPANY_A, () => completeAgencyExperiment(experiment.id));
    expect(completed.experiment.status).toBe("completed");
  });

  it("stops experiments without enough sample as inconclusive instead of declaring a winner", () => {
    expect(() => runWithSquadiaCompany(COMPANY_A, () => createAgencyExperiment({
      name: "Teste inválido",
      hypothesis: "Nova oferta converte melhor.",
      variants: [
        { key: "a", label: "A", isControl: true, weightPercent: 100 },
      ],
    }))).toThrow(/2 a 8 variantes/);
    const valid = runWithSquadiaCompany(COMPANY_A, () => createAgencyExperiment({
      name: "Teste curto",
      hypothesis: "Nova oferta converte melhor.",
      variants: [
        { key: "a", label: "Controle", isControl: true, weightPercent: 50 },
        { key: "b", label: "Nova", isControl: false, weightPercent: 50 },
      ],
      minimumSamplePerVariant: 100,
      minimumDays: 7,
    }));
    runWithSquadiaCompany(COMPANY_A, () => startAgencyExperiment(valid.id));
    runWithSquadiaCompany(COMPANY_A, () => stopAgencyExperiment(valid.id, "Sem tráfego suficiente"));
    const evaluation = runWithSquadiaCompany(COMPANY_A, () => evaluateAgencyExperiment(valid.id));
    expect(evaluation.decision).toBe("inconclusive");
    expect(evaluation.winnerKey).toBeNull();
    expect(evaluation.recommendation.action).toBe("inconclusive");
  });

  it("runs idempotent operations once, detects conflicting keys and handles unknown outcomes", async () => {
    let calls = 0;
    const first = await runWithSquadiaCompany(COMPANY_A, () => runIdempotentOperation({
      idempotencyKey: "op-1",
      action: "test.create",
      provider: "meta",
      resourceType: "meta_campaign",
      requestSummary: { name: "A" },
      execute: async () => {
        calls += 1;
        return { result: { id: "123" }, resourceId: "123", response: { id: "123" } };
      },
    }));
    expect(first.replayed).toBe(false);
    expect(calls).toBe(1);
    const replay = await runWithSquadiaCompany(COMPANY_A, () => runIdempotentOperation({
      idempotencyKey: "op-1",
      action: "test.create",
      provider: "meta",
      resourceType: "meta_campaign",
      requestSummary: { name: "A" },
      execute: async () => {
        calls += 1;
        return { result: { id: "different" } };
      },
    }));
    expect(replay.replayed).toBe(true);
    expect((replay.result as { id: string }).id).toBe("123");
    expect(calls).toBe(1);
    await expect(runWithSquadiaCompany(COMPANY_A, () => runIdempotentOperation({
      idempotencyKey: "op-1",
      action: "test.create",
      provider: "meta",
      resourceType: "meta_campaign",
      requestSummary: { name: "B" },
      execute: async () => ({ result: { id: "x" } }),
    }))).rejects.toThrow(/parâmetros diferentes/);

    await expect(runWithSquadiaCompany(COMPANY_A, () => runIdempotentOperation({
      idempotencyKey: "op-unknown",
      action: "test.update",
      provider: "meta",
      resourceType: "meta_campaign",
      resourceId: "123",
      requestSummary: { name: "B" },
      execute: async () => {
        throw new Error("fetch failed: timeout");
      },
    }))).rejects.toThrow(/timeout/);
    const unknown = runWithSquadiaCompany(COMPANY_A, () => listAgencyOperations({ state: "unknown" }));
    expect(unknown).toHaveLength(1);
    const reconciled = runWithSquadiaCompany(COMPANY_A, () => markAgencyOperationReconciled(unknown[0]!.id, { state: "confirmed", response: { ok: true } }));
    expect(reconciled.state).toBe("reconciled");
    expect(runWithSquadiaCompany(COMPANY_A, () => getAgencyOperation(unknown[0]!.id)?.confirmedAt)).toBeNull();
  });

  it("attributes first/last touch within a configurable window and nets refunds/cancellations", () => {
    const lead = createLead({
      name: "Lead multicanal",
      attribution: { campaignId: "unused" },
      touchpoints: [
        { campaignId: "11", adId: "44", variant: "A", at: "2026-12-01T10:00:00Z" },
        { campaignId: "99", adId: "88", variant: "B", at: "2026-12-20T10:00:00Z" },
      ],
    });
    const created = { ...lead, createdAt: "2026-12-21T12:00:00Z" };
    const last = performance([mediaRow], [created], "UTC", { touchModel: "last", attributionWindowDays: 30 });
    expect(last.campaigns[0]?.contacts).toBe(0);
    expect(last.totals.unmatched).toBe(1);
    const first = performance([mediaRow], [created], "UTC", { touchModel: "first", attributionWindowDays: 30 });
    expect(first.campaigns[0]?.contacts).toBe(1);
    expect(first.attribution).toEqual({ touchModel: "first", windowDays: 30 });
    // Touchpoints older than the window are ignored, leaving no campaign match.
    const expired = {
      ...lead,
      touchpoints: [{ campaignId: "11", adId: "44", at: "2026-12-01T10:00:00Z" }],
      createdAt: "2026-12-20T12:00:00Z",
    };
    const lastExpired = performance([mediaRow], [expired], "UTC", { touchModel: "last", attributionWindowDays: 7 });
    expect(lastExpired.totals.unmatched).toBe(1);

    const single = createLead({ name: "Venda", attribution: { campaignId: "11", adId: "44" } });
    updateLeadStatus(single.id, "ganho", 10000);
    updateLeadStatus(single.id, "ganho", 10000, undefined, { refundedCents: 2500 });
    const refunded = { ...loadLeads().find((item) => item.id === single.id)!, createdAt: "2026-12-10T12:00:00Z" };
    const withRefund = performance([mediaRow], [refunded], "UTC");
    expect(withRefund.totals).toMatchObject({
      sales: 1, revenue: 7500, grossRevenue: 10000, refundedCents: 2500, refunds: 1, canceled: 0,
    });
    updateLeadStatus(single.id, "ganho", 10000, undefined, { canceled: true });
    const canceled = { ...loadLeads().find((item) => item.id === single.id)!, createdAt: "2026-12-10T12:00:00Z" };
    const afterCancel = performance([mediaRow], [canceled], "UTC");
    expect(afterCancel.totals).toMatchObject({ sales: 0, revenue: 0, canceled: 1 });
  });

  it("builds company-scoped context environment for agent processes", () => {
    vi.stubEnv("SQUADIA_DATA_DIR", tmpDir);
    const env = buildPaperclipEnv({ id: "agent-1", companyId: COMPANY_A });
    expect(env.SQUADIA_DATA_DIR).toBe(path.resolve(tmpDir));
    expect(env.SQUADIA_CONTEXT_DIR).toBe(
      path.join(path.resolve(tmpDir), "squadia", "companies", COMPANY_A, "context"),
    );
    expect(env.SQUADIA_CONTEXT_DIR).not.toContain(COMPANY_B);
  });
});
