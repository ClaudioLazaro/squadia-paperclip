import {
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";
import { loadLeads } from "./storage.js";
import type { Lead } from "./types.js";

export const AGENCY_EXPERIMENTS_FILE = "agency-experiments.json";

export type ExperimentMetric = "sale_rate" | "qualified_rate" | "revenue_per_contact";
export type ExperimentStatus = "draft" | "running" | "stopped" | "completed";

export interface ExperimentVariant {
  key: string;
  label: string;
  isControl: boolean;
  weightPercent: number;
}

export interface AgencyExperiment {
  id: string;
  companyId: string | null;
  name: string;
  hypothesis: string;
  projectId: string | null;
  page: string | null;
  primaryMetric: ExperimentMetric;
  variants: ExperimentVariant[];
  successCriteria: {
    minimumSamplePerVariant: number;
    minimumDays: number;
    maximumDays: number;
    confidenceThreshold: number;
    minimumRelativeLift: number;
  };
  status: ExperimentStatus;
  startAt: string | null;
  endAt: string | null;
  stopReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VariantEvaluation {
  key: string;
  label: string;
  isControl: boolean;
  weightPercent: number;
  contacts: number;
  qualified: number;
  sales: number;
  revenueCents: number;
  metricValue: number | null;
  liftVsControl: number | null;
  confidenceVsControl: number | null;
  pValueVsControl: number | null;
  isWinner: boolean;
}

export interface ExperimentEvaluation {
  experimentId: string;
  evaluatedAt: string;
  status: ExperimentStatus;
  elapsedDays: number;
  minimumSampleReached: boolean;
  minimumDaysReached: boolean;
  variants: VariantEvaluation[];
  decision: "not_started" | "collecting" | "winner" | "no_difference" | "inconclusive" | "invalid";
  winnerKey: string | null;
  recommendation: {
    action: "continue" | "stop_winner" | "stop_no_difference" | "inconclusive";
    reason: string;
    evidence: string[];
    risk: string;
    confidence: number | null;
  };
}

export const EXPERIMENT_METRICS: ExperimentMetric[] = ["sale_rate", "qualified_rate", "revenue_per_contact"];

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
}

function validateVariants(variants: ExperimentVariant[]): ExperimentVariant[] {
  if (!Array.isArray(variants) || variants.length < 2 || variants.length > 8) {
    throw new SquadiaError(400, "Um experimento precisa de 2 a 8 variantes.");
  }
  const normalized = variants.map((variant) => ({
    key: normalizeKey(variant.key || variant.label),
    label: (variant.label || variant.key || "").trim().slice(0, 120),
    isControl: Boolean(variant.isControl),
    weightPercent: Number(variant.weightPercent),
  }));
  if (normalized.some((variant) => !variant.key || !variant.label)) throw new SquadiaError(400, "Cada variante precisa de nome e chave.");
  if (new Set(normalized.map((variant) => variant.key)).size !== normalized.length) throw new SquadiaError(400, "Chaves de variantes duplicadas.");
  if (normalized.filter((variant) => variant.isControl).length !== 1) throw new SquadiaError(400, "Defina exatamente uma variante de controle.");
  if (normalized.some((variant) => !Number.isFinite(variant.weightPercent) || variant.weightPercent < 0)) {
    throw new SquadiaError(400, "Pesos de distribuição inválidos.");
  }
  const totalWeight = normalized.reduce((sum, variant) => sum + variant.weightPercent, 0);
  if (Math.abs(totalWeight - 100) > 0.01) throw new SquadiaError(400, "A distribuição das variantes deve somar 100%.");
  return normalized;
}

export function listAgencyExperiments(): AgencyExperiment[] {
  return readAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getAgencyExperiment(id: string): AgencyExperiment | null {
  return readAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE).find((row) => row.id === id) ?? null;
}

export interface CreateExperimentInput {
  name: string;
  hypothesis: string;
  projectId?: string | null;
  page?: string | null;
  primaryMetric?: ExperimentMetric;
  variants: ExperimentVariant[];
  minimumSamplePerVariant?: number;
  minimumDays?: number;
  maximumDays?: number;
  confidenceThreshold?: number;
  minimumRelativeLift?: number;
}

export function createAgencyExperiment(input: CreateExperimentInput): AgencyExperiment {
  const name = input.name.trim().slice(0, 200);
  const hypothesis = input.hypothesis.trim().slice(0, 2000);
  if (name.length < 2) throw new SquadiaError(400, "Informe um nome para o experimento.");
  if (hypothesis.length < 8) throw new SquadiaError(400, "Descreva a hipótese testável do experimento.");
  const primaryMetric = input.primaryMetric ?? "sale_rate";
  if (!EXPERIMENT_METRICS.includes(primaryMetric)) throw new SquadiaError(400, "Métrica principal inválida.");
  const minimumSamplePerVariant = Math.max(2, Math.min(100_000, Math.trunc(input.minimumSamplePerVariant ?? 20)));
  const minimumDays = Math.max(1, Math.min(365, Math.trunc(input.minimumDays ?? 7)));
  const maximumDays = Math.max(minimumDays, Math.min(365, Math.trunc(input.maximumDays ?? 30)));
  const confidenceThreshold = Math.min(0.9999, Math.max(0.8, Number(input.confidenceThreshold ?? 0.95)));
  const minimumRelativeLift = Math.max(0, Math.min(10, Number(input.minimumRelativeLift ?? 0.05)));
  if (!Number.isFinite(confidenceThreshold) || !Number.isFinite(minimumRelativeLift)) {
    throw new SquadiaError(400, "Critérios de sucesso inválidos.");
  }
  const now = agencyNow();
  return mutateAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE, (rows) => {
    if (rows.length >= 200) throw new SquadiaError(409, "Limite de experimentos atingido.");
    const experiment: AgencyExperiment = {
      id: agencyId("exp"),
      companyId: currentAgencyCompanyId(),
      name,
      hypothesis,
      projectId: input.projectId?.trim() || null,
      page: input.page?.trim() || null,
      primaryMetric,
      variants: validateVariants(input.variants),
      successCriteria: {
        minimumSamplePerVariant,
        minimumDays,
        maximumDays,
        confidenceThreshold,
        minimumRelativeLift,
      },
      status: "draft",
      startAt: null,
      endAt: null,
      stopReason: null,
      createdAt: now,
      updatedAt: now,
    };
    return { rows: [experiment, ...rows].slice(0, 200), result: experiment };
  });
}

