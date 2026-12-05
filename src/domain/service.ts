import { burnAccount, causeAccount, escrowAccount, walletAccount } from "./accounts";
import { addMs, iso, type Clock } from "./clock";
import { DEFAULT_BPM, isReactionEmoji, MAX_NAME_LENGTH, type AppConfig } from "./constants";
import { DomainError } from "./errors";
import { assertPoints, buildMint, buildSettlement, buildWalletDebit } from "./ledger";
import {
  addSectionToDraft,
  applyDraftPatch,
  applyEvent,
  expireIfDue,
  freezeEligibleVoters,
  inviteBackerOn,
  inviteVoterOn,
  removeSectionFromDraft,
  setBaselineTake,
  validateSection,
  type DraftPatch,
} from "./machine";
import type {
  ChallengeRepository,
  Ledger,
  PracticeLogRepository,
  ReactionRepository,
  SessionRepository,
  UnitOfWork,
  UserRepository,
  VoteRepository,
} from "./ports";
import { recordRun } from "./practice";
import { cleanTake, normalizeTarget } from "./target";
import { requireChunk } from "./text";
import type {
  Challenge,
  Forecast,
  Outcome,
  Section,
  User,
  UserPublic,
  Vote,
  VoteChoice,
  YoutubeTarget,
} from "./types";
import {
  assertCanVote,
  buildVoteView,
  majorityOutcome,
  ownBallot,
  votingShouldClose,
  type VoteView,
} from "./votes";
import {
  isParticipant,
  toBackerDashboard,
  toChallengeCard,
  toLedgerView,
  toOverview,
  toPracticeDashboard,
  type BackerDashboard,
  type ChallengeCard,
  type LedgerView,
  type Overview,
  type PracticeDashboard,
} from "./views";

export interface CreateChallengeInput {
  id?: string;
  ownerId: string;
  title: string;
  artist: string;
  causeName: string;
  stakePoints: number;
  passCriteria?: string;
  proofLine?: string;
  deadline?: string;
  youtube?: YoutubeTarget | null;
  libraryPick?: string | null;
  freeText?: string | null;
  tab?: string | null;
}

export interface TakeInput {
  link?: string | null;
  filePath?: string | null;
  note?: string | null;
}

export interface ServiceDeps {
  users: UserRepository;
  sessions: SessionRepository;
  challenges: ChallengeRepository;
  practice: PracticeLogRepository;
  votes: VoteRepository;
  reactions: ReactionRepository;
  ledger: Ledger;
  clock: Clock;
  config: AppConfig;
  ids: () => string;
  uow: UnitOfWork;
}

