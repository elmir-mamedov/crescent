/**
 * Onboarding: short walks around a page that show a new person where
 * everything is. The screen dims, and a spotlight glides from one part of the
 * page to the next, each with a short card. It runs on the example space
 * (example-space.ts), whose pages its cards' animations borrow. The guide in
 * Help (guide.ts) says more about each part.
 *
 * It comes in parts of a few stops each (PARTS below), never all at once: a
 * card that says "Step 1 of 13" is the first thing a new person closes. The
 * first launch runs the first part alone, and its last card offers the next
 * part or "Later". The Onboarding checklist button in the page's corner shows
 * which parts are done and which are left, and starts or resumes any of them;
 * it stays while one is left, unless the person dismisses it on purpose, so
 * skipping a part means "later", not "never". Progress is kept by the server
 * (onboarding.ts), so it survives closing the window and restarting
 * crescent. Help's Onboarding checklist opens the same list on any page, for
 * anyone, done or not.
 *
 * Each stop shows its part of crescent in use two ways: a small looping
 * animation of the action in the card (a page dragged, a phrase highlighted, a
 * question answered), and, where it can, the real thing opened on the page
 * (search shows results, the ⋯ menu and Download drop open, the note button
 * appears on a selection, the chat slides out), closed again before the next
 * stop.
 *
 * The first part starts by itself when the page's address carries
 * `?onboarding=start`, which the first visit after crescent added the example
 * space is sent to (server/onboarding.ts). A stop whose part of the page is
 * missing is skipped, so a part fits whatever page it runs on. Its look is
 * `.onboarding-*` and `.od-*` in styles.ts.
 */
import { ONBOARDING_PARTS, type OnboardingPart } from "../onboarding.js";

/** The parts, in order, with the names their cards and the checklist give them. */
const PARTS: { key: OnboardingPart; title: string }[] = [
  { key: "finding-your-way", title: "Finding your way" },
  { key: "working-on-a-page", title: "Working on a page" },
  { key: "claude", title: "Claude" },
  { key: "extras", title: "Extras" },
];
if (PARTS.map((part) => part.key).join() !== ONBOARDING_PARTS.join()) {
  throw new Error("views/onboarding.ts names other parts than onboarding.ts keeps");
}

/**
 * The corner's Onboarding checklist button. Hidden until the script has read
 * that an onboarding is under way here and has a part left; its count says how
 * many parts are done.
 */
export const ONBOARDING_BUTTON = `<button type="button" class="button secondary onboarding-button" data-onboarding-open aria-haspopup="dialog" hidden>Onboarding checklist <span class="onboarding-button-count" data-onboarding-count></span></button>`;

/** Help's way back to the checklist; the script shows it where onboarding can run. */
export const ONBOARDING_HELP_BUTTON = `<p data-onboarding-help hidden><button type="button" class="button secondary" data-onboarding-checklist>Onboarding checklist</button> Short walks around this page, a few stops each, showing where everything is.</p>`;

/**
 * The small animations the cards show, by step. Fixed markup, drawn in the
 * theme's colours; each loops on its own (`.od-*` in styles.ts).
 */
const DEMOS: Record<string, string> = {
  pages: `<div class="od-tree"><div class="od-row">Why fields?</div><div class="od-row od-drag">Feynman diagrams</div><div class="od-row od-make-room">The Standard Model</div></div>`,
  spaces: `<div class="od-spaces"><div class="od-space">🧪 Chemistry</div><div class="od-space od-space-pick">🌌 Quantum Field Theory</div><div class="od-space">📓 My notes</div></div>`,
  search: `<div class="od-search"><div class="od-input"><span class="od-typed">field</span><span class="od-caret"></span></div><div class="od-results"><div class="od-result">Why <mark>field</mark>s?</div><div class="od-result"><mark>Field</mark>s before quantum mechanics</div></div></div>`,
  buttons: `<div class="od-page"><div class="od-page-bar"><span class="od-btn">Edit</span></div><div class="od-page-view"><div class="od-line od-line-h"></div><div class="od-line"></div><div class="od-line od-line-short"></div></div><div class="od-page-md"><code>## Virtual particles</code><code>The photon in the **middle**…</code></div></div>`,
  menu: `<div class="od-menu"><div class="od-menu-row"><span>Feynman diagrams</span><span class="od-menu-dots">⋯</span></div><div class="od-menu-pop"><div>New page</div><div>Labels</div><div>Archive</div></div></div>`,
  notes: `<div class="od-notes"><p>The steps are <span class="od-hl">evenly spaced</span>: one rung always costs ħω.</p><div class="od-chips"><span>Highlight</span><span>Remark</span><span>Task</span></div></div>`,
  chat: `<div class="od-chat"><div class="od-ask">What is a virtual photon?</div><div class="od-typing"><i></i><i></i><i></i></div><div class="od-answer">A term in the calculation, not a particle you can catch.</div></div>`,
  gallery: `<div class="od-grid"><i></i><i></i><i></i><i></i><i></i><i></i></div>`,
  dashboards: `<div class="od-tasks"><div class="od-task">Add a worked example on Fock space</div><div class="od-task">Add a diagram</div><div class="od-task">Check the sources</div></div>`,
  instructions: `<div class="od-orders"><div class="od-orders-head">Space instructions</div><div class="od-orders-text">Keep ħ and c until a page sets them to 1.</div></div>`,
};

