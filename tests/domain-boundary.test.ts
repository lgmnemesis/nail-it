import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      found.push(...sourceFiles(full));
    } else if (name.endsWith(".ts")) {
      found.push(full);
    }
  }
  return found;
}

describe("domain boundary", () => {
  it("does not import Next, React, SQLite, or Postgres", () => {
    const root = path.join(process.cwd(), "src", "domain");
    const banned = /["'](?:next|react|react-dom|better-sqlite3|pg|server-only)(?:["'/])/;
    const offenders: string[] = [];
    for (const file of sourceFiles(root)) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        if (!line.includes("import") && !line.includes("require")) {
          return;
        }
        if (banned.test(line)) {
          offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
