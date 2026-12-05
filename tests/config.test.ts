import { expect, it } from "vitest";
import { DEV_SESSION_SECRET, loadConfig } from "@/server/config";

const SECRET = "production-session-secret-must-be-32";

function env(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

it("uses a labelled dev session secret and local uploads outside production", () => {
  const config = loadConfig(env({ NODE_ENV: "development" }));
  expect(config.sessionSecret).toBe(DEV_SESSION_SECRET);
  expect(config.sessionSecretIsDevFallback).toBe(true);
  expect(config.sessionSecret).toContain("dev-only");
  expect(config.demoLogin).toBe(true);
  expect(config.uploads).toBe("local");
  expect(config.databaseUrl).toBeNull();
  expect(config.seedDemo).toBe(false);
});

it("refuses to boot production on Vercel without DATABASE_URL", () => {
  expect(() =>
    loadConfig(env({ NODE_ENV: "production", VERCEL: "1", NAILIT_SESSION_SECRET: SECRET })),
  ).toThrow(/DATABASE_URL is required/);
});

it("refuses to boot production when NAILIT_REQUIRE_DATABASE_URL=1 and the URL is missing", () => {
  expect(() =>
    loadConfig(
      env({
        NODE_ENV: "production",
        NAILIT_REQUIRE_DATABASE_URL: "1",
        NAILIT_SESSION_SECRET: SECRET,
      }),
    ),
  ).toThrow(/Refusing to fall back to SQLite/);
});

it("requires a session secret of at least 32 characters in production", () => {
  expect(() =>
    loadConfig(
      env({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://nailit@127.0.0.1:5499/nailit",
      }),
    ),
  ).toThrow(/NAILIT_SESSION_SECRET is required/);
  expect(() =>
    loadConfig(env({ NODE_ENV: "development", NAILIT_SESSION_SECRET: "short" })),
  ).toThrow(/at least 32 characters/);
});

it("turns demo login and uploads off in production unless asked", () => {
  const config = loadConfig(
    env({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://nailit@127.0.0.1:5499/nailit",
      NAILIT_SESSION_SECRET: SECRET,
      NAILIT_CHARITY: "Neighborhood Fund",
      NAILIT_SEED_DEMO: "1",
    }),
  );
  expect(config.demoLogin).toBe(false);
  expect(config.uploads).toBe("disabled");
  expect(config.charityName).toBe("Neighborhood Fund");
  expect(config.seedDemo).toBe(true);
  expect(config.databaseUrl).toContain("postgres://");

  const explicit = loadConfig(
    env({
      NODE_ENV: "production",
      VERCEL: "1",
      DATABASE_URL: "postgres://nailit@127.0.0.1:5499/nailit",
      NAILIT_SESSION_SECRET: SECRET,
      NAILIT_DEMO_LOGIN: "1",
      NAILIT_UPLOADS: "local",
      NAILIT_CHARITY: "Kept Name",
    }),
  );
  expect(explicit.demoLogin).toBe(true);
  expect(explicit.uploads).toBe("local");
  expect(explicit.charityName).toBe("Kept Name");
});

it("reads the Postgres driver and timeouts, and rejects bad values", () => {
  const defaults = loadConfig(env({}));
  expect(defaults.pgDriver).toBe("pg");
  expect(defaults.pgConnectTimeoutMs).toBe(10_000);
  expect(defaults.pgQueryTimeoutMs).toBe(30_000);
  expect(defaults.cliTimeoutMs).toBe(120_000);

  const custom = loadConfig(
    env({
      NAILIT_PG_DRIVER: "neon",
      NAILIT_PG_CONNECT_TIMEOUT_MS: "2500",
      NAILIT_PG_QUERY_TIMEOUT_MS: "4000",
      NAILIT_CLI_TIMEOUT_MS: "60000",
    }),
  );
  expect(custom).toMatchObject({
    pgDriver: "neon",
    pgConnectTimeoutMs: 2500,
    pgQueryTimeoutMs: 4000,
    cliTimeoutMs: 60_000,
  });

  expect(() => loadConfig(env({ NAILIT_PG_DRIVER: "mysql" }))).toThrow(/pg or neon/);
  expect(() => loadConfig(env({ NAILIT_PG_CONNECT_TIMEOUT_MS: "0" }))).toThrow(/positive/);
  expect(() => loadConfig(env({ NAILIT_CLI_TIMEOUT_MS: "soon" }))).toThrow(/positive/);
});
