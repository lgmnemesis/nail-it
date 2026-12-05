import { describe, expect, it } from "vitest";
import { applyEvent } from "@/domain/machine";
import type { Vote, VoteChoice } from "@/domain/types";
import {
  assertCanVote,
  buildVoteView,
  majorityOutcome,
  ownBallot,
  votingShouldClose,
} from "@/domain/votes";
import { atState, CONFIG, T0 } from "./fixtures";
import { expectDomain } from "./helpers";

const NAMES = {
  "backer-1": "Riley Brooks",
  "voter-1": "Jordan Hale",
};

function ballot(voterId: string, choice: VoteChoice, at = "2026-06-13T12:00:00.000Z"): Vote {
  return { challengeId: "ch-1", voterId, choice, createdAt: at };
}

describe("hidden votes and majority", () => {
  it("stays hidden until every eligible voter has voted", () => {
    const voting = atState("voting");
    const end = Date.parse(voting.votingEndsAt ?? "");
    const empty = buildVoteView({
      challenge: voting,
      ballots: [],
      names: NAMES,
      nowMs: end - 1,
      youId: "backer-1",
    });
    expect(empty.phase).toBe("hidden");
    expect(Object.keys(empty).sort()).toEqual([
      "closesAt",
      "eligibleCount",
      "phase",
      "votedCount",
      "youHaveVoted",
      "yourChoice",
    ]);

    const partial = buildVoteView({
      challenge: voting,
      ballots: [ballot("backer-1", "fail")],
      names: NAMES,
      nowMs: end - 1,
      youId: "backer-1",
    });
    expect(partial.phase).toBe("hidden");
    if (partial.phase !== "hidden") {
      return;
    }
    expect(partial.youHaveVoted).toBe(true);
    expect(partial.votedCount).toBe(1);
    expect(partial.yourChoice).toBe("fail");
    expect(votingShouldClose(voting, [ballot("backer-1", "fail")], end - 1)).toBe(false);

    const revealed = buildVoteView({
      challenge: voting,
      ballots: [ballot("backer-1", "pass"), ballot("voter-1", "pass")],
      names: NAMES,
      nowMs: end - 1,
      youId: "voter-1",
    });
    expect(revealed.phase).toBe("revealed");
    if (revealed.phase !== "revealed") {
      return;
    }
    expect(revealed.votes.map((vote) => vote.voterName)).toEqual(["Jordan Hale", "Riley Brooks"]);
    expect(revealed.outcome).toBe("pass");
    expect(revealed.passCount).toBe(2);
  });

  it("reveals with names when the window closes, even if someone abstained", () => {
    const voting = atState("voting");
    const end = Date.parse(voting.votingEndsAt ?? "");
    const hidden = buildVoteView({
      challenge: voting,
      ballots: [ballot("backer-1", "fail")],
      names: NAMES,
      nowMs: end - 1,
      youId: "voter-1",
    });
    expect(hidden.phase).toBe("hidden");

    const revealed = buildVoteView({
      challenge: voting,
      ballots: [ballot("backer-1", "fail")],
      names: NAMES,
      nowMs: end,
      youId: "voter-1",
    });
    expect(revealed.phase).toBe("revealed");
    if (revealed.phase !== "revealed") {
      return;
    }
    expect(revealed.votes).toEqual([
      { voterId: "backer-1", voterName: "Riley Brooks", choice: "fail" },
    ]);
    expect(revealed.outcome).toBe("fail");
    expect(revealed.failCount).toBe(1);
    expect(revealed.passCount).toBe(0);
  });

  it("uses a simple majority of ballots, and a tie does not pass", () => {
    expect(
      majorityOutcome([ballot("a", "pass"), ballot("b", "pass"), ballot("c", "fail")]),
    ).toMatchObject({
      outcome: "pass",
      resolution: "vote_pass",
      tie: false,
    });
    expect(
      majorityOutcome([ballot("a", "fail"), ballot("b", "fail"), ballot("c", "pass")]),
    ).toMatchObject({
      outcome: "fail",
      resolution: "vote_fail",
    });
    expect(majorityOutcome([ballot("a", "pass"), ballot("b", "fail")])).toMatchObject({
      outcome: "fail",
      resolution: "vote_tie",
      tie: true,
    });
    expect(majorityOutcome([])).toMatchObject({
      outcome: "fail",
      resolution: "vote_no_ballots",
      tie: true,
    });
  });

  it("refuses a vote when the challenge was never opened for voting", () => {
    expectDomain(() => assertCanVote(atState("active"), "backer-1", []), "illegal_transition");
    expectDomain(
      () => assertCanVote(atState("proof_submitted"), "backer-1", []),
      "illegal_transition",
    );
    expectDomain(() => assertCanVote(atState("challenged"), "backer-1", []), "illegal_transition");
    expectDomain(
      () =>
        applyEvent(
          atState("active"),
          { type: "resolve_vote", now: T0, resolution: "vote_pass" },
          CONFIG,
        ),
      "illegal_transition",
    );
  });

  it("allows one vote per eligible voter", () => {
    const voting = atState("voting");
    expect(() => assertCanVote(voting, "backer-1", [])).not.toThrow();
    expectDomain(
      () => assertCanVote(voting, "backer-1", [ballot("backer-1", "pass")]),
      "duplicate",
    );
    expectDomain(() => assertCanVote(voting, "owner-1", []), "forbidden");
    expectDomain(() => assertCanVote(voting, "stranger", []), "forbidden");
  });

  it("shows a voter their own sealed ballot and nobody else's", () => {
    const voting = atState("voting");
    const end = Date.parse(voting.votingEndsAt ?? "");
    const ballots = [ballot("backer-1", "fail")];

    const mine = buildVoteView({
      challenge: voting,
      ballots,
      names: NAMES,
      nowMs: end - 1,
      youId: "backer-1",
    });
    expect(mine).toMatchObject({ phase: "hidden", yourChoice: "fail", youHaveVoted: true });
    const { yourChoice: _mineChoice, ...mineRest } = mine as { yourChoice: unknown };
    expect(JSON.stringify(mineRest)).not.toMatch(/pass|fail/);

    const theirs = buildVoteView({
      challenge: voting,
      ballots,
      names: NAMES,
      nowMs: end - 1,
      youId: "voter-1",
    });
    expect(theirs).toMatchObject({ phase: "hidden", yourChoice: null, youHaveVoted: false });
    expect(JSON.stringify(theirs)).not.toMatch(/pass|fail|backer-1|Riley/);
    expect(theirs).not.toHaveProperty("passCount");
    expect(theirs).not.toHaveProperty("failCount");
    expect(theirs).not.toHaveProperty("votes");

    const guest = buildVoteView({
      challenge: voting,
      ballots,
      names: NAMES,
      nowMs: end - 1,
      youId: null,
    });
    expect(guest).toMatchObject({ phase: "hidden", yourChoice: null });

    expect(ownBallot(ballots, "backer-1")).toBe("fail");
    expect(ownBallot(ballots, "voter-1")).toBeNull();
    expect(ownBallot(ballots, null)).toBeNull();
  });

  it("counts the majority over ballots cast, not over eligible voters", () => {
    const voting = atState("voting");
    const end = Date.parse(voting.votingEndsAt ?? "");
    expect(voting.eligibleVoterIds).toHaveLength(2);
    const onePass = buildVoteView({
      challenge: voting,
      ballots: [ballot("voter-1", "pass")],
      names: NAMES,
      nowMs: end,
      youId: null,
    });
    expect(onePass).toMatchObject({ phase: "revealed", outcome: "pass", passCount: 1 });

    const noBallots = buildVoteView({
      challenge: voting,
      ballots: [],
      names: NAMES,
      nowMs: end,
      youId: null,
    });
    expect(noBallots).toMatchObject({
      phase: "revealed",
      outcome: "fail",
      resolution: "vote_no_ballots",
    });

    const tie = buildVoteView({
      challenge: voting,
      ballots: [ballot("voter-1", "pass"), ballot("backer-1", "fail")],
      names: NAMES,
      nowMs: end - 1,
      youId: null,
    });
    expect(tie).toMatchObject({ phase: "revealed", outcome: "fail", resolution: "vote_tie" });
  });
});
