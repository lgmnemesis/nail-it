import "server-only";
import { cookies } from "next/headers";
import type { UserPublic } from "@/domain/types";
import { loadConfig } from "./config";
import { getRuntime } from "./runtime";
import { openToken, sealToken } from "./session-seal";

export const SESSION_COOKIE = "nailit_session";

const MONTH_SECONDS = 60 * 60 * 24 * 30;

export function cookieOptions(): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    // Production (Vercel) is HTTPS. Browsers also accept Secure cookies on http://localhost.
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MONTH_SECONDS,
  };
}

export function sealSession(token: string): string {
  return sealToken(token, loadConfig().sessionSecret);
}

export async function currentUser(): Promise<UserPublic | null> {
  const jar = await cookies();
  const sealed = jar.get(SESSION_COOKIE)?.value;
  if (!sealed) {
    return null;
  }
  const token = openToken(sealed, loadConfig().sessionSecret);
  if (!token) {
    return null;
  }
  const runtime = await getRuntime();
  return runtime.app.userForSession(token);
}

/** Only same-site paths. Anything else goes back to the board. */
export function safeNext(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  if (value.includes("\n") || value.includes("\r")) {
    return "/";
  }
  return value;
}
