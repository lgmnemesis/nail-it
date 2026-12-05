import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { SqlDriver } from "@/adapters/sql/driver";
import { createSqliteDriver } from "./gate";

export interface SqliteHandle {
  driver: SqlDriver;
  path: string;
  close(): void;
}

export function openDatabase(filePath: string): SqliteHandle {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return {
    driver: createSqliteDriver(db),
    path: filePath,
    close(): void {
      db.close();
    },
  };
}
