import { CreativeError, errorMessageOf } from "./errors.js";
import { newId, nowIso } from "./paths.js";
import type {
  CreativeAssetRow,
  CreativeDb,
  CreativeMemoryFilter,
  CreativeMemoryKind,
  CreativeMemoryRow,
  CreativeMemoryScope,
  HostLogger,
  JsonObject,
} from "./types.js";


/** Extracts prompt tokens from a saved memory (description + common structured/creative fields). */
export function memoryPromptTokens(item: Pick<CreativeMemoryRow, "kind" | "name" | "description" | "content">): string[] {
  const tokens: string[] = [];
  const content = (item.content ?? {}) as JsonObject;
  if (item.kind === "negative") {
    const explicit = typeof content.negative === "string" ? content.negative.trim() : "";
    return explicit ? [explicit] : [];
  }
  if (typeof item.description === "string" && item.description.trim()) tokens.push(item.description.trim().slice(0, 400));
  for (const key of ["promptSuffix", "prompt", "style", "lighting", "camera", "composition", "notes", "visualDescription"]) {
    const value = content[key];
    if (typeof value === "string" && value.trim()) tokens.push(value.trim());
  }
  for (const key of ["styleTokens", "keywords", "promptTokens", "palette", "brandConstraints", "mustPreserve", "visualStyle", "negativeTokens"]) {
    const list = content[key];
    if (Array.isArray(list)) {
      for (const entry of list) {
        if (typeof entry === "string" && entry.trim()) tokens.push(entry.trim());
      }
    } else if (typeof list === "string" && list.trim()) {
      tokens.push(list.trim());
    }
  }
  const continuity = content.continuity;
  if (continuity && typeof continuity === "object" && !Array.isArray(continuity)) {
    for (const [key, value] of Object.entries(continuity as JsonObject)) {
      if (typeof value === "string" && value.trim()) tokens.push(`${key}: ${value.trim()}`);
    }
  }
  const typography = content.typography;
  if (typography && typeof typography === "object" && !Array.isArray(typography)) {
    for (const [key, value] of Object.entries(typography as JsonObject)) {
      if (typeof value === "string" && value.trim()) tokens.push(`tipografia ${key}: ${value.trim()}`);
    }
  }
  return [...new Set(tokens)].slice(0, 24);
}

export const CREATIVE_MEMORY_KINDS: readonly CreativeMemoryKind[] = [
  "brand-identity",
  "logo",
  "typography",
  "character",
  "product",
  "packaging",
  "scenery",
  "photo-style",
  "palette",
  "scene-continuity",
  "campaign",
  "style-reference",
  "video-reference",
  "video-analysis",
  "storyboard",
  "camera-style",
  "negative",
  "other",
];

const MEMORY_SCOPES: readonly CreativeMemoryScope[] = ["company", "client", "campaign"];

export interface SaveCreativeMemoryInput {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  kind?: string;
  name: string;
  description?: string | null;
  tags?: string[];
  scope?: CreativeMemoryScope;
  sharedWith?: string[];
  assetId?: string | null;
  referenceAssetIds?: string[];
  content?: JsonObject;
  status?: "active" | "archived";
  approved?: boolean;
  createdBy?: string | null;
  /**
   * Explicit authorization to reference an asset owned by another client.
   * Without it, cross-client references are rejected.
   */
  shareExistingAsset?: boolean;
}

export interface CreativeMemoryUpdateInput {
  name?: string;
  description?: string | null;
  tags?: string[];
  kind?: string;
  scope?: CreativeMemoryScope;
  sharedWith?: string[];
  assetId?: string | null;
  referenceAssetIds?: string[];
  content?: JsonObject;
  status?: "active" | "archived";
  approved?: boolean;
}

export interface CreativeMemoryContext {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  briefText?: string | null;
  keywords?: string[];
  kinds?: string[];
  limit?: number;
}

export interface ResolvedCreativeMemory {
  items: CreativeMemoryRow[];
  referenceAssetIds: string[];
  styleTokens: string[];
  negativeTokens: string[];
  continuity: JsonObject;
  brandConstraints: JsonObject;
  itemsByKind: Record<string, CreativeMemoryRow[]>;
  isolation: { applied: true; clientId: string | null; campaignId: string | null; excludedOtherClients: number };
}

