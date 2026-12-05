import { addMs, isAtOrAfter } from "./clock";
import { BPM_FLOOR, MAX_DOUBT_LENGTH, MAX_TITLE_LENGTH, type WindowConfig } from "./constants";
import { DomainError } from "./errors";
import { assertTargetReady } from "./target";
import { emptyToNull, requireChunk } from "./text";
import type {
  Challenge,
  ChallengeState,
  Doubt,
  Resolution,
  Section,
  Take,
  YoutubeTarget,
} from "./types";

export interface DraftPatch {
  title?: string;
  artist?: string;
  causeName?: string;
  stakePoints?: number;
  passCriteria?: string;
  deadline?: string;
  youtube?: YoutubeTarget | null;
  libraryPick?: string | null;
  freeText?: string | null;
  tab?: string | null;
  proofLine?: string;
}

export type ChallengeEvent =
  | { type: "lock"; now: string }
  | { type: "activate"; now: string }
  | { type: "submit_proof"; now: string; take: Take }
  | {
      type: "raise_challenge";
      now: string;
      backerId: string;
      text: string;
      doubtId: string;
    }
  | {
      type: "add_response";
      now: string;
      take: Take;
      eligibleVoterIds: readonly string[];
    }
  | { type: "deadline_passed"; now: string }
  | { type: "challenge_window_elapsed"; now: string }
  | { type: "response_window_elapsed"; now: string }
  | { type: "resolve_vote"; now: string; resolution: Resolution };

const VOTE_RESOLUTIONS: readonly Resolution[] = [
  "vote_pass",
  "vote_fail",
  "vote_tie",
  "vote_no_ballots",
];

export function assertDraft(challenge: Challenge): void {
  if (challenge.state !== "draft") {
    throw new DomainError("immutable", "The target, proof line, and pass criteria are locked");
  }
}

export function applyDraftPatch(challenge: Challenge, patch: DraftPatch): Challenge {
  assertDraft(challenge);
  const target = { ...challenge.target };
  if (patch.proofLine !== undefined) {
    target.proofLine = patch.proofLine;
  }
  if (patch.youtube !== undefined) {
    target.youtube = patch.youtube;
  }
  if (patch.libraryPick !== undefined) {
    target.libraryPick = emptyToNull(patch.libraryPick);
  }
  if (patch.freeText !== undefined) {
    target.freeText = emptyToNull(patch.freeText);
  }
  if (patch.tab !== undefined) {
    target.tab = emptyToNull(patch.tab);
  }
  if (target.youtube || target.libraryPick) {
    const line = target.proofLine.trim() || "pending";
    assertTargetReady({ ...target, proofLine: line });
  }

  return {
    ...challenge,
    title: patch.title !== undefined ? requireChunk(patch.title, "Title") : challenge.title,
    artist: patch.artist !== undefined ? requireChunk(patch.artist, "Artist") : challenge.artist,
    causeName:
      patch.causeName !== undefined
        ? requireChunk(patch.causeName, "Cause", MAX_TITLE_LENGTH)
        : challenge.causeName,
    stakePoints:
      patch.stakePoints !== undefined ? requireStake(patch.stakePoints) : challenge.stakePoints,
    passCriteria: patch.passCriteria !== undefined ? patch.passCriteria : challenge.passCriteria,
    deadline: patch.deadline !== undefined ? requireDeadline(patch.deadline) : challenge.deadline,
    target,
  };
}

export function addSectionToDraft(challenge: Challenge, section: Section): Challenge {
  assertDraft(challenge);
  if (challenge.sections.length >= 24) {
    throw new DomainError("invalid", "A challenge can have at most 24 sections");
  }
  validateSection(section);
  return { ...challenge, sections: [...challenge.sections, section] };
}

export function removeSectionFromDraft(challenge: Challenge, sectionId: string): Challenge {
  assertDraft(challenge);
  const sections = challenge.sections.filter((section) => section.id !== sectionId);
  if (sections.length === challenge.sections.length) {
    throw new DomainError("not_found", "Section not found");
  }
  return { ...challenge, sections };
}

export function setBaselineTake(challenge: Challenge, take: Take): Challenge {
  assertDraft(challenge);
  if (take.kind !== "baseline") {
    throw new DomainError("invalid", "A baseline take is required");
  }
  return { ...challenge, baseline: take };
}

