#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -d node_modules ]]; then
  echo "Installing dependencies..."
  npm ci
fi

mkdir -p data/voice data/proofs data/uploads

# Local SQLite demo. A Postgres DATABASE_URL in the environment still wins.
export NAILIT_SEED_DEMO=1

npm run migrate
npm run seed

echo "Nail It is starting at http://localhost:3100"
exec npm run dev
