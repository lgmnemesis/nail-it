# Architecture

Nail It v1 is a Next.js App Router app with a pure TypeScript domain and two
storage adapters. SQLite is the zero-setup default. Postgres is used when
`DATABASE_URL` is set. The long-term target is a Holochain hApp, with Unyt
holding the ledger. Unyt has no public SDK, so v1 keeps the ledger behind a
port and implements it in SQL.

## Module layout

```
src/domain/              pure rules, async ports, views. No next, react, pg, or sqlite.
src/adapters/sql/        shared schema, migrations, repositories, ledger append
src/adapters/sqlite/     better-sqlite3 driver behind the async ports
src/adapters/postgres/   pg Pool driver behind the same ports
src/adapters/seed/       idempotent demo rows
src/adapters/uploads/    local-disk UploadStore, or a disabled store
src/adapters/auth/       scrypt passwords (not a domain rule)
src/adapters/cli.ts      npm run migrate / npm run seed
src/server/              config, runtime, sessions, uploads, server actions
src/app/                 routes and pages
src/components/          UI
tests/contract/          storage suites parameterized by adapter
```

`src/domain/` must not import `next`, `react`, `better-sqlite3`, `pg`, or an
adapter. A boundary test enforces that.

Pages and actions call `NailItService` from `createService`. They do not
import repositories, `better-sqlite3`, or `pg`. `getRuntime()` in
`src/server/runtime.ts` loads config, opens one adapter, migrates, and builds
the service with `systemClock`.

A `Clock` is injected everywhere a deadline or window is decided. Tests and
the seed use `ManualClock`. The running app uses `systemClock`.

Pure functions stay synchronous: the state machine, the ladder, Brier, votes,
and the ledger builders (`buildMint`, `buildWalletDebit`, `buildSettlement`).
Only the ports and the service facade return `Promise`s. The SQLite driver
stays synchronous inside those async methods.

## The seam

```
browser
  -> route / server action
    -> NailItService          (src/domain/service.ts)
      -> ports                (src/domain/ports.ts)
        -> Sql* repositories  (src/adapters/sql/repositories.ts)
          -> SqlDriver        (sqlite gate, or postgres pool)
```

Ports:

- `ChallengeRepository` — load, lock, list, save, and fetch a take by id
- `PracticeLogRepository` — append-only runs
- `VoteRepository` — append-only ballots
- `Ledger` — append-only double-entry lines, balances, listing
- `UserRepository`, `SessionRepository`, `ReactionRepository`
- `UnitOfWork` — `transaction(fn: () => Promise<T>): Promise<T>`
- `UploadStore` — save a proof or voice file, or refuse when disabled
- `Clock` — `now()` (still synchronous)

The service, the state machine, the ladder, the Brier queue, the vote
reveal, and the settlement guard stay in the domain. A new database is
another `SqlDriver`.

## Adapter selection

`loadConfig()` in `src/server/config.ts` (server-only) reads the environment.
`getRuntime()` caches one runtime for the process:

- `DATABASE_URL` set: dynamic `import("@/adapters/postgres/app")`.
- `DATABASE_URL` unset: dynamic `import("@/adapters/sqlite/app")`.

The SQLite module is the only runtime path that imports `better-sqlite3`.
That package is an `optionalDependency`: `npm ci` still installs it on a
normal Linux host, and a host that cannot compile the native addon can
still install the Postgres path. `next.config.ts` lists `better-sqlite3`
and `pg` in `serverExternalPackages` so the native module stays external
to the server bundle. A Postgres boot does not load that native module.
The dynamic import of the SQLite adapter runs only when `DATABASE_URL` is
unset. `npm run build` therefore succeeds with or without `DATABASE_URL`.

Production refuses a silent SQLite fallback. When `NODE_ENV=production` and
either `VERCEL` is set or `NAILIT_REQUIRE_DATABASE_URL=1`, a missing
`DATABASE_URL` throws before the SQLite adapter is imported.

The CLI (`npm run migrate`, `npm run seed`) uses the same rule. It prints
"Postgres database" or the SQLite file path. It does not print the
connection string.

`pg` `Pool` accepts a normal `postgres://` URL, including Neon's standard
connection string, on the Node server runtime. `NAILIT_PG_DRIVER=neon` swaps
in `@neondatabase/serverless`, whose `Pool` mirrors pg's but talks to Neon
over a WebSocket on 443. It is loaded with a dynamic import only when asked,
and the same `SqlDriver` code (one client per transaction) runs on top.

`src/adapters/postgres/connection.ts` normalizes the URL: `sslmode`
(`prefer`, `require`, `verify-ca`, `verify-full`) becomes
`ssl: { rejectUnauthorized: true }`, which is what pg 8 already did for those
modes, and `channel_binding=require` becomes `enableChannelBinding: true`.
URLs with custom certificate parameters are passed to pg unchanged.

