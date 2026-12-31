# AGENTS.md

Selah (Daily Bible Challenges): React + Vite frontend, Express/TypeScript server in `server/`, Postgres, Capacitor for iOS and Android.

## Layout
- `App.tsx`, `components/`, `hooks/`, `services/`, `utils/`, `theme/`: frontend
- `server/src/`: API (`server.ts`, `routes/`, `services/`, `db/`, `scheduler.ts`)
- `server/src/migrate.ts`: the only place schema changes go
- `android/`, `ios/`: native Capacitor projects
- `.github/workflows/android-release.yml`: Android release build

## Setup and checks
- Install: `npm ci`
- Dev: `npm run dev` (frontend) and `npm run dev:server` (API)
- Build: `npm run build` (vite build plus the server typecheck). It must pass before you push.
- Frontend typecheck: `npx tsc --noEmit`. There are a few existing errors; don't add new ones.
- Tests: `npm run test:streaks`, plus any `*.test.ts` next to the code you touch (`npx tsx --test <file>`)

## Database
- Add migrations to `server/src/migrate.ts` only. They must be idempotent (`IF NOT EXISTS`, safe to run twice).
- Run with `npm run migrate` after building.
- Never drop or rewrite existing user data in a migration.

## Code rules
- Readings and streaks use the user's local time zone, not server time.
- Keep the iOS, Android and default themes, and light and dark mode, all looking right. Check narrow phone widths (320px).
- Don't change the passkey RP_ID.
- Never commit secrets. They live in `.env` files.

## Git
- Branch off `main` and open a PR. Don't push straight to `main` unless asked.
- Commit as `Isaac Domini <7013557+isaacdomini@users.noreply.github.com>`.
- Keep commit messages short and plain, written like a person would. No AI wording and no Co-authored-by trailers.
- Commit and push often.

## Releases
- Mobile releases come from a `v*` tag on `main`.
- Bump `version` in `package.json`, and `versionName` plus `versionCode` in `android/app/build.gradle`, before tagging. CI doesn't bump them.
- iOS builds on Xcode Cloud (`ios/App/ci_scripts/ci_post_clone.sh`).
