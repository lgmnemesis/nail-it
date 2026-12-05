import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { Pool, PoolClient, PoolConfig } from "pg";
import { splitSql, toPostgresPlaceholders, type SqlDriver } from "@/adapters/sql/driver";
import { describeTarget, normalizeConnection } from "./connection";

export type PostgresDriverName = "pg" | "neon";

export interface PostgresOptions {
  /** Private schema for tests. Production leaves it unset and uses `public`. */
  searchPath?: string;
  /** `pg` speaks TCP on 5432. `neon` uses Neon's WebSocket driver over 443. */
  driver?: PostgresDriverName;
  /** Give up opening a connection after this long. */
  connectTimeoutMs?: number;
  /** Client-side limit for one query. Works through PgBouncer and Neon's pooler. */
  queryTimeoutMs?: number;
}

export const DEFAULT_CONNECT_TIMEOUT_MS = 10_000;
export const DEFAULT_QUERY_TIMEOUT_MS = 30_000;

export interface PostgresHandle {
  driver: SqlDriver;
  /** Create the test schema before the first query, when one was requested. */
  prepare(): Promise<void>;
  /** Drop the test schema. No-op when the handle uses `public`. */
  destroySchema(): Promise<void>;
  close(): Promise<void>;
}

/**
 * One pool, and one client for the whole transaction via AsyncLocalStorage.
 * `searchPath` is set on each checked-out client so parallel tests can keep
 * a private schema. Production leaves it unset and uses `public`.
 */
export async function openPostgres(
  connectionString: string,
  options: PostgresOptions = {},
): Promise<PostgresHandle> {
  const schemaName = options.searchPath ?? null;
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const target = describeTarget(connectionString);
  const pool = await createPool(connectionString, options.driver ?? "pg", {
    max: 8,
    connectionTimeoutMillis: connectTimeoutMs,
    query_timeout: options.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS,
  });
  pool.on("error", (error) => {
    console.error("Postgres pool error", error.message);
  });

  async function connect(): Promise<PoolClient> {
    try {
      return await pool.connect();
    } catch (error) {
      throw connectError(error, target, connectTimeoutMs);
    }
  }
  const current = new AsyncLocalStorage<PoolClient>();
  const configured = new WeakSet<PoolClient>();
  const schema = schemaName ? quoteIdent(schemaName) : null;

  async function prepareClient(client: PoolClient): Promise<void> {
    if (!schema || configured.has(client)) {
      return;
    }
    await client.query(`SET search_path TO ${schema}`);
    configured.add(client);
  }

  async function checkout(): Promise<{ client: PoolClient; release: () => void }> {
    const held = current.getStore();
    if (held) {
      return { client: held, release: () => undefined };
    }
    const client = await connect();
    try {
      await prepareClient(client);
    } catch (error) {
      client.release();
      throw error;
    }
    return {
      client,
      release: () => {
        client.release();
      },
    };
  }

  async function query(sql: string, params: readonly unknown[] = []): Promise<unknown[]> {
    const { client, release } = await checkout();
    try {
      const result = await client.query(toPostgresPlaceholders(sql), [...params]);
      return result.rows;
    } finally {
      release();
    }
  }

  const driver: SqlDriver = {
    lockSuffix: "FOR UPDATE",
    async get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
      const rows = await query(sql, params);
      return rows[0] as T | undefined;
    },
    async all<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      const rows = await query(sql, params);
      return rows as T[];
    },
    async run(sql: string, params?: readonly unknown[]): Promise<void> {
      await query(sql, params);
    },
    async exec(sql: string): Promise<void> {
      for (const statement of splitSql(sql)) {
        await query(statement);
      }
    },
    async transaction<T>(work: () => Promise<T>): Promise<T> {
      const held = current.getStore();
      if (held) {
        return savepoint(held, work);
      }
      const client = await connect();
      try {
        await prepareClient(client);
        await client.query("BEGIN");
        try {
          const result = await current.run(client, work);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        }
      } finally {
        client.release();
      }
    },
  };

  return {
    driver,
    async prepare(): Promise<void> {
      if (!schema) {
        return;
      }
      const client = await connect();
      try {
        await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      } finally {
        client.release();
      }
    },
    async destroySchema(): Promise<void> {
      if (!schema) {
        return;
      }
      const client = await connect();
      try {
        await client.query("SET search_path TO public");
        await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

async function savepoint<T>(client: PoolClient, work: () => Promise<T>): Promise<T> {
  const name = `sp_${randomBytes(4).toString("hex")}`;
  await client.query(`SAVEPOINT ${name}`);
  try {
    const result = await work();
    await client.query(`RELEASE SAVEPOINT ${name}`);
    return result;
  } catch (error) {
    await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
    throw error;
  }
}

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
    throw new Error("Schema name must be letters, numbers, and underscores");
  }
  return `"${name}"`;
}

type PoolSettings = Pick<PoolConfig, "max" | "connectionTimeoutMillis" | "query_timeout">;

/**
 * `pg` is the default. `neon` loads @neondatabase/serverless only when asked,
 * for networks that allow HTTPS but not Postgres on 5432. Its Pool mirrors pg's.
 */
async function createPool(
  connectionString: string,
  driver: PostgresDriverName,
  settings: PoolSettings,
): Promise<Pool> {
  const normalized = normalizeConnection(connectionString);
  if (driver === "neon") {
    const neon = await import("@neondatabase/serverless");
    if (!neon.neonConfig.webSocketConstructor && globalThis.WebSocket) {
      neon.neonConfig.webSocketConstructor = globalThis.WebSocket;
    }
    // TLS is the wss:// layer here, so no pg-level ssl options.
    const neonPool = new neon.Pool({ connectionString: normalized.connectionString, ...settings });
    return neonPool as unknown as Pool;
  }
  const pg = await import("pg");
  const PgPool = pg.default?.Pool ?? pg.Pool;
  return new PgPool({
    ...settings,
    connectionString: normalized.connectionString,
    ...(normalized.ssl === undefined ? {} : { ssl: normalized.ssl }),
    enableChannelBinding: normalized.enableChannelBinding,
  } as PoolConfig);
}

function connectError(error: unknown, target: string, timeoutMs: number): Error {
  const reason = error instanceof Error ? error.message : String(error);
  const timedOut = /timeout/i.test(reason);
  const lead = timedOut
    ? `Could not connect to Postgres at ${target} within ${timeoutMs} ms`
    : `Could not connect to Postgres at ${target}`;
  return new Error(
    `${lead} (${reason}). Check DATABASE_URL and that this network allows Postgres ` +
      "traffic to that port. On networks that only allow HTTPS, set NAILIT_PG_DRIVER=neon " +
      "to use Neon's WebSocket driver.",
    { cause: error },
  );
}
