import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  currentSquadiaCompanyId,
  resolveSquadiaDataDir,
  writeFileAtomic,
} from "./storage.js";

/**
 * Small company-scoped JSON collections for the agency domain. Paths resolve
 * through the same AsyncLocalStorage company context as the rest of SquadIA,
 * so no caller can read or write another company's records. Every mutate
 * callback runs synchronously and writes atomically, keeping read-modify-write
 * sequences race-free within one server process.
 */
export function agencyFilePath(filename: string): string {
  if (!/^[a-z0-9._-]+$/i.test(filename)) throw new Error("Invalid agency store filename");
  return path.join(resolveSquadiaDataDir(), filename);
}

export function readAgencyCollection<T>(filename: string): T[] {
  const file = agencyFilePath(filename);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeAgencyCollection<T>(filename: string, rows: T[]): void {
  writeFileAtomic(agencyFilePath(filename), JSON.stringify(rows, null, 2), 0o600);
}

export interface AgencyMutation<T, R = T> {
  rows: T[];
  result: R;
}

export function mutateAgencyCollection<T, R = T>(filename: string, mutate: (rows: T[]) => AgencyMutation<T, R>): R {
  const outcome = mutate(readAgencyCollection<T>(filename));
  writeAgencyCollection(filename, outcome.rows);
  return outcome.result;
}

export function agencyHash(value: unknown): string {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function currentAgencyCompanyId(): string | null {
  return currentSquadiaCompanyId();
}

export function agencyNow(): string {
  return new Date().toISOString();
}

export function agencyId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

export function normalizeTag(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim().slice(0, 120) || fallback : fallback;
}

export function paginate<T>(rows: T[], limit: number | undefined, max = 500): T[] {
  const safe = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit!), max)) : max;
  return rows.slice(0, safe);
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`);
  return `{${entries.join(",")}}`;
}
