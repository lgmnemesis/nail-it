import { forecastFromStored, forecastToStored } from "@/domain/brier";
import { DomainError } from "@/domain/errors";
import { assertConserved } from "@/domain/ledger";
import type {
  ChallengeRepository,
  Ledger,
  PracticeLogRepository,
  ReactionRepository,
  SessionRepository,
  UserRepository,
  VoteRepository,
} from "@/domain/ports";
import type {
  BackerPledge,
  Challenge,
  ChallengeState,
  Doubt,
  LedgerEntry,
  PracticeRun,
  Reaction,
  Resolution,
  Section,
  Session,
  Take,
  TakeKind,
  User,
  Vote,
  VoteChoice,
} from "@/domain/types";
import { isUniqueViolation, type SqlDriver } from "./driver";

const STATES: readonly ChallengeState[] = [
  "draft",
  "locked",
  "active",
  "proof_submitted",
  "challenged",
  "voting",
  "passed",
  "failed",
];

const RESOLUTIONS: readonly Resolution[] = [
  "uncontested_pass",
  "deadline_miss",
  "response_timeout",
  "vote_pass",
  "vote_fail",
  "vote_tie",
  "vote_no_ballots",
];

interface ChallengeRow {
  id: string;
  owner_id: string;
  title: string;
  artist: string;
  state: string;
  youtube_id: string | null;
  youtube_start: number | string | null;
  youtube_end: number | string | null;
  library_pick: string | null;
  free_text: string | null;
  tab: string | null;
  proof_line: string;
  pass_criteria: string;
  deadline: string;
  created_at: string;
  locked_at: string | null;
  activated_at: string | null;
  proof_submitted_at: string | null;
  challenge_window_ends_at: string | null;
  challenged_at: string | null;
  response_deadline: string | null;
  voting_ends_at: string | null;
  resolved_at: string | null;
  resolution: string | null;
  cause_name: string;
  stake_points: number | string;
}

interface SectionRow {
  id: string;
  name: string;
  start_sec: number | string;
  end_sec: number | string;
  sort_order: number | string;
  bpm: number | string;
  clean_streak: number | string;
}

interface TakeRow {
  id: string;
  challenge_id: string;
  kind: string;
  link: string | null;
  file_path: string | null;
  note: string;
  created_at: string;
}

interface BackerRow {
  user_id: string;
  pledged_points: number | string;
  pledged_at: string;
}

interface DoubtRow {
  id: string;
  backer_id: string;
  text: string;
  created_at: string;
}

interface UserRow {
  id: string;
  name: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
}

export class SqlChallengeRepository implements ChallengeRepository {
  constructor(private readonly sql: SqlDriver) {}

  async get(id: string): Promise<Challenge | null> {
    const row = await this.sql.get<ChallengeRow>("SELECT * FROM challenges WHERE id = ?", [id]);
    if (!row) {
      return null;
    }
    return this.hydrate(row);
  }

  async lock(id: string): Promise<Challenge | null> {
    const row = await this.sql.get<{ id: string }>(
      `SELECT id FROM challenges WHERE id = ? ${this.sql.lockSuffix}`,
      [id],
    );
    if (!row) {
      return null;
    }
    return this.get(id);
  }

  async list(): Promise<Challenge[]> {
    const rows = await this.sql.all<ChallengeRow>(
      "SELECT * FROM challenges ORDER BY created_at DESC, id ASC",
    );
    const challenges: Challenge[] = [];
    for (const row of rows) {
      challenges.push(await this.hydrate(row));
    }
    return challenges;
  }

  async save(challenge: Challenge): Promise<void> {
    await this.sql.transaction(async () => {
      await this.upsert(challenge);
      await this.replaceSections(challenge);
      await this.replaceBackers(challenge);
      await this.replaceVoters(challenge);
      await this.replaceDoubts(challenge);
      await this.replaceTakes(challenge);
    });
  }

  async getTake(id: string): Promise<(Take & { challengeId: string }) | null> {
    const row = await this.sql.get<TakeRow>("SELECT * FROM takes WHERE id = ?", [id]);
    if (!row) {
      return null;
    }
    return { ...mapTake(row), challengeId: row.challenge_id };
  }

