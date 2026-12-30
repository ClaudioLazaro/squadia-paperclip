import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const limit = 2000;

// Keep the legacy JSON file intact. Import it once, under the same writer lock
// as inserts, so old publications and concurrent requests see one history.
function transact<T>(legacyPath: string, fn: (db: DatabaseSync) => T): T {
  mkdirSync(path.dirname(legacyPath), { recursive: true, mode: 0o700 });
  const file = legacyPath + ".sqlite";
  const db = new DatabaseSync(file);
  try {
    chmodSync(file, 0o600);
    db.exec("PRAGMA busy_timeout=3000; BEGIN IMMEDIATE");
    db.exec("CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
    if (db.prepare("PRAGMA user_version").get()?.user_version === 0) {
      let raw = "[]";
      try { raw = readFileSync(legacyPath, "utf8"); }
      catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; }
      const rows = JSON.parse(raw);
      if (!Array.isArray(rows)) throw new Error("Histórico de leads inválido.");
      const insert = db.prepare("INSERT INTO leads VALUES (?, ?)");
      for (const [index, row] of rows.slice(-limit).entries()) {
        insert.run(row?.id || "legacy-" + index, JSON.stringify(row));
      }
      db.exec("PRAGMA user_version=1");
    }
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close(); // Rolls back uncommitted changes on error.
  }
}

export function reserveLandingLead(file: string, record: Record<string, unknown>): boolean {
  return transact(file, (db) => {
    const inserted = db.prepare("INSERT INTO leads VALUES (?, ?) ON CONFLICT(id) DO NOTHING")
      .run(String(record.id), JSON.stringify(record)).changes;
    if (inserted) db.prepare("DELETE FROM leads WHERE rowid <= (SELECT rowid FROM leads ORDER BY rowid DESC LIMIT 1 OFFSET ?)").run(limit);
    return Boolean(inserted);
  });
}

export function finishLandingLead(file: string, record: Record<string, unknown>): void {
  transact(file, (db) => {
    db.prepare("UPDATE leads SET payload = ? WHERE id = ?").run(JSON.stringify(record), String(record.id));
  });
}

export function countLandingLeads(file: string): number {
  return transact(file, (db) => Number(db.prepare("SELECT COUNT(*) AS n FROM leads").get()?.n));
}
