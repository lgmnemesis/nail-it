/** Placeholder SQL (`?`) shared by the SQLite and Postgres drivers. */
export interface SqlDriver {
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  run(sql: string, params?: readonly unknown[]): Promise<void>;
  exec(sql: string): Promise<void>;
  transaction<T>(work: () => Promise<T>): Promise<T>;
  /** Appended to `SELECT … WHERE id = ?`. Empty on SQLite, `FOR UPDATE` on Postgres. */
  readonly lockSuffix: string;
}

export function splitSql(script: string): string[] {
  const statements: string[] = [];
  for (const part of script.split(";")) {
    const statement = part.trim();
    if (statement) {
      statements.push(statement);
    }
  }
  return statements;
}

/** `?` placeholders become `$1`, `$2`, … for node-postgres. */
export function toPostgresPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
}

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === "23505") {
    return true;
  }
  return (
    typeof candidate.message === "string" && candidate.message.includes("UNIQUE constraint failed")
  );
}