  private async hydrate(row: ChallengeRow): Promise<Challenge> {
    const sections = (
      await this.sql.all<SectionRow>(
        `SELECT id, name, start_sec, end_sec, sort_order, bpm, clean_streak
         FROM sections WHERE challenge_id = ? ORDER BY sort_order ASC, id ASC`,
        [row.id],
      )
    ).map(mapSection);

    const backers = (
      await this.sql.all<BackerRow>(
        `SELECT user_id, pledged_points, pledged_at
         FROM backers WHERE challenge_id = ? ORDER BY position ASC, user_id ASC`,
        [row.id],
      )
    ).map(mapBacker);

    const voterRows = await this.sql.all<{ user_id: string; kind: string }>(
      `SELECT user_id, kind FROM challenge_voters
       WHERE challenge_id = ? ORDER BY position ASC, user_id ASC`,
      [row.id],
    );

    const doubts = (
      await this.sql.all<DoubtRow>(
        `SELECT id, backer_id, text, created_at FROM doubts
         WHERE challenge_id = ? ORDER BY created_at ASC, id ASC`,
        [row.id],
      )
    ).map(mapDoubt);

    const takes = (
      await this.sql.all<TakeRow>("SELECT * FROM takes WHERE challenge_id = ?", [row.id])
    ).map(mapTake);

    return {
      id: row.id,
      ownerId: row.owner_id,
      title: row.title,
      artist: row.artist,
      state: asState(row.state),
      target: {
        youtube: row.youtube_id
          ? {
              videoId: row.youtube_id,
              startSec: num(row.youtube_start),
              endSec: num(row.youtube_end),
            }
          : null,
        libraryPick: row.library_pick,
        freeText: row.free_text,
        tab: row.tab,
        proofLine: row.proof_line,
      },
      passCriteria: row.pass_criteria,
      deadline: row.deadline,
      createdAt: row.created_at,
      lockedAt: row.locked_at,
      activatedAt: row.activated_at,
      proofSubmittedAt: row.proof_submitted_at,
      challengeWindowEndsAt: row.challenge_window_ends_at,
      challengedAt: row.challenged_at,
      responseDeadline: row.response_deadline,
      votingEndsAt: row.voting_ends_at,
      resolvedAt: row.resolved_at,
      resolution: asResolution(row.resolution),
      causeName: row.cause_name,
      stakePoints: num(row.stake_points),
      sections,
      backers,
      voterIds: voterRows.filter((item) => item.kind === "invited").map((item) => item.user_id),
      eligibleVoterIds: voterRows
        .filter((item) => item.kind === "eligible")
        .map((item) => item.user_id),
      doubts,
      baseline: takes.find((take) => take.kind === "baseline") ?? null,
      proof: takes.find((take) => take.kind === "proof") ?? null,
      responseProof: takes.find((take) => take.kind === "response") ?? null,
    };
  }

  private async upsert(challenge: Challenge): Promise<void> {
    const values: Record<string, string | number | null> = {
      id: challenge.id,
      owner_id: challenge.ownerId,
      title: challenge.title,
      artist: challenge.artist,
      state: challenge.state,
      youtube_id: challenge.target.youtube?.videoId ?? null,
      youtube_start: challenge.target.youtube?.startSec ?? null,
      youtube_end: challenge.target.youtube?.endSec ?? null,
      library_pick: challenge.target.libraryPick,
      free_text: challenge.target.freeText,
      tab: challenge.target.tab,
      proof_line: challenge.target.proofLine,
      pass_criteria: challenge.passCriteria,
      deadline: challenge.deadline,
      created_at: challenge.createdAt,
      locked_at: challenge.lockedAt,
      activated_at: challenge.activatedAt,
      proof_submitted_at: challenge.proofSubmittedAt,
      challenge_window_ends_at: challenge.challengeWindowEndsAt,
      challenged_at: challenge.challengedAt,
      response_deadline: challenge.responseDeadline,
      voting_ends_at: challenge.votingEndsAt,
      resolved_at: challenge.resolvedAt,
      resolution: challenge.resolution,
      cause_name: challenge.causeName,
      stake_points: challenge.stakePoints,
    };
    const columns = Object.keys(values);
    const placeholders = columns.map(() => "?").join(", ");
    const updates = columns
      .filter((column) => column !== "id")
      .map((column) => `${column} = excluded.${column}`)
      .join(", ");
    const sql = `
      INSERT INTO challenges (${columns.join(", ")})
      VALUES (${placeholders})
      ON CONFLICT(id) DO UPDATE SET ${updates}
    `;
    await this.sql.run(
      sql,
      columns.map((column) => values[column] ?? null),
    );
  }

