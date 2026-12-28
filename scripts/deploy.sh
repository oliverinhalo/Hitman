#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -z "${D1_DATABASE_ID:-}" ]]; then
  echo "Set D1_DATABASE_ID to the Cloudflare D1 database ID first."
  exit 1
fi

sed -i "s/REPLACE_WITH_D1_DATABASE_ID/${D1_DATABASE_ID}/" apps/api/wrangler.toml

npm run db:migrate:remote --workspace=apps/api
npx wrangler r2 bucket create hitman-photos 2>/dev/null || true
npx wrangler secret put INTERNAL_SECRET --config apps/api/wrangler.toml <<< "${INTERNAL_SECRET:?Set INTERNAL_SECRET}"
npx wrangler deploy --config apps/api/wrangler.toml
npm run build --workspace=apps/web
npx wrangler pages deploy apps/web/dist --project-name="${PAGES_PROJECT_NAME:-hitman}"