export function createService(deps: ServiceDeps) {
  const {
    users,
    sessions,
    challenges,
    practice,
    votes,
    reactions,
    ledger,
    clock,
    config,
    ids,
    uow,
  } = deps;

  function nowIso(): string {
    return iso(clock.now());
  }

  async function nameMap(): Promise<Record<string, string>> {
    const map: Record<string, string> = {};
    for (const user of await users.list()) {
      map[user.id] = user.name;
    }
    return map;
  }

  async function requireUser(id: string): Promise<User> {
    const user = await users.getById(id);
    if (!user) {
      throw new DomainError("not_found", "User not found");
    }
    return user;
  }

  async function load(id: string): Promise<Challenge> {
    const found = await challenges.get(id);
    if (!found) {
      throw new DomainError("not_found", "Challenge not found");
    }
    return reconcile(found);
  }

  async function reconcile(challenge: Challenge): Promise<Challenge> {
    if (challenge.state === "passed" || challenge.state === "failed") {
      return challenge;
    }
    const now = nowIso();
    const expired = expireIfDue(challenge, now, config);
    if (expired.state === "passed" || expired.state === "failed") {
      return persistResolution(expired);
    }
    if (expired.state === "voting") {
      const ballots = await votes.list(expired.id);
      if (votingShouldClose(expired, ballots, Date.parse(now))) {
        const result = majorityOutcome(ballots);
        const resolved = applyEvent(
          expired,
          { type: "resolve_vote", now, resolution: result.resolution },
          config,
        );
        return persistResolution(resolved);
      }
    }
    return challenge;
  }

  async function persistResolution(challenge: Challenge): Promise<Challenge> {
    if (challenge.state !== "passed" && challenge.state !== "failed") {
      throw new DomainError("illegal_transition", "Only a finished challenge settles");
    }
    const outcome = challenge.state === "passed" ? "pass" : "fail";
    return uow.transaction(async () => {
      const locked = await challenges.lock(challenge.id);
      if (!locked) {
        throw new DomainError("not_found", "Challenge not found");
      }
      if (locked.state === "passed" || locked.state === "failed") {
        return locked;
      }
      const amount = await ledger.balance(escrowAccount(challenge.id));
      const entries = buildSettlement({
        challengeId: challenge.id,
        outcome,
        amount,
        causeName: challenge.causeName,
        charityName: config.charityName,
        protectedAccountIds: await protectedAccounts(challenge),
        now: challenge.resolvedAt ?? nowIso(),
        newId: ids,
      });
      if (entries.length > 0) {
        await ledger.append(entries);
      }
      await challenges.save(challenge);
      return challenge;
    });
  }

  async function protectedAccounts(challenge: Challenge): Promise<string[]> {
    const accountIds = new Set<string>();
    accountIds.add(walletAccount(challenge.ownerId));
    for (const backer of challenge.backers) {
      accountIds.add(walletAccount(backer.userId));
    }
    for (const voterId of challenge.voterIds) {
      accountIds.add(walletAccount(voterId));
    }
    for (const voterId of challenge.eligibleVoterIds) {
      accountIds.add(walletAccount(voterId));
    }
    for (const vote of await votes.list(challenge.id)) {
      accountIds.add(walletAccount(vote.voterId));
    }
    return [...accountIds];
  }

  function assertOwner(challenge: Challenge, actorId: string): void {
    if (challenge.ownerId !== actorId) {
      throw new DomainError("forbidden", "Only the challenger can do that");
    }
  }

  function assertParticipant(challenge: Challenge, actorId: string): void {
    if (!isParticipant(challenge, actorId)) {
      throw new DomainError("forbidden", "This challenge is invite-only");
    }
  }

  async function save(challenge: Challenge): Promise<Challenge> {
    await challenges.save(challenge);
    return challenge;
  }

  return {
    async createUser(input: {
      id?: string;
      name: string;
      passwordHash: string;
      passwordSalt: string;
    }): Promise<UserPublic> {
      const name = input.name.trim();
      if (name.length < 2 || name.length > MAX_NAME_LENGTH) {
        throw new DomainError("invalid", "Name must be 2 to 40 characters");
      }
      if (!/^[\p{L}\p{N} .'-]+$/u.test(name)) {
        throw new DomainError("invalid", "Use letters, numbers, spaces, or hyphens");
      }
      if (!input.passwordHash || !input.passwordSalt) {
        throw new DomainError("invalid", "Password hash is required");
      }
      if (await users.getByName(name)) {
        throw new DomainError("duplicate", "That name is already taken");
      }
      const now = nowIso();
      const user: User = {
        id: input.id ?? ids(),
        name,
        passwordHash: input.passwordHash,
        passwordSalt: input.passwordSalt,
        createdAt: now,
      };
      const minted = buildMint({
        userId: user.id,
        amount: config.openingBalance,
        now,
        newId: ids,
      });
      await uow.transaction(async () => {
        await users.insert(user);
        await ledger.append(minted);
      });
      return { id: user.id, name: user.name };
    },

    async listUsers(): Promise<UserPublic[]> {
      const rows = await users.list();
      return rows.map((user) => ({ id: user.id, name: user.name }));
    },

    async getUser(id: string): Promise<UserPublic | null> {
      const user = await users.getById(id);
      if (!user) {
        return null;
      }
      return { id: user.id, name: user.name };
    },

    /** Server login only. Do not send this record to the browser. */
    async userRecordByName(name: string): Promise<User | null> {
      return users.getByName(name.trim());
    },

    async createSession(userId: string): Promise<string> {
      await requireUser(userId);
      const token = ids();
      await sessions.insert({ token, userId, createdAt: nowIso() });
      return token;
    },

    async deleteSession(token: string): Promise<void> {
      await sessions.delete(token);
    },

    async userForSession(token: string): Promise<UserPublic | null> {
      const session = await sessions.get(token);
      if (!session) {
        return null;
      }
      const user = await users.getById(session.userId);
      if (!user) {
        return null;
      }
      return { id: user.id, name: user.name };
    },

    async createChallenge(input: CreateChallengeInput): Promise<string> {
      await requireUser(input.ownerId);
      const now = nowIso();
      const target = normalizeTarget({
        youtube: input.youtube ?? null,
        libraryPick: input.libraryPick ?? null,
        freeText: input.freeText ?? null,
        tab: input.tab ?? null,
        proofLine: input.proofLine ?? "",
      });
      assertPoints(input.stakePoints, "Stake");
      const challenge: Challenge = {
        id: input.id ?? ids(),
        ownerId: input.ownerId,
        title: requireChunk(input.title, "Title"),
        artist: requireChunk(input.artist, "Artist"),
        state: "draft",
        target,
        passCriteria: input.passCriteria ?? "",
        deadline: input.deadline ?? addMs(now, config.defaultDeadlineMs),
        createdAt: now,
        lockedAt: null,
        activatedAt: null,
        proofSubmittedAt: null,
        challengeWindowEndsAt: null,
        challengedAt: null,
        responseDeadline: null,
        votingEndsAt: null,
        resolvedAt: null,
        resolution: null,
        causeName: requireChunk(input.causeName, "Cause"),
        stakePoints: input.stakePoints,
        sections: [],
        backers: [],
        voterIds: [],
        eligibleVoterIds: [],
        doubts: [],
        baseline: null,
        proof: null,
        responseProof: null,
      };
      if (Number.isNaN(Date.parse(challenge.deadline))) {
        throw new DomainError("invalid", "Deadline is not a time");
      }
      await save(challenge);
      return challenge.id;
    },

    async updateChallenge(id: string, actorId: string, patch: DraftPatch): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      return save(applyDraftPatch(challenge, patch));
    },

    async addSection(
      id: string,
      actorId: string,
      input: { name: string; startSec: number; endSec: number; bpm?: number },
    ): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const section: Section = {
        id: ids(),
        name: input.name,
        startSec: input.startSec,
        endSec: input.endSec,
        sortOrder: challenge.sections.length,
        bpm: input.bpm ?? DEFAULT_BPM,
        cleanStreak: 0,
      };
      validateSection(section);
      return save(addSectionToDraft(challenge, section));
    },

    async removeSection(id: string, actorId: string, sectionId: string): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      return save(removeSectionFromDraft(challenge, sectionId));
    },

    async setBaseline(id: string, actorId: string, input: TakeInput): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const take = cleanTake(input, "baseline", ids(), nowIso());
      return save(setBaselineTake(challenge, take));
    },

    async inviteBacker(id: string, actorId: string, userId: string): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      await requireUser(userId);
      return save(inviteBackerOn(challenge, userId, nowIso()));
    },

    async inviteVoter(id: string, actorId: string, userId: string): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      await requireUser(userId);
      return save(inviteVoterOn(challenge, userId));
    },

    async lockChallenge(id: string, actorId: string): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const now = nowIso();
      const locked = applyEvent(challenge, { type: "lock", now }, config);
      const wallet = walletAccount(actorId);
      if ((await ledger.balance(wallet)) < locked.stakePoints) {
        throw new DomainError("insufficient", "Not enough points to stake");
      }
      const entries = buildWalletDebit({
        fromWallet: wallet,
        toAccount: escrowAccount(id),
        amount: locked.stakePoints,
        memo: `stake ${locked.stakePoints} points`,
        now,
        challengeId: id,
        newId: ids,
        protectedAccountIds: [wallet],
      });
      await uow.transaction(async () => {
        await ledger.append(entries);
        await challenges.save(locked);
      });
      return locked;
    },

    async activateChallenge(id: string, actorId: string): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const next = applyEvent(challenge, { type: "activate", now: nowIso() }, config);
      return save(next);
    },

    async pledge(id: string, actorId: string, amount: number): Promise<Challenge> {
      const challenge = await load(id);
      if (challenge.state !== "locked" && challenge.state !== "active") {
        throw new DomainError("illegal_transition", "Pledges close when the proof window opens");
      }
      assertPoints(amount, "Pledge");
      const backer = challenge.backers.find((item) => item.userId === actorId);
      if (!backer) {
        throw new DomainError("forbidden", "Only invited backers can pledge");
      }
      const wallet = walletAccount(actorId);
      if ((await ledger.balance(wallet)) < amount) {
        throw new DomainError("insufficient", "Not enough points in your wallet");
      }
      const now = nowIso();
      const entries = buildWalletDebit({
        fromWallet: wallet,
        toAccount: escrowAccount(id),
        amount,
        memo: `pledge ${amount} points`,
        now,
        challengeId: id,
        newId: ids,
        protectedAccountIds: [wallet],
      });
      const next: Challenge = {
        ...challenge,
        backers: challenge.backers.map((item) => {
          if (item.userId !== actorId) {
            return item;
          }
          return {
            ...item,
            pledgedPoints: item.pledgedPoints + amount,
            pledgedAt: now,
          };
        }),
      };
      await uow.transaction(async () => {
        await ledger.append(entries);
        await challenges.save(next);
      });
      return next;
    },

    async logRun(
      id: string,
      actorId: string,
      input: { sectionId: string; forecast: Forecast; outcome: Outcome },
    ): Promise<PracticeDashboard> {
      const challenge = await load(id);
      const recorded = recordRun(challenge, {
        runId: ids(),
        sectionId: input.sectionId,
        userId: actorId,
        forecast: input.forecast,
        outcome: input.outcome,
        now: nowIso(),
      });
      await uow.transaction(async () => {
        await practice.append(recorded.run);
        await challenges.save(recorded.challenge);
      });
      const runs = await practice.listByChallenge(id);
      return toPracticeDashboard(recorded.challenge, runs);
    },

    async getPractice(id: string, actorId: string): Promise<PracticeDashboard> {
      const challenge = await load(id);
      if (challenge.ownerId !== actorId) {
        throw new DomainError("forbidden", "The practice shed is only for the challenger");
      }
      return toPracticeDashboard(challenge, await practice.listByChallenge(id));
    },

    async getBackerView(id: string, actorId: string): Promise<BackerDashboard> {
      const challenge = await load(id);
      assertParticipant(challenge, actorId);
      return toBackerDashboard({
        challenge,
        runs: await practice.listByChallenge(id),
        reactions: await reactions.list(id),
        names: await nameMap(),
        viewerId: actorId,
        charityName: config.charityName,
        nowMs: clock.now().getTime(),
      });
    },

    async getOverview(id: string, actorId: string): Promise<Overview> {
      const challenge = await load(id);
      assertParticipant(challenge, actorId);
      return toOverview({
        challenge,
        names: await nameMap(),
        viewerId: actorId,
        nowMs: clock.now().getTime(),
      });
    },

    async getCard(id: string, viewerId: string | null): Promise<ChallengeCard> {
      const challenge = await load(id);
      return toChallengeCard(challenge, await nameMap(), viewerId, clock.now().getTime());
    },

    async listChallenges(viewerId: string | null): Promise<ChallengeCard[]> {
      const map = await nameMap();
      const nowMs = clock.now().getTime();
      const cards: ChallengeCard[] = [];
      for (const challenge of await challenges.list()) {
        const fresh = await reconcile(challenge);
        cards.push(toChallengeCard(fresh, map, viewerId, nowMs));
      }
      return cards;
    },

    async submitProof(id: string, actorId: string, input: TakeInput): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const now = nowIso();
      const take = cleanTake(input, "proof", ids(), now);
      const next = applyEvent(challenge, { type: "submit_proof", now, take }, config);
      return save(next);
    },

    async raiseChallenge(id: string, actorId: string, text: string): Promise<Challenge> {
      const challenge = await load(id);
      const next = applyEvent(
        challenge,
        {
          type: "raise_challenge",
          now: nowIso(),
          backerId: actorId,
          text,
          doubtId: ids(),
        },
        config,
      );
      return save(next);
    },

    async addResponse(id: string, actorId: string, input: TakeInput): Promise<Challenge> {
      const challenge = await load(id);
      assertOwner(challenge, actorId);
      const now = nowIso();
      const take = cleanTake(input, "response", ids(), now);
      const next = applyEvent(
        challenge,
        {
          type: "add_response",
          now,
          take,
          eligibleVoterIds: freezeEligibleVoters(challenge),
        },
        config,
      );
      return save(next);
    },

    async castVote(id: string, actorId: string, choice: VoteChoice): Promise<VoteView> {
      const challenge = await load(id);
      const existing = await votes.list(id);
      assertCanVote(challenge, actorId, existing);
      if (choice !== "pass" && choice !== "fail") {
        throw new DomainError("invalid", "Vote pass or fail");
      }
      const vote: Vote = {
        challengeId: id,
        voterId: actorId,
        choice,
        createdAt: nowIso(),
      };
      await votes.add(vote);
      const fresh = await load(id);
      return buildVoteView({
        challenge: fresh,
        ballots: await votes.list(id),
        names: await nameMap(),
        nowMs: clock.now().getTime(),
        youId: actorId,
      });
    },

    /** The actor's own ballot only. Other ballots and tallies stay sealed. */
    async getOwnBallot(id: string, actorId: string): Promise<VoteChoice | null> {
      const challenge = await load(id);
      assertParticipant(challenge, actorId);
      return ownBallot(await votes.list(id), actorId);
    },

    async getVoteView(id: string, actorId: string): Promise<VoteView> {
      const challenge = await load(id);
      assertParticipant(challenge, actorId);
      return buildVoteView({
        challenge,
        ballots: await votes.list(id),
        names: await nameMap(),
        nowMs: clock.now().getTime(),
        youId: actorId,
      });
    },

    async addReaction(
      id: string,
      actorId: string,
      input: { emoji?: string | null; voiceNotePath?: string | null },
    ): Promise<void> {
      const challenge = await load(id);
      const isBacker = challenge.backers.some((backer) => backer.userId === actorId);
      if (!isBacker) {
        throw new DomainError("forbidden", "Only backers leave reactions");
      }
      if (challenge.state === "draft" || challenge.state === "locked") {
        throw new DomainError("illegal_transition", "Reactions open once the challenge is active");
      }
      const emoji = input.emoji?.trim() || null;
      if (emoji && !isReactionEmoji(emoji)) {
        throw new DomainError("invalid", "Pick one of the reaction marks");
      }
      const voiceNotePath = input.voiceNotePath?.trim() || null;
      if (!emoji && !voiceNotePath) {
        throw new DomainError("invalid", "Add an emoji or a voice note");
      }
      await reactions.add({
        id: ids(),
        challengeId: id,
        userId: actorId,
        emoji,
        voiceNotePath,
        createdAt: nowIso(),
      });
    },

    async getLedger(id: string, actorId: string): Promise<LedgerView> {
      const challenge = await load(id);
      assertParticipant(challenge, actorId);
      const entries = await ledger.listByChallenge(id);
      return toLedgerView({
        challenge,
        entries,
        names: await nameMap(),
        charityName: config.charityName,
        balances: {
          escrow: await ledger.balance(escrowAccount(id)),
          cause: await ledger.balance(causeAccount(id)),
          burn: await ledger.balance(burnAccount(id)),
        },
      });
    },

    async getChallenge(id: string): Promise<Challenge> {
      return load(id);
    },

    async ledgerBalance(accountId: string): Promise<number> {
      return ledger.balance(accountId);
    },

    async ledgerEntries(challengeId: string) {
      return ledger.listByChallenge(challengeId);
    },

    async allLedgerEntries() {
      return ledger.all();
    },

    async getReaction(id: string) {
      return reactions.get(id);
    },

    async getTake(id: string) {
      return challenges.getTake(id);
    },
  };
}

export type NailItService = ReturnType<typeof createService>;