export function startAgencyExperiment(id: string): AgencyExperiment {
  return mutateAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Experimento não encontrado.");
    const current = rows[index]!;
    if (current.status === "running") return { rows, result: current };
    if (current.status === "completed") throw new SquadiaError(409, "Experimento concluído não pode ser reiniciado.");
    const now = agencyNow();
    const next: AgencyExperiment = {
      ...current,
      status: "running",
      startAt: current.startAt ?? now,
      endAt: null,
      stopReason: null,
      updatedAt: now,
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

export function stopAgencyExperiment(id: string, reason?: string): AgencyExperiment {
  return mutateAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Experimento não encontrado.");
    const current = rows[index]!;
    if (current.status === "draft") throw new SquadiaError(409, "Inicie o experimento antes de encerrá-lo.");
    const now = agencyNow();
    const next: AgencyExperiment = {
      ...current,
      status: "stopped",
      endAt: current.endAt ?? now,
      stopReason: reason?.trim().slice(0, 500) || "Encerrado manualmente.",
      updatedAt: now,
    };
    rows[index] = next;
    return { rows, result: next };
  });
}

function normalCdf(z: number): number {
  // Abramowitz & Stegun approximation for Phi(z).
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function twoProportionPValue(successControl: number, totalControl: number, successVariant: number, totalVariant: number): number | null {
  if (totalControl <= 0 || totalVariant <= 0) return null;
  const p1 = successControl / totalControl;
  const p2 = successVariant / totalVariant;
  const pooled = (successControl + successVariant) / (totalControl + totalVariant);
  if (pooled <= 0 || pooled >= 1) return p1 === p2 ? 1 : 0;
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / totalControl + 1 / totalVariant));
  if (se === 0) return 1;
  const z = (p2 - p1) / se;
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))));
}

