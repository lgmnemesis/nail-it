/** Injected wherever a deadline, the 48h window, or a vote window is checked. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now() {
    return new Date();
  },
};

/** Test and seed clock. Callers move time; nothing reads the wall clock. */
export class ManualClock implements Clock {
  private ms: number;

  constructor(ms: number) {
    this.ms = ms;
  }

  now(): Date {
    return new Date(this.ms);
  }

  setMs(ms: number): void {
    this.ms = ms;
  }

  advance(ms: number): void {
    this.ms += ms;
  }
}

export function iso(date: Date): string {
  return date.toISOString();
}

export function addMs(isoTime: string, ms: number): string {
  return new Date(Date.parse(isoTime) + ms).toISOString();
}

/** Windows are closed at the exact end instant. */
export function isAtOrAfter(nowIso: string, endIso: string): boolean {
  return Date.parse(nowIso) >= Date.parse(endIso);
}
