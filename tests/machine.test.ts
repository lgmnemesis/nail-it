import { describe, expect, it } from "vitest";
import { addMs } from "@/domain/clock";
import { applyDraftPatch, applyEvent, expireIfDue, type ChallengeEvent } from "@/domain/machine";
import type { ChallengeState } from "@/domain/types";
import {
  atState,
  CHALLENGE_AT,
  CONFIG,
  DEADLINE,
  draftChallenge,
  eventFor,
  makeTake,
  PROOF_AT,
  T0,
} from "./fixtures";
import { expectDomain } from "./helpers";

const STATES: ChallengeState[] = [
  "draft",
  "locked",
  "active",
  "proof_submitted",
  "challenged",
  "voting",
  "passed",
  "failed",
];

const EVENT_TYPES: ChallengeEvent["type"][] = [
  "lock",
  "activate",
  "submit_proof",
  "raise_challenge",
  "add_response",
  "deadline_passed",
  "challenge_window_elapsed",
  "response_window_elapsed",
  "resolve_vote",
];

const LEGAL: Record<ChallengeEvent["type"], ChallengeState[]> = {
  lock: ["draft"],
  activate: ["locked"],
  submit_proof: ["active"],
  raise_challenge: ["proof_submitted", "challenged"],
  add_response: ["challenged"],
  deadline_passed: ["active"],
  challenge_window_elapsed: ["proof_submitted"],
  response_window_elapsed: ["challenged"],
  resolve_vote: ["voting"],
};

