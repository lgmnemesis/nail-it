import "server-only";
import { databasePath, dataRoot } from "@/adapters/sqlite/paths";

/** Labelled so a production boot never silently signs cookies with it. */
export const DEV_SESSION_SECRET = "dev-only-nailit-session-secret-not-for-production";

const MIN_SECRET = 32;

export interface NailItEnv {
  nodeEnv: string;
  /** Postgres connection string. Null means the local SQLite file. */
  databaseUrl: string | null;
  dataDir: string;
  sqlitePath: string;
  sessionSecret: string;
  sessionSecretIsDevFallback: boolean;
  /** Pick-a-user sign-in. On in development when the flag is unset. */
  demoLogin: boolean;
  /** Hot Wired / Cliffs demo rows. The CLI checks this. `./run.sh` sets it. */
  seedDemo: boolean;
  /** Null keeps the domain default. Account id stays `charity:neutral`. */
  charityName: string | null;
  uploads: "local" | "disabled";
  vercel: boolean;
  /** `pg` (TCP 5432, default) or `neon` (Neon WebSocket driver over 443). */
  pgDriver: "pg" | "neon";
  pgConnectTimeoutMs: number;
  pgQueryTimeoutMs: number;
  /** Hard stop for `npm run migrate` and `npm run seed`. */
  cliTimeoutMs: number;
}

/**
 * Read process env once per call. Production refuses a missing database when
 * Vercel (or NAILIT_REQUIRE_DATABASE_URL) is set, and refuses a short secret.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): NailItEnv {
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const databaseUrl = env.DATABASE_URL?.trim() || null;
  const vercel = Boolean(env.VERCEL);
  assertProductionDatabase(nodeEnv, vercel, env.NAILIT_REQUIRE_DATABASE_URL, databaseUrl);
  const session = sessionSecret(nodeEnv, env.NAILIT_SESSION_SECRET);
  const charity = env.NAILIT_CHARITY?.trim() || "";
  return {
    nodeEnv,
    databaseUrl,
    dataDir: dataRoot(env),
    sqlitePath: databasePath(env),
    sessionSecret: session.secret,
    sessionSecretIsDevFallback: session.devFallback,
    demoLogin: demoLoginEnabled(nodeEnv, env.NAILIT_DEMO_LOGIN),
    seedDemo: env.NAILIT_SEED_DEMO === "1",
    charityName: charity || null,
    uploads: uploadsMode(nodeEnv, vercel, env.NAILIT_UPLOADS),
    vercel,
    pgDriver: pgDriver(env.NAILIT_PG_DRIVER),
    pgConnectTimeoutMs: positiveMs("NAILIT_PG_CONNECT_TIMEOUT_MS", env, 10_000),
    pgQueryTimeoutMs: positiveMs("NAILIT_PG_QUERY_TIMEOUT_MS", env, 30_000),
    cliTimeoutMs: positiveMs("NAILIT_CLI_TIMEOUT_MS", env, 120_000),
  };
}

function pgDriver(raw: string | undefined): "pg" | "neon" {
  const value = raw?.trim() ?? "";
  if (value === "" || value === "pg") {
    return "pg";
  }
  if (value === "neon") {
    return "neon";
  }
  throw new Error("NAILIT_PG_DRIVER must be pg or neon");
}

function positiveMs(name: string, env: NodeJS.ProcessEnv, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive whole number of milliseconds`);
  }
  return value;
}

function assertProductionDatabase(
  nodeEnv: string,
  vercel: boolean,
  requireFlag: string | undefined,
  databaseUrl: string | null,
): void {
  const required = vercel || requireFlag === "1";
  if (nodeEnv === "production" && required && !databaseUrl) {
    throw new Error(
      "DATABASE_URL is required in production when VERCEL or " +
        "NAILIT_REQUIRE_DATABASE_URL=1 is set. Refusing to fall back to SQLite.",
    );
  }
}

function sessionSecret(
  nodeEnv: string,
  raw: string | undefined,
): { secret: string; devFallback: boolean } {
  const configured = raw?.trim() ?? "";
  if (configured) {
    if (configured.length < MIN_SECRET) {
      throw new Error("NAILIT_SESSION_SECRET must be at least 32 characters");
    }
    return { secret: configured, devFallback: false };
  }
  if (nodeEnv === "production") {
    throw new Error(
      "NAILIT_SESSION_SECRET is required in production and must be at least 32 characters",
    );
  }
  return { secret: DEV_SESSION_SECRET, devFallback: true };
}

function demoLoginEnabled(nodeEnv: string, raw: string | undefined): boolean {
  if (raw === "1") {
    return true;
  }
  if (raw === "0") {
    return false;
  }
  return nodeEnv !== "production";
}

function uploadsMode(
  nodeEnv: string,
  vercel: boolean,
  raw: string | undefined,
): "local" | "disabled" {
  const value = raw?.trim() ?? "";
  if (value === "local" || value === "disabled") {
    return value;
  }
  if (value) {
    throw new Error("NAILIT_UPLOADS must be local or disabled");
  }
  if (nodeEnv === "production" || vercel) {
    return "disabled";
  }
  return "local";
}
