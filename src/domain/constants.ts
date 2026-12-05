export const BPM_FLOOR = 40;
export const BPM_STEP = 4;
export const CLEAN_RUNS_TO_STEP = 3;

/** Starting click for a new section. The spec leaves the initial BPM open. */
export const DEFAULT_BPM = 72;

/** 70% and 90% count as confident. 50% does not. */
export const CONFIDENT_FORECAST = 0.7;

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Backers have 48 hours after proof is in to raise a doubt (lgmnemesis's call). */
export const CHALLENGE_WINDOW_MS = 48 * HOUR_MS;

/** The spec fixes the challenger's answer window at 48 hours. */
export const RESPONSE_WINDOW_MS = 48 * HOUR_MS;

/** Ballots close when everyone has voted, or after this long. */
export const VOTE_WINDOW_MS = 48 * HOUR_MS;

export const DEFAULT_DEADLINE_MS = 14 * DAY_MS;

export const DEFAULT_CHARITY_NAME = "Neutral Charity (placeholder)";
export const CHARITY_ACCOUNT_ID = "charity:neutral";
export const MINT_ACCOUNT_ID = "mint:system";

export const OPENING_BALANCE = 1000;
export const MAX_POINTS = 1_000_000;
export const MAX_DOUBT_LENGTH = 500;
export const MAX_NOTE_LENGTH = 500;
export const MAX_TITLE_LENGTH = 120;
export const MAX_NAME_LENGTH = 40;

export const REACTION_EMOJIS = ["🎸", "🔥", "👏", "💪", "😬", "🎯", "✨"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export function isReactionEmoji(value: string): value is ReactionEmoji {
  return (REACTION_EMOJIS as readonly string[]).includes(value);
}

export interface WindowConfig {
  challengeWindowMs: number;
  responseWindowMs: number;
  voteWindowMs: number;
}

export interface AppConfig extends WindowConfig {
  charityName: string;
  openingBalance: number;
  defaultDeadlineMs: number;
}

export function defaultConfig(overrides?: Partial<AppConfig>): AppConfig {
  return {
    charityName: overrides?.charityName ?? DEFAULT_CHARITY_NAME,
    openingBalance: overrides?.openingBalance ?? OPENING_BALANCE,
    challengeWindowMs: overrides?.challengeWindowMs ?? CHALLENGE_WINDOW_MS,
    responseWindowMs: overrides?.responseWindowMs ?? RESPONSE_WINDOW_MS,
    voteWindowMs: overrides?.voteWindowMs ?? VOTE_WINDOW_MS,
    defaultDeadlineMs: overrides?.defaultDeadlineMs ?? DEFAULT_DEADLINE_MS,
  };
}
