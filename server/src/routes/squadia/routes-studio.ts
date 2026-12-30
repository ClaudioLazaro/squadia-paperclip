import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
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
  memories: `${NAMESPACE}.creative_memory_items`,
  videoAnalyses: `${NAMESPACE}.creative_video_analyses`,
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

function resolveCreativeDataDir(): string {
  const custom = process.env.SQUADIA_CREATIVE_DATA_DIR?.trim();
  if (custom) return path.resolve(custom);
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "com.squadia.desktop", "creative-engine");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "com.squadia.desktop", "creative-engine");
  }
  const xdg = process.env.XDG_DATA_HOME?.trim() ? process.env.XDG_DATA_HOME.trim() : path.join(os.homedir(), ".local", "share");
  return path.join(xdg, "com.squadia.desktop", "creative-engine");
}

function safePathSegment(value: string, fallback: string): string {
  const cleaned = String(value ?? "").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return cleaned || fallback;
}

function mapMemory(row: Record<string, unknown>): Record<string, unknown> {
  const scopeRaw = String(row.scope ?? "campaign");
  const scope = scopeRaw === "company" || scopeRaw === "client" ? scopeRaw : "campaign";
  const tags = Array.isArray(row.tags) ? row.tags : [];
  const sharedWith = Array.isArray(row.shared_with) ? row.shared_with : [];
  const referenceAssetIds = Array.isArray(row.reference_asset_ids) ? row.reference_asset_ids : [];
  return {
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id ?? null,
    campaignId: row.campaign_id ?? null,
    kind: String(row.kind ?? "other"),
    name: String(row.name ?? ""),
    description: row.description ?? null,
    tags,
    scope,
    sharedWith,
    assetId: row.asset_id ?? null,
    referenceAssetIds,
    content: row.content ?? {},
    status: String(row.status ?? "active"),
    approved: row.approved !== false,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function memoryVisible(row: Record<string, unknown>, clientId: string | null, campaignId: string | null): boolean {
  if (String(row.status ?? "active") !== "active" || row.approved === false) return false;
  const shared = new Set((Array.isArray(row.shared_with) ? row.shared_with : []).map(String));
  if (clientId && (shared.has(clientId) || shared.has(`client:${clientId}`))) return true;
  if (campaignId && shared.has(`campaign:${campaignId}`)) return true;
  const scope = String(row.scope ?? "campaign");
  if (scope === "company") return true;
  if (!clientId || String(row.client_id ?? "") !== clientId) return false;
  if (scope === "client") return true;
  return Boolean(campaignId) && String(row.campaign_id ?? "") === campaignId;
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

function mapVideoAnalysis(row: Record<string, unknown>): Record<string, unknown> {
  const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  const asJson = (value: unknown): unknown => {
    if (value && typeof value === "object") return value;
    if (typeof value === "string") { try { return JSON.parse(value); } catch { return {}; } }
    return {};
  };
  const artifacts = asJson(row.artifacts) as Record<string, unknown>;
  const summary = asJson(row.summary) as Record<string, unknown>;
  const knowledge = asJson(row.knowledge) as Record<string, unknown>;
  const semanticRaw = asJson(row.semantic) as Record<string, unknown>;
  const shots = Array.isArray(knowledge.shots) ? knowledge.shots : (Array.isArray(summary.shots) ? summary.shots : []);
  const evidence = Array.isArray(knowledge.evidence) ? knowledge.evidence : [];
  const inferences = Array.isArray(knowledge.inferences) ? knowledge.inferences : [];
  return {
    analysisId: String(row.id),
    id: String(row.id),
    companyId: String(row.company_id),
    clientId: row.client_id ?? null,
    campaignId: row.campaign_id ?? null,
    sourceAssetId: row.source_asset_id ?? null,
    sourceArtifactId: row.source_artifact_id ?? null,
    sourceSha256: String(row.source_sha256 ?? ""),
    sourceFilename: String(row.source_filename ?? ""),
    sourceContentType: String(row.source_content_type ?? "video/mp4"),
    durationMs: row.duration_ms ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    fps: row.fps ?? null,
    kind: String(row.kind ?? "analysis"),
    status: String(row.status ?? "queued"),
    language: String(row.language ?? "pt"),
    summary,
    knowledge,
    verdict: (knowledge.verdict ?? summary.verdict ?? null) as Record<string, unknown> | null,
    shots: shots as Array<Record<string, unknown>>,
    narrative: (knowledge.narrative ?? summary.narrative ?? null) as Record<string, unknown> | null,
    cast: (knowledge.cast ?? summary.cast ?? null) as Record<string, unknown> | null,
    audio: (knowledge.audio ?? summary.audio ?? null) as Record<string, unknown> | null,
    creativeGuidance: (knowledge.creativeGuidance ?? summary.creativeGuidance ?? null) as Record<string, unknown> | null,
    evidence: evidence as Array<Record<string, unknown>>,
    inferences: inferences as Array<Record<string, unknown>>,
    packageDir: row.package_dir ?? null,
    semantic: {
      status: String(semanticRaw.status ?? "not_requested"),
      providerId: semanticRaw.providerId ?? null,
      model: semanticRaw.model ?? null,
      appliedToReaVideo: semanticRaw.appliedToReaVideo === true,
      overview: semanticRaw.overview ?? null,
      techniques: semanticRaw.techniques ?? [],
      originalScenePrompts: semanticRaw.originalScenePrompts ?? [],
    },
    limitations: asArray(row.limitations),
    videoMdAssetId: row.video_md_asset_id ?? null,
    breakdownAssetId: row.breakdown_asset_id ?? null,
    reportAssetId: row.report_asset_id ?? artifacts.reportAssetId ?? null,
    storyboardAssetId: row.storyboard_asset_id ?? null,
    timelineAssetId: row.timeline_asset_id ?? null,
    keyframes: asArray(row.keyframes),
    artifacts,
    memoryId: artifacts.memoryId ?? null,
    providerIds: asArray(row.provider_ids),
    costCents: Number(row.cost_cents ?? 0),
    error: row.error ?? null,
    errorCode: row.error_code ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? ""),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at ?? ""),
    completedAt: row.completed_at ? (row.completed_at instanceof Date ? row.completed_at.toISOString() : String(row.completed_at)) : null,
  };
}

function videoAnalysisHasTableError(err: unknown): boolean {
  return isTableMissing(err);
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

async function enqueueCreativeJob(
  database: Db,
  input: { companyId: string; projectId?: string | null; toolName: string; kind: string; params: Record<string, unknown>; timeoutMs: number; label: string },
): Promise<string> {
  const jobId = randomUUID();
  const now = nowIso();
  await database.execute(sql`
    insert into ${sql.raw(T.jobs)}
      (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
    values
      (${jobId}, ${input.companyId}, null, ${input.projectId ?? null}, null, null, ${input.toolName}, ${input.kind}, ${"queued"}, 0, ${input.label}, ${JSON.stringify(input.params)}::jsonb,
       null, null, null, 0, 1, ${input.timeoutMs}, false, null, ${now}, null, null, ${now})
  `);
  return jobId;
}

async function resolveHyperframesGsapPath(): Promise<string | null> {
  const base = path.join(resolveCreativeDataDir(), "components", "hyperframes");
  const dirs = await readdir(base, { withFileTypes: true }).catch(() => []);
  for (const dir of dirs.filter((d) => d.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const candidate = path.join(base, dir.name, "node_modules", "gsap", "dist", "gsap.min.js");
    const info = await stat(candidate).catch(() => null);
    if (info?.isFile()) return candidate;
  }
  return null;
}

async function resolveHyperframesCoreRuntimePath(): Promise<string | null> {
  const base = path.join(resolveCreativeDataDir(), "components", "hyperframes");
  const dirs = await readdir(base, { withFileTypes: true }).catch(() => []);
  for (const dir of dirs.filter((d) => d.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const candidates = [
      path.join(base, dir.name, "node_modules", "@hyperframes", "core", "dist", "hyperframe.runtime.iife.js"),
      path.join(base, dir.name, "node_modules", "@hyperframes", "player", "dist", "hyperframe.runtime.iife.js"),
    ];
    for (const candidate of candidates) {
      const info = await stat(candidate).catch(() => null);
      if (info?.isFile()) return candidate;
    }
  }
  return null;
}

const THREE_RUNTIME_FILENAME = "squadia-three-runtime.min.js";
const THREE_RUNTIME_ASSET = "assets/vendor/three/squadia-three-runtime.min.js";
const THREE_PREVIEW_CSP = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const THREE_FONT_FILES = new Set(["Poppins-Bold.ttf", "Poppins-SemiBold.ttf", "Poppins-Regular.ttf"]);

async function firstExistingFile(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const info = await stat(candidate).catch(() => null);
    if (info?.isFile()) return candidate;
  }
  return null;
}

async function firstExistingDir(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const info = await stat(candidate).catch(() => null);
    if (info?.isDirectory()) return candidate;
  }
  return null;
}

function workspacePluginCandidates(...rel: string[]): string[] {
  const cwd = process.cwd();
  return [
    path.join(cwd, "packages", "plugins", "plugin-squadia-creative-engine", ...rel),
    path.join(cwd, "paperclip", "packages", "plugins", "plugin-squadia-creative-engine", ...rel),
    path.join(cwd, "..", "packages", "plugins", "plugin-squadia-creative-engine", ...rel),
  ];
}

async function resolveThreeRuntimePath(): Promise<string | null> {
  const dataDir = resolveCreativeDataDir();
  return firstExistingFile([
    path.join(dataDir, "studio", "three", THREE_RUNTIME_FILENAME),
    ...workspacePluginCandidates("dist", "three", THREE_RUNTIME_FILENAME),
  ]);
}

async function resolveThreeFontsDir(): Promise<string | null> {
  const dataDir = resolveCreativeDataDir();
  return firstExistingDir([
    path.join(dataDir, "studio", "three", "fonts"),
    ...workspacePluginCandidates("dist", "fonts"),
    ...workspacePluginCandidates("assets", "fonts"),
  ]);
}

async function resolveThreeDecoderDir(sub: "draco" | "basis"): Promise<string | null> {
  const dataDir = resolveCreativeDataDir();
  return firstExistingDir([
    path.join(dataDir, "studio", "three", sub),
    ...workspacePluginCandidates("dist", "three", sub),
  ]);
}

function safeThreeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

async function readThreeAssetsData(database: Db, companyId: string, scene: Record<string, unknown>): Promise<{ assets: Record<string, { base64: string; contentType: string }>; warnings: string[] }> {
  const assets: Record<string, { base64: string; contentType: string }> = {};
  const warnings: string[] = [];
  const refs = Array.isArray(scene.assets) ? scene.assets : [];
  let total = 0;
  for (const entry of refs) {
    const ref = asRecord(entry);
    const rel = asString(ref.path);
    const assetId = asString(ref.assetId);
    if (!rel || !rel.startsWith("assets/") || rel.includes("..") || rel.includes("\0")) { warnings.push(`Caminho de ativo inválido ignorado: ${rel || "(vazio)"}`); continue; }
    if (!assetId || !UUID_RE.test(assetId)) { warnings.push(`Ativo ${rel} sem assetId válido; não injetado no preview.`); continue; }
    const rows = await rowsOf(database, sql`
      select id, company_id, content_type, file_path, status from ${sql.raw(T.assets)}
      where id = ${assetId} and company_id = ${companyId} limit 1
    `);
    const asset = rows[0];
    if (!asset) { warnings.push(`Ativo ${rel} não encontrado na biblioteca da empresa.`); continue; }
    if (asset.status === "archived") { warnings.push(`Ativo ${rel} está arquivado e não foi injetado.`); continue; }
    const filePath = String(asset.file_path ?? "");
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile()) { warnings.push(`Arquivo do ativo ${rel} não encontrado no disco.`); continue; }
    if (info.size > 64 * 1024 * 1024) throw new SquadiaError(413, `Ativo ${rel} excede 64 MB para preview embarcado.`);
    total += info.size;
    if (total > 128 * 1024 * 1024) throw new SquadiaError(413, "Ativos da cena excedem 128 MB no preview embarcado.");
    const bytes = await readFile(filePath);
    let contentType = String(asset.content_type || "application/octet-stream");
    if (contentType === "application/octet-stream") {
      const lower = (String(asset.file_path || rel)).toLowerCase();
      if (lower.endsWith(".glb")) contentType = "model/gltf-binary";
      else if (lower.endsWith(".gltf")) contentType = "model/gltf+json";
      else if (lower.endsWith(".hdr")) contentType = "image/vnd.radiance";
      else if (lower.endsWith(".png")) contentType = "image/png";
      else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) contentType = "image/jpeg";
      else if (lower.endsWith(".webp")) contentType = "image/webp";
      else if (lower.endsWith(".svg")) contentType = "image/svg+xml";
    }
    assets[rel] = { base64: bytes.toString("base64"), contentType };
  }
  return { assets, warnings };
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
      if (body.script !== undefined) merged.script = asString(body.script).slice(0, 6000) || undefined;
      if (body.narrationScript !== undefined) merged.narrationScript = asString(body.narrationScript).slice(0, 6000) || undefined;
      if (body.references !== undefined) merged.references = stringArrayFrom(body.references);
      merged.objective = objective;

      const allowedKinds = ["image", "banner", "ad", "carousel", "video", "story", "thumbnail"];
      const requestedKind = asString(body.kind);
      const priorKind = asString(priorSpec.kind);
      const kind = allowedKinds.includes(requestedKind)
        ? requestedKind
        : adjustmentOfRunId && allowedKinds.includes(priorKind)
          ? priorKind
          : inferCreativeKind(`${objective} ${asString(merged.product)} ${asString(merged.offer)}`);
      const priorHasDims = adjustmentOfRunId
        && !allowedKinds.includes(requestedKind)
        && Number.isFinite(Number(priorSpec.width))
        && Number.isFinite(Number(priorSpec.height));
      const dims = priorHasDims
        ? {
            width: Math.max(16, Math.min(8192, Math.round(Number(priorSpec.width)))),
            height: Math.max(16, Math.min(8192, Math.round(Number(priorSpec.height)))),
            fps: Math.max(1, Math.min(60, Math.round(Number(priorSpec.fps) || 30))),
            durationMs: Math.max(200, Math.min(60_000, Math.round(Number(priorSpec.durationMs) || 5000))),
          }
        : kindDimensions(kind, objective);
      const qualityRaw = asString(body.quality) || asString(priorSpec.quality) || "standard";
      const quality = ["draft", "standard", "high", "premium"].includes(qualityRaw) ? qualityRaw : "standard";
      const threshold = quality === "draft" ? 85 : quality === "premium" ? 91 : quality === "high" ? 90 : 88;
      const maxAttempts = quality === "draft" ? 1 : quality === "premium" ? 3 : 2;
      const timeoutMs = Math.max(30_000, Math.min(30 * 60_000, asNumber(body.timeoutMs) ?? asNumber(priorSpec.timeoutMs) ?? 10 * 60_000));
      const maxCostCents = Math.max(0, Math.round(asNumber(body.maxCostCents) ?? asNumber(body.budgetCents) ?? asNumber(priorSpec.maxCostCents) ?? 0));
      const referenceAssetIds = stringArrayFrom(body.referenceAssetIds ?? providedBrief.referenceAssetIds ?? priorBrief.referenceAssetIds ?? priorSpec.referenceAssetIds);
      const memoryIds = stringArrayFrom(body.memoryIds ?? providedBrief.memoryIds ?? priorBrief.memoryIds ?? priorSpec.memoryIds);
      const referenceAnalysisIdRaw = asString(body.referenceAnalysisId).trim() || asString(priorSpec.referenceAnalysisId).trim();
      let referenceAnalysisId: string | null = null;
      if (referenceAnalysisIdRaw) {
        referenceAnalysisId = requireUuid(referenceAnalysisIdRaw, "referenceAnalysisId");
        const analysisRows = await rowsOf(database, sql`
          select id, company_id, client_id, campaign_id, status from ${sql.raw(T.videoAnalyses)} where id = ${referenceAnalysisId} and company_id = ${companyId} limit 1
        `);
        const analysis = analysisRows[0];
        if (!analysis) throw new SquadiaError(404, "Análise audiovisual de referência não encontrada.");
        if (analysis.status !== "succeeded") throw new SquadiaError(409, "A análise audiovisual de referência ainda não foi concluída.");
        const clientId = asString(body.clientId).trim();
        const campaignId = asString(body.campaignId).trim();
        if (analysis.client_id && String(analysis.client_id) !== clientId) {
          throw new SquadiaError(403, "A análise de referência pertence a outro cliente e não pode orientar esta produção.");
        }
        if (analysis.campaign_id && String(analysis.campaign_id) !== campaignId) {
          throw new SquadiaError(403, "A análise de referência pertence a outra campanha e não pode orientar esta produção.");
        }
      }
      const videoModeRaw = asString(body.videoMode) || asString(priorSpec.videoMode);
      const videoMode = ["auto", "generative", "programmatic", "hybrid"].includes(videoModeRaw) ? videoModeRaw : undefined;
      const renderEngineRaw = asString(body.renderEngine) || asString(priorSpec.renderEngine);
      const renderEngine = ["auto", "studio", "hyperframes"].includes(renderEngineRaw) ? renderEngineRaw : undefined;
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
        quality,
        authorizeSpend: body.authorizeSpend === true || (adjustmentOfRunId && priorSpec.authorizeSpend === true && body.authorizeSpend !== false),
        allowLocalFallback: body.allowLocalFallback === false ? false : true,
        requireVisionReview: quality === "premium",
        ...(videoMode ? { videoMode } : {}),
        ...(renderEngine ? { renderEngine } : {}),
        ...(body.requireGenerative === true || priorSpec.requireGenerative === true ? { requireGenerative: true } : {}),
        ...(referenceAssetIds.length > 0 ? { referenceAssetIds: referenceAssetIds.slice(0, 20) } : {}),
        ...(memoryIds.length > 0 ? { memoryIds: memoryIds.slice(0, 20) } : {}),
        ...(referenceAnalysisId ? { referenceAnalysisId } : {}),
        ...(adjustmentOfRunId ? { editOfRunId: adjustmentOfRunId, editInstruction: promptInput.slice(0, 2000) } : {}),
        ...(asString(body.providerId) || asString(priorSpec.providerId) ? { providerId: asString(body.providerId) || asString(priorSpec.providerId) } : {}),
        ...(asString(body.model) ? { model: asString(body.model).slice(0, 160) } : {}),
        ...(asString(body.clientId) || asString(priorSpec.clientId) ? { clientId: asString(body.clientId) || asString(priorSpec.clientId) } : {}),
        ...(asString(body.campaignId) || asString(priorSpec.campaignId) ? { campaignId: asString(body.campaignId) || asString(priorSpec.campaignId) } : {}),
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

  router.post("/creative/projects/:id/restore", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const targetVersion = Math.round(asNumber(body.version) ?? NaN);
      if (!Number.isFinite(targetVersion) || targetVersion < 1) throw new SquadiaError(400, "Informe version (inteiro >= 1).");
      const projectRows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      const project = projectRows[0];
      if (!project) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const versionRows = await rowsOf(database, sql`
        select * from ${sql.raw(T.versions)} where project_id = ${id} and company_id = ${companyId} and version = ${targetVersion} limit 1
      `);
      const target = versionRows[0];
      if (!target) throw new SquadiaError(404, "Versão do projeto não encontrada.");
      const document = asRecord(target.document);
      const newVersion = Number(project.version ?? 1) + 1;
      const now = nowIso();
      const sha256 = createHash("sha256").update(JSON.stringify(document)).digest("hex");
      await database.execute(sql`
        update ${sql.raw(T.projects)} set
          name = ${asString(document.name) || String(project.name)},
          kind = ${asString(document.kind) || String(project.kind)},
          width = ${Number(document.width ?? project.width)},
          height = ${Number(document.height ?? project.height)},
          fps = ${Number(document.fps ?? project.fps)},
          duration_ms = ${Number(document.durationMs ?? project.duration_ms)},
          version = ${newVersion},
          status = ${"draft"},
          document = ${JSON.stringify(document)}::jsonb,
          updated_at = ${now}
        where id = ${id} and company_id = ${companyId}
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.versions)} (id, project_id, company_id, version, document, sha256, summary, created_at)
        values (${randomUUID()}, ${id}, ${companyId}, ${newVersion}, ${JSON.stringify(document)}::jsonb, ${sha256}, ${JSON.stringify({ ...documentSummary(document), note: `restore:v${targetVersion}` })}::jsonb, ${now})
      `);
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      res.json({ project: mapProject(rows[0]!, true), restoredFromVersion: targetVersion });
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

  router.post("/creative/assets", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const rawData = asString(body.dataBase64).replace(/^data:[^;]+;base64,/i, "").trim();
      if (!rawData) throw new SquadiaError(400, "Envie o arquivo como dataBase64.");
      let bytes: Buffer;
      try {
        bytes = Buffer.from(rawData, "base64");
      } catch {
        throw new SquadiaError(400, "Arquivo base64 inválido.");
      }
      if (bytes.length === 0) throw new SquadiaError(400, "Arquivo vazio.");
      const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
      if (bytes.length > MAX_UPLOAD_BYTES) throw new SquadiaError(413, "Referência excede o limite de 20 MB.");
      const originalFilename = path.basename(asString(body.filename) || "referencia.png").replace(/[^\w.\- ]+/g, "-").slice(0, 160) || "referencia.png";
      const ext = path.extname(originalFilename).toLowerCase() || ".png";
      const allowed = new Map<string, string>([
        [".png", "image/png"],
        [".jpg", "image/jpeg"],
        [".jpeg", "image/jpeg"],
        [".webp", "image/webp"],
        [".gif", "image/gif"],
        [".mp4", "video/mp4"],
        [".webm", "video/webm"],
      ]);
      const contentType = allowed.get(ext) ?? "";
      if (!contentType) throw new SquadiaError(400, "Formato não suportado para referência. Use PNG, JPEG, WebP, GIF, MP4 ou WebM.");
      const kindRaw = asString(body.kind).trim().toLowerCase().replace(/[_\s]+/g, "-") || "reference";
      const allowedKinds = ["brand-kit", "design-tokens", "product-photo", "character", "moodboard", "style", "3d-model", "texture", "material", "font", "logo", "icon", "graphic", "template", "editable-project", "prompt", "mask", "composition-reference", "reference", "image", "video", "audio", "document", "other"];
      const kind = allowedKinds.includes(kindRaw) ? kindRaw : "reference";
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const name = (asString(body.name).trim() || path.basename(originalFilename, ext)).slice(0, 180) || "Referência";
      const description = asString(body.description).trim().slice(0, 4000) || null;
      const tags = Array.isArray(body.tags)
        ? [...new Set(body.tags.map((tag) => String(tag ?? "").trim().toLowerCase()).filter(Boolean).slice(0, 40))]
        : [];
      const requestedStatus = asString(body.status);
      const approved = requestedStatus === "approved" || (requestedStatus !== "draft" && body.approved !== false);
      const status = approved ? "approved" : "draft";
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const slug = safePathSegment(name.toLowerCase(), "asset");
      const storedName = `${slug}-${sha256.slice(0, 12)}${ext}`;
      const dir = path.join(
        resolveCreativeDataDir(),
        "assets",
        safePathSegment(companyId, "company"),
        safePathSegment(clientId ?? "no-client", "no-client"),
        safePathSegment(campaignId ?? "no-campaign", "no-campaign"),
      );
      await mkdir(dir, { recursive: true });
      const storedPath = path.join(dir, storedName);
      await writeFile(storedPath, bytes);
      let width: number | null = null;
      let height: number | null = null;
      if (contentType.startsWith("image/")) {
        try {
          const meta = await sharp(bytes).metadata();
          width = meta.width ?? null;
          height = meta.height ?? null;
        } catch {
          // dimensions best effort
        }
      }
      const id = randomUUID();
      const now = nowIso();
      const license = cleanJson(stripUnsafeKeys({
        type: "user-upload",
        holder: null,
        url: null,
        restrictions: null,
        commercialUse: null,
        attributionRequired: null,
        ...(asRecord(body.license)),
      }));
      const metadata = cleanJson(stripUnsafeKeys({
        uploadedFrom: "studio-ui",
        mediaType: contentType.startsWith("video/") ? "video" : "image",
        ...(asRecord(body.metadata)),
      }));
      const provenance = cleanJson(stripUnsafeKeys({
        source: "studio-upload",
        originalFilename,
        sha256,
        uploadedAt: now,
        ...(asRecord(body.provenance)),
      }));
      await database.execute(sql`
        insert into ${sql.raw(T.assets)}
          (id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type, byte_size, sha256, file_path, width, height, duration_ms, metadata, provenance, license, version, parent_id, approved, created_by, created_at, updated_at)
        values
          (${id}, ${companyId}, ${clientId}, ${campaignId}, ${kind}, ${name}, ${description}, ${JSON.stringify(tags)}::jsonb, ${status}, ${originalFilename}, ${contentType}, ${bytes.length}, ${sha256}, ${storedPath}, ${width}, ${height}, null, ${JSON.stringify(metadata)}::jsonb, ${JSON.stringify(provenance)}::jsonb, ${JSON.stringify(license)}::jsonb, 1, null, ${approved}, ${"studio-ui"}, ${now}, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.assetVersions)} (id, asset_id, company_id, version, file_path, sha256, byte_size, provenance, license, created_at)
        values (${randomUUID()}, ${id}, ${companyId}, 1, ${storedPath}, ${sha256}, ${bytes.length}, ${JSON.stringify(provenance)}::jsonb, ${JSON.stringify(license)}::jsonb, ${now})
      `);
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, kind, name, description, tags, status, filename, content_type,
               byte_size, sha256, width, height, duration_ms, metadata, provenance, license, version, approved,
               created_by, created_at, updated_at
        from ${sql.raw(T.assets)} where id = ${id} and company_id = ${companyId} limit 1
      `);
      res.status(201).json({ asset: mapAsset(rows[0]!) });
    }, res);
  });

  router.get("/creative/memories", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const clientId = asString(req.query.clientId).trim() || null;
      const campaignId = asString(req.query.campaignId).trim() || null;
      const rows = await rowsOf(database, sql`
        select * from ${sql.raw(T.memories)} where company_id = ${companyId} order by updated_at desc limit 300
      `).catch((err) => {
        if (isTableMissing(err)) return [];
        throw err;
      });
      res.json({ memories: rows.filter((row) => memoryVisible(row, clientId, campaignId)).map(mapMemory) });
    }, res);
  });

  router.post("/creative/memories", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const name = asString(body.name).trim().slice(0, 180);
      if (!name) throw new SquadiaError(400, "Informe um nome para a referência criativa.");
      const kind = asString(body.kind).trim().toLowerCase().replace(/[_\s]+/g, "-") || "other";
      const scopeRaw = asString(body.scope);
      const scope = ["company", "client", "campaign"].includes(scopeRaw)
        ? scopeRaw
        : campaignId ? "campaign" : clientId ? "client" : "company";
      if (scope === "campaign" && (!clientId || !campaignId)) throw new SquadiaError(400, "Escopo campaign exige clientId e campaignId.");
      if (scope === "client" && !clientId) throw new SquadiaError(400, "Escopo client exige clientId.");
      const assetId = asString(body.assetId).trim() || null;
      const referenceAssetIds = stringArrayFrom(body.referenceAssetIds).slice(0, 30);
      const shareExistingAsset = body.shareExistingAsset === true;
      const verifyAsset = async (id: string) => {
        if (!UUID_RE.test(id)) throw new SquadiaError(400, "assetId/referenceAssetIds devem ser UUIDs.");
        const rows = await rowsOf(database, sql`
          select id, client_id, campaign_id, status, name from ${sql.raw(T.assets)} where id = ${id} and company_id = ${companyId} limit 1
        `);
        if (!rows[0]) throw new SquadiaError(404, "Ativo não encontrado na biblioteca.");
        if (rows[0].client_id && String(rows[0].client_id) !== (clientId ?? "") && !shareExistingAsset) {
          throw new SquadiaError(403, `O ativo ${String(rows[0].name ?? id)} pertence a outro cliente; compartilhar exige autorização explícita.`);
        }
        if (rows[0].campaign_id && String(rows[0].campaign_id) !== (campaignId ?? "") && !shareExistingAsset) {
          throw new SquadiaError(403, `O ativo ${String(rows[0].name ?? id)} pertence a outra campanha/escopo; compartilhar exige autorização explícita.`);
        }
      };
      if (assetId) await verifyAsset(assetId);
      for (const refId of referenceAssetIds) await verifyAsset(refId);
      const content = cleanJson(stripUnsafeKeys(asRecord(body.content))) as Record<string, unknown>;
      if (shareExistingAsset && assetId) content.crossClientSharing = { authorized: true, savedAt: nowIso() };
      const id = randomUUID();
      const now = nowIso();
      await database.execute(sql`
        insert into ${sql.raw(T.memories)}
          (id, company_id, client_id, campaign_id, kind, name, description, tags, scope, shared_with, asset_id, reference_asset_ids, content, status, approved, created_by, created_at, updated_at)
        values
          (${id}, ${companyId}, ${clientId}, ${campaignId}, ${kind}, ${name}, ${asString(body.description).slice(0, 4000) || null}, ${JSON.stringify(stringArrayFrom(body.tags).map((tag) => tag.toLowerCase()))}::jsonb, ${scope}, ${JSON.stringify(stringArrayFrom(body.sharedWith))}::jsonb, ${assetId}, ${JSON.stringify(referenceAssetIds)}::jsonb, ${JSON.stringify(content)}::jsonb, ${"active"}, ${body.approved !== false}, ${"studio-ui"}, ${now}, ${now})
      `);
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.memories)} where id = ${id} and company_id = ${companyId} limit 1`);
      res.status(201).json({ memory: mapMemory(rows[0]!) });
    }, res);
  });

  router.patch("/creative/memories/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "memoryId");
      const existingRows = await rowsOf(database, sql`select * from ${sql.raw(T.memories)} where id = ${id} and company_id = ${companyId} limit 1`);
      const existing = existingRows[0];
      if (!existing) throw new SquadiaError(404, "Referência criativa não encontrada.");
      const name = body.name !== undefined ? asString(body.name).slice(0, 180) || String(existing.name) : String(existing.name);
      const description = body.description !== undefined ? asString(body.description).slice(0, 4000) || null : existing.description ?? null;
      const tags = body.tags !== undefined ? stringArrayFrom(body.tags).map((tag) => tag.toLowerCase()) : existing.tags;
      const sharedWith = body.sharedWith !== undefined ? stringArrayFrom(body.sharedWith) : existing.shared_with;
      const content = body.content !== undefined ? { ...asRecord(existing.content), ...cleanJson(stripUnsafeKeys(asRecord(body.content))) as Record<string, unknown> } : existing.content;
      const status = body.status === "archived" ? "archived" : body.status === "active" ? "active" : String(existing.status ?? "active");
      const approved = typeof body.approved === "boolean" ? body.approved : existing.approved !== false;
      const scope = body.scope !== undefined && ["company", "client", "campaign"].includes(asString(body.scope)) ? asString(body.scope) : String(existing.scope);
      await database.execute(sql`
        update ${sql.raw(T.memories)} set
          name = ${name}, description = ${description}, tags = ${JSON.stringify(tags)}::jsonb,
          scope = ${scope}, shared_with = ${JSON.stringify(sharedWith)}::jsonb,
          content = ${JSON.stringify(content)}::jsonb, status = ${status}, approved = ${approved},
          updated_at = ${nowIso()}
        where id = ${id} and company_id = ${companyId}
      `);
      const rows = await rowsOf(database, sql`select * from ${sql.raw(T.memories)} where id = ${id} and company_id = ${companyId} limit 1`);
      res.json({ memory: mapMemory(rows[0]!) });
    }, res);
  });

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
  // Artifact thumbnails (compact top-fold previews for Artifacts cards)
  // -------------------------------------------------------------------------

  const artifactThumbnailCache = new Map<string, { body: Buffer; contentType: string }>();
  let artifactThumbnailSlots = 2;
  const artifactThumbnailWaiters: Array<() => void> = [];

  const acquireArtifactThumbnailSlot = async (): Promise<() => void> => {
    if (artifactThumbnailSlots > 0) {
      artifactThumbnailSlots -= 1;
    } else {
      await new Promise<void>((resolve) => artifactThumbnailWaiters.push(resolve));
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = artifactThumbnailWaiters.shift();
      if (next) next();
      else artifactThumbnailSlots += 1;
    };
  };

  router.get("/creative/artifacts/:id/thumbnail", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const artifactId = requireUuid(req.params.id, "artifactId");
      const size = Math.round(clamp(req.query.size, 160, 1280, 640));
      const cacheKey = `${companyId}:${artifactId}:${size}`;
      const cached = artifactThumbnailCache.get(cacheKey);
      if (cached) {
        res.setHeader("Content-Type", cached.contentType);
        res.setHeader("Cache-Control", "private, max-age=300");
        res.end(cached.body);
        return;
      }
      const rows = await rowsOf(database, sql`
        select file_path, content_type, filename from ${sql.raw(T.artifacts)}
        where id = ${artifactId} and company_id = ${companyId} limit 1
      `);
      if (!rows[0]) throw new SquadiaError(404, "Artefato não encontrado.");
      const contentType = String(rows[0].content_type || "").toLowerCase();
      if (!contentType.startsWith("image/")) {
        throw new SquadiaError(415, "Miniatura disponível apenas para artefatos de imagem.");
      }
      const filePath = path.resolve(String(rows[0].file_path || ""));
      const [info, bytes] = await Promise.all([
        stat(filePath).catch(() => null),
        readFile(filePath).catch(() => null),
      ]);
      if (!info || !info.isFile() || !bytes) {
        throw new SquadiaError(404, "Arquivo não encontrado no armazenamento local.");
      }
      let body: Buffer;
      const releaseSlot = await acquireArtifactThumbnailSlot();
      try {
        const source = sharp(bytes, { limitInputPixels: 40_000_000 });
        const meta = await source.metadata();
        const width = meta.width ?? 0;
        const height = meta.height ?? 0;
        const cropHeight = width > 0 && height > 0 ? Math.min(height, Math.max(1, Math.round(width * 0.75))) : 0;
        const pipeline = cropHeight > 0 && cropHeight < height
          ? sharp(bytes, { limitInputPixels: 40_000_000 }).extract({ left: 0, top: 0, width, height: cropHeight })
          : sharp(bytes, { limitInputPixels: 40_000_000 });
        body = await pipeline.resize({ width: size, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      } catch {
        throw new SquadiaError(415, "Não foi possível gerar a miniatura deste artefato.");
      } finally {
        releaseSlot();
      }
      if (artifactThumbnailCache.size >= 64) {
        const oldest = artifactThumbnailCache.keys().next().value;
        if (oldest !== undefined) artifactThumbnailCache.delete(oldest);
      }
      artifactThumbnailCache.set(cacheKey, { body, contentType: "image/webp" });
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.end(body);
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

  // -------------------------------------------------------------------------
  // Managed components (ReaVideo, FFmpeg, Blender, ComfyUI...) — job-backed
  // -------------------------------------------------------------------------

  router.get("/creative/components", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      requireCompany(req.query.companyId);
      const rows = await rowsOf(database, sql`
        select component_id, version, install_path, install_source, sha256, license, status, metadata, installed_at, updated_at
        from plugin_squadia_creative_55108a1ae6.creative_components order by component_id asc
      `).catch((err) => {
        if (isTableMissing(err)) return [];
        throw err;
      });
      res.json({
        components: rows.map((row) => ({
          componentId: String(row.component_id),
          version: row.version ?? null,
          status: String(row.status ?? "installed"),
          license: row.license ?? null,
          installPath: row.install_path ?? null,
          installedAt: row.installed_at instanceof Date ? row.installed_at.toISOString() : row.installed_at ?? null,
          updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at ?? null,
          metadata: asRecord(row.metadata),
        })),
        catalog: [
          { id: "reavideo", title: "ReaVideo (inteligência audiovisual local)", requiresAuthorization: true, approxBytes: 720000000 },
        ],
      });
    }, res);
  });

  router.post("/creative/components/install", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const componentId = asString(body.componentId).trim();
      if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(componentId)) throw new SquadiaError(400, "componentId inválido.");
      const action = asString(body.action) === "uninstall" || body.uninstall === true ? "uninstall" : "install";
      const jobId = randomUUID();
      const now = nowIso();
      const jobParams = { componentId, action, authorize: body.authorize === true };
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values
          (${jobId}, ${companyId}, null, null, null, null, ${"creative_components_install"}, ${"components.install"}, ${"queued"}, 0, ${action === "uninstall" ? "Desinstalando componente" : "Instalando componente gerenciado"}, ${JSON.stringify(jobParams)}::jsonb,
           null, null, null, 0, 1, ${30 * 60_000}, false, null, ${now}, null, null, ${now})
      `);
      res.status(202).json({ jobId, componentId, action, status: "queued" });
    }, res);
  });

  // -------------------------------------------------------------------------
  // ReaVideo audiovisual intelligence
  // -------------------------------------------------------------------------

  router.post("/creative/video/analyses", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const authorizedUse = body.authorizedUse === true;
      if (!authorizedUse) {
        throw new SquadiaError(400, "Confirme a autorização para analisar o vídeo de referência (authorizedUse=true). Referências são usadas para compreender técnicas e produzir materiais originais, sem cópia de conteúdo protegido.");
      }
      const kind = asString(body.kind) === "decompose" ? "decompose" : "analysis";
      const assetIdRaw = asString(body.assetId).trim() || asString(asRecord(body.source).assetId).trim();
      let sourceAssetId: string | null = null;
      if (assetIdRaw) {
        sourceAssetId = requireUuid(assetIdRaw, "assetId");
        const assetRows = await rowsOf(database, sql`
          select id, company_id, client_id, campaign_id, content_type, filename, status from ${sql.raw(T.assets)}
          where id = ${sourceAssetId} and company_id = ${companyId} limit 1
        `);
        const asset = assetRows[0];
        if (!asset) throw new SquadiaError(404, "Ativo de vídeo não encontrado na biblioteca.");
        const contentType = String(asset.content_type ?? "");
        const filename = String(asset.filename ?? "");
        if (!contentType.startsWith("video/") && !/\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(filename)) {
          throw new SquadiaError(400, "O ativo informado não é um vídeo suportado (MP4/WebM/MOV/MKV/AVI).");
        }
        const assetClient = asset.client_id ? String(asset.client_id) : null;
        const assetCampaign = asset.campaign_id ? String(asset.campaign_id) : null;
        if (assetClient && assetClient !== clientId) throw new SquadiaError(403, "O vídeo de referência pertence a outro cliente e não pode ser analisado neste escopo.");
        if (assetCampaign && assetCampaign !== campaignId) throw new SquadiaError(403, "O vídeo de referência pertence a outra campanha e não pode ser analisado neste escopo.");
      } else if (!asRecord(body.source).attachmentId && !asRecord(body.source).artifactId && !asRecord(body.source).filePath && !asRecord(body.source).dataBase64 && !asString(body.source).trim()) {
        throw new SquadiaError(400, "Envie um vídeo de referência na biblioteca (assetId) ou informe source.");
      }
      const rawOptions = { ...asRecord(body.options) };
      const languageRaw = asString(body.language) || asString(rawOptions.language) || "pt";
      const language = ["pt", "en", "es", "zh"].includes(languageRaw) ? languageRaw : "pt";
      const ocrLangRaw = asString(body.ocrLang) || asString(rawOptions.ocrLang);
      const options: Record<string, unknown> = {
        language,
        ocr: rawOptions.ocr !== false,
        ocrLang: ["zh", "en", "ja", "ko"].includes(ocrLangRaw) ? ocrLangRaw : (language === "zh" ? "zh" : "en"),
        packaging: rawOptions.packaging !== false,
        stems: rawOptions.stems !== false,
        moments: rawOptions.moments === true,
        useGateway: kind === "analysis" && (body.useGateway === true || rawOptions.useGateway === true),
        providerId: asString(body.providerId) || null,
        model: asString(body.model) || null,
        authorizeSpend: body.authorizeSpend === true,
        question: asString(body.question) || null,
        maxImages: Math.max(1, Math.min(6, Math.round(clamp(body.maxImages ?? rawOptions.maxImages, 1, 6, 4)))),
        force: body.force === true,
        approved: body.approved !== false,
      };
      const analysisId = randomUUID();
      const jobId = randomUUID();
      const now = nowIso();
      const timeoutMs = Math.max(60_000, Math.min(30 * 60_000, (asNumber(body.timeoutSeconds) ?? 900) * 1000));
      const source = asRecord(body.source);
      const sourceInput = (source.attachmentId || source.artifactId || source.filePath || source.dataBase64)
        ? { attachmentId: source.attachmentId, artifactId: source.artifactId, filePath: source.filePath, dataBase64: source.dataBase64, filename: source.filename }
        : null;
      await database.execute(sql`
        insert into ${sql.raw(T.videoAnalyses)}
          (id, company_id, client_id, campaign_id, issue_id, source_asset_id, source_artifact_id, source_sha256, source_filename, source_content_type, kind, status, language, options, summary, knowledge, semantic, limitations, package_dir, keyframes, artifacts, provider_ids, cost_cents, created_by, created_at, updated_at, completed_at)
        values
          (${analysisId}, ${companyId}, ${clientId}, ${campaignId}, null, ${sourceAssetId}, null, ${""}, ${""}, ${"video/mp4"}, ${kind}, ${"queued"}, ${language}, ${JSON.stringify(options)}::jsonb,
           ${"{}"}::jsonb, ${"{}"}::jsonb, ${"{}"}::jsonb, ${"[]"}::jsonb, ${""}, ${"[]"}::jsonb, ${"{}"}::jsonb, ${"[]"}::jsonb, 0, ${"studio-ui"}, ${now}, ${now}, null)
      `);
      const jobParams = {
        analysisId,
        kind,
        clientId,
        campaignId,
        sourceAssetId,
        source: sourceInput,
        authorizedUse: true,
        options,
        timeoutSeconds: Math.round(timeoutMs / 1000),
      };
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values
          (${jobId}, ${companyId}, null, null, null, null, ${kind === "decompose" ? "creative_video_decompose" : "creative_video_analyze"}, ${"reavideo.analyze"}, ${"queued"}, 0, ${"Análise audiovisual ReaVideo na fila"}, ${JSON.stringify(jobParams)}::jsonb,
           null, null, null, 0, 1, ${timeoutMs + 60_000}, false, null, ${now}, null, null, ${now})
      `);
      await database.execute(sql`
        insert into ${sql.raw(T.jobEvents)} (id, job_id, level, message, data, created_at)
        values (${randomUUID()}, ${jobId}, ${"info"}, ${"Análise audiovisual ReaVideo solicitada pela UI"}, ${JSON.stringify({ analysisId, kind, useGateway: options.useGateway })}::jsonb, ${now})
      `);
      res.status(202).json({ analysisId, jobId, status: "queued", kind });
    }, res);
  });

  router.get("/creative/video/analyses", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const conditions = [sql`company_id = ${companyId}`];
      if (asString(req.query.clientId).trim()) conditions.push(sql`client_id = ${asString(req.query.clientId).trim()}`);
      if (asString(req.query.campaignId).trim()) conditions.push(sql`campaign_id = ${asString(req.query.campaignId).trim()}`);
      if (asString(req.query.sourceSha256).trim()) conditions.push(sql`source_sha256 = ${asString(req.query.sourceSha256).trim()}`);
      const limit = Math.round(clamp(req.query.limit, 1, 100, 30));
      const where = sql.join(conditions, sql` and `);
      const rows = await rowsOf(database, sql`
        select * from ${sql.raw(T.videoAnalyses)} where ${where} order by created_at desc limit ${limit}
      `).catch((err) => {
        if (videoAnalysisHasTableError(err)) return [];
        throw err;
      });
      res.json({ analyses: rows.map(mapVideoAnalysis) });
    }, res);
  });

  router.get("/creative/video/analyses/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const id = requireUuid(req.params.id, "analysisId");
      const rows = await rowsOf(database, sql`
        select * from ${sql.raw(T.videoAnalyses)} where id = ${id} and company_id = ${companyId} limit 1
      `);
      const row = rows[0];
      if (!row) throw new SquadiaError(404, "Análise audiovisual não encontrada.");
      const mapped = mapVideoAnalysis(row);
      const sectionsParam = asString(req.query.sections).trim();
      const sections = sectionsParam ? sectionsParam.split(",").map((entry) => entry.trim()).filter(Boolean) : [];
      const videoMdSections: Record<string, string> = {};
      const packageDir = asString(row.package_dir).trim();
      if (packageDir) {
        const wanted = sections.length > 0 ? sections : ["video", "timeline"];
        const mapFiles: Record<string, string> = {
          video: "VIDEO.md", timeline: "video/timeline.md", content: "video/content.md", cast: "video/cast.md",
          sound: "video/sound.md", rhythm: "video/rhythm.md", packaging: "video/packaging.md",
          remake: "video/remake.md", moments: "video/moments.md", look: "video/look.md",
          analysis: "squadia-analysis.md", storyboard: "squadia-storyboard.json", camera: "squadia-camera.json",
        };
        const base = path.resolve(packageDir);
        for (const section of wanted) {
          const rel = mapFiles[section];
          if (!rel) continue;
          const filePath = path.resolve(base, rel);
          if (!filePath.startsWith(base + path.sep)) continue;
          const content = await readFile(filePath, "utf8").catch(() => null);
          if (content) videoMdSections[section] = content.slice(0, 32_000);
        }
      }
      res.json({ analysis: mapped, videoMd: videoMdSections, availableVideoMdSections: ["video", "timeline", "content", "cast", "sound", "rhythm", "packaging", "remake", "moments", "look", "analysis", "storyboard", "camera"] });
    }, res);
  });

  router.post("/creative/video/analyses/:id/storyboard", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "analysisId");
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, status from ${sql.raw(T.videoAnalyses)} where id = ${id} and company_id = ${companyId} limit 1
      `);
      const row = rows[0];
      if (!row) throw new SquadiaError(404, "Análise audiovisual não encontrada.");
      if (row.status !== "succeeded") throw new SquadiaError(409, "A análise audiovisual ainda não foi concluída.");
      const jobId = randomUUID();
      const now = nowIso();
      const jobParams = {
        analysisId: id,
        clientId: row.client_id ?? null,
        campaignId: row.campaign_id ?? null,
        brief: asRecord(body.brief),
        headline: asString(body.headline) || undefined,
        body: asString(body.body) || undefined,
        callToAction: asString(body.callToAction) || undefined,
        width: asNumber(body.width), height: asNumber(body.height), fps: asNumber(body.fps),
        durationSeconds: asNumber(body.durationSeconds), maxScenes: asNumber(body.maxScenes),
        createProject: body.createProject !== false,
        name: asString(body.name) || undefined,
      };
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values
          (${jobId}, ${companyId}, null, null, null, null, ${"creative_storyboard_extract"}, ${"reavideo.storyboard"}, ${"queued"}, 0, ${"Extraindo storyboard original na fila"}, ${JSON.stringify(jobParams)}::jsonb,
           null, null, null, 0, 1, ${10 * 60_000}, false, null, ${now}, null, null, ${now})
      `);
      res.status(202).json({ jobId, analysisId: id, status: "queued" });
    }, res);
  });

  router.post("/creative/video/analyses/:id/compare", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "analysisId");
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, status from ${sql.raw(T.videoAnalyses)} where id = ${id} and company_id = ${companyId} limit 1
      `);
      const row = rows[0];
      if (!row) throw new SquadiaError(404, "Análise audiovisual de referência não encontrada.");
      if (row.status !== "succeeded") throw new SquadiaError(409, "A análise de referência ainda não foi concluída.");
      const targetAnalysisId = asString(body.targetAnalysisId).trim() ? requireUuid(body.targetAnalysisId, "targetAnalysisId") : null;
      const targetAssetId = asString(body.targetAssetId).trim() ? requireUuid(body.targetAssetId, "targetAssetId") : null;
      const targetArtifactId = asString(body.targetArtifactId).trim() ? requireUuid(body.targetArtifactId, "targetArtifactId") : null;
      if (!targetAnalysisId && !targetAssetId && !targetArtifactId) {
        throw new SquadiaError(400, "Informe targetAnalysisId, targetAssetId ou targetArtifactId para comparar.");
      }
      if (targetAnalysisId) {
        const targetRows = await rowsOf(database, sql`select id, company_id, status from ${sql.raw(T.videoAnalyses)} where id = ${targetAnalysisId} and company_id = ${companyId} limit 1`);
        if (!targetRows[0]) throw new SquadiaError(404, "Análise do resultado não encontrada.");
        if (targetRows[0].status !== "succeeded") throw new SquadiaError(409, "A análise do resultado ainda não foi concluída.");
      }
      const jobId = randomUUID();
      const now = nowIso();
      const jobParams = {
        referenceAnalysisId: id,
        targetAnalysisId,
        targetAssetId,
        targetArtifactId,
        clientId: row.client_id ?? null,
        campaignId: row.campaign_id ?? null,
        authorizedUse: true,
      };
      await database.execute(sql`
        insert into ${sql.raw(T.jobs)}
          (id, company_id, issue_id, project_id, run_id, agent_id, tool_name, kind, status, progress, progress_label, params, result, error, error_code, attempts, max_attempts, timeout_ms, cancel_requested, work_dir, created_at, started_at, finished_at, updated_at)
        values
          (${jobId}, ${companyId}, null, null, null, null, ${"creative_video_compare"}, ${"reavideo.compare"}, ${"queued"}, 0, ${"Comparação audiovisual na fila"}, ${JSON.stringify(jobParams)}::jsonb,
           null, null, null, 0, 1, ${30 * 60_000}, false, null, ${now}, null, null, ${now})
      `);
      res.status(202).json({ jobId, analysisId: id, status: "queued" });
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

  // -------------------------------------------------------------------------
  // HyperFrames programmatic audiovisual composition (fb28)
  // -------------------------------------------------------------------------

  router.post("/creative/hyperframes/create", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const prompt = (asString(body.prompt) || asString(body.objective) || asString(asRecord(body.brief).objective)).trim();
      const name = asString(body.name).trim().slice(0, 160);
      if (!prompt && !name && !body.brief && !body.scenes && !body.html && !body.files) {
        throw new SquadiaError(400, "Descreva o que você quer criar (prompt/brief) ou envie scenes/html autorais.");
      }
      const referenceAnalysisIdRaw = asString(body.referenceAnalysisId).trim();
      let referenceAnalysisId: string | null = null;
      if (referenceAnalysisIdRaw) {
        referenceAnalysisId = requireUuid(referenceAnalysisIdRaw, "referenceAnalysisId");
        const refRows = await rowsOf(database, sql`
          select id, company_id, client_id, campaign_id, status from ${sql.raw(T.videoAnalyses)}
          where id = ${referenceAnalysisId} and company_id = ${companyId} limit 1
        `);
        const ref = refRows[0];
        if (!ref) throw new SquadiaError(404, "Análise audiovisual de referência não encontrada.");
        if (ref.status !== "succeeded") throw new SquadiaError(409, "A análise audiovisual de referência ainda não foi concluída.");
        if (ref.client_id && String(ref.client_id) !== (clientId ?? "")) throw new SquadiaError(403, "A análise de referência pertence a outro cliente e não pode orientar esta composição.");
        if (ref.campaign_id && String(ref.campaign_id) !== (campaignId ?? "")) throw new SquadiaError(403, "A análise de referência pertence a outra campanha e não pode orientar esta composição.");
      }
      const params: Record<string, unknown> = {
        companyId,
        clientId,
        campaignId,
        name: name || undefined,
        prompt: prompt || undefined,
        brief: body.brief && typeof body.brief === "object" ? body.brief : undefined,
        scenes: Array.isArray(body.scenes) ? body.scenes : undefined,
        template: asString(body.template) || undefined,
        style: asString(body.style) || undefined,
        motion: asString(body.motion) || undefined,
        kind: asString(body.kind) || undefined,
        width: asNumber(body.width), height: asNumber(body.height), fps: asNumber(body.fps), durationSeconds: asNumber(body.durationSeconds),
        palette: body.palette && typeof body.palette === "object" ? body.palette : undefined,
        fonts: body.fonts && typeof body.fonts === "object" ? body.fonts : undefined,
        referenceAssetIds: Array.isArray(body.referenceAssetIds) ? body.referenceAssetIds : undefined,
        assets: Array.isArray(body.assets) ? body.assets : undefined,
        components: Array.isArray(body.components) ? body.components : undefined,
        files: body.files && typeof body.files === "object" ? body.files : undefined,
        html: asString(body.html) || undefined,
        variables: body.variables && typeof body.variables === "object" ? body.variables : undefined,
        referenceAnalysisId,
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, toolName: "creative_hyperframes_create", kind: "hyperframes.create", params,
        timeoutMs: 10 * 60_000, label: "Criando composição HyperFrames na fila",
      });
      res.status(202).json({ jobId, status: "queued", kind: "hyperframes.create" });
    }, res);
  });

  router.post("/creative/hyperframes/projects/:id/edit", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      if (!asString(body.instruction).trim() && !Array.isArray(body.operations)) {
        throw new SquadiaError(400, "Informe instruction ou operations para editar.");
      }
      const rows = await rowsOf(database, sql`select id, document from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const hf = asRecord(asRecord(rows[0].document).metadata).hyperframes;
      if (asRecord(hf).schema !== "squadia.hyperframes.v1") throw new SquadiaError(400, "Projeto não é HyperFrames.");
      const jobId = await enqueueCreativeJob(database, {
        companyId, projectId: id, toolName: "creative_hyperframes_edit", kind: "hyperframes.edit",
        params: { companyId, projectId: id, instruction: asString(body.instruction) || undefined, operations: Array.isArray(body.operations) ? body.operations : undefined, note: asString(body.note) || undefined },
        timeoutMs: 10 * 60_000, label: "Editando composição HyperFrames na fila",
      });
      res.status(202).json({ jobId, projectId: id, status: "queued", kind: "hyperframes.edit" });
    }, res);
  });

  const hyperframesJobRoute = (
    path: string,
    kind: string,
    toolName: string,
    timeoutMs: number,
    label: string,
    pickParams: (body: Record<string, unknown>, companyId: string, projectId: string) => Record<string, unknown>,
  ) => {
    router.post(path, async (req: Request, res: Response) => {
      await withDb(async (database) => {
        const body = asRecord(req.body);
        const companyId = requireCompany(body.companyId ?? req.query.companyId);
        const id = requireUuid(req.params.id, "projectId");
        const rows = await rowsOf(database, sql`select id, document from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
        if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
        const hf = asRecord(asRecord(rows[0].document).metadata).hyperframes;
        if (asRecord(hf).schema !== "squadia.hyperframes.v1") throw new SquadiaError(400, "Projeto não é HyperFrames.");
        const params = { companyId, projectId: id, ...pickParams(body, companyId, id) };
        const jobId = await enqueueCreativeJob(database, { companyId, projectId: id, toolName, kind, params, timeoutMs, label });
        res.status(202).json({ jobId, projectId: id, status: "queued", kind });
      }, res);
    });
  };

  hyperframesJobRoute("/creative/hyperframes/projects/:id/render", "hyperframes.render", "creative_hyperframes_render", 30 * 60_000, "Renderizando HyperFrames na fila", (body) => ({
    format: asString(body.format) || "mp4",
    fps: asNumber(body.fps),
    quality: asString(body.quality) || undefined,
    resolution: asString(body.resolution) || undefined,
    width: asNumber(body.width), height: asNumber(body.height),
    variables: body.variables && typeof body.variables === "object" ? body.variables : undefined,
    filename: asString(body.filename) || undefined,
    slug: asString(body.slug) || undefined,
    checkPreviewConsistency: body.checkPreviewConsistency !== false,
    saveToLibrary: body.saveToLibrary !== false,
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  hyperframesJobRoute("/creative/hyperframes/projects/:id/validate", "hyperframes.validate", "creative_hyperframes_validate", 20 * 60_000, "Validando HyperFrames na fila", (body) => ({
    threshold: asNumber(body.threshold), visualReview: body.visualReview !== false,
    brief: asString(body.brief) || undefined,
    expectedText: Array.isArray(body.expectedText) ? body.expectedText : undefined,
    at: Array.isArray(body.at) ? body.at : undefined,
    frames: asNumber(body.frames), samples: asNumber(body.samples),
    authorizeSpend: body.authorizeSpend === true,
    visionProvider: asString(body.visionProvider) || undefined,
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  hyperframesJobRoute("/creative/hyperframes/projects/:id/snapshot", "hyperframes.snapshot", "creative_hyperframes_snapshot", 15 * 60_000, "Capturando frames HyperFrames na fila", (body) => ({
    at: Array.isArray(body.at) ? body.at : undefined,
    frames: asNumber(body.frames), range: asString(body.range) || undefined,
    zoom: asString(body.zoom) || undefined, angle: asString(body.angle) || undefined,
    output: asString(body.output) || undefined,
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  hyperframesJobRoute("/creative/hyperframes/projects/:id/preview", "hyperframes.preview", "creative_hyperframes_preview", 10 * 60_000, "Gerando preview HyperFrames na fila", (body) => ({
    at: Array.isArray(body.at) ? body.at : undefined,
    frames: asNumber(body.frames),
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  hyperframesJobRoute("/creative/hyperframes/projects/:id/export", "hyperframes.export", "creative_hyperframes_export", 15 * 60_000, "Exportando projeto HyperFrames na fila", (body) => ({
    filename: asString(body.filename) || undefined,
    includeAssets: body.includeAssets !== false,
  }));

  // -------------------------------------------------------------------------
  // Three.js 3D scene HTTP routes (jobs executed by the Creative Engine worker)
  // -------------------------------------------------------------------------

  router.post("/creative/three/create", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const prompt = (asString(body.prompt) || asString(body.objective) || asString(asRecord(body.brief).objective)).trim();
      const name = asString(body.name).trim().slice(0, 160);
      if (!prompt && !name && !body.brief && !body.scene) {
        throw new SquadiaError(400, "Descreva o que você quer criar em 3D (prompt/brief) ou envie uma cena autoral squadia.3d.scene.v1.");
      }
      const referenceAnalysisIdRaw = asString(body.referenceAnalysisId).trim();
      let referenceAnalysisId: string | null = null;
      if (referenceAnalysisIdRaw) {
        referenceAnalysisId = requireUuid(referenceAnalysisIdRaw, "referenceAnalysisId");
        const refRows = await rowsOf(database, sql`
          select id, company_id, client_id, campaign_id, status from ${sql.raw(T.videoAnalyses)}
          where id = ${referenceAnalysisId} and company_id = ${companyId} limit 1
        `);
        const ref = refRows[0];
        if (!ref) throw new SquadiaError(404, "Análise audiovisual de referência não encontrada.");
        if (ref.status !== "succeeded") throw new SquadiaError(409, "A análise audiovisual de referência ainda não foi concluída.");
        if (ref.client_id && String(ref.client_id) !== (clientId ?? "")) throw new SquadiaError(403, "A análise de referência pertence a outro cliente.");
        if (ref.campaign_id && String(ref.campaign_id) !== (campaignId ?? "")) throw new SquadiaError(403, "A análise de referência pertence a outra campanha.");
      }
      const params: Record<string, unknown> = {
        companyId, clientId, campaignId,
        name: name || undefined,
        prompt: prompt || undefined,
        brief: body.brief && typeof body.brief === "object" ? body.brief : undefined,
        template: asString(body.template) || undefined,
        style: asString(body.style) || undefined,
        motion: asString(body.motion) || undefined,
        kind: asString(body.kind) || undefined,
        width: asNumber(body.width), height: asNumber(body.height), fps: asNumber(body.fps), durationSeconds: asNumber(body.durationSeconds), seed: asNumber(body.seed),
        palette: body.palette && typeof body.palette === "object" ? body.palette : undefined,
        assets: Array.isArray(body.assets) ? body.assets : undefined,
        referenceAssetIds: Array.isArray(body.referenceAssetIds) ? body.referenceAssetIds : undefined,
        data: Array.isArray(body.data) ? body.data : undefined,
        overlay: body.overlay && typeof body.overlay === "object" ? body.overlay : undefined,
        scene: body.scene && typeof body.scene === "object" ? body.scene : undefined,
        lightingPreset: asString(body.lightingPreset) || undefined,
        effectsPreset: asString(body.effectsPreset) || undefined,
        referenceAnalysisId,
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, toolName: "creative_3d_scene_create", kind: "three.create", params,
        timeoutMs: 10 * 60_000, label: "Criando cena 3D Three.js na fila",
      });
      res.status(202).json({ jobId, status: "queued", kind: "three.create" });
    }, res);
  });

  router.post("/creative/three/projects/:id/edit", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      if (!asString(body.instruction).trim() && !Array.isArray(body.operations)) {
        throw new SquadiaError(400, "Informe instruction ou operations para editar a cena 3D.");
      }
      const rows = await rowsOf(database, sql`select id, document from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const scene = asRecord(asRecord(asRecord(rows[0].document).metadata).three).scene3d;
      if (asRecord(scene).schema !== "squadia.3d.scene.v1") throw new SquadiaError(400, "Projeto não é uma cena 3D Three.js.");
      const jobId = await enqueueCreativeJob(database, {
        companyId, projectId: id, toolName: "creative_3d_scene_edit", kind: "three.edit",
        params: { companyId, projectId: id, instruction: asString(body.instruction) || undefined, operations: Array.isArray(body.operations) ? body.operations : undefined, note: asString(body.note) || undefined },
        timeoutMs: 10 * 60_000, label: "Editando cena 3D na fila",
      });
      res.status(202).json({ jobId, projectId: id, status: "queued", kind: "three.edit" });
    }, res);
  });

  const threeJobRoute = (
    path: string,
    kind: string,
    toolName: string,
    timeoutMs: number,
    label: string,
    pickParams: (body: Record<string, unknown>, companyId: string, projectId: string) => Record<string, unknown>,
  ) => {
    router.post(path, async (req: Request, res: Response) => {
      await withDb(async (database) => {
        const body = asRecord(req.body);
        const companyId = requireCompany(body.companyId ?? req.query.companyId);
        const id = requireUuid(req.params.id, "projectId");
        const rows = await rowsOf(database, sql`select id, document from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
        if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
        const scene = asRecord(asRecord(asRecord(rows[0].document).metadata).three).scene3d;
        if (asRecord(scene).schema !== "squadia.3d.scene.v1") throw new SquadiaError(400, "Projeto não é uma cena 3D Three.js.");
        const params = { companyId, projectId: id, ...pickParams(body, companyId, id) };
        const jobId = await enqueueCreativeJob(database, { companyId, projectId: id, toolName, kind, params, timeoutMs, label });
        res.status(202).json({ jobId, projectId: id, status: "queued", kind });
      }, res);
    });
  };

  threeJobRoute("/creative/three/projects/:id/material", "three.material-apply", "creative_3d_material_apply", 10 * 60_000, "Aplicando material 3D na fila", (body) => ({
    materialId: asString(body.materialId) || undefined,
    objectId: asString(body.objectId) || undefined,
    target: asString(body.target) || undefined,
    material: body.material && typeof body.material === "object" ? body.material : undefined,
    color: asString(body.color) || undefined, metalness: asNumber(body.metalness), roughness: asNumber(body.roughness),
    emissive: asString(body.emissive) || undefined, emissiveIntensity: asNumber(body.emissiveIntensity),
    clearcoat: asNumber(body.clearcoat), transmission: asNumber(body.transmission), opacity: asNumber(body.opacity),
    label: body.label && typeof body.label === "object" ? body.label : undefined,
  }));
  threeJobRoute("/creative/three/projects/:id/environment", "three.environment-setup", "creative_3d_environment_setup", 10 * 60_000, "Configurando ambiente 3D na fila", (body) => ({
    preset: asString(body.preset) || undefined,
    environment: body.environment && typeof body.environment === "object" ? body.environment : undefined,
    type: asString(body.type) || undefined, background: asString(body.background) || undefined,
    skyColor: asString(body.skyColor) || undefined, groundColor: asString(body.groundColor) || undefined,
    intensity: asNumber(body.intensity), fog: body.fog && typeof body.fog === "object" ? body.fog : undefined,
    assetId: asString(body.assetId) || undefined, assetPath: asString(body.assetPath) || undefined,
  }));
  threeJobRoute("/creative/three/projects/:id/lighting", "three.lighting-setup", "creative_3d_lighting_setup", 10 * 60_000, "Configurando iluminação 3D na fila", (body) => ({
    preset: asString(body.preset) || undefined,
    lights: Array.isArray(body.lights) ? body.lights : undefined,
    target: Array.isArray(body.target) ? body.target : undefined,
  }));
  threeJobRoute("/creative/three/projects/:id/camera", "three.camera-animate", "creative_3d_camera_animate", 10 * 60_000, "Animando câmera 3D na fila", (body) => ({
    from: Array.isArray(body.from) ? body.from : undefined, to: Array.isArray(body.to) ? body.to : undefined,
    fromTarget: Array.isArray(body.fromTarget) ? body.fromTarget : undefined, toTarget: Array.isArray(body.toTarget) ? body.toTarget : undefined,
    fov: asNumber(body.fov), fromFov: asNumber(body.fromFov), duration: asNumber(body.duration), durationSeconds: asNumber(body.durationSeconds),
    easing: asString(body.easing) || undefined,
  }));
  threeJobRoute("/creative/three/projects/:id/effects", "three.effects-apply", "creative_3d_effects_apply", 10 * 60_000, "Aplicando efeitos 3D na fila", (body) => ({
    preset: asString(body.preset) || undefined,
    effects: Array.isArray(body.effects) ? body.effects : undefined,
  }));
  threeJobRoute("/creative/three/projects/:id/preview", "three.preview", "creative_3d_scene_preview", 15 * 60_000, "Gerando prévia 3D na fila", (body) => ({
    at: Array.isArray(body.at) ? body.at : undefined, frames: asNumber(body.frames),
    width: asNumber(body.width), height: asNumber(body.height), timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  threeJobRoute("/creative/three/projects/:id/render", "three.render", "creative_3d_scene_render", 30 * 60_000, "Renderizando Three.js na fila", (body) => ({
    mode: asString(body.mode) || undefined, format: asString(body.format) || undefined, time: asNumber(body.time),
    width: asNumber(body.width), height: asNumber(body.height), fps: asNumber(body.fps),
    quality: asString(body.quality) || undefined, resolution: asString(body.resolution) || undefined,
    filename: asString(body.filename) || undefined, slug: asString(body.slug) || undefined,
    saveToLibrary: body.saveToLibrary !== false,
    checkPreviewConsistency: body.checkPreviewConsistency !== false,
    benchmark: body.benchmark === true,
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));
  threeJobRoute("/creative/three/projects/:id/export", "three.export", "creative_3d_scene_export", 15 * 60_000, "Exportando projeto 3D na fila", (body) => ({
    format: asString(body.format) || "zip", filename: asString(body.filename) || undefined,
    includeAssets: body.includeAssets !== false, registerArtifact: body.registerArtifact !== false,
  }));
  threeJobRoute("/creative/three/projects/:id/validate", "three.validate", "creative_3d_scene_validate", 20 * 60_000, "Validando cena 3D na fila", (body) => ({
    threshold: asNumber(body.threshold), visualReview: body.visualReview !== false,
    at: Array.isArray(body.at) ? body.at : undefined, frames: asNumber(body.frames), samples: asNumber(body.samples),
    benchmark: body.benchmark === true, checkPreviewConsistency: body.checkPreviewConsistency !== false,
    authorizeSpend: body.authorizeSpend === true, visionProvider: asString(body.visionProvider) || undefined,
    timeoutSeconds: asNumber(body.timeoutSeconds),
  }));

  router.post("/creative/three/model-import", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const projectIdRaw = asString(body.projectId).trim();
      const projectId = projectIdRaw ? requireUuid(projectIdRaw, "projectId") : null;
      const assetIdRaw = asString(body.assetId).trim();
      const assetId = assetIdRaw ? requireUuid(assetIdRaw, "assetId") : null;
      const source = body.source && typeof body.source === "object" ? asRecord(body.source) : null;
      if (!assetId && !source) throw new SquadiaError(400, "Informe assetId de um modelo .glb/.gltf da biblioteca ou source {dataBase64|attachmentId|artifactId, filename}.");
      if (projectId) {
        const rows = await rowsOf(database, sql`select id, document from ${sql.raw(T.projects)} where id = ${projectId} and company_id = ${companyId} limit 1`);
        if (!rows[0]) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
        const scene = asRecord(asRecord(asRecord(rows[0].document).metadata).three).scene3d;
        if (asRecord(scene).schema !== "squadia.3d.scene.v1") throw new SquadiaError(400, "Projeto não é uma cena 3D Three.js.");
      }
      const params: Record<string, unknown> = {
        companyId, ...(projectId ? { projectId } : {}), ...(assetId ? { assetId } : {}),
        ...(source ? { source } : {}),
        filename: asString(body.filename) || undefined, name: asString(body.name) || undefined,
        objectName: asString(body.objectName) || undefined, modelId: asString(body.modelId) || undefined,
        position: Array.isArray(body.position) ? body.position : undefined, rotation: Array.isArray(body.rotation) ? body.rotation : undefined,
        scale: asNumber(body.scale), materialOverride: asString(body.materialOverride) || undefined,
        spin: body.spin !== false, clientId: asString(body.clientId) || undefined, campaignId: asString(body.campaignId) || undefined,
        palette: body.palette && typeof body.palette === "object" ? body.palette : undefined,
        width: asNumber(body.width), height: asNumber(body.height), durationSeconds: asNumber(body.durationSeconds),
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, projectId, toolName: "creative_3d_model_import", kind: "three.model-import", params,
        timeoutMs: 15 * 60_000, label: "Importando modelo GLB/glTF na fila",
      });
      res.status(202).json({ jobId, ...(projectId ? { projectId } : {}), status: "queued", kind: "three.model-import" });
    }, res);
  });

  router.get("/creative/hyperframes/projects/:id/timeline", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const rows = await rowsOf(database, sql`select id, name, document, version from ${sql.raw(T.projects)} where id = ${id} and company_id = ${companyId} limit 1`);
      const row = rows[0];
      if (!row) throw new SquadiaError(404, "Projeto do Creative Studio não encontrado.");
      const doc = asRecord(row.document);
      const meta = asRecord(doc.metadata);
      const hf = asRecord(meta.hyperframes);
      if (hf.schema !== "squadia.hyperframes.v1") throw new SquadiaError(400, "Projeto não é HyperFrames.");
      res.json({
        projectId: id,
        version: Number(row.version ?? 1),
        sourceOfTruth: "HyperFrames HTML/CSS/JS/GSAP (metadata.hyperframes)",
        timeline: meta.hyperframesTimeline ?? null,
        notes: [
          "Timeline derivada do HTML/GSAP (fonte de verdade); edite via creative_hyperframes_edit para alterar o HTML.",
          "OTIO é gerado sob demanda por creative_hyperframes_timeline (janelas de clipes + metadados; tweens GSAP não são convertidos).",
        ],
      });
    }, res);
  });

  // Serve the versioned HyperFrames project source (preview/player) inside an isolated CSP sandbox.
  router.get(/^\/creative\/hyperframes\/projects\/([0-9a-f-]{36})\/view\/([0-9a-f-]{36})\/(.+)$/i, async (req: Request, res: Response) => {
    try {
      if (!db) throw new SquadiaError(503, "Banco de dados indisponível.");
      const params = req.params as unknown as Record<string, string>;
      const projectId = params["0"] ?? "";
      const companyId = params["1"] ?? "";
      let rel = params["2"] ?? "";
      try { rel = decodeURIComponent(rel); } catch { /* keep raw */ }
      rel = rel.replace(/^\/+/, "");
      if (!rel) rel = "index.html";
      if (rel.includes("..") || rel.includes("\0")) throw new SquadiaError(400, "Caminho inválido.");
      const rows = await rowsOf(db, sql`select id, company_id, client_id, campaign_id, document from ${sql.raw(T.projects)} where id = ${projectId} and company_id = ${companyId} limit 1`);
      const project = rows[0];
      if (!project) throw new SquadiaError(404, "Projeto HyperFrames não encontrado.");
      const hf = asRecord(asRecord(asRecord(project.document).metadata).hyperframes);
      if (hf.schema !== "squadia.hyperframes.v1") throw new SquadiaError(400, "Projeto não é HyperFrames.");
      const files = asRecord(hf.files);
      const securityHeaders = {
        "Content-Security-Policy": "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "private, no-store",
      };
      if (rel === "assets/vendor/gsap.min.js") {
        const gsapPath = await resolveHyperframesGsapPath();
        if (!gsapPath) throw new SquadiaError(404, "GSAP local do componente HyperFrames não encontrado.");
        const content = await readFile(gsapPath, "utf8");
        for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(content);
        return;
      }
      if (rel === "assets/vendor/hyperframe.runtime.iife.js") {
        const runtimePath = await resolveHyperframesCoreRuntimePath();
        if (!runtimePath) throw new SquadiaError(404, "Runtime local do HyperFrames não encontrado.");
        const content = await readFile(runtimePath, "utf8");
        for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(content);
        return;
      }
      if (typeof files[rel] === "string") {
        let content = files[rel] as string;
        const ext = path.extname(rel).toLowerCase();
        const contentType = ext === ".html" || ext === ".htm" ? "text/html; charset=utf-8" : ext === ".css" ? "text/css; charset=utf-8" : ext === ".js" || ext === ".mjs" ? "application/javascript; charset=utf-8" : ext === ".json" ? "application/json; charset=utf-8" : ext === ".svg" ? "image/svg+xml" : "text/plain; charset=utf-8";
        if ((ext === ".html" || ext === ".htm") && rel === "index.html") {
          // Embedded preview runs under strict CSP (connect-src 'none', offline).
          // The HyperFrames runtime mounts sub-compositions via fetch(); inject a
          // tiny in-memory fetch shim backed by the project's own text files so
          // no network request is ever made. Older projects also get the local
          // runtime script tag they were created without.
          const inlineFiles: Record<string, string> = {};
          for (const [fileRel, fileContent] of Object.entries(files)) {
            if (typeof fileContent === "string") inlineFiles[fileRel] = fileContent;
          }
          const safeFilesJson = JSON.stringify(inlineFiles).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
          const fetchShim = `<script data-hf-preview-files="1">(function(){try{var F=${safeFilesJson};var B=new URL("./",location.href).pathname;var O=window.fetch?window.fetch.bind(window):null;window.fetch=function(input,init){try{var u=new URL(typeof input==="string"?input:(input&&input.url)||"",location.href);if(u.origin===location.origin&&u.pathname.indexOf(B)===0){var r=decodeURIComponent(u.pathname.slice(B.length));if(Object.prototype.hasOwnProperty.call(F,r)){var t=r.slice(-5).toLowerCase()===".html"?"text/html; charset=utf-8":r.slice(-4).toLowerCase()===".css"?"text/css; charset=utf-8":r.slice(-3).toLowerCase()===".js"||r.slice(-4).toLowerCase()===".mjs"?"application/javascript; charset=utf-8":r.slice(-5).toLowerCase()===".json"?"application/json; charset=utf-8":"text/plain; charset=utf-8";return Promise.resolve(new Response(F[r],{status:200,headers:{"content-type":t}}));}return Promise.resolve(new Response("",{status:404,headers:{"content-type":"text/plain"}}));}}catch(e){}return O?O(input,init):Promise.reject(new Error("fetch indisponível"));};}catch(e){}})();</script>`;
          if (/<head[^>]*>/i.test(content)) {
            content = content.replace(/<head[^>]*>/i, (m) => `${m}\n${fetchShim}`);
          } else {
            content = `${fetchShim}\n${content}`;
          }
          if (!content.includes("hyperframe.runtime.iife.js")) {
            const runtimeTag = `<script data-hyperframes-runtime="1" src="assets/vendor/hyperframe.runtime.iife.js"></script>`;
            content = /<\/head\s*>/i.test(content)
              ? content.replace(/<\/head\s*>/i, `${runtimeTag}\n</head>`)
              : `${runtimeTag}\n${content}`;
          }
        }
        for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
        res.setHeader("Content-Type", contentType);
        if ((ext === ".html" || ext === ".htm") && typeof req.query.token === "string" && req.query.token.trim()) {
          res.setHeader("Set-Cookie", `squadia_hf_preview=${encodeURIComponent(req.query.token.trim())}; Path=/api/squadia/creative/hyperframes; HttpOnly; SameSite=Strict`);
        }
        res.send(content);
        return;
      }
      const assets = Array.isArray(hf.assets) ? hf.assets as Array<Record<string, unknown>> : [];
      const assetRef = assets.find((a) => asString(a.path) === rel);
      if (assetRef && asString(assetRef.assetId)) {
        const assetId = requireUuid(asString(assetRef.assetId), "assetId");
        const assetRows = await rowsOf(db, sql`
          select id, company_id, client_id, campaign_id, content_type, file_path, status from ${sql.raw(T.assets)}
          where id = ${assetId} and company_id = ${companyId} limit 1
        `);
        const asset = assetRows[0];
        if (!asset) throw new SquadiaError(404, "Ativo do projeto não encontrado.");
        if (asset.status === "archived") throw new SquadiaError(410, "Ativo arquivado.");
        if (asset.client_id && String(asset.client_id) !== String(project.client_id ?? "")) throw new SquadiaError(403, "Ativo pertence a outro cliente.");
        if (asset.campaign_id && String(asset.campaign_id) !== String(project.campaign_id ?? "")) throw new SquadiaError(403, "Ativo pertence a outra campanha.");
        const info = await stat(String(asset.file_path)).catch(() => null);
        if (!info?.isFile()) throw new SquadiaError(404, "Arquivo do ativo não encontrado.");
        for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
        res.setHeader("Content-Type", String(asset.content_type || "application/octet-stream"));
        await new Promise<void>((resolve, reject) => {
          res.sendFile(path.resolve(String(asset.file_path)), { dotfiles: "allow" }, (err) => err ? reject(err) : resolve());
        });
        return;
      }
      throw new SquadiaError(404, "Arquivo não encontrado no projeto HyperFrames.");
    } catch (err) {
      sendError(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Three.js 3D project document + CSP-strict preview (shared HyperFrames/Three runtime)
  // -------------------------------------------------------------------------

  router.get("/creative/three/runtime/:file", async (req: Request, res: Response) => {
    try {
      if (String(req.params.file) !== THREE_RUNTIME_FILENAME) throw new SquadiaError(404, "Arquivo de runtime não encontrado.");
      const runtimePath = await resolveThreeRuntimePath();
      if (!runtimePath) throw new SquadiaError(404, "Runtime local Three.js não encontrado.");
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.send(await readFile(runtimePath, "utf8"));
    } catch (err) {
      sendError(res, err);
    }
  });

  router.get("/creative/three/projects/:id/document", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, name, version, document from ${sql.raw(T.projects)}
        where id = ${id} and company_id = ${companyId} limit 1
      `);
      const project = rows[0];
      if (!project) throw new SquadiaError(404, "Projeto 3D não encontrado.");
      const document = asRecord(project.document);
      const metadata = asRecord(document.metadata);
      const three = asRecord(metadata.three);
      const scene = asRecord(three.scene3d);
      if (scene.schema !== "squadia.3d.scene.v1") throw new SquadiaError(400, "Projeto não é uma cena 3D Three.js (squadia.3d.scene.v1).");
      const assets = await readThreeAssetsData(database, companyId, scene);
      res.json({
        projectId: id,
        companyId,
        name: String(project.name ?? scene.name ?? "Cena 3D"),
        version: Number(project.version ?? 1),
        clientId: project.client_id ?? null,
        campaignId: project.campaign_id ?? null,
        scene3d: scene,
        assets: assets.assets,
        warnings: assets.warnings,
        runtimeVersion: asString(three.runtimeVersion) || null,
        previewUrl: `/api/squadia/creative/three/projects/${id}/view/${companyId}/index.html`,
        editorUrl: `/studio?project=${encodeURIComponent(id)}&tab=3d`,
        runtimeUrl: "/three/squadia-three-runtime.min.js",
      });
    }, res);
  });

  router.get(/^\/creative\/three\/projects\/([0-9a-f-]{36})\/view\/([0-9a-f-]{36})\/(.+)$/i, async (req: Request, res: Response) => {
    try {
      if (!db) throw new SquadiaError(503, "Banco de dados indisponível.");
      const params = req.params as unknown as Record<string, string>;
      const projectId = params["0"] ?? "";
      const companyId = params["1"] ?? "";
      let rel = params["2"] ?? "";
      try { rel = decodeURIComponent(rel); } catch { /* keep raw */ }
      rel = rel.replace(/^\/+/, "");
      if (!rel) rel = "index.html";
      if (rel.includes("..") || rel.includes("\0")) throw new SquadiaError(400, "Caminho inválido.");
      const securityHeaders: Record<string, string> = {
        "Content-Security-Policy": THREE_PREVIEW_CSP,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "private, no-store",
      };
      const sendHeaders = () => { for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v); };

      if (rel === "assets/vendor/gsap.min.js") {
        const gsapPath = await resolveHyperframesGsapPath();
        if (!gsapPath) throw new SquadiaError(404, "GSAP local do componente HyperFrames não encontrado.");
        sendHeaders();
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(await readFile(gsapPath, "utf8"));
        return;
      }
      if (rel === THREE_RUNTIME_ASSET) {
        const runtimePath = await resolveThreeRuntimePath();
        if (!runtimePath) throw new SquadiaError(404, "Runtime local Three.js não encontrado. Execute o build do plugin e abra uma cena 3D no Studio.");
        sendHeaders();
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(await readFile(runtimePath, "utf8"));
        return;
      }
      if (rel.startsWith("assets/vendor/fonts/")) {
        const file = path.basename(rel.slice("assets/vendor/fonts/".length));
        if (!THREE_FONT_FILES.has(file)) throw new SquadiaError(404, "Fonte não permitida.");
        const fontsDir = await resolveThreeFontsDir();
        if (!fontsDir) throw new SquadiaError(404, "Fontes locais não encontradas.");
        const fontPath = path.resolve(fontsDir, file);
        if (!fontPath.startsWith(path.resolve(fontsDir) + path.sep)) throw new SquadiaError(400, "Caminho inválido.");
        const info = await stat(fontPath).catch(() => null);
        if (!info?.isFile()) throw new SquadiaError(404, "Fonte não encontrada.");
        sendHeaders();
        res.setHeader("Content-Type", "font/ttf");
        res.send(await readFile(fontPath));
        return;
      }
      if (rel.startsWith("assets/vendor/three/draco/") || rel.startsWith("assets/vendor/three/basis/")) {
        const sub = rel.startsWith("assets/vendor/three/draco/") ? "draco" : "basis";
        const file = path.basename(rel.slice(`assets/vendor/three/${sub}/`.length));
        if (!/^[A-Za-z0-9._-]+$/.test(file) || !/\.(js|wasm)$/i.test(file)) throw new SquadiaError(404, "Decoder não permitido.");
        const dir = await resolveThreeDecoderDir(sub);
        if (!dir) throw new SquadiaError(404, "Decoder local não encontrado.");
        const filePath = path.resolve(dir, file);
        if (!filePath.startsWith(path.resolve(dir) + path.sep)) throw new SquadiaError(400, "Caminho inválido.");
        const info = await stat(filePath).catch(() => null);
        if (!info?.isFile()) throw new SquadiaError(404, "Decoder não encontrado.");
        sendHeaders();
        res.setHeader("Content-Type", file.endsWith(".wasm") ? "application/wasm" : "application/javascript; charset=utf-8");
        res.send(await readFile(filePath));
        return;
      }
      if (rel === "index.html") {
        const rows = await rowsOf(db, sql`select id, company_id, document from ${sql.raw(T.projects)} where id = ${projectId} and company_id = ${companyId} limit 1`);
        const project = rows[0];
        if (!project) throw new SquadiaError(404, "Projeto 3D não encontrado.");
        const document = asRecord(project.document);
        const metadata = asRecord(document.metadata);
        const three = asRecord(metadata.three);
        const scene = asRecord(three.scene3d);
        if (scene.schema !== "squadia.3d.scene.v1") throw new SquadiaError(400, "Projeto não é uma cena 3D Three.js.");
        const template = asString(three.previewHtml);
        if (!template) throw new SquadiaError(404, "Preview do projeto 3D ainda não foi gerado; abra a cena no Studio ou execute creative_3d_scene_preview.");
        const { assets } = await readThreeAssetsData(db, companyId, scene);
        let html = template;
        if (html.includes("/*__SQUADIA_THREE_ASSETS_JSON__*/{}")) {
          html = html.replace("/*__SQUADIA_THREE_ASSETS_JSON__*/{}", safeThreeJsonForScript(assets));
        }
        sendHeaders();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        if (typeof req.query.token === "string" && req.query.token.trim()) {
          res.setHeader("Set-Cookie", `squadia_session=${encodeURIComponent(req.query.token.trim())}; Path=/api/squadia; HttpOnly; SameSite=Strict`);
        }
        res.send(html);
        return;
      }
      throw new SquadiaError(404, "Arquivo não encontrado no preview 3D.");
    } catch (err) {
      sendError(res, err);
    }
  });
  // -------------------------------------------------------------------------
  // Landing Page Intelligence & Website Builder (fb28)
  // -------------------------------------------------------------------------

  const LANDING_PROJECT_SCHEMA = "squadia.landing.project.v1";
  const LANDING_SCHEMA = "squadia.landing.v1";
  const LANDING_PREVIEW_CSP = THREE_PREVIEW_CSP;
  const LANDING_FONT_FILES = new Set([
    "Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf", "Inter-ExtraBold.ttf",
    "Poppins-Regular.ttf", "Poppins-SemiBold.ttf", "Poppins-Bold.ttf",
    "DMSerifDisplay-Regular.ttf", "BebasNeue-Regular.ttf",
  ]);

  const resolveLandingFontsDir = async (): Promise<string | null> =>
    firstExistingDir([
      ...workspacePluginCandidates("assets", "fonts"),
      ...workspacePluginCandidates("dist", "fonts"),
      path.join(resolveCreativeDataDir(), "studio", "three", "fonts"),
    ]);

  const landingProjectSelect = async (database: Db, companyId: string, id: string): Promise<Record<string, unknown> | null> => {
    const rows = await rowsOf(database, sql`
      select id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status, document, thumbnail_artifact_id, created_by, created_at, updated_at
      from ${sql.raw(T.projects)}
      where id = ${id} and company_id = ${companyId} limit 1
    `);
    const row = rows[0];
    if (!row) return null;
    const meta = asRecord(asRecord(asRecord(row.document).metadata).landing);
    if (meta.schema !== LANDING_PROJECT_SCHEMA && meta.landingSchema !== LANDING_SCHEMA) return null;
    return row;
  };

  const landingProjectRoute = (
    pathPattern: string,
    kind: string,
    toolName: string,
    timeoutMs: number,
    label: string,
    pickParams: (body: Record<string, unknown>, companyId: string, projectId: string) => Record<string, unknown>,
  ) => {
    router.post(pathPattern, async (req: Request, res: Response) => {
      await withDb(async (database) => {
        const body = asRecord(req.body);
        const companyId = requireCompany(body.companyId ?? req.query.companyId);
        const id = requireUuid(req.params.id, "projectId");
        const row = await landingProjectSelect(database, companyId, id);
        if (!row) throw new SquadiaError(404, "Projeto de landing page não encontrado.");
        const params = { companyId, projectId: id, ...pickParams(body, companyId, id) };
        const jobId = await enqueueCreativeJob(database, { companyId, projectId: id, toolName, kind, params, timeoutMs, label });
        res.status(202).json({ jobId, projectId: id, status: "queued", kind });
      }, res);
    });
  };

  router.post("/creative/landing/create", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const prompt = (asString(body.prompt) || asString(body.objective) || asString(asRecord(body.brief).objective)).trim();
      const name = asString(body.name).trim().slice(0, 160);
      if (!prompt && !name && Object.keys(asRecord(body.brief)).length === 0) {
        throw new SquadiaError(400, "Descreva o objetivo da página (prompt/brief) ou informe um nome.");
      }
      const referenceAnalysisIdRaw = asString(body.referenceAnalysisId).trim();
      const referenceAnalysisId = referenceAnalysisIdRaw ? requireUuid(referenceAnalysisIdRaw, "referenceAnalysisId") : null;
      const params: Record<string, unknown> = {
        companyId,
        ...(clientId ? { clientId } : {}),
        ...(campaignId ? { campaignId } : {}),
        archetype: asString(body.archetype) || asString(body.template) || undefined,
        name: name || undefined,
        prompt: prompt || undefined,
        objective: asString(body.objective) || undefined,
        brief: body.brief && typeof body.brief === "object" && !Array.isArray(body.brief) ? body.brief : undefined,
        palette: body.palette && typeof body.palette === "object" && !Array.isArray(body.palette) ? body.palette : undefined,
        fonts: body.fonts && typeof body.fonts === "object" && !Array.isArray(body.fonts) ? body.fonts : undefined,
        assets: Array.isArray(body.assets) ? body.assets : undefined,
        logoAssetId: asString(body.logoAssetId) || undefined,
        heroAssetId: asString(body.heroAssetId) || undefined,
        referenceAssetIds: Array.isArray(body.referenceAssetIds) ? body.referenceAssetIds : undefined,
        referenceAnalysisId: referenceAnalysisId ?? undefined,
        saveMemory: body.saveMemory !== false,
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, toolName: "creative_landing_page_create", kind: "landing.create", params,
        timeoutMs: 10 * 60_000, label: "Criando landing page na fila",
      });
      res.status(202).json({ jobId, status: "queued", kind: "landing.create" });
    }, res);
  });

  router.post("/creative/landing/analyze-reference", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const assetIdRaw = asString(body.assetId).trim();
      const sourceRaw = body.source && typeof body.source === "object" && !Array.isArray(body.source) ? asRecord(body.source) : null;
      if (!assetIdRaw && !sourceRaw && !asString(body.html) && Object.keys(asRecord(body.traits)).length === 0) {
        throw new SquadiaError(400, "Informe assetId (biblioteca), source (anexo/artefato/arquivo/dataBase64), html ou traits da referência.");
      }
      const clientId = asString(body.clientId).trim() || null;
      const campaignId = asString(body.campaignId).trim() || null;
      const params: Record<string, unknown> = {
        companyId,
        ...(clientId ? { clientId } : {}),
        ...(campaignId ? { campaignId } : {}),
        assetId: assetIdRaw ? requireUuid(assetIdRaw, "assetId") : undefined,
        source: sourceRaw ?? undefined,
        name: asString(body.name) || undefined,
        platform: asString(body.platform) || undefined,
        sourceUrl: asString(body.sourceUrl) || undefined,
        description: asString(body.description) || undefined,
        traits: body.traits && typeof body.traits === "object" && !Array.isArray(body.traits) ? body.traits : undefined,
        html: asString(body.html) || undefined,
        visualReview: body.visualReview !== false,
        authorizeSpend: body.authorizeSpend === true,
        visionProvider: asString(body.visionProvider) || undefined,
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, toolName: "creative_landing_page_analyze_reference", kind: "landing.analyze-reference", params,
        timeoutMs: 10 * 60_000, label: "Analisando referência visual na fila",
      });
      res.status(202).json({ jobId, status: "queued", kind: "landing.analyze-reference" });
    }, res);
  });

  router.get("/creative/landing/projects", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId ?? req.query.company_id);
      const rows = await rowsOf(database, sql`
        select id, company_id, client_id, campaign_id, name, kind, width, height, fps, duration_ms, version, status, document, thumbnail_artifact_id, created_by, created_at, updated_at
        from ${sql.raw(T.projects)}
        where company_id = ${companyId} and kind = 'landing'
        order by updated_at desc limit 100
      `);
      const projects = [];
      for (const row of rows) {
        const document = asRecord(row.document);
        const meta = asRecord(asRecord(document.metadata).landing);
        if (meta.schema !== LANDING_PROJECT_SCHEMA && meta.landingSchema !== LANDING_SCHEMA) continue;
        const landingDoc = asRecord(meta.document);
        const publication = asRecord(meta.publication);
        const localPub = asRecord(publication.local);
        const externalPub = asRecord(publication.external);
        const latestPub = asRecord(publication.latest);
        const localUrl = asString(localPub.siteUrl) || asString(localPub.indexUrl);
        const externalUrl = asString(externalPub.url);
        const openUrl = localUrl || externalUrl || null;
        const lastAudit = asRecord(meta.lastAudit);
        const auditScores = asRecord(lastAudit.scores);
        const palette = asRecord(asRecord(landingDoc.theme).palette);
        projects.push({
          id: String(row.id),
          companyId: String(row.company_id),
          clientId: row.client_id ?? null,
          campaignId: row.campaign_id ?? null,
          name: String(row.name),
          version: Number(row.version),
          status: String(row.status),
          archetype: asString(landingDoc.archetype) || null,
          brandName: asString(landingDoc.brandName) || null,
          sourceHash: asString(meta.sourceHash) || null,
          sectionCount: Array.isArray(landingDoc.sections) ? landingDoc.sections.length : 0,
          updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
          createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
          previewUrl: `/api/squadia/creative/landing/projects/${String(row.id)}/view/${companyId}/index.html`,
          editorUrl: `/studio?project=${String(row.id)}&tab=landing`,
          openUrl,
          openUrlKind: localUrl ? "local" : externalUrl ? "external" : null,
          publication: {
            localUrl: localUrl || null,
            externalUrl: externalUrl || null,
            externalAdapter: asString(externalPub.adapter) || null,
            latestAdapter: asString(latestPub.adapter) || null,
            publishedAt: asString(latestPub.publishedAt) || asString(localPub.publishedAt) || asString(externalPub.publishedAt) || null,
            projectVersion: asNumber(latestPub.projectVersion) ?? null,
          },
          lastAudit: {
            passed: lastAudit.passed === true,
            overall: asNumber(auditScores.overall) ?? null,
            checkedAt: asString(lastAudit.checkedAt) || null,
          },
          palette: {
            primary: asString(palette.primary) || null,
            background: asString(palette.background) || null,
            accent: asString(palette.accent) || null,
            ink: asString(palette.ink) || null,
          },
          thumbnailArtifactId: row.thumbnail_artifact_id ?? null,
        });
      }
      res.json({ projects });
    }, res);
  });

  router.get("/creative/landing/projects/:id", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId ?? req.query.company_id);
      const id = requireUuid(req.params.id, "projectId");
      const row = await landingProjectSelect(database, companyId, id);
      if (!row) throw new SquadiaError(404, "Projeto de landing page não encontrado.");
      const meta = asRecord(asRecord(asRecord(row.document).metadata).landing);
      const landingDoc = asRecord(meta.document);
      const versions = await rowsOf(database, sql`
        select id, project_id, company_id, version, sha256, summary, created_at from ${sql.raw(T.versions)}
        where project_id = ${id} and company_id = ${companyId} order by version desc limit 60
      `);
      const includeDocuments = asString(req.query.includeVersionDocuments) === "1" || asString(req.query.includeVersionDocuments) === "true";
      const versionList = [];
      for (const v of versions) {
        const summary = asRecord(v.summary);
        versionList.push({
          id: String(v.id),
          version: Number(v.version),
          sha256: String(v.sha256 ?? ""),
          summary,
          createdAt: v.created_at instanceof Date ? v.created_at.toISOString() : String(v.created_at),
          ...(includeDocuments ? { document: summary.landingDocument ?? null } : {}),
        });
      }
      const filesMeta = asRecord(meta.files);
      res.json({
        project: mapProject(row, false),
        document: landingDoc,
        landing: {
          schema: meta.schema,
          landingSchema: meta.landingSchema,
          archetype: asRecord(landingDoc).archetype ?? null,
          sourceHash: meta.sourceHash ?? null,
          previewMode: meta.previewMode ?? null,
          publication: asRecord(meta.publication),
          lastAudit: asRecord(meta.lastAudit),
          lastRender: asRecord(meta.lastRender),
          files: Object.keys(filesMeta).length > 0 ? { "index.html": String(filesMeta["index.html"] ?? "").length, "styles.css": String(filesMeta["styles.css"] ?? "").length, "app.js": String(filesMeta["app.js"] ?? "").length } : null,
        },
        sourceHash: meta.sourceHash ?? null,
        previewUrl: `/api/squadia/creative/landing/projects/${id}/view/${companyId}/index.html`,
        editorUrl: `/studio?project=${id}&tab=landing`,
        versions: versionList,
      });
    }, res);
  });

  router.get("/creative/landing/projects/:id/versions/:version", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const companyId = requireCompany(req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      const versionNum = Number(req.params.version);
      if (!Number.isFinite(versionNum) || versionNum < 1) throw new SquadiaError(400, "Versão inválida.");
      const rows = await rowsOf(database, sql`
        select id, version, sha256, summary, document, created_at from ${sql.raw(T.versions)}
        where project_id = ${id} and company_id = ${companyId} and version = ${Math.round(versionNum)} limit 1
      `);
      const row = rows[0];
      if (!row) throw new SquadiaError(404, "Versão da landing page não encontrada.");
      const document = asRecord(row.document);
      const meta = asRecord(asRecord(document.metadata).landing);
      res.json({
        id: String(row.id),
        version: Number(row.version),
        sha256: String(row.sha256 ?? ""),
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        summary: asRecord(row.summary),
        landing: asRecord(meta.document),
        files: asRecord(meta.files),
      });
    }, res);
  });

  router.post("/creative/landing/projects/:id/edit", async (req: Request, res: Response) => {
    await withDb(async (database) => {
      const body = asRecord(req.body);
      const companyId = requireCompany(body.companyId ?? req.query.companyId);
      const id = requireUuid(req.params.id, "projectId");
      if (!asString(body.instruction).trim() && !Array.isArray(body.operations) && asNumber(body.rollbackVersion) === undefined) {
        throw new SquadiaError(400, "Informe instruction, operations ou rollbackVersion para editar.");
      }
      const row = await landingProjectSelect(database, companyId, id);
      if (!row) throw new SquadiaError(404, "Projeto de landing page não encontrado.");
      const params: Record<string, unknown> = {
        companyId, projectId: id,
        instruction: asString(body.instruction) || undefined,
        operations: Array.isArray(body.operations) ? body.operations : undefined,
        rollbackVersion: asNumber(body.rollbackVersion),
        note: asString(body.note) || undefined,
      };
      const jobId = await enqueueCreativeJob(database, {
        companyId, projectId: id, toolName: "creative_landing_page_edit", kind: "landing.edit", params,
        timeoutMs: 10 * 60_000, label: "Editando landing page na fila",
      });
      res.status(202).json({ jobId, projectId: id, status: "queued", kind: "landing.edit" });
    }, res);
  });

  landingProjectRoute("/creative/landing/projects/:id/preview", "landing.preview", "creative_landing_page_preview", 10 * 60_000, "Gerando preview da landing page", (body) => ({
    viewport: asString(body.viewport) || undefined,
  }));
  landingProjectRoute("/creative/landing/projects/:id/render", "landing.render", "creative_landing_page_render", 20 * 60_000, "Renderizando landing page na fila", (body) => ({
    viewports: Array.isArray(body.viewports) ? body.viewports : undefined,
    formats: Array.isArray(body.formats) ? body.formats : undefined,
    pdf: body.pdf === true,
    saveToLibrary: body.saveToLibrary !== false,
  }));
  landingProjectRoute("/creative/landing/projects/:id/audit", "landing.audit", "creative_landing_page_audit", 20 * 60_000, "Auditando landing page na fila", (body) => ({
    threshold: asNumber(body.threshold),
    visualReview: body.visualReview !== false,
    authorizeSpend: body.authorizeSpend === true,
    visionProvider: asString(body.visionProvider) || undefined,
    registerArtifacts: body.registerArtifacts !== false,
  }));
  landingProjectRoute("/creative/landing/projects/:id/optimize", "landing.optimize", "creative_landing_page_optimize", 30 * 60_000, "Otimizando landing page na fila", (body) => ({
    cycles: asNumber(body.cycles),
    threshold: asNumber(body.threshold),
    instruction: asString(body.instruction) || undefined,
    operations: Array.isArray(body.operations) ? body.operations : undefined,
    registerArtifacts: body.registerArtifacts !== false,
  }));
  landingProjectRoute("/creative/landing/projects/:id/export", "landing.export", "creative_landing_page_export", 10 * 60_000, "Exportando landing page na fila", (body) => ({
    format: asString(body.format) || "zip",
    filename: asString(body.filename) || undefined,
    saveToLibrary: body.saveToLibrary !== false,
    registerArtifact: body.registerArtifact !== false,
  }));
  landingProjectRoute("/creative/landing/projects/:id/publish", "landing.publish", "creative_landing_page_publish", 15 * 60_000, "Publicando landing page na fila", (body) => ({
    adapter: asString(body.adapter) || "local",
    authorize: body.authorize === true,
    siteName: asString(body.siteName) || undefined,
    branch: asString(body.branch) || undefined,
    teamId: asString(body.teamId) || undefined,
    projectName: asString(body.projectName) || undefined,
    accountId: asString(body.accountId) || undefined,
    siteId: asString(body.siteId) || undefined,
    endpoint: asString(body.endpoint) || undefined,
    bucket: asString(body.bucket) || undefined,
    region: asString(body.region) || undefined,
    prefix: asString(body.prefix) || undefined,
    apiBaseUrl: asString(body.apiBaseUrl) || undefined,
    publicBaseUrl: asString(body.publicBaseUrl) || undefined,
    commitMessage: asString(body.commitMessage) || undefined,
    // Credentials are resolved from the host secret vault by reference. Raw values are accepted only for local/self-hosted adapters and never echoed back.
    tokenRef: asString(body.tokenRef) || undefined,
    accessKeyIdRef: asString(body.accessKeyIdRef) || undefined,
    secretAccessKeyRef: asString(body.secretAccessKeyRef) || undefined,
    sessionTokenRef: asString(body.sessionTokenRef) || undefined,
    webhookSecretRef: asString(body.webhookSecretRef) || undefined,
    ...(asString(body.token) ? { token: asString(body.token) } : {}),
    ...(asString(body.accessKeyId) ? { accessKeyId: asString(body.accessKeyId) } : {}),
    ...(asString(body.secretAccessKey) ? { secretAccessKey: asString(body.secretAccessKey) } : {}),
  }));
  landingProjectRoute("/creative/landing/projects/:id/ab-test", "landing.ab-test", "creative_landing_page_ab_test", 10 * 60_000, "Configurando teste A/B na fila", (body) => ({
    action: asString(body.action) || undefined,
    testId: asString(body.testId) || undefined,
    name: asString(body.name) || undefined,
    hypothesis: asString(body.hypothesis) || undefined,
    metric: asString(body.metric) || undefined,
    variant: body.variant && typeof body.variant === "object" && !Array.isArray(body.variant) ? body.variant : undefined,
    changes: Array.isArray(body.changes) ? body.changes : undefined,
    instruction: asString(body.instruction) || undefined,
    results: Array.isArray(body.results) ? body.results : undefined,
  }));

  // CSP-strict preview for landing pages (assets injected server-side from the asset library).
  router.get(/^\/creative\/landing\/projects\/([0-9a-f-]{36})\/view\/([0-9a-f-]{36})\/(.+)$/i, async (req: Request, res: Response) => {
    try {
      if (!db) throw new SquadiaError(503, "Banco de dados indisponível.");
      const params = req.params as unknown as Record<string, string>;
      const projectId = params["0"] ?? "";
      const companyId = params["1"] ?? "";
      let rel = params["2"] ?? "";
      try { rel = decodeURIComponent(rel); } catch { /* keep raw */ }
      rel = rel.replace(/^\/+/, "") || "index.html";
      if (rel.includes("..") || rel.includes("\0") || rel.includes("\\")) throw new SquadiaError(400, "Caminho inválido.");
      const securityHeaders: Record<string, string> = {
        "Content-Security-Policy": LANDING_PREVIEW_CSP,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "private, no-store",
      };
      const sendHeaders = () => { for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v); };

      if (rel === "assets/vendor/three/squadia-three-runtime.min.js") {
        const runtimePath = await resolveThreeRuntimePath();
        if (!runtimePath) throw new SquadiaError(404, "Runtime local Three.js não encontrado.");
        sendHeaders();
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(await readFile(runtimePath, "utf8"));
        return;
      }
      if (rel.startsWith("assets/fonts/")) {
        const file = path.basename(rel.slice("assets/fonts/".length));
        if (!LANDING_FONT_FILES.has(file)) throw new SquadiaError(404, "Fonte não permitida.");
        const fontsDir = await resolveLandingFontsDir();
        if (!fontsDir) throw new SquadiaError(404, "Fontes locais não encontradas.");
        const fontPath = path.resolve(fontsDir, file);
        if (!fontPath.startsWith(path.resolve(fontsDir) + path.sep)) throw new SquadiaError(400, "Caminho inválido.");
        const info = await stat(fontPath).catch(() => null);
        if (!info?.isFile()) throw new SquadiaError(404, "Fonte não encontrada.");
        sendHeaders();
        res.setHeader("Content-Type", "font/ttf");
        res.send(await readFile(fontPath));
        return;
      }

      const rows = await rowsOf(db, sql`select id, company_id, client_id, campaign_id, document from ${sql.raw(T.projects)} where id = ${projectId} and company_id = ${companyId} limit 1`);
      const project = rows[0];
      if (!project) throw new SquadiaError(404, "Projeto de landing page não encontrado.");
      const document = asRecord(project.document);
      const meta = asRecord(asRecord(document.metadata).landing);
      if (meta.schema !== LANDING_PROJECT_SCHEMA && meta.landingSchema !== LANDING_SCHEMA) throw new SquadiaError(400, "Projeto não é uma landing page.");
      const landingDoc = asRecord(meta.document);
      if (landingDoc.schema !== LANDING_SCHEMA) throw new SquadiaError(400, "Documento de landing page ausente ou inválido.");
      const files = asRecord(meta.files);

      if (rel === "index.html" || rel === "styles.css" || rel === "app.js") {
        let content = asString(files[rel]);
        if (!content) throw new SquadiaError(404, rel === "index.html" ? "Preview da landing page ainda não foi gerado." : "Arquivo de preview não encontrado.");
        if (rel === "index.html") {
          const assetsData: Record<string, { base64: string; contentType: string }> = {};
          const refs = Array.isArray(landingDoc.assets) ? landingDoc.assets as Array<Record<string, unknown>> : [];
          let totalBytes = 0;
          for (const ref of refs) {
            const assetPath = asString(ref.path);
            const assetId = asString(ref.assetId);
            if (!assetPath.startsWith("assets/") || assetPath.includes("..") || assetPath.includes("\0")) continue;
            if (!assetId || !UUID_RE.test(assetId)) continue;
            const assetRows = await rowsOf(db, sql`
              select id, company_id, client_id, campaign_id, content_type, file_path, status from ${sql.raw(T.assets)}
              where id = ${assetId} and company_id = ${companyId} limit 1
            `);
            const asset = assetRows[0];
            if (!asset || asset.status === "archived") continue;
            if (asset.client_id && String(asset.client_id) !== String(project.client_id ?? "")) continue;
            if (asset.campaign_id && String(asset.campaign_id) !== String(project.campaign_id ?? "")) continue;
            const filePath = String(asset.file_path ?? "");
            const info = await stat(filePath).catch(() => null);
            if (!info?.isFile() || info.size > 64 * 1024 * 1024) continue;
            totalBytes += info.size;
            if (totalBytes > 128 * 1024 * 1024) throw new SquadiaError(413, "Ativos da landing page excedem 128 MB no preview.");
            const bytes = await readFile(filePath);
            assetsData[assetPath] = { base64: bytes.toString("base64"), contentType: String(asset.content_type || ref.contentType || "application/octet-stream") };
          }
          content = content.replace("/*__SQUADIA_LANDING_ASSETS_JSON__*/{}", safeThreeJsonForScript(assetsData));
        }
        sendHeaders();
        res.setHeader("Content-Type", rel === "index.html" ? "text/html; charset=utf-8" : rel === "styles.css" ? "text/css; charset=utf-8" : "application/javascript; charset=utf-8");
        if (rel === "index.html" && typeof req.query.token === "string" && req.query.token.trim()) {
          res.setHeader("Set-Cookie", `squadia_landing_preview=${encodeURIComponent(req.query.token.trim())}; Path=/api/squadia/creative/landing; HttpOnly; SameSite=Strict`);
        }
        res.send(content);
        return;
      }

      const refs = Array.isArray(landingDoc.assets) ? landingDoc.assets as Array<Record<string, unknown>> : [];
      const assetRef = refs.find((entry) => asString(entry.path) === rel);
      if (assetRef && asString(assetRef.assetId)) {
        const assetId = requireUuid(asString(assetRef.assetId), "assetId");
        const assetRows = await rowsOf(db, sql`
          select id, company_id, client_id, campaign_id, content_type, file_path, status from ${sql.raw(T.assets)}
          where id = ${assetId} and company_id = ${companyId} limit 1
        `);
        const asset = assetRows[0];
        if (!asset) throw new SquadiaError(404, "Ativo da landing page não encontrado.");
        if (asset.status === "archived") throw new SquadiaError(410, "Ativo arquivado.");
        if (asset.client_id && String(asset.client_id) !== String(project.client_id ?? "")) throw new SquadiaError(403, "Ativo pertence a outro cliente.");
        if (asset.campaign_id && String(asset.campaign_id) !== String(project.campaign_id ?? "")) throw new SquadiaError(403, "Ativo pertence a outra campanha.");
        const info = await stat(String(asset.file_path)).catch(() => null);
        if (!info?.isFile()) throw new SquadiaError(404, "Arquivo do ativo não encontrado.");
        sendHeaders();
        res.setHeader("Content-Type", String(asset.content_type || assetRef.contentType || "application/octet-stream"));
        await new Promise<void>((resolve, reject) => {
          res.sendFile(path.resolve(String(asset.file_path)), { dotfiles: "allow" }, (err) => (err ? reject(err) : resolve()));
        });
        return;
      }
      throw new SquadiaError(404, "Arquivo não encontrado no preview da landing page.");
    } catch (err) {
      sendError(res, err);
    }
  });

}
