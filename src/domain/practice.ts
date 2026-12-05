import { brierScore, isForecast } from "./brier";
import { DomainError } from "./errors";
import { applyLadder } from "./ladder";
import type { Challenge, Outcome, PracticeRun } from "./types";

export function recordRun(
  challenge: Challenge,
  input: {
    runId: string;
    sectionId: string;
    userId: string;
    forecast: number;
    outcome: Outcome;
    now: string;
  },
): { challenge: Challenge; run: PracticeRun } {
  if (challenge.state !== "active") {
    throw new DomainError(
      "illegal_transition",
      "Practice logs are open only while the challenge is active",
    );
  }
  if (input.userId !== challenge.ownerId) {
    throw new DomainError("forbidden", "Only the challenger logs practice");
  }
  if (!isForecast(input.forecast)) {
    throw new DomainError("invalid", "Call your shot at 50, 70, or 90 percent");
  }
  const section = challenge.sections.find((item) => item.id === input.sectionId);
  if (!section) {
    throw new DomainError("not_found", "Section not found");
  }

  const next = applyLadder({ bpm: section.bpm, cleanStreak: section.cleanStreak }, input.outcome);
  const run: PracticeRun = {
    id: input.runId,
    challengeId: challenge.id,
    sectionId: section.id,
    userId: input.userId,
    forecast: input.forecast,
    outcome: input.outcome,
    brier: brierScore(input.forecast, input.outcome),
    bpmBefore: section.bpm,
    bpmAfter: next.bpm,
    streakBefore: section.cleanStreak,
    streakAfter: next.cleanStreak,
    createdAt: input.now,
  };
  const sections = challenge.sections.map((item) => {
    if (item.id !== section.id) {
      return item;
    }
    return { ...item, bpm: next.bpm, cleanStreak: next.cleanStreak };
  });
  return { challenge: { ...challenge, sections }, run };
}
