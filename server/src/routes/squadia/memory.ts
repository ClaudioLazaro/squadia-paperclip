import fs from "node:fs";
import path from "node:path";
import {
  agencyHash,
  agencyId,
  agencyNow,
  currentAgencyCompanyId,
  mutateAgencyCollection,
  readAgencyCollection,
} from "./agency-store.js";
import { SquadiaError } from "./errors.js";
import {
  mirrorContextFileForSingleCompany,
  resolveSquadiaContextDir,
  writeFileAtomic,
} from "./storage.js";

export const AGENCY_MEMORY_FILE = "agency-memory.json";

export const MEMORY_KINDS = [
  "identity",
  "positioning",
  "audience",
  "product",
  "offer",
  "tone",
  "approved_material",
  "rejected_material",
  "fix_request",
  "campaign",
  "creative",
  "strategy",
  "result",
  "experiment",
  "note",
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export interface MemoryVersion {
  version: number;
  title: string;
  content: string;
  tags: string[];
  kind: MemoryKind;
  at: string;
  action: "created" | "updated" | "restored";
  actor: string;
}

export interface AgencyMemoryEntry {
  id: string;
  companyId: string | null;
  kind: MemoryKind;
  title: string;
  content: string;
  source: string;
  tags: string[];
  artifactRefs: string[];
  status: "active" | "archived";
  version: number;
  history: MemoryVersion[];
  createdAt: string;
  updatedAt: string;
}

function validateKind(kind: string): MemoryKind {
  if (!(MEMORY_KINDS as readonly string[]).includes(kind)) throw new SquadiaError(400, "Tipo de memória inválido.");
  return kind as MemoryKind;
}

export function listAgencyMemory(filters: {
  kind?: string | null;
  q?: string | null;
  includeArchived?: boolean;
} = {}): AgencyMemoryEntry[] {
  const query = (filters.q ?? "").trim().toLowerCase();
  return readAgencyCollection<AgencyMemoryEntry>(AGENCY_MEMORY_FILE)
    .filter((row) => filters.includeArchived || row.status === "active")
    .filter((row) => !filters.kind || row.kind === filters.kind)
    .filter((row) => !query || `${row.title} ${row.content} ${row.tags.join(" ")}`.toLowerCase().includes(query))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getAgencyMemoryEntry(id: string): AgencyMemoryEntry | null {
  return readAgencyCollection<AgencyMemoryEntry>(AGENCY_MEMORY_FILE).find((row) => row.id === id) ?? null;
}

export function renderMemoryDigest(): string {
  const entries = listAgencyMemory();
  const header = [
    "# Memória da Agência",
    "",
    "Fonte versionada e isolada desta empresa. Consulte antes de produzir materiais e nunca reutilize conteúdo de outra empresa.",
    "",
  ];
  if (entries.length === 0) {
    return [...header, "Nenhuma memória registrada ainda.", ""].join("\n");
  }
  const grouped = new Map<MemoryKind, AgencyMemoryEntry[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.kind) ?? [];
    list.push(entry);
    grouped.set(entry.kind, list);
  }
  const sections: string[] = [];
  for (const [kind, list] of grouped) {
    sections.push(`## ${kind}`, "");
    for (const entry of list) {
      sections.push(`### ${entry.title} (v${entry.version})`, "", entry.content.trim(), "");
      const meta = [
        `Fonte: ${entry.source || "não informada"}`,
        entry.tags.length ? `Tags: ${entry.tags.join(", ")}` : "",
        `Atualizado em: ${entry.updatedAt}`,
      ].filter(Boolean);
      sections.push(meta.join(" · "), "");
    }
  }
  return [...header, ...sections].join("\n");
}

export function syncMemoryDigestToContext(): void {
  const digest = renderMemoryDigest();
  try {
    const dir = resolveSquadiaContextDir();
    fs.mkdirSync(dir, { recursive: true });
    writeFileAtomic(path.join(dir, "memory.md"), digest, 0o600);
    mirrorContextFileForSingleCompany("memory.md", digest);
  } catch {
    // Memory remains available through the API even if context files are read-only.
  }
}

export interface CreateMemoryInput {
  kind: MemoryKind;
  title: string;
  content: string;
  source?: string;
  tags?: string[];
  artifactRefs?: string[];
  actor?: string;
}

export function createAgencyMemoryEntry(input: CreateMemoryInput): AgencyMemoryEntry {
  const kind = validateKind(input.kind);
  const title = input.title.trim().slice(0, 200);
  const content = input.content.trim().slice(0, 20_000);
  if (title.length < 2) throw new SquadiaError(400, "Informe um título para a memória.");
  if (content.length < 2) throw new SquadiaError(400, "Informe o conteúdo da memória.");
  const now = agencyNow();
  const entry = mutateAgencyCollection<AgencyMemoryEntry>(AGENCY_MEMORY_FILE, (rows) => {
    const created: AgencyMemoryEntry = {
      id: agencyId("mem"),
      companyId: currentAgencyCompanyId(),
      kind,
      title,
      content,
      source: (input.source ?? "agência").trim().slice(0, 500),
      tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))].slice(0, 30),
      artifactRefs: [...new Set((input.artifactRefs ?? []).map((ref) => ref.trim()).filter(Boolean))].slice(0, 50),
      status: "active",
      version: 1,
      history: [{
        version: 1,
        title,
        content,
        tags: [...(input.tags ?? [])],
        kind,
        at: now,
        action: "created",
        actor: input.actor ?? "local_operator",
      }],
      createdAt: now,
      updatedAt: now,
    };
    return { rows: [created, ...rows].slice(0, 2000), result: created };
  });
  syncMemoryDigestToContext();
  return entry;
}

