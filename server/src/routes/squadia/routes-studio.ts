import { createHash, randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import type { Request, Response, Router } from "express";
import { SquadiaError, sendError } from "./errors.js";

const NAMESPACE = "plugin_squadia_creative_55108a1ae6";
const T = {
  projects: `${NAMESPACE}.creative_studio_projects`,
  versions: `${NAMESPACE}.creative_studio_versions`,
  assets: `${NAMESPACE}.creative_assets`,
  assetVersions: `${NAMESPACE}.creative_asset_versions`,
  runs: `${NAMESPACE}.creative_production_runs`,
  steps: `${NAMESPACE}.creative_production_steps`,
  jobs: `${NAMESPACE}.creative_jobs`,
  jobEvents: `${NAMESPACE}.creative_job_events`,
  artifacts: `${NAMESPACE}.creative_artifacts`,
  brands: `${NAMESPACE}.creative_brand_kits`,
  visualReviews: `${NAMESPACE}.creative_visual_reviews`,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_LAYERS = 250;

const DEFAULT_PALETTE = {
  primary: "#5C94F2",
  secondary: "#59E4EA",
  accent: "#A36AF1",
  background: "#0B101C",
  surface: "#141D2D",
  text: "#F4F7FC",
  muted: "#A9B6CA",
};

function nowIso(): string {
  return new Date().toISOString();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number | undefined {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(num) ? num : undefined;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = asNumber(value);
  if (num === undefined) return fallback;
  return Math.max(min, Math.min(max, num));
}

function requireUuid(value: unknown, field: string): string {
  const raw = asString(value).trim();
  if (!UUID_RE.test(raw)) throw new SquadiaError(400, `${field} deve ser um UUID válido.`);
  return raw;
}

function requireCompany(value: unknown): string {
  return requireUuid(value, "companyId");
}

function isTableMissing(err: unknown): boolean {
  const record = asRecord(err);
  const code = String(record.code ?? "");
  const message = err instanceof Error ? err.message : String(err);
  return code === "42P01" || /relation .* does not exist/i.test(message);
}

async function rowsOf<T = Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  if (Array.isArray(result)) return result as T[];
  const rows = asRecord(result).rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

function cleanJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stripUnsafeKeys(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return value.length > 250_000 ? value.slice(0, 250_000) : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 500).map((entry) => stripUnsafeKeys(entry, depth + 1));
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 200) break;
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(key)) continue;
      output[key] = stripUnsafeKeys(entry, depth + 1);
      count += 1;
    }
    return output;
  }
  return null;
}

function defaultStudioDocument(input: {
  name: string;
  kind: string;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  palette?: Record<string, string>;
  brandName?: string;
  fonts?: { heading?: string; body?: string };
}): Record<string, unknown> {
  const palette = { ...DEFAULT_PALETTE, ...(input.palette ?? {}) };
  const width = input.width;
  const height = input.height;
  const margin = Math.round(Math.min(width, height) * 0.07);
  const heading = input.fonts?.heading || "Poppins";
  return {
    schema: "squadia.studio.v1",
    name: input.name,
    kind: input.kind,
    width,
    height,
    fps: input.fps,
    durationMs: input.durationMs,
    background: palette.background,
    layers: [
      { id: "background", name: "Fundo", type: "rect", x: 0, y: 0, width, height, fill: `linear-gradient(155deg, ${palette.background} 0%, ${palette.surface} 65%, ${palette.primary}33 100%)`, opacity: 1, visible: true },
      { id: "accent-stripe", name: "Faixa de acento", type: "rect", x: margin, y: margin + 8, width: Math.round(width * 0.16), height: Math.max(8, Math.round(height * 0.012)), radius: 6, fill: palette.accent, opacity: 1, visible: true },
      {
        id: "headline",
        name: "Título",
        type: "text",
        x: margin,
        y: Math.round(height * 0.35),
        width: width - margin * 2,
        height: Math.round(height * 0.2),
        text: input.brandName || input.name || "Seu título",
        fontFamily: heading,
        fontSize: Math.max(28, Math.round(Math.min(width, height) * 0.085)),
        fontWeight: 700,
        color: palette.text,
        align: "left",
        verticalAlign: "middle",
        lineHeight: 1.12,
        maxLines: 3,
        opacity: 1,
        visible: true,
      },
      {
        id: "subtitle",
        name: "Texto de apoio",
        type: "text",
        x: margin,
        y: Math.round(height * 0.56),
        width: width - margin * 2,
        height: Math.round(height * 0.12),
        text: "Edite este projeto no Creative Studio",
        fontFamily: "Inter",
        fontSize: Math.max(20, Math.round(Math.min(width, height) * 0.032)),
        fontWeight: 400,
        color: palette.muted,
        align: "left",
        verticalAlign: "top",
        lineHeight: 1.3,
        maxLines: 3,
        opacity: 1,
        visible: true,
      },
    ],
    tracks: [],
    audio: [],
    markers: [],
    metadata: { createdBy: "studio-ui" },
  };
}

