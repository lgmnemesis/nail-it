import { afterEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { describeTarget, normalizeConnection } from "@/adapters/postgres/connection";

const NEON_STYLE =
  "postgresql://user:secret@ep-example-pooler.eu-central-1.aws.neon.tech/app" +
  "?sslmode=require&channel_binding=require";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("normalizeConnection", () => {
  it("turns sslmode=require and channel_binding=require into explicit options", () => {
    const normalized = normalizeConnection(NEON_STYLE);
    expect(normalized.ssl).toEqual({ rejectUnauthorized: true });
    expect(normalized.enableChannelBinding).toBe(true);
    expect(normalized.connectionString).not.toMatch(/sslmode|channel_binding/);
    expect(normalized.connectionString).toContain("ep-example-pooler");
  });

  it("keeps a local URL without TLS", () => {
    const normalized = normalizeConnection("postgres://nailit@127.0.0.1:5499/nailit_test");
    expect(normalized.ssl).toBe(false);
    expect(normalized.enableChannelBinding).toBe(false);
  });

  it("keeps other query parameters", () => {
    const normalized = normalizeConnection(
      "postgres://u@db.example.com/app?sslmode=verify-full&application_name=nailit",
    );
    expect(normalized.connectionString).toContain("application_name=nailit");
    expect(normalized.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("leaves custom certificate URLs to pg", () => {
    const raw = "postgres://u@db.example.com/app?sslmode=verify-ca&sslrootcert=/ca.pem";
    const normalized = normalizeConnection(raw);
    expect(normalized.connectionString).toBe(raw);
    expect(normalized).not.toHaveProperty("ssl");
  });

  it("rejects an unknown sslmode", () => {
    expect(() => normalizeConnection("postgres://u@h/db?sslmode=sometimes")).toThrow(/sslmode/);
  });

  it("no longer triggers pg's sslmode deprecation warning", () => {
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
    const normalized = normalizeConnection(NEON_STYLE);
    const client = new pg.Client({
      connectionString: normalized.connectionString,
      ssl: normalized.ssl,
      enableChannelBinding: normalized.enableChannelBinding,
    });
    expect(client.ssl).toBeTruthy();
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.some((message) => message.includes("SSL modes"))).toBe(false);
  });

  it("describes the target without credentials", () => {
    expect(describeTarget(NEON_STYLE)).toBe("ep-example-pooler.eu-central-1.aws.neon.tech:5432");
    expect(describeTarget(NEON_STYLE)).not.toContain("secret");
  });
});