  private async replaceSections(challenge: Challenge): Promise<void> {
    const keep = challenge.sections.map((section) => section.id);
    if (keep.length === 0) {
      await this.sql.run("DELETE FROM sections WHERE challenge_id = ?", [challenge.id]);
    } else {
      const marks = keep.map(() => "?").join(", ");
      await this.sql.run(`DELETE FROM sections WHERE challenge_id = ? AND id NOT IN (${marks})`, [
        challenge.id,
        ...keep,
      ]);
    }
    for (const section of challenge.sections) {
      await this.sql.run(
        `INSERT INTO sections (
           id, challenge_id, name, start_sec, end_sec, sort_order, bpm, clean_streak
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           start_sec = excluded.start_sec,
           end_sec = excluded.end_sec,
           sort_order = excluded.sort_order,
           bpm = excluded.bpm,
           clean_streak = excluded.clean_streak`,
        [
          section.id,
          challenge.id,
          section.name,
          section.startSec,
          section.endSec,
          section.sortOrder,
          section.bpm,
          section.cleanStreak,
        ],
      );
    }
  }

  private async replaceBackers(challenge: Challenge): Promise<void> {
    await this.sql.run("DELETE FROM backers WHERE challenge_id = ?", [challenge.id]);
    for (let index = 0; index < challenge.backers.length; index += 1) {
      const backer = challenge.backers[index];
      if (!backer) {
        continue;
      }
      await this.sql.run(
        `INSERT INTO backers (challenge_id, user_id, pledged_points, pledged_at, position)
         VALUES (?, ?, ?, ?, ?)`,
        [challenge.id, backer.userId, backer.pledgedPoints, backer.pledgedAt, index],
      );
    }
  }

  private async replaceVoters(challenge: Challenge): Promise<void> {
    await this.sql.run("DELETE FROM challenge_voters WHERE challenge_id = ?", [challenge.id]);
    for (let index = 0; index < challenge.voterIds.length; index += 1) {
      await this.sql.run(
        `INSERT INTO challenge_voters (challenge_id, user_id, kind, position)
         VALUES (?, ?, ?, ?)`,
        [challenge.id, challenge.voterIds[index], "invited", index],
      );
    }
    for (let index = 0; index < challenge.eligibleVoterIds.length; index += 1) {
      await this.sql.run(
        `INSERT INTO challenge_voters (challenge_id, user_id, kind, position)
         VALUES (?, ?, ?, ?)`,
        [challenge.id, challenge.eligibleVoterIds[index], "eligible", index],
      );
    }
  }

  private async replaceDoubts(challenge: Challenge): Promise<void> {
    await this.sql.run("DELETE FROM doubts WHERE challenge_id = ?", [challenge.id]);
    for (const doubt of challenge.doubts) {
      await this.sql.run(
        `INSERT INTO doubts (id, challenge_id, backer_id, text, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [doubt.id, challenge.id, doubt.backerId, doubt.text, doubt.createdAt],
      );
    }
  }

  private async replaceTakes(challenge: Challenge): Promise<void> {
    await this.sql.run("DELETE FROM takes WHERE challenge_id = ?", [challenge.id]);
    for (const take of [challenge.baseline, challenge.proof, challenge.responseProof]) {
      if (!take) {
        continue;
      }
      await this.sql.run(
        `INSERT INTO takes (id, challenge_id, kind, link, file_path, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [take.id, challenge.id, take.kind, take.link, take.filePath, take.note, take.createdAt],
      );
    }
  }
}

export class SqlPracticeRepository implements PracticeLogRepository {
  constructor(private readonly sql: SqlDriver) {}

