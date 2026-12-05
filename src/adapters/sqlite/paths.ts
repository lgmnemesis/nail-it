import path from "node:path";

/** App files (database default, proofs, voice notes) live under this directory. */
export function dataRoot(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.NAILIT_DATA?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(process.cwd(), "data");
}

export function databasePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NAILIT_DB?.trim()) {
    return path.resolve(env.NAILIT_DB);
  }
  return path.join(dataRoot(env), "nailit.db");
}
