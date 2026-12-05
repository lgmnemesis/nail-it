import "server-only";
import { createUploadStore } from "@/adapters/uploads/store";
import type { NailItService } from "@/domain/service";
import type { UploadStore } from "@/domain/ports";
import { loadConfig, type NailItEnv } from "./config";

export interface Runtime {
  app: NailItService;
  dataDir: string;
  uploads: UploadStore;
  config: NailItEnv;
}

const globalStore = globalThis as unknown as {
  __nailit?: Runtime;
  __nailitOpening?: Promise<Runtime>;
};

export function getRuntime(): Promise<Runtime> {
  if (globalStore.__nailit) {
    return Promise.resolve(globalStore.__nailit);
  }
  if (!globalStore.__nailitOpening) {
    globalStore.__nailitOpening = openRuntime().then(
      (runtime) => {
        globalStore.__nailit = runtime;
        return runtime;
      },
      (error: unknown) => {
        globalStore.__nailitOpening = undefined;
        throw error;
      },
    );
  }
  return globalStore.__nailitOpening;
}

async function openRuntime(): Promise<Runtime> {
  const config = loadConfig();
  const uploads = createUploadStore(config.uploads, config.dataDir);
  if (config.databaseUrl) {
    const { openPostgresApp } = await import("@/adapters/postgres/app");
    const opened = await openPostgresApp(config);
    return { app: opened.app, dataDir: config.dataDir, uploads, config };
  }
  const { openSqliteApp } = await import("@/adapters/sqlite/app");
  const opened = await openSqliteApp(config);
  return { app: opened.app, dataDir: config.dataDir, uploads, config };
}
