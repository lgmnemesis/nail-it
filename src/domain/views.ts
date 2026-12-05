import { burnAccount, causeAccount, escrowAccount } from "./accounts";
import { confidentMissCount, nextSessionQueue, sectionBrier, type QueueEntry } from "./brier";
import { CHARITY_ACCOUNT_ID } from "./constants";
import { librarySong } from "./library";
import { readWouldHave, type WouldHave } from "./ledger";
import {
  brierTrend,
  buildDailySummaries,
  type BrierTrendPoint,
  type DailySummary,
} from "./summary";
import { describeTarget } from "./target";
import type {
  Challenge,
  ChallengeState,
  Forecast,
  LedgerEntry,
  Outcome,
  PracticeRun,
  Reaction,
  Resolution,
  YoutubeTarget,
} from "./types";

export interface PracticeDashboard {
  challengeId: string;
  title: string;
  artist: string;
  proofLine: string;
  passCriteria: string;
  youtube: YoutubeTarget | null;
  sections: Array<{
    id: string;
    name: string;
    startSec: number;
    endSec: number;
    bpm: number;
    cleanStreak: number;
    brier: number | null;
    confidentMisses: number;
    sortOrder: number;
  }>;
  queue: QueueEntry[];
  recentRuns: Array<{
    id: string;
    sectionId: string;
    sectionName: string;
    forecast: Forecast;
    outcome: Outcome;
    brier: number;
    bpmAfter: number;
    createdAt: string;
  }>;
}

export interface BackerDashboard {
  challengeId: string;
  title: string;
  artist: string;
  ownerName: string;
  state: ChallengeState;
  resolution: Resolution | null;
  proofLine: string;
  passCriteria: string;
  causeName: string;
  charityName: string;
  deadline: string;
  msRemaining: number;
  stakePoints: number;
  totalPledged: number;
  yourPledge: number;
  canPledge: boolean;
  canReact: boolean;
  summaries: DailySummary[];
  brierTrend: BrierTrendPoint[];
  reactions: Array<{
    id: string;
    authorName: string;
    emoji: string | null;
    hasVoice: boolean;
    createdAt: string;
  }>;
  targetLabel: string;
}

export interface PublicTake {
  id: string;
  link: string | null;
  hasFile: boolean;
  note: string;
  createdAt: string;
}

export interface Overview {
  id: string;
  title: string;
  artist: string;
  state: ChallengeState;
  resolution: Resolution | null;
  ownerId: string;
  ownerName: string;
  viewerIsOwner: boolean;
  viewerIsBacker: boolean;
  viewerIsVoter: boolean;
  proofLine: string;
  passCriteria: string;
  causeName: string;
  stakePoints: number;
  totalPledged: number;
  deadline: string;
  msRemaining: number;
  yourPledge: number;
  backers: Array<{ userId: string; name: string; pledgedPoints: number }>;
  invitedVoters: Array<{ userId: string; name: string }>;
  doubts: Array<{
    id: string;
    backerId: string;
    backerName: string;
    text: string;
    createdAt: string;
  }>;
  baseline: PublicTake | null;
  proof: PublicTake | null;
  responseProof: PublicTake | null;
  responseDeadline: string | null;
  challengeWindowEndsAt: string | null;
  votingEndsAt: string | null;
  sections: Array<{
    id: string;
    name: string;
    startSec: number;
    endSec: number;
    bpm: number | null;
  }>;
  canEdit: boolean;
  canLock: boolean;
  canActivate: boolean;
  canInviteBacker: boolean;
  canInviteVoter: boolean;
  canSubmitProof: boolean;
  canRaise: boolean;
  canRespond: boolean;
  canVote: boolean;
  canPledge: boolean;
  targetLabel: string;
  tab: string | null;
  libraryTitle: string | null;
  freeText: string | null;
}

export interface ChallengeCard {
  id: string;
  title: string;
  artist: string;
  state: ChallengeState;
  resolution: Resolution | null;
  ownerName: string;
  deadline: string;
  msRemaining: number;
  role: "owner" | "backer" | "voter" | "guest";
}

export interface LedgerView {
  challengeId: string;
  title: string;
  causeName: string;
  charityName: string;
  state: ChallengeState;
  resolution: Resolution | null;
  entries: Array<{
    id: string;
    txId: string;
    accountId: string;
    label: string;
    amount: number;
    memo: string;
    createdAt: string;
  }>;
  escrowBalance: number;
  causeBalance: number;
  burnBalance: number;
  wouldHave: WouldHave[];
}

export function remainingMs(deadlineIso: string, nowMs: number): number {
  const delta = Date.parse(deadlineIso) - nowMs;
  if (!Number.isFinite(delta) || delta < 0) {
    return 0;
  }
  return delta;
}

