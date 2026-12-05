import "server-only";
import { unstable_rethrow } from "next/navigation";
import { asDomainError } from "@/domain/errors";
import type { ActionState } from "./result";

export function actionError(error: unknown): ActionState {
  unstable_rethrow(error);
  const domain = asDomainError(error);
  if (domain) {
    return { error: domain.message };
  }
  console.error(error);
  return { error: "Something went wrong. Try that again." };
}
