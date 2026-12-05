import { AsyncLocalStorage } from "node:async_hooks";
import type Database from "better-sqlite3";
import { splitSql, type SqlDriver } from "@/adapters/sql/driver";

/**
 * One better-sqlite3 connection is synchronous, so a transaction that awaits
 * must keep every other query off that connection until COMMIT or ROLLBACK.
 * The depth store makes the lock reentrant for the queries inside the
 * transaction. Nested work uses SAVEPOINT, which better-sqlite3 would do
 * itself if the callback could be async.
 */
export function createSqliteDriver(db: Database.Database): SqlDriver {
  const depth = new AsyncLocalStorage<number>();
  let tail: Promise<void> = Promise.resolve();

  function exclusive<T>(fn: () => T | Promise<T>): Promise<T> {
    if (depth.getStore() !== undefined) {
      return Promise.resolve(fn());
    }
    const run = tail.then(() => depth.run(0, fn));
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function transaction<T>(work: () => Promise<T>): Promise<T> {
    return exclusive(async () => {
      const current = depth.getStore() ?? 0;
      if (current > 0) {
        const name = `sp_${current}`;
        db.exec(`SAVEPOINT ${name}`);
        try {
          const result = await depth.run(current + 1, work);
          db.exec(`RELEASE SAVEPOINT ${name}`);
          return result;
        } catch (error) {
          db.exec(`ROLLBACK TO SAVEPOINT ${name}`);
          throw error;
        }
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await depth.run(1, work);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    });
  }

  return {
    lockSuffix: "",
    get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
      return exclusive(() => db.prepare(sql).get(...params) as T | undefined);
    },
    all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      return exclusive(() => db.prepare(sql).all(...params) as T[]);
    },
    run(sql: string, params: readonly unknown[] = []): Promise<void> {
      return exclusive(() => {
        db.prepare(sql).run(...params);
      });
    },
    exec(sql: string): Promise<void> {
      return exclusive(() => {
        for (const statement of splitSql(sql)) {
          db.prepare(statement).run();
        }
      });
    },
    transaction,
  };
}
