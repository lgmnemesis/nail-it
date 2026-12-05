# Nail It

Stake a practice challenge, invite backers, and nail the proof.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## What it does

Nail It is a small web app for staking practice on a deadline. You pick a target (a guitar song, or any challenge you can describe), lock a proof line, record a day-1 baseline, and invite friends as backers. They see a countdown and a daily summary, and they can cheer. They do not see the practice shed.

Points are a local ledger only. Nothing here is money, and nothing is paid out.

## Key features

- Practice shed with section loops, playback speeds, a click track, "call your shot," and clean/miss logging
- Brier scoring and a confident-wrong queue so the hard parts surface first
- Challenge state machine with a 48-hour proof window and hidden votes that reveal on a majority
- Backer room: countdown, pledges, daily summary, cheers, and optional voice notes
- Proof takes as a link, or as a local file when uploads are enabled
- Demo seed (Hot Wired and Cliffs of Dover) so the flows can be clicked through locally
- Pick-a-user sign-in in development, or a name and a scrypt password with an httpOnly session cookie

### Keyboard shortcuts

On the practice shed, when focus is not in a field:

- `1` / `2` / `3` — call the shot at 50% / 70% / 90%
- `C` or `J` — log a clean run
- `M` or `F` — log a miss

Key repeat is ignored. Call the shot before each run. After a logged run the shot clears. Playback speeds are 25%, 50%, 75%, and 100% (the rates the YouTube IFrame API accepts).

## Screenshots

Captured against the seeded demo. The people named in the UI are demo accounts, not real users.

Practice player (Hot Wired shed): A/B sections, speeds, Call Your Shot, Clean/Miss, ladder BPM, Brier, and the confident-wrong queue.

![Practice player](docs/screenshots/player.png)

Backer view (Hot Wired back room): countdown, pledge, daily summary, Brier trend, and cheers with voice notes.

![Backer view](docs/screenshots/backer.png)

Proof (Cliffs of Dover): proof line, pass criteria, windows, takes, and the named doubt.

![Proof](docs/screenshots/proof.png)

Vote (after voting Pass): each voter sees only their own sealed ballot until everyone votes or the window closes.

![Proof and vote](docs/screenshots/proof-vote.png)

## Tech stack