Every pool has `connectionTimeoutMillis` (`NAILIT_PG_CONNECT_TIMEOUT_MS`,
default 10 s) and a client-side `query_timeout` (`NAILIT_PG_QUERY_TIMEOUT_MS`,
default 30 s). Client-side keeps it working through PgBouncer and Neon's pooler,
which do not accept every startup parameter. The migrate/seed CLI adds an
overall deadline (`NAILIT_CLI_TIMEOUT_MS`, default 120 s), always closes the
pool (bounded to 5 s), and exits non-zero with a message on any failure.

Migrations are idempotent. `schema_migrations` records id `1` (the tables)
and id `2` (the settlement unique index). `CREATE TABLE IF NOT EXISTS` and
`CREATE UNIQUE INDEX IF NOT EXISTS` make a repeated `npm run migrate` a
no-op once those ids are stored.

## Transactions

Both adapters implement `UnitOfWork.transaction`. Settlement writes the
ledger lines and the challenge row in that one unit of work. A thrown error
rolls the unit back, so a failed settlement leaves no partial ledger rows.

Postgres checks out one `PoolClient` and stores it in `AsyncLocalStorage`.
Repository queries see that client for the rest of the callback, then the
client is released. The outer call is `BEGIN` / `COMMIT`, with `ROLLBACK` on
error. A nested `transaction` uses `SAVEPOINT` on the same client. The pool
does not run multi-statement scripts as one query; `exec` splits on `;` and
sends each statement alone. Default isolation is `READ COMMITTED`.

SQLite cannot take an async callback in `better-sqlite3`'s own transaction
helper. A mutex plus `AsyncLocalStorage` serializes every use of the
connection. The outer transaction is `BEGIN IMMEDIATE` / `COMMIT` /
`ROLLBACK`. Nested work uses `SAVEPOINT`. `busy_timeout` is 5000 ms. The
database stays in WAL mode with foreign keys on.

`SqlLedger.append` calls `assertConserved` and then inserts the batch inside
`transaction`. Both adapters share that class, so an unbalanced batch is
rejected before any insert, and a rejection rolls back. `buildSettlement`
and `buildWalletDebit` still call `assertNoProtectedCredit` before append.
Voters and backers cannot gain.

## Double settlement

Two requests can try to resolve the same challenge at once. The service does
not append twice.

Inside the settlement transaction, `persistResolution` calls
`challenges.lock(id)` and reads the row again. If that row is already
`passed` or `failed`, it returns the stored challenge and does not append.
Otherwise it re-reads the escrow balance under the lock, builds the
settlement, appends when the amount is non-zero, and saves the terminal
state.

On Postgres, `lock` is `SELECT id FROM challenges WHERE id = ? FOR UPDATE`.
The second transaction waits, then sees the terminal row. On SQLite,
`BEGIN IMMEDIATE` is the write lock for the whole unit of work, and `lock`
is a plain read on that connection.

A unique partial index is the backstop, not the primary lock:

```sql
CREATE UNIQUE INDEX ledger_one_settlement
ON ledger_entries (challenge_id)
WHERE memo LIKE 'settle %';
```

The escrow debit memo is exactly `settle ${amount} points`. A second
settlement insert for that challenge violates the index, the error
propagates (it is not remapped to a domain duplicate), and the transaction
rolls back. The first settlement's rows stay. A zero-amount settlement
appends nothing and still saves the terminal state. Mint lines have a null
`challenge_id` and do not collide. The memo is lowercase `settle `, which
matches the `LIKE` pattern on both engines.

## Uploads

`UploadStore` is the port for proof files and voice notes. `createUploadStore`
builds either a local-disk store or a disabled store from `NAILIT_UPLOADS`.

| Mode | Behaviour |
| --- | --- |
| `local` | Writes under `proofs/`, `voice/`, and `uploads/`. 8 MB cap. No `..`. |
| `disabled` | `save` throws. Actions reject the file. The UI says uploads are off. |

Unset, the mode is `local` in development and `disabled` when
`NODE_ENV=production` or `VERCEL` is set. Vercel's filesystem does not keep
`data/` across instances, so the default there is disabled rather than a
silent write to an ephemeral disk. Reads of an already-stored relative path
still resolve under the data directory; a missing file 404s.

Follow-up, not implemented: a `UploadStore` backed by Vercel Blob or S3,
selected by a new `NAILIT_UPLOADS` value. The domain and the actions already
call the port.

## Sessions

