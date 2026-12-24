# Life OS

A self-hosted, single-user habit tracker and task planner (PWA).

## Screenshots

Screenshots coming soon.

<!-- ![Today view](docs/screenshots/today.png) -->

## Features

- Habits with streaks, completion rates, per-day charts and a 12-week history you can correct
- Tick, count, timed (with a timer that keeps running on the server) and quit habits; daily, chosen days or a number of times a week
- Skip a day (once a week) or pause a habit without breaking its streak, a note per day, an optional daily mood, and a late "streak at risk" reminder
- Today as a cockpit: your day on a timeline, a Top 3 that follows your energy and your habits side by side, and what's next. Before noon it leads with the night and the day's classes. The day ends at a configurable hour (default 04:00)
- A wind-down for the evening in five skippable steps: habits, a three-line journal, the inbox, tomorrow's Top 3 and bedtime
- Quick add in plain English: `Hand in essay fri 3pm #college !high remind 1h`
- Repeating tasks, checklists, and templates that add a set of tasks from a start date
- College timetable: weekly classes with odd, even or numbered weeks, changed for one week or from now on, and imported from CSV, JSON or by Claude
- Or let the timetable follow the college's calendar link: it updates by itself, keeps your own changes, and shows what changed side by side
- Other calendars (Google, iCloud and the like) shown read-only on Today and in Upcoming through their private iCal link
- Tasks with lists, due dates and reminders; on desktop a side panel that saves as you type and keyboard shortcuts
- Search or add from anywhere (⌘K)
- Phone and desktop layouts, light, dark and true black themes, an accent colour of your own and a calm motion setting
- Password and passkey login (WebAuthn)
- Web push reminders: morning summary, evening nudge, and per-habit and per-task reminders
- Subscribable calendar (ICS) feed of tasks and classes
- Two-way sync with Apple Reminders (CalDAV): tick, edit, add and delete tasks there, and tick today's habits
- JSON export of all data
- Trading journal for futures and forex: days with a session plan, planned trades (taken or not), trades with screenshots, tags and rules, a wrap-up, CSV import, stats, a position size calculator for forex and gold, a prop firm account's distance to its loss limits and target, practice evaluations that play a firm's rules with paper trades, and reviews by Claude kept apart from your own notes
- Solana trades in the same journal: give it a wallet's public address and it works out every Pump.fun and PumpSwap position from the chain, with fees, results in SOL and euro, and your notes kept through every rebuild
- Goals for a year or a month that fill themselves from habits, tasks, trades, money or workouts, with the pace to keep and the month's goal on Today
- Weekly and monthly reviews from what you logged: habits, tasks, trading, money, sleep and energy, patterns found by plain rules, then a day for next week's tasks or one thing to change
- Wrapped: a year from December on, or any month, as a few full-screen cards with one figure each: best month, longest streak, workouts, goals, trading, money by list, best rated titles and lessons
- Films, shows, books and games: a backlog, what you're at, and stars and one line for what's done. Details and covers from Wikipedia, TVmaze and Open Library, no keys needed
- Books with a reading log: a habit or task can be about a book, and each tick then asks what you read and keeps your words with it, where search and Claude can find them
- People: who someone is, facts, birthdays (on Today three days before) and gift ideas. Search finds them by any word, its other endings, a typo or a group's other names, and Claude can ask several ways at once
- Brain: ideas, lessons and memories, linked to trades, tasks, people or anything else. A lesson can be made from a trade's comment, a review or a stuck task, and one comes back on Today every so often. Claude can draft a lesson, take an idea further or suggest links, and nothing is added until you accept it
- Body: a week of sleep, steps and workouts from Apple Health beside the week before
- Grades: what counts towards each college module, the average so far and what the exam needs for the grade you aim for
- Money: expenses and income in lists you name yourself, subscriptions that add themselves and remind you two days before, and an export per list as CSV or a PDF summary
- Optional: a button that does a queued AI job through OpenRouter instead, and pasted text turned into tasks you check first. Off by default, with a monthly spending limit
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
- node-ical for reading other calendars
- Sentry for error reports (optional)
- Vitest for unit and integration tests, Playwright for end-to-end tests

## Architecture

- One small Linux VM runs the app with Docker Compose.
- The app container runs the Next.js standalone build. Caddy sits in front of it and provides automatic HTTPS.
- The SQLite database lives on a mounted volume.
- Business logic lives in `src/server/services`. Server actions, the REST API and the MCP tools are thin wrappers around it.
- Every API operation is defined once in `src/server/api/operations.ts`; the REST routes, the OpenAPI document and the MCP tools all come from that list.
- An in-process scheduler sends reminders and fetches the connected calendars every half hour.
- A nightly online backup copies the database to cloud blob storage, where a lifecycle rule keeps 30 days. A restore script is included.
- CI runs the tests on every pull request and before each deploy, builds an image to GHCR and deploys over SSH with a health check. Dependabot opens weekly update pull requests; nothing merges by itself.
- Errors go to Sentry when a DSN is set at build time. The browser sends them through the app's own server (a tunnel), and both sides leave out IP addresses, cookies, headers, bodies, query strings and anything that looks like a token or email address.

## Design