/**
 * The demos, for the page to carry in a <template> the script copies them out
 * of: they are drawn as markup here, on the server, so the script builds no
 * HTML from text (views.test.ts holds every script to that).
 */
export const ONBOARDING_DEMOS = `<template data-onboarding-demos>${Object.entries(DEMOS)
  .map(([key, html]) => `<div class="od-scene" data-onboarding-demo="${key}">${html}</div>`)
  .join("")}</template>`;


export const ONBOARDING_SCRIPT = `
(() => {
  const demos = document.querySelector("template[data-onboarding-demos]");
  function demoFor(key) {
    const scene = demos && key ? demos.content.querySelector('[data-onboarding-demo="' + key + '"]') : null;
    return scene ? scene.cloneNode(true) : null;
  }
  const PARTS = ${JSON.stringify(PARTS)};
  // Each step belongs to a part, and keeps its place in it (index), which is
  // what the server records for a part left half-way: the steps a page lacks
  // are skipped, so a part's steps on screen may be fewer.
  const STEPS = [
    { part: "finding-your-way", title: "Welcome to crescent", text: "You are in an example space, Quantum Field Theory: real pages to look around in, and yours to change or delete. This first part shows how to find your way, in three stops. The rest wait in the Onboarding checklist, at the top right, for whenever you like." },
    { part: "finding-your-way", target: ".sidebar nav.tree", demo: "pages", title: "Your pages", text: "The sidebar lists the pages of the space you are in. Click a page to open it, and drag it to move it somewhere else." },
    { part: "finding-your-way", target: ".space-current", demo: "spaces", title: "Spaces", text: "A space is a separate collection, for one subject or one project. This is the space you are in; All spaces, below it, lists the rest." },
    { part: "finding-your-way", target: ".sidebar-search", demo: "search", open: "search", title: "Search", text: "Search this space by title and by text. From anywhere, press \\u2318/Ctrl + K." },
    { part: "working-on-a-page", target: ".page-head .actions", demo: "buttons", open: "download", title: "Page buttons", text: "Edit changes the page. Diff shows its earlier versions, and Download saves it as a PDF, a Markdown file or a website." },
    { part: "working-on-a-page", target: [".tree a.active", ".tree a[data-drag-slug]"], row: true, demo: "menu", open: "menu", title: "The \\u22ef menu", text: "Point at a page in the sidebar and click \\u22ef beside it to add a page under it, give it a label, archive it or delete it." },
    { part: "working-on-a-page", target: "article.prose", demo: "notes", open: "note", title: "Notes", text: "Select any text on a page to highlight it, add a remark, or leave yourself a task to come back to." },
    { part: "claude", target: "[data-chat-open]", demo: "chat", open: "chat", title: "The chat", text: "Ask questions about your pages, or ask the chat to write a page for you. It uses Claude Code or Codex on this computer." },
    { part: "claude", target: ".instructions-button", demo: "instructions", title: "Space instructions", text: "Standing orders for any AI that writes in this space, such as a language or a tone." },
    { part: "extras", target: ".gallery-button", demo: "gallery", title: "Gallery", text: "Every image in this space. Upload images here to show them on your pages." },
    { part: "extras", target: ".dash-button", demo: "dashboards", title: "Dashboards", text: "Your open tasks, and your pages grouped by label." },
    { part: "extras", target: "[data-help-open]", title: "Help", text: "Keyboard shortcuts, the getting-started guide, and the onboarding checklist, whenever you want them." },
  ];
  const index = {};
  for (const step of STEPS) {
    index[step.part] = index[step.part] || 0;
    step.index = index[step.part]++;
  }
  const ALL_SET = { title: "You are all set", text: "That was every part. The guide in Help explains each of these in more detail. Read on through Quantum Field Theory, or make a space of your own. Enjoy crescent!" };
  const NOTHING_HERE = { title: "Not on this page", text: "This part shows things only a page in a space has. Open one, then start it again from the checklist." };

  function titleOf(part) {
    const found = PARTS.find((p) => p.key === part);
    return found ? found.title : part;
  }

  const helpRow = document.querySelector("[data-onboarding-help]");
  if (helpRow) helpRow.hidden = false;
  const cornerButton = document.querySelector("[data-onboarding-open]");
  const cornerCount = document.querySelector("[data-onboarding-count]");

  // What the server keeps (onboarding.ts): null until it has answered, and
  // if it can't, onboarding still runs, only without remembering.
  let state = null;

  function isDone(part) { return !!state && state.done.indexOf(part) !== -1; }
  function partsLeft() { return PARTS.filter((p) => !isDone(p.key)); }

  function showButton() {
    if (!cornerButton) return;
    const show = !!state && state.active && !state.dismissed && partsLeft().length > 0;
    cornerButton.hidden = !show;
    if (cornerCount) cornerCount.textContent = state ? state.done.length + "/" + PARTS.length : "";
  }

  function save(fields) {
    const body = new URLSearchParams(fields);
    return fetch("/_onboarding", { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((next) => { if (next) { state = next; showButton(); if (list) drawChecklist(); } })
      .catch(() => {});
  }

  function load() {
    return fetch("/_onboarding", { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : null))
      .then((next) => { if (next) { state = next; showButton(); } })
      .catch(() => {});
  }

  let spot = null;
  let card = null;
  let part = null;
  let steps = [];
  let at = 0;
  let lastFocus = null;
  let opened = null;
  let timers = [];

  // A step's target is a selector, or a list of them tried in order: the first
  // that finds something on screen wins.
  function targetOf(step) {
    if (!step || !step.target) return null;
    for (const selector of [].concat(step.target)) {
      const found = document.querySelector(selector);
      if (!found) continue;
      const box = found.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      return step.row ? found.closest(".tree-row") || found : found;
    }
    return null;
  }

  // What a step opens on the page: each opens the real
  // thing and says what else the spotlight should take in, and closes it again.
  const OPENERS = {
    search: {
      open() {
        const input = document.querySelector(".sidebar-search-input");
        if (!input) return;
        input.value = "field";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      },
      close() {
        const input = document.querySelector(".sidebar-search-input");
        if (!input) return;
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const panel = document.querySelector(".sidebar-search-panel");
        if (panel) panel.hidden = true;
        input.setAttribute("aria-expanded", "false");
      },
      also: () => document.querySelector(".sidebar-search-panel:not([hidden])"),
    },
    download: {
      open() { const menu = document.querySelector("[data-download-menu]"); if (menu) menu.open = true; },
      close() { const menu = document.querySelector("[data-download-menu]"); if (menu) menu.open = false; },
      also: () => document.querySelector("[data-download-menu][open] .download-menu-pop"),
    },
    menu: {
      open(target) { const menu = target && target.querySelector("details.tree-menu"); if (menu) menu.open = true; },
      close() { for (const menu of document.querySelectorAll("details.tree-menu[open]")) menu.open = false; },
      also: () => document.querySelector("details.tree-menu[open] .tree-menu-pop"),
    },
    note: {
      open(target) {
        // Select the first few words of the page, as a reader would with the
        // mouse, so the page offers its note button beside them.
        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT, {
          acceptNode: (node) => (node.textContent.trim().length > 20 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
        });
        const text = walker.nextNode();
        if (!text) return;
        const lead = text.textContent.length - text.textContent.trimStart().length;
        const words = text.textContent.slice(lead).match(/^(\\S+\\s+){0,4}\\S+/);
        const range = document.createRange();
        range.setStart(text, lead);
        range.setEnd(text, lead + (words ? words[0].length : Math.min(30, text.textContent.length - lead)));
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      },
      close() { const selection = window.getSelection(); if (selection) selection.removeAllRanges(); },
      also: () => document.querySelector(".note-add:not([hidden])"),
    },
    chat: {
      open() {
        const button = document.querySelector("[data-chat-open]");
        if (button && button.getAttribute("aria-expanded") !== "true") button.click();
      },
      close() {
        const button = document.querySelector("[data-chat-open]");
        if (button && button.getAttribute("aria-expanded") === "true") button.click();
      },
      also: () => document.querySelector("[data-chat]:not([hidden])"),
      // The panel slides out at the far side of the window from its button:
      // one box around both would light up the page between them.
      instead: true,
    },
  };

  function closeOpened() {
    timers.forEach(clearTimeout);
    timers = [];
    if (opened) {
      try { opened.close(); } catch (error) {}
      opened = null;
    }
  }

  let marked = null;
  // The part of the page the spotlight is on carries .onboarding-target, so
  // the page can show what it only shows on hover (a sidebar row's \\u22ef button).
  function mark(target) {
    if (marked === target) return;
    if (marked) marked.classList.remove("onboarding-target");
    marked = target;
    if (marked) marked.classList.add("onboarding-target");
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(className, text, onClick) {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function build() {
    spot = el("div", "onboarding-spot");
    spot.setAttribute("aria-hidden", "true");
    card = el("div", "onboarding-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "onboarding-title");
    document.body.append(spot, card);
    document.body.classList.add("onboarding-running");
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("keydown", onKey, true);
  }

  function close() {
    closeOpened();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", onKey, true);
    document.body.classList.remove("onboarding-running");
    mark(null);
    spot.remove();
    card.remove();
    spot = card = null;
    part = null;
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
  }

  /** Leave the part before its end: it waits on the checklist, from this step. */
  function later() {
    const step = steps[at];
    if (part && step && step.part === part) save({ op: "stop", part, step: String(step.index) });
    close();
  }

  /** The part's last step is behind the person: it is done. */
  function finishPart() {
    const finished = part;
    if (state && !isDone(finished)) state.done = state.done.concat(finished);
    save({ op: "done", part: finished });
    showButton();
    return finished;
  }

  function onKey(event) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (part) later(); else close(); }
    else if (!part) return;
    else if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); if (at < steps.length - 1) go(at + 1); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); go(at - 1); }
  }

  /** The box around the target and whatever the step opened beside it. */
  function boxOf(target) {
    const boxes = [target.getBoundingClientRect()];
    const extra = opened && opened.also ? opened.also() : null;
    if (extra) {
      const box = extra.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        if (opened.instead) boxes.length = 0;
        boxes.push(box);
      }
    }
    return {
      left: Math.min(...boxes.map((b) => b.left)),
      top: Math.min(...boxes.map((b) => b.top)),
      right: Math.max(...boxes.map((b) => b.right)),
      bottom: Math.max(...boxes.map((b) => b.bottom)),
    };
  }

  function place() {
    if (!spot) return;
    const target = part ? targetOf(steps[at]) : null;
    mark(target);
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!target) {
      // A card on its own: the spotlight closes to the middle and the whole page dims.
      Object.assign(spot.style, { left: vw / 2 + "px", top: vh / 2 + "px", width: "0px", height: "0px" });
      spot.classList.add("is-closed");
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      Object.assign(card.style, { left: Math.round((vw - w) / 2) + "px", top: Math.round((vh - h) / 2) + "px" });
      return;
    }
    spot.classList.remove("is-closed");
    const box = boxOf(target);
    const left = Math.max(4, box.left - pad);
    const top = Math.max(4, box.top - pad);
    const right = Math.min(vw - 4, box.right + pad);
    const bottom = Math.min(vh - 4, box.bottom + pad);
    Object.assign(spot.style, { left: left + "px", top: top + "px", width: right - left + "px", height: bottom - top + "px" });

    // The card goes beside the spotlight where it fits: below, above, right, left.
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const gap = 14;
    let x;
    let y;
    if (bottom + gap + h <= vh) { y = bottom + gap; x = left; }
    else if (top - gap - h >= 0) { y = top - gap - h; x = left; }
    else if (right + gap + w <= vw) { x = right + gap; y = top; }
    else { x = left - gap - w; y = top; }
    x = Math.min(Math.max(12, x), vw - w - 12);
    y = Math.min(Math.max(12, y), vh - h - 12);
    Object.assign(card.style, { left: Math.round(x) + "px", top: Math.round(y) + "px" });
  }

  /** Lay a card out afresh, fading it in at its new place. */
  function show(parts, buttons, focus) {
    card.replaceChildren(...parts, buttons);
    card.classList.remove("is-in");
    void card.offsetWidth;
    place();
    card.classList.add("is-in");
    if (focus) focus.focus({ preventScroll: true });
  }

  function render() {
    const step = steps[at];
    const last = at === steps.length - 1;
    const count = el("p", "onboarding-count", titleOf(part) + " \\u00b7 " + (at + 1) + " of " + steps.length);
    const title = el("h2", "onboarding-title", step.title);
    title.id = "onboarding-title";
    const parts = [count, title];
    const scene = demoFor(step.demo);
    if (scene) {
      const demo = el("div", "onboarding-demo");
      demo.setAttribute("aria-hidden", "true");
      demo.append(scene);
      parts.push(demo);
    }
    parts.push(el("p", "onboarding-text", step.text));
    const dots = el("div", "onboarding-dots");
    steps.forEach((_, i) => {
      dots.append(el("span", i === at ? "onboarding-dot is-current" : i < at ? "onboarding-dot is-done" : "onboarding-dot"));
    });
    parts.push(dots);

    const buttons = el("div", "onboarding-buttons");
    let next;
    if (!last) {
      buttons.append(button("onboarding-skip", "Later", later));
      const back = button("button secondary", "Back", () => go(at - 1));
      back.disabled = at === 0;
      next = button("button primary", "Next", () => go(at + 1));
      buttons.append(back, next);
    } else {
      // The end of the part: it is done whichever way the person goes on.
      const after = PARTS.find((p) => p.key !== part && !isDone(p.key) && runnable(p.key));
      const back = button("button secondary", "Back", () => go(at - 1));
      back.disabled = at === 0;
      if (after) {
        buttons.append(button("onboarding-skip", "Later", () => { finishPart(); close(); }));
        next = button("button primary", "Next: " + after.title, () => { finishPart(); run(after.key, 0); });
        buttons.append(back, next);
      } else {
        next = button("button primary", "Done", () => {
          finishPart();
          if (state && partsLeft().length === 0) allSet(); else close();
        });
        buttons.append(back, next);
      }
    }
    show(parts, buttons, next);
  }

  /** A card on its own, with nothing to point at. */
  function note(content) {
    part = null;
    closeOpened();
    const title = el("h2", "onboarding-title", content.title);
    title.id = "onboarding-title";
    const buttons = el("div", "onboarding-buttons");
    const done = button("button primary", "Done", close);
    buttons.append(done);
    show([title, el("p", "onboarding-text", content.text)], buttons, done);
  }

  function allSet() { note(ALL_SET); }

  function go(index) {
    if (index < 0 || index >= steps.length) return;
    closeOpened();
    at = index;
    const step = steps[at];
    const target = targetOf(step);
    if (target && typeof target.scrollIntoView === "function") {
      const box = target.getBoundingClientRect();
      if (box.top < 0 || box.bottom > window.innerHeight) target.scrollIntoView({ block: "center" });
    }
    if (step.open && OPENERS[step.open] && target) {
      const opener = OPENERS[step.open];
      opened = opener;
      // Once the click on Next has run its course: the page closes an open
      // menu on any click outside it, which would shut one opened during it.
      timers.push(setTimeout(() => {
        try { opener.open(target); } catch (error) { if (opened === opener) opened = null; }
        place();
      }, 0));
      // What opens may take a moment to arrive (search results, the chat
      // sliding out): follow it as it does.
      for (const ms of [150, 450, 900]) timers.push(setTimeout(place, ms));
    }
    render();
  }

  /** The steps of a part this page can show. */
  function stepsOf(key) {
    return STEPS.filter((step) => step.part === key && (!step.target || targetOf(step)));
  }

  /** A part this page can show something of beyond a card on its own. */
  function runnable(key) {
    return stepsOf(key).some((step) => step.target);
  }

  /** Run a part from the step with this index in it, or the nearest after. */
  function run(key, from) {
    closeChecklist();
    const available = stepsOf(key);
    if (!spot) {
      lastFocus = document.activeElement;
      const help = document.querySelector("[data-help-dialog]");
      if (help && help.open && typeof help.close === "function") help.close();
      build();
    }
    if (!available.some((step) => step.target)) { note(NOTHING_HERE); return; }
    part = key;
    steps = available;
    const start = steps.findIndex((step) => step.index >= (from || 0));
    go(start === -1 ? 0 : start);
  }

  // The checklist: the parts, which are done and which are left, each started
  // or resumed from here.
  let list = null;

  function closeChecklist() {
    if (!list) return;
    const dialog = list;
    list = null;
    if (dialog.open) dialog.close();
    dialog.remove();
  }

  function drawChecklist() {
    if (!list) return;
    const head = el("div", "onboarding-list-head");
    const title = el("h2", "onboarding-title", "Onboarding");
    title.id = "onboarding-list-title";
    head.append(title, button("onboarding-list-close", "\\u00d7", closeChecklist));
    head.lastChild.setAttribute("aria-label", "Close the checklist");
    const intro = el("p", "onboarding-text", "Short walks around crescent, a few stops each. Take them in any order, whenever you like.");
    const items = el("ol", "onboarding-list");
    let first = null;
    for (const p of PARTS) {
      const item = el("li", "onboarding-item");
      const done = isDone(p.key);
      const resume = state && state.resume && state.resume.part === p.key ? state.resume.step : null;
      item.classList.add(done ? "is-done" : resume !== null ? "is-started" : "is-left");
      const tick = el("span", "onboarding-item-mark", done ? "\\u2713" : "");
      tick.setAttribute("aria-hidden", "true");
      const name = el("span", "onboarding-item-name", p.title);
      const stops = STEPS.filter((step) => step.part === p.key).length;
      const status = el("span", "onboarding-item-status", done ? "Done" : resume !== null ? "Started" : stops + " stops");
      const label = done ? "Again" : resume !== null ? "Continue" : "Start";
      const action = button(done ? "button secondary" : "button primary", label, () => run(p.key, done ? 0 : resume || 0));
      action.setAttribute("aria-label", label + ": " + p.title);
      if (!first && !done) first = action;
      item.append(tick, name, status, action);
      items.append(item);
    }
    const foot = el("div", "onboarding-buttons");
    if (state && state.active && !state.dismissed && partsLeft().length > 0) {
      foot.append(button("onboarding-skip", "Dismiss the checklist", () => {
        state.dismissed = true;
        save({ op: "dismiss" });
        showButton();
        closeChecklist();
      }));
    }
    foot.append(button("button secondary", "Close", closeChecklist));
    list.replaceChildren(head, intro, items, foot);
    return first;
  }

  function openChecklist() {
    if (spot) close();
    const help = document.querySelector("[data-help-dialog]");
    if (help && help.open && typeof help.close === "function") help.close();
    closeChecklist();
    list = el("dialog", "onboarding-checklist");
    list.setAttribute("aria-labelledby", "onboarding-list-title");
    list.addEventListener("close", () => { if (list) { list.remove(); list = null; } });
    list.addEventListener("click", (event) => { if (event.target === list) closeChecklist(); });
    document.body.append(list);
    const first = drawChecklist();
    list.showModal();
    if (first) first.focus();
    // What another window changed since this page loaded.
    load().then(() => { if (list) drawChecklist(); });
  }

  window.kb25Onboarding = openChecklist;
  if (cornerButton) cornerButton.addEventListener("click", openChecklist);
  for (const help of document.querySelectorAll("[data-onboarding-checklist]")) help.addEventListener("click", openChecklist);

  const params = new URL(window.location.href).searchParams;
  const ready = load();
  if (params.get("onboarding") === "start") {
    const url = new URL(window.location.href);
    url.searchParams.delete("onboarding");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    // After the page has laid itself out, so the spotlight lands where things
    // are, and the server has said where the person got to.
    const begin = () => ready.then(() => setTimeout(() => {
      if (spot || list) return;
      const first = PARTS[0].key;
      run(first, state && state.resume && state.resume.part === first ? state.resume.step : 0);
    }, 400));
    if (document.readyState === "complete") begin();
    else window.addEventListener("load", begin, { once: true });
  }
})();
`;
