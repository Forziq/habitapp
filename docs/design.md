# Design language: "Daybook"
A daily notebook for one person: clear, steady, light-first. The figure that says where you stand leads
every screen. Flat surfaces, 1 px lines, one accent, mono figures. Components use tokens, never raw values.

## Colour (`src/app/globals.css`)
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `ground` | `#EDF0F2` | `#0B0F11` (true black: `#000000`) | page |
| `surface` | `#FFFFFF` | `#131A1D` | cards, rows, bars, sheets |
| `raised` | `#E3E8EB` | `#1B2428` | quiet buttons, segment track, skeletons, row hover |
| `line` / `line-strong` | `#D3DADE` / `#A9B3BA` | `#25313A` / `#3B4A54` | 1 px lines / field borders, empty task box |
| `ink` / `ink-2` / `ink-3` | `#0E1418` / `#47525A` / `#5E6971` | `#EEF3F4` / `#AAB7BD` / `#8A989F` | text: main, supporting, labels |
| `track` | `#DCE2E5` | `#2B3943` | empty ring, day bar, missed square, toggle off |
| `danger` / `danger-soft` | `#B42318` / `#FBE3DF` | `#FF7B6B` / `#3A1915` | overdue, delete, errors |
| `warn` / `warn-soft` | `#8A5300` / `#F7EAD2` | `#F2B354` / `#33260F` | warnings, "Read and write" |

**Accent** is the user's choice (default Lagoon) and is only for what you can press, the current item,
focus and "done". `src/lib/accent.ts` gives `accent` (fills), `accent-hover`, `accent-press`,
`accent-ring` (rings, charts), `accent-soft` (tint), `on-accent` (text on the fill) and `accent-text`
(text on ground, surface, raised and soft). Palette (light / dark): Lagoon `#08716B` / `#3CCFC2`,
Cobalt `#1F5FD1` / `#7EA6FF`, Violet `#6A3FC9` / `#B39BFF`, Berry `#B3367A` / `#F28CC4`, Slate
`#44515A` / `#A3B1B9`, or Custom, where the dark shade is worked out. No red, green or amber in the
palette, so an accent never looks like a status.

**Tones** (`data-tone` sets `tone` and `tone-soft`) tell modules and calendars apart: the accent
palette's five hues, as a 4 px bar or a tinted block, always next to the name. Never for a status.

Never colour alone: done = full ring + tick, overdue = the word, priority = "!" marks + a word, part
done = tint + outline, every square has a label, legends sit next to charts.

Theme: Match device (default), Light or Dark; dark style Graphite or True black. Both are settings on
the account and set `data-theme` / `data-dark` on `<html>`. Tokens use `light-dark()`.

## Type
Instrument Sans for the interface, Martian Mono (`figure-*`, `data`) for every figure, time and date
in lists, always tabular. Both are self-hosted. Sizes in px, set in rem:
figure-xl 48/52 · figure-lg 36/40 · figure-md 28/34 · display 32/36 · title 20/26 · head 16/22 (all
600) · body 16/22 · control 15/20 · small 13/18 · label 12/16, 600, caps, +0.06 em · data 12/18 mono ·
tick 11/14 mono (chart scales and tab names only). Inputs are always 16 px, so iOS never zooms. The
unit or total sits next to its figure, smaller and in `ink-3`.

## Space, shape, layers
- Spacing 4 · 8 · 12 · 16 · 20 · 24 · 32. Radius: badge 4 · control 8 · card 12 · sheet 16.
- Ground → surface → raised, each with a 1 px `line`. Shadows only on what floats (sheet, dialog,
  toast, lifted row), and never in dark, where a 1 px light line does the job.
- Phone: 16 px page padding, 20 px between sections. Desktop (from 1024 px): 28/36 px, 20 px gaps.

## Layout
- **Phone:** bottom tab bar (surface, top line, 2 px accent marker above the current tab; press and
  drag along it to switch). Title in the content; once it scrolls away, a solid 52 px bar with the
  small title fades in and the page actions stay put. Creating and editing happen in bottom sheets.
- **Desktop:** left sidebar, 248 px (icons only, 72 px, from 1024 to 1279), with counts and
  "Search or add ⌘K". Content fills the width. Create in a centred dialog (560 px), edit a task in a
  340 px right-hand panel. Never a phone column, never a bottom bar.
- Safe areas on every fixed element; `viewport-fit=cover`.

## Components
- **Button** 44 px (52 large): primary (accent), quiet (raised), ghost (accent text), danger (soft
  red). One primary per view. **IconButton** 44 px square, radius 8, outlined or plain.
- **Field** label above, 44 px, `line-strong` border; focus = accent border + 1 px ring; error = red
  border, icon and words. **Segmented** raised track with a sliding surface pill. **Chip** 36 px:
  view chips fill with ink when on, form chips with soft accent. **Toggle** 51 × 31.
- **Ring** 44 px box, r 18, 3.5 px stroke, the habit's emoji inside; done = filled disc with a tick. **TaskBox** 24 px, radius 6.
- **Day states** (squares and calendar cells): done = accent fill; part = soft tint + accent outline; skipped = empty
  with a 1.5 px `line-strong` outline; paused = diagonal `track` stripes (`bg-paused`), days to come included;
  missed = `track`. Legends name skipped and paused only when they appear. Notes show in the tooltip.
- **Habit kinds**: tick once, count, timed (minutes; the ring on Today starts and stops a timer that runs on the
  server, and its row says "Timer 4:05 + 12 min"), and quit (no ring on Today; its page leads with days since the
  last slip, then best run, slips a week and the latest slips). "Times a week" habits stay on Today until the
  week is met and say "2 of 3 this week"; their streak counts weeks.