export function toPracticeDashboard(
  challenge: Challenge,
  runs: readonly PracticeRun[],
): PracticeDashboard {
  const queue = nextSessionQueue(challenge.sections, runs);
  const names = new Map(challenge.sections.map((section) => [section.id, section.name]));
  const recent = [...runs]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 12)
    .map((run) => ({
      id: run.id,
      sectionId: run.sectionId,
      sectionName: names.get(run.sectionId) ?? "Section",
      forecast: run.forecast,
      outcome: run.outcome,
      brier: run.brier,
      bpmAfter: run.bpmAfter,
      createdAt: run.createdAt,
    }));

  return {
    challengeId: challenge.id,
    title: challenge.title,
    artist: challenge.artist,
    proofLine: challenge.target.proofLine,
    passCriteria: challenge.passCriteria,
    youtube: challenge.target.youtube,
    sections: [...challenge.sections]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((section) => ({
        id: section.id,
        name: section.name,
        startSec: section.startSec,
        endSec: section.endSec,
        bpm: section.bpm,
        cleanStreak: section.cleanStreak,
        brier: sectionBrier(section.id, runs),
        confidentMisses: confidentMissCount(section.id, runs),
        sortOrder: section.sortOrder,
      })),
    queue,
    recentRuns: recent,
  };
}

export function toBackerDashboard(input: {
  challenge: Challenge;
  runs: readonly PracticeRun[];
  reactions: readonly Reaction[];
  names: Readonly<Record<string, string>>;
  viewerId: string;
  charityName: string;
  nowMs: number;
}): BackerDashboard {
  const { challenge } = input;
  const summaries = buildDailySummaries(challenge.sections, input.runs);
  const pledge = challenge.backers.find((backer) => backer.userId === input.viewerId);
  const isBacker = Boolean(pledge);
  return {
    challengeId: challenge.id,
    title: challenge.title,
    artist: challenge.artist,
    ownerName: input.names[challenge.ownerId] ?? "Challenger",
    state: challenge.state,
    resolution: challenge.resolution,
    proofLine: challenge.target.proofLine,
    passCriteria: challenge.passCriteria,
    causeName: challenge.causeName,
    charityName: input.charityName,
    deadline: challenge.deadline,
    msRemaining: remainingMs(challenge.deadline, input.nowMs),
    stakePoints: challenge.stakePoints,
    totalPledged: totalPledged(challenge),
    yourPledge: pledge?.pledgedPoints ?? 0,
    canPledge: isBacker && (challenge.state === "locked" || challenge.state === "active"),
    canReact: isBacker && challenge.state !== "draft" && challenge.state !== "locked",
    summaries,
    brierTrend: brierTrend(summaries),
    reactions: input.reactions.map((reaction) => ({
      id: reaction.id,
      authorName: input.names[reaction.userId] ?? "Backer",
      emoji: reaction.emoji,
      hasVoice: Boolean(reaction.voiceNotePath),
      createdAt: reaction.createdAt,
    })),
    targetLabel: describeTarget(challenge.target),
  };
}

export function toOverview(input: {
  challenge: Challenge;
  names: Readonly<Record<string, string>>;
  viewerId: string;
  nowMs: number;
}): Overview {
  const { challenge } = input;
  const viewerIsOwner = challenge.ownerId === input.viewerId;
  const viewerIsBacker = challenge.backers.some((backer) => backer.userId === input.viewerId);
  const viewerIsVoter =
    challenge.voterIds.includes(input.viewerId) ||
    challenge.eligibleVoterIds.includes(input.viewerId);
  const yourPledge =
    challenge.backers.find((backer) => backer.userId === input.viewerId)?.pledgedPoints ?? 0;
  const alreadyDoubted = challenge.doubts.some((doubt) => doubt.backerId === input.viewerId);
  const song = challenge.target.libraryPick ? librarySong(challenge.target.libraryPick) : null;

  return {
    id: challenge.id,
    title: challenge.title,
    artist: challenge.artist,
    state: challenge.state,
    resolution: challenge.resolution,
    ownerId: challenge.ownerId,
    ownerName: input.names[challenge.ownerId] ?? "Challenger",
    viewerIsOwner,
    viewerIsBacker,
    viewerIsVoter,
    proofLine: challenge.target.proofLine,
    passCriteria: challenge.passCriteria,
    causeName: challenge.causeName,
    stakePoints: challenge.stakePoints,
    totalPledged: totalPledged(challenge),
    deadline: challenge.deadline,
    msRemaining: remainingMs(challenge.deadline, input.nowMs),
    yourPledge,
    backers: challenge.backers.map((backer) => ({
      userId: backer.userId,
      name: input.names[backer.userId] ?? "Backer",
      pledgedPoints: backer.pledgedPoints,
    })),
    invitedVoters: challenge.voterIds.map((userId) => ({
      userId,
      name: input.names[userId] ?? "Voter",
    })),
    doubts: challenge.doubts.map((doubt) => ({
      id: doubt.id,
      backerId: doubt.backerId,
      backerName: input.names[doubt.backerId] ?? "Backer",
      text: doubt.text,
      createdAt: doubt.createdAt,
    })),
    baseline: toPublicTake(challenge.baseline),
    proof: toPublicTake(challenge.proof),
    responseProof: toPublicTake(challenge.responseProof),
    responseDeadline: challenge.responseDeadline,
    challengeWindowEndsAt: challenge.challengeWindowEndsAt,
    votingEndsAt: challenge.votingEndsAt,
    sections: [...challenge.sections]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((section) => ({
        id: section.id,
        name: section.name,
        startSec: section.startSec,
        endSec: section.endSec,
        bpm: viewerIsOwner ? section.bpm : null,
      })),
    canEdit: viewerIsOwner && challenge.state === "draft",
    canLock: viewerIsOwner && challenge.state === "draft",
    canActivate: viewerIsOwner && challenge.state === "locked",
    canInviteBacker:
      viewerIsOwner &&
      (challenge.state === "draft" || challenge.state === "locked" || challenge.state === "active"),
    canInviteVoter:
      viewerIsOwner &&
      challenge.state !== "voting" &&
      challenge.state !== "passed" &&
      challenge.state !== "failed",
    canSubmitProof: viewerIsOwner && challenge.state === "active",
    canRaise:
      viewerIsBacker &&
      !alreadyDoubted &&
      (challenge.state === "proof_submitted" || challenge.state === "challenged"),
    canRespond: viewerIsOwner && challenge.state === "challenged",
    canVote: challenge.state === "voting" && challenge.eligibleVoterIds.includes(input.viewerId),
    canPledge: viewerIsBacker && (challenge.state === "locked" || challenge.state === "active"),
    targetLabel: describeTarget(challenge.target),
    tab: challenge.target.tab,
    libraryTitle: song ? `${song.title} — ${song.artist}` : null,
    freeText: challenge.target.freeText,
  };
}

