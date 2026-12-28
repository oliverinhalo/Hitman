# HITMAN

HITMAN is a location-based social deduction game for groups of friends. Each day, eligible players inside the configured play area are assigned roles. Hunters try to capture a verified photo of a target; targets can catch hunters. At the end of the round, the target verifies the circled photos.

The web app is a responsive PWA-style client. The API is a Cloudflare Worker using D1, R2 and Durable Objects. The same API is ready to be wrapped with Capacitor for Android and iOS.

## Stack

- React + Vite frontend, deployed to Cloudflare Pages.
- Hono TypeScript Worker API.
- Cloudflare D1 for accounts, groups, rounds, submissions, catches and stats.
- Cloudflare R2 for private photo storage.
- Durable Objects for group live-location WebSockets.
- Cron trigger for round settlement.

## Local development

```bash
cd /absolute/path/to/Hitman
npm install
npm run db:migrate
npm run dev:api
```

In another shell:

```bash
cd /absolute/path/to/Hitman
VITE_API_URL=http://localhost:8787 npm run dev
```

Set `INTERNAL_SECRET` in `apps/api/wrangler.toml` for local Durable Object calls. Do not use the example value in production.

## Cloudflare setup

Create the resources:

```bash
npx wrangler d1 create hitman-db
npx wrangler r2 bucket create hitman-photos
npx wrangler pages project create hitman
```

Copy the D1 database ID into `apps/api/wrangler.toml`, set a random internal secret, then deploy:

```bash
export D1_DATABASE_ID="your-d1-id"
export INTERNAL_SECRET="$(openssl rand -hex 32)"
export PAGES_PROJECT_NAME="hitman"
npm run deploy
```

For production, set `VITE_API_URL` to the deployed Worker URL when building Pages, or put Pages and the Worker behind the same custom domain.

## GitHub / Cloudflare CI

The repository includes GitHub Actions:

- `Verify HITMAN` runs on pull requests and pushes.
- `Deploy HITMAN API` deploys the Worker, creates/reuses the D1 database and R2 bucket, applies migrations, and deploys the API on every `main` push that changes `apps/api`.
- The Worker deployment serves the frontend at the custom domain and the workflow also publishes a Pages mirror.

In the Pages project, use:

```text
Root directory: /
Build command: npm run build --workspace=apps/web
Build output directory: apps/web/dist
Node version: 24
```

The Worker workflow requires two GitHub repository secrets: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. The token needs Workers Scripts, D1, R2 and Pages permissions. The workflow generates and rotates `INTERNAL_SECRET` automatically; it is never stored in GitHub or the repository.

## Game modes

- **Hitman** — one target, everyone else hunts.
- **Terrorists vs Counter-Terrorists** — team protection and elimination.
- **Hostage** — protectors versus interceptors.
- **Ghost Protocol** — delayed target signal and higher stakes.
- **Most Wanted** — three simultaneous targets.

## Safety and trust model

Location is only shared within a current group and active round. The server checks play-area membership, exclude zones, GPS accuracy, target recency and distance before accepting a photo or catch. Photos are private R2 objects and only visible to the submitting hunter, the target, or the group owner. The app should only be used by consenting adults or with appropriate guardian supervision; it is not designed for stalking or real-world pursuit of unwilling people.
