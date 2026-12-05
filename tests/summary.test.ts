import { describe, expect, it } from "vitest";
import { brierScore } from "@/domain/brier";
import { buildDailySummaries } from "@/domain/summary";
import type { PracticeRun, Section } from "@/domain/types";
import { atState } from "./fixtures";
import { toBackerDashboard } from "@/domain/views";

const section: Section = {
  id: "sec-1",
  name: "Intro lick",
  startSec: 0,
  endSec: 10,
  sortOrder: 0,
  bpm: 72,
  cleanStreak: 0,
};

function run(
  partial: Pick<PracticeRun, "outcome" | "createdAt" | "bpmBefore" | "bpmAfter" | "forecast"> & {
    id: string;
  },
): PracticeRun {
  return {
    id: partial.id,
    challengeId: "ch-1",
    sectionId: "sec-1",
    userId: "owner-1",
    forecast: partial.forecast,
    outcome: partial.outcome,
    brier: brierScore(partial.forecast, partial.outcome),
    bpmBefore: partial.bpmBefore,
    bpmAfter: partial.bpmAfter,
    streakBefore: 0,
    streakAfter: 0,
    createdAt: partial.createdAt,
  };
}

describe("daily summary", () => {
  it("aggregates runs by UTC day without listing forecasts", () => {
    const runs = [
      run({
        id: "1",
        forecast: 0.9,
        outcome: "clean",
        bpmBefore: 72,
        bpmAfter: 72,
        createdAt: "2026-06-02T10:00:00.000Z",
      }),
      run({
        id: "2",
        forecast: 0.7,
        outcome: "miss",
        bpmBefore: 72,
        bpmAfter: 68,
        createdAt: "2026-06-02T11:00:00.000Z",
      }),
      run({
        id: "3",
        forecast: 0.5,
        outcome: "clean",
        bpmBefore: 68,
        bpmAfter: 68,
        createdAt: "2026-06-03T10:00:00.000Z",
      }),
    ];
    const summaries = buildDailySummaries([section], runs);
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      date: "2026-06-02",
      runs: 2,
      cleanRuns: 1,
      cleanPct: 50,
    });
    expect(summaries[0]?.sections[0]).toMatchObject({
      bpmStart: 72,
      bpmEnd: 68,
      bpmDelta: -4,
    });
    expect(summaries[1]?.date).toBe("2026-06-03");
    expect(buildDailySummaries([section], runs)).toEqual(summaries);

    const view = toBackerDashboard({
      challenge: atState("active"),
      runs,
      reactions: [],
      names: { "owner-1": "Casey Cole" },
      viewerId: "backer-1",
      charityName: "Neutral Charity (placeholder)",
      nowMs: Date.parse("2026-06-04T00:00:00.000Z"),
    });
    expect(view.summaries).toHaveLength(2);
    expect(JSON.stringify(view)).not.toContain("forecast");
    expect(view).not.toHaveProperty("recentRuns");
    expect(view.brierTrend).toHaveLength(2);
  });
});
