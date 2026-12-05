import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe } from "vitest";
import { openPostgres, type PostgresHandle } from "@/adapters/postgres/db";
import { seedDemo } from "@/adapters/seed/demo";
import { emptyTables, migrate } from "@/adapters/sql/migrate";
import { wireService } from "@/adapters/sql/wire";
import { openDatabase, type SqliteHandle } from "@/adapters/sqlite/db";
import type { Clock } from "@/domain/clock";
import type { Ledger, UnitOfWork } from "@/domain/ports";
import type { NailItService } from "@/domain/service";

export interface Opened {
  app: NailItService;
  ledger: Ledger;
  uow: UnitOfWork;
  reload(clock: Clock): NailItService;
  seed(dataDir: string, nowMs?: number): Promise<boolean>;
}

export interface Harness {
  open(clock: Clock, ids: () => string): Promise<Opened>;
}

/** Run one suite against SQLite, and against Postgres when DATABASE_URL is set. */
export function describeAdapters(title: string, suite: (harness: Harness) => void): void {
  describe(`${title} (sqlite)`, () => {
    suite(sqliteHarness());
  });
  if (process.env.DATABASE_URL) {
    describe(`${title} (postgres)`, () => {
      suite(postgresHarness());
    });
  } else {
    describe.skip(`${title} (postgres): skipped because DATABASE_URL is not set`, () => {
      suite(postgresHarness());
    });
  }
}

function sqliteHarness(): Harness {
  const handles: SqliteHandle[] = [];
  const dirs: string[] = [];
  afterEach(() => {
    for (const handle of handles.splice(0)) {
      handle.close();
    }
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  return {
    async open(clock, ids) {
      const dir = mkdtempSync(path.join(tmpdir(), "nailit-"));
      dirs.push(dir);
      const handle = openDatabase(path.join(dir, "nail.db"));
      handles.push(handle);
      await migrate(handle.driver);
      return opened(handle.driver, clock, ids);
    },
  };
}

function postgresHarness(): Harness {
  let handle: PostgresHandle | null = null;
  const schema = `nailit_${randomBytes(6).toString("hex")}`;
  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) {
      return;
    }
    handle = await openPostgres(url, { searchPath: schema });
    await handle.prepare();
    await migrate(handle.driver);
  });
  afterAll(async () => {
    if (!handle) {
      return;
    }
    await handle.destroySchema();
    await handle.close();
    handle = null;
  });
  return {
    async open(clock, ids) {
      if (!handle) {
        throw new Error("Postgres test schema is not open");
      }
      await emptyTables(handle.driver);
      return opened(handle.driver, clock, ids);
    },
  };
}

function opened(
  driver: Parameters<typeof wireService>[0],
  clock: Clock,
  ids: () => string,
): Opened {
  const wired = wireService(driver, clock, { ids });
  return {
    app: wired.app,
    ledger: wired.ledger,
    uow: wired.uow,
    reload(nextClock: Clock): NailItService {
      return wireService(driver, nextClock, { ids }).app;
    },
    seed(dataDir: string, nowMs?: number): Promise<boolean> {
      return seedDemo(driver, { dataDir, nowMs });
    },
  };
}
