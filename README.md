# Habit

A self-hosted, single-user habit tracker and task planner (PWA).

## Screenshots

Screenshots coming soon.

<!-- ![Today view](docs/screenshots/today.png) -->

## Features

- Habits with streaks, completion rates, per-day charts and a 12-week history you can correct
- Today view with the day's progress, ending at a configurable hour (default 04:00)
- Quick add in plain English: `Hand in essay fri 3pm #college !high remind 1h`
- Repeating tasks, checklists, and templates that add a set of tasks from a start date
- Tasks with lists, due dates and reminders; on desktop a side panel that saves as you type and keyboard shortcuts
- Search or add from anywhere (⌘K)
- Phone and desktop layouts, light, dark and true black themes, accent colours and a calm motion setting
- Password and passkey login (WebAuthn)
- Web push reminders: morning summary, evening nudge, and per-habit and per-task reminders
- Subscribable calendar (ICS) feed of tasks
- Two-way sync with Apple Reminders (CalDAV): tick, edit, add and delete tasks there, and tick today's habits
- JSON export of all data
- REST API and MCP server (for Claude on the web, phone and desktop, and Claude Code), with sign-in (OAuth), access tokens and an activity log
- Installable PWA
- All dates and times in Europe/Dublin

## Stack

- Next.js (App Router, Server Actions) and TypeScript
- Tailwind CSS
- Drizzle ORM with SQLite (better-sqlite3, WAL mode)
- argon2 for password hashing, SimpleWebAuthn for passkeys
- web-push for reminders
- Zod for validation, and as the source of the OpenAPI document and the MCP tool schemas
- The official MCP TypeScript SDK
- Vitest for unit and integration tests, Playwright for end-to-end tests

## Architecture

- One small Linux VM runs the app with Docker Compose.
- The app container runs the Next.js standalone build. Caddy sits in front of it and provides automatic HTTPS.
- The SQLite database lives on a mounted volume.
- Business logic lives in `src/server/services`. Server actions, the REST API and the MCP tools are thin wrappers around it.
- Every API operation is defined once in `src/server/api/operations.ts`; the REST routes, the OpenAPI document and the MCP tools all come from that list.
- An in-process scheduler sends reminders.
- A nightly online backup copies the database to cloud blob storage, where a lifecycle rule keeps 30 days. A restore script is included.
- CI runs the tests, builds an image to GHCR and deploys over SSH with a health check.

## API and MCP

Create a token in Settings → Integrations. A token is either read-only or read and write, is shown once, and can be revoked at any time. Each token may make 120 requests a minute.

REST, under `/api/v1` (described by `/api/v1/openapi.json`):

```bash
curl https://your-host/api/v1/today -H "Authorization: Bearer $HABIT_TOKEN"

curl https://your-host/api/v1/tasks \
  -H "Authorization: Bearer $HABIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "Book dentist", "dueDate": "2026-12-20", "priority": 2}'
```

| Endpoint | What it does |
| --- | --- |
| `GET /today` | Today's habits, overdue tasks and tasks due today |
| `GET` `POST /habits`, `PATCH /habits/{id}` | List, create and change habits |
| `POST /habits/{id}/archive` | Archive a habit, or restore it with `{"archived": false}` |
| `PUT /habits/{id}/logs/{date}` | Set a habit's value for a day |
| `GET` `POST /tasks`, `PATCH` `DELETE /tasks/{id}` | List (with filters), add, change and delete tasks |
| `POST /tasks/{id}/complete`, `POST /tasks/{id}/reopen` | Complete or reopen a task |
| `POST /tasks/quick` | Add a task from one line of plain English |
| `POST /tasks/bulk` | Add up to 200 tasks, all or none |
| `GET /lists` | Task lists |
| `GET /templates`, `POST /templates/{id}/apply` | Task templates, and adding one's tasks from a start date |

Errors look like `{"error": {"code": "not_found", "message": "Unknown task."}}`.

The MCP server is at `/mcp` (Streamable HTTP, stateless).

**Claude (web, desktop, phone):** add a custom connector with the URL `https://your-host/mcp`, sign in and choose read only, or read and write.

**Claude Code** takes one of the tokens above:

```bash
claude mcp add --transport http habit https://your-host/mcp --header "Authorization: Bearer $HABIT_TOKEN"
```

Signing in is OAuth 2.1 for the one account: the app is its own authorisation server, with PKCE (S256), client ID metadata documents or dynamic registration, access tokens that last an hour and refresh tokens that work once and last 30 days. Only apps on the hosts in `OAUTH_REDIRECT_HOSTS` (Claude's by default) can connect, and the tokens only work on `/mcp`. Connected apps are listed in Settings → Integrations, where you can cut them off.

Read-only tokens only see the tools that read. Nothing can be permanently deleted through the API or MCP, and every change is listed in Settings → Activity.

## Apple Reminders

The app is a small CalDAV server at `/dav/`, with each list as a list of reminders. Create an app password in Settings → Integrations, then add a CalDAV account with your host as the server, any user name, and that password. An app password only works for Reminders and can be revoked at any time.

- Title, notes, due date and time, priority and completion go both ways. If both sides changed, the later change wins.
- The app looks after repeats (completing one adds the next), notifications and the lists themselves. A checklist shows as text in the notes.
- Deletes are soft, and every change made in Reminders is listed in Settings → Activity.
- "Habits today" is an optional list of today's habits. Habits with a number to reach stay in the app.

The protocol is in `src/server/dav`, the sync in `src/server/services/reminders.ts`. The requests come in through a Pages Router API route because App Router route handlers don't accept WebDAV methods.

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
