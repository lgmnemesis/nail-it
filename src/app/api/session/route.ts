import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { hashPassword, verifyPassword } from "@/adapters/auth/password";
import { DomainError } from "@/domain/errors";
import type { NailItService } from "@/domain/service";
import type { UserPublic } from "@/domain/types";
import { loadConfig } from "@/server/config";
import { getRuntime } from "@/server/runtime";
import { cookieOptions, safeNext, sealSession, SESSION_COOKIE } from "@/server/session";

export const dynamic = "force-dynamic";

interface Payload {
  userId: string;
  name: string;
  password: string;
  mode: string;
  next: string;
}

export async function POST(request: Request): Promise<Response> {
  const json = wantsJson(request);
  let payload: Payload;
  try {
    payload = await readPayload(request);
  } catch {
    return fail(request, json, "Sign-in could not be read", 400);
  }

  try {
    const app = (await getRuntime()).app;
    const user = await resolveUser(app, payload);
    const token = await app.createSession(user.id);
    const jar = await cookies();
    jar.set(SESSION_COOKIE, sealSession(token), cookieOptions());
    if (json) {
      return NextResponse.json({ ok: true, user: { id: user.id, name: user.name } });
    }
    return NextResponse.redirect(new URL(safeNext(payload.next), request.url), 303);
  } catch (error) {
    const message = error instanceof DomainError ? error.message : "Sign-in failed";
    const status = error instanceof DomainError && error.code === "duplicate" ? 409 : 401;
    return fail(request, json, message, status);
  }
}

async function resolveUser(app: NailItService, payload: Payload): Promise<UserPublic> {
  if (payload.mode === "register") {
    if (payload.password.length < 4) {
      throw new DomainError("invalid", "Use at least 4 characters");
    }
    const hashed = hashPassword(payload.password);
    return app.createUser({
      name: payload.name,
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
    });
  }
  if (payload.userId) {
    if (!loadConfig().demoLogin) {
      throw new DomainError("forbidden", "Pick-a-user sign-in is turned off");
    }
    const user = await app.getUser(payload.userId);
    if (!user) {
      throw new DomainError("not_found", "That player is not on this stand");
    }
    return user;
  }
  const record = await app.userRecordByName(payload.name);
  const matches =
    record !== null && verifyPassword(payload.password, record.passwordHash, record.passwordSalt);
  if (!record || !matches) {
    throw new DomainError("forbidden", "Name or password does not match");
  }
  return { id: record.id, name: record.name };
}

async function readPayload(request: Request): Promise<Payload> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json()) as Record<string, unknown>;
    return {
      userId: text(body.userId),
      name: text(body.name),
      password: text(body.password),
      mode: text(body.mode),
      next: text(body.next),
    };
  }
  const form = await request.formData();
  return {
    userId: text(form.get("userId")),
    name: text(form.get("name")),
    password: text(form.get("password")),
    mode: text(form.get("mode")),
    next: text(form.get("next")),
  };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function wantsJson(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  const accept = request.headers.get("accept") ?? "";
  return type.includes("application/json") || accept.includes("application/json");
}

function fail(request: Request, json: boolean, message: string, status: number): Response {
  if (json) {
    return NextResponse.json({ ok: false, error: message }, { status });
  }
  const back = new URL("/login", request.url);
  back.searchParams.set("error", message);
  return NextResponse.redirect(back, 303);
}
