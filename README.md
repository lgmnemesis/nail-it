# Nail It

Nail It is a small web app for staking practice on a deadline. You pick a
target (a guitar song, or any challenge you can describe), lock a proof line,
record a day-1 baseline, and invite friends as backers. They see a countdown
and a daily summary. They can cheer. They do not see the practice shed.

Points are non-cashable. Nothing here is money, and nothing is paid out.

## Run

One command, from this directory, with no environment variables:

```bash
./run.sh
```

That installs dependencies when `node_modules` is missing (`npm ci` if the
lockfile is present), runs migrations, seeds the demo, and starts the app at
<http://localhost:3100>. The script sets `NAILIT_SEED_DEMO=1` itself so the
local SQLite demo still comes up in one step. SQLite is the zero-setup
default. If `DATABASE_URL` is already set, that Postgres database is used
instead.

`npm run go` is the same script.

## Manual steps

```bash
npm ci
npm run migrate
NAILIT_SEED_DEMO=1 npm run seed
npm run dev
```

`npm run seed` without `NAILIT_SEED_DEMO=1` migrates and then skips the demo
rows. Reset the local data and upload folders, then seed again:

```bash
NAILIT_SEED_DEMO=1 npm run seed -- --reset
```

The SQLite file is `data/nailit.db` (gitignored). Local uploads live under
`data/proofs`, `data/voice`, and `data/uploads`. The dev server and
`npm start` listen on port 3100.

## Configuration

Copy `.env.example` and fill in what you need. Nothing in that file is a live
secret. `src/server/config.ts` reads these on the server. The domain does not.

