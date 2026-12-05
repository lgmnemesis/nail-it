import { systemClock } from "@/domain/clock";
import type { NailItService } from "@/domain/service";
import { migrate } from "@/adapters/sql/migrate";
import { wireService } from "@/adapters/sql/wire";
import type { NailItEnv } from "@/server/config";
import { openPostgres, type PostgresOptions } from "./db";

export async function openPostgresApp(config: NailItEnv): Promise<{
  app: NailItService;
  close: () => Promise<void>;
}> {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL is not set");
  }
  const handle = await openPostgres(config.databaseUrl, postgresOptions(config));
  await migrate(handle.driver);
  const wired = wireService(handle.driver, systemClock, charity(config));
  return {
    app: wired.app,
    close: () => handle.close(),
  };
}

function charity(config: NailItEnv): { config: { charityName: string } } | undefined {
  if (!config.charityName) {
    return undefined;
  }
  return { config: { charityName: config.charityName } };
}

export function postgresOptions(config: NailItEnv): PostgresOptions {
  return {
    driver: config.pgDriver,
    connectTimeoutMs: config.pgConnectTimeoutMs,
    queryTimeoutMs: config.pgQueryTimeoutMs,
  };
}
