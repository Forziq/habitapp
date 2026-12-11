# Design language
Habit is a quiet iPhone-first utility: today's habits and tasks are the point, the chrome floats above
them. Glass on the controls, solid surfaces for everything you read. Identity lives in one place: the
user's accent colour on the **habit rings** (progress for every habit, on Today and in history) and the
single primary action. Everything else stays neutral.

## Layers
- **Content (solid):** page background, grouped lists, rows, cards, forms, history. Never glass.
- **Functional (Liquid Glass):** floating tab bar, compact top bar (after scrolling), sheets, toasts,
  top-bar buttons. Nothing else. At most 3 glass surfaces on screen; glass never sits on glass.
- Scroll edge: content fades under bars (mask gradient), never a solid strip behind a bar.

## Material tokens (globals.css)
| Token | Light | Dark |
| --- | --- | --- |
| `--glass-fill` | `rgb(255 255 255 / 0.72)` | `rgb(30 30 32 / 0.70)` |
| `--glass-fill-thick` (sheets) | `rgb(255 255 255 / 0.88)` | `rgb(36 36 38 / 0.88)` |
| filter (literal, not a variable) | `blur(24px) saturate(1.5)` on both `backdrop-filter` and `-webkit-backdrop-filter` | same |
| `--glass-edge` (inset 1 px top highlight) | `rgb(255 255 255 / 0.65)` | `rgb(255 255 255 / 0.14)` |
| `--glass-border` | `rgb(0 0 0 / 0.08)` | `rgb(255 255 255 / 0.10)` |
| `--glass-shadow` | `0 8px 32px rgb(0 0 0 / 0.12)` | `0 8px 32px rgb(0 0 0 / 0.5)` |
| `--lens-fill` (lifted tab lens) | `rgb(255 255 255 / 0.6)` | `rgb(255 255 255 / 0.16)` |
WebKit ignores `var()` inside `-webkit-backdrop-filter`, so the filter is written out. Fallbacks, in order: no `backdrop-filter` support or `prefers-reduced-transparency` → opaque
`--surface-elevated`; `prefers-contrast: more` → opaque + 1 px `--separator-strong`, no shadow;
`forced-colors` → `Canvas` / `CanvasText`.

## Colour (semantic tokens only; no raw hex in components)
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#f2f2f7` | `#000000` | page |
| `--surface` / `--surface-elevated` | `#ffffff` / `#ffffff` | `#1c1c1e` / `#2c2c2e` | rows, cards / sheets, glass fallback |
| `--label` / `--label-2` | `#000000` / `rgb(60 60 67 / 0.75)` | `#ffffff` / `rgb(235 235 245 / 0.62)` | text (both ≥ 4.5:1 on bg and surface) |
| `--label-3` | `rgb(60 60 67 / 0.45)` | `rgb(235 235 245 / 0.35)` | decoration only, never text |
| `--fill` | `rgb(120 120 128 / 0.12)` | `rgb(120 120 128 / 0.24)` | fields, plain buttons, empty ring track |
| `--separator` / `--separator-strong` | `rgb(60 60 67 / 0.18)` / `0.5` | `rgb(84 84 88 / 0.6)` / `rgb(235 235 245 / 0.5)` | hairlines / high contrast |
| `--danger` | `#d70015` | `#ff6961` | destructive text and fills |
| `--success` / `--warning` | `#1e7a34` / `#b25000` | `#30d158` / `#ffb340` | status text |
**Accent** is the user's choice. `src/lib/accent.ts` derives per appearance: `--accent` (rings,
toggles, selected tab), `--accent-fill` (prominent button background, white label ≥ 4.5:1) and
`--accent-text` (tinted text ≥ 4.5:1 on bg and surface). One filled button per view at most; bar
labels stay monochrome except the selected tab. Never colour alone: done = filled ring + check,
overdue = "Overdue" + red, priority = "!" marks + label for screen readers.

## Type (`-apple-system, BlinkMacSystemFont, system-ui, sans-serif`, sizes in rem)
Large Title 34/41 bold · Title 1 28/34 bold · Title 2 22/28 bold · Title 3 20/25 semibold ·
Headline 17/22 semibold · Body 17/22 · Callout 16/21 · Subhead 15/20 · Footnote 13/18 · Caption 12/16.
Inputs ≥ 16 px. Nothing under 12 px. Counts and streaks use `tabular-nums`. Section headers are
Footnote semibold `--label-2`, sentence case (no uppercase tracking).

## Space, shape, layout
- Spacing 4 · 8 · 12 · 16 · 20 · 24 · 32. Screen margin 16 px (20 px from 428 px wide).
- Concentric radii (inner = outer − padding): sheet 28 · group/card 20 · button 14 · field 12 · floating
  controls fully round.
- Grouped inset lists for rows: rows ≥ 52 px, hairlines inset to the text, chevron for navigation.
- Every target ≥ 44 × 44 px (hit area may exceed the visual). No full-width buttons in the content
  for routine actions: Add lives in the top bar as a 44 px glass circle "+".
- Tab bar: floating pill, 16 px from the sides, 8 px above the Home indicator, 4 tabs (icon + one
  word). A lens (`--fill` pill) marks the selected tab and springs to a tapped one, stretching as it
  travels. Pressing the bar lifts the lens under the finger (larger, clear `--lens-fill`, glass edge,
  the tab under it grows); drag along the bar and let go on a tab to switch. Tab links prefetch in
  full, so a switch needs no server round trip. From 900 px wide: a solid left sidebar instead.
- Top bar: large title in the content; past it, a full-width compact glass bar (safe area + 52 px,
  centred title, the actions inside it) fades in. At rest, a scroll-edge fade sits under the status bar.
  Back is a glass circle chevron with an accessible name.
- Habit history: 7-column calendar (Mon–Sun), cells ≥ 44 px, months labelled. Done = `--accent-fill`
  disc + white number; partial = thin accent ring; missed = plain number; today = accent outline.
- Safe areas on every fixed element (`env(safe-area-inset-*)`); `viewport-fit=cover`.

## Components
GlassSurface · TabBar · TopBar · Sheet (grabber, drag down to dismiss, Cancel top-left, primary
action top-right, above the keyboard via visualViewport, focus trap, scroll lock) · ConfirmSheet
(action sheet: named destructive action in `--danger`, Cancel apart) · Button (filled, tinted,
plain, destructive) · ListRow (swipe actions, each also in the row's sheet or menu) · Ring · Toast
(glass, above the tab bar, Undo) · Field · Toggle · SegmentedControl.

## Motion
Spring-like `cubic-bezier(0.32, 0.72, 0, 1)`, 200–350 ms: sheets slide up and slide back down when
they close (from wherever a drag let go; desktop windows drop and fade), the backdrop fades out with
them, toasts rise, rings fill, checks pop (scale 0.9 → 1). The tab lens uses an overshooting spring
(`cubic-bezier(0.3, 1.25, 0.5, 1)`, 520 ms). A new page fades in (opacity only, 260 ms).
`prefers-reduced-motion` → ≤ 150 ms crossfades, no transforms: the lens jumps, nothing stretches.

## Icons and copy
Lucide (ISC) via `lucide-react`, stroke 1.75, 22 px in bars, 20 px in rows; icon-only controls have
an `aria-label`. UI copy in UK English, sentence case everywhere ("Add task", "Colour"); labels say
what happens; errors say what went wrong and what to do; empty states invite the next action;
destructive confirmations name the thing ("Delete Drink water?").
