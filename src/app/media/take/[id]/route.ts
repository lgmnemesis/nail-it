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
    return new Response("Sign in to open this take", { status: 401 });
  }
  const runtime = await getRuntime();
  const take = await runtime.app.getTake(id);
  if (!take?.filePath) {
    return new Response("Not found", { status: 404 });
  }
  try {
    await runtime.app.getOverview(take.challengeId, user.id);
  } catch (error) {
    if (asDomainError(error)) {
      return new Response("Invite only", { status: 403 });
    }
    throw error;
  }
  const full = await resolveStored(take.filePath);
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
