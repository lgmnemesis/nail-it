export type ChallengeState =
  "draft" | "locked" | "active" | "proof_submitted" | "challenged" | "voting" | "passed" | "failed";

export type Resolution =
  | "uncontested_pass"
  | "deadline_miss"
  | "response_timeout"
  | "vote_pass"
  | "vote_fail"
  | "vote_tie"
  | "vote_no_ballots";

export type Outcome = "clean" | "miss";
export type VoteChoice = "pass" | "fail";
export type Forecast = 0.5 | 0.7 | 0.9;
export type TakeKind = "baseline" | "proof" | "response";

export interface YoutubeTarget {
  videoId: string;
  startSec: number;
  endSec: number;
}

export interface ChallengeTarget {
  youtube: YoutubeTarget | null;
  libraryPick: string | null;
  freeText: string | null;
  tab: string | null;
  proofLine: string;
}

export interface Section {
  id: string;
  name: string;
  startSec: number;
  endSec: number;
  sortOrder: number;
  bpm: number;
  cleanStreak: number;
}

export interface Take {
  id: string;
  kind: TakeKind;
  link: string | null;
  filePath: string | null;
  note: string;
  createdAt: string;
}

export interface BackerPledge {
  userId: string;
  pledgedPoints: number;
  pledgedAt: string;
}

export interface Doubt {
  id: string;
  backerId: string;
  text: string;
  createdAt: string;
}

export interface Challenge {
  id: string;
  ownerId: string;
  title: string;
  artist: string;
  state: ChallengeState;
  target: ChallengeTarget;
  passCriteria: string;
  deadline: string;
  createdAt: string;
  lockedAt: string | null;
  activatedAt: string | null;
  proofSubmittedAt: string | null;
  challengeWindowEndsAt: string | null;
  challengedAt: string | null;
  responseDeadline: string | null;
  votingEndsAt: string | null;
  resolvedAt: string | null;
  resolution: Resolution | null;
  causeName: string;
  stakePoints: number;
  sections: Section[];
  backers: BackerPledge[];
  /** Extra voters invited on top of the backers. */
  voterIds: string[];
  /** Frozen when voting opens. The only people who may cast a ballot. */
  eligibleVoterIds: string[];
  doubts: Doubt[];
  baseline: Take | null;
  proof: Take | null;
  responseProof: Take | null;
}

export interface PracticeRun {
  id: string;
  challengeId: string;
  sectionId: string;
  userId: string;
  forecast: Forecast;
  outcome: Outcome;
  brier: number;
  bpmBefore: number;
  bpmAfter: number;
  streakBefore: number;
  streakAfter: number;
  createdAt: string;
}

export interface Vote {
  challengeId: string;
  voterId: string;
  choice: VoteChoice;
  createdAt: string;
}

export interface Reaction {
  id: string;
  challengeId: string;
  userId: string;
  emoji: string | null;
  voiceNotePath: string | null;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
}

export interface UserPublic {
  id: string;
  name: string;
}

export interface LedgerEntry {
  id: string;
  txId: string;
  accountId: string;
  amount: number;
  memo: string;
  createdAt: string;
  challengeId: string | null;
}

export interface Session {
  token: string;
  userId: string;
  createdAt: string;
}
