#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

npm run build --workspace=apps/web

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" || -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
  echo "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or use GitHub Actions."
  exit 1
fi

npm run db:migrate:remote --workspace=apps/api
npx wrangler deploy --config apps/api/wrangler.toml \
  --var "INTERNAL_SECRET:${INTERNAL_SECRET_RUNTIME:-$(openssl rand -hex 32)}"
npx wrangler pages deploy apps/web/dist --project-name="${PAGES_PROJECT_NAME:-hitman}" --branch=main
