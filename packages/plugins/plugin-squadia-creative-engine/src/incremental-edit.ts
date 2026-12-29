import { CreativeError } from "./errors.js";
import { nowIso } from "./paths.js";
import {
  normalizeStudioDocument,
  type StudioDocument,
  type StudioLayer,
  type StudioProjectKind,
} from "./studio.js";
import type { JsonObject } from "./types.js";

export type CreativeEditOperationType =
  | "set_headline"
  | "set_body"
  | "set_cta"
  | "set_text"
  | "update_layer"
  | "replace_layer_source"
  | "remove_layer"
  | "add_layer"
  | "set_background"
  | "set_palette"
  | "adjust_lighting"
  | "regenerate_background"
  | "regenerate_scene"
  | "replace_narration"
  | "adapt_format"
  | "apply_style";

export interface CreativeEditOperation {
  type: CreativeEditOperationType;
  target?: string;
  layerId?: string;
  text?: string;
  value?: unknown;
  assetId?: string;
  filePath?: string;
  patch?: JsonObject;
  layer?: Partial<StudioLayer>;
  operation?: string;
  format?: { kind?: StudioProjectKind; width: number; height: number };
  sceneId?: string;
  instructions?: string;
}

export interface EditLineage {
  baseProjectId: string | null;
  baseRunId: string | null;
  baseArtifactId: string | null;
  baseVersion: number | null;
  baseDocumentSha256?: string | null;
}

export interface IncrementalEditPlan {
  schema: "squadia.creative-edit.v1";
  instruction: string;
  operations: CreativeEditOperation[];
  preservedLayers: string[];
  changedLayers: string[];
  requiresAssetRegeneration: boolean;
  regenerateBackground: boolean;
  regenerateSceneIds: string[];
  lineage: EditLineage;
  ambiguities: string[];
  method: "llm" | "rules";
  warnings: string[];
}

export interface EditReference {
  id: string;
  name: string;
  role?: string;
  assetId?: string;
  kind?: string;
}

export interface EditBrief {
  headline?: string;
  body?: string;
  callToAction?: string;
  offer?: string;
  product?: string;
  objective?: string;
}

export interface ApplyEditsInput {
  document: StudioDocument;
  brief: EditBrief;
  operations: CreativeEditOperation[];
  instruction?: string;
  lineage?: Partial<EditLineage>;
  generatedBackground?: { assetId?: string; filePath?: string } | null;
  attempt?: number;
}

export interface ApplyEditsResult {
  document: StudioDocument;
  brief: EditBrief;
  changedLayers: string[];
  preservedLayers: string[];
  appliedOperations: CreativeEditOperation[];
  warnings: string[];
}

const ALL_EDIT_TYPES: readonly CreativeEditOperationType[] = [
  "set_headline",
  "set_body",
  "set_cta",
  "set_text",
  "update_layer",
  "replace_layer_source",
  "remove_layer",
  "add_layer",
  "set_background",
  "set_palette",
  "adjust_lighting",
  "regenerate_background",
  "regenerate_scene",
  "replace_narration",
  "adapt_format",
  "apply_style",
];

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function cloneDocument(doc: StudioDocument): StudioDocument {
  return JSON.parse(JSON.stringify(doc)) as StudioDocument;
}

function flattenLayers(layers: StudioLayer[]): StudioLayer[] {
  return layers.flatMap((layer) => [layer, ...(layer.children ? flattenLayers(layer.children) : [])]);
}

function findLayerByTarget(doc: StudioDocument, target: string | undefined): StudioLayer | null {
  if (!target) return null;
  const needle = target.trim().toLowerCase();
  if (!needle) return null;
  const all = flattenLayers(doc.layers);
  const byId = all.find((layer) => layer.id.toLowerCase() === needle);
  if (byId) return byId;
  const aliases: Record<string, string[]> = {
    headline: ["headline", "titulo", "título", "title"],
    body: ["body", "texto de apoio", "subtitle", "subtítulo", "apoio"],
    cta: ["cta-text", "cta", "botão", "botao", "call to action"],
    logo: ["brand-logo", "logo", "marca"],
    product: ["product-photo", "product-photo-overlay", "produto", "product"],
    background: ["background", "fundo", "hero-visual"],
    hero: ["hero-visual", "hero", "visual principal"],
    offer: ["offer-badge-text", "offer-badge", "selo", "oferta"],
  };
  const candidateKeys = aliases[needle] ?? [needle];
  for (const key of candidateKeys) {
    const found = all.find((layer) => layer.id.toLowerCase() === key || layer.name.toLowerCase() === key);
    if (found) return found;
  }
  const contains = all.find((layer) => layer.id.toLowerCase().includes(needle) || layer.name.toLowerCase().includes(needle));
  if (contains) return contains;
  for (const key of candidateKeys) {
    const found = all.find((layer) => layer.id.toLowerCase().includes(key) || layer.name.toLowerCase().includes(key));
    if (found) return found;
  }
  if (["title", "headline", "titulo", "título"].includes(needle)) {
    return all.find((layer) => layer.type === "text" && layer.id === "headline")
      ?? all.find((layer) => layer.type === "text" && (layer.fontSize ?? 0) >= Math.max(...all.filter((entry) => entry.type === "text").map((entry) => entry.fontSize ?? 0)) * 0.85)
      ?? null;
  }
  if (["cta", "botão", "botao"].includes(needle)) {
    return all.find((layer) => layer.type === "text" && /cta|bot[aã]o|compr|agend|saiba/i.test(`${layer.id} ${layer.name} ${layer.text ?? ""}`)) ?? null;
  }
  return null;
}

