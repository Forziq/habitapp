# Habit

A self-hosted, single-user habit tracker and task planner (PWA).

## Screenshots

Screenshots coming soon.

<!-- ![Today view](docs/screenshots/today.png) -->

## Features

- Habits with streaks and a history grid
- Today view, with the day ending at a configurable hour (default 04:00)
- Tasks with lists, due dates and reminders
- Password and passkey login (WebAuthn)
- Web push reminders: morning summary, evening nudge, and per-habit and per-task reminders
- Subscribable calendar (ICS) feed of tasks
- JSON export of all data
- Installable PWA
- All dates and times in Europe/Dublin

## Stack

- Next.js (App Router, Server Actions) and TypeScript
- Tailwind CSS
- Drizzle ORM with SQLite (better-sqlite3, WAL mode)
- argon2 for password hashing, SimpleWebAuthn for passkeys
- web-push for reminders
- Zod for validation
- Vitest for unit tests, Playwright for end-to-end tests

## Architecture

- One small Linux VM runs the app with Docker Compose.
- The app container runs the Next.js standalone build. Caddy sits in front of it and provides automatic HTTPS.
- The SQLite database lives on a mounted volume.
- An in-process scheduler sends reminders.
- A nightly online backup copies the database to cloud blob storage, where a lifecycle rule keeps 30 days. A restore script is included.
- CI runs the tests, builds an image to GHCR and deploys over SSH with a health check.

## Local development

```bash
npm i
cp .env.example .env.local
```

Edit `.env.local`:

- `SESSION_SECRET`: `openssl rand -base64 48`
- VAPID keys (optional, for push): `npx web-push generate-vapid-keys`

Then run:

```bash
npm run db:migrate
npm run set-password
npm run dev
```

Open http://localhost:3000.

## Tests

```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

## Deploy

Pushing to `main` runs the tests, builds the Docker image and deploys it to the VM. See `.github/workflows/deploy.yml` and the `deploy/` folder.

The workflow needs GitHub Actions secrets for the SSH host, user, private key and known hosts. The VM keeps its runtime settings in a `.env` file next to the Compose file.

## Licence

MIT, see LICENSE.