The cookie name stays `nailit_session` (httpOnly, SameSite=Lax, Secure in
production, 30 days).
The value is `token.base64url-hmac`. HMAC-SHA256 uses
`NAILIT_SESSION_SECRET`. `timingSafeEqual` checks the MAC. The database still
stores the raw token. Production refuses to boot when the secret is missing
or shorter than 32 characters. Development, when the variable is unset, uses
the labelled constant `dev-only-nailit-session-secret-not-for-production`.
A secret that is set but too short is rejected in every environment.

## Holochain, later

Sketch only. Not implemented.

A DNA `nailit` with a `challenge` zome would store entries for Challenge,
Section, Take, PracticeRun, Doubt, Vote, and Reaction. Links would run from
the owner agent to their challenges, and from a challenge to its sections,
runs, backers, doubts, and ballots. Validation callbacks would enforce the
same transitions as `machine.ts`, `practice.ts`, and `votes.ts`. The
TypeScript domain is the spec for those rules. Rust validation would be a
port of them, not a second product design.

Agent keys would replace the cookie session. The service would receive the
agent id where it now receives a user id. Pick-a-user would go away.

## Unyt, later

The `Ledger` port is the Unyt seam. A future adapter would map the account
ids below to Unyt identifiers and submit the movements `buildMint`,
`buildWalletDebit`, and `buildSettlement` already describe. `append` would
still refuse a batch that fails conservation or that credits a protected
wallet. A burn is a retire. The memo `would have received N points (Name)`
stays on the record even though the cause or charity balance nets to zero.
Until an SDK exists, the SQL adapters are that ledger.

## State machine

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> locked: lock
  locked --> active: activate
  active --> proof_submitted: submit proof before the deadline
  active --> failed: deadline, no proof
  proof_submitted --> passed: challenge window ends, no doubt
  proof_submitted --> challenged: backer names a doubt
  challenged --> challenged: another backer names a doubt
  challenged --> voting: answer take within 48h
  challenged --> failed: 48h with no answer
  voting --> passed: strict majority pass
  voting --> failed: majority fail, tie, or no ballots
