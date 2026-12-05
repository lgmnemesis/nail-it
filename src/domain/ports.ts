import type { Clock } from "./clock";
import type {
  Challenge,
  LedgerEntry,
  PracticeRun,
  Reaction,
  Session,
  Take,
  User,
  Vote,
} from "./types";

export type { Clock };

export interface ChallengeRepository {
  get(id: string): Promise<Challenge | null>;
  /**
   * Read the challenge and hold it for the rest of this unit of work.
   * Postgres uses SELECT … FOR UPDATE. SQLite holds the write lock from
   * BEGIN IMMEDIATE, so this is a plain read on that connection.
   */
  lock(id: string): Promise<Challenge | null>;
  list(): Promise<Challenge[]>;
  save(challenge: Challenge): Promise<void>;
  getTake(id: string): Promise<(Take & { challengeId: string }) | null>;
}

export interface PracticeLogRepository {
  append(run: PracticeRun): Promise<void>;
  listByChallenge(challengeId: string): Promise<PracticeRun[]>;
}

export interface VoteRepository {
  add(vote: Vote): Promise<void>;
  list(challengeId: string): Promise<Vote[]>;
}

/** Append-only points journal. Callers guard credits before append. */
export interface Ledger {
  append(entries: readonly LedgerEntry[]): Promise<void>;
  listByChallenge(challengeId: string): Promise<LedgerEntry[]>;
  balance(accountId: string): Promise<number>;
  all(): Promise<LedgerEntry[]>;
}

export interface UserRepository {
  insert(user: User): Promise<void>;
  getById(id: string): Promise<User | null>;
  getByName(name: string): Promise<User | null>;
  list(): Promise<User[]>;
}

export interface SessionRepository {
  insert(session: Session): Promise<void>;
  delete(token: string): Promise<void>;
  get(token: string): Promise<Session | null>;
}

export interface ReactionRepository {
  add(reaction: Reaction): Promise<void>;
  list(challengeId: string): Promise<Reaction[]>;
  get(id: string): Promise<Reaction | null>;
}

export interface UnitOfWork {
  transaction<T>(work: () => Promise<T>): Promise<T>;
}

export type UploadBucket = "proofs" | "voice" | "uploads";

/**
 * Where proof files and voice notes go. The domain does not open the disk.
 * `disabled` is the production default when no blob store is configured.
 */
export interface UploadStore {
  readonly mode: "local" | "disabled";
  save(bucket: UploadBucket, file: { name: string; bytes: Uint8Array }): Promise<string>;
  /** Absolute path for a stored relative path, or null if that path is unsafe. */
  resolve(relative: string): string | null;
}