export interface MemoryPromptReference {
  memoryId: string;
  kind: string;
  name: string;
  role: "product-photo" | "logo" | "style" | "character" | "scenery" | "photo-style" | "packaging" | "scene-continuity" | "campaign" | "other";
  assetId?: string;
  referenceAssetIds: string[];
  promptTokens: string[];
  content: JsonObject;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeKind(kind: unknown): string {
  const clean = asString(kind).toLowerCase().replace(/[_\s]+/g, "-");
  return (CREATIVE_MEMORY_KINDS as readonly string[]).includes(clean) ? clean : "other";
}

function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((tag) => String(tag ?? "").trim().toLowerCase()).filter((tag) => tag.length > 0 && tag.length <= 60))].slice(0, 40);
}

function normalizeSharedWith(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => String(value ?? "").trim()).filter((value) => value.length > 0 && value.length <= 120))].slice(0, 60);
}

function sanitizeContent(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, 8000);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth > 5) return null;
  if (Array.isArray(value)) return value.slice(0, 100).map((entry) => sanitizeContent(entry, depth + 1)).filter((entry) => entry !== null);
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 80) break;
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(key)) continue;
      const clean = sanitizeContent(entry, depth + 1);
      if (clean === null || clean === undefined) continue;
      output[key] = clean;
      count += 1;
    }
    return output;
  }
  return null;
}

function normalizedContent(raw: unknown): JsonObject {
  return (sanitizeContent(raw) as JsonObject | null) ?? {};
}

function normalizeScope(scope: unknown, clientId: string | null, campaignId: string | null): CreativeMemoryScope {
  const value = asString(scope) as CreativeMemoryScope;
  if (MEMORY_SCOPES.includes(value)) return value;
  if (campaignId) return "campaign";
  if (clientId) return "client";
  return "company";
}

export function memoryRoleForKind(kind: string): MemoryPromptReference["role"] {
  switch (kind) {
    case "product":
    case "packaging":
      return "product-photo";
    case "logo":
    case "brand-identity":
      return "logo";
    case "character":
      return "character";
    case "scenery":
      return "scenery";
    case "photo-style":
      return "photo-style";
    case "scene-continuity":
    case "video-reference":
    case "video-analysis":
    case "storyboard":
      return "scene-continuity";
    case "campaign":
      return "campaign";
    case "typography":
    case "palette":
    case "style-reference":
    case "camera-style":
      return "style";
    default:
      return "other";
  }
}

/**
 * Persistent creative memory with strict isolation by company, client and
 * campaign. Items scoped to a client/campaign are only visible inside that
 * scope unless explicitly shared via `sharedWith` (`client:<id>`,
 * `campaign:<id>` or raw client id).
 */
export class CreativeMemoryService {
  private readonly db: CreativeDb;
  private readonly logger?: HostLogger;

  constructor(options: { db: CreativeDb; logger?: HostLogger }) {
    this.db = options.db;
    this.logger = options.logger;
  }

  private async validateAsset(companyId: string, assetId: string, context: { clientId: string | null; campaignId?: string | null; shareExistingAsset?: boolean; label: string }): Promise<CreativeAssetRow> {
    const asset = await this.db.getAsset(assetId);
    if (!asset || asset.companyId !== companyId) {
      throw new CreativeError("memory_asset_not_found", `${context.label} não encontrado na biblioteca: ${assetId}`, { assetId });
    }
    if (asset.status === "archived") throw new CreativeError("memory_asset_archived", `${context.label} está arquivado: ${assetId}`, { assetId });
    if (asset.clientId && asset.clientId !== (context.clientId ?? null) && context.shareExistingAsset !== true) {
      throw new CreativeError(
        "reference_cross_client_forbidden",
        `O ativo ${asset.name} pertence ao cliente ${asset.clientId}; compartilhar com outro cliente exige autorização explícita (shareExistingAsset=true).`,
        { assetId, assetClientId: asset.clientId, requestedClientId: context.clientId },
      );
    }
    if (asset.campaignId && asset.campaignId !== (context.campaignId ?? null) && context.shareExistingAsset !== true) {
      throw new CreativeError(
        "reference_cross_campaign_forbidden",
        `O ativo ${asset.name} pertence à campanha ${asset.campaignId}; compartilhar com outra campanha/escopo exige autorização explícita (shareExistingAsset=true).`,
        { assetId, assetCampaignId: asset.campaignId, requestedCampaignId: context.campaignId ?? null },
      );
    }
    return asset;
  }