```

| State | Meaning |
| --- | --- |
| draft | Target, proof line, criteria, sections, and baseline can change. |
| locked | Those are frozen. Stake has moved to escrow. |
| active | Practice logs are open. Proof can be submitted. |
| proof_submitted | Backers may name a doubt until the challenge window ends. |
| challenged | The 48h answer clock is running. |
| voting | Eligible voters may cast one sealed ballot. |
| passed | Terminal. Escrow settles to the cause record, then burns. |
| failed | Terminal. Escrow settles to the charity record, then burns. |

Resolutions: `uncontested_pass`, `deadline_miss`, `response_timeout`,
`vote_pass`, `vote_fail`, `vote_tie`, `vote_no_ballots`.

Every other transition throws `DomainError` with code `illegal_transition`
(or `window_closed`, `immutable`, `forbidden`, `duplicate`, `invalid`, as
appropriate). `expireIfDue` runs on read: deadline with no proof, challenge
window with no doubt, and response window with no answer. Voting closes on
read when every eligible voter has ballot or `votingEndsAt` has passed, and
settlement runs once inside a transaction. Terminal states do not settle
again.

Windows use `now >= endsAt`. Proof must be submitted strictly before the
deadline.

## Ledger and the invariant

Append-only lines. Each transfer is a pair (or the four-line settlement)
that sums to zero. Account ids:

| Id | Role |
| --- | --- |
| `mint:system` | Source of opening balances. |
| `wallet:{userId}` | A player's points. |
| `escrow:{challengeId}` | Stake and pledges for one challenge. |
| `cause:{challengeId}` | The challenger's named cause. |
| `charity:neutral` | The one neutral charity placeholder. |
| `burn:{challengeId}` | Points retired for that challenge. |

Opening balance is 1000, minted once at user creation. That mint is the only
path that credits a wallet.

Stake moves wallet to escrow at lock. A pledge does the same, immediately,
and only while the challenge is `locked` or `active`. Pledges never return.

Settlement runs in one transaction in both adapters. When the pot is
non-zero:

1. Debit escrow.
2. Credit the cause (pass) or `charity:neutral` (fail) with memo
   `would have received N points (Name)`.
3. Debit that same account to burn.
4. Credit `burn:{challengeId}`.

The cause and the charity net to zero. The positive memo is the record of
what they would have received. `readWouldHave` surfaces those lines.

Protected accounts at settlement: the owner wallet, every backer wallet,
every invited voter, every eligible voter, and anyone who already voted.
`assertNoProtectedCredit` throws `protected_credit` if a line would increase
one of those balances. Voters and backers therefore cannot gain from either
outcome. The guard is also what a hypothetical bad entry hits in tests.

`NAILIT_CHARITY` changes the charity's display name. The account id stays
`charity:neutral`.

## Views

`getPractice` is the owner shed: sections, ladder BPM, Brier, the next-session
queue, and recent runs.

`getBackerView` is the countdown, the UTC daily summary (runs, clean percent,
BPM move per section, Brier trend), and reactions. It does not include raw
runs or per-run forecasts. Summaries are computed on read. They are not
stored and they do not call a model.

`getVoteView` is `hidden`, `revealed`, or `closed`. A hidden view has
`phase`, `eligibleCount`, `votedCount`, `youHaveVoted`, `yourChoice`, and
`closesAt`. `votedCount` is how many ballots are in, not a pass/fail tally.
`yourChoice` is the requesting voter's own sealed choice (null if they have
not voted), and never anyone else's. `getOwnBallot(id, actorId)` returns only
that same value. Revealed views include names.

The home page lists titles for anyone. Opening a challenge requires being the
owner, a backer, or an invited voter.

## Spec gaps / decisions

The product note left these open. v1 chooses:

1. After proof, backers have 48 hours to name a doubt (lgmnemesis confirmed
   48h). The answer window is 48 hours, as specified. The vote window is
   48 hours. A new challenge with no deadline gets 14 days.

2. "One challenge per backer" means one doubt per backer on a given
   challenge. A person may back more than one challenge. Riley and Sam are
   on both demos. The challenger cannot back or vote on their own challenge.

3. The first doubt moves `proof_submitted` to `challenged` and starts the
   48h clock. Further backers may each file one doubt during that window.
   The clock does not reset. A doubt must be non-empty after trim, at most
   500 characters. Only backers can raise one.

4. Eligible voters freeze when the answer take is accepted: backers plus
   explicitly invited voters, each person once, owner removed. Voting needs
   at least one eligible person. Invited voters see the back room, not the
   shed.

5. Majority is of ballots cast, not of the eligible list. Strictly more
   pass than fail is a pass. A tie fails (`vote_tie`). Zero ballots when the
   window closes fails (`vote_no_ballots`). Someone who never voted is
   absent, not an automatic fail. One ballot per voter. No ballots exist
   unless the challenge reached `voting`.

6. Ladder: per-section integer BPM, floor 40, step 4, no ceiling. A new
   section starts at 72. The clean streak is 0, 1, or 2. Three cleans in a
   row add 4 BPM and reset the streak to 0. Any miss subtracts 4 (not below
   40) and resets the streak to 0.

7. Call your shot: forecast `p` is 0.5, 0.7, or 0.9. Outcome `o` is 1 for
   clean and 0 for miss. The run score is `(p - o)^2`. A section's Brier is
   the mean of its run scores. Confident-but-wrong means forecast at least
   0.7 and a miss. The next session queues those sections first: confident
   miss count descending, then Brier descending, then `sortOrder` ascending.
   The rest follow `sortOrder`.

8. Practice runs can be logged only by the owner, and only while the
   challenge is `active`. Forecasts are stored as the text `0.5`, `0.7`, or
   `0.9`.

9. A target is ready to lock when it has a YouTube id (11 characters, end
   after start), a known library id, or free text, plus a non-empty proof
   line. A tab is optional. Lock also needs pass criteria, a cause, a stake
   of at least 1 point, a future deadline, a baseline take, and at least one
   section. After lock, the target, proof line, and pass criteria are
   immutable.

10. Takes are an http(s) link, a file under the data directory, or both.
    They are trusted. There is no audio analysis. When uploads are disabled,
    the file half is rejected and a link is the only take.

11. Points are integers, capped at 1,000,000 per movement. The charity name
    defaults to `Neutral Charity (placeholder)`.

12. Reactions are an allow-listed emoji and/or a voice file, from backers,
    after the challenge leaves draft and locked. Local files stay under the
    data directory. Reads reject `..` and any path that would leave that
    root. Voice files are refused when uploads are disabled. The back room
    says they are not available on that deployment.

13. Sessions are the cookie `nailit_session` (httpOnly, SameSite=Lax, Secure
    in production, 30 days). The cookie value is the database token plus an HMAC. Passwords
    are scrypt hashes. The domain stores the hash and salt and never sees
    the password. Pick-a-user is off in production unless
    `NAILIT_DEMO_LOGIN=1`.

14. The public board shows titles, owner, state, and deadline. Detail pages
    are invite-only.

15. Playback rates in the shed are only the four rates the YouTube IFrame
    API documents as fixed. If the iframe cannot load, the controls, the
    ladder, the Brier numbers, the queue, and clean/miss logging still
    render. Keyboard: C and J clean, M and F miss, 1/2/3 for 50/70/90,
    ignored inside fields and on key repeat.

16. Daily summaries group runs by UTC date.

17. There is no limit on active challenges per challenger (lgmnemesis's call).
    Nothing in the domain, the adapters, the UI, or the schema caps it; an
    integration test runs two at once.
