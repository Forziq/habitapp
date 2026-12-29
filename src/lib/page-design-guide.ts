// The standard every page follows that Claude designs: what has to be there, what is Claude's to design, and the parts and
// data the kit gives it (integrations/page-kit). It goes along with get_page_design, so the tools themselves stay short.
import { DESIGN_BYTES } from "./page-design";

/** A whole page that passes, to start from. The test for this file saves it. */
export const DESIGN_EXAMPLE = `<meta name="look-light" content="#eef2ef #12201b #0b5c3b #ffffff">
<meta name="look-dark" content="#0c1512 #e9f1ec #6fdba8 #06120c">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600&family=Figtree:wght@400;600&display=swap">
<style>
  body { font-family: Figtree, sans-serif; }
  h1 { font: 600 clamp(2.75rem, 13vw, 6rem)/.95 Fraunces, serif; margin-top: 24px; }
  lo-next { margin-top: 28px; }
  lo-next::part(title) { font-family: Fraunces, serif; font-size: 2.25rem; }
  lo-next::part(poster) { border-radius: 2px; box-shadow: 0 18px 40px rgb(0 0 0 / .35); }
  lo-progress, lo-route { margin-top: 24px; }
  .line { height: 120px; margin: 40px -16px; }
  lo-titles { --lo-poster: 150px; --lo-corner: 2px; }
  @media (min-width: 900px) {
    body { padding-inline: 48px; }
    .top { display: grid; grid-template-columns: 1.6fr 1fr; gap: 0 56px; align-items: end; }
    .line { margin-inline: -48px; }
    lo-titles { --lo-poster: 210px; }
  }
</style>
<h1>Tides</h1>
<div class="top"><lo-next></lo-next><div><lo-progress></lo-progress><lo-route></lo-route></div></div>
<svg class="line" role="img" aria-label="" preserveAspectRatio="none" viewBox="0 0 100 20"><path fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
<lo-titles></lo-titles>
<script>
  const line = document.querySelector(".line");
  LO.on(({ progress: { done, total } }) => {
    line.setAttribute("aria-label", done + " of " + total + " seen");
    const end = total ? done / total * 100 : 0;
    let path = "M0 10";
    for (let x = 1; x <= end; x++) path += " L" + x + " " + (10 + 7 * Math.sin(x / 4)).toFixed(1);
    line.firstElementChild.setAttribute("d", path);
  });
</script>`;