export function inviteBackerOn(challenge: Challenge, userId: string, now: string): Challenge {
  if (!isBeforeProof(challenge.state)) {
    throw new DomainError("illegal_transition", "Backers can be invited before proof is submitted");
  }
  if (userId === challenge.ownerId) {
    throw new DomainError("invalid", "The challenger cannot back their own challenge");
  }
  if (challenge.backers.some((backer) => backer.userId === userId)) {
    throw new DomainError("duplicate", "That person is already a backer");
  }
  return {
    ...challenge,
    backers: [...challenge.backers, { userId, pledgedPoints: 0, pledgedAt: now }],
  };
}

export function inviteVoterOn(challenge: Challenge, userId: string): Challenge {
  if (!isBeforeVoting(challenge.state)) {
    throw new DomainError("illegal_transition", "Voters are frozen once voting starts");
  }
  if (userId === challenge.ownerId) {
    throw new DomainError("invalid", "The challenger does not vote");
  }
  if (challenge.voterIds.includes(userId)) {
    throw new DomainError("duplicate", "That person is already invited to vote");
  }
  return { ...challenge, voterIds: [...challenge.voterIds, userId] };
}

/** Backers plus invited voters, never the challenger, each person once. */
export function freezeEligibleVoters(challenge: Challenge): string[] {
  const ids: string[] = [];
  const push = (userId: string) => {
    if (userId === challenge.ownerId || ids.includes(userId)) {
      return;
    }
    ids.push(userId);
  };
  for (const backer of challenge.backers) {
    push(backer.userId);
  }
  for (const voterId of challenge.voterIds) {
    push(voterId);
  }
  return ids;
}

export function applyEvent(
  challenge: Challenge,
  event: ChallengeEvent,
  config: WindowConfig,
): Challenge {
  switch (event.type) {
    case "lock":
      return lock(challenge, event.now);
    case "activate":
      return activate(challenge, event.now);
    case "submit_proof":
      return submitProof(challenge, event, config);
    case "raise_challenge":
      return raiseChallenge(challenge, event, config);
    case "add_response":
      return addResponse(challenge, event, config);
    case "deadline_passed":
      return deadlinePassed(challenge, event.now);
    case "challenge_window_elapsed":
      return challengeWindowElapsed(challenge, event.now);
    case "response_window_elapsed":
      return responseWindowElapsed(challenge, event.now);
    case "resolve_vote":
      return resolveVote(challenge, event.now, event.resolution);
    default:
      return assertNever(event);
  }
}

export function expireIfDue(challenge: Challenge, nowIso: string, config: WindowConfig): Challenge {
  if (challenge.state === "active" && isAtOrAfter(nowIso, challenge.deadline)) {
    return applyEvent(challenge, { type: "deadline_passed", now: nowIso }, config);
  }
  if (
    challenge.state === "proof_submitted" &&
    challenge.challengeWindowEndsAt &&
    isAtOrAfter(nowIso, challenge.challengeWindowEndsAt)
  ) {
    return applyEvent(challenge, { type: "challenge_window_elapsed", now: nowIso }, config);
  }
  if (
    challenge.state === "challenged" &&
    challenge.responseDeadline &&
    isAtOrAfter(nowIso, challenge.responseDeadline)
  ) {
    return applyEvent(challenge, { type: "response_window_elapsed", now: nowIso }, config);
  }
  return challenge;
}

function lock(challenge: Challenge, now: string): Challenge {
  assertState(challenge, "lock", "draft");
  assertReadyToLock(challenge, now);
  return {
    ...challenge,
    state: "locked",
    lockedAt: now,
    causeName: challenge.causeName.trim(),
    passCriteria: challenge.passCriteria.trim(),
    target: {
      ...challenge.target,
      proofLine: challenge.target.proofLine.trim(),
    },
  };
}

function activate(challenge: Challenge, now: string): Challenge {
  assertState(challenge, "activate", "locked");
  if (isAtOrAfter(now, challenge.deadline)) {
    throw new DomainError("window_closed", "The deadline is already past");
  }
  return { ...challenge, state: "active", activatedAt: now };
}