The look, its rules and where they live in the code: [docs/design.md](docs/design.md).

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
| `PUT /habits/{id}/skips/{date}`, `POST /habits/{id}/pause` | Skip a day, or pause until a date |
| `PUT /habits/{id}/notes/{date}` | One line about a day |
| `POST /habits/{id}/timer/start`, `.../timer/stop` | Time a timed habit |
| `POST /habits/{id}/slips` | Log a slip of a quit habit |
| `PUT /moods/{date}` | The day's mood, 1 to 5 |
| `GET` `POST /tasks`, `PATCH` `DELETE /tasks/{id}` | List (with filters), add, change and delete tasks |
| `POST /tasks/{id}/complete`, `POST /tasks/{id}/reopen` | Complete or reopen a task |
| `POST /tasks/quick` | Add a task from one line of plain English |
| `POST /tasks/bulk` | Add up to 200 tasks, all or none |
| `GET /lists` | Task lists |
| `GET` `POST /classes`, `PATCH` `DELETE /classes/{id}` | The timetable: classes per day, and the weekly classes behind them |
| `POST /classes/{id}/cancel` | Cancel a class for one week, or put it back |
| `POST /classes/import` | Add up to 100 weekly classes, all or none |
| `GET` `POST` `DELETE /timetable-link`, `POST /timetable-link/refresh` | The calendar link the timetable follows |
| `GET` `POST /timetable-link/changes` | What the link changed, and which versions to keep |
| `GET /events`, `GET` `POST /calendars`, `PATCH` `DELETE /calendars/{id}` | Events from connected calendars, and the calendars |
| `GET` `PUT /top3` | A day's Top 3 |
| `GET` `POST /journal` | The three-line journal |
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

## Timetable

A class repeats every week between its first and last day. Changing it asks whether that's for this week only (a one-off exception) or from now on (the class ends the day before and a new one starts, so past weeks stay as they were).

Import it under Classes → Import, with a preview first, or give it to Claude and ask it to call `import_timetable`. Importing the same timetable twice adds nothing.

**CSV** (commas, semicolons or tabs), with a line of column names first:

```csv
module_code,title,kind,room,weekday,start,end,valid_from,valid_until,weeks,excluded_dates
CMPU2007,Databases,lecture,A-101,Mon,09:00,11:00,2027-01-25,2027-04-30,all,2027-02-01
CMPU2007,Databases,lab,B-204,Wed,14:00,16:00,2027-01-25,2027-04-30,"1-6, 8-13",
```

**JSON**, which is also the body of `POST /api/v1/classes/import`. Dates next to `classes` apply to every class without its own:

```json
{
  "validFrom": "2027-01-25",
  "validUntil": "2027-04-30",
  "excludedDates": ["2027-02-01"],
  "classes": [
    { "moduleCode": "CMPU2007", "title": "Databases", "kind": "lecture", "room": "A-101", "weekday": "monday", "start": "09:00", "end": "11:00" },
    { "moduleCode": "CMPU2007", "title": "Databases", "kind": "lab", "room": "B-204", "weekday": "wednesday", "start": "14:00", "end": "16:00", "weeks": [1, 2, 3, 4, 5, 6, 8] }
  ]
}
```

| Field | CSV column | What it holds |
| --- | --- | --- |
| `title`, `weekday`, `start`, `end` | the same | Required. Times are HH:MM |
| `moduleCode`, `room`, `lecturer` | `module_code`, `room`, `lecturer` | Optional text |
| `kind` | `kind` | `lecture` (default), `lab`, `tutorial` or `other` |
| `validFrom`, `validUntil` | `valid_from`, `valid_until` | First and last day, YYYY-MM-DD. Today and no end if left out |
| `weeks`, `weekRule` | `weeks` | CSV: `all`, `odd`, `even` or numbers such as `1-6, 8`. JSON: `weeks` is a list of numbers, `weekRule` is `all`, `odd` or `even` |
| `weekOne` | `week_one` | Any day of week 1, if that isn't the week of the first day |
| `excludedDates` | `excluded_dates` | Days without the class |
| `colour` | `colour` | `lagoon`, `cobalt`, `violet`, `berry` or `slate`. One per module if left out |

### From a calendar link

Under Classes → Import, paste the timetable's iCal link. Its dated events become weekly classes: what repeats at the same time and in the same room is one class, and a stray week becomes a one-week change. The lecturer comes from a `Staff:` or `Lecturer:` line in the description. Module, type and room are read from texts such as `CMPU 2007(10001C)/Databases/Lec/Sem1`, `CMPU2007 Databases - Lecture` or `Databases (Lab)`. If events carry a `Week Range: 4-16`, the app counts weeks the same way.

The link is read every half hour. Only classes still to come are compared, and each update is a three-way comparison for every week: what the link said, what it says now, and what the timetable has.

- What you haven't changed follows the link straight away, in the app and in the calendar feed.
- What you have changed stays, until you choose the link's version.
- The next time you open the app, everything that changed is shown as Current and New, and you pick one for each. A version you turned down isn't asked about again unless the link changes once more.
- A link that fails or is suddenly empty changes nothing.

The link is stored like those of other calendars, below. Disconnecting keeps the classes or takes them off from that day on.

## Other calendars

Add a calendar's private iCal link in Settings → Calendar. The server reads it every half hour and keeps about three months of events. The link is encrypted in the database with a key derived from `SESSION_SECRET` (so after changing that secret, add the calendars again), and never shown or returned again. It's only fetched over https from public addresses, with limits on size and time.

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
- `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` (optional): then switch it on in Settings → AI. What a job needs is sent to OpenRouter when you press its button, never by itself. The tests use a fake server and need no key
- `HELIUS_API_KEY` (optional): reads your Solana wallet every morning at 07:00 and on "Sync now". Only the public address is used. SOL prices in euro come from Coinbase's public market data. The test wallet is made up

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

Error reports are optional: set the secrets `SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`, and the image is built with the DSN and uploads its source maps. Without them nothing is sent anywhere.

## Licence

MIT, see LICENSE.
