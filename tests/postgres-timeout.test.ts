import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPostgres } from "@/adapters/postgres/db";
import { migrate } from "@/adapters/sql/migrate";

/**
 * A server that accepts TCP and never answers, like an egress proxy that
 * swallows Postgres traffic. Before the fix, pg waited on it forever.
 */
let blackhole: net.Server;
let port = 0;
const sockets = new Set<net.Socket>();

beforeAll(async () => {
  blackhole = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => blackhole.listen(0, "127.0.0.1", resolve));
  const address = blackhole.address();
  port = typeof address === "object" && address ? address.port : 0;
});

afterAll(async () => {
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise<void>((resolve) => blackhole.close(() => resolve()));
});

function blackholeUrl(): string {
  return `postgres://nobody@127.0.0.1:${port}/none?sslmode=require`;
}

interface CliResult {
  code: number | null;
  stderr: string;
  elapsedMs: number;
}

function runCli(env: Record<string, string>): Promise<CliResult> {
  const root = path.resolve(__dirname, "..");
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--conditions=react-server", "--import", "tsx", "src/adapters/cli.ts", "migrate"],
      { cwd: root, env: { PATH: process.env.PATH ?? "", ...env } },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("close", (code) => {
      resolve({ code, stderr, elapsedMs: Date.now() - started });
    });
  });
}

describe("Postgres timeouts", () => {
  it("fails a migration with a clear error instead of hanging", async () => {
    const started = Date.now();
    const handle = await openPostgres(blackholeUrl(), { connectTimeoutMs: 300 });
    await expect(migrate(handle.driver)).rejects.toThrow(
      /Could not connect to Postgres at 127\.0\.0\.1:\d+ within 300 ms/,
    );
    await handle.close();
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("makes `npm run migrate` exit non-zero when the connection never answers", async () => {
    const result = await runCli({
      DATABASE_URL: blackholeUrl(),
      NAILIT_PG_CONNECT_TIMEOUT_MS: "300",
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/Could not connect to Postgres .* within 300 ms/);
    expect(result.stderr).toMatch(/NAILIT_PG_DRIVER=neon/);
    expect(result.stderr).not.toMatch(/SSL modes/);
    expect(result.elapsedMs).toBeLessThan(15_000);
  }, 20_000);

  it("stops the CLI at its overall deadline", async () => {
    const result = await runCli({
      DATABASE_URL: blackholeUrl(),
      NAILIT_PG_CONNECT_TIMEOUT_MS: "60000",
      NAILIT_CLI_TIMEOUT_MS: "500",
    });
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/timed out after 500 ms/);
    expect(result.elapsedMs).toBeLessThan(15_000);
  }, 20_000);
});
