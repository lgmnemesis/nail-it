import { DomainError } from "./errors";
import type { Challenge, Resolution, Vote, VoteChoice } from "./types";

export interface Majority {
  passCount: number;
  failCount: number;
  tie: boolean;
  outcome: "pass" | "fail";
  resolution: Resolution;
}

/**
 * Simple majority of ballots cast.
 * A tie is not a majority, so the challenge fails.
 * Zero ballots also fails: nobody affirmed the proof.
 * People who never voted are absent, not an automatic fail, once the window closes.
 */
export function majorityOutcome(ballots: readonly Vote[]): Majority {
  let passCount = 0;
  let failCount = 0;
  for (const ballot of ballots) {
    if (ballot.choice === "pass") {
      passCount += 1;
    } else {
      failCount += 1;
    }
  }
  if (passCount > failCount) {
    return { passCount, failCount, tie: false, outcome: "pass", resolution: "vote_pass" };
  }
  if (failCount > passCount) {
    return { passCount, failCount, tie: false, outcome: "fail", resolution: "vote_fail" };
  }
  if (passCount === 0 && failCount === 0) {
    return {
      passCount,
      failCount,
      tie: true,
      outcome: "fail",
      resolution: "vote_no_ballots",
    };
  }
  return { passCount, failCount, tie: true, outcome: "fail", resolution: "vote_tie" };
}

export function votingShouldClose(
  challenge: Challenge,
  ballots: readonly Vote[],
  nowMs: number,
): boolean {
  if (challenge.state !== "voting") {
    return false;
  }
  const eligible = challenge.eligibleVoterIds;
  if (eligible.length === 0) {
    return false;
  }
  const allIn = eligible.every((id) => ballots.some((vote) => vote.voterId === id));
  const endsAt = challenge.votingEndsAt
    ? Date.parse(challenge.votingEndsAt)
    : Number.POSITIVE_INFINITY;
  return allIn || nowMs >= endsAt;
}

export function assertCanVote(
  challenge: Challenge,
  voterId: string,
  existing: readonly Vote[],
): void {
  if (challenge.state !== "voting") {
    throw new DomainError("illegal_transition", "Voting is not open");
  }
  if (!challenge.eligibleVoterIds.includes(voterId)) {
    throw new DomainError("forbidden", "You are not eligible to vote on this challenge");
  }
  if (existing.some((vote) => vote.voterId === voterId)) {
    throw new DomainError("duplicate", "One vote per voter");
  }
}

export type VoteView =
  | {
      phase: "hidden";
      eligibleCount: number;
      votedCount: number;
      youHaveVoted: boolean;
      /** The requesting voter's own sealed choice. Never anyone else's. */
      yourChoice: VoteChoice | null;
      closesAt: string;
    }
  | {
      phase: "revealed";
      eligibleCount: number;
      votedCount: number;
      votes: Array<{ voterId: string; voterName: string; choice: VoteChoice }>;
      passCount: number;
      failCount: number;
      tie: boolean;
      outcome: "pass" | "fail";
      resolution: Resolution;
    }
  | {
      phase: "closed";
      reason: string;
    };

export function isVoteResolution(value: Resolution | null): value is Resolution {
  return (
    value === "vote_pass" ||
    value === "vote_fail" ||
    value === "vote_tie" ||
    value === "vote_no_ballots"
  );
}

/**
 * The choice on `voterId`'s own ballot, or null if they have not voted.
 * Reads only that voter's ballot, so it leaks nothing about anyone else.
 */
export function ownBallot(ballots: readonly Vote[], voterId: string | null): VoteChoice | null {
  if (!voterId) {
    return null;
  }
  const mine = ballots.find((vote) => vote.voterId === voterId);
  return mine ? mine.choice : null;
}

/**
 * Hidden views carry no one else's choices and no pass/fail tallies.
 * `votedCount` is sealed progress (how many ballots are in), not a result.
 * The requesting voter sees their own sealed choice, and only their own.
 */
export function buildVoteView(input: {
  challenge: Challenge;
  ballots: readonly Vote[];
  names: Readonly<Record<string, string>>;
  nowMs: number;
  youId: string | null;
}): VoteView {
  const { challenge, ballots } = input;
  const voteResolved = isVoteResolution(challenge.resolution);
  const open = challenge.state === "voting";

  if (!open && !voteResolved) {
    return { phase: "closed", reason: closedReason(challenge) };
  }

  const reveal = voteResolved || votingShouldClose(challenge, ballots, input.nowMs);
  if (!reveal) {
    return {
      phase: "hidden",
      eligibleCount: challenge.eligibleVoterIds.length,
      votedCount: ballots.length,
      youHaveVoted: ownBallot(ballots, input.youId) !== null,
      yourChoice: ownBallot(ballots, input.youId),
      closesAt: challenge.votingEndsAt ?? "",
    };
  }

  const result = majorityOutcome(ballots);
  const resolution = voteResolved ? challenge.resolution : result.resolution;
  if (!resolution || !isVoteResolution(resolution)) {
    return { phase: "closed", reason: "Votes are not ready." };
  }

  const votes = [...ballots]
    .map((vote) => ({
      voterId: vote.voterId,
      voterName: input.names[vote.voterId] ?? "Player",
      choice: vote.choice,
    }))
    .sort((a, b) => a.voterName.localeCompare(b.voterName));

  return {
    phase: "revealed",
    eligibleCount: challenge.eligibleVoterIds.length,
    votedCount: ballots.length,
    votes,
    passCount: result.passCount,
    failCount: result.failCount,
    tie: result.tie,
    outcome: result.outcome,
    resolution,
  };
}

function closedReason(challenge: Challenge): string {
  if (challenge.resolution === "uncontested_pass") {
    return "Nobody challenged the proof, so there was no vote.";
  }
  if (challenge.resolution === "deadline_miss") {
    return "The deadline passed with no proof, so there was no vote.";
  }
  if (challenge.resolution === "response_timeout") {
    return "The 48 hour answer window closed with no proof, so there was no vote.";
  }
  if (
    challenge.state === "draft" ||
    challenge.state === "locked" ||
    challenge.state === "active" ||
    challenge.state === "proof_submitted" ||
    challenge.state === "challenged"
  ) {
    return "Voting opens only after a backer names a doubt and the challenger answers.";
  }
  return "There is nothing to vote on.";
}