function continuousPValue(valuesControl: number[], valuesVariant: number[]): number | null {
  if (valuesControl.length < 2 || valuesVariant.length < 2) return null;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = (values: number[], avg: number) => values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, values.length - 1);
  const m1 = mean(valuesControl);
  const m2 = mean(valuesVariant);
  const se = Math.sqrt(variance(valuesControl, m1) / valuesControl.length + variance(valuesVariant, m2) / valuesVariant.length);
  if (!Number.isFinite(se) || se === 0) return m1 === m2 ? 1 : 0;
  const z = (m2 - m1) / se;
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))));
}

function confirmedSale(lead: Lead): boolean {
  return lead.status === "ganho" && Boolean(lead.sale) && !lead.sale?.voidedAt && !(lead.sale as { canceledAt?: string } | undefined)?.canceledAt;
}

function netRevenueCents(lead: Lead): number {
  if (!confirmedSale(lead) || !lead.sale) return 0;
  const refunded = Math.max(0, Number((lead.sale as { refundedCents?: number }).refundedCents ?? 0));
  return Math.max(0, lead.sale.cents - refunded);
}

function variantGroupForLead(lead: Lead, experiment: AgencyExperiment): ExperimentVariant | null {
  const rawVariant = lead.attribution?.variant;
  if (!rawVariant) return null;
  const normalized = normalizeKey(rawVariant);
  const match = experiment.variants.find((variant) => variant.key === normalized || normalizeKey(variant.label) === normalized);
  if (!match) return null;
  if (experiment.page && lead.attribution?.page && normalizeKey(lead.attribution.page) !== normalizeKey(experiment.page)) return null;
  return match;
}