| Variable | Effect |
| --- | --- |
| `DATABASE_URL` | Postgres URL for the `pg` pool. Unset uses the SQLite file. |
| `NAILIT_SESSION_SECRET` | HMAC for the session cookie. Required in production (32+). |
| `NAILIT_DEMO_LOGIN` | `1` on, `0` off. Unset: on in dev, off in production. |
| `NAILIT_SEED_DEMO` | `1` loads Hot Wired and Cliffs. `./run.sh` sets this. |
| `NAILIT_CHARITY` | Charity display name. Default: Neutral Charity (placeholder). |
| `NAILIT_DATA` | Directory for the default SQLite path and local uploads. |
| `NAILIT_DB` | SQLite file path. Ignored when `DATABASE_URL` is set. |
| `NAILIT_UPLOADS` | `local` or `disabled`. See the defaults below. |
| `NAILIT_REQUIRE_DATABASE_URL` | `1` plus production refuses to boot without `DATABASE_URL`. |
| `NAILIT_PG_DRIVER` | `pg` (default, TCP 5432) or `neon` (Neon's WebSocket driver over 443). |
| `NAILIT_PG_CONNECT_TIMEOUT_MS` | Give up opening a Postgres connection. Default 10000. |
| `NAILIT_PG_QUERY_TIMEOUT_MS` | Client-side limit per query. Default 30000. |
| `NAILIT_CLI_TIMEOUT_MS` | Hard stop for `npm run migrate` / `npm run seed`. Default 120000. |
| `NODE_ENV` | `production` applies the secret, database, and upload rules. |
| `VERCEL` | Set by Vercel. With production, a missing URL does not fall back to SQLite. |

A Neon `postgres://` string works with the `pg` pool on the Node server
runtime. Development uses a labelled dev-only session secret when
`NAILIT_SESSION_SECRET` is unset. Password login and registration stay
available when pick-a-user is off. The charity account id stays
`charity:neutral`. The default display name is
`Neutral Charity (placeholder)`.

`NAILIT_UPLOADS` unset means `local` in development and `disabled` when
`NODE_ENV=production` or `VERCEL` is set. `VERCEL` also defaults uploads to
`disabled`.

There are no hard-coded secrets. Do not commit a filled-in `.env`.

## Postgres locally

Any Postgres 14+ works. The examples use a local, trust-auth server on port
5499 with user `nailit` and two databases: `nailit_dev` for manual runs and
`nailit_test` for the test suite. The app never starts or stops Postgres.
Adjust the URL to your own server.

```bash
export DATABASE_URL=postgres://nailit@127.0.0.1:5499/nailit_dev
npm run migrate
NAILIT_SEED_DEMO=1 npm run seed
NAILIT_SEED_DEMO=1 npm run seed
npm run dev
```

`npm run migrate` and `npm run seed` are idempotent. The second seed reports
that the demo is already present. `npm run seed` prints the database label,
not the connection string.

Unset `DATABASE_URL` before `./run.sh` when you want the SQLite demo. A URL
left in the environment selects Postgres.

## Tests

```bash
npm test
```

That run uses SQLite. Postgres contract suites skip, with a skip name that
says `DATABASE_URL` is not set.

```bash
DATABASE_URL=postgres://nailit@127.0.0.1:5499/nailit_test npm test
```

That run executes the same storage contract against Postgres. Each file gets
its own schema (`search_path`) and drops it when the file finishes, so Vitest
can keep running files in parallel.

Vitest covers the clean-run ladder, Brier scoring and the confident-wrong
queue, the challenge and 48-hour state machine, hidden votes and the
majority rule, and the points ledger (voters never gain, pledges always
leave). The storage contract checks both adapters, including a rolled-back
settlement and an unbalanced append. Pure function tests do not open a
database.

`npm run build` type-checks and builds the Next.js app. It passes with
`DATABASE_URL` unset and with it set. The SQLite driver is loaded only when
the Postgres URL is absent.

## Vercel

Set these in the project environment before the first deploy:

- `DATABASE_URL` — Postgres (Neon's standard connection string is fine).
- `NAILIT_SESSION_SECRET` — 32 characters or more.
- Leave `NAILIT_DEMO_LOGIN` unset so pick-a-user stays off.
- Leave `NAILIT_UPLOADS` unset so file uploads stay off.
- Leave `NAILIT_SEED_DEMO` unset unless you intentionally want the demo rows.

Run `npm run migrate` against that database before the first deploy. The
build does not migrate.

Proof by link still works. File uploads and voice notes do not: the UI says
they are off, and the server actions reject a file instead of writing to the
ephemeral disk. `data/` does not persist on Vercel. A later `UploadStore`
can use Vercel Blob or S3. That adapter is not in this tree.

`pg` is the default driver. `better-sqlite3` is optional, and the server
loads it only when `DATABASE_URL` is unset. See ARCHITECTURE.md.

### Migrating from a restricted network

`sslmode=require` and `channel_binding=require` in the URL are turned into
explicit pg options (verified TLS, SCRAM channel binding), so pg no longer
prints its sslmode deprecation warning.

Some networks (sandboxes, corporate proxies) accept a TCP connection to port
5432 but never forward Postgres traffic. pg then waits for the server's reply.
Migrate and seed now fail after `NAILIT_PG_CONNECT_TIMEOUT_MS` with a clear
error and exit code 1, and stop after `NAILIT_CLI_TIMEOUT_MS` with exit code
2. From such a network, use Neon's WebSocket driver over HTTPS:

```bash
NAILIT_PG_DRIVER=neon npm run migrate
NAILIT_PG_DRIVER=neon NAILIT_SEED_DEMO=1 npm run seed
```

## Demo logins

Pick a name on the sign-in page, or use the password (the first name, lower
case). Pick-a-user is a local demo switch. It does not ask for the password.

| Name | Password | Where to look |
| --- | --- | --- |
| Casey Cole | casey | Hot Wired challenger. Open the shed. |
| Riley Brooks | riley | Backer on both demos. |
| Sam Okonkwo | sam | Backer on both demos. Left a voice note. |
| Jordan Hale | jordan | Voter on Cliffs of Dover. Not a backer. |
| Morgan Ellis | morgan | Cliffs of Dover challenger. |

Seeded challenges:

- [Hot Wired](http://localhost:3100/challenges/ch-hot-wired) (Brent Mason),
  active, with sections, logs, two backers, and a daily summary.
  Shed: `/challenges/ch-hot-wired/practice`.
  Back room: `/challenges/ch-hot-wired/back`.
- [Cliffs of Dover](http://localhost:3100/challenges/ch-cliffs) (Eric Johnson),
  already challenged and in the voting state, so the proof and vote flow can
  be clicked through. Vote: `/challenges/ch-cliffs/vote`.

YouTube ids in the seed are `M2Ufi3C1cy8` (Hot Wired) and `5Nd7EZ3k39s`
(Cliffs of Dover). They need a network. Offline, the shed still shows the
loop times and still logs clean / miss.

## Keyboard shortcuts

On the practice shed, when focus is not in a field:

- `1` / `2` / `3` — call the shot at 50% / 70% / 90%
- `C` or `J` — log a clean run
- `M` or `F` — log a miss

Key repeat is ignored. Call the shot before each run. After a logged run the
shot clears.

Playback speeds are 25%, 50%, 75%, and 100%. The YouTube IFrame API only
accepts those fixed rates (`0.25`, `0.5`, `0.75`, `1`). The selected section
loops from its start to its end. A click button plays a Web Audio beep at
that section's ladder BPM.

## Screenshots

Captured with headless Chromium (Playwright) against `./run.sh` on port 3100,
using the seeded demo data. The YouTube embed loaded because the box had a
network; offline it shows a placeholder and the controls still work.

Practice player (Casey, Hot Wired shed): A/B sections, speeds, Call Your Shot,
Clean/Miss, ladder BPM, Brier, and the confident-wrong queue.

![Practice player](docs/screenshots/player.png)

Backer view (Riley, Hot Wired back room): countdown, pledge, daily summary,
Brier trend, and cheers with voice notes.

![Backer view](docs/screenshots/backer.png)

Proof (Morgan, Cliffs of Dover): proof line, pass criteria, windows, takes,
and the named doubt.

![Proof](docs/screenshots/proof.png)

Vote (Jordan, Cliffs of Dover, after voting Pass): Jordan sees only his own
sealed vote; other ballots and tallies stay sealed until everyone votes or the
window closes.

![Proof and vote](docs/screenshots/proof-vote.png)

## What's stubbed

- No real money, no payment provider, no cash-out. Points are a local ledger.
- Holochain and Unyt are not wired. The domain talks to ports. SQLite is the
  zero-setup adapter. Postgres is selected when `DATABASE_URL` is set. See
  ARCHITECTURE.md.
- Proof takes are trusted. There is no microphone scoring. On a deployment
  with uploads disabled, a take is a link only.
- Voice notes are files on the local disk (MediaRecorder when the browser
  allows a mic, otherwise a file upload). Nothing transcribes them. They are
  unavailable when uploads are disabled.
- Auth is pick-a-user (development, or `NAILIT_DEMO_LOGIN=1`) or a name and a
  scrypt password, with an httpOnly cookie sealed by HMAC. It is not an
  identity provider.
- Invites pick an existing local player. There is no email.
- The daily summary is computed from the practice log. No language model.
- The neutral charity is a configurable name, not an organization with an
  account you can pay.
- The YouTube embed needs the network. The shed keeps working without it.
