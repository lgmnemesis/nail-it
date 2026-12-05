import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { SqlDriver } from "@/adapters/sql/driver";
import { emptyTables, migrate } from "@/adapters/sql/migrate";
import { seedDemo } from "@/adapters/seed/demo";
import { loadConfig, type NailItEnv } from "@/server/config";

const CLOSE_GRACE_MS = 5_000;

async function main(): Promise<void> {
  const command = process.argv[2];
  const reset = process.argv.includes("--reset");
  if (command !== "migrate" && command !== "seed") {
    console.error("Usage: cli.ts migrate | seed [--reset]");
    process.exit(1);
  }
  const config = loadConfig();
  const deadline = setTimeout(() => {
    console.error(
      `nailit ${command} timed out after ${config.cliTimeoutMs} ms and was stopped. ` +
        "Nothing after the last completed step was committed. Raise NAILIT_CLI_TIMEOUT_MS " +
        "only if the database is reachable but slow.",
    );
    process.exit(2);
  }, config.cliTimeoutMs);
  try {
    await runAgainstConfiguredDatabase(config, command, reset);
  } finally {
    clearTimeout(deadline);
  }
}

async function runAgainstConfiguredDatabase(
  config: NailItEnv,
  command: string,
  reset: boolean,
): Promise<void> {
  if (config.databaseUrl) {
    const { openPostgres } = await import("@/adapters/postgres/db");
    const { postgresOptions } = await import("@/adapters/postgres/app");
    const handle = await openPostgres(config.databaseUrl, postgresOptions(config));
    try {
      await run(handle.driver, config, command, reset, "Postgres database");
    } finally {
      await closeWithin(handle.close(), CLOSE_GRACE_MS);
    }
    return;
  }
  const { openDatabase } = await import("@/adapters/sqlite/db");
  const handle = openDatabase(config.sqlitePath);
  try {
    await run(handle.driver, config, command, reset, handle.path);
  } finally {
    handle.close();
  }
}

/** A pool with a stuck client can wait forever in end(). Do not let it hold the process. */
async function closeWithin(closing: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const grace = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([closing.catch(() => undefined), grace]);
  } finally {
    clearTimeout(timer);
  }
}

async function run(
  driver: SqlDriver,
  config: NailItEnv,
  command: string,
  reset: boolean,
  label: string,
): Promise<void> {
  await migrate(driver);
  if (command === "migrate") {
    console.log(`Migrated ${label}`);
    return;
  }
  if (reset) {
    await emptyTables(driver);
    clearUploads(config.dataDir);
    console.log("Cleared local challenges, users, and upload files");
  }
  if (!config.seedDemo) {
    console.log("Demo seed skipped. Set NAILIT_SEED_DEMO=1 to load Hot Wired and Cliffs.");
    return;
  }
  const wrote = await seedDemo(driver, { dataDir: config.dataDir });
  console.log(wrote ? `Seeded ${label}` : `Seed already present in ${label}`);
}

function clearUploads(root: string): void {
  for (const name of ["voice", "proofs", "uploads"]) {
    const dir = path.join(root, name);
    if (!existsSync(dir)) {
      continue;
    }
    for (const file of readdirSync(dir)) {
      if (file === ".gitkeep") {
        continue;
      }
      rmSync(path.join(dir, file), { force: true });
    }
  }
}

main().then(
  () => {
    process.exit(0);
  },
  (error: unknown) => {
    const message = error instanceof Error ? error.message : "Command failed";
    console.error(message);
    process.exit(1);
  },
);
