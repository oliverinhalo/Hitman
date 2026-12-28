# HITMAN mobile shell

This is the Capacitor shell for the shared HITMAN web client. Build the web app first, then run `npm run sync --workspace=apps/mobile`. Add the native platforms on a machine with Android Studio and Xcode:

```bash
npx cap add android --workspace=apps/mobile
npx cap add ios --workspace=apps/mobile
npm run sync --workspace=apps/mobile
npm run open:android --workspace=apps/mobile
npm run open:ios --workspace=apps/mobile
```