function extractQuotedOrAfter(text: string): string {
  const quoted = /["“”'‘’]([^"“”'‘’]{2,400})["“”'‘’]/.exec(text);
  if (quoted) return quoted[1]!.trim();
  const after = /(?:para|por|como|:)\s+[“"'‘]?(.+)$/i.exec(text);
  if (after) {
    return after[1]!.replace(/^[“"'‘]+|[”"'’]+$/g, "").trim().replace(/[.!?]+$/, "");
  }
  const rest = text.replace(/^.*?(?:mude|mudar|altere|alterar|troque|trocar|substitua|substituir|defina|deixe|coloque|use|usa|regenere|regerar|regenerar|crie|criar|remova|remover|tire|tirar|adapte|adaptar)\s+/i, "").replace(/^.*?\b(?:headline|título|titulo|cta|fundo|produto|texto|cor|cores)\b\s*/i, "");
  return rest.trim();
}

/** Deterministic parsing of natural-language incremental edit requests. */
export function planIncrementalEdits(input: {
  instruction: string;
  document: StudioDocument;
  brief?: EditBrief;
  references?: EditReference[];
  lineage?: Partial<EditLineage>;
}): IncrementalEditPlan {
  const instruction = input.instruction.trim();
  const lower = instruction.toLowerCase();
  const operations: CreativeEditOperation[] = [];
  const ambiguities: string[] = [];
  const warnings: string[] = [];
  const add = (operation: CreativeEditOperation) => operations.push(operation);

  // Format adaptation: "adaptar para 9:16", "story", "1080x1920", "banner".
  const ratioMatch = /\b(1:1|9:16|16:9|4:5|4:3|1\.91:1)\b/.exec(instruction);
  const dimMatch = /\b(\d{2,4})\s*[x×]\s*(\d{2,4})\b/.exec(instruction);
  const formatWord = /\b(story|stories|vertical|reels?|feed|quadrado|square|banner|thumbnail|capa|carrossel)\b/i.exec(instruction);
  if (/adapt|redimension|outro formato|novo formato|vers[ãa]o para|reformatar|formato/i.test(lower) && (ratioMatch || dimMatch || formatWord)) {
    let width = input.document.width;
    let height = input.document.height;
    let kind = input.document.kind;
    if (dimMatch) {
      width = Number(dimMatch[1]);
      height = Number(dimMatch[2]);
      if (input.document.kind !== "video") kind = height > width ? "story" : width > height ? "banner" : "ad";
    } else if (ratioMatch) {
      const [w, h] = ratioMatch[1]!.split(":").map((part) => Number(part));
      const rw = w === 1 && h === 9 ? 1080 : w === 16 ? 1920 : w === 1 && h === 1 ? 1080 : w === 4 && h === 5 ? 1080 : w === 4 && h === 3 ? 1200 : w === 1 && h === 9 ? 1080 : w === 1.91 ? 1200 : 1080;
      const rh = w === 9 && h === 16 ? 1920 : w === 16 ? 1080 : w === 1 && h === 1 ? 1080 : w === 4 && h === 5 ? 1350 : w === 4 && h === 3 ? 900 : w === 1 && h === 9 ? 1920 : w === 1.91 ? 628 : 1080;
      width = rw; height = rh;
      if (input.document.kind !== "video") kind = height > width ? "story" : width > height ? "banner" : "ad";
    } else if (formatWord) {
      const word = formatWord[1]!.toLowerCase();
      if (/story|stories|vertical|reels?/.test(word)) { width = 1080; height = 1920; kind = "story"; }
      else if (/banner/.test(word)) { width = 1200; height = 628; kind = "banner"; }
      else if (/thumbnail|capa/.test(word)) { width = 1280; height = 720; kind = "thumbnail"; }
      else if (/carrossel/.test(word)) { width = 1080; height = 1350; kind = "carousel"; }
      else { width = 1080; height = 1080; kind = "ad"; }
    }
    if (width > 0 && height > 0) add({ type: "adapt_format", format: { kind, width, height }, instructions: instruction });
  }

  // Headline / title.
  if (/\b(headline|t[íi]tulo|title|manchete)\b/i.test(lower) && !/remov|exclu|tirar|apag|sem\s+t[íi]tulo/i.test(lower)) {
    const value = extractQuotedOrAfter(instruction);
    if (value && value.length >= 2 && value.length <= 300 && value.toLowerCase() !== "headline" && value.toLowerCase() !== "título") {
      add({ type: "set_headline", text: value });
    } else if (/altera|muda|troca|deix/i.test(lower)) {
      ambiguities.push("Não ficou claro qual novo título usar; informe o texto entre aspas.");
    }
  }
  // Body / supporting text.
  if (/\b(texto de apoio|subt[íi]tulo|subtitle|body|apoio|descri[çc][ãa]o)\b/i.test(lower) && !/remov|exclu|tirar|apag/i.test(lower)) {
    const value = extractQuotedOrAfter(instruction);
    if (value && value.length >= 2 && value.length <= 500) add({ type: "set_body", text: value });
  }
  // CTA.
  if (/\b(cta|call to action|bot[ãa]o|chamada para a[çc][ãa]o)\b/i.test(lower) && !/remov|exclu|tirar|apag|sem\s+cta/i.test(lower)) {
    const value = extractQuotedOrAfter(instruction);
    if (value && value.length >= 2 && value.length <= 80) add({ type: "set_cta", text: value });
  }
  // Offer badge.
  if (/\b(selo|badge|oferta)\b/i.test(lower) && /(altera|muda|troca|substitu|deixe|colocar|texto|para)/i.test(lower) && /\b(selo|badge)\b/i.test(lower)) {
    const value = extractQuotedOrAfter(instruction);
    if (value && value.length >= 2 && value.length <= 120) add({ type: "set_text", target: "offer-badge-text", text: value });
  }
  // Background regeneration or color change.
  if (/\b(fundo|background)\b/i.test(lower)) {
    const color = /(#[0-9a-f]{3,8})/i.exec(instruction)?.[1];
    if (/gerar|gere|novo|nova|criar|crie|regenere|troque a imagem|imagem de fundo|mais escuro|mais claro|outro fundo/i.test(lower) && !color && !/(mude|troque|altere)\s+(a\s+)?cor/i.test(lower)) {
      add({ type: "regenerate_background", instructions: instruction });
    } else if (color) {
      add({ type: "set_background", value: color });
    } else if (/mais escuro|escure|dark|preto/i.test(lower)) {
      add({ type: "set_background", value: "#070B14" });
    } else if (/mais claro|clareie|white|branco/i.test(lower)) {
      add({ type: "set_background", value: "#F7F4EE" });
    }
  }
  // Product / image replacement.
  if (/\b(produto|product|embalagem|packaging|foto do produto)\b/i.test(lower) && /(substitu|troca|troque|muda|mude|altera|altere|use|usar|colocar|coloque|replace)/i.test(lower)) {
    const ref = findReference(instruction, input.references ?? []);
    if (ref?.assetId) {
      add({ type: "replace_layer_source", target: "product-photo", assetId: ref.assetId, instructions: instruction });
    } else {
      const assetId = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(instruction)?.[1];
      if (assetId) add({ type: "replace_layer_source", target: "product-photo", assetId, instructions: instruction });
      else {
        add({ type: "replace_layer_source", target: "product-photo", instructions: instruction });
        ambiguities.push("Substituição de produto sem assetId/referência identificada; informe a imagem aprovada desejada.");
      }
    }
  }
  if (/\b(logo|logotipo|marca)\b/i.test(lower) && /(substitu|troca|troque|muda|mude|altera|altere|use|usar)/i.test(lower)) {
    const assetId = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(instruction)?.[1];
    if (assetId) add({ type: "replace_layer_source", target: "brand-logo", assetId, instructions: instruction });
    else ambiguities.push("Substituição de logo exige assetId da biblioteca.");
  }
  // Lighting correction.
  if (/\b(ilumina[çc][ãa]o|lighting|luz|brilho|sombras?|exposi[çc][ãa]o)\b/i.test(lower)) {
    const mode = /mais escuro|reduzir|suavizar|menos luz|escure/i.test(lower) ? "darker" : /mais claro|clarear|aumentar|mais luz|iluminad/i.test(lower) ? "brighter" : /quente|dourad|sunset|golden/i.test(lower) ? "warmer" : /frio|azul|clean/i.test(lower) ? "cooler" : "balance";
    add({ type: "adjust_lighting", value: mode, instructions: instruction });
  }
  // Regenerate scene(s).
  const sceneMatches = [...instruction.matchAll(/\b(?:cena|scene|tomada)\b[\s#:._-]*([a-z0-9-]*\d[a-z0-9-]*)/gi)];
  if (/regener|refa[çz]|recriar|nova vers[ãa]o|trocar.*cena|reexibir/i.test(lower) && sceneMatches.length > 0) {
    for (const match of sceneMatches) add({ type: "regenerate_scene", sceneId: `scene-${match[1]!.replace(/^scene-/i, "")}` });
  } else if (/regener/i.test(lower) && /\bcena\b/i.test(lower)) {
    add({ type: "regenerate_scene", sceneId: "" });
  }
  // Narration / voice.
  if (/\b(narra[çc][ãa]o|narração|voz|locu[çc][ãa]o|voice ?over|dublagem)\b/i.test(lower)) {
    const value = /["“]([^"”]{2,1200})["”]/.exec(instruction)?.[1]?.trim()
      ?? /(?:para|diga|fale|texto)\s*:?\s*(.+)$/i.exec(instruction)?.[1]?.trim();
    if (value) add({ type: "replace_narration", text: value });
    else if (/regener|refa[çz]|nova|mudar|trocar|alterar/i.test(lower)) {
      add({ type: "replace_narration", text: instruction.replace(/^.*?(?:narra[çc][ãa]o|voz|locu[çc][ãa]o)\s*(?:para|:)?\s*/i, "").trim() || instruction });
    }
  }
  // Style/palette adjustments.
  if (/\b(cor|cores|paleta|colorido|vibrante|alegre|contraste|minimalista|elegante|moderno|escuro|claro|s[ée]rio|sofisticado)\b/i.test(lower)) {
    const paletteMatches = [...instruction.matchAll(/#[0-9a-f]{6}\b/gi)].map((match) => match[0]);
    if (paletteMatches.length > 0) add({ type: "set_palette", value: paletteMatches, instructions: instruction });
    if (/contraste|vibrante|alegre|colorido|satura|pop|chamativ/i.test(lower)) add({ type: "apply_style", value: "vibrant", instructions: instruction });
    if (/minimalista|limpo|clean|simples|elegante|sofisticado/i.test(lower)) add({ type: "apply_style", value: "minimal", instructions: instruction });
  }
  // Remove layer/element.
  if (/\b(remova|remover|tire|tirar|exclua|excluir|apague|apagar|sem)\b/i.test(lower)) {
    for (const candidate of ["selo", "badge", "oferta", "logo", "logotipo", "bot[ãa]o", "cta", "faixa", "stripe", "forma", "orb", "texto de apoio", "body", "t[íi]tulo", "headline", "fundo", "background"]) {
      const regex = new RegExp(`\\b${candidate}\\b`, "i");
      if (!regex.test(lower)) continue;
      const mapped = candidate
        .replace(/selo|badge/, "offer-badge")
        .replace(/oferta/, "offer-badge-text")
        .replace(/logotipo|logo/, "brand-logo")
        .replace(/bot[ãa]o|cta/, "cta-pill")
        .replace(/faixa|stripe/, "accent-stripe")
        .replace(/forma|orb/, "accent-orb")
        .replace(/texto de apoio|body/, "body")
        .replace(/t[íi]tulo|headline/, "headline")
        .replace(/fundo|background/, "background");
      if (mapped === "background") continue;
      add({ type: "remove_layer", target: mapped, instructions: instruction });
    }
  }
  // Generic "add badge/selo" etc.
  if (/\b(adicione|adicionar|coloque|colocar|inclua|incluir|crie|criar)\b/i.test(lower) && /\b(selo|badge|texto|faixa|forma)\b/i.test(lower)) {
    const text = /["“]([^"”]{2,120})["”]/.exec(instruction)?.[1];
    if (/\b(selo|badge)\b/i.test(lower) && text) {
      add({ type: "set_text", target: "offer-badge-text", text });
    } else if (/\b(texto)\b/i.test(lower) && text) {
      add({ type: "add_layer", layer: { id: `added-text-${Date.now().toString(36)}`, name: "Texto adicionado", type: "text", x: Math.round(input.document.width * 0.08), y: Math.round(input.document.height * 0.82), width: Math.round(input.document.width * 0.84), height: Math.round(input.document.height * 0.1), text, fontSize: Math.max(20, Math.round(Math.min(input.document.width, input.document.height) * 0.035)), color: "#FFFFFF", fontFamily: "Inter", align: "center", verticalAlign: "middle" } });
    }
  }
  // Generic contrast/legibility tweak fallback.
  if (operations.length === 0 && /(aumente|melhore|reforce|corrija|ajuste).*(contraste|legibilidade|texto|tamanho|fonte|destaque)|(contraste|legibilidade).*(maior|melhor|mais)/i.test(lower)) {
    add({ type: "apply_style", value: "contrast", instructions: instruction });
  }
  if (operations.length === 0) {
    ambiguities.push("Não foi possível converter o pedido em operações estruturais; refine a instrução ou informe as operações (ex.: alterar headline, trocar produto, mudar fundo, regenerar cena 2, adaptar para 9:16).");
  }

  const needsRegen = operations.some((op) => op.type === "regenerate_background" || op.type === "regenerate_scene");
  const regenScenes = operations.filter((op) => op.type === "regenerate_scene").map((op) => op.sceneId || "all");
  const preserved = flattenLayers(input.document.layers).map((layer) => layer.id);
  return {
    schema: "squadia.creative-edit.v1",
    instruction,
    operations,
    preservedLayers: preserved,
    changedLayers: [],
    requiresAssetRegeneration: needsRegen,
    regenerateBackground: operations.some((op) => op.type === "regenerate_background"),
    regenerateSceneIds: regenScenes,
    lineage: {
      baseProjectId: input.lineage?.baseProjectId ?? null,
      baseRunId: input.lineage?.baseRunId ?? null,
      baseArtifactId: input.lineage?.baseArtifactId ?? null,
      baseVersion: input.lineage?.baseVersion ?? null,
      baseDocumentSha256: input.lineage?.baseDocumentSha256 ?? null,
    },
    ambiguities,
    method: "rules",
    warnings,
  };
}

function findReference(instruction: string, references: EditReference[]): EditReference | null {
  const lower = instruction.toLowerCase();
  const candidates = references.filter((ref) => ref.assetId && (ref.role === "product-photo" || ref.kind === "product-photo" || ref.kind === "product" || ref.kind === "packaging"));
  if (candidates.length === 0) return null;
  for (const ref of candidates) {
    const words = ref.name.toLowerCase().split(/\s+/).filter((word) => word.length >= 3);
    if (words.some((word) => lower.includes(word)) || lower.includes(ref.id.toLowerCase())) return ref;
  }
  if (/produto|embalagem|packaging/.test(lower) && candidates.length === 1) return candidates[0]!;
  return null;
}

/** Validate/normalize edit operations returned by an LLM against the actual document. */
export function normalizeEditOperations(raw: unknown, document: StudioDocument): { operations: CreativeEditOperation[]; warnings: string[] } {
  const warnings: string[] = [];
  const operations: CreativeEditOperation[] = [];
  if (!Array.isArray(raw)) return { operations, warnings: ["Operações de edição inválidas (esperado array)."] };
  for (const entry of raw.slice(0, 20)) {
    const record = asRecord(entry);
    const type = asString(record.type) as CreativeEditOperationType;
    if (!ALL_EDIT_TYPES.includes(type)) {
      warnings.push(`Operação ignorada (tipo desconhecido): ${type || "vazio"}`);
      continue;
    }
    const op: CreativeEditOperation = { type };
    const target = asString(record.target) || asString(record.layerId);
    if (target) { op.target = target; op.layerId = asString(record.layerId) || target; }
    if (typeof record.text === "string") op.text = record.text.trim().slice(0, 1200);
    if (record.value !== undefined) op.value = record.value;
    if (typeof record.assetId === "string") op.assetId = record.assetId.trim();
    if (typeof record.filePath === "string") op.filePath = record.filePath.trim();
    if (record.patch && typeof record.patch === "object" && !Array.isArray(record.patch)) op.patch = record.patch as JsonObject;
    if (record.layer && typeof record.layer === "object" && !Array.isArray(record.layer)) op.layer = record.layer as Partial<StudioLayer>;
    if (typeof record.sceneId === "string") op.sceneId = record.sceneId.trim();
    if (record.format && typeof record.format === "object" && !Array.isArray(record.format)) {
      const f = record.format as Record<string, unknown>;
      const width = Number(f.width);
      const height = Number(f.height);
      if (Number.isFinite(width) && Number.isFinite(height) && width >= 16 && height >= 16) {
        op.format = {
          width: Math.round(width),
          height: Math.round(height),
          kind: typeof f.kind === "string" ? f.kind as StudioProjectKind : undefined,
        };
      }
    }
    if (["set_headline", "set_body", "set_cta", "set_text", "replace_narration"].includes(type) && !op.text) {
      warnings.push(`Operação ${type} sem texto; ignorada.`);
      continue;
    }
    if (type === "update_layer" && !findLayerByTarget(document, op.target ?? op.layerId)) {
      warnings.push(`Camada não encontrada para update_layer: ${op.target ?? op.layerId ?? "?"}`);
      continue;
    }
    if (type === "remove_layer" && !findLayerByTarget(document, op.target ?? op.layerId)) {
      warnings.push(`Camada não encontrada para remover: ${op.target ?? op.layerId ?? "?"}`);
      continue;
    }
    operations.push(op);
  }
  return { operations, warnings };
}

function scaleLayerForFormat(doc: StudioDocument, oldW: number, oldH: number, newW: number, newH: number): void {
  const sx = newW / Math.max(1, oldW);
  const sy = newH / Math.max(1, oldH);
  const uniform = Math.min(sx, sy);
  for (const layer of flattenLayers(doc.layers)) {
    const isFullBleed = layer.id === "background" || layer.id === "hero-visual" || layer.id === "visual-scrim" || layer.id === "product-photo-overlay" && layer.width >= oldW * 0.9;
    if (layer.id === "background" || layer.id === "visual-scrim") {
      layer.width = newW;
      layer.x = 0;
      if (layer.id === "background") { layer.height = newH; layer.y = 0; }
      else { layer.width = newW; layer.height = Math.round(layer.height * sy); layer.y = Math.round(layer.y * sy); }
      continue;
    }
    if (layer.id === "hero-visual") {
      layer.width = newW;
      layer.height = Math.round(Math.max(newH * 0.5, layer.height * sy));
      layer.x = 0;
      layer.y = 0;
      continue;
    }
    if (isFullBleed) {
      layer.width = newW;
      layer.height = newH;
      layer.x = 0; layer.y = 0;
      continue;
    }
    // Anchor by relative center and preserve proportions where possible.
    const centerX = (layer.x + layer.width / 2) / Math.max(1, oldW);
    const centerY = (layer.y + layer.height / 2) / Math.max(1, oldH);
    const width = layer.id === "product-card" || layer.id === "product-card-overlay"
      ? Math.min(newW * 0.8, layer.width * sx)
      : Math.min(newW * 0.94, layer.width * sx);
    const height = layer.id === "product-card" || layer.id === "product-card-overlay"
      ? Math.min(newH * 0.55, layer.height * sy)
      : layer.type === "text" ? layer.height * Math.max(0.82, uniform) : Math.min(newH * 0.9, layer.height * sy);
    layer.width = Math.max(8, Math.round(width));
    layer.height = Math.max(4, Math.round(height));
    layer.x = Math.round(centerX * newW - layer.width / 2);
    layer.y = Math.round(centerY * newH - layer.height / 2);
    if (layer.type === "text") {
      layer.fontSize = Math.max(11, Math.round((layer.fontSize ?? 32) * Math.max(0.72, Math.min(1.35, uniform))));
    }
    layer.x = Math.max(0, Math.min(newW - layer.width, layer.x));
    layer.y = Math.max(0, Math.min(newH - layer.height, layer.y));
    for (const keyframe of layer.keyframes ?? []) {
      if (keyframe.property === "x") keyframe.value = Math.round(Number(keyframe.value) * sx);
      if (keyframe.property === "y") keyframe.value = Math.round(Number(keyframe.value) * sy);
      if (keyframe.property === "width") keyframe.value = Math.round(Number(keyframe.value) * sx);
      if (keyframe.property === "height") keyframe.value = Math.round(Number(keyframe.value) * sy);
      if (keyframe.property === "fontSize") keyframe.value = Math.max(11, Math.round(Number(keyframe.value) * uniform));
    }
  }
}

function normalizeHexColor(value: string): string | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1]!;
  if (hex.length === 3) return `#${hex.split("").map((char) => char + char).join("")}`.toUpperCase();
  return `#${hex.slice(0, 6)}`.toUpperCase();
}

export function applyIncrementalEdits(input: ApplyEditsInput): ApplyEditsResult {
  const originalLayers = flattenLayers(input.document.layers).map((layer) => ({ id: layer.id, snapshot: JSON.stringify(layer) }));
  const originalBackground = input.document.background;
  const originalDims = { width: input.document.width, height: input.document.height };
  let doc = cloneDocument(input.document);
  const brief: EditBrief = { ...(input.brief ?? {}) };
  const changed = new Set<string>();
  const warnings: string[] = [];
  const applied: CreativeEditOperation[] = [];
  for (const op of input.operations) {
    try {
      switch (op.type) {
        case "set_headline": {
          const layer = findLayerByTarget(doc, "headline");
          if (!layer || layer.type !== "text") { warnings.push("Camada de título não encontrada."); break; }
          layer.text = (op.text ?? "").slice(0, 300);
          brief.headline = layer.text;
          changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "set_body": {
          const layer = findLayerByTarget(doc, "body");
          if (!layer || layer.type !== "text") { warnings.push("Camada de texto de apoio não encontrada."); break; }
          layer.text = (op.text ?? "").slice(0, 700);
          brief.body = layer.text;
          changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "set_cta": {
          const layer = findLayerByTarget(doc, "cta");
          if (!layer || layer.type !== "text") { warnings.push("Camada de CTA não encontrada."); break; }
          layer.text = (op.text ?? "").slice(0, 80);
          brief.callToAction = layer.text;
          changed.add(layer.id);
          // Also resize CTA pill width if present.
          const pill = findLayerByTarget(doc, "cta-pill");
          if (pill) {
            const fontSize = layer.fontSize ?? 24;
            pill.width = Math.min(doc.width * 0.86, Math.max(Math.round(pill.height * 4.6), Math.round((layer.text.length * fontSize * 0.58) + fontSize * 2.2)));
            pill.x = layer.x;
            changed.add(pill.id);
          }
          applied.push(op);
          break;
        }
        case "set_text": {
          const layer = findLayerByTarget(doc, op.target ?? op.layerId ?? "headline");
          if (!layer || layer.type !== "text") { warnings.push(`Camada de texto não encontrada: ${op.target ?? op.layerId ?? "?"}`); break; }
          layer.text = (op.text ?? "").slice(0, 700);
          if (layer.id === "headline") brief.headline = layer.text;
          if (layer.id === "body") brief.body = layer.text;
          if (layer.id === "cta-text") brief.callToAction = layer.text;
          changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "update_layer": {
          const layer = findLayerByTarget(doc, op.target ?? op.layerId ?? "");
          if (!layer) { warnings.push(`Camada não encontrada: ${op.target ?? op.layerId ?? "?"}`); break; }
          const patch = op.patch ?? {};
          const allowed = ["x", "y", "width", "height", "rotation", "opacity", "visible", "locked", "fill", "stroke", "strokeWidth", "radius", "text", "fontFamily", "fontSize", "fontWeight", "color", "align", "verticalAlign", "lineHeight", "letterSpacing", "textTransform", "maxLines", "fit", "effects", "transitionIn", "transitionOut", "keyframes", "mask"];
          for (const key of allowed) {
            if (patch[key] !== undefined) (layer as unknown as Record<string, unknown>)[key] = patch[key];
          }
          changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "replace_layer_source": {
          const layer = findLayerByTarget(doc, op.target ?? (op.target === "product-photo" ? "product-photo" : "brand-logo")) ?? findLayerByTarget(doc, "product-photo") ?? findLayerByTarget(doc, "hero-visual");
          if (!layer || layer.type !== "image" && layer.type !== "video") {
            // Product layer absent: add a framed image layer without touching other layers.
            if ((op.target ?? "").includes("product") && (op.assetId || op.filePath)) {
              const width = Math.round(doc.width * (doc.height > doc.width ? 0.78 : 0.46));
              const height = Math.round(doc.height * (doc.height > doc.width ? 0.42 : 0.58));
              const newLayer: StudioLayer = {
                id: "product-photo",
                name: "Foto do produto (fidelidade)",
                type: "image",
                x: Math.round((doc.width - width) / 2),
                y: Math.round(doc.height * 0.42),
                width,
                height,
                radius: 22,
                source: op.assetId ? { assetId: op.assetId, mediaType: "image" } : { filePath: op.filePath, mediaType: "image" },
                fit: "contain",
                metadata: { exactFidelity: true, assetId: op.assetId ?? null, incrementalEdit: true },
              };
              doc.layers.push(newLayer);
              changed.add(newLayer.id);
              applied.push(op);
            } else {
              warnings.push(`Camada de imagem não encontrada para substituição: ${op.target ?? "?"}`);
            }
            break;
          }
          if (!op.assetId && !op.filePath) {
            warnings.push("Substituição de imagem sem assetId/filePath; camada preservada.");
            break;
          }
          layer.source = op.assetId ? { assetId: op.assetId, mediaType: "image" } : { filePath: op.filePath!, mediaType: "image" };
          layer.metadata = { ...(layer.metadata ?? {}), assetId: op.assetId ?? layer.metadata?.assetId ?? null, incrementalEdit: true };
          changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "remove_layer": {
          const layer = findLayerByTarget(doc, op.target ?? op.layerId ?? "");
          if (!layer) { warnings.push(`Camada não encontrada para remoção: ${op.target ?? op.layerId ?? "?"}`); break; }
          const companions: Record<string, string[]> = {
            "offer-badge": ["offer-badge-text"],
            "offer-badge-text": ["offer-badge"],
            "cta-pill": ["cta-text"],
            "cta-text": ["cta-pill"],
          };
          const removeIds = new Set([layer.id, ...(companions[layer.id] ?? [])]);
          const removeRecursive = (layers: StudioLayer[]): StudioLayer[] => layers
            .filter((entry) => !removeIds.has(entry.id))
            .map((entry) => (entry.children ? { ...entry, children: removeRecursive(entry.children) } : entry));
          doc.layers = removeRecursive(doc.layers);
          for (const id of removeIds) changed.add(id);
          applied.push(op);
          break;
        }
        case "add_layer": {
          if (!op.layer || !op.layer.type) { warnings.push("add_layer sem camada válida."); break; }
          const candidate = {
            id: op.layer.id ?? `layer-${Date.now().toString(36)}`,
            name: op.layer.name ?? op.layer.type,
            x: 0, y: 0, width: Math.round(doc.width * 0.4), height: Math.round(doc.height * 0.1),
            ...op.layer,
          } as StudioLayer;
          doc.layers.push(candidate);
          changed.add(candidate.id);
          applied.push(op);
          break;
        }
        case "set_background": {
          const color = typeof op.value === "string" ? normalizeHexColor(op.value) : null;
          if (!color) { warnings.push("Cor de fundo inválida; use hexadecimal (#RRGGBB)."); break; }
          doc.background = color;
          const bgLayer = findLayerByTarget(doc, "background");
          if (bgLayer) {
            bgLayer.fill = color;
            changed.add(bgLayer.id);
          }
          applied.push(op);
          break;
        }
        case "set_palette": {
          const colors = Array.isArray(op.value) ? op.value.map((entry) => normalizeHexColor(String(entry))).filter((entry): entry is string => Boolean(entry)) : [];
          if (colors.length === 0) { warnings.push("Paleta sem cores hexadecimais válidas."); break; }
          const bg = findLayerByTarget(doc, "background");
          if (bg && colors[0]) { doc.background = colors[0]; bg.fill = colors[0]; changed.add(bg.id); }
          const ctaPill = findLayerByTarget(doc, "cta-pill");
          if (ctaPill && colors[1]) { ctaPill.fill = colors[1]; changed.add(ctaPill.id); }
          const accents = flattenLayers(doc.layers).filter((layer) => ["accent-orb", "accent-stripe", "refinement-accent-ring", "refinement-glow"].includes(layer.id));
          for (const accent of accents) {
            if (colors[1] || colors[0]) accent.fill = colors[1] ?? colors[0]!;
            changed.add(accent.id);
          }
          applied.push(op);
          break;
        }
        case "adjust_lighting": {
          const mode = typeof op.value === "string" ? op.value : "balance";
          const targets = flattenLayers(doc.layers).filter((layer) => layer.type === "image" || layer.type === "video");
          if (targets.length === 0) {
            // No photo layer: adjust decorative overlays/background slightly without touching text.
            const bg = findLayerByTarget(doc, "background");
            if (bg) {
              if (mode === "darker" && /^#[0-9a-f]{6}$/i.test(doc.background)) {
                doc.background = shadeHex(doc.background, -0.18);
                bg.fill = doc.background;
                changed.add(bg.id);
              } else if (mode === "brighter" && /^#[0-9a-f]{6}$/i.test(doc.background)) {
                doc.background = shadeHex(doc.background, 0.16);
                bg.fill = doc.background;
                changed.add(bg.id);
              }
            }
          }
          for (const layer of targets) {
            const effects = { ...(layer.effects ?? {}) };
            const delta = mode === "brighter" ? 0.12 : mode === "darker" ? -0.14 : 0.05;
            effects.brightness = Math.max(0.55, Math.min(1.5, (effects.brightness ?? 1) + delta));
            if (mode === "warmer") effects.saturation = Math.min(1.6, (effects.saturation ?? 1) + 0.1);
            if (mode === "cooler") effects.saturation = Math.max(0.7, (effects.saturation ?? 1) - 0.06);
            if (mode === "balance") {
              effects.contrast = Math.max(0.8, Math.min(1.5, (effects.contrast ?? 1) + 0.06));
              effects.brightness = Math.max(0.7, Math.min(1.35, (effects.brightness ?? 1) + 0.03));
            }
            layer.effects = effects;
            changed.add(layer.id);
          }
          if (targets.length === 0 && changed.size === 0) {
            // Add a subtle adjustment overlay that preserves all existing layers.
            const overlay: StudioLayer = {
              id: "lighting-adjustment",
              name: "Ajuste de iluminação",
              type: "rect",
              x: 0, y: 0, width: doc.width, height: doc.height,
              fill: mode === "darker" ? "rgba(4,8,18,0.22)" : mode === "brighter" ? "rgba(255,248,230,0.12)" : "rgba(0,0,0,0.08)",
              metadata: { role: "lighting" },
            };
            doc.layers.splice(1, 0, overlay);
            changed.add(overlay.id);
          }
          doc.metadata = { ...doc.metadata, lightingAdjustment: mode };
          applied.push(op);
          break;
        }
        case "regenerate_background": {
          const gen = input.generatedBackground;
          if (gen?.assetId || gen?.filePath) {
            let hero = findLayerByTarget(doc, "hero-visual");
            if (!hero) {
              hero = {
                id: "hero-visual",
                name: "Visual principal",
                type: "image",
                x: 0, y: 0, width: doc.width, height: Math.round(doc.height * 0.62),
                source: gen.assetId ? { assetId: gen.assetId, mediaType: "image" } : { filePath: gen.filePath, mediaType: "image" },
                fit: "cover",
                effects: { contrast: 1.04, saturation: 1.03 },
              };
              doc.layers.splice(1, 0, hero);
            } else {
              hero.source = gen.assetId ? { assetId: gen.assetId, mediaType: "image" } : { filePath: gen.filePath!, mediaType: "image" };
            }
            changed.add("hero-visual");
            doc.metadata = { ...doc.metadata, backgroundRegenerated: true };
          } else {
            // Local fallback without generative provider: vary background deterministically while preserving layers.
            doc.background = shiftGradientBackground(doc.background);
            const bg = findLayerByTarget(doc, "background");
            if (bg) {
              bg.fill = doc.background;
              changed.add(bg.id);
            }
            doc.metadata = { ...doc.metadata, backgroundRegenerated: "local-variation" };
          }
          applied.push(op);
          break;
        }
        case "regenerate_scene": {
          const sceneId = op.sceneId || "all";
          const existing = Array.isArray(doc.metadata.regenerateScenes) ? doc.metadata.regenerateScenes.map(String) : [];
          doc.metadata = { ...doc.metadata, regenerateScenes: [...new Set([...existing, sceneId])] };
          applied.push(op);
          break;
        }
        case "replace_narration": {
          const text = (op.text ?? "").slice(0, 4000);
          doc.metadata = {
            ...doc.metadata,
            narrationScript: text,
            narrationUpdatedAt: nowIso(),
          };
          // Remove stale narration audio bound to previous script only if explicitly replaced via audio track.
          applied.push(op);
          break;
        }
        case "adapt_format": {
          if (!op.format) { warnings.push("adapt_format sem dimensões."); break; }
          const newW = Math.round(Math.max(16, Math.min(8192, op.format.width)));
          const newH = Math.round(Math.max(16, Math.min(8192, op.format.height)));
          const oldW = doc.width; const oldH = doc.height;
          scaleLayerForFormat(doc, oldW, oldH, newW, newH);
          doc.width = newW;
          doc.height = newH;
          doc.kind = op.format.kind ?? doc.kind;
          doc.metadata = {
            ...doc.metadata,
            adaptedFrom: { width: oldW, height: oldH, kind: input.document.kind },
            adaptedTo: { width: newW, height: newH, kind: doc.kind },
          };
          for (const layer of flattenLayers(doc.layers)) changed.add(layer.id);
          applied.push(op);
          break;
        }
        case "apply_style": {
          const style = typeof op.value === "string" ? op.value.toLowerCase() : "contrast";
          const imageLayers = flattenLayers(doc.layers).filter((layer) => layer.type === "image" || layer.type === "video");
          if (style === "vibrant") {
            for (const layer of imageLayers) {
              layer.effects = { ...(layer.effects ?? {}), saturation: Math.min(1.6, (layer.effects?.saturation ?? 1) + 0.16), contrast: Math.min(1.4, (layer.effects?.contrast ?? 1) + 0.05) };
              changed.add(layer.id);
            }
            const ctaPill = findLayerByTarget(doc, "cta-pill");
            if (ctaPill) {
              ctaPill.effects = { ...(ctaPill.effects ?? {}), shadow: { color: "rgba(0,0,0,0.4)", blur: 28, offsetX: 0, offsetY: 12 } };
              changed.add(ctaPill.id);
            }
            // Slightly enrich non-image decorative background while preserving text/logo.
            const bg = findLayerByTarget(doc, "background");
            if (bg && bg.fill && /gradient\(/.test(bg.fill)) {
              bg.fill = bg.fill.replace(/,\s*$/, "");
              changed.add(bg.id);
            }
          } else if (style === "minimal") {
            const removable = ["accent-orb", "accent-stripe", "refinement-glow", "refinement-accent-ring"];
            const toRemove = flattenLayers(doc.layers).filter((layer) => removable.includes(layer.id) || layer.id.includes("offer-badge")).map((layer) => layer.id);
            doc.layers = doc.layers.filter((layer) => !toRemove.includes(layer.id));
            for (const id of toRemove) changed.add(id);
            const accentIds = new Set(removable);
            void accentIds;
          } else if (style === "contrast" || style === "legibility") {
            for (const textLayer of flattenLayers(doc.layers).filter((layer) => layer.type === "text")) {
              textLayer.fontWeight = Math.max(600, textLayer.fontWeight ?? 400);
              textLayer.effects = { ...(textLayer.effects ?? {}), shadow: textLayer.effects?.shadow ?? { color: "rgba(0,0,0,0.55)", blur: 12, offsetX: 0, offsetY: 3 } };
              changed.add(textLayer.id);
            }
            for (const layer of imageLayers) {
              layer.effects = { ...(layer.effects ?? {}), contrast: Math.min(1.5, (layer.effects?.contrast ?? 1) + 0.1), brightness: Math.max(0.75, Math.min(1.3, (layer.effects?.brightness ?? 1) + 0.04)) };
              changed.add(layer.id);
            }
          }
          applied.push(op);
          break;
        }
        default:
          warnings.push(`Operação não suportada: ${String((op as CreativeEditOperation).type)}`);
      }
    } catch (err) {
      warnings.push(`Falha ao aplicar ${op.type}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  // Record edit history/lineage in metadata without touching untouched layers.
  const editHistory = Array.isArray(doc.metadata.editHistory) ? [...doc.metadata.editHistory] : [];
  editHistory.push({
    at: nowIso(),
    instruction: input.instruction ?? null,
    operations: applied.map((op) => ({ type: op.type, target: op.target ?? op.layerId ?? null, sceneId: op.sceneId ?? null, assetId: op.assetId ?? null })),
    changedLayers: [...changed],
    lineage: {
      baseProjectId: input.lineage?.baseProjectId ?? null,
      baseRunId: input.lineage?.baseRunId ?? null,
      baseArtifactId: input.lineage?.baseArtifactId ?? null,
      baseVersion: input.lineage?.baseVersion ?? null,
    },
  });
  doc.metadata = { ...doc.metadata, editHistory: editHistory.slice(-20) };
  // Normalize/validate final document.
  const normalized = normalizeStudioDocument(doc, {
    name: doc.name,
    kind: doc.kind,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    durationMs: doc.durationMs,
    background: doc.background,
    metadata: doc.metadata,
  });
  // Compute changed layers robustly.
  const newLayers = flattenLayers(normalized.layers);
  const changedFinal = new Set(changed);
  if (normalized.background !== originalBackground) changedFinal.add("background");
  if (normalized.width !== originalDims.width || normalized.height !== originalDims.height) {
    for (const layer of newLayers) changedFinal.add(layer.id);
  }
  for (const original of originalLayers) {
    const now = newLayers.find((layer) => layer.id === original.id);
    if (!now || JSON.stringify(now) !== original.snapshot) changedFinal.add(original.id);
  }
  const preserved = newLayers.map((layer) => layer.id).filter((id) => !changedFinal.has(id));
  return {
    document: normalized,
    brief,
    changedLayers: [...changedFinal],
    preservedLayers: preserved,
    appliedOperations: applied,
    warnings,
  };
}

function shadeHex(hex: string, amount: number): string {
  const clean = /^#([0-9a-f]{6})$/i.exec(hex)?.[1];
  if (!clean) return hex;
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16));
  const adjusted = channels.map((channel) => {
    const target = amount >= 0 ? 255 : 0;
    const value = Math.round(channel + (target - channel) * Math.abs(amount));
    return Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0");
  });
  return `#${adjusted.join("")}`.toUpperCase();
}

function shiftGradientBackground(background: string): string {
  if (/^#[0-9a-f]{6}$/i.test(background)) return shadeHex(background, 0.12);
  // Rotate gradient angle/hue gently without breaking CSS gradient validation.
  return "linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #334155 100%)";
}

export function describeEditPlan(plan: IncrementalEditPlan): string {
  if (plan.operations.length === 0) return "Nenhuma operação estrutural reconhecida.";
  return plan.operations.map((op) => `${op.type}${op.target ? `:${op.target}` : ""}${op.sceneId ? `:${op.sceneId}` : ""}`).join(", ");
}

export function assertEditDocument(document: StudioDocument, root: string): void {
  if (!document || document.schema !== "squadia.studio.v1") {
    throw new CreativeError("invalid_edit_document", `Documento inválido para edição incremental (${root}).`);
  }
}