export function toChallengeCard(
  challenge: Challenge,
  names: Readonly<Record<string, string>>,
  viewerId: string | null,
  nowMs: number,
): ChallengeCard {
  let role: ChallengeCard["role"] = "guest";
  if (viewerId && viewerId === challenge.ownerId) {
    role = "owner";
  } else if (viewerId && challenge.backers.some((backer) => backer.userId === viewerId)) {
    role = "backer";
  } else if (
    viewerId &&
    (challenge.voterIds.includes(viewerId) || challenge.eligibleVoterIds.includes(viewerId))
  ) {
    role = "voter";
  }
  return {
    id: challenge.id,
    title: challenge.title,
    artist: challenge.artist,
    state: challenge.state,
    resolution: challenge.resolution,
    ownerName: names[challenge.ownerId] ?? "Challenger",
    deadline: challenge.deadline,
    msRemaining: remainingMs(challenge.deadline, nowMs),
    role,
  };
}

export function toLedgerView(input: {
  challenge: Challenge;
  entries: readonly LedgerEntry[];
  names: Readonly<Record<string, string>>;
  charityName: string;
  balances: { escrow: number; cause: number; burn: number };
}): LedgerView {
  const { challenge } = input;
  return {
    challengeId: challenge.id,
    title: challenge.title,
    causeName: challenge.causeName,
    charityName: input.charityName,
    state: challenge.state,
    resolution: challenge.resolution,
    entries: input.entries.map((entry) => ({
      id: entry.id,
      txId: entry.txId,
      accountId: entry.accountId,
      label: labelAccount(entry.accountId, challenge, input.names, input.charityName),
      amount: entry.amount,
      memo: entry.memo,
      createdAt: entry.createdAt,
    })),
    escrowBalance: input.balances.escrow,
    causeBalance: input.balances.cause,
    burnBalance: input.balances.burn,
    wouldHave: readWouldHave(input.entries),
  };
}

export function labelAccount(
  accountId: string,
  challenge: Challenge,
  names: Readonly<Record<string, string>>,
  charityName: string,
): string {
  if (accountId.startsWith("wallet:")) {
    const userId = accountId.slice("wallet:".length);
    return `Wallet · ${names[userId] ?? userId}`;
  }
  if (accountId === escrowAccount(challenge.id)) {
    return "Challenge escrow";
  }
  if (accountId === causeAccount(challenge.id)) {
    return `Cause · ${challenge.causeName}`;
  }
  if (accountId === burnAccount(challenge.id)) {
    return "Burned points";
  }
  if (accountId === CHARITY_ACCOUNT_ID) {
    return charityName;
  }
  return accountId;
}

function toPublicTake(take: Challenge["baseline"]): PublicTake | null {
  if (!take) {
    return null;
  }
  return {
    id: take.id,
    link: take.link,
    hasFile: Boolean(take.filePath),
    note: take.note,
    createdAt: take.createdAt,
  };
}

function totalPledged(challenge: Challenge): number {
  let sum = 0;
  for (const backer of challenge.backers) {
    sum += backer.pledgedPoints;
  }
  return sum;
}

export function isParticipant(challenge: Challenge, userId: string): boolean {
  if (challenge.ownerId === userId) {
    return true;
  }
  if (challenge.backers.some((backer) => backer.userId === userId)) {
    return true;
  }
  if (challenge.voterIds.includes(userId)) {
    return true;
  }
  return challenge.eligibleVoterIds.includes(userId);
}