function sanitizeStudioDocument(raw: unknown, fallback: Record<string, unknown>): Record<string, unknown> {
  const cloned = cleanJson(stripUnsafeKeys(raw)) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...fallback, ...cloned, schema: "squadia.studio.v1" };
  const width = Math.round(clamp(merged.width, 16, 8192, asNumber(fallback.width) ?? 1080));
  const height = Math.round(clamp(merged.height, 16, 8192, asNumber(fallback.height) ?? 1080));
  const fps = clamp(merged.fps, 1, 60, asNumber(fallback.fps) ?? 30);
  const durationMs = Math.round(clamp(merged.durationMs, 100, 30 * 60 * 1000, asNumber(fallback.durationMs) ?? 1000));
  const layersRaw = Array.isArray(merged.layers) ? merged.layers : [];
  const layers = layersRaw.slice(0, MAX_LAYERS).map((entry, index) => {
    const layer = asRecord(entry);
    const id = /^[A-Za-z0-9_.:-]{1,100}$/.test(asString(layer.id)) ? asString(layer.id) : `layer_${index + 1}`;
    const allowed = ["rect", "ellipse", "line", "polygon", "star", "text", "image", "video", "vector", "group", "audio"];
    const type = allowed.includes(asString(layer.type)) ? asString(layer.type) : "rect";
    return {
      ...layer,
      id,
      name: asString(layer.name).slice(0, 120) || type,
      type,
      x: clamp(layer.x, -100_000, 100_000, 0),
      y: clamp(layer.y, -100_000, 100_000, 0),
      width: clamp(layer.width, 0, 8192, type === "text" ? 600 : 200),
      height: clamp(layer.height, 0, 8192, type === "text" ? 120 : 200),
      rotation: clamp(layer.rotation, -36_000, 36_000, 0),
      opacity: clamp(layer.opacity, 0, 1, 1),
      visible: layer.visible !== false,
      startMs: clamp(layer.startMs, 0, 30 * 60 * 1000, 0),
      endMs: clamp(layer.endMs, 0, 30 * 60 * 1000, durationMs),
      ...(type === "group" && Array.isArray(layer.children) ? { children: (cleanJson(stripUnsafeKeys(layer.children)) as unknown[]).slice(0, 100) } : {}),
    };
  });
  const document = {
    ...merged,
    schema: "squadia.studio.v1",
    name: asString(merged.name).slice(0, 160) || asString(fallback.name) || "Projeto",
    kind: asString(merged.kind).slice(0, 30) || asString(fallback.kind) || "image",
    width,
    height,
    fps,
    durationMs,
    background: asString(merged.background).slice(0, 200) || asString(fallback.background) || DEFAULT_PALETTE.background,
    layers,
    tracks: Array.isArray(merged.tracks) ? merged.tracks.slice(0, 50) : [],
    audio: Array.isArray(merged.audio) ? merged.audio.slice(0, 20) : [],
    markers: Array.isArray(merged.markers) ? merged.markers.slice(0, 200) : [],
    metadata: asRecord(merged.metadata),
  };
  if (Buffer.byteLength(JSON.stringify(document), "utf8") > MAX_DOCUMENT_BYTES) {
    throw new SquadiaError(413, "Documento do projeto excede o limite de 4 MB (reduza imagens inline e use ativos da biblioteca).");
  }
  return document;
}

function documentSummary(document: Record<string, unknown>): Record<string, unknown> {
  const layers = Array.isArray(document.layers) ? document.layers.map((layer) => asRecord(layer)) : [];
  return {
    layerCount: layers.length,
    textLayers: layers.filter((layer) => layer.type === "text").length,
    imageLayers: layers.filter((layer) => layer.type === "image" || layer.type === "video").length,
    texts: layers.filter((layer) => layer.type === "text" && typeof layer.text === "string").map((layer) => String(layer.text).slice(0, 120)).slice(0, 20),
    hasKeyframes: layers.some((layer) => Array.isArray(layer.keyframes) && layer.keyframes.length > 0),
  };
}

function mapProject(row: Record<string, unknown>, includeDocument = false): Record<string, unknown> {
  const output: Record<string, unknown> = {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id ?? null,
    campaignId: row.campaign_id ?? null,
    name: String(row.name),
    kind: String(row.kind),
    width: Number(row.width),
    height: Number(row.height),
    fps: Number(row.fps),
    durationMs: Number(row.duration_ms),
    version: Number(row.version),
    status: String(row.status),
    thumbnailArtifactId: row.thumbnail_artifact_id ?? null,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    layerCount: row.layer_count !== undefined ? Number(row.layer_count) : undefined,
  };
  if (includeDocument) {
    output.document = row.document;
    output.summary = documentSummary(asRecord(row.document));
  }
  return output;
}

function mapAsset(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id ?? null,
    campaignId: row.campaign_id ?? null,
    kind: String(row.kind),
    name: String(row.name),
    description: row.description ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    status: String(row.status),
    filename: String(row.filename),
    contentType: String(row.content_type),
    byteSize: Number(row.byte_size ?? 0),
    sha256: String(row.sha256 ?? ""),
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : Number(row.duration_ms),
    metadata: row.metadata ?? {},
    provenance: row.provenance ?? {},
    license: row.license ?? {},
    version: Number(row.version ?? 1),
    approved: row.approved === true,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    contentUrl: `/api/squadia/creative/assets/${String(row.id)}/content?companyId=${encodeURIComponent(String(row.company_id))}`,
  };
}

function mapRun(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id ?? null,
    campaignId: row.campaign_id ?? null,
    issueId: row.issue_id ?? null,
    projectId: row.project_id ?? null,
    name: String(row.name),
    brief: row.brief ?? {},
    spec: row.spec ?? {},
    status: String(row.status),
    currentStage: row.current_stage ?? null,
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    costCents: Number(row.cost_cents ?? 0),
    maxCostCents: Number(row.max_cost_cents ?? 0),
    deadlineAt: row.deadline_at instanceof Date ? row.deadline_at.toISOString() : row.deadline_at ?? null,
    result: row.result ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    startedAt: row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at ?? null,
    finishedAt: row.finished_at instanceof Date ? row.finished_at.toISOString() : row.finished_at ?? null,
  };
}

