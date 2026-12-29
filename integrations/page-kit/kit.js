// Put into every page Claude designs, before anything of its own. It draws the parts that have to work (what's next, the
// count, the posters and their ticks) from what the app sends, and passes on what is pressed. What is next, how many
// and how long are worked out by the app: nothing is counted here.
//
// Designs are kept in the database and are never written again when this file changes, so a part, an attribute, a
// ::part name, a variable or anything on LO that a design can use must go on working.
(() => {
  "use strict";
  const page = document.documentElement;
  const app = window.parent;
  /** The app's end of the line, and what was said before it was there. */
  let port = null;
  const unsent = [];
  let state = null;
  let ready = false;
  const titles = new Map();
  const listeners = new Set();
  const parts = new Set();

  const say = (message) => (port ? port.postMessage(message) : unsent.push(message));
  const fail = (error) => say({ type: "error", message: String(error?.message ?? error).slice(0, 300) });
  /** Safari gives an extension's scripts an address of their own, "webkit-masked-url". Not when the page's own code is in the stack too. */
  const fromExtension = (stack) => /webkit-masked-url:|-extension:\/\//.test(stack ?? "") && !stack.includes(location.pathname);
  addEventListener("error", ({ message, error }) => {
    // The browser's own remark about a size observer isn't a mistake.
    if (!message || resized || /ResizeObserver/.test(message)) return;
    if (fromExtension(error?.stack)) return say({ type: "hidden" });
    if (!/^Script error\.?$/.test(message)) return fail(message);
    // Safari gives no details of any error in a frame without an origin: the design's and a browser extension's look the
    // same. While one of the design's own scripts runs it is known to be the design's (page-document.ts numbers them).
    const own = document.currentScript?.dataset.own;
    if (own) fail(`script ${own} of the design stopped, and the browser gives no details.`);
    else say({ type: "hidden" });
  });
  // Safari hides the words of that remark too. It comes straight after the observers were called, in the same turn.
  let resized = false;
  window.ResizeObserver = class extends ResizeObserver {
    constructor(change) {
      super((...news) => {
        resized = false;
        change.call(this, ...news);
        resized = true;
        setTimeout(() => (resized = false));
      });
    }
  };
  // These keep their words in Safari, an extension's too.
  addEventListener("unhandledrejection", ({ reason }) => (fromExtension(reason?.stack) ? say({ type: "hidden" }) : fail(reason)));

  addEventListener("message", (event) => {
    if (event.source !== app || app === window) return;
    if (event.data === "lo-hello?") app.postMessage("lo-hello", "*");
    if (event.data !== "lo-port" || port) return;
    port = event.ports[0];
    port.onmessage = ({ data }) => show(data);
    unsent.splice(0).forEach(say);
  });
  if (app !== window) app.postMessage("lo-hello", "*");

  // What is pressed -------------------------------------------------------------------------------

  const boxOf = (element) => {
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  const scrolled = () => Math.max(0, Math.round(scrollY));
  const open = (id, element) => say({ type: "open", id: Number(id), box: boxOf(element), scrolled: scrolled() });
  const ACTIONS = {
    open: (from) => open(from.dataset.id, from.querySelector("[data-picture]") ?? from.getRootNode().querySelector(`[data-picture="${from.dataset.id}"]`)),
    collection: (from) => say({ type: "collection", id: Number(from.dataset.id), scrolled: scrolled() }),
    move: (from) => say({ type: "move", id: Number(from.dataset.id), status: from.dataset.to }),
    route: (from) => say({ type: "route", route: from.dataset.to }),
    write: (from) => say({ type: "write", index: Number(from.dataset.id) }),
    pick: () => say({ type: "pick" }),
  };
  function onPress(event) {
    const from = event.target.closest?.("[data-act]");
    if (!from) return;
    event.preventDefault();
    ACTIONS[from.dataset.act](from);
  }

  // Drawing ---------------------------------------------------------------------------------------

  /** An element by its name, attributes and children. Words always go in as text. */
  function make(name, attributes, ...children) {
    const element = document.createElement(name);
    for (const [key, value] of Object.entries(attributes ?? {})) if (value !== null && value !== undefined && value !== false) element.setAttribute(key, value === true ? "" : value);
    element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ""));
    return element;
  }
  function drawing(path) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("d", path);
    svg.append(line);
    return svg;
  }

  const address = (link) => link?.split("?")[0];
  /** Makes what is there the same as what was just made. What stays keeps its place, its focus and its picture. */
  function match(from, to) {
    for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
    for (const { name, value } of to.attributes) {
      if (from.getAttribute(name) === value) continue;
      // The same picture under a newer link: it is there already.
      if (name === "src" && address(from.getAttribute("src")) === address(value) && from.complete && from.naturalWidth > 0) continue;
      from.setAttribute(name, value);
    }
    matchChildren(from, to);
  }
  const sameKind = (a, b) => a && a.nodeName === b.nodeName && (a.dataset?.key ?? "") === (b.dataset?.key ?? "");
  function matchChildren(from, to) {
    const wanted = [...to.childNodes];
    wanted.forEach((node, i) => {
      const here = from.childNodes[i];
      const there = sameKind(here, node) ? here : node.dataset?.key ? [...from.childNodes].slice(i).find((one) => sameKind(one, node)) : null;
      if (!there) return void from.insertBefore(node, here ?? null);
      if (there !== here) from.insertBefore(there, here);
      if (node.nodeType === Node.TEXT_NODE) {
        if (there.data !== node.data) there.data = node.data;
      } else match(there, node);
    });
    while (from.childNodes.length > wanted.length) from.lastChild.remove();
  }

  const TICK = "M4 12.5l5 5L20 6.5";
  const HALVES = (stars) => String(stars).replace(".5", "½").replace(/^0(?=½)/, "");
  const picture = (title, size, part = "poster") =>
    make("span", { part, class: "poster", "data-picture": title.id, "aria-hidden": "true" }, title.poster ? make("img", { src: title.poster[size], alt: "", loading: size === "small" ? "lazy" : null, decoding: "async" }) : make("span", { part: "no-poster", class: "no-poster" }, title.title));

  /** One poster with its words and its tick. */
  function card(title) {
    const seen = title.status === "done";
    const under = title.status === "in_progress" ? title.statusText : title.out ?? (seen && title.stars ? `★ ${HALVES(title.stars)}` : title.time);
    return [
      make("a", { part: "card-link", class: "card-link", href: `#title-${title.id}`, "data-act": "open", "data-id": title.id }, picture(title, "small"), make("span", { part: "name", class: "name" }, title.title), under && make("span", { part: "time", class: "quiet small", "aria-label": under.startsWith("★") ? `${title.stars} stars` : null, role: under.startsWith("★") ? "img" : null }, under), title.tag === "extra" && make("span", { part: "extra", class: "quiet small" }, "Extra"), title.note && make("span", { part: "note", class: "quiet small note" }, title.note)),
      state.ticks && (seen || !title.out) && make("span", { class: "tick-place" }, make("button", { part: seen ? "tick tick-on" : "tick", class: "tick", type: "button", "aria-pressed": String(seen), "aria-label": `${title.title}: ${title.kind === "book" ? "read" : title.kind === "game" ? "played" : "watched"}`, "data-act": "move", "data-id": title.id, "data-to": seen ? "backlog" : "done" }, make("span", { class: "disc", part: "disc" }, drawing(TICK)))),
    ];
  }

  function next() {
    const { next: now, nothing } = state;
    if (!now) return nothing && [make("p", { part: "label", class: "label" }, state.kind === "collection" ? "Watch next" : "Next"), make("p", { part: "title", class: "title" }, nothing.title), nothing.line && make("p", { part: "meta", class: "quiet" }, nothing.line)];
    const title = titles.get(now.id);
    const link = { href: `#title-${title.id}`, "data-act": "open", "data-id": title.id };
    const before = now.before.map((id) => titles.get(id)).filter(Boolean);
    return [
      make("div", { part: "layout", class: "layout" },
        make("a", { ...link, part: "poster-link", class: "poster-link", tabindex: "-1", "aria-hidden": "true" }, picture(title, "large")),
        make("div", { part: "words", class: "words" },
          make("h2", { part: "label", class: "label" }, now.label),
          make("a", { ...link, part: "title-link", class: "title-link" }, make("span", { part: "title", class: "title" }, title.title), make("span", { part: "meta", class: "quiet small" }, [title.kindName, title.time, title.year].filter(Boolean).join(" · "))),
          title.note && make("p", { part: "note", class: "next-note" }, title.note),
          before.length > 0 && make("div", { part: "before", class: "before small" }, make("span", { class: "quiet" }, "Good to see first:"), before.map((one) => make("a", { part: "before-link", class: "before-link", href: `#title-${one.id}`, "data-act": "open", "data-id": one.id }, one.title))),
          make("div", { part: "buttons", class: "buttons" },
            make("button", { part: "button", class: "button", type: "button", "data-act": "move", "data-id": title.id, "data-to": now.to }, now.button),
            now.another && make("button", { part: "another", class: "button plain", type: "button", "data-act": "pick" }, "Another one")))),
    ];
  }

  const DRAW = {
    "lo-next": () => next(),
    "lo-pick": () => {
      if (state.next) return next();
      if (state.toPick === 0) return [make("p", { part: "title", class: "title" }, "All seen")];
      return [make("p", { part: "title", class: "title" }, `${state.toPick} still to see`), make("button", { part: "button", class: "button", type: "button", "data-act": "pick" }, "Pick one for me")];
    },
    "lo-progress": () => {
      const { done, total, left } = state.progress;
      return [
        make("p", { part: "count", class: "count" }, make("b", { part: "done", class: "done" }, String(done)), ` of ${total}`),
        left && make("p", { part: "left", class: "quiet small" }, left),
        make("div", { part: "track", class: "track", role: "progressbar", "aria-label": "Seen", "aria-valuemin": "0", "aria-valuemax": String(Math.max(1, total)), "aria-valuenow": String(done), "aria-valuetext": `${done} of ${total} seen` }, make("i", { part: "bar", class: "bar", style: `width:${total === 0 ? 0 : (done / total) * 100}%` })),
      ];
    },
    "lo-route": () => state.route && [make("div", { part: "group", class: "group", role: "group", "aria-label": "Route" }, [["full", "Full"], ["short", "Short"]].map(([route, name]) => make("button", { part: state.route === route ? "choice choice-on" : "choice", class: "choice", type: "button", "aria-pressed": String(state.route === route), "data-act": "route", "data-to": route }, name)))],
    "lo-titles": () => state.sections.map(({ name, ids, done }, i) =>
      make("section", { part: `section section-${i + 1}`, class: "section", "data-key": `${i}-${name}`, "aria-label": name || "Titles" },
        (name || state.sections.length > 1) && make("header", { part: "section-head", class: "section-head" }, make("h2", { part: "section-name", class: "section-name" }, name || "Titles"), make("span", { part: "section-count", class: "quiet small" }, state.ticks ? `${done}/${ids.length}` : String(ids.length))),
        make("ul", { part: "list", class: "list", role: "list" }, ids.map((id) => make("li", { part: titles.get(id).status === "done" ? "card card-seen" : "card", class: "card", "data-key": id }, card(titles.get(id))))))),
    "lo-collections": () => state.collections.length > 0 && [make("ul", { part: "list", class: "list", role: "list", "aria-label": "Collections" }, state.collections.map(({ id, name, done, total, fronts }) =>
      make("li", { part: "card", class: "card", "data-key": id }, make("a", { part: "card-link", class: "card-link", href: `#collection-${id}`, "data-act": "collection", "data-id": id },
        titles.has(fronts[0]) ? picture(titles.get(fronts[0]), "small") : make("span", { part: "poster", class: "poster", "aria-hidden": "true" }, make("span", { part: "no-poster", class: "no-poster" }, name)),
        make("span", { part: "name", class: "name" }, name), make("span", { part: "time", class: "quiet small" }, `${done} of ${total}`)))))],
    "lo-write": () => state.write.length > 0 && [make("h2", { part: "label", class: "label" }, "Still to write"), make("ul", { part: "rows", class: "rows", role: "list" }, state.write.map(({ title, line }, i) => make("li", { "data-key": i }, make("button", { part: "row", class: "row", type: "button", "data-act": "write", "data-id": i }, make("span", { part: "name" }, title), make("span", { class: "quiet small" }, line)))))],
  };

  const STYLE = `
    :host { --lo-corner: 10px; --lo-gap: 14px; --lo-poster: 104px; --lo-shape: 2 / 3; }
    @media (min-width: 900px) { :host { --lo-gap: 22px; --lo-poster: 168px; } }
    *, ::before, ::after { box-sizing: border-box; }
    a { color: inherit; text-decoration: none; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
    p, h2, ul { margin: 0; padding: 0; list-style: none; font: inherit; }
    :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
    .quiet { color: var(--quiet); }
    .small { font-size: .875rem; line-height: 1.35; }
    .label { color: var(--quiet); font-size: .8125rem; font-weight: 600; }
    .title { display: block; font-size: 1.75rem; line-height: 1.12; font-weight: 700; text-wrap: balance; }
    .poster { display: block; width: 100%; aspect-ratio: var(--lo-shape); overflow: hidden; border-radius: var(--lo-corner); background: color-mix(in srgb, var(--words) 12%, var(--ground)); }
    .poster img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .no-poster { display: grid; place-items: center; height: 100%; padding: 10%; font-size: .8125rem; font-weight: 600; text-align: center; overflow: hidden; color: var(--words); }
    .layout { display: flex; gap: 20px; }
    .poster-link { flex: none; width: 42%; max-width: 260px; }
    .words { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 8px; }
    .title-link { display: block; min-height: 44px; }
    .next-note { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
    .before { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; }
    .before-link { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; font-weight: 600; text-decoration: underline; text-underline-offset: 4px; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 8px; }
    .button { min-height: 48px; padding: 0 20px; border-radius: 14px; background: var(--accent); color: var(--on-accent); font-weight: 650; }
    .button:active, .choice:active, .tick:active { scale: .97; }
    .plain { background: color-mix(in srgb, var(--words) 12%, var(--ground)); color: var(--words); }
    .title + .button { margin-top: 14px; }
    .done { font-size: 2.75rem; line-height: 1; font-weight: 700; font-variant-numeric: tabular-nums; }
    .track { height: 8px; margin-top: 10px; border-radius: 99px; overflow: hidden; background: color-mix(in srgb, var(--words) 18%, var(--ground)); }
    .bar { display: block; height: 100%; border-radius: inherit; background: var(--words); transition: width .6s cubic-bezier(.22, 1, .36, 1); }
    .group { display: inline-flex; padding: 3px; border-radius: 14px; background: color-mix(in srgb, var(--words) 12%, var(--ground)); }
    .choice { min-width: 88px; min-height: 44px; padding: 0 18px; border-radius: 11px; font-weight: 600; }
    .choice[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
    .section + .section { margin-top: 40px; }
    .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
    .section-name { font-size: 1.25rem; line-height: 1.2; font-weight: 700; }
    .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--lo-poster), 100%), 1fr)); gap: calc(var(--lo-gap) * 1.5) var(--lo-gap); }
    .card, :host(lo-card) { position: relative; min-width: 0; }
    .card-link { display: flex; flex-direction: column; gap: 5px; min-width: 0; border-radius: var(--lo-corner); }
    .name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; margin-top: 3px; font-size: .9375rem; line-height: 1.25; font-weight: 600; }
    .note { display: none; }
    @media (min-width: 900px) { .note { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; } }
    /* As large as the poster, so the tick lies in its corner whatever stands under it. */
    .tick-place { position: absolute; top: 0; left: 0; display: flex; align-items: flex-end; justify-content: flex-end; width: 100%; aspect-ratio: var(--lo-shape); pointer-events: none; }
    .tick { display: grid; place-items: center; width: 44px; height: 44px; pointer-events: auto; }
    .disc { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; border: 1.5px solid var(--quiet); background: var(--ground); box-shadow: 0 4px 14px rgb(0 0 0 / .3); }
    .disc svg { width: 18px; fill: none; stroke: var(--quiet); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    .tick[aria-pressed=true] .disc { border-color: var(--accent); background: var(--accent); }
    .tick[aria-pressed=true] .disc svg { stroke: var(--on-accent); }
    .rows { margin-top: 8px; }
    .rows li + li { border-top: 1px solid color-mix(in srgb, var(--words) 16%, transparent); }
    .row { display: flex; flex-direction: column; justify-content: center; width: 100%; min-height: 56px; padding: 8px 0; text-align: left; font-weight: 600; }
  `;
  /** Calm or Reduce Motion: whatever would have moved is at its end at once. */
  const STILL = "*, ::before, ::after { animation-duration: .01ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition: none !important; scroll-behavior: auto !important; }";

  class Part extends HTMLElement {
    static observedAttributes = ["for", "kind"];
    connectedCallback() {
      if (!this.shadowRoot && this.localName !== "lo-picture") {
        this.attachShadow({ mode: "open" }).addEventListener("click", onPress);
        this.shadowRoot.addEventListener("error", onBrokenPicture, true);
        this.shadowRoot.append(make("style", null, STYLE), make("style", { media: page.hasAttribute("data-calm") ? "all" : "not all", "data-still": true }, STILL), make("div", { part: "body", class: "body" }));
      }
      parts.add(this);
      this.draw();
    }
    disconnectedCallback() {
      parts.delete(this);
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw();
    }
    /** `for`: a title's id, or "next". */
    title() {
      const wanted = this.getAttribute("for");
      return titles.get(wanted === "next" ? state.next?.id : Number(wanted));
    }
    draw() {
      if (!state) return;
      const { localName } = this;
      const title = localName === "lo-card" || localName === "lo-picture" ? this.title() : null;
      const drawn = localName === "lo-picture" ? this.link(title) : localName === "lo-card" ? title && card(title) : DRAW[localName]();
      const made = make("div", { part: "body", class: "body" }, drawn || []);
      this.toggleAttribute("data-nothing", made.childNodes.length === 0);
      if (localName === "lo-picture") return matchChildren(this, made);
      this.shadowRoot.querySelector("[data-still]").media = page.hasAttribute("data-calm") ? "all" : "not all";
      match(this.shadowRoot.lastElementChild, made);
    }
    /** A film's wide picture, or its poster where it has none. */
    link(title) {
      const src = title && ((this.getAttribute("kind") === "wide" && title.wide) || title.poster?.large);
      return src && make("img", { src, alt: "", decoding: "async" });
    }
  }
  for (const name of [...Object.keys(DRAW), "lo-card", "lo-picture"]) customElements.define(name, class extends Part {});

  // A picture's link lasts ten minutes. The app is asked for new ones, not more than once a minute.
  let asked = 0;
  addEventListener("error", onBrokenPicture, true);
  function onBrokenPicture({ target }) {
    if (!(target instanceof HTMLImageElement) || Date.now() - asked < 60_000) return;
    asked = Date.now();
    say({ type: "links" });
  }

  // What the page's own script can use --------------------------------------------------------------

  function tell(listener) {
    try {
      listener(LO.data);
    } catch (error) {
      fail(error);
    }
  }
  const inSight = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => watched.get(target)?.forEach((change) => change(isIntersecting))));
  const watched = new Map();
  function watch(element, change) {
    watched.set(element, [...(watched.get(element) ?? []), change]);
    inSight.observe(element);
  }
  const LO = {
    /** The page as it is now, or null before it has come. */
    data: null,
    /** Calls back now, if there is something, and after every change. */
    on(listener) {
      listeners.add(listener);
      if (LO.data) tell(listener);
      return () => listeners.delete(listener);
    },
    /** Draws every frame while the element can be seen, and only once in Calm. */
    loop(element, draw) {
      let seen = false;
      let frame = 0;
      const step = (time) => {
        frame = 0;
        if (!seen) return;
        try {
          draw(time);
        } catch (error) {
          return fail(error);
        }
        if (!page.hasAttribute("data-calm")) frame = requestAnimationFrame(step);
      };
      const start = () => void (seen && !frame && (frame = requestAnimationFrame(step)));
      watch(element, (now) => {
        seen = now;
        start();
      });
      listeners.add(start);
    },
    open: (id, element) => open(id, element),
    openCollection: (id) => say({ type: "collection", id: Number(id), scrolled: scrolled() }),
    move: (id, status) => say({ type: "move", id: Number(id), status }),
    stars: (id, stars) => say({ type: "stars", id: Number(id), stars }),
    route: (route) => say({ type: "route", route }),
    pick: () => say({ type: "pick" }),
  };
  Object.defineProperty(window, "LO", { value: LO });

  // Showing it ----------------------------------------------------------------------------------------

  const frozen = (value) => {
    if (value && typeof value === "object") Object.values(value).forEach(frozen);
    return Object.freeze(value);
  };
  let still = null;
  function show({ page: next, look, calm, room, scrolled: from }) {
    state = next;
    titles.clear();
    for (const title of state.titles) titles.set(title.id, title);
    page.dataset.look = look;
    page.toggleAttribute("data-calm", calm);
    page.style.setProperty("--room-top", `${room.top}px`);
    page.style.setProperty("--room-bottom", `${room.bottom}px`);
    still ??= document.head.appendChild(make("style", null, STILL));
    still.media = calm ? "all" : "not all";
    LO.data = frozen(structuredClone({ ...next, look, calm }));
    parts.forEach((part) => part.draw());
    listeners.forEach(tell);
    if (!ready) whenBuilt(() => begin(from));
  }
  const whenBuilt = (then) => (document.readyState === "loading" ? addEventListener("DOMContentLoaded", then, { once: true }) : then());
  function begin(from) {
    if (ready) return;
    ready = true;
    if (from > 0) scrollTo(0, from);
    say({ type: "ready" });
    setTimeout(() => look(1), 1200);
  }

  // Looking at it ---------------------------------------------------------------------------------------

  const canBeSeen = (element) => {
    const { width, height, left, right } = element.getBoundingClientRect();
    return width >= 40 && height >= 12 && right > 0 && left < innerWidth && element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const everything = (root = document) => [...root.querySelectorAll("*")].flatMap((element) => [element, ...(element.shadowRoot ? everything(element.shadowRoot) : [])]);
  /** Where to find it in the design. Never its words: Claude reads this, and a running time isn't the app's to pass on. */
  const nameOf = (element) => {
    const host = element.getRootNode().host;
    if (host) return `${host.localName}::part(${element.getAttribute("part")?.split(" ")[0] ?? element.localName})`;
    return element.localName + (element.id ? `#${element.id}` : element.classList.length > 0 ? `.${element.classList[0]}` : "");
  };

  /** Whether every part can be seen and pressed on this screen. Something may still be fading in, so it looks twice before it says no. */
  function look(time) {
    pauseLoops();
    const needed = Object.keys(DRAW).filter((name) => NEEDED.includes(name));
    const missing = needed.filter((name) => {
      const element = document.querySelector(name);
      return !element || !(element.hasAttribute("data-nothing") || canBeSeen(element));
    });
    if (missing.length > 0 && time === 1) return void setTimeout(() => look(2), 1800);
    const faults = [];
    const screen = `at ${innerWidth} px`;
    if (page.scrollWidth > innerWidth + 1) faults.push(`The page is ${page.scrollWidth - innerWidth} px wider than the screen (${screen}).`);
    const all = everything();
    for (const name of needed) {
      const { left, right } = document.querySelector(name)?.getBoundingClientRect() ?? {};
      if (left < -1 || right > innerWidth + 1) faults.push(`<${name}> sticks out of the screen (${screen}).`);
    }
    const [above, below] = ["--room-top", "--room-bottom"].map((name) => parseFloat(page.style.getPropertyValue(name)) || 0);
    const boxes = needed.map((name) => document.querySelector(name)).filter((element) => element && !element.hasAttribute("data-nothing")).map((element) => element.getBoundingClientRect());
    if (boxes.some(({ top }) => top + scrollY < above - 1)) faults.push("A part starts under the app's own buttons: leave var(--room-top) free at the top.");
    if (boxes.some(({ bottom }) => bottom + scrollY > page.scrollHeight - below + 1)) faults.push("The end of the page lies under the tab bar: leave var(--room-bottom) free at the foot.");
    const small = all.filter((element) => element.matches("a[href], button, input, select, textarea, [role=button], [role=link]") && !element.closest("[aria-hidden=true]") && element.checkVisibility()).filter((element) => {
      const { width, height } = element.getBoundingClientRect();
      return width > 0 && (width < 43.5 || height < 43.5);
    });
    if (small.length > 0) faults.push(`${small.length === 1 ? "One thing" : `${small.length} things`} to press ${small.length === 1 ? "is" : "are"} smaller than 44 px (${screen}): ${[...new Set(small.map(nameOf))].slice(0, 3).join(", ")}.`);
    const button = document.querySelector("lo-next, lo-pick")?.shadowRoot.querySelector(".button");
    if (button) {
      const { left, top, width, height } = button.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      const over = y > 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
      if (over && !over.matches("lo-next, lo-pick")) faults.push(`Something lies over the main button: <${over.localName}>.`);
    }
    say({ type: "check", missing, faults: faults.slice(0, 12).map((fault) => fault.slice(0, 300)) });
  }
  const NEEDED = (document.currentScript.dataset.needs ?? "").split(" ");

  /** What moves for ever stands still while it can't be seen. */
  const paused = new WeakSet();
  function pauseLoops() {
    for (const animation of document.getAnimations()) {
      const target = animation.effect?.target;
      if (!target || paused.has(animation) || animation.effect.getTiming().iterations !== Infinity) continue;
      paused.add(animation);
      watch(target, (seen) => (seen ? animation.play() : animation.pause()));
    }
  }
})();
