import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { loadConfig } from "@/server/config";
import { getRuntime } from "@/server/runtime";
import { cookieOptions, SESSION_COOKIE } from "@/server/session";
import { openToken } from "@/server/session-seal";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const jar = await cookies();
  const sealed = jar.get(SESSION_COOKIE)?.value;
  const token = sealed ? openToken(sealed, loadConfig().sessionSecret) : null;
  if (token) {
    await (await getRuntime()).app.deleteSession(token);
  }
  jar.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("application/json")) {
    return NextResponse.json({ ok: true });
  }
  return NextResponse.redirect(new URL("/", request.url), 303);
}