describe("challenge state machine", () => {
  it("walks the legal path from draft to a vote", () => {
    const voting = atState("voting");
    expect(voting.state).toBe("voting");
    expect(voting.eligibleVoterIds).toEqual(["backer-1", "voter-1"]);
    expect(voting.proof?.kind).toBe("proof");
    expect(voting.responseProof?.kind).toBe("response");
    const passed = applyEvent(
      voting,
      { type: "resolve_vote", now: "2026-06-14T12:00:00.000Z", resolution: "vote_pass" },
      CONFIG,
    );
    expect(passed.state).toBe("passed");
    expect(passed.resolution).toBe("vote_pass");
  });

  it("rejects every illegal transition", () => {
    for (const state of STATES) {
      for (const type of EVENT_TYPES) {
        if (LEGAL[type].includes(state)) {
          continue;
        }
        const challenge = atState(state);
        expectDomain(() => applyEvent(challenge, eventFor(type), CONFIG), "illegal_transition");
      }
    }
  });

  it("fails when the deadline passes with no proof", () => {
    const active = atState("active");
    expect(expireIfDue(active, addMs(DEADLINE, -1), CONFIG).state).toBe("active");
    const failed = expireIfDue(active, DEADLINE, CONFIG);
    expect(failed.state).toBe("failed");
    expect(failed.resolution).toBe("deadline_miss");
  });

  it("passes when the challenge window closes with no doubt", () => {
    const submitted = atState("proof_submitted");
    const end = submitted.challengeWindowEndsAt;
    expect(end).toBeTruthy();
    if (!end) {
      return;
    }
    expect(CONFIG.challengeWindowMs).toBe(48 * 60 * 60 * 1000);
    expect(Date.parse(end) - Date.parse(submitted.proof?.createdAt ?? "")).toBe(
      48 * 60 * 60 * 1000,
    );
    expect(expireIfDue(submitted, addMs(end, -1), CONFIG).state).toBe("proof_submitted");
    const passed = expireIfDue(submitted, end, CONFIG);
    expect(passed.state).toBe("passed");
    expect(passed.resolution).toBe("uncontested_pass");
  });

  it("fails when 48 hours pass with no answer", () => {
    const challenged = atState("challenged");
    const end = challenged.responseDeadline;
    expect(end).toBeTruthy();
    if (!end) {
      return;
    }
    const stillOpen = expireIfDue(challenged, addMs(end, -1), CONFIG);
    expect(stillOpen.state).toBe("challenged");
    const failed = expireIfDue(challenged, end, CONFIG);
    expect(failed.state).toBe("failed");
    expect(failed.resolution).toBe("response_timeout");
  });

  it("opens voting when proof is added inside the 48 hour window", () => {
    const challenged = atState("challenged");
    const end = challenged.responseDeadline ?? CHALLENGE_AT;
    const voting = applyEvent(
      challenged,
      {
        type: "add_response",
        now: addMs(end, -1),
        take: makeTake("response", addMs(end, -1), "take-in-time"),
        eligibleVoterIds: ["backer-1", "voter-1"],
      },
      CONFIG,
    );
    expect(voting.state).toBe("voting");
    expect(voting.votingEndsAt).toBeTruthy();
  });

  it("rejects an empty doubt and a second doubt from the same backer", () => {
    const submitted = atState("proof_submitted");
    expectDomain(
      () =>
        applyEvent(
          submitted,
          {
            type: "raise_challenge",
            now: CHALLENGE_AT,
            backerId: "backer-1",
            text: "   ",
            doubtId: "doubt-empty",
          },
          CONFIG,
        ),
      "invalid",
    );
    const once = applyEvent(
      submitted,
      {
        type: "raise_challenge",
        now: CHALLENGE_AT,
        backerId: "backer-1",
        text: "The tempo rushes.",
        doubtId: "doubt-1",
      },
      CONFIG,
    );
    expectDomain(
      () =>
        applyEvent(
          once,
          {
            type: "raise_challenge",
            now: addMs(CHALLENGE_AT, 1000),
            backerId: "backer-1",
            text: "Still rushing.",
            doubtId: "doubt-2",
          },
          CONFIG,
        ),
      "duplicate",
    );
  });

  it("lets a second backer name a doubt without resetting the 48 hour clock", () => {
    const challenged = atState("challenged");
    const withSecond = {
      ...challenged,
      backers: [...challenged.backers, { userId: "backer-2", pledgedPoints: 0, pledgedAt: T0 }],
    };
    const next = applyEvent(
      withSecond,
      {
        type: "raise_challenge",
        now: addMs(CHALLENGE_AT, 1000),
        backerId: "backer-2",
        text: "The outro is early.",
        doubtId: "doubt-2",
      },
      CONFIG,
    );
    expect(next.state).toBe("challenged");
    expect(next.responseDeadline).toBe(challenged.responseDeadline);
    expect(next.doubts).toHaveLength(2);
  });

  it("locks the proof line, target, and pass criteria", () => {
    const draft = draftChallenge();
    draft.target = { ...draft.target, proofLine: "  Nail the form.  " };
    draft.passCriteria = "  No restarts.  ";
    const locked = applyEvent(draft, { type: "lock", now: T0 }, CONFIG);
    expect(locked.target.proofLine).toBe("Nail the form.");
    expect(locked.passCriteria).toBe("No restarts.");
    expectDomain(() => applyDraftPatch(locked, { proofLine: "easier" }), "immutable");
    expectDomain(() => applyDraftPatch(locked, { passCriteria: "easier" }), "immutable");
    expectDomain(
      () =>
        applyDraftPatch(locked, {
          youtube: { videoId: "ABCDEFGHIJK", startSec: 0, endSec: 3 },
        }),
      "immutable",
    );
    expect(locked.target.proofLine).toBe("Nail the form.");
  });

  it("refuses to lock without a proof line, criteria, or baseline", () => {
    const noLine = draftChallenge();
    noLine.target = { ...noLine.target, proofLine: "  " };
    expectDomain(() => applyEvent(noLine, { type: "lock", now: T0 }, CONFIG), "invalid");

    const noCriteria = draftChallenge();
    noCriteria.passCriteria = " ";
    expectDomain(() => applyEvent(noCriteria, { type: "lock", now: T0 }, CONFIG), "invalid");

    const noBaseline = draftChallenge();
    noBaseline.baseline = null;
    expectDomain(() => applyEvent(noBaseline, { type: "lock", now: T0 }, CONFIG), "invalid");
  });

  it("rejects a challenge from someone who is not a backer", () => {
    const submitted = atState("proof_submitted");
    expectDomain(
      () =>
        applyEvent(
          submitted,
          {
            type: "raise_challenge",
            now: CHALLENGE_AT,
            backerId: "voter-1",
            text: "I doubt it.",
            doubtId: "doubt-x",
          },
          CONFIG,
        ),
      "forbidden",
    );
  });

  it("refuses proof submitted at the deadline itself", () => {
    const active = atState("active");
    expectDomain(
      () =>
        applyEvent(
          active,
          { type: "submit_proof", now: active.deadline, take: makeTake("proof", active.deadline) },
          CONFIG,
        ),
      "window_closed",
    );
    const submitted = applyEvent(
      active,
      {
        type: "submit_proof",
        now: addMs(active.deadline, -1),
        take: makeTake("proof", addMs(active.deadline, -1), "take-just-in"),
      },
      CONFIG,
    );
    expect(submitted.state).toBe("proof_submitted");
    expect(Date.parse(submitted.proofSubmittedAt ?? "")).toBeLessThan(Date.parse(active.deadline));
  });
});
