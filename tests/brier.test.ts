import { describe, expect, it } from "vitest";
import { brierScore, isConfidentWrong, meanBrier, nextSessionQueue } from "@/domain/brier";
import type { Forecast, Outcome, PracticeRun, Section } from "@/domain/types";

function section(id: string, name: string, sortOrder: number): Section {
  return {
    id,
    name,
    startSec: 0,
    endSec: 10,
    sortOrder,
    bpm: 72,
    cleanStreak: 0,
  };
}

function run(sectionId: string, forecast: Forecast, outcome: Outcome, at: string): PracticeRun {
  return {
    id: `${sectionId}-${at}`,
    challengeId: "ch",
    sectionId,
    userId: "owner",
    forecast,
    outcome,
    brier: brierScore(forecast, outcome),
    bpmBefore: 72,
    bpmAfter: 72,
    streakBefore: 0,
    streakAfter: 0,
    createdAt: at,
  };
}

describe("Brier scoring and the confident-wrong queue", () => {
  it("scores a run as (p - o)^2", () => {
    expect(brierScore(0.9, "clean")).toBeCloseTo(0.01, 10);
    expect(brierScore(0.9, "miss")).toBeCloseTo(0.81, 10);
    expect(brierScore(0.7, "clean")).toBeCloseTo(0.09, 10);
    expect(brierScore(0.7, "miss")).toBeCloseTo(0.49, 10);
    expect(brierScore(0.5, "clean")).toBeCloseTo(0.25, 10);
    expect(brierScore(0.5, "miss")).toBeCloseTo(0.25, 10);
  });

  it("averages a section with known numbers", () => {
    const scores = [
      brierScore(0.9, "clean"),
      brierScore(0.9, "miss"),
      brierScore(0.7, "clean"),
      brierScore(0.7, "miss"),
      brierScore(0.5, "clean"),
      brierScore(0.5, "miss"),
    ];
    const expected = (0.01 + 0.81 + 0.09 + 0.49 + 0.25 + 0.25) / 6;
    expect(meanBrier(scores)).toBeCloseTo(expected, 10);
    expect(meanBrier([])).toBeNull();
  });

  it("flags 70 and 90 misses, not a 50 call", () => {
    expect(isConfidentWrong(0.9, "miss")).toBe(true);
    expect(isConfidentWrong(0.7, "miss")).toBe(true);
    expect(isConfidentWrong(0.5, "miss")).toBe(false);
    expect(isConfidentWrong(0.9, "clean")).toBe(false);
    expect(isConfidentWrong(0.7, "clean")).toBe(false);
  });

  it("queues confident misses first, then Brier, then section order", () => {
    const sections = [
      section("a", "Intro", 0),
      section("b", "Solo B", 1),
      section("c", "Verse", 2),
      section("d", "Outro", 3),
      section("e", "Solo A", 4),
    ];
    const runs = [
      run("a", 0.7, "miss", "2026-06-01T00:00:00.000Z"),
      run("a", 0.7, "miss", "2026-06-01T00:01:00.000Z"),
      run("b", 0.9, "miss", "2026-06-01T00:02:00.000Z"),
      run("b", 0.9, "miss", "2026-06-01T00:03:00.000Z"),
      run("c", 0.9, "miss", "2026-06-01T00:04:00.000Z"),
      run("d", 0.5, "clean", "2026-06-01T00:05:00.000Z"),
      run("e", 0.7, "miss", "2026-06-01T00:06:00.000Z"),
      run("e", 0.7, "miss", "2026-06-01T00:07:00.000Z"),
    ];

    const queue = nextSessionQueue(sections, runs);
    expect(queue.map((item) => item.sectionId)).toEqual(["b", "a", "e", "c", "d"]);
    expect(queue.filter((item) => item.queuedFirst).map((item) => item.sectionId)).toEqual([
      "b",
      "a",
      "e",
      "c",
    ]);
    expect(queue[0]?.confidentMisses).toBe(2);
    expect(queue[0]?.brier).toBeCloseTo(0.81, 10);
    expect(queue[1]?.brier).toBeCloseTo(0.49, 10);
    expect(queue[4]?.queuedFirst).toBe(false);
  });
});
