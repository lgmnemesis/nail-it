import { addMs } from "@/domain/clock";
import { defaultConfig, RESPONSE_WINDOW_MS } from "@/domain/constants";
import { applyEvent, type ChallengeEvent } from "@/domain/machine";
import type { Challenge, ChallengeState, Take, TakeKind } from "@/domain/types";

export const T0 = "2026-06-01T12:00:00.000Z";
export const DEADLINE = "2026-06-20T12:00:00.000Z";
export const PROOF_AT = "2026-06-10T12:00:00.000Z";
export const CHALLENGE_AT = "2026-06-11T12:00:00.000Z";
export const RESPONSE_AT = "2026-06-12T12:00:00.000Z";
export const CONFIG = defaultConfig();

export function makeTake(kind: TakeKind, at: string, id = `take-${kind}`): Take {
  return {
    id,
    kind,
    link: `https://example.com/takes/${kind}`,
    filePath: null,
    note: `${kind} take`,
    createdAt: at,
  };
}

export function draftChallenge(): Challenge {
  return {
    id: "ch-1",
    ownerId: "owner-1",
    title: "Hot Wired",
    artist: "Brent Mason",
    state: "draft",
    target: {
      youtube: { videoId: "M2Ufi3C1cy8", startSec: 0, endSec: 270 },
      libraryPick: "hot-wired",
      freeText: null,
      tab: "e|---5---|\nB|---------|\nG|---------|\n",
      proofLine: "Full form, no stops, in time with the recording.",
    },
    passCriteria: "One continuous take. No restarts. Tempo holds.",
    deadline: DEADLINE,
    createdAt: T0,
    lockedAt: null,
    activatedAt: null,
    proofSubmittedAt: null,
    challengeWindowEndsAt: null,
    challengedAt: null,
    responseDeadline: null,
    votingEndsAt: null,
    resolvedAt: null,
    resolution: null,
    causeName: "Neighborhood Guitar Library",
    stakePoints: 100,
    sections: [
      {
        id: "sec-1",
        name: "Intro lick",
        startSec: 5,
        endSec: 18,
        sortOrder: 0,
        bpm: 72,
        cleanStreak: 0,
      },
    ],
    backers: [{ userId: "backer-1", pledgedPoints: 10, pledgedAt: T0 }],
    voterIds: ["voter-1"],
    eligibleVoterIds: [],
    doubts: [],
    baseline: makeTake("baseline", T0),
    proof: null,
    responseProof: null,
  };
}

export function atState(state: ChallengeState): Challenge {
  let challenge = draftChallenge();
  if (state === "draft") {
    return challenge;
  }
  challenge = applyEvent(challenge, { type: "lock", now: T0 }, CONFIG);
  if (state === "locked") {
    return challenge;
  }
  challenge = applyEvent(challenge, { type: "activate", now: T0 }, CONFIG);
  if (state === "active") {
    return challenge;
  }
  challenge = applyEvent(
    challenge,
    { type: "submit_proof", now: PROOF_AT, take: makeTake("proof", PROOF_AT) },
    CONFIG,
  );
  if (state === "proof_submitted") {
    return challenge;
  }
  challenge = applyEvent(
    challenge,
    {
      type: "raise_challenge",
      now: CHALLENGE_AT,
      backerId: "backer-1",
      text: "The solo drops two bars.",
      doubtId: "doubt-1",
    },
    CONFIG,
  );
  if (state === "challenged") {
    return challenge;
  }
  const responseAt = addMs(CHALLENGE_AT, RESPONSE_WINDOW_MS - 60_000);
  challenge = applyEvent(
    challenge,
    {
      type: "add_response",
      now: responseAt,
      take: makeTake("response", responseAt),
      eligibleVoterIds: ["backer-1", "voter-1"],
    },
    CONFIG,
  );
  if (state === "voting") {
    return challenge;
  }
  const resolution = state === "passed" ? "vote_pass" : "vote_fail";
  return applyEvent(
    challenge,
    { type: "resolve_vote", now: "2026-06-14T12:00:00.000Z", resolution },
    CONFIG,
  );
}

export function eventFor(type: ChallengeEvent["type"]): ChallengeEvent {
  const now = PROOF_AT;
  switch (type) {
    case "lock":
      return { type, now };
    case "activate":
      return { type, now };
    case "submit_proof":
      return { type, now, take: makeTake("proof", now, "take-illegal-proof") };
    case "raise_challenge":
      return {
        type,
        now,
        backerId: "backer-1",
        text: "The bridge rushes.",
        doubtId: "doubt-illegal",
      };
    case "add_response":
      return {
        type,
        now,
        take: makeTake("response", now, "take-illegal-response"),
        eligibleVoterIds: ["backer-1"],
      };
    case "deadline_passed":
    case "challenge_window_elapsed":
    case "response_window_elapsed":
      return { type, now };
    case "resolve_vote":
      return { type, now, resolution: "vote_pass" };
    default:
      return assertNever(type);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unknown event ${JSON.stringify(value)}`);
}