function submitProof(
  challenge: Challenge,
  event: Extract<ChallengeEvent, { type: "submit_proof" }>,
  config: WindowConfig,
): Challenge {
  assertState(challenge, "submit_proof", "active");
  if (isAtOrAfter(event.now, challenge.deadline)) {
    throw new DomainError("window_closed", "The deadline passed before proof");
  }
  if (event.take.kind !== "proof") {
    throw new DomainError("invalid", "A proof take is required");
  }
  return {
    ...challenge,
    state: "proof_submitted",
    proof: event.take,
    proofSubmittedAt: event.now,
    challengeWindowEndsAt: addMs(event.now, config.challengeWindowMs),
  };
}

function raiseChallenge(
  challenge: Challenge,
  event: Extract<ChallengeEvent, { type: "raise_challenge" }>,
  config: WindowConfig,
): Challenge {
  if (challenge.state !== "proof_submitted" && challenge.state !== "challenged") {
    throw illegal(challenge, "raise_challenge");
  }
  const text = event.text.trim();
  if (!text) {
    throw new DomainError("invalid", "A challenge must name the doubt");
  }
  if (text.length > MAX_DOUBT_LENGTH) {
    throw new DomainError("invalid", "Keep the doubt under 500 characters");
  }
  const isBacker = challenge.backers.some((backer) => backer.userId === event.backerId);
  if (!isBacker) {
    throw new DomainError("forbidden", "Only a backer can challenge");
  }
  if (challenge.doubts.some((doubt) => doubt.backerId === event.backerId)) {
    throw new DomainError("duplicate", "This backer already challenged");
  }

  const doubt: Doubt = {
    id: event.doubtId,
    backerId: event.backerId,
    text,
    createdAt: event.now,
  };

  if (challenge.state === "proof_submitted") {
    const ends = challenge.challengeWindowEndsAt;
    if (!ends || isAtOrAfter(event.now, ends)) {
      throw new DomainError("window_closed", "The challenge window has closed");
    }
    return {
      ...challenge,
      state: "challenged",
      challengedAt: event.now,
      responseDeadline: addMs(event.now, config.responseWindowMs),
      doubts: [...challenge.doubts, doubt],
    };
  }

  const ends = challenge.responseDeadline;
  if (!ends || isAtOrAfter(event.now, ends)) {
    throw new DomainError("window_closed", "The response window has closed");
  }
  return { ...challenge, doubts: [...challenge.doubts, doubt] };
}

function addResponse(
  challenge: Challenge,
  event: Extract<ChallengeEvent, { type: "add_response" }>,
  config: WindowConfig,
): Challenge {
  assertState(challenge, "add_response", "challenged");
  const ends = challenge.responseDeadline;
  if (!ends || isAtOrAfter(event.now, ends)) {
    throw new DomainError("window_closed", "The 48 hour response window has closed");
  }
  if (event.take.kind !== "response") {
    throw new DomainError("invalid", "A response take is required");
  }
  const eligible = uniqueVoters(event.eligibleVoterIds, challenge.ownerId);
  if (eligible.length === 0) {
    throw new DomainError("invalid", "Voting needs at least one eligible voter");
  }
  return {
    ...challenge,
    state: "voting",
    responseProof: event.take,
    votingEndsAt: addMs(event.now, config.voteWindowMs),
    eligibleVoterIds: eligible,
  };
}

function deadlinePassed(challenge: Challenge, now: string): Challenge {
  assertState(challenge, "deadline_passed", "active");
  if (!isAtOrAfter(now, challenge.deadline)) {
    throw new DomainError("illegal_transition", "The deadline has not passed");
  }
  return finish(challenge, "failed", "deadline_miss", now);
}

function challengeWindowElapsed(challenge: Challenge, now: string): Challenge {
  assertState(challenge, "challenge_window_elapsed", "proof_submitted");
  const ends = challenge.challengeWindowEndsAt;
  if (!ends || !isAtOrAfter(now, ends)) {
    throw new DomainError("illegal_transition", "The challenge window is still open");
  }
  if (challenge.doubts.length > 0) {
    throw new DomainError("illegal_transition", "A named doubt is already on the record");
  }
  return finish(challenge, "passed", "uncontested_pass", now);
}