function mapStep(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    runId: String(row.run_id),
    stage: String(row.stage),
    attempt: Number(row.attempt ?? 1),
    status: String(row.status),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    details: row.details ?? {},
    startedAt: row.started_at instanceof Date ? row.started_at.toISOString() : String(row.started_at),
    finishedAt: row.finished_at instanceof Date ? row.finished_at.toISOString() : row.finished_at ?? null,
  };
}

function mapJob(row: Record<string, unknown>): Record<string, unknown> {
  return {
    jobId: String(row.id),
    companyId: String(row.company_id),
    projectId: row.project_id ?? null,
    toolName: String(row.tool_name),
    kind: String(row.kind),
    status: String(row.status),
    progress: Number(row.progress ?? 0),
    progressLabel: row.progress_label ?? null,
    result: row.result ?? null,
    error: row.error ?? null,
    errorCode: row.error_code ?? null,
    attempts: Number(row.attempts ?? 0),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    startedAt: row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at ?? null,
    finishedAt: row.finished_at instanceof Date ? row.finished_at.toISOString() : row.finished_at ?? null,
  };
}

function inferCreativeKind(text: string): string {
  const lower = text.toLowerCase();
  if (/v[íi]deo|reel|clipe|clipe|anima[çc][ãa]o|motion|filme/.test(lower)) return "video";
  if (/story|stories|vertical|9:16|status/.test(lower)) return "story";
  if (/carrossel|carousel/.test(lower)) return "carousel";
  if (/thumbnail|miniatura|capa/.test(lower)) return "thumbnail";
  if (/banner|1\.91|horizontal/.test(lower)) return "banner";
  return "ad";
}

function isVerticalPrompt(text: string): boolean {
  return /\bvertical\b|9\s*[:x]\s*16|1080\s*[x×]\s*1920|reels?|stories|story|tiktok|shorts|status/.test(text.toLowerCase());
}

function requestedDurationMs(text: string, fallbackMs: number): number {
  const match = /(\d+(?:[.,]\d+)?)\s*(?:s|seg|segundos?|seconds?)\b/i.exec(text);
  if (!match) return fallbackMs;
  const seconds = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(seconds) || seconds <= 0) return fallbackMs;
  return Math.round(Math.max(2, Math.min(20, seconds)) * 1000);
}

function kindDimensions(kind: string, text = ""): { width: number; height: number; fps: number; durationMs: number } {
  switch (kind) {
    case "video": {
      const vertical = isVerticalPrompt(text);
      return {
        width: vertical ? 1080 : 1920,
        height: vertical ? 1920 : 1080,
        fps: 30,
        durationMs: requestedDurationMs(text, 5000),
      };
    }
    case "story": return { width: 1080, height: 1920, fps: 30, durationMs: 5000 };
    case "banner": return { width: 1200, height: 628, fps: 30, durationMs: 1000 };
    case "thumbnail": return { width: 1280, height: 720, fps: 30, durationMs: 1000 };
    case "carousel": return { width: 1080, height: 1350, fps: 30, durationMs: 1000 };
    default: return { width: 1080, height: 1080, fps: 30, durationMs: 1000 };
  }
}

function stringArrayFrom(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => String(entry ?? "").trim()).filter(Boolean).slice(0, 30);
  if (typeof value === "string") return value.split(/[\n;,]+/).map((entry) => entry.trim()).filter(Boolean).slice(0, 30);
  return [];
}