export function evaluateAgencyExperiment(id: string, now = Date.now()): ExperimentEvaluation {
  const experiment = getAgencyExperiment(id);
  if (!experiment) throw new SquadiaError(404, "Experimento não encontrado.");
  const evaluatedAt = new Date(now).toISOString();
  const criteria = experiment.successCriteria;
  const startMs = experiment.startAt ? Date.parse(experiment.startAt) : null;
  const endMs = experiment.endAt ? Date.parse(experiment.endAt) : experiment.status === "running" ? now : null;
  const elapsedDays = startMs && endMs ? Math.max(0, (Math.min(endMs, now) - startMs) / 86_400_000) : 0;
  const leads = startMs && endMs
    ? loadLeads().filter((lead) => {
        const at = Date.parse(lead.createdAt);
        return Number.isFinite(at) && at >= startMs && at <= Math.min(endMs, now);
      })
    : [];
  const grouped = new Map<string, Lead[]>();
  for (const lead of leads) {
    const variant = variantGroupForLead(lead, experiment);
    if (!variant) continue;
    const list = grouped.get(variant.key) ?? [];
    list.push(lead);
    grouped.set(variant.key, list);
  }
  const control = experiment.variants.find((variant) => variant.isControl)!;
  const controlLeads = grouped.get(control.key) ?? [];
  const metricValueFor = (group: Lead[]) => {
    const contacts = group.length;
    if (contacts === 0) return null;
    if (experiment.primaryMetric === "sale_rate") return group.filter(confirmedSale).length / contacts;
    if (experiment.primaryMetric === "qualified_rate") return group.filter((lead) => Boolean(lead.qualifiedAt) || lead.status === "qualificado" || lead.status === "ganho").length / contacts;
    return (group.reduce((sum, lead) => sum + netRevenueCents(lead), 0) / 100) / contacts;
  };
  const controlSales = controlLeads.filter(confirmedSale).length;
  const controlQualified = controlLeads.filter((lead) => Boolean(lead.qualifiedAt) || lead.status === "qualificado" || lead.status === "ganho").length;
  const evaluations: VariantEvaluation[] = experiment.variants.map((variant) => {
    const group = grouped.get(variant.key) ?? [];
    const contacts = group.length;
    const qualified = group.filter((lead) => Boolean(lead.qualifiedAt) || lead.status === "qualificado" || lead.status === "ganho").length;
    const sales = group.filter(confirmedSale).length;
    const revenueCents = group.reduce((sum, lead) => sum + netRevenueCents(lead), 0);
    const metricValue = metricValueFor(group);
    const controlMetric = metricValueFor(controlLeads);
    let liftVsControl: number | null = null;
    if (!variant.isControl && metricValue !== null && controlMetric !== null) {
      liftVsControl = controlMetric === 0 ? (metricValue > 0 ? 1 : 0) : (metricValue - controlMetric) / Math.abs(controlMetric);
    }
    let pValue: number | null = null;
    if (!variant.isControl && contacts > 0 && controlLeads.length > 0) {
      if (experiment.primaryMetric === "sale_rate") {
        pValue = twoProportionPValue(controlSales, controlLeads.length, sales, contacts);
      } else if (experiment.primaryMetric === "qualified_rate") {
        pValue = twoProportionPValue(controlQualified, controlLeads.length, qualified, contacts);
      } else {
        pValue = continuousPValue(
          controlLeads.map((lead) => netRevenueCents(lead) / 100),
          group.map((lead) => netRevenueCents(lead) / 100),
        );
      }
    }
    return {
      key: variant.key,
      label: variant.label,
      isControl: variant.isControl,
      weightPercent: variant.weightPercent,
      contacts,
      qualified,
      sales,
      revenueCents,
      metricValue,
      liftVsControl,
      confidenceVsControl: pValue === null ? null : 1 - pValue,
      pValueVsControl: pValue,
      isWinner: false,
    };
  });
  const minimumSampleReached = experiment.variants.every((variant) => (grouped.get(variant.key)?.length ?? 0) >= criteria.minimumSamplePerVariant);
  const minimumDaysReached = elapsedDays >= criteria.minimumDays;
  const baseline = evaluations.find((variant) => variant.isControl)!;
  const challengers = evaluations
    .filter((variant) => !variant.isControl)
    .sort((a, b) => (b.liftVsControl ?? -Infinity) - (a.liftVsControl ?? -Infinity));
  const eligibleWinner = minimumSampleReached && minimumDaysReached
    ? challengers.find((variant) => (variant.confidenceVsControl ?? 0) >= criteria.confidenceThreshold && (variant.liftVsControl ?? 0) >= criteria.minimumRelativeLift) ?? null
    : null;
  if (eligibleWinner) eligibleWinner.isWinner = true;
  const invalid = evaluations.some((variant) => variant.contacts > 0 && variant.weightPercent <= 0);

  let decision: ExperimentEvaluation["decision"];
  if (experiment.status === "draft" || !experiment.startAt) decision = "not_started";
  else if (invalid) decision = "invalid";
  else if (eligibleWinner) decision = "winner";
  else if (!minimumSampleReached || !minimumDaysReached) {
    const stopped = experiment.status === "stopped" || elapsedDays >= criteria.maximumDays;
    decision = stopped ? "inconclusive" : "collecting";
  } else {
    decision = "no_difference";
  }
  const evidence = evaluations.map((variant) => {
    const metricLabel = experiment.primaryMetric === "sale_rate" ? "taxa de venda" : experiment.primaryMetric === "qualified_rate" ? "taxa de qualificação" : "receita por contato";
    const value = variant.metricValue === null ? "sem dados" : experiment.primaryMetric === "revenue_per_contact" ? `R$ ${variant.metricValue.toFixed(2)}` : `${(variant.metricValue * 100).toFixed(1)}%`;
    const comparison = variant.isControl ? "controle" : variant.confidenceVsControl === null ? "sem comparação" : `lift ${((variant.liftVsControl ?? 0) * 100).toFixed(1)}%, confiança ${(variant.confidenceVsControl * 100).toFixed(1)}%`;
    return `${variant.label}: ${variant.contacts} contatos, ${variant.sales} vendas, ${metricLabel} ${value}, ${comparison}.`;
  });
  const maxDays = criteria.maximumDays;
  let recommendation: ExperimentEvaluation["recommendation"];
  if (decision === "winner" && eligibleWinner) {
    const confidence = eligibleWinner.confidenceVsControl ?? null;
    recommendation = {
      action: "stop_winner",
      reason: `${eligibleWinner.label} superou o controle com a amostra e o tempo mínimos.`,
      evidence,
      risk: "Resultado controlado válido para o período e público observados; monitore sazonalidade e qualidade dos leads antes de escalar.",
      confidence,
    };
  } else if (decision === "no_difference") {
    recommendation = {
      action: "stop_no_difference",
      reason: "A amostra mínima e o período foram atingidos sem diferença estatística acima do critério.",
      evidence,
      risk: "Ausência de evidência não prova igualdade; considere nova hipótese ou variação com mudança mais relevante.",
      confidence: Math.max(0, ...challengers.map((variant) => variant.confidenceVsControl ?? 0)),
    };
  } else if (decision === "inconclusive" || decision === "invalid") {
    recommendation = {
      action: "inconclusive",
      reason: experiment.stopReason || `Critérios de parada atingidos sem amostra suficiente (mínimo ${criteria.minimumSamplePerVariant} por variante em ${criteria.minimumDays} dias).`,
      evidence,
      risk: "Não declare vencedor com amostra insuficiente; prolongue a coleta apenas se houver volume e distribuição controlada.",
      confidence: Math.max(0, ...challengers.map((variant) => variant.confidenceVsControl ?? 0)),
    };
  } else if (decision === "not_started") {
    recommendation = {
      action: "continue",
      reason: "Experimento ainda não iniciado.",
      evidence,
      risk: "Nenhuma conclusão antes de iniciar a coleta.",
      confidence: null,
    };
  } else {
    recommendation = {
      action: "continue",
      reason: `Coleta em andamento: ${elapsedDays.toFixed(1)} de ${criteria.minimumDays} dias mínimos; amostra mínima ${criteria.minimumSamplePerVariant} por variante.`,
      evidence,
      risk: "Não interromper nem declarar vencedor antes dos critérios mínimos.",
      confidence: Math.max(0, ...challengers.map((variant) => variant.confidenceVsControl ?? 0)),
    };
  }
  return {
    experimentId: experiment.id,
    evaluatedAt,
    status: experiment.status,
    elapsedDays: Math.round(elapsedDays * 10) / 10,
    minimumSampleReached,
    minimumDaysReached,
    variants: evaluations,
    decision,
    winnerKey: eligibleWinner?.key ?? null,
    recommendation,
  };
}

export function completeAgencyExperiment(id: string, actor = "local_operator"): { experiment: AgencyExperiment; evaluation: ExperimentEvaluation } {
  const evaluation = evaluateAgencyExperiment(id);
  if (evaluation.decision !== "winner" && evaluation.decision !== "no_difference") {
    throw new SquadiaError(409, "Só é possível concluir com vencedor ou sem diferença após atingir os critérios mínimos.");
  }
  const experiment = mutateAgencyCollection<AgencyExperiment>(AGENCY_EXPERIMENTS_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Experimento não encontrado.");
    const current = rows[index]!;
    const next: AgencyExperiment = {
      ...current,
      status: "completed",
      endAt: current.endAt ?? agencyNow(),
      stopReason: evaluation.recommendation.reason.slice(0, 500),
      updatedAt: agencyNow(),
    };
    rows[index] = next;
    return { rows, result: next };
  });
  return { experiment, evaluation: evaluateAgencyExperiment(id) };
}
