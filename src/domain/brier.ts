import { CONFIDENT_FORECAST } from "./constants";
import type { Forecast, Outcome, PracticeRun, Section } from "./types";

export function isForecast(value: number): value is Forecast {
  return value === 0.5 || value === 0.7 || value === 0.9;
}

export function forecastFromStored(value: string): Forecast {
  if (value === "0.5" || value === "0.7" || value === "0.9") {
    return Number(value) as Forecast;
  }
  throw new Error(`Stored forecast is corrupt: ${value}`);
}

export function forecastToStored(forecast: Forecast): string {
  if (forecast === 0.5) {
    return "0.5";
  }
  if (forecast === 0.7) {
    return "0.7";
  }
  return "0.9";
}

/** (p - o)^2 with o = 1 on a clean run and 0 on a miss. */
export function brierScore(forecast: Forecast, outcome: Outcome): number {
  const observed = outcome === "clean" ? 1 : 0;
  const gap = forecast - observed;
  return gap * gap;
}

export function meanBrier(scores: readonly number[]): number | null {
  if (scores.length === 0) {
    return null;
  }
  let sum = 0;
  for (const score of scores) {
    sum += score;
  }
  return sum / scores.length;
}

/** Called 70% or 90% and missed. A 50% call is not "confident". */
export function isConfidentWrong(forecast: Forecast, outcome: Outcome): boolean {
  return forecast >= CONFIDENT_FORECAST && outcome === "miss";
}

export interface QueueEntry {
  sectionId: string;
  name: string;
  sortOrder: number;
  confidentMisses: number;
  brier: number | null;
  queuedFirst: boolean;
}

/**
 * Next session's practice order.
 * Sections with a confident miss come first:
 *   1. confident-miss count, descending
 *   2. section Brier, descending (a worse mean is sooner)
 *   3. sortOrder, ascending
 * Everything else keeps sortOrder.
 */
export function nextSessionQueue(
  sections: readonly Section[],
  runs: readonly PracticeRun[],
): QueueEntry[] {
  const ranked = sections.map((section) => {
    const mine = runs.filter((run) => run.sectionId === section.id);
    let confidentMisses = 0;
    const scores: number[] = [];
    for (const run of mine) {
      scores.push(run.brier);
      if (isConfidentWrong(run.forecast, run.outcome)) {
        confidentMisses += 1;
      }
    }
    return {
      section,
      confidentMisses,
      brier: meanBrier(scores),
    };
  });

  const first = ranked.filter((row) => row.confidentMisses > 0);
  const rest = ranked.filter((row) => row.confidentMisses === 0);
  first.sort((a, b) => compareQueued(a, b));
  rest.sort((a, b) => a.section.sortOrder - b.section.sortOrder);

  return [...first, ...rest].map((row) => ({
    sectionId: row.section.id,
    name: row.section.name,
    sortOrder: row.section.sortOrder,
    confidentMisses: row.confidentMisses,
    brier: row.brier,
    queuedFirst: row.confidentMisses > 0,
  }));
}

function compareQueued(
  a: { section: Section; confidentMisses: number; brier: number | null },
  b: { section: Section; confidentMisses: number; brier: number | null },
): number {
  if (b.confidentMisses !== a.confidentMisses) {
    return b.confidentMisses - a.confidentMisses;
  }
  const aBrier = a.brier ?? -1;
  const bBrier = b.brier ?? -1;
  if (bBrier !== aBrier) {
    return bBrier - aBrier;
  }
  return a.section.sortOrder - b.section.sortOrder;
}

export function sectionBrier(sectionId: string, runs: readonly PracticeRun[]): number | null {
  const scores = runs.filter((run) => run.sectionId === sectionId).map((run) => run.brier);
  return meanBrier(scores);
}

export function confidentMissCount(sectionId: string, runs: readonly PracticeRun[]): number {
  let count = 0;
  for (const run of runs) {
    if (run.sectionId === sectionId && isConfidentWrong(run.forecast, run.outcome)) {
      count += 1;
    }
  }
  return count;
}
