# Life OS

One app for the things I'd otherwise forget: habits, tasks, college, sleep, trading, money, people and ideas. It's self-hosted, built for one user, installs on a phone, and Claude can read and write all of it through an MCP server.

**[Open the demo](https://demolifeos.egorgrigorciuc.dev)**: no account needed. Everything in it is made up, you can change what you like, and it's reset every night at 04:00.

![Today: the day on a timeline, the Top 3 and the habits side by side](docs/screenshots/today.webp)

| | |
| --- | --- |
| ![The futures and forex journal: today's session, the month's result and Claude's review](docs/screenshots/trading.webp) | ![The Solana side: a month of quick trades, each a dot on the line](docs/screenshots/solana.webp) |

| Money | Brain | People | Goals | Wrapped |
| --- | --- | --- | --- | --- |
| ![Spending in a month against the month before](docs/screenshots/money.webp) | ![A lesson worth remembering, and what waits to be looked at](docs/screenshots/brain.webp) | ![People, with the birthdays coming up](docs/screenshots/people.webp) | ![The month's goal and how far along it is](docs/screenshots/goals.webp) | ![The first card of the year in highlights](docs/screenshots/wrapped.webp) |

The screenshots come from the demo.

## What it does

Something is logged once and shows up wherever it matters: a workout ticked as a habit also counts in Body, in a goal and in the week's review.

### Today
- A cockpit: your day on a timeline, your Top 3, your habits and what's next. Before noon it leads with the night and the day's classes. The day ends at an hour you choose (default 04:00)
- Capture from any screen, and an inbox to sort later

### Track
- **Habits:** tick, count, timed and quit habits, daily, on chosen days or a number of times a week. Streaks, a 12-week history you can correct, skips and pauses that don't break a streak. Two habits can share one streak, where doing either is enough
- **Tasks:** lists, due dates, reminders, repeats, checklists and templates. Quick add takes plain English: `Hand in essay fri 3pm #college !high remind 1h`
- **Classes and grades:** a timetable with odd, even or numbered weeks that can follow the college's calendar link, and what the exam needs for the grade you aim for
- **Sleep and body:** a shortcut that offers two bedtime alarms on whole sleep cycles, then a week of sleep, steps and workouts beside the week before, from Apple Health or estimated from the alarm
- **Trading, futures and forex:** session plans, planned trades, screenshots, rules, news, statistics and a position size calculator. What each mistake came to is ranked, a playbook says what has to be there before a setup is taken, the rule about following it marks itself, charts can be drawn on, forex trades show the candles they were taken on, and live trades come in from MetaTrader 5 by themselves. It also shows how far a prop firm account is from its limits, and practice evaluations play a firm's rules with paper trades. Results can stay quiet: rules or R before money, no green and red, and figures that tell skill from luck, each with its own switch. On a market day, balances and results can wait until the wrap-up is saved, while limits still warn. On days the market is closed it turns into a study desk: the next video of a YouTube playlist, which plays beside notes that keep their moment, the next day's plan and a trade to look at again
- **Trading, Solana:** from a wallet's public address it works out every Pump.fun and PumpSwap position on the chain, with fees and results in SOL and euro. Your notes stay through every rebuild
- **Money:** expenses and income in lists you name yourself, bank statement import, subscriptions that remind you before they renew, the profit from reselling and trading with a goal for it, and an export as CSV or PDF
- **Parcels:** what's on its way and when it comes, with the journey so far. Statuses come in by themselves through 17TRACK, and a parcel without a number is kept by hand. Today shows what may arrive that day, and a notification comes only when one is out for delivery or needs you

### Brain
- Ideas, lessons and memories, linked to trades, tasks, people or anything else. Ideas have categories of your own. One lesson comes back on Today every so often
- People: facts, birthdays and gift ideas, found by any word, a typo or a group's other names
- Films, shows, books and games, with a reading log that asks what you read when you tick the habit
- Collections with a watch order, what's next and the hours left, and themes that fill themselves by genre. Posters and running times come by themselves, and a title's page takes its poster's colours, with what floats in the poster drawn round it by Claude
- Pages designed in a chat: Claude writes a collection's page to a fixed standard, and it runs in a locked frame without cookies, storage or network, with the app's own page behind it if it breaks
- Perfumes: a cabinet of drawn bottles in the real ones' colours, and a page for each that takes its colours from its notes and says in plain words what it smells like. A quick check shows how well one you don't have fits your taste, from your own stars. Claude says when to wear each one and, asked for a suggestion, starts with what you own nothing good for

### Grow
- Goals for a month, a year or several years. They fill themselves from habits, tasks, trades, money or workouts, or from steps of your own, and a big goal can hold smaller ones
- Countdowns to the second, on Today and as an iPhone Home Screen widget
- Weekly and monthly reviews from what you logged, with patterns found by plain rules, and a quarterly one that Claude asks in a chat
- Wrapped: a year or a month as a few full-screen cards

### Around it
- Light, dark and true black themes, an accent colour of your own, a background that is drawn anew for every page, two ways for pages to change and a calm motion setting, on phone and desktop
- Password and passkey login, web push reminders (each says why it was sent) and a JSON export of everything
- Two-way sync with Apple Reminders (CalDAV), a calendar feed to subscribe to (tasks, classes, birthdays and countdowns), and other calendars shown read-only
- A REST API, an MCP server and an activity log of every change made through them

## Stack

- Next.js (App Router, Server Actions) and TypeScript
- Tailwind CSS
- Drizzle ORM with SQLite (better-sqlite3, WAL mode, FTS5 for search)
- argon2 for password hashing, SimpleWebAuthn for passkeys
- web-push for reminders
- Zod for validation, and as the source of the OpenAPI document and the MCP tool schemas
- The official MCP TypeScript SDK
- node-ical for reading other calendars
- Free public databases without a key, for details that are looked up: Open Library, TVmaze, Wikipedia, and for perfumes [ScentVerdict](https://scentverdict.com) (through its MCP server) and [Scento](https://www.scento.com)
- With a free key of your own, all optional: Helius (Solana transactions), the YouTube Data API (a playlist's videos), Massive (forex candles), 17TRACK (parcels) and TMDB (films and shows; this application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB)
- Sentry for error reports (optional)
- Vitest for unit and integration tests, Playwright for end-to-end and visual tests, axe and Lighthouse in CI

## Architecture

- One small Linux VM runs the app with Docker Compose.
- The app container runs the Next.js standalone build. Caddy sits in front of it and provides automatic HTTPS.
- The SQLite database lives on a mounted volume.
- Business logic lives in `src/server/services`. Server actions, the REST API and the MCP tools are thin wrappers around it.
- Every API operation is defined once in `src/server/api/operations.ts`; the REST routes, the OpenAPI document and the MCP tools all come from that list.
- The public demo is a second container from the same image. It has no keys, no share in the app's files and a network without a way out, and only Caddy can reach it. A script fills it with made-up data on every start, and it starts again every night at 04:00.
- An in-process scheduler sends reminders and fetches the connected calendars every half hour.
- A nightly online backup copies the database to cloud blob storage, where a lifecycle rule keeps 30 days. A restore script is included.
- CI runs the tests on every pull request and before each deploy (a small change skips the browser tests, until small ones add up to a big one), builds an image to GHCR and deploys over SSH with a health check. Dependabot opens weekly update pull requests; nothing merges by itself.
- Errors go to Sentry when a DSN is set at build time. The browser sends them through the app's own server (a tunnel), and both sides leave out IP addresses, cookies, headers, bodies, query strings and anything that looks like a token or email address.

## Design

The look, its rules and where they live in the code: [docs/design.md](docs/design.md).

## How the MCP server works

The server is at `/mcp` (Streamable HTTP, stateless). Every operation is defined once in `src/server/api/operations.ts`: a name, a description, a Zod schema for what goes in and comes out, and the service it calls. That one list becomes the 176 MCP tools, the REST routes and the OpenAPI document, so they can't drift apart.

- **Access:** a token is read-only, or read and write. Read-only tokens don't see the tools that write. Each module (habits, money, people and so on) has its own switch in Settings, and a tool of a module that's off says so.
- **A short list:** every tool's schema goes into each chat, so the list stays under 150,000 characters (a test counts it). A long input, like a prop firm's rules, is explained by the tool that reads it.
- **Search first:** tools that look for something return one short line per result. Claude then asks for the one record it needs.
- **Nothing runs by itself:** pressing "Ask Claude" puts a job in a queue. Claude picks it up when you ask it to (`list_ai_queue`, `get_ai_job`, `complete_ai_job`). What it writes is stored apart from your own words and labelled.
- **Nothing is lost:** tools can't delete anything for good, and each change is listed in Settings → Activity.

**Claude (web, desktop, phone):** add a custom connector with the URL `https://your-host/mcp`, sign in and choose read only, or read and write.

**Claude Code** takes a token from Settings → Integrations:

```bash
claude mcp add --transport http habit https://your-host/mcp --header "Authorization: Bearer $HABIT_TOKEN"
```

Signing in is OAuth 2.1 for the one account: the app is its own authorisation server, with PKCE (S256), client ID metadata documents or dynamic registration, access tokens that last an hour and refresh tokens that work once and last 30 days. Only apps on the hosts in `OAUTH_REDIRECT_HOSTS` (Claude's by default) can connect, and the tokens only work on `/mcp`. Connected apps are listed in Settings → Integrations, where you can cut them off.

## REST API

The same operations under `/api/v1`, described by `/api/v1/openapi.json`. Tokens come from Settings → Integrations, are shown once and can be revoked at any time. Each may make 120 requests a minute.

```bash
curl https://your-host/api/v1/today -H "Authorization: Bearer $HABIT_TOKEN"

curl https://your-host/api/v1/tasks \
  -H "Authorization: Bearer $HABIT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "Book dentist", "dueDate": "2026-12-20", "priority": 2}'
```

Errors look like `{"error": {"code": "not_found", "message": "Unknown task."}}`.

## Timetable

A class repeats every week between its first and last day. Changing it asks whether that's for this week only (a one-off exception) or from now on (the class ends the day before and a new one starts, so past weeks stay as they were).

Import it under Classes → Import, with a preview first, or give it to Claude and ask it to call `import_timetable`. Importing the same timetable twice adds nothing.

**CSV** (commas, semicolons or tabs), with a line of column names first:

```csv
module_code,title,kind,room,weekday,start,end,valid_from,valid_until,weeks,excluded_dates
COMP2007,Databases,lecture,A-101,Mon,09:00,11:00,2027-01-25,2027-04-30,all,2027-02-01
COMP2007,Databases,lab,B-204,Wed,14:00,16:00,2027-01-25,2027-04-30,"1-6, 8-13",
```

**JSON**, which is also the body of `POST /api/v1/classes/import`. Dates next to `classes` apply to every class without its own:

```json
{
  "validFrom": "2027-01-25",
  "validUntil": "2027-04-30",
  "excludedDates": ["2027-02-01"],
  "classes": [
    { "moduleCode": "COMP2007", "title": "Databases", "kind": "lecture", "room": "A-101", "weekday": "monday", "start": "09:00", "end": "11:00" },
    { "moduleCode": "COMP2007", "title": "Databases", "kind": "lab", "room": "B-204", "weekday": "wednesday", "start": "14:00", "end": "16:00", "weeks": [1, 2, 3, 4, 5, 6, 8] }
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

Under Classes → Import, paste the timetable's iCal link. Its dated events become weekly classes: what repeats at the same time and in the same room is one class, and a stray week becomes a one-week change. The lecturer comes from a `Staff:` or `Lecturer:` line in the description. Module, type and room are read from texts such as `COMP 2007(10001C)/Databases/Lec/Sem1`, `COMP2007 Databases - Lecture` or `Databases (Lab)`. If events carry a `Week Range: 4-16`, the app counts weeks the same way.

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
- `HELIUS_API_KEY` (optional): reads your Solana wallet every morning at 07:00 and on "Sync now". Only the public address is used. SOL prices in euro come from Coinbase's public market data. The test wallet is made up

Then run:

```bash
npm run db:migrate
npm run set-password
npm run dev
```

Open http://localhost:3000.

To look around with made-up data instead, seed a separate database and open the demo's way in, without a password:

```bash
DATABASE_PATH=./data/demo.db npm run seed:demo
DATABASE_PATH=./data/demo.db DEMO_MODE=1 npm run dev
```

## Tests

```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

## Deploy

Pushing to `main` runs the tests, builds the Docker image and deploys it to the VM. See `.github/workflows/deploy.yml` and the `deploy/` folder.

The workflow also copies `deploy/docker-compose.yml` and `deploy/Caddyfile` to the VM, after checking them. It needs GitHub Actions secrets for the SSH host, user, private key and known hosts. The VM keeps its runtime settings in a `.env` file next to the Compose file.

Error reports are optional: set the secrets `SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`, and the image is built with the DSN and uploads its source maps. Without them nothing is sent anywhere.

## Licence

MIT, see LICENSE.