- [Next.js](https://nextjs.org/) 15 (App Router) and React 19
- TypeScript, with a pure domain layer and two storage adapters
- SQLite (`better-sqlite3`, optional) or Postgres (`pg`, or Neon's WebSocket driver)
- Vitest for unit and storage-contract tests
- Prettier

## Quickstart

**Prerequisites:** Node.js and npm. A C toolchain is needed only if you want the local SQLite addon to compile. Postgres 14+ is optional.

### One command

From this directory, with no environment variables:

```bash
./run.sh
```

That installs dependencies when `node_modules` is missing (`npm ci` if the lockfile is present), runs migrations, seeds the demo, and starts the app at <http://localhost:3100>. The script sets `NAILIT_SEED_DEMO=1` itself. SQLite is the zero-setup default. If `DATABASE_URL` is already set, that Postgres database is used instead. `npm run go` is the same script.

### Manual steps

```bash
npm ci
npm run migrate
NAILIT_SEED_DEMO=1 npm run seed
npm run dev
```

`npm run seed` without `NAILIT_SEED_DEMO=1` migrates and then skips the demo rows. Reset the local data and upload folders, then seed again:

```bash
NAILIT_SEED_DEMO=1 npm run seed -- --reset
```

The SQLite file is `data/nailit.db` (gitignored). Local uploads live under `data/proofs`, `data/voice`, and `data/uploads`. The dev server and `npm start` listen on port 3100.

`npm run migrate` and `npm run seed` are idempotent. Seed prints a database label, not the connection string. Unset `DATABASE_URL` before `./run.sh` when you want the SQLite demo.

### Environment variables

Copy `.env.example` and fill in what you need. Nothing in that file is a live secret. `src/server/config.ts` reads these on the server. Use names only; do not commit a filled-in `.env`.

| Variable | What it is for |
| --- | --- |
| `DATABASE_URL` | Postgres URL for the `pg` pool. Unset uses the SQLite file. |
| `NAILIT_SESSION_SECRET` | HMAC key for the session cookie. Required in production (32+ characters). Development uses a labelled dev-only fallback when unset. |
| `NAILIT_DEMO_LOGIN` | `1` shows pick-a-user, `0` hides it. Unset: on in development, off in production. Password login still works. |
| `NAILIT_SEED_DEMO` | `1` loads the Hot Wired and Cliffs demo. `./run.sh` sets this. |
| `NAILIT_CHARITY` | Charity display name. The account id stays `charity:neutral`. Default: Neutral Charity (placeholder). |
| `NAILIT_DATA` | Directory for the default SQLite path and local uploads. |
| `NAILIT_DB` | SQLite file path. Ignored when `DATABASE_URL` is set. |
| `NAILIT_UPLOADS` | `local` or `disabled`. Unset: `local` in development, `disabled` when `NODE_ENV=production` or `VERCEL` is set. |
| `NAILIT_REQUIRE_DATABASE_URL` | `1` in production refuses to boot without `DATABASE_URL`. |
| `NAILIT_PG_DRIVER` | `pg` (default, TCP 5432) or `neon` (Neon's WebSocket driver over 443). |
| `NAILIT_PG_CONNECT_TIMEOUT_MS` | Give up opening a Postgres connection. Default 10000. |
| `NAILIT_PG_QUERY_TIMEOUT_MS` | Client-side limit per query. Default 30000. |
| `NAILIT_CLI_TIMEOUT_MS` | Hard stop for `npm run migrate` / `npm run seed`. Default 120000. |
| `NODE_ENV` | `production` applies the secret, database, and upload rules. |
| `VERCEL` | Set by Vercel. With production, a missing URL does not fall back to SQLite. |

A Neon `postgres://` string works with the `pg` pool on the Node server runtime. `sslmode=require` and `channel_binding=require` in the URL are turned into explicit pg options.

Some networks accept a TCP connection to port 5432 but never forward Postgres traffic. From such a network, use `NAILIT_PG_DRIVER=neon` for migrate and seed.

### Postgres locally

Any Postgres 14+ works. The app never starts or stops Postgres. Adjust the URL to your own server:

```bash
export DATABASE_URL=postgres://nailit@127.0.0.1:5499/nailit_dev
npm run migrate
NAILIT_SEED_DEMO=1 npm run seed
npm run dev
```

### Build and test

```bash
npm run build
npm test
```

`npm test` uses SQLite. Postgres contract suites skip unless `DATABASE_URL` is set. Point it at a dedicated test database to run the same storage contract against Postgres. Each file gets its own schema (`search_path`) and drops it when the file finishes, so Vitest can keep running files in parallel.

Vitest covers the clean-run ladder, Brier scoring and the confident-wrong queue, the challenge and 48-hour state machine, hidden votes and the majority rule, and the points ledger (voters never gain, pledges always leave). Pure function tests do not open a database.

`npm run build` type-checks and builds the Next.js app. It passes with `DATABASE_URL` unset or set. The SQLite driver is loaded only when the Postgres URL is absent.

### Deploy notes (Vercel)

Set `DATABASE_URL` (a Neon standard connection string is fine) and `NAILIT_SESSION_SECRET` (32 characters or more) before the first deploy. Leave `NAILIT_DEMO_LOGIN`, `NAILIT_UPLOADS`, and `NAILIT_SEED_DEMO` unset unless you intentionally want those on. Run `npm run migrate` against that database yourself; the build does not migrate.

Proof by link still works on Vercel. File uploads and voice notes do not: `data/` does not persist, and uploads default to disabled. A later object-storage adapter is not in this tree.

### Demo logins

When the demo is seeded, pick a name on the sign-in page, or use the password (the first name, lower case). Pick-a-user is a local demo switch and does not ask for the password.

| Name | Password | Where to look |
| --- | --- | --- |
| Casey Cole | casey | Hot Wired challenger. Open the shed. |
| Riley Brooks | riley | Backer on both demos. |
| Sam Okonkwo | sam | Backer on both demos. Left a voice note. |
| Jordan Hale | jordan | Voter on Cliffs of Dover. Not a backer. |
| Morgan Ellis | morgan | Cliffs of Dover challenger. |

Seeded challenges at <http://localhost:3100>:

- [Hot Wired](http://localhost:3100/challenges/ch-hot-wired) — active, with sections, logs, two backers, and a daily summary. Shed: `/challenges/ch-hot-wired/practice`. Back room: `/challenges/ch-hot-wired/back`.
- [Cliffs of Dover](http://localhost:3100/challenges/ch-cliffs) — already in the voting state. Vote: `/challenges/ch-cliffs/vote`.

YouTube ids in the seed need a network. Offline, the shed still shows the loop times and still logs clean / miss.

## Project structure

```
src/domain/           Pure rules, async ports, and views (no Next, React, or SQL drivers)
src/adapters/sql/     Shared schema, migrations, repositories, ledger append
src/adapters/sqlite/  better-sqlite3 driver behind the async ports
src/adapters/postgres/  pg pool driver behind the same ports
src/adapters/seed/    Idempotent demo rows
src/adapters/uploads/ Local-disk store, or a disabled store
src/adapters/auth/    scrypt passwords
src/adapters/cli.ts   npm run migrate / npm run seed
src/server/           Config, runtime, sessions, uploads, server actions
src/app/              Routes and pages
src/components/       UI
tests/                Unit tests and a storage contract suite
docs/screenshots/     UI captures used above
ARCHITECTURE.md       Module layout, ports, and adapter selection
```

## How it works

Pages and server actions call `NailItService`. They do not import repositories or database drivers. `getRuntime()` loads config, opens one adapter (Postgres when `DATABASE_URL` is set, otherwise SQLite), migrates, and builds the service.

The long-term target is a Holochain hApp with the ledger behind a port. v1 implements that port in SQL. A boundary test enforces that `src/domain/` does not import Next, React, `pg`, or `better-sqlite3`.

What is still stubbed: no payment provider or cash-out; proof takes are trusted (no microphone scoring); voice notes are local files and are not transcribed; invites pick an existing local player (no email); the daily summary is computed from the practice log, not a language model; the charity is a configurable display name.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the module layout, ports, and production rules.

## Contributing

Issues and pull requests are welcome. Keep the domain layer free of framework and driver imports. Run `npm test` (and `npm run build`) before you open a PR. Do not commit a filled-in `.env` or any secret values.

## License

This project is licensed under the MIT License. Copyright (c) 2026 lgmnemesis. See [LICENSE](LICENSE).