  async append(run: PracticeRun): Promise<void> {
    await this.sql.run(
      `INSERT INTO practice_runs (
         id, challenge_id, section_id, user_id, forecast, outcome, brier,
         bpm_before, bpm_after, streak_before, streak_after, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        run.id,
        run.challengeId,
        run.sectionId,
        run.userId,
        forecastToStored(run.forecast),
        run.outcome,
        run.brier,
        run.bpmBefore,
        run.bpmAfter,
        run.streakBefore,
        run.streakAfter,
        run.createdAt,
      ],
    );
  }

  async listByChallenge(challengeId: string): Promise<PracticeRun[]> {
    const rows = await this.sql.all<Record<string, string | number>>(
      `SELECT * FROM practice_runs
       WHERE challenge_id = ? ORDER BY created_at ASC, id ASC`,
      [challengeId],
    );
    return rows.map(mapRun);
  }
}

export class SqlVoteRepository implements VoteRepository {
  constructor(private readonly sql: SqlDriver) {}

  async add(vote: Vote): Promise<void> {
    await this.sql.run(
      `INSERT INTO votes (challenge_id, voter_id, choice, created_at)
       VALUES (?, ?, ?, ?)`,
      [vote.challengeId, vote.voterId, vote.choice, vote.createdAt],
    );
  }

  async list(challengeId: string): Promise<Vote[]> {
    const rows = await this.sql.all<{
      challenge_id: string;
      voter_id: string;
      choice: string;
      created_at: string;
    }>(
      `SELECT challenge_id, voter_id, choice, created_at
       FROM votes WHERE challenge_id = ? ORDER BY created_at ASC, voter_id ASC`,
      [challengeId],
    );
    return rows.map((row) => ({
      challengeId: row.challenge_id,
      voterId: row.voter_id,
      choice: asChoice(row.choice),
      createdAt: row.created_at,
    }));
  }
}

export class SqlLedger implements Ledger {
  constructor(private readonly sql: SqlDriver) {}

  /**
   * Refuses a batch that does not sum to zero, then writes every line in one
   * transaction. SQLite and Postgres both go through this method.
   */
  async append(entries: readonly LedgerEntry[]): Promise<void> {
    assertConserved(entries);
    await this.sql.transaction(async () => {
      for (const entry of entries) {
        await this.sql.run(
          `INSERT INTO ledger_entries (
             id, tx_id, account_id, amount, memo, created_at, challenge_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            entry.id,
            entry.txId,
            entry.accountId,
            entry.amount,
            entry.memo,
            entry.createdAt,
            entry.challengeId,
          ],
        );
      }
    });
  }

  async listByChallenge(challengeId: string): Promise<LedgerEntry[]> {
    const rows = await this.sql.all<LedgerRow>(
      `SELECT * FROM ledger_entries
       WHERE challenge_id = ? ORDER BY created_at ASC, id ASC`,
      [challengeId],
    );
    return rows.map(mapLedger);
  }

  async balance(accountId: string): Promise<number> {
    const row = await this.sql.get<{ balance: number | string }>(
      "SELECT COALESCE(SUM(amount), 0) AS balance FROM ledger_entries WHERE account_id = ?",
      [accountId],
    );
    return num(row?.balance);
  }

  async all(): Promise<LedgerEntry[]> {
    const rows = await this.sql.all<LedgerRow>(
      "SELECT * FROM ledger_entries ORDER BY created_at ASC, id ASC",
    );
    return rows.map(mapLedger);
  }
}

export class SqlUserRepository implements UserRepository {
  constructor(private readonly sql: SqlDriver) {}

