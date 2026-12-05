import { systemClock } from "@/domain/clock";
import type { NailItService } from "@/domain/service";
import { migrate } from "@/adapters/sql/migrate";
import { wireService } from "@/adapters/sql/wire";
import type { NailItEnv } from "@/server/config";
import { openDatabase } from "./db";

export async function openSqliteApp(config: NailItEnv): Promise<{
  app: NailItService;
  close: () => Promise<void>;
}> {
  const handle = openDatabase(config.sqlitePath);
  await migrate(handle.driver);
  const wired = wireService(handle.driver, systemClock, charity(config));
  return {
    app: wired.app,
    async close(): Promise<void> {
      handle.close();
    },
  };
}

function charity(config: NailItEnv): { config: { charityName: string } } | undefined {
  if (!config.charityName) {
    return undefined;
  }
  return { config: { charityName: config.charityName } };
}