async function sendStoredFile(res: Response, filePath: string, contentType: string, filename: string): Promise<void> {
  const resolved = path.resolve(filePath);
  const info = await stat(resolved).catch(() => null);
  if (!info || !info.isFile()) throw new SquadiaError(404, "Arquivo não encontrado no armazenamento local.");
  res.setHeader("Content-Type", contentType || "application/octet-stream");
  res.setHeader("Content-Disposition", `inline; filename="${filename.replace(/["\r\n]/g, "_").slice(0, 120)}"`);
  res.setHeader("Cache-Control", "private, max-age=60");
  await new Promise<void>((resolve, reject) => {
    // Paths may live under a hidden app-data directory (e.g. ~/.local/share);
    // 'allow' keeps Express from treating dotfiles as 404.
    res.sendFile(resolved, { dotfiles: "allow" }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

export function registerStudioRoutes(router: Router, db?: Db): void {
  const withDb = async (handler: (database: Db) => Promise<void>, res: Response): Promise<void> => {
    if (!db) {
      sendError(res, new SquadiaError(503, "Banco de dados indisponível para o Creative Studio."));
      return;
    }
    try {
      await handler(db);
    } catch (err) {
      if (isTableMissing(err)) {
        sendError(res, new SquadiaError(503, "Creative Engine ainda não foi inicializado neste banco. Ative o plugin SquadIA Creative Engine e reinicie o app."));
        return;
      }
      sendError(res, err);
    }
  };

  // -------------------------------------------------------------------------
  // AI-first production: a lay user describes the goal; the pipeline decides
  // format, art direction, approved references, composition, review and delivery.
  // -------------------------------------------------------------------------

  router.post("/creative/produce", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const adjustmentOfRunId = asString(body.adjustmentOfRunId).trim();
      let priorBrief: Record<string, unknown> = {};
      let priorSpec: Record<string, unknown> = {};
      const promptInput = (asString(body.prompt) || asString(body.objective) || asString(asRecord(body.brief).objective)).trim();
      if (adjustmentOfRunId) {
        const runId = requireUuid(adjustmentOfRunId, "adjustmentOfRunId");
        const previousRows = await rowsOf(database, sql`
          select brief, spec from ${sql.raw(T.runs)} where id = ${runId} and company_id = ${companyId} limit 1
        `);
        if (!previousRows[0]) throw new SquadiaError(404, "Criação anterior não encontrada para ajuste.");
        priorBrief = asRecord(previousRows[0].brief);
        priorSpec = asRecord(previousRows[0].spec);
      }
      const objective = adjustmentOfRunId
        ? `${asString(priorBrief.objective)}. Ajuste solicitado pelo usuário: ${promptInput}`.slice(0, 4000)
        : promptInput.slice(0, 4000);
      if (objective.trim().length < 3) {
        throw new SquadiaError(400, "Descreva em poucas palavras o que você quer criar (ex.: post anunciando uma promoção).");
      }
      const providedBrief = asRecord(body.brief);
      const merged: Record<string, unknown> = adjustmentOfRunId ? { ...priorBrief, ...providedBrief } : { ...providedBrief };
      for (const key of ["product", "offer", "audience", "channel", "format", "segment", "tone", "mood", "language", "headline", "body", "callToAction"]) {
        const value = asString(body[key]).trim();
        if (value) merged[key] = value.slice(0, key === "body" ? 1200 : 500);
      }
      if (body.mandatoryText !== undefined) merged.mandatoryText = stringArrayFrom(body.mandatoryText);
      if (body.forbiddenText !== undefined) merged.forbiddenText = stringArrayFrom(body.forbiddenText);
      if (body.mandatoryElements !== undefined) merged.mandatoryElements = stringArrayFrom(body.mandatoryElements);
      if (body.forbiddenElements !== undefined) merged.forbiddenElements = stringArrayFrom(body.forbiddenElements);
      if (body.keywords !== undefined) merged.keywords = stringArrayFrom(body.keywords);
      if (body.requiresPhotorealism !== undefined) merged.requiresPhotorealism = body.requiresPhotorealism === true;
      merged.objective = objective;

      const allowedKinds = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
      const requestedKind = asString(body.kind);
      const priorKind = asString(priorSpec.kind);
      const kind = allowedKinds.includes(requestedKind)
        ? requestedKind
        : adjustmentOfRunId && allowedKinds.includes(priorKind)
          ? priorKind
          : inferCreativeKind(`${objective} ${asString(merged.product)} ${asString(merged.offer)}`);
      const dims = kindDimensions(kind, objective);
      const quality = asString(body.quality) || "standard";
      const threshold = quality === "draft" ? 85 : quality === "premium" ? 91 : quality === "high" ? 90 : 88;
      const maxAttempts = quality === "draft" ? 1 : quality === "premium" ? 3 : 2;
      const timeoutMs = Math.max(30_000, Math.min(30 * 60_000, asNumber(body.timeoutMs) ?? 10 * 60_000));
      const maxCostCents = Math.max(0, Math.round(asNumber(body.maxCostCents) ?? 0));
      const spec: Record<string, unknown> = {
        kind,
        width: dims.width,
        height: dims.height,
        fps: dims.fps,
        durationMs: dims.durationMs,
        threshold,
        maxAttempts,
        timeoutMs,
        maxCostCents,
        authorizeSpend: body.authorizeSpend === true,
        allowLocalFallback: true,
        requireVisionReview: false,
        ...(asString(body.providerId) ? { providerId: asString(body.providerId) } : {}),
        ...(asString(body.clientId) ? { clientId: asString(body.clientId) } : {}),
        ...(asString(body.campaignId) ? { campaignId: asString(body.campaignId) } : {}),
      };
      const rawName = asString(body.name).trim() || asString(merged.product).trim() || objective.split(/[.!?;\n]/)[0]!.trim();
      const nameWords = rawName.split(/\s+/).filter(Boolean);
      const name = (nameWords.length > 9 ? `${nameWords.slice(0, 9).join(" ")}…` : rawName).slice(0, 110) || "Nova criação";
      const runId = randomUUID();
      const jobId = randomUUID();
      const now = nowIso();
      const deadlineAt = new Date(Date.now() + timeoutMs).toISOString();
      await database.execute(sql`
        insert into ${sql.raw(T.runs)}
          (id, company_id, client_id, campaign_id, issue_id, project_id, name, brief, spec, status, current_stage, attempts, max_attempts, cost_cents, max_cost_cents, deadline_at, result, created_at, updated_at, started_at, finished_at)
        values
          (${runId}, ${companyId}, ${asString(body.clientId) || null}, ${asString(body.campaignId) || null}, null, null, ${name},
           ${JSON.stringify(merged)}::jsonb, ${JSON.stringify(spec)}::jsonb, ${"queued"}, ${"briefing"}, 0, ${maxAttempts}, 0, ${maxCostCents},
           ${deadlineAt}, null, ${now}, ${now}, null, null)
      `);
      const jobTimeoutMs = Math.min(30 * 60_000, timeoutMs + 30_000);
      const jobParams = { runId, brief: merged, spec, name };
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values
          (${jobId}, ${companyId}, null, null, null, null, ${"creative_production_run"}, ${"production.run"}, ${"queued"}, 0, ${"Criação com IA na fila"}, ${JSON.stringify(jobParams)}::jsonb,
           null, null, null, 0, 1, ${jobTimeoutMs}, false, null, ${now}, null, null, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.jobEvents)} (id, job_id, level, message, data, created_at)
        values (${randomUUID()}, ${jobId}, ${"info"}, ${"Criação com IA solicitada pela UI (briefing em linguagem natural)"}, ${JSON.stringify({ runId, kind, quality })}::jsonb, ${now})
      `);
      res.status(202).json({ runId, jobId, name, kind, quality, brief: merged, spec });
    }, res);
  });

  // -------------------------------------------------------------------------
  // Projects
  // -------------------------------------------------------------------------

  router.get("/creative/projects", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const conditions = [sql`company_id = ${companyId}`];
      if (asString(req.query.clientId)) conditions.push(sql`client_id = ${asString(req.query.clientId)}`);
      if (asString(req.query.campaignId)) conditions.push(sql`campaign_id = ${asString(req.query.campaignId)}`);
      if (asString(req.query.kind)) conditions.push(sql`kind = ${asString(req.query.kind)}`);
      if (asString(req.query.status)) conditions.push(sql`status = ${asString(req.query.status)}`);
      if (asString(req.query.search)) conditions.push(sql`name ilike ${`%${asString(req.query.search).slice(0, 100)}%`}`);
      const limit = Math.round(clamp(req.query.limit, 1, 200, 60));
      const where = sql.join(conditions, sql` and `);
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status,
               thumbnail_artifact_id, created_by, created_at, updated_at,
               coalesce(jsonb_array_length(document->'layers'), 0) as layer_count
        from ${sql.raw(T.projects)}
        where ${where}
        order by updated_at desc
        limit ${limit}
      `);
      res.json({ projects: rows.map((row) => mapProject(row, false)) });
    }, res);
  });

  router.post("/creative/projects", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const kinds = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
      const kind = kinds.includes(asString(body.kind)) ? asString(body.kind) : "image";
      const name = asString(body.name).trim().slice(0, 160) || "Novo projeto";
      const defaultDims: Record<string, [number, number, number, number]> = {
        image: [1080, 1080, 30, 1000],
        banner: [1200, 628, 30, 1000],
        ad: [1080, 1080, 30, 1000],
        carousel: [1080, 1350, 30, 1000],
        video: [1920, 1080, 30, 6000],
        story: [1080, 1920, 30, 5000],
        thumbnail: [1280, 720, 30, 1000],
      };
      const dims = defaultDims[kind] ?? defaultDims.image!;
      const width = Math.round(clamp(body.width, 16, 8192, dims[0]));
      const height = Math.round(clamp(body.height, 16, 8192, dims[1]));
      const fps = clamp(body.fps, 1, 60, dims[2]);
      const durationMs = Math.round(clamp(body.durationMs, 100, 30 * 60 * 1000, dims[3]));
      let palette: Record<string, string> | undefined;
      let brandName: string | undefined;
      let fonts: { heading?: string; body?: string } | undefined;
      try {
        const brandRows = await rowsOf(database, sql`select name, palette, fonts from ${sql.raw(T.brands)} where company_id = ${companyId} limit 1`);
        if (brandRows[0]) {
          const brandPalette = asRecord(brandRows[0].palette);
          palette = Object.fromEntries(Object.entries(brandPalette).filter(([, value]) => typeof value === "string")) as Record<string, string>;
          brandName = asString(brandRows[0].name) || undefined;
          const brandFonts = asRecord(brandRows[0].fonts);
          fonts = { heading: asString(brandFonts.heading) || undefined, body: asString(brandFonts.body) || undefined };
        }
      } catch {
        // Brand kit is optional; fall back to the default template palette.
      }
      const fallback = defaultStudioDocument({ name, kind, width, height, fps, durationMs, palette, brandName, fonts });
      const document = body.document !== undefined ? sanitizeStudioDocument(body.document, fallback) : fallback;
      const id = randomUUID();
      const now = nowIso();
      const version = 1;
      const sha256 = createHash("sha256").update(JSON.stringify(document)).digest("hex");
      await database.execute(sql`
        insert into ${sql.raw(T.projects)}
          (id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status, document, thumbnail_artifact_id, created_by, created_at, updated_at)
        values (${id}, ${companyId}, ${asString(body.clientId) || null}, ${asString(body.campaignId) || null}, ${name}, ${kind}, ${Number(document.width)}, ${Number(document.height)}, ${Number(document.fps)}, ${Number(document.durationMs)}, ${version}, ${"draft"}, ${JSON.stringify(document)}::jsonb, null, ${"studio-ui"}, ${now}, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.versions)} (id, project_id, company_id, version, document, sha256, summary, created_at)
        values (${randomUUID()}, ${id}, ${companyId}, ${version}, ${JSON.stringify(document)}::jsonb, ${sha256}, ${JSON.stringify({ ...documentSummary(document), note: "created" })}::jsonb, ${now})
      `);
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      res.status(201).json({ project: mapProject(rows[0]!, true) });
    }, res);
  });

  router.get("/creative/projects/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const versions = await rowsOf(database, sql`
        select id, version, sha256, summary, created_at from ${sql.raw(T.versions)}
        where project_id = ${id} and company_id = ${companyId}
        order by version desc limit 30
      `);
      res.json({
        project: mapProject(rows[0], true),
        versions: versions.map((version) => ({
          id: String(version.id),
          version: Number(version.version),
          sha256: String(version.sha256),
          summary: version.summary ?? {},
          createdAt: version.created_at instanceof Date ? version.created_at.toISOString() : String(version.created_at),
        })),
      });
    }, res);
  });

  router.put("/creative/projects/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const existingRows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      const existing = existingRows[0];
      if (!existing) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const currentDoc = asRecord(existing.document);
      const document = sanitizeStudioDocument(body.document ?? currentDoc, currentDoc);
      const name = asString(body.name).trim().slice(0, 160) || asString(document.name) || String(existing.name);
      document.name = name;
      const kind = asString(body.kind) || asString(document.kind) || String(existing.kind);
      const version = Number(existing.version ?? 1) + 1;
      const now = nowIso();
      const sha256 = createHash("sha256").update(JSON.stringify(document)).digest("hex");
      const note = asString(body.note).slice(0, 200) || "saved";
      const status = asString(body.status) && ["draft", "review", "rendered", "archived"].includes(asString(body.status))
        ? asString(body.status)
        : String(existing.status ?? "draft");
      await database.execute(sql`
        update ${sql.raw(T.projects)} set
          name = ${name},
          kind = ${kind},
          width = ${Number(document.width)},
          height = ${Number(document.height)},
          fps = ${Number(document.fps)},
          duration_ms = ${Number(document.durationMs)},
          version = ${version},
          status = ${status},
          document = ${JSON.stringify(document)}::jsonb,
          client_id = ${body.clientId !== undefined ? asString(body.clientId) || null : existing.client_id ?? null},
          campaign_id = ${body.campaignId !== undefined ? asString(body.campaignId) || null : existing.campaign_id ?? null},
          updated_at = ${now}
        where id = ${id} and company_id = ${companyId}
      `);
      if (body.snapshot !== false) {
        await database.execute(sql`
          insert into ${sql.raw(T.versions)} (id, project_id, company_id, version, document, sha256, summary, created_at)
          values (${randomUUID()}, ${id}, ${companyId}, ${version}, ${JSON.stringify(document)}::jsonb, ${sha256}, ${JSON.stringify({ ...documentSummary(document), note })}::jsonb, ${now})
        `);
      }
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      res.json({ project: mapProject(rows[0]!, true) });
    }, res);
  });

  router.delete("/creative/projects/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId ?? asRecord(req.body).companyId);
      const id = requireUuid(req.params.id, "projectId");
      const archive = asString(req.query.archive) === "true";
      if (archive) {
        const rows = await rowsOf(database, sql`
          update ${sql.raw(T.projects)} set status = 'archived', updated_at = ${nowIso()}
          where id = ${id} and company_id = ${companyId} returning id
        `);
        if (rows.length === 0) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
        res.json({ projectId: id, archived: true });
        return;
      }
      const rows = await rowsOf(database, sql`
        delete from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} returning id
      `);
      if (rows.length === 0) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      res.json({ projectId: id, deleted: true });
    }, res);
  });

  router.post("/creative/projects/:id/duplicate", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      const original = rows[0];
      if (!original) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const newId = randomUUID();
      const now = nowIso();
      const name = `${String(original.name).slice(0, 140)} (cópia)`;
      const document = { ...asRecord(original.document), name };
      const sha256 = createHash("sha256").update(JSON.stringify(document)).digest("hex");
      await database.execute(sql`
        insert into ${sql.raw(T.projects)}
          (id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status, document, thumbnail_artifact_id, created_by, created_at, updated_at)
        values (${newId}, ${companyId}, ${original.client_id ?? null}, ${original.campaign_id ?? null}, ${name}, ${String(original.kind)}, ${Number(original.width)}, ${Number(original.height)}, ${Number(original.fps)}, ${Number(original.duration_ms)}, 1, ${"draft"}, ${JSON.stringify(document)}::jsonb, null, ${"studio-ui"}, ${now}, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.versions)} (id, project_id, company_id, version, document, sha256, summary, created_at)
        values (${randomUUID()}, ${newId}, ${companyId}, 1, ${JSON.stringify(document)}::jsonb, ${sha256}, ${JSON.stringify({ ...documentSummary(document), note: `duplicated_from:${id}` })}::jsonb, ${now})
      `);
      const created = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${newId} and company_id = ${companyId} limit 1`);
      res.status(201).json({ project: mapProject(created[0]!, true) });
    }, res);
  });

  router.post("/creative/projects/:id/render", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const rows = await rowsOf(database, sql`select id from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const exportVideo = body.exportVideo === true || ["mp4", "webm", "mov"].includes(asString(body.format).toLowerCase());
      const params: Record<string, unknown> = {
        projectId: id,
        exportVideo,
        saveToLibrary: body.saveToLibrary !== false && exportVideo === false,
        ...(asString(body.format) ? { format: asString(body.format) } : {}),
        ...(asNumber(body.timeMs) !== undefined ? { timeMs: asNumber(body.timeMs) } : {}),
        ...(asNumber(body.scale) !== undefined ? { scale: asNumber(body.scale) } : {}),
        ...(asNumber(body.width) !== undefined ? { width: asNumber(body.width) } : {}),
        ...(asNumber(body.height) !== undefined ? { height: asNumber(body.height) } : {}),
        ...(asNumber(body.quality) !== undefined ? { quality: asNumber(body.quality) } : {}),
        ...(asNumber(body.fps) !== undefined ? { fps: asNumber(body.fps) } : {}),
        ...(asNumber(body.durationMs) !== undefined ? { durationMs: asNumber(body.durationMs) } : {}),
        ...(asString(body.filename) ? { filename: asString(body.filename) } : {}),
      };
      const jobId = randomUUID();
      const now = nowIso();
      const timeoutMs = exportVideo ? 20 * 60_000 : 6 * 60_000;
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values (${jobId}, ${companyId}, null, ${id}, null, null, ${"creative_studio_render"}, ${"studio.render"}, ${"queued"}, 0, ${"Na fila (Creative Studio)"}, ${JSON.stringify(params)}::jsonb, null, null, null, 0, 1, ${timeoutMs}, false, null, ${now}, null, null, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.jobEvents)} (id, job_id, level, message, data, created_at)
        values (${randomUUID()}, ${jobId}, ${"info"}, ${"Render enfileirado pelo Creative Studio (UI)"}, ${JSON.stringify({ projectId: id, exportVideo })}::jsonb, ${now})
      `);
      res.status(202).json({ jobId, status: "queued", projectId: id });
    }, res);
  });

  // -------------------------------------------------------------------------
  // Jobs (Studio render queue bridge)
  // -------------------------------------------------------------------------

  router.get("/creative/jobs/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const jobId = requireUuid(req.params.id, "jobId");
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.jobs)} where id = ${jobId} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Job do Creative Studio não encontrado.");
      res.json({ job: mapJob(rows[0]) });
    }, res);
  });

  router.post("/creative/jobs/:id/cancel", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const jobId = requireUuid(req.params.id, "jobId");
      const rows = await rowsOf(database, sql`select id, status from ${sql.raw(T.jobs)} where id = ${jobId} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Job do Creative Studio não encontrado.");
      const now = nowIso();
      await database.execute(sql`
        update ${sql.raw(T.jobs)} set cancel_requested = true,
          status = case when status = 'queued' then 'canceled' else status end,
          finished_at = case when status = 'queued' then ${now} else finished_at end,
          error = case when status = 'queued' then ${"Cancelado pelo usuário"} else error end,
          error_code = case when status = 'queued' then ${"job_canceled"} else error_code end,
          updated_at = ${now}
        where id = ${jobId} and company_id = ${companyId}
      `);
      res.json({ jobId, cancelRequested: true });
    }, res);
  });

  // -------------------------------------------------------------------------
  // Asset Library (read/approval + content streaming)
  // -------------------------------------------------------------------------

  router.get("/creative/assets", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const conditions = [sql`company_id = ${companyId}`];
      if (asString(req.query.clientId)) conditions.push(sql`client_id = ${asString(req.query.clientId)}`);
      if (asString(req.query.campaignId)) conditions.push(sql`campaign_id = ${asString(req.query.campaignId)}`);
      if (asString(req.query.kind)) conditions.push(sql`kind = ${asString(req.query.kind)}`);
      if (asString(req.query.status)) conditions.push(sql`status = ${asString(req.query.status)}`);
      if (asString(req.query.approved) === "true") conditions.push(sql`approved = true`);
      if (asString(req.query.approved) === "false") conditions.push(sql`approved = false`);
      if (asString(req.query.search)) conditions.push(sql`(name ilike ${`%${asString(req.query.search).slice(0, 100)}%`} or coalesce(description, '') ilike ${`%${asString(req.query.search).slice(0, 100)}%`})`);
      const limit = Math.round(clamp(req.query.limit, 1, 400, 120));
      const where = sql.join(conditions, sql` and `);
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type,
               byte_size, sha256, width, height, duration_ms, metadata, provenance, license, version, approved,
               created_by, created_at, updated_at
        from ${sql.raw(T.assets)}
        where ${where}
        order by updated_at desc
        limit ${limit}
      `);
      res.json({ assets: rows.map(mapAsset) });
    }, res);
  });

  router.get("/creative/assets/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const assetId = requireUuid(req.params.id, "assetId");
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type,
               byte_size, sha256, width, height, duration_ms, metadata, provenance, license, version, approved,
               created_by, created_at, updated_at
        from ${sql.raw(T.assets)} where id = ${assetId} and company_id = ${companyId} limit 1
      `);
      if (!rows[0]) throw new SquadiaError(404, "Ativo não encontrado.");
      const versions = await rowsOf(database, sql`
        select id, version, sha256, byte_size, provenance, license, created_at
        from ${sql.raw(T.assetVersions)}
        where asset_id = ${assetId} and company_id = ${companyId}
        order by version desc limit 50
      `);
      res.json({
        asset: mapAsset(rows[0]),
        versions: versions.map((version) => ({
          id: String(version.id),
          version: Number(version.version),
          sha256: String(version.sha256),
          byteSize: Number(version.byte_size ?? 0),
          provenance: version.provenance ?? {},
          license: version.license ?? {},
          createdAt: version.created_at instanceof Date ? version.created_at.toISOString() : String(version.created_at),
        })),
      });
    }, res);
  });

  router.patch("/creative/assets/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const assetId = requireUuid(req.params.id, "assetId");
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type,
               byte_size, sha256, width, height, duration_ms, metadata, provenance, license, version, approved,
               created_by, created_at, updated_at
        from ${sql.raw(T.assets)} where id = ${assetId} and company_id = ${companyId} limit 1
      `);
      const existing = rows[0];
      if (!existing) throw new SquadiaError(404, "Ativo não encontrado.");
      const action = asString(body.action) || "update";
      const now = nowIso();
      let status = String(existing.status);
      let approved = existing.approved === true;
      if (action === "approve") {
        status = "approved";
        approved = true;
      } else if (action === "archive") {
        status = "archived";
        approved = false;
      } else if (typeof body.approved === "boolean") {
        approved = body.approved;
        status = body.approved ? "approved" : status === "approved" ? "draft" : status;
      }
      if (asString(body.status) && ["draft", "approved", "archived"].includes(asString(body.status)) && action === "update") {
        status = asString(body.status);
        approved = status === "approved" ? true : status === "archived" ? false : approved;
      }
      const name = asString(body.name)?.trim().slice(0, 180) || String(existing.name);
      const description = body.description !== undefined ? asString(body.description).slice(0, 4000) || null : existing.description ?? null;
      const tags = Array.isArray(body.tags)
        ? [...new Set(body.tags.map((tag) => String(tag ?? "").trim().toLowerCase()).filter((tag) => tag.length > 0).slice(0, 50))]
        : existing.tags ?? [];
      const license = body.license && typeof body.license === "object" ? { ...asRecord(existing.license), ...asRecord(body.license) } : existing.license ?? {};
      const provenance = body.provenance && typeof body.provenance === "object" ? { ...asRecord(existing.provenance), ...asRecord(body.provenance) } : existing.provenance ?? {};
      const metadata = body.metadata && typeof body.metadata === "object" ? { ...asRecord(existing.metadata), ...asRecord(body.metadata) } : existing.metadata ?? {};
      await database.execute(sql`
        update ${sql.raw(T.assets)} set
          name = ${name}, description = ${description}, tags = ${JSON.stringify(tags)}::jsonb,
          status = ${status}, approved = ${approved},
          license = ${JSON.stringify(cleanJson(stripUnsafeKeys(license)))}::jsonb,
          provenance = ${JSON.stringify(cleanJson(stripUnsafeKeys(provenance)))}::jsonb,
          metadata = ${JSON.stringify(cleanJson(stripUnsafeKeys(metadata)))}::jsonb,
          updated_at = ${now}
        where id = ${assetId} and company_id = ${companyId}
      `);
      const updated = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type,
               byte_size, sha256, width, height, duration_ms, metadata, provenance, license, version, approved,
               created_by, created_at, updated_at
        from ${sql.raw(T.assets)} where id = ${assetId} and company_id = ${companyId} limit 1
      `);
      res.json({ asset: mapAsset(updated[0]!) });
    }, res);
  });

  router.get("/creative/assets/:id/content", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const assetId = requireUuid(req.params.id, "assetId");
      const rows = await rowsOf(database, sql`
        select file_path, content_type, filename from ${sql.raw(T.assets)}
        where id = ${assetId} and company_id = ${companyId} limit 1
      `);
      if (!rows[0]) throw new SquadiaError(404, "Ativo não encontrado.");
      const row = rows[0];
      await sendStoredFile(res, String(row.file_path), String(row.content_type || "application/octet-stream"), String(row.filename || "asset"));
    }, res);
  });

  // -------------------------------------------------------------------------
  // Artifact content streaming (renders / pipeline deliveries)
  // -------------------------------------------------------------------------

  router.get("/creative/artifacts/:id/content", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const artifactId = requireUuid(req.params.id, "artifactId");
      const rows = await rowsOf(database, sql`
        select file_path, content_type, filename from ${sql.raw(T.artifacts)}
        where id = ${artifactId} and company_id = ${companyId} limit 1
      `);
      if (!rows[0]) throw new SquadiaError(404, "Artefato não encontrado.");
      const row = rows[0];
      await sendStoredFile(res, String(row.file_path), String(row.content_type || "application/octet-stream"), String(row.filename || "artifact"));
    }, res);
  });

  // -------------------------------------------------------------------------
  // Production pipeline runs & visual reviews
  // -------------------------------------------------------------------------

  router.get("/creative/runs", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const conditions = [sql`company_id = ${companyId}`];
      if (asString(req.query.status)) conditions.push(sql`status = ${asString(req.query.status)}`);
      if (asString(req.query.issueId)) {
        const issueId = requireUuid(req.query.issueId, "issueId");
        conditions.push(sql`issue_id = ${issueId}`);
      }
      const limit = Math.round(clamp(req.query.limit, 1, 100, 40));
      const where = sql.join(conditions, sql` and `);
      const rows = await rowsOf(database, sql`
        select * from ${sql.raw(T.runs)} where ${where} order by created_at desc limit ${limit}
      `);
      res.json({ runs: rows.map(mapRun) });
    }, res);
  });

  router.get("/creative/runs/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const runId = requireUuid(req.params.id, "runId");
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.runs)} where id = ${runId} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Execução de produção não encontrada.");
      const steps = await rowsOf(database, sql`
        select * from ${sql.raw(T.steps)} where run_id = ${runId} and company_id = ${companyId} order by started_at asc limit 300
      `);
      res.json({ run: mapRun(rows[0]), steps: steps.map(mapStep) });
    }, res);
  });

  router.delete("/creative/runs/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId ?? asRecord(req.body).companyId);
      const runId = requireUuid(req.params.id, "runId");
      const rows = await rowsOf(database, sql`
        delete from ${sql.raw(T.runs)} where id = ${runId} and company_id = ${companyId} returning id, project_id
      `);
      if (!rows[0]) throw new SquadiaError(404, "Criação não encontrada.");
      const projectId = typeof rows[0].project_id === "string" ? rows[0].project_id : null;
      if (projectId && UUID_RE.test(projectId)) {
        await database.execute(sql`delete from ${sql.raw(T.projects)} where id = ${projectId} and company_id = ${companyId}`).catch(() => undefined);
      }
      await database.execute(sql`delete from ${sql.raw(T.jobs)} where company_id = ${companyId} and params->>'runId' = ${runId}`).catch(() => undefined);
      res.json({ runId, deleted: true });
    }, res);
  });

  router.get("/creative/reviews", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const limit = Math.round(clamp(req.query.limit, 1, 100, 30));
      const rows = await rowsOf(database, sql`
        select id, company_id, artifact_id, scene_id, score, passed, threshold, rubric, critical_failures, evidence, methods, created_at
        from ${sql.raw(T.visualReviews)}
        where company_id = ${companyId}
        order by created_at desc limit ${limit}
      `);
      res.json({
        reviews: rows.map((row) => ({
          id: String(row.id),
          artifactId: row.artifact_id ?? null,
          sceneId: row.scene_id ?? null,
          score: Number(row.score ?? 0),
          passed: row.passed === true,
          threshold: Number(row.threshold ?? 85),
          rubric: row.rubric ?? {},
          criticalFailures: row.critical_failures ?? [],
          methods: row.methods ?? {},
          createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        })),
      });
    }, res);
  });
}
