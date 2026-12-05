import type { SqlDriver } from "./driver";
import { DATA_TABLES, SCHEMA_SQL, SETTLEMENT_INDEX_SQL } from "./schema";

const MIGRATIONS_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
)
`;

export async function migrate(driver: SqlDriver): Promise<void> {
  await driver.exec(MIGRATIONS_SQL);
  await apply(driver, 1, SCHEMA_SQL);
  await apply(driver, 2, SETTLEMENT_INDEX_SQL);
}

export async function emptyTables(driver: SqlDriver): Promise<void> {
  await driver.transaction(async () => {
    for (const table of DATA_TABLES) {
      await driver.run(`DELETE FROM ${table}`);
    }
  });
}

export async function readMeta(driver: SqlDriver, key: string): Promise<string | null> {
  const row = await driver.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key]);
  return row?.value ?? null;
}

export async function writeMeta(driver: SqlDriver, key: string, value: string): Promise<void> {
  await driver.run(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

async function apply(driver: SqlDriver, id: number, script: string): Promise<void> {
  const existing = await driver.get<{ id: number }>(
    "SELECT id FROM schema_migrations WHERE id = ?",
    [id],
  );
  if (existing) {
    return;
  }
  const appliedAt = new Date().toISOString();
  await driver.transaction(async () => {
    await driver.exec(script);
    await driver.run("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)", [
      id,
      appliedAt,
    ]);
  });
}
