import { readFile } from "node:fs/promises";
import { asDomainError } from "@/domain/errors";
import { getRuntime } from "@/server/runtime";
import { currentUser } from "@/server/session";
import { mediaType, resolveStored } from "@/server/uploads";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const user = await currentUser();
  if (!user) {
    return new Response("Sign in to hear this note", { status: 401 });
  }
  const runtime = await getRuntime();
  const reaction = await runtime.app.getReaction(id);
  if (!reaction?.voiceNotePath) {
    return new Response("Not found", { status: 404 });
  }
  if (!(await canHear(reaction.challengeId, user.id))) {
    return new Response("Invite only", { status: 403 });
  }
  return fileResponse(reaction.voiceNotePath);
}

async function canHear(challengeId: string, userId: string): Promise<boolean> {
  try {
    await (await getRuntime()).app.getOverview(challengeId, userId);
    return true;
  } catch (error) {
    if (asDomainError(error)) {
      return false;
    }
    throw error;
  }
}

async function fileResponse(relative: string): Promise<Response> {
  const full = await resolveStored(relative);
  if (!full) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const bytes = await readFile(full);
    return new Response(bytes, {
      headers: {
        "Content-Type": mediaType(full),
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
