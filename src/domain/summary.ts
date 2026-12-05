import { meanBrier } from "./brier";
import type { PracticeRun, Section } from "./types";

export interface SectionDayStat {
  sectionId: string;
  name: string;
  runs: number;
  cleanRuns: number;
  cleanPct: number;
  bpmStart: number;
  bpmEnd: number;
  bpmDelta: number;
  brier: number | null;
}

export interface DailySummary {
  date: string;
  runs: number;
  cleanRuns: number;
  cleanPct: number;
  brier: number | null;
  sections: SectionDayStat[];
}

export interface BrierTrendPoint {
  date: string;
  brier: number;
}

export function utcDate(isoTime: string): string {
  return isoTime.slice(0, 10);
}

/** Deterministic digest. No model calls. Days are UTC dates. */
export function buildDailySummaries(
  sections: readonly Section[],
  runs: readonly PracticeRun[],
): DailySummary[] {
  const names = new Map(sections.map((section) => [section.id, section.name]));
  const byDate = new Map<string, PracticeRun[]>();
  const ordered = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  for (const run of ordered) {
    const date = utcDate(run.createdAt);
    const bucket = byDate.get(date);
    if (bucket) {
      bucket.push(run);
    } else {
      byDate.set(date, [run]);
    }
  }

  return [...byDate.keys()].sort().map((date) => {
    const dayRuns = byDate.get(date) ?? [];
    return summarizeDay(date, dayRuns, names);
  });
}

export function brierTrend(summaries: readonly DailySummary[]): BrierTrendPoint[] {
  const points: BrierTrendPoint[] = [];
  for (const summary of summaries) {
    if (summary.brier !== null) {
      points.push({ date: summary.date, brier: summary.brier });
    }
  }
  return points;
}

function summarizeDay(
  date: string,
  dayRuns: readonly PracticeRun[],
  names: ReadonlyMap<string, string>,
): DailySummary {
  const sectionIds: string[] = [];
  for (const run of dayRuns) {
    if (!sectionIds.includes(run.sectionId)) {
      sectionIds.push(run.sectionId);
    }
  }

  const sectionStats = sectionIds.map((sectionId) => {
    const mine = dayRuns.filter((run) => run.sectionId === sectionId);
    const first = mine[0];
    const last = mine[mine.length - 1];
    if (!first || !last) {
      throw new Error("Section group was empty");
    }
    const cleanRuns = mine.filter((run) => run.outcome === "clean").length;
    return {
      sectionId,
      name: names.get(sectionId) ?? "Section",
      runs: mine.length,
      cleanRuns,
      cleanPct: percent(cleanRuns, mine.length),
      bpmStart: first.bpmBefore,
      bpmEnd: last.bpmAfter,
      bpmDelta: last.bpmAfter - first.bpmBefore,
      brier: meanBrier(mine.map((run) => run.brier)),
    };
  });

  const cleanRuns = dayRuns.filter((run) => run.outcome === "clean").length;
  return {
    date,
    runs: dayRuns.length,
    cleanRuns,
    cleanPct: percent(cleanRuns, dayRuns.length),
    brier: meanBrier(dayRuns.map((run) => run.brier)),
    sections: sectionStats,
  };
}

function percent(part: number, whole: number): number {
  if (whole === 0) {
    return 0;
  }
  return Math.round((part / whole) * 1000) / 10;
}
