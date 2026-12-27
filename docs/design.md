# The look

A soft neural field behind clear glass panels. Light is the default; there is a dark theme (Graphite) and a true black one.

## Ideas

- **One big thing per page.** A figure, a ring or a chart comes first, and everything else is small.
- **Pictures before words.** One line under a title at most. Longer text sits behind a tap.
- **Reactions are gentle.** The main action on a page sends one ripple through the field. Small things don't.
- **The app never nags.** Short, plain wording with no praise and no guilt.

## Colour

| Name | For |
| --- | --- |
| `accent` | What can be pressed, the current item, focus. Nothing else |
| `ink`, `ink-2`, `ink-3` | Text, supporting text, quiet labels. Rings, bars and lines are ink too |
| `ok`, `warn`, `danger` | Done, waiting and wrong, always with a word or an icon |
| `ground`, `surface`, `fill` | The page, solid sheets, and fields on them |

The accent is a setting: five to pick from, or up to four of your own from a colour wheel. Only the hue is taken from the choice. `src/lib/accent.ts` works out a darker shade for light mode, a lighter one for dark mode and the text colour that goes on top, and tests hold them to WCAG AA. It is on the page before the first paint.

One page changes the accent by itself: a perfume's. Its background, buttons, sidebar and tab bar take the colours of its notes, because that is what the page is about, and they go when you leave it. `src/lib/perfume-colours.ts` keeps the backgrounds at a fixed lightness and tests every note's colour, so words always read. Green, amber and red keep their meaning there.

## Type

Lexend for words. DM Mono, with figures of equal width, for numbers, times, dates and amounts.

## Surfaces

- **Glass** is for large panels, the sidebar and the bars. Rows inside a panel are split by thin lines and never blurred themselves.
- **Sheets, dialogs, menus and toasts** are solid. Sheets come up from the bottom on a phone and are centred on a desktop.
- **The spine** is the thin line beside the sections on a phone. Its filled dot marks the one that matters now.

## Motion

CSS transitions and the Web Animations API only. Pages glide sideways or sink into each other (a setting), and the first page of a visit is simply there, so nothing slows its first paint. Every page draws its own pattern of threads and nodes, and the old one glides into it. Charts draw once, the first time a page is seen. The Calm setting stops whatever moves by itself, and the device's reduced motion setting stops the rest.

## Rules that are tested

Every screen is checked in both themes for contrast and accessible names (axe), for sideways scrolling, and on phones for touch targets of at least 44 px.

## Where it lives

| File | What it holds |
| --- | --- |
| `src/app/lifeos.css` | Colours, radii, durations, glass and the field |
| `src/app/globals.css` | Type sizes and shared motion |
| `src/lib/accent.ts` | The accent's shades |
| `src/components/shell/` | Sidebar, tab bar and the field |
| `src/components/` | Buttons, sheets, lists, rings and the rest |

Components use the names above and never a colour of their own.