export interface UpdateMemoryInput {
  title?: string;
  content?: string;
  kind?: MemoryKind;
  source?: string;
  tags?: string[];
  artifactRefs?: string[];
  status?: "active" | "archived";
  actor?: string;
  expectedVersion?: number;
}

export function updateAgencyMemoryEntry(id: string, patch: UpdateMemoryInput): AgencyMemoryEntry {
  const updated = mutateAgencyCollection<AgencyMemoryEntry>(AGENCY_MEMORY_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Memória não encontrada.");
    const current = rows[index]!;
    if (patch.expectedVersion !== undefined && patch.expectedVersion !== current.version) {
      throw new SquadiaError(409, "A memória mudou desde a última leitura. Atualize antes de salvar.");
    }
    const title = patch.title !== undefined ? patch.title.trim().slice(0, 200) : current.title;
    const content = patch.content !== undefined ? patch.content.trim().slice(0, 20_000) : current.content;
    if (title.length < 2 || content.length < 2) throw new SquadiaError(400, "Título e conteúdo são obrigatórios.");
    const kind = patch.kind !== undefined ? validateKind(patch.kind) : current.kind;
    const tags = patch.tags !== undefined ? [...new Set(patch.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 30) : current.tags;
    const contentChanged = title !== current.title || content !== current.content || kind !== current.kind || JSON.stringify(tags) !== JSON.stringify(current.tags);
    const version = contentChanged ? current.version + 1 : current.version;
    const now = agencyNow();
    const next: AgencyMemoryEntry = {
      ...current,
      kind,
      title,
      content,
      tags,
      source: patch.source !== undefined ? patch.source.trim().slice(0, 500) : current.source,
      artifactRefs: patch.artifactRefs !== undefined
        ? [...new Set(patch.artifactRefs.map((ref) => ref.trim()).filter(Boolean))].slice(0, 50)
        : current.artifactRefs,
      status: patch.status ?? current.status,
      version,
      history: contentChanged
        ? [...current.history, {
            version,
            title,
            content,
            tags,
            kind,
            at: now,
            action: "updated" as const,
            actor: patch.actor ?? "local_operator",
          }].slice(-100)
        : current.history,
      updatedAt: now,
    };
    rows[index] = next;
    return { rows, result: next };
  });
  syncMemoryDigestToContext();
  return updated;
}

export function restoreAgencyMemoryVersion(id: string, version: number, actor = "local_operator"): AgencyMemoryEntry {
  const current = getAgencyMemoryEntry(id);
  if (!current) throw new SquadiaError(404, "Memória não encontrada.");
  const target = current.history.find((entry) => entry.version === version);
  if (!target) throw new SquadiaError(404, "Versão da memória não encontrada.");
  const updated = mutateAgencyCollection<AgencyMemoryEntry>(AGENCY_MEMORY_FILE, (rows) => {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new SquadiaError(404, "Memória não encontrada.");
    const latest = rows[index]!;
    const nextVersion = latest.version + 1;
    const now = agencyNow();
    const next: AgencyMemoryEntry = {
      ...latest,
      kind: target.kind,
      title: target.title,
      content: target.content,
      tags: target.tags,
      version: nextVersion,
      history: [...latest.history, {
        version: nextVersion,
        title: target.title,
        content: target.content,
        tags: target.tags,
        kind: target.kind,
        at: now,
        action: "restored" as const,
        actor,
      }].slice(-100),
      updatedAt: now,
    };
    rows[index] = next;
    return { rows, result: next };
  });
  syncMemoryDigestToContext();
  return updated;
}

export function deleteAgencyMemoryEntry(id: string): void {
  mutateAgencyCollection<AgencyMemoryEntry, { removed: AgencyMemoryEntry | null }>(AGENCY_MEMORY_FILE, (rows) => {
    const removed = rows.find((row) => row.id === id) ?? null;
    if (!removed) throw new SquadiaError(404, "Memória não encontrada.");
    return { rows: rows.filter((row) => row.id !== id), result: { removed } };
  });
  syncMemoryDigestToContext();
}

export function memoryDigestHash(): string {
  return agencyHash(renderMemoryDigest());
}