function responseWindowElapsed(challenge: Challenge, now: string): Challenge {
  assertState(challenge, "response_window_elapsed", "challenged");
  const ends = challenge.responseDeadline;
  if (!ends || !isAtOrAfter(now, ends)) {
    throw new DomainError("illegal_transition", "The response window is still open");
  }
  return finish(challenge, "failed", "response_timeout", now);
}

function resolveVote(challenge: Challenge, now: string, resolution: Resolution): Challenge {
  assertState(challenge, "resolve_vote", "voting");
  if (!VOTE_RESOLUTIONS.includes(resolution)) {
    throw new DomainError("invalid", "That resolution is not a vote result");
  }
  const state = resolution === "vote_pass" ? "passed" : "failed";
  return finish(challenge, state, resolution, now);
}

function finish(
  challenge: Challenge,
  state: "passed" | "failed",
  resolution: Resolution,
  now: string,
): Challenge {
  return {
    ...challenge,
    state,
    resolution,
    resolvedAt: now,
  };
}

function assertReadyToLock(challenge: Challenge, now: string): void {
  if (!challenge.causeName.trim()) {
    throw new DomainError("invalid", "A cause name is required");
  }
  requireStake(challenge.stakePoints);
  requireDeadline(challenge.deadline);
  if (!isAtOrAfter(challenge.deadline, addMs(now, 1))) {
    throw new DomainError("invalid", "Deadline must be in the future");
  }
  if (!challenge.passCriteria.trim()) {
    throw new DomainError("invalid", "Pass criteria are required before lock");
  }
  assertTargetReady(challenge.target);
  if (!challenge.baseline) {
    throw new DomainError("invalid", "Record a baseline take before lock");
  }
  if (challenge.sections.length < 1) {
    throw new DomainError("invalid", "Add at least one section before lock");
  }
  for (const section of challenge.sections) {
    validateSection(section);
  }
}

export function validateSection(section: Section): void {
  if (!section.name.trim()) {
    throw new DomainError("invalid", "Section name is required");
  }
  if (section.name.trim().length > 80) {
    throw new DomainError("invalid", "Section name is too long");
  }
  if (!Number.isFinite(section.startSec) || !Number.isFinite(section.endSec)) {
    throw new DomainError("invalid", `Section "${section.name}" has a bad range`);
  }
  if (section.endSec <= section.startSec) {
    throw new DomainError("invalid", `Section "${section.name}" needs an end after the start`);
  }
  if (!Number.isInteger(section.bpm) || section.bpm < BPM_FLOOR) {
    throw new DomainError("invalid", `Section "${section.name}" starts below the BPM floor`);
  }
  if (!Number.isInteger(section.cleanStreak) || section.cleanStreak !== 0) {
    throw new DomainError("invalid", "A new section starts with an empty clean streak");
  }
}

function requireStake(amount: number): number {
  if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000) {
    throw new DomainError("invalid", "Stake must be a whole number of points from 1 up");
  }
  return amount;
}

function requireDeadline(value: string): string {
  if (Number.isNaN(Date.parse(value))) {
    throw new DomainError("invalid", "Deadline is not a time");
  }
  return value;
}

function assertState(challenge: Challenge, action: string, ...allowed: ChallengeState[]): void {
  if (!allowed.includes(challenge.state)) {
    throw illegal(challenge, action);
  }
}

function illegal(challenge: Challenge, action: string): DomainError {
  return new DomainError("illegal_transition", `Cannot ${action} from ${challenge.state}`);
}

function uniqueVoters(ids: readonly string[], ownerId: string): string[] {
  const eligible: string[] = [];
  for (const id of ids) {
    if (id === ownerId || eligible.includes(id)) {
      continue;
    }
    eligible.push(id);
  }
  return eligible;
}

function isBeforeProof(state: ChallengeState): boolean {
  return state === "draft" || state === "locked" || state === "active";
}

function isBeforeVoting(state: ChallengeState): boolean {
  return isBeforeProof(state) || state === "proof_submitted" || state === "challenged";
}

function assertNever(value: never): never {
  throw new DomainError("illegal_transition", `Unknown event ${JSON.stringify(value)}`);
}
