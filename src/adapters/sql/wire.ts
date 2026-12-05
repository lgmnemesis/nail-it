import { randomUUID } from "node:crypto";
import { defaultConfig, type AppConfig } from "@/domain/constants";
import type { Clock } from "@/domain/clock";
import type { Ledger, UnitOfWork } from "@/domain/ports";
import { createService, type NailItService } from "@/domain/service";
import type { SqlDriver } from "./driver";
import {
  SqlChallengeRepository,
  SqlLedger,
  SqlPracticeRepository,
  SqlReactionRepository,
  SqlSessionRepository,
  SqlUserRepository,
  SqlVoteRepository,
} from "./repositories";

export interface WiredApp {
  app: NailItService;
  ledger: Ledger;
  uow: UnitOfWork;
}

export function wireService(
  driver: SqlDriver,
  clock: Clock,
  options?: { config?: Partial<AppConfig>; ids?: () => string },
): WiredApp {
  const ledger = new SqlLedger(driver);
  const uow: UnitOfWork = {
    transaction<T>(work: () => Promise<T>): Promise<T> {
      return driver.transaction(work);
    },
  };
  const app = createService({
    users: new SqlUserRepository(driver),
    sessions: new SqlSessionRepository(driver),
    challenges: new SqlChallengeRepository(driver),
    practice: new SqlPracticeRepository(driver),
    votes: new SqlVoteRepository(driver),
    reactions: new SqlReactionRepository(driver),
    ledger,
    clock,
    config: defaultConfig(options?.config),
    ids: options?.ids ?? (() => randomUUID()),
    uow,
  });
  return { app, ledger, uow };
}
