import "server-only";
import { notFound, redirect } from "next/navigation";
import { asDomainError } from "@/domain/errors";
import type { UserPublic } from "@/domain/types";
import type { Overview } from "@/domain/views";
import { getRuntime } from "./runtime";
import { currentUser } from "./session";

export type Opened =
  { kind: "ready"; user: UserPublic; overview: Overview } | { kind: "denied"; user: UserPublic };

export async function openChallenge(id: string): Promise<Opened> {
  const user = await currentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/challenges/${id}`)}`);
  }
  const app = (await getRuntime()).app;
  let role: "owner" | "backer" | "voter" | "guest";
  try {
    role = (await app.getCard(id, user.id)).role;
  } catch (error) {
    if (asDomainError(error)?.code === "not_found") {
      notFound();
    }
    throw error;
  }
  if (role === "guest") {
    return { kind: "denied", user };
  }
  const overview = await app.getOverview(id, user.id);
  return { kind: "ready", user, overview };
}
