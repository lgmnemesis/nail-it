"use server";

import { redirect } from "next/navigation";
import { isForecast } from "@/domain/brier";
import { DomainError } from "@/domain/errors";
import type { DraftPatch } from "@/domain/machine";
import type { NailItService } from "@/domain/service";
import type { Outcome, UserPublic } from "@/domain/types";
import { actionError } from "./guard";
import { field, fileField, intField, parseUtcInput, youtubeFromForm } from "./form";
import type { ActionState } from "./result";
import { getRuntime } from "./runtime";
import { currentUser } from "./session";
import { storeUpload, uploadDisabledMessage } from "./uploads";

async function actor(): Promise<UserPublic> {
  const user = await currentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

async function service(): Promise<NailItService> {
  const runtime = await getRuntime();
  return runtime.app;
}

function idFrom(form: FormData): string {
  const id = field(form, "challengeId");
  if (!id) {
    throw new DomainError("invalid", "Missing challenge");
  }
  return id;
}

function stakeFrom(form: FormData): number {
  const stake = intField(form, "stakePoints");
  if (stake === null) {
    throw new DomainError("invalid", "Stake must be a whole number of points");
  }
  return stake;
}

function deadlineFrom(form: FormData): string | undefined {
  const raw = field(form, "deadline");
  if (!raw) {
    return undefined;
  }
  const parsed = parseUtcInput(raw);
  if (!parsed) {
    throw new DomainError("invalid", "Deadline must be a UTC date and time");
  }
  return parsed;
}

async function takeFrom(form: FormData): Promise<{
  link: string | null;
  filePath: string | null;
  note: string;
}> {
  const file = fileField(form, "file");
  if (file && (await getRuntime()).uploads.mode === "disabled") {
    throw new DomainError("invalid", uploadDisabledMessage("proofs"));
  }
  const filePath = file ? await storeUpload("proofs", file) : null;
  return {
    link: field(form, "link") || null,
    filePath,
    note: field(form, "note"),
  };
}

export async function createChallengeAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    const user = await actor();
    const app = await service();
    const id = await app.createChallenge({
      ownerId: user.id,
      title: field(form, "title"),
      artist: field(form, "artist"),
      causeName: field(form, "cause"),
      stakePoints: stakeFrom(form),
      passCriteria: field(form, "passCriteria"),
      proofLine: field(form, "proofLine"),
      deadline: deadlineFrom(form),
      youtube: youtubeFromForm(form),
      libraryPick: field(form, "libraryPick") || null,
      freeText: field(form, "freeText") || null,
      tab: field(form, "tab") || null,
    });
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function updateDraftAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    const patch: DraftPatch = {
      title: field(form, "title"),
      artist: field(form, "artist"),
      causeName: field(form, "cause"),
      stakePoints: stakeFrom(form),
      passCriteria: field(form, "passCriteria"),
      proofLine: field(form, "proofLine"),
      youtube: youtubeFromForm(form),
      libraryPick: field(form, "libraryPick"),
      freeText: field(form, "freeText"),
      tab: field(form, "tab"),
    };
    const deadline = deadlineFrom(form);
    if (deadline) {
      patch.deadline = deadline;
    }
    await (await service()).updateChallenge(id, user.id, patch);
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function addSectionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    const startSec = Number(field(form, "startSec"));
    const endSec = Number(field(form, "endSec"));
    await (
      await service()
    ).addSection(id, user.id, {
      name: field(form, "name"),
      startSec,
      endSec,
    });
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function removeSectionAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).removeSection(id, user.id, field(form, "sectionId"));
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function baselineAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).setBaseline(id, user.id, await takeFrom(form));
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function inviteBackerAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).inviteBacker(id, user.id, field(form, "userId"));
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function inviteVoterAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).inviteVoter(id, user.id, field(form, "userId"));
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function lockAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).lockChallenge(id, user.id);
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function activateAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).activateChallenge(id, user.id);
    redirect(`/challenges/${id}/practice`);
  } catch (error) {
    return actionError(error);
  }
}

export async function pledgeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    const amount = intField(form, "amount");
    if (amount === null) {
      return { error: "Pledge a whole number of points" };
    }
    await (await service()).pledge(id, user.id, amount);
    redirect(`/challenges/${id}`);
  } catch (error) {
    return actionError(error);
  }
}

export async function logRunAction(input: {
  challengeId: string;
  sectionId: string;
  forecast: number;
  outcome: string;
}): Promise<ActionState> {
  try {
    const user = await actor();
    if (!isForecast(input.forecast)) {
      return { error: "Call your shot at 50, 70, or 90 percent" };
    }
    if (input.outcome !== "clean" && input.outcome !== "miss") {
      return { error: "Mark the run clean or a miss" };
    }
    const outcome: Outcome = input.outcome;
    await (
      await service()
    ).logRun(input.challengeId, user.id, {
      sectionId: input.sectionId,
      forecast: input.forecast,
      outcome,
    });
    return { error: "" };
  } catch (error) {
    return actionError(error);
  }
}

export async function submitProofAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).submitProof(id, user.id, await takeFrom(form));
    redirect(`/challenges/${id}/proof`);
  } catch (error) {
    return actionError(error);
  }
}

export async function raiseDoubtAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).raiseChallenge(id, user.id, field(form, "doubt"));
    redirect(`/challenges/${id}/proof`);
  } catch (error) {
    return actionError(error);
  }
}

export async function respondAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).addResponse(id, user.id, await takeFrom(form));
    redirect(`/challenges/${id}/vote`);
  } catch (error) {
    return actionError(error);
  }
}

export async function voteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    const choice = field(form, "choice");
    if (choice !== "pass" && choice !== "fail") {
      return { error: "Vote pass or fail" };
    }
    await (await service()).castVote(id, user.id, choice);
    redirect(`/challenges/${id}/vote`);
  } catch (error) {
    return actionError(error);
  }
}

export async function reactEmojiAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const user = await actor();
    const id = idFrom(form);
    await (await service()).addReaction(id, user.id, { emoji: field(form, "emoji") });
    redirect(`/challenges/${id}/back`);
  } catch (error) {
    return actionError(error);
  }
}

export async function saveVoiceAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await saveVoice(form);
    return { error: "" };
  } catch (error) {
    return actionError(error);
  }
}

async function saveVoice(form: FormData): Promise<void> {
  const user = await actor();
  const id = idFrom(form);
  const runtime = await getRuntime();
  if (runtime.uploads.mode === "disabled") {
    throw new DomainError("invalid", uploadDisabledMessage("voice"));
  }
  const file = fileField(form, "file");
  if (!file) {
    throw new DomainError("invalid", "Add an audio file");
  }
  const stored = await storeUpload("voice", file);
  const emoji = field(form, "emoji");
  await runtime.app.addReaction(id, user.id, {
    emoji: emoji || null,
    voiceNotePath: stored,
  });
  redirect(`/challenges/${id}/back`);
}
