/**
 * Turn a DATABASE_URL into explicit pg client settings.
 *
 * Hosted Postgres URLs (Neon, Vercel Postgres) carry `sslmode=require` and
 * sometimes `channel_binding=require`. pg-connection-string v2 treats
 * `require` as `verify-full` and prints a deprecation warning, and it does not
 * read `channel_binding` at all. We strip both parameters and pass the intent
 * as options instead: certificate-verified TLS (what pg does today, and what a
 * public CA endpoint like Neon supports) and SCRAM channel binding.
 */
export interface NormalizedConnection {
  /** The URL without `sslmode` and `channel_binding`. */
  connectionString: string;
  /** `false` for plain local servers, verified TLS otherwise, unset to let pg decide. */
  ssl?: false | { rejectUnauthorized: true };
  /** `channel_binding=require` asks for SCRAM-SHA-256-PLUS. */
  enableChannelBinding: boolean;
}

const TLS_MODES = new Set(["prefer", "require", "verify-ca", "verify-full"]);
const CUSTOM_TLS_PARAMS = ["sslcert", "sslkey", "sslrootcert", "uselibpqcompat", "sslnegotiation"];

export function normalizeConnection(raw: string): NormalizedConnection {
  const url = new URL(raw);
  const params = url.searchParams;
  if (CUSTOM_TLS_PARAMS.some((name) => params.has(name))) {
    // Custom certificate setups keep pg's own URL handling untouched.
    return { connectionString: raw, enableChannelBinding: false };
  }
  const sslmode = (params.get("sslmode") ?? "").toLowerCase();
  const channelBinding = (params.get("channel_binding") ?? "").toLowerCase();
  params.delete("sslmode");
  params.delete("channel_binding");
  if (sslmode && sslmode !== "disable" && !TLS_MODES.has(sslmode)) {
    throw new Error(`Unsupported sslmode in DATABASE_URL: ${sslmode}`);
  }
  return {
    connectionString: url.toString(),
    ssl: TLS_MODES.has(sslmode) ? { rejectUnauthorized: true } : false,
    enableChannelBinding: channelBinding === "require",
  };
}

/** Host and port for error messages. Never includes the user or password. */
export function describeTarget(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.hostname}:${url.port || "5432"}`;
  } catch {
    return "the configured database";
  }
}
