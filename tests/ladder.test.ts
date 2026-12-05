import { describe, expect, it } from "vitest";
import { BPM_FLOOR, BPM_STEP, DEFAULT_BPM } from "@/domain/constants";
import { applyLadder } from "@/domain/ladder";
import { recordRun } from "@/domain/practice";
import { atState } from "./fixtures";

describe("Clean-Run Ladder", () => {
  it("adds 4 BPM on the third clean in a row and resets the streak", () => {
    let state = { bpm: DEFAULT_BPM, cleanStreak: 0 };
    state = applyLadder(state, "clean");
    expect(state).toEqual({ bpm: DEFAULT_BPM, cleanStreak: 1 });
    state = applyLadder(state, "clean");
    expect(state).toEqual({ bpm: DEFAULT_BPM, cleanStreak: 2 });
    state = applyLadder(state, "clean");
    expect(state).toEqual({ bpm: DEFAULT_BPM + BPM_STEP, cleanStreak: 0 });
  });

  it("does not step the tempo before the third clean", () => {
    const once = applyLadder({ bpm: 80, cleanStreak: 0 }, "clean");
    const twice = applyLadder(once, "clean");
    expect(twice.bpm).toBe(80);
    expect(twice.cleanStreak).toBe(2);
  });

  it("drops 4 BPM on a miss and resets the streak", () => {
    const built = applyLadder(applyLadder({ bpm: 80, cleanStreak: 0 }, "clean"), "clean");
    const missed = applyLadder(built, "miss");
    expect(missed).toEqual({ bpm: 76, cleanStreak: 0 });
    const again = applyLadder(missed, "clean");
    expect(again.cleanStreak).toBe(1);
    expect(again.bpm).toBe(76);
  });

  it("does not drop below the floor", () => {
    expect(applyLadder({ bpm: BPM_FLOOR, cleanStreak: 2 }, "miss")).toEqual({
      bpm: BPM_FLOOR,
      cleanStreak: 0,
    });
    expect(applyLadder({ bpm: 41, cleanStreak: 0 }, "miss").bpm).toBe(BPM_FLOOR);
    let state = { bpm: DEFAULT_BPM, cleanStreak: 0 };
    for (let i = 0; i < 30; i += 1) {
      state = applyLadder(state, "miss");
    }
    expect(state.bpm).toBe(BPM_FLOOR);
  });

  it("steps up from the floor after three cleans", () => {
    let state = { bpm: BPM_FLOOR, cleanStreak: 0 };
    state = applyLadder(state, "clean");
    state = applyLadder(state, "clean");
    state = applyLadder(state, "clean");
    expect(state).toEqual({ bpm: BPM_FLOOR + BPM_STEP, cleanStreak: 0 });
  });

  it("logs the ladder through a practice run", () => {
    let challenge = atState("active");
    for (let i = 0; i < 3; i += 1) {
      const recorded = recordRun(challenge, {
        runId: `run-${i}`,
        sectionId: "sec-1",
        userId: "owner-1",
        forecast: 0.7,
        outcome: "clean",
        now: `2026-06-02T12:0${i}:00.000Z`,
      });
      challenge = recorded.challenge;
    }
    expect(challenge.sections[0]?.bpm).toBe(DEFAULT_BPM + BPM_STEP);
    expect(challenge.sections[0]?.cleanStreak).toBe(0);
  });
});