  async insert(user: User): Promise<void> {
    try {
      await this.sql.run(
        `INSERT INTO users (id, name, name_key, password_hash, password_salt, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          user.id,
          user.name,
          user.name.trim().toLowerCase(),
          user.passwordHash,
          user.passwordSalt,
          user.createdAt,
        ],
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DomainError("duplicate", "That name is already taken");
      }
      throw error;
    }
  }

  async getById(id: string): Promise<User | null> {
    const row = await this.sql.get<UserRow>("SELECT * FROM users WHERE id = ?", [id]);
    return row ? mapUser(row) : null;
  }

  async getByName(name: string): Promise<User | null> {
    const row = await this.sql.get<UserRow>("SELECT * FROM users WHERE name_key = ?", [
      name.trim().toLowerCase(),
    ]);
    return row ? mapUser(row) : null;
  }

  async list(): Promise<User[]> {
    const rows = await this.sql.all<UserRow>("SELECT * FROM users ORDER BY name ASC");
    return rows.map(mapUser);
  }
}

export class SqlSessionRepository implements SessionRepository {
  constructor(private readonly sql: SqlDriver) {}

  async insert(session: Session): Promise<void> {
    await this.sql.run("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)", [
      session.token,
      session.userId,
      session.createdAt,
    ]);
  }

  async delete(token: string): Promise<void> {
    await this.sql.run("DELETE FROM sessions WHERE token = ?", [token]);
  }

  async get(token: string): Promise<Session | null> {
    const row = await this.sql.get<{ token: string; user_id: string; created_at: string }>(
      "SELECT * FROM sessions WHERE token = ?",
      [token],
    );
    if (!row) {
      return null;
    }
    return { token: row.token, userId: row.user_id, createdAt: row.created_at };
  }
}

export class SqlReactionRepository implements ReactionRepository {
  constructor(private readonly sql: SqlDriver) {}

  async add(reaction: Reaction): Promise<void> {
    await this.sql.run(
      `INSERT INTO reactions (
         id, challenge_id, user_id, emoji, voice_note_path, created_at
       ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        reaction.id,
        reaction.challengeId,
        reaction.userId,
        reaction.emoji,
        reaction.voiceNotePath,
        reaction.createdAt,
      ],
    );
  }

  async list(challengeId: string): Promise<Reaction[]> {
    const rows = await this.sql.all<ReactionRow>(
      `SELECT * FROM reactions WHERE challenge_id = ?
       ORDER BY created_at ASC, id ASC`,
      [challengeId],
    );
    return rows.map(mapReaction);
  }

  async get(id: string): Promise<Reaction | null> {
    const row = await this.sql.get<ReactionRow>("SELECT * FROM reactions WHERE id = ?", [id]);
    return row ? mapReaction(row) : null;
  }
}

interface LedgerRow {
  id: string;
  tx_id: string;
  account_id: string;
  amount: number | string;
  memo: string;
  created_at: string;
  challenge_id: string | null;
}

interface ReactionRow {
  id: string;
  challenge_id: string;
  user_id: string;
  emoji: string | null;
  voice_note_path: string | null;
  created_at: string;
}

function mapSection(row: SectionRow): Section {
  return {
    id: row.id,
    name: row.name,
    startSec: num(row.start_sec),
    endSec: num(row.end_sec),
    sortOrder: num(row.sort_order),
    bpm: num(row.bpm),
    cleanStreak: num(row.clean_streak),
  };
}

function mapBacker(row: BackerRow): BackerPledge {
  return {
    userId: row.user_id,
    pledgedPoints: num(row.pledged_points),
    pledgedAt: row.pledged_at,
  };
}

function mapDoubt(row: DoubtRow): Doubt {
  return {
    id: row.id,
    backerId: row.backer_id,
    text: row.text,
    createdAt: row.created_at,
  };
}

function mapTake(row: TakeRow): Take {
  return {
    id: row.id,
    kind: asTakeKind(row.kind),
    link: row.link,
    filePath: row.file_path,
    note: row.note,
    createdAt: row.created_at,
  };
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
    createdAt: row.created_at,
  };
}

function mapRun(row: Record<string, string | number>): PracticeRun {
  const forecast = forecastFromStored(String(row.forecast));
  const outcome = row.outcome === "miss" ? "miss" : "clean";
  return {
    id: String(row.id),
    challengeId: String(row.challenge_id),
    sectionId: String(row.section_id),
    userId: String(row.user_id),
    forecast,
    outcome,
    brier: num(row.brier),
    bpmBefore: num(row.bpm_before),
    bpmAfter: num(row.bpm_after),
    streakBefore: num(row.streak_before),
    streakAfter: num(row.streak_after),
    createdAt: String(row.created_at),
  };
}

function mapLedger(row: LedgerRow): LedgerEntry {
  return {
    id: row.id,
    txId: row.tx_id,
    accountId: row.account_id,
    amount: num(row.amount),
    memo: row.memo,
    createdAt: row.created_at,
    challengeId: row.challenge_id,
  };
}

function mapReaction(row: ReactionRow): Reaction {
  return {
    id: row.id,
    challengeId: row.challenge_id,
    userId: row.user_id,
    emoji: row.emoji,
    voiceNotePath: row.voice_note_path,
    createdAt: row.created_at,
  };
}

function num(value: number | string | null | undefined): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    return Number(value);
  }
  return 0;
}

function asState(value: string): ChallengeState {
  if ((STATES as readonly string[]).includes(value)) {
    return value as ChallengeState;
  }
  throw new Error(`Stored challenge state is corrupt: ${value}`);
}

function asResolution(value: string | null): Resolution | null {
  if (value === null) {
    return null;
  }
  if ((RESOLUTIONS as readonly string[]).includes(value)) {
    return value as Resolution;
  }
  throw new Error(`Stored resolution is corrupt: ${value}`);
}

function asChoice(value: string): VoteChoice {
  if (value === "pass" || value === "fail") {
    return value;
  }
  throw new Error(`Stored vote is corrupt: ${value}`);
}

function asTakeKind(value: string): TakeKind {
  if (value === "baseline" || value === "proof" || value === "response") {
    return value;
  }
  throw new Error(`Stored take is corrupt: ${value}`);
}