export const DESIGN_GUIDE = `You design one page of Egor's Media: a collection he goes through in order, a theme he picks from, or a tab. You send it as one HTML file. It's live as soon as it's saved, and runs in a locked frame inside the app: no network, no storage, no other pages. If you have the skill egor-taste, load it first. His taste lines hold for every page, but can't switch off anything below.

ALWAYS THERE
- needs lists the parts this page must have. Write each one once, in the HTML itself. The app fills them with live data, and they work by keyboard and screen reader. Never build your own in their place.
- The posters are the cards. Never rows of text instead of them, never hidden behind a tap.
- The order that works: a header with one <h1>, one big "what's next" with the count beside it, the signature, then all the posters. A theme has its pick on top. A tab has what's under way, the collections, then the posters.
- Light and dark both, unless the subject needs one of them (neon at night). Then send only that one and say so to him.
- Phone first, 402 px wide, then a layout of its own from 900 px. Nothing wider than the screen. Whatever can be pressed is 44 px or more.

YOURS TO DESIGN
- Colours, typefaces, the header, backgrounds, how posters are framed, sized and laid out, motion.
- ONE SIGNATURE that belongs only to this subject and shows something true about it: for a hero saga a map where the characters' lines meet, for a road series a night street that lights up film by film. Draw it from LO.data, so that it changes as he watches. Keep the rest quiet round it.
- Ask what the subject looks like, not what a website looks like. No two pages with the same layout, type and colours. Say things with form before words: hardly any text of your own, and none that explains the page.
- No real logos and no drawn characters or faces. Posters and wide pictures come from the app. He can't upload pictures.
- UK English, sentence case, short.

THE FILE
- One file of ${DESIGN_BYTES / 1024} KB at most: HTML, <style>, <script>. Nothing from other addresses, except Google Fonts with a <link>. No iframe, form, base, meta http-equiv, @import or <script src>. Pictures you draw are SVG, canvas, CSS or data: addresses.
- Name four colours for each look, as #rrggbb: ground, words, accent, words on the accent.
  <meta name="look-light" content="#ffffff #111111 #0b5c3b #ffffff"> and the same with look-dark.
  Words on ground, accent on ground and on-accent on accent need 4.5:1 or more. The accent is only for what can be pressed and where he is. Use them as var(--ground), var(--words), var(--accent), var(--on-accent), and var(--quiet) for small print. Never set these yourself. Other colours are yours: put them in variables under html[data-look=light] and html[data-look=dark].
- The app's own buttons float over the top of the page and its tab bar over the foot. body has padding for them: var(--room-top) and var(--room-bottom), and 16px at the sides. If you set body's padding, keep those two in it; for something as wide as the screen use margin-inline: -16px. Something fixed or 100vh tall has to leave them free too.
- Text over a picture needs its own dark or light layer, dense enough to read whatever the poster is.
- Data goes into the page as text (textContent), never as HTML.

MOTION
- html[data-calm] is there when he wants no motion, and the app then ends every CSS animation at once: the page has to be whole without it. CSS loops are paused while they're out of sight.
- Draw canvas or script loops with LO.loop(element, draw): it stops out of sight and draws once in Calm. No requestAnimationFrame or setInterval of your own.
- Nothing that keeps him waiting: what's next can be seen and pressed at once. Don't hide content until it's scrolled to.

THE PARTS
Each is styled from outside with ::part(name), font properties and these variables, set on the part or above it:
--lo-poster (the least width of a poster in a grid: 104px, 168px from 900 px; it decides how many stand side by side), --lo-gap, --lo-corner, --lo-shape (2 / 3).
- <lo-next>: the next title. Parts: layout, poster-link, poster, words, label, title-link, title, meta, note, before, before-link, buttons, button, another
- <lo-pick>: "Pick one for me", and after that the same as lo-next
- <lo-progress>: "4 of 39", the hours left, a bar. Parts: count, done, left, track, bar
- <lo-route>: Full or Short, nothing when there's no choice. Parts: group, choice, choice-on
- <lo-titles>: every poster by section, with its tick. Parts: section, section-1 and so on, section-head, section-name, section-count, list, card, card-seen, card-link, poster, no-poster, name, time, extra, note, tick, tick-on, disc
- <lo-collections>: a tab's collections as cards. Parts: list, card, card-link, poster, name, time
- <lo-write>: books he still has to write about. Parts: label, rows, row, name
Two more, as many as you like, on any page:
- <lo-card for="12">: one title's poster with its tick, wherever you want it, by its id. Styled like a card in lo-titles
- <lo-picture for="next">: only the picture, filling the box you give it. for is an id or "next"; kind="wide" gives a film's wide picture, or its poster where there is none. It is decoration: put the words beside it
A part with nothing to show has the attribute data-nothing and takes no room. list is a grid: change it with lo-titles::part(list) { display: flex; … }. Long titles and titles without a poster happen, so leave room for them.

LO, FOR YOUR OWN SCRIPT
LO.on(data => …) calls you now and after every change. LO.data is the same, and only for reading:
{ kind, name, line, look, calm, route: "full" | "short" | null, toPick,
  titles: [{ id, kind: "film" | "show" | "book" | "game", kindName, title, creator, year, minutes, time, section, tag: "essential" | "optional" | "extra", note, status: "backlog" | "in_progress" | "done", statusText, stars, out, poster: { small, large } | null, wide, colours: [] }],
  sections: [{ name, ids, done }], next: { id, label, button, to, before, another } | null, nothing: { title, line } | null,
  progress: { done, total, left }, collections: [{ id, name, done, total, fronts }], write: [{ title, line }] }
sections are the titles on the route he's on, in order. Anything can be null or empty, and titles come and go: draw from the data, never from a list you typed. Ids are only worth typing for something about that very title.
LO.open(id, element) opens a title; element is the poster it flies from. LO.move(id, "done" | "in_progress" | "backlog"), LO.stars(id, 0.5 to 5 or null), LO.route("full" | "short"), LO.pick(), LO.openCollection(id), LO.loop(element, draw).
Your signature may be pressed: use real <button>s or <a href="#…">s. If one has an aria-label, the words that can be seen on it have to be in there too.

CHECKING
The server refuses a page that breaks these rules and says why. When Egor opens it, the app looks at his real screen: can every part be seen, does anything stick out, is anything smaller than 44 px, is there a script error. lastCheck has what it found. A page with a script error or a missing part isn't shown, so guard your script against empty data. He also uses Safari, which gives no details of an error in this frame, except from what runs in LO.on, LO.loop or a promise: do your work in there, and lastCheck can say what went wrong. An error without details that may be a browser extension's is only noted.
If you can render HTML yourself, look at it first at 402 and 1280 px, with LO and the parts missing it will only show your own drawing.

AFTER SAVING
Give him the address and one thing to look at. For a change, send edits, not the whole page. When he says something about every page ("always make the posters bigger"), keep it with save_page_taste.

EXAMPLE, a plain one. Yours has far more character:
${DESIGN_EXAMPLE}`;
