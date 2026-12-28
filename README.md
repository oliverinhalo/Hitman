# HITMAN

HITMAN is a live, location-based social deduction game for consenting groups of friends.

Each day, players inside the configured play area are assigned roles. Hunters try to take a photo of the target without being caught. The server checks the play area, exclude zones, GPS accuracy, target recency and distance. At the end of the round, the target reviews the circled photos and confirms whether they are in the image.

## Live

- **Web app:** https://hitman.jacoblevy.co.uk/
- **Pages mirror:** https://hitman-519.pages.dev/
- **API health:** https://hitman.jacoblevy.co.uk/api/health
- **Releases:** https://github.com/oliverinhalo/Hitman/releases

The custom domain is served by a Cloudflare Worker that serves both the API and the built frontend. Cloudflare Pages receives a mirror deployment on every successful `main` deployment.

## Included

- Account registration and login.
- Friend groups with invite codes.
- Live GPS location rooms over Durable Objects.
- Configurable play area: Manchester, Sale, London, Birmingham, Leeds, small town or custom radius.
- Circle and polygon exclude zones, such as schools.
- GPS-verified photo submissions within the configured radius.
- Target photo review and approval/rejection.
- Catch mechanics with GPS range checks.
- Persistent scores, streaks, round history and leaderboards.
- Modes: Hitman, Terrorists vs Counter-Terrorists, Hostage, Ghost Protocol and Most Wanted.
- Responsive web client and Capacitor Android/iOS shell.
- Android APK releases are built by GitHub Actions and attached to every `main` release.

## Deployment

Push to `main`. GitHub Actions automatically:

1. Runs API and frontend TypeScript checks.
2. Builds the frontend.
3. Finds or creates the D1 database and R2 bucket.
4. Applies D1 migrations.
5. Deploys the Worker, Durable Object and bundled frontend.
6. Publishes the same frontend bundle to Pages.

Required GitHub repository secrets:

```text
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_API_TOKEN
```

The API token needs permission to manage Workers, D1, R2 and Pages. No database ID, R2 access key or runtime secret belongs in the repository. The workflow generates the runtime internal secret during deployment.

## Local development

```bash
git clone https://github.com/oliverinhalo/Hitman.git
cd Hitman
npm ci
cp apps/api/.dev.vars.example apps/api/.dev.vars
npm run db:migrate
```

Start the API:

```bash
npm run dev:api
```

In another terminal, start the web app:

```bash
VITE_API_URL=http://localhost:8787 npm run dev
```

## Android app

The Android app is a native Capacitor shell around the live web client. It loads `https://hitman.jacoblevy.co.uk` directly, so gameplay and UI fixes reach installed apps automatically without waiting for a new APK. Native Android changes still require a new APK.

Download the latest APK from:

https://github.com/oliverinhalo/Hitman/releases/latest

The web client is shared with the Capacitor shell:

```bash
npm run build:mobile
npx cap add android --workspace=apps/mobile
npx cap add ios --workspace=apps/mobile
npx cap open android --workspace=apps/mobile
npx cap open ios --workspace=apps/mobile
```

Android Studio is required for Android APK/AAB builds. Xcode is required for iOS builds.

## Safety

Use HITMAN only with people who have explicitly agreed to participate. It is designed for consenting game groups, not for tracking or pursuing unwilling people. Location is only shared within the current group and active round. Photos are private R2 objects and are only visible to the submitting hunter, the target and the group owner.