- **Skip and pause**: Skip today is a quiet button on desktop and a ghost link by the calendar on phones, once a
  week; a skipped Today card says it won't break the streak, with Undo skip. Pause opens a sheet with one date
  ("Back on …"); a paused habit shows a line card with Resume and leaves Today.
- **NoteCard** one line about today (140 characters), in the right column under Today. **StreakBanner** late in
  the day on Today: `raised` fill, flame in `accent-text`, the habit names bold, the same words as the push.
  **MoodCard** (when turned on) five 56 px buttons, number over word; the chosen one is soft accent with the ring.
- **Card**, **ListGroup / ListRow** (min 56 px, 1 px lines, swipe actions), **DataTable**, **Menu** (•••),
  **Badge** 22 px, **DayBar** 6 px, **DaySquare** 14 px, **Figure** (rolls or counts up), **Toast** (ink,
  5 s; errors are soft red and stay), **Sheet**, **ConfirmSheet** (names the thing, offers the safe
  option), **EmptyState** (one clear next step), skeletons shaped like the real content.
- **QuickAdd** one line of plain English: on phones a bar on top of the tab bar (it rises above the
  keyboard), on desktop a field at the top of a list and at the foot of Today's tasks. What it
  understood shows as badges before anything is added: accent for the date and repeat, neutral for
  the rest. **Checklist** rows tick, rename in place, drag by the handle, and save at once.
- **ScheduleRow** (ClassRow, EventRow): start above end in mono, the tone bar, title, then module, type,
  room and lecturer. What's on now has a "Now" badge, what's over is `ink-2`, a cancelled class is struck
  through with a badge. Events are read-only, so their rows don't press.
- **WeekGrid** (Classes, desktop): 72 px an hour, so an hour fits the title, the details and the
  lecturer; from 09:00 to 17:00, longer if needed, weekend only when something is on. Overlaps sit side by side; blocks show less as they get smaller, the room
  first. An ink line marks the time. Phones get a list per day.
- **ClassChanges** (the timetable link's changes): a sheet that opens once each time the app is opened. Each
  change is a pair of radio cards, Current and New, side by side also on phones, naming only what
  differs. The chosen one has the accent line, soft fill and a tick. "You edited this" marks a clash,
  which starts with nothing chosen. Later puts it off; Classes keeps a row to open it.
- **TonePicker** five 44 px swatches, a tick and an ink ring on the chosen one.
- **ConsentPanel** (an app asking to connect) uses the login page's layout: the question as the title, the
  access choice, where it leads back to, then Allow access above Don't allow. Always calm.
- A row's marks follow its title or details: `1/3` steps, and the repeat arrows. Editing a repeating
  task asks "Just this one" or "This and future": a ConfirmSheet with two equal answers, or an
  accent-soft card at the top of the side panel, asked once while it's open. A class asks "This week
  only" or "From now on" the same way.
- Icons: Lucide, stroke 1.75, 20 px, with an `aria-label` when there's no text.

## Where the app departs from the mockups
Same look, adjusted for CI: chips, segments (36 px) and the list handle (32 px) have a 44 px hit area,
"Add" is 44 px, Classes is a fifth tab, the Schedule card sits above Tasks on the desktop's Today, week letters 11 px, days still to come are `ink-3`. The lists button opens a short menu, so Templates has a place. A Reorder button stands in for long-press. Later phases' buttons are out.

## Motion (Owner level, instrument style)
Tokens: fast 120 · exit 150 · base 200 · step 300 · sheet 320 · page 350 · slow 400 · count 600 ·
draw 700 · refill 800 ms. Easings: out `(.25,1,.5,1)` · standard `(.2,0,0,1)` · exit `(.4,0,1,1)` ·
expressive `(.16,1,.3,1)` · stamp `(.3,1.4,.5,1)`, the tick only.

| Moment | What moves | Timing | Calm |
| --- | --- | --- | --- |
| Habit tick | ring closes, tick scales .6 → 1 (the one overshoot) | 600 expressive · 320 stamp | keep |
| Count step | ring steps, figure rolls | step, standard | keep |
| Day closed | day bar refills in the accent, badge fades in | refill, expressive | no refill |
| Task done | box fills, strike draws, row leaves after 1.5 s | 120 · 200 · 200 | keep |
| First load (once per session) | cards rise 10 px 40 ms apart, rings draw, figures count up | 400 · 700 · 600 expressive | figures and charts only |
| Page change | content slides 24 px and fades, tab marker slides, shell still | 350 expressive · 200 standard | crossfade |
| Sheet / dialog / panel | slides up / rises 10 px / slides 24 px from the right | 320 · 200 · 200 in, 150 out | keep |
| Toast · controls | rises 8 px and fades · press scale .97, pill and knob slide | 250 · 120–200 | keep |
| Charts | bars grow from the baseline 20 ms apart, once; range switch morphs | 600 · 300 | keep |

Rules: only transform, opacity and colour move (charts may animate geometry). Nothing waits for an
animation; a closing sheet stops taking input at once. Filters, sorting and range switches never
replay entrances. Figures are right from the first frame for screen readers. Login, errors and
offline screens are always calm. The device's Reduce Motion beats the setting: fades of 120 ms, no
movement, no stagger, values jump.

## Accessibility (checked in CI)
Text ≥ 4.5:1, controls ≥ 3:1 in both themes and for every accent; targets ≥ 44 × 44 px on phones; no
sideways scroll at 320 px; focus ring 2 px accent, 2 px offset; every gesture also has a button.

## Copy
UK English, sentence case (CSS capitalises labels). Buttons are verbs. Errors say what to do next.
Confirmations name the thing ("Delete Drink water?").
