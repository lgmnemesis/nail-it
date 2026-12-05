import { BPM_FLOOR, BPM_STEP, CLEAN_RUNS_TO_STEP } from "./constants";
import { DomainError } from "./errors";
import type { Outcome } from "./types";

export interface LadderState {
  bpm: number;
  cleanStreak: number;
}

/**
 * Clean-Run Ladder for one section.
 * Three clean runs in a row add BPM_STEP and reset the streak to 0.
 * A miss subtracts BPM_STEP, never below BPM_FLOOR, and resets the streak.
 * v1 has no BPM ceiling.
 */
export function applyLadder(state: LadderState, outcome: Outcome): LadderState {
  if (!Number.isInteger(state.bpm) || state.bpm < BPM_FLOOR) {
    throw new DomainError("invalid", "BPM must be a whole number at or above the floor");
  }
  if (!Number.isInteger(state.cleanStreak) || state.cleanStreak < 0) {
    throw new DomainError("invalid", "Clean streak must be a non-negative whole number");
  }
  if (state.cleanStreak >= CLEAN_RUNS_TO_STEP) {
    throw new DomainError("invalid", "Clean streak is stored below the step size");
  }

  if (outcome === "miss") {
    const dropped = state.bpm - BPM_STEP;
    return {
      bpm: dropped < BPM_FLOOR ? BPM_FLOOR : dropped,
      cleanStreak: 0,
    };
  }

  const nextStreak = state.cleanStreak + 1;
  if (nextStreak >= CLEAN_RUNS_TO_STEP) {
    return {
      bpm: state.bpm + BPM_STEP,
      cleanStreak: 0,
    };
  }

  return {
    bpm: state.bpm,
    cleanStreak: nextStreak,
  };
}