  async save(input: SaveCreativeMemoryInput): Promise<CreativeMemoryRow> {
    const companyId = asString(input.companyId);
    if (!companyId) throw new CreativeError("company_required", "companyId é obrigatório.");
    const name = asString(input.name).slice(0, 180);
    if (!name) throw new CreativeError("memory_name_required", "Informe um nome para a referência criativa.");
    const clientId = asString(input.clientId) || null;
    const campaignId = asString(input.campaignId) || null;
    const scope = normalizeScope(input.scope, clientId, campaignId);
    if (scope === "client" && !clientId) throw new CreativeError("memory_client_required", "Escopo client exige clientId.");
    if (scope === "campaign" && (!clientId || !campaignId)) throw new CreativeError("memory_campaign_required", "Escopo campaign exige clientId e campaignId.");
    const kind = normalizeKind(input.kind);
    const content = normalizedContent(input.content);
    const assetId = asString(input.assetId) || null;
    if (assetId) await this.validateAsset(companyId, assetId, { clientId, campaignId, shareExistingAsset: input.shareExistingAsset === true, label: "Ativo principal" });
    const referenceAssetIds = [...new Set((input.referenceAssetIds ?? []).map((id) => asString(id)).filter(Boolean))].slice(0, 30);
    for (const refId of referenceAssetIds) {
      await this.validateAsset(companyId, refId, { clientId, campaignId, shareExistingAsset: input.shareExistingAsset === true, label: "Ativo de referência" });
    }
    if (input.shareExistingAsset === true && assetId) {
      content.crossClientSharing = { authorized: true, savedAt: nowIso() };
    }
    const now = nowIso();
    const row: CreativeMemoryRow = {
      id: newId(),
      companyId,
      clientId,
      campaignId,
      kind,
      name,
      description: asString(input.description).slice(0, 4000) || null,
      tags: normalizeTags(input.tags),
      scope,
      sharedWith: normalizeSharedWith(input.sharedWith),
      assetId,
      referenceAssetIds,
      content,
      status: input.status === "archived" ? "archived" : "active",
      approved: input.approved !== false,
      createdBy: asString(input.createdBy) || null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insertMemoryItem(row);
    this.logger?.info("Referência de memória criativa salva", { memoryId: row.id, kind: row.kind, scope: row.scope });
    return row;
  }

  async get(companyId: string, id: string): Promise<CreativeMemoryRow> {
    const item = await this.db.getMemoryItem(id);
    if (!item || item.companyId !== companyId) throw new CreativeError("memory_not_found", `Referência criativa não encontrada: ${id}`);
    return item;
  }

  async update(companyId: string, id: string, patch: CreativeMemoryUpdateInput): Promise<CreativeMemoryRow> {
    const existing = await this.get(companyId, id);
    const clientId = existing.clientId;
    const next: Partial<CreativeMemoryRow> = { updatedAt: nowIso() };
    if (patch.name !== undefined) next.name = asString(patch.name).slice(0, 180) || existing.name;
    if (patch.description !== undefined) next.description = asString(patch.description).slice(0, 4000) || null;
    if (patch.tags !== undefined) next.tags = normalizeTags(patch.tags);
    if (patch.kind !== undefined) next.kind = normalizeKind(patch.kind);
    if (patch.scope !== undefined) {
      const scope = normalizeScope(patch.scope, existing.clientId, existing.campaignId);
      if (scope === "client" && !existing.clientId) throw new CreativeError("memory_client_required", "Escopo client exige clientId.");
      if (scope === "campaign" && (!existing.clientId || !existing.campaignId)) throw new CreativeError("memory_campaign_required", "Escopo campaign exige clientId e campaignId.");
      next.scope = scope;
    }
    if (patch.sharedWith !== undefined) next.sharedWith = normalizeSharedWith(patch.sharedWith);
    if (patch.assetId !== undefined) {
      const assetId = asString(patch.assetId) || null;
      if (assetId) await this.validateAsset(companyId, assetId, { clientId, campaignId: existing.campaignId, label: "Ativo principal" });
      next.assetId = assetId;
    }
    if (patch.referenceAssetIds !== undefined) {
      const ids = [...new Set(patch.referenceAssetIds.map((entry) => asString(entry)).filter(Boolean))].slice(0, 30);
      for (const refId of ids) await this.validateAsset(companyId, refId, { clientId, campaignId: existing.campaignId, label: "Ativo de referência" });
      next.referenceAssetIds = ids;
    }
    if (patch.content !== undefined) next.content = { ...existing.content, ...normalizedContent(patch.content) };
    if (patch.status !== undefined) next.status = patch.status === "archived" ? "archived" : "active";
    if (patch.approved !== undefined) next.approved = patch.approved;
    await this.db.updateMemoryItem(id, next);
    return (await this.db.getMemoryItem(id))!;
  }

  isVisible(item: CreativeMemoryRow, context: { companyId: string; clientId?: string | null; campaignId?: string | null }): boolean {
    if (item.companyId !== context.companyId) return false;
    if (item.status !== "active" || !item.approved) return false;
    const clientId = context.clientId ?? null;
    const campaignId = context.campaignId ?? null;
    const shared = new Set(item.sharedWith);
    if (clientId && (shared.has(clientId) || shared.has(`client:${clientId}`))) return true;
    if (campaignId && shared.has(`campaign:${campaignId}`)) return true;
    if (item.scope === "company") return true;
    if (!clientId) return false;
    if (item.clientId !== clientId) return false;
    if (item.scope === "client") return true;
    // campaign scope
    if (!campaignId) return false;
    return item.campaignId === campaignId;
  }

  async list(companyId: string, filter: Omit<CreativeMemoryFilter, "companyId"> & { enforceIsolation?: boolean } = {}): Promise<CreativeMemoryRow[]> {
    const rows = await this.db.listMemoryItems({
      companyId,
      kinds: filter.kinds,
      tags: filter.tags,
      activeOnly: filter.activeOnly !== false,
      limit: Math.max((filter.limit ?? 200) * 3, 300),
    });
    const visible = rows.filter((item) => item.companyId === companyId && (filter.enforceIsolation === false || this.isVisible(item, { companyId, clientId: filter.clientId ?? null, campaignId: filter.campaignId ?? null })));
    return visible.slice(0, Math.max(1, Math.min(filter.limit ?? 200, 300)));
  }

  /** Returns all visible items including an isolation audit count. */
  async listWithAudit(context: CreativeContext): Promise<{ items: CreativeMemoryRow[]; excludedOtherClients: number }> {
    const rows = await this.db.listMemoryItems({ companyId: context.companyId, kinds: context.kinds, tags: context.tags, activeOnly: true, limit: 1000 });
    const visible: CreativeMemoryRow[] = [];
    let excludedOtherClients = 0;
    for (const item of rows) {
      if (item.companyId !== context.companyId) continue;
      if (this.isVisible(item, context)) {
        visible.push(item);
        continue;
      }
      if (item.clientId && item.clientId !== (context.clientId ?? null)) excludedOtherClients += 1;
    }
    return { items: visible, excludedOtherClients };
  }

  private scoreItem(item: CreativeMemoryRow, context: CreativeContext): number {
    let score = 0;
    if (item.approved) score += 20;
    if (item.scope === "campaign" && context.campaignId && item.campaignId === context.campaignId) score += 40;
    if (item.scope === "client" && context.clientId && item.clientId === context.clientId) score += 25;
    if (["product", "packaging", "character", "logo", "brand-identity", "scene-continuity"].includes(item.kind)) score += 18;
    if (["photo-style", "scenery", "style-reference", "campaign", "palette", "typography"].includes(item.kind)) score += 10;
    const haystack = `${item.name} ${item.description ?? ""} ${item.tags.join(" ")} ${JSON.stringify(item.content).slice(0, 2000)}`.toLowerCase();
    const terms = new Set([
      ...(context.keywords ?? []),
      ...extractTerms(context.briefText ?? ""),
    ].map((term) => term.toLowerCase()).filter((term) => term.length >= 3));
    for (const term of terms) {
      if (haystack.includes(term)) score += 12;
    }
    return score;
  }

  /**
   * Resolves visible memory items for a production context, producing prompt
   * tokens, continuity parameters and reference asset ids.
   */
  async resolve(input: CreativeContext): Promise<ResolvedCreativeMemory> {
    const { items: visible, excludedOtherClients } = await this.listWithAudit(input);
    const limit = Math.max(1, Math.min(input.limit ?? 10, 30));
    const items = visible
      .map((item) => ({ item, score: this.scoreItem(item, input) }))
      .sort((a, b) => b.score - a.score || b.item.updatedAt.localeCompare(a.item.updatedAt))
      .slice(0, limit)
      .map((entry) => entry.item);
    const referenceAssetIds: string[] = [];
    const styleTokens: string[] = [];
    const negativeTokens: string[] = [];
    const continuity: JsonObject = {};
    const brandConstraints: JsonObject = {};
    const itemsByKind: Record<string, CreativeMemoryRow[]> = {};
    for (const item of items) {
      (itemsByKind[item.kind] ??= []).push(item);
      if (item.assetId && !referenceAssetIds.includes(item.assetId)) referenceAssetIds.push(item.assetId);
      for (const refId of item.referenceAssetIds) {
        if (!referenceAssetIds.includes(refId)) referenceAssetIds.push(refId);
      }
      const content = item.content;
      const tokens = memoryPromptTokens(item);
      const tokenLine = `${item.name}: ${tokens.filter(Boolean).join(", ")}`.trim();
      if (item.kind === "negative") {
        negativeTokens.push(tokens.filter(Boolean).join(", ") || item.name);
      } else if (tokenLine) {
        styleTokens.push(tokenLine);
      }
      for (const key of ["seed", "camera", "lighting", "palette", "location", "style", "timeOfDay", "lens"]) {
        if (content[key] !== undefined && continuity[key] === undefined) continuity[key] = content[key];
      }
      if (item.kind === "brand-identity" || item.kind === "palette" || item.kind === "typography" || item.kind === "logo") {
        for (const key of ["palette", "fonts", "typography", "logoRules", "tone", "dos", "donts"]) {
          if (content[key] !== undefined && brandConstraints[key] === undefined) brandConstraints[key] = content[key];
        }
      }
    }
    return {
      items,
      referenceAssetIds: referenceAssetIds.slice(0, 30),
      styleTokens: [...new Set(styleTokens)].slice(0, 20),
      negativeTokens: [...new Set(negativeTokens)].slice(0, 12),
      continuity,
      brandConstraints,
      itemsByKind,
      isolation: { applied: true, clientId: input.clientId ?? null, campaignId: input.campaignId ?? null, excludedOtherClients },
    };
  }

  /** Builds provider prompt references from resolved memory. */
  async promptReferences(context: CreativeContext): Promise<{ memory: ResolvedCreativeMemory; references: MemoryPromptReference[] }> {
    const memory = await this.resolve(context);
    const references: MemoryPromptReference[] = memory.items.map((item) => {
      const content = item.content;
      const tokens = memoryPromptTokens(item);
      return {
        memoryId: item.id,
        kind: item.kind,
        name: item.name,
        role: memoryRoleForKind(item.kind),
        assetId: item.assetId ?? undefined,
        referenceAssetIds: item.referenceAssetIds,
        promptTokens: tokens,
        content,
      };
    });
    return { memory, references };
  }

  static describeError(err: unknown): string {
    return errorMessageOf(err);
  }
}

export interface CreativeContext {
  companyId: string;
  clientId?: string | null;
  campaignId?: string | null;
  briefText?: string | null;
  keywords?: string[];
  kinds?: string[];
  tags?: string[];
  limit?: number;
}

function extractTerms(text: string): string[] {
  const stop = new Set(["para", "com", "uma", "como", "mais", "pelo", "pela", "sobre", "entre", "esse", "essa", "isso", "criar", "crie", "vídeo", "video", "imagem", "post", "story", "curto", "segundos", "anúncio", "anuncio"]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9à-ÿ\s-]/gi, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 4 && !stop.has(word))
    .slice(0, 40);
}
