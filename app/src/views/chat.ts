import { MAX_ATTACHMENT_BYTES, MAX_DOCUMENT_BYTES, MAX_DOCUMENTS, MAX_IMAGES, MAX_VIEW_BYTES } from "../chat.js";
import { IMAGE_ACCEPT } from "../gallery.js";
import { escapeHtml } from "./html.js";

/**
 * The chat drawer: the corner button that opens it, its markup, and the script
 * that runs a conversation with the person's Claude Code or Codex (chat.ts on the
 * server).
 */

/** Sparkles in the top-right corner that open and close the chat drawer. */
export const CHAT_BUTTON = `<button type="button" class="chat-button" data-chat-open aria-expanded="false" aria-label="Chat" title="Chat — ask a question, or ask for a page">
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.94 15.5a2 2 0 0 0-1.44-1.44l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" /><path d="M20 3v4M22 5h-4M4 17v2M5 18H3" /></svg>
  </button>`;

/**
 * The chat drawer, on every page with the corner. `slug` is the page being
 * viewed, sent with each message so "this page" means something to Claude.
 * The drawer starts hidden; CHAT_SCRIPT opens it before first paint when it
 * was open on the last page, showing what it showed there, so moving between
 * pages neither makes it jump nor blanks it while the server answers. A page
 * Back or Forward puts back gets the same, not the drawer it was left with.
 * Images and PDFs go with a message from the paperclip under the box, or
 * dropped anywhere on the drawer; passages of a page, from "Add to chat" on
 * a selection of it.
 */
export function chatDrawer(slug: string): string {
  return `<section class="chat-drawer" data-chat data-chat-slug="${escapeHtml(slug)}" aria-label="Chat" hidden>
  <div class="chat-head">
    <h2 class="chat-title" data-chat-title>New chat</h2>
    <span class="chat-engine" data-chat-engine hidden></span>
    <button type="button" class="chat-icon-button" data-chat-history-open aria-label="Earlier chats" title="Earlier chats">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
    </button>
    <button type="button" class="chat-icon-button" data-chat-new aria-label="New chat" title="New chat">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14" /></svg>
    </button>
    <button type="button" class="chat-icon-button" data-chat-close aria-label="Close chat" title="Close chat">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  </div>
  <div class="chat-history" data-chat-history hidden></div>
  <div class="chat-setup" data-chat-setup hidden></div>
  <div class="chat-log" data-chat-log></div>
  <div class="chat-activity" data-chat-activity hidden>
    <button type="button" class="chat-activity-line" data-chat-steps-toggle aria-expanded="false" disabled>
      <span class="chat-activity-text" data-chat-activity-text role="status"></span>
    </button>
  </div>
  <div class="chat-drop" data-chat-drop hidden>Drop images or PDFs to attach them</div>
  <form class="chat-form" data-chat-form>
    <div class="chat-composer">
      <div class="chat-attachments" data-chat-attachments hidden></div>
      <div class="chat-quotes" data-chat-quotes hidden></div>
      <textarea class="chat-input" data-chat-input rows="1" aria-label="Message" placeholder="Ask anything, or ask for a page…"></textarea>
      <div class="chat-toolbar">
        <button type="button" class="chat-icon-button" data-chat-attach aria-label="Attach images or PDFs" title="Attach images or PDFs, or drop them onto the chat">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
        </button>
        <input type="file" data-chat-file accept="${IMAGE_ACCEPT},.pdf,application/pdf" multiple hidden />
        <label class="chat-pages" title="Write the answer into the knowledge base as pages, not into the chat"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.38 3.62a1 1 0 0 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.85z" /></svg><input type="checkbox" data-chat-pages /> Write to KB</label>
        <button type="button" class="chat-send chat-stop" data-chat-stop aria-label="Stop" title="Stop" hidden>
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" /></svg>
        </button>
        <button type="submit" class="chat-send" data-chat-send aria-label="Send" title="Send">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
        </button>
      </div>
    </div>
    <div class="chat-meta chat-run" data-chat-run hidden>
      <div class="chat-engines" data-chat-engines role="radiogroup" aria-label="Run this chat on" hidden></div>
      <select class="chat-select" data-chat-model aria-label="Model" title="The model the next message runs on"></select>
      <select class="chat-select" data-chat-effort aria-label="Effort" title="How much the model thinks before it answers"></select>
    </div>
  </form>
</section>`;
}

/**
 * The drawer's behaviour. A turn runs on the server (chat.ts), so this only
 * shows threads and follows a turn's event stream: a page that loads mid-turn
 * draws the thread so far, then attaches to the stream, which replays the turn
 * from its question. Server text goes in as text. A reply is the one piece of
 * HTML: the server rendered it from Markdown with raw HTML off, and it is
 * parsed with DOMParser, whose documents never run scripts, then moved in.
 *
 * Every view is a page load of its own, and a drawer that waited on the server
 * came up empty on each one, then filled in (feedback #102). So each page keeps
 * what its drawer shows as it goes (keepView), the next one draws that before
 * its first paint (restoreView), and the thread as the server has it then
 * takes its place in one step (settle), changing only what has changed.
 *
 * The chat belongs to the window, not to a page: what the drawer shows is
 * drawn from what the window keeps (show), and a page holds nothing of it the
 * window does not have too. A page that Back or Forward puts back from the
 * back/forward cache has its drawer as it was when the page was left, so it
 * forgets that (forget) and is drawn again, the way a page that has just
 * loaded is (feedback #129). Anything new the drawer keeps goes in the
 * window's storage, read in show, and anything new a page holds of the chat
 * goes back to how a fresh page has it in forget.
 *
 * An attached image is sent as it is, for the agent to put on a page, along
 * with a smaller JPEG drawn from it here, which is what the model is shown:
 * the server has no way to shrink an image, and a screenshot is often more
 * than Claude takes.
 *
 * The limits on what a message carries are the server's (chat.ts), written
 * into this script, and a file that would go over one is left out when it is
 * attached, not refused once the message is sent: what is attached can then
 * always be sent (feedback #124).
 *
 * A passage selected on a page goes with the next message too ("Add to
 * chat", which NOTES_SCRIPT offers on a selection): its words, the page and
 * heading it is from, and the text either side of it, so that the model knows
 * which words "this" in the message means (feedback #116). Passages and
 * words keep the order they were written in, since the words after a passage
 * are about it: adding one moves what is in the box to before it, and leaves
 * the box for what is to be said about it.
 */
export const CHAT_SCRIPT = `
(() => {
  const drawer = document.querySelector("[data-chat]");
  const toggle = document.querySelector("[data-chat-open]");
  if (!drawer || !toggle) return;
  const $ = (sel) => drawer.querySelector(sel);
  const log = $("[data-chat-log]");
  const setup = $("[data-chat-setup]");
  const history = $("[data-chat-history]");
  const activity = $("[data-chat-activity]");
  const activityLine = $("[data-chat-activity-text]");
  const stepsToggle = $("[data-chat-steps-toggle]");
  const form = $("[data-chat-form]");
  const input = $("[data-chat-input]");
  const pages = $("[data-chat-pages]");
  const sendBtn = $("[data-chat-send]");
  const stopBtn = $("[data-chat-stop]");
  const titleEl = $("[data-chat-title]");
  const engineLabel = $("[data-chat-engine]");
  const enginePicker = $("[data-chat-engines]");
  const runRow = $("[data-chat-run]");
  const modelPicker = $("[data-chat-model]");
  const effortPicker = $("[data-chat-effort]");
  const attachButton = $("[data-chat-attach]");
  const fileInput = $("[data-chat-file]");
  const strip = $("[data-chat-attachments]");
  const dropZone = $("[data-chat-drop]");
  const quoteStrip = $("[data-chat-quotes]");
  const slug = drawer.dataset.chatSlug || "";

  // The person's choices (the engine, its model and effort, Write to KB) are
  // kept in localStorage, for every window and every launch. The chat itself
  // (the drawer open or closed, the thread open, the message being written
  // and its passages, the turn's steps listed or not) is kept in
  // sessionStorage, which this window alone reads: it outlasts going to
  // another page, and a new launch of crescent starts with the drawer
  // closed, on a new chat, with the earlier ones in the history (feedback
  // #120).
  const keep = (storage) => ({
    get(key) {
      try { return storage().getItem("kb25.chat." + key); } catch { return null; }
    },
    set(key, value) {
      try {
        if (value === null) storage().removeItem("kb25.chat." + key);
        else storage().setItem("kb25.chat." + key, value);
      } catch {}
    },
  });
  const saved = keep(() => localStorage);
  const session = keep(() => sessionStorage);
  // Through 0.24.0 the chat was kept in localStorage too, so a launch opened
  // the drawer as the last one left it, on its chat and draft. Drop this once
  // those copies have updated.
  for (const key of ["open", "thread", "draft", "quotes"]) saved.set(key, null);

  // The message being written survives going to another page, which is a
  // page load that starts the drawer over: its text and passages are kept
  // with the rest of the chat, and its images and PDFs, which sessionStorage
  // cannot hold, as the files themselves in IndexedDB, under a name this
  // window keeps in sessionStorage. A page that finds no name there is the
  // first of a new launch, and clears what earlier ones left, a file a send
  // was refused for among them; in a browser a new tab is one too, and
  // another tab open then keeps its files only until it goes to another
  // page. Where IndexedDB is out of reach (a private window, say) the files
  // are simply not kept, as before.
  const draftImages = (() => {
    let name = session.get("files");
    const fresh = !name;
    if (fresh) {
      name = newId();
      session.set("files", name);
    }
    let db = null;
    const open = () => {
      if (!db) {
        db = new Promise((resolve) => {
          try {
            const req = indexedDB.open("kb25.chat", 1);
            req.onupgradeneeded = () => req.result.createObjectStore("draft");
            req.onsuccess = () => resolve(req.result);
            req.onerror = req.onblocked = () => resolve(null);
          } catch {
            resolve(null);
          }
        });
      }
      return db;
    };
    // Each call opens its transaction in the order it was made, so saves
    // land in order however quickly they follow one another.
    const run = async (mode, act) => {
      const store = await open();
      if (!store) return undefined;
      return new Promise((resolve) => {
        try {
          const tx = store.transaction("draft", mode);
          const req = act(tx.objectStore("draft"));
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = tx.onabort = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      });
    };
    // Queued first, so this page's own saves land after it.
    if (fresh) run("readwrite", (store) => store.clear());
    return {
      get: () => run("readonly", (store) => store.get(name)),
      set: (files) =>
        run("readwrite", (store) =>
          files.length
            ? store.put(files.map((file) => ({ name: file.name, type: file.type, blob: file })), name)
            : store.delete(name)
        ),
    };
  })();

  let threadId = session.get("thread");
  let source = null;
  let streaming = null;
  let busy = false;
  let loaded = false;
  // Counts the loads of a thread, so that only the last one asked for is drawn.
  let loads = 0;
  // The thread the log shows (null for a new chat), and where its messages
  // go: a node, the log or one out of sight, with the messages drawn in it.
  let shownThread = null;
  let pane = { node: log, messages: [] };
  // Every engine and its state, from /_chat/status; and the open thread's
  // engine, or null while the chat is new and its engine can still be picked.
  let engines = [];
  let threadEngine = null;
  // The images and PDFs going with the next message: each file, whether it is
  // a PDF, and for an image a URL to show it by and the copy for the model (a
  // promise of a JPEG, or of null).
  let attachments = [];
  const MAX_IMAGES = ${MAX_IMAGES};
  const MAX_DOCUMENTS = ${MAX_DOCUMENTS};
  const MAX_DOCUMENT_BYTES = ${MAX_DOCUMENT_BYTES};
  const MAX_ATTACHMENT_BYTES = ${MAX_ATTACHMENT_BYTES};
  const MAX_VIEW_BYTES = ${MAX_VIEW_BYTES};
  // The passages going with the next message, in the order they were added,
  // each with the words written before it (\`lead\`), since the one before or
  // the start; the box holds the words after the last. Kept with the draft as
  // it goes from page to page.
  let quotes = [];
  const MAX_QUOTES = 5;
  const MAX_QUOTE_LENGTH = 10000;
  // How much of the text either side of a passage goes with it.
  const QUOTE_CONTEXT = 160;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // crypto.randomUUID needs a secure context, which a LAN host over plain
  // HTTP is not; the fallback builds the same shape from random bytes.
  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  async function getJson(url) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store" });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  function setOpen(open) {
    document.body.classList.toggle("chat-open", open);
    drawer.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    session.set("open", open ? "1" : null);
    // A hidden box has no height to measure, so a draft put back while the
    // drawer was closed is sized once it shows.
    if (!open) return;
    autosize();
    for (const box of quoteStrip.querySelectorAll("textarea")) autosize(box);
  }

  function setPages(on) {
    pages.checked = on;
    drawer.toggleAttribute("data-pages", on);
    saved.set("pages", on ? "1" : null);
    setPlaceholder();
  }

  // What the box asks for: pages with Write to KB on, else words about the
  // last passage when there is one.
  function setPlaceholder() {
    input.placeholder = pages.checked
      ? "What should the pages cover?"
      : quotes.length
        ? "Ask about passage " + quotes.length + "…"
        : "Ask anything, or ask for a page…";
  }

  function setBusy(on) {
    busy = on;
    sendBtn.hidden = on;
    stopBtn.hidden = !on;
    clearInterval(ticker);
    ticker = on ? setInterval(tick, 1000) : null;
    if (on) return;
    setActivity("");
    setSteps([]);
    // A turn that kept its steps made them a message of the thread (attach);
    // one that left none takes them with its line.
    if (stepBlock) stepBlock.remove();
    stepBlock = null;
    // CHANGES_SCRIPT holds its reload while a turn runs.
    document.dispatchEvent(new Event("kb25:chat-idle"));
  }

  function setActivity(text) {
    activityLine.textContent = text;
    activity.hidden = !text;
  }

  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  // A turn's tool calls, oldest first, in the log under its question and
  // over its reply (feedback #130): a row saying how long the turn worked,
  // which opens and closes them, and the list, each step joined to the next.
  // The running turn's are \`steps\`, each { state, text } at its place in
  // the turn (the server's step events, chat.ts), in \`stepBlock\`, which
  // the activity line opens and closes too, and whose row counts the time
  // up from the turn's question; when the turn ends the block stays, as the
  // steps message the thread keeps, with the time the turn took. Whether
  // steps are open is kept for the window, so a list left open stays open
  // from page to page and turn to turn; a past turn's row opens or closes
  // that turn's alone.
  let steps = [];
  let stepBlock = null;
  let turnStart = 0;
  let ticker = null;
  const stepsOpen = () => session.get("steps") === "1";

  // "42s", "1m 5s", "1h 2m".
  function duration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60);
    if (m < 60) return m + "m" + (s % 60 ? " " + (s % 60) + "s" : "");
    return Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "");
  }

  // A finished turn's row; one kept before turns were timed says only Steps.
  const workedFor = (took) => (typeof took === "number" ? "Worked for " + duration(took) : "Steps");

  function tick() {
    if (stepBlock) stepBlock.firstChild.textContent = "Working for " + duration(Date.now() - turnStart);
  }

  function stepsBlock(open, label) {
    const block = el("div", "chat-steps");
    const head = el("button", "chat-steps-head", label);
    head.type = "button";
    const list = el("ol", "chat-steps-list");
    block.append(head, list);
    head.addEventListener("click", () => {
      if (block === stepBlock) return toggleSteps();
      openBlock(block, list.hidden);
    });
    openBlock(block, open);
    return block;
  }

  function openBlock(block, open) {
    block.lastChild.hidden = !open;
    block.firstChild.setAttribute("aria-expanded", String(open));
  }

  function fillBlock(block, list) {
    block.lastChild.replaceChildren(
      ...list.map((step) => {
        const item = el("li", "", step.text);
        item.dataset.state = step.state;
        return item;
      })
    );
  }

  function setSteps(list) {
    steps = list;
    drawSteps();
  }

  function setStep(step) {
    steps[step.n] = { state: step.state, text: step.text };
    drawSteps();
  }

  function drawSteps() {
    const stick = nearBottom();
    const list = steps.filter(Boolean);
    const open = !!list.length && stepsOpen();
    if (stepBlock) {
      fillBlock(stepBlock, list);
      stepBlock.hidden = !list.length;
      openBlock(stepBlock, open);
      tick();
    }
    stepsToggle.disabled = !list.length;
    stepsToggle.setAttribute("aria-expanded", String(open));
    stepsToggle.title = list.length ? (open ? "Hide the steps" : "Show the steps this turn has taken") : "";
    if (stick) scrollDown();
  }

  function toggleSteps() {
    const open = !stepsOpen();
    session.set("steps", open ? "1" : null);
    drawSteps();
    // Opened, it shows, though the log was being read lower down.
    if (open && stepBlock && stepBlock.isConnected) stepBlock.scrollIntoView({ block: "nearest" });
  }

  stepsToggle.addEventListener("click", toggleSteps);

  function showEmpty() {
    const empty = el("div", "chat-empty");
    empty.append(
      el("span", "chat-empty-mark"),
      el("p", "", "Ask about anything, or ask for a page. Switch on Write to KB to have the answer written as pages instead.")
    );
    log.replaceChildren(empty);
  }

  function showError(text) {
    log.querySelector(".chat-empty")?.remove();
    log.append(el("div", "chat-msg chat-error", text));
    scrollDown();
  }

  const ready = () => engines.filter((engine) => engine.status.state === "ok");
  const engineName = (id) => (engines.find((engine) => engine.id === id) || { name: id }).name;

  // A new chat's engine: the one picked last time while it is ready, else the first ready.
  function chosenEngine() {
    const list = ready();
    const last = saved.get("engine");
    return (list.find((engine) => engine.id === last) || list[0] || {}).id;
  }

  // The switch shows only for a new chat with two engines ready; a thread
  // keeps the engine it began with, which its label names instead.
  function renderEngines() {
    const list = ready();
    const both = list.length > 1;
    engineLabel.hidden = !(both && threadEngine);
    engineLabel.textContent = threadEngine ? engineName(threadEngine) : "";
    enginePicker.hidden = !(both && !threadEngine);
    if (!enginePicker.hidden) {
      const current = chosenEngine();
      enginePicker.replaceChildren(
        ...list.map((engine) => {
          const button = el("button", "", engine.name.split(" ")[0]);
          button.type = "button";
          button.setAttribute("role", "radio");
          button.setAttribute("aria-checked", String(engine.id === current));
          button.title = "Run this chat on " + engine.name;
          button.addEventListener("click", () => {
            saved.set("engine", engine.id);
            renderEngines();
          });
          return button;
        })
      );
    }
    renderRun();
  }

  const EFFORTS = { minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra" };

  // The model and effort the next message runs with, from what its engine
  // listed: each engine's last pick, else what it starts on (start). An
  // effort the model does not take gives way to the start's, then high, then
  // the model's lowest; a model that takes none shows no effort at all.
  function renderRun() {
    const engine = engines.find((e) => e.id === (threadEngine || chosenEngine())) || {};
    const models = engine.models;
    const option = (value, text) => {
      const node = el("option", "", text);
      node.value = value;
      return node;
    };
    if (models) {
      const model =
        models.find((m) => m.id === saved.get("model." + engine.id)) ||
        models.find((m) => m.id === engine.start.model) ||
        models[0];
      modelPicker.replaceChildren(...models.map((m) => option(m.id, m.name)));
      modelPicker.value = model.id;
      const efforts = model.efforts;
      effortPicker.replaceChildren(...efforts.map((e) => option(e, (EFFORTS[e] || e) + " effort")));
      const wanted = [saved.get("effort." + engine.id), engine.start.effort, "high"];
      effortPicker.value = wanted.find((e) => efforts.includes(e)) || efforts[0] || "";
      modelPicker.hidden = false;
      effortPicker.hidden = !efforts.length;
    } else {
      modelPicker.replaceChildren();
      effortPicker.replaceChildren();
      modelPicker.hidden = effortPicker.hidden = true;
    }
    // The row under the box also carries the engine switch, so it shows while either does.
    runRow.hidden = !models && enginePicker.hidden;
  }

  const HELP = {
    claude: { url: "https://claude.com/claude-code", login: "claude", update: "claude update" },
    codex: { url: "https://github.com/openai/codex", login: "codex login", update: "codex update" },
  };

  // What one engine still needs before it can run.
  function engineHelp(engine) {
    const help = HELP[engine.id] || {};
    const status = engine.status;
    const code = (text) => el("code", "", text);
    const name = el("strong", "", engine.name);
    if (status.state === "missing") {
      const link = el("a", "", (help.url || "").replace("https://", ""));
      link.href = help.url || "#";
      link.target = "_blank";
      link.rel = "noopener";
      return [name, " isn't installed. Install it from ", link, " and sign in."];
    }
    if (status.state === "signed-out") {
      return [name, " is installed but not signed in. Run ", code(help.login), " in a terminal and sign in."];
    }
    if (status.state === "too-old") {
      return [name, " " + status.version + " is too old for the chat, which needs " + status.minimum + " or newer. Run ", code(help.update), " in a terminal."];
    }
    if (status.state === "broken") {
      return [name, " at " + (status.path || "?") + " didn't answer as expected" + (status.detail ? ": " + status.detail : ".")];
    }
    return [name, " is ready."];
  }

  // Neither engine is ready: say what each needs.
  function showSetup() {
    const p = (...nodes) => { const para = el("p"); para.append(...nodes); return para; };
    const parts = [p("The chat runs on Claude Code or Codex, and neither is ready on this computer.")];
    for (const engine of engines) parts.push(p(...engineHelp(engine)));
    parts.push(p("Then press Retry."));
    const retry = el("button", "button secondary", "Retry");
    retry.type = "button";
    retry.addEventListener("click", () => start(true));
    parts.push(retry);
    setup.replaceChildren(...parts);
    setup.hidden = false;
    form.hidden = true;
    log.hidden = true;
  }

  const VERBS = {
    created: "Created", updated: "Updated", moved: "Moved", renamed: "Renamed",
    archived: "Archived", restored: "Restored", deleted: "Deleted", noted: "Left a note on",
    added: "Added",
  };

  // The server's account of what a turn wrote, every page linked, and an added image to its gallery.
  function reportCard(changes) {
    const card = el("div", "chat-msg chat-report");
    card.append(el("div", "chat-report-head", "Done"));
    const list = el("ul", "chat-report-list");
    for (const change of changes) {
      const item = el("li");
      // What changed picks the row's icon: a page, a folder, a space, an image or a file.
      item.dataset.what = change.what;
      const verb = VERBS[change.kind] || change.kind;
      item.append(el("span", "chat-report-verb", change.what === "page" ? verb + " " : verb + " " + change.what + " "));
      if (change.href) {
        const link = el("a", "", change.title);
        link.href = change.href;
        item.append(link);
      } else {
        // Nothing to link: a deletion, or a file, which has no page of its own.
        item.append(el("span", change.kind === "deleted" ? "chat-report-gone" : "", change.title));
      }
      item.append(el("span", "chat-report-slug", change.slug));
      list.append(item);
    }
    card.append(list);
    return card;
  }

  // Draw a message at the end of \`into\` (the log, unless a thread is being
  // drawn out of sight), counted among the messages drawn there.
  function renderMessage(message, into = pane) {
    const node = into.node;
    into.messages.push(message);
    node.querySelector(".chat-empty")?.remove();
    if (message.role === "user") {
      const bubble = el("div", "chat-msg chat-user");
      if (message.forcePages) bubble.append(el("span", "chat-tag", "Write to KB"));
      if (message.images && message.images.length) {
        const row = el("div", "chat-user-images");
        for (const image of message.images) {
          const link = el("a");
          link.href = image.href;
          link.target = "_blank";
          link.rel = "noopener";
          link.title = image.name;
          const img = el("img");
          img.src = image.href;
          img.alt = image.name;
          link.append(img);
          row.append(link);
        }
        bubble.append(row);
      }
      if (message.documents && message.documents.length) {
        const row = el("div", "chat-user-documents");
        for (const document of message.documents) {
          const link = el("a", "chat-document");
          link.href = document.href;
          link.target = "_blank";
          link.rel = "noopener";
          link.title = document.name;
          link.append(el("span", "chat-document-badge", "PDF"), el("span", "chat-document-name", document.name));
          row.append(link);
        }
        bubble.append(row);
      }
      if (message.parts) {
        // Words and passages in the order they were written, each passage
        // numbered as the model was told of it, and linked to its page.
        let n = 0;
        for (const part of message.parts) {
          if (!part.quote) {
            bubble.append(el("div", "chat-user-text", part.text));
            continue;
          }
          const link = el("a", "chat-quote");
          link.href = part.quote.href;
          link.title = part.quote.text;
          link.append(el("span", "chat-quote-text", part.quote.text), quoteSource(++n, part.quote));
          bubble.append(link);
        }
      } else if (message.text) bubble.append(el("div", "chat-user-text", message.text));
      node.append(bubble);
    } else if (message.role === "assistant") {
      const reply = el("div", "chat-msg chat-assistant prose");
      reply.append(...new DOMParser().parseFromString(message.html, "text/html").body.childNodes);
      node.append(reply);
    } else if (message.role === "steps") {
      const block = stepsBlock(stepsOpen(), workedFor(message.took));
      fillBlock(block, message.steps || []);
      node.append(block);
    } else if (message.role === "report") {
      node.append(reportCard(message.changes));
    } else if (message.role === "error") {
      node.append(el("div", "chat-msg chat-error", message.text));
    }
  }

  function closeSource() {
    if (source) source.close();
    source = null;
    streaming = null;
  }

  // Put a thread drawn out of sight in the log, in place of what it shows, in
  // one step: the same thread as the last page left it changes only where the
  // two differ, and stays where it was being read; another opens at its end.
  function settle(next) {
    const keep = next.thread === shownThread && !nearBottom() ? log.scrollTop : null;
    log.replaceChildren(next.node);
    pane = { node: log, messages: next.messages };
    shownThread = next.thread;
    if (!log.childElementCount) showEmpty();
    if (keep === null) scrollDown();
    else log.scrollTop = keep;
  }

  // Follow the running turn. Its stream replays the turn from its question,
  // so whoever attaches mid-turn sees all of it. Attached to load a thread,
  // it draws the replay out of sight into \`next\`, which holds the rest of the
  // thread, and settles it once the stream says it has caught up ("live"):
  // drawn in the log as it came, the turn so far blinked out and back in.
  function attach(next) {
    closeSource();
    setBusy(true);
    let into = next || pane;
    let pending = !!next;
    // The turn's question, which its steps go under.
    let question = null;
    const say = (text) => {
      if (pending) next.activity = text;
      else setActivity(text);
    };
    const step = (event) => {
      if (pending) next.steps[event.n] = { state: event.state, text: event.text };
      else setStep(event);
    };
    say("Thinking…");
    // The stream replays every step from the first; out of sight, the list
    // the last page left stands until it has.
    if (pending) next.steps = [];
    else setSteps([]);
    const es = new EventSource("/_chat/threads/" + threadId + "/events");
    source = es;
    let seen = false;
    let dropped = false;
    es.onerror = () => { dropped = true; };
    es.onmessage = (e) => {
      let event;
      try { event = JSON.parse(e.data); } catch { return; }
      if (event.type === "live") {
        if (!pending) return;
        pending = false;
        // The line first, then the log to its end above it (see restoreView).
        setActivity(next.activity);
        if (question && stepBlock) question.after(stepBlock);
        setSteps(next.steps);
        settle(next);
        into = pane;
        return;
      }
      const stick = !pending && nearBottom();
      if (event.type === "done") {
        es.close();
        if (source === es) source = null;
        streaming = null;
        setBusy(false);
        // Nothing seen, the stream broke on the way (a restart), or it ended
        // before it caught up: the thread as stored is the only account of
        // the turn.
        if (!seen || dropped || pending) loadThread();
        return;
      }
      seen = true;
      if (event.type === "user") {
        renderMessage(event.message, into);
        question = into.node.lastChild;
        turnStart = Date.parse(event.message.at) || Date.now();
        // Out of sight, the block the last page drew stays in view until live.
        if (!stepBlock) stepBlock = stepsBlock(false, "");
        if (!pending) question.after(stepBlock);
      } else if (event.type === "text") {
        if (!streaming) {
          streaming = el("div", "chat-msg chat-assistant chat-streaming");
          into.node.append(streaming);
        }
        streaming.textContent += event.text;
      } else if (event.type === "activity") {
        say(event.text);
      } else if (event.type === "step") {
        step(event);
      } else if (event.type === "message" && event.message.role === "steps" && stepBlock && question) {
        // The turn's steps as the thread keeps them: the block stays where it is.
        into.messages.push(event.message);
        fillBlock(stepBlock, event.message.steps || []);
        stepBlock.firstChild.textContent = workedFor(event.message.took);
        stepBlock.hidden = false;
        question.after(stepBlock);
        stepBlock = null;
      } else if (event.type === "message") {
        if (event.message.role === "assistant" && streaming) {
          streaming.remove();
          streaming = null;
        }
        renderMessage(event.message, into);
      }
      if (stick) scrollDown();
    };
  }

  async function loadThread() {
    closeSource();
    history.hidden = true;
    const ticket = ++loads;
    const thread = threadId ? await getJson("/_chat/threads/" + threadId) : null;
    // Another thread was asked for while this one loaded: that one is drawn.
    if (ticket !== loads) return;
    const next = { thread: null, node: document.createDocumentFragment(), messages: [], activity: "" };
    if (!thread) {
      threadId = null;
      threadEngine = null;
      session.set("thread", null);
      titleEl.textContent = "New chat";
      renderEngines();
      settle(next);
      setBusy(false);
      return;
    }
    next.thread = threadId;
    titleEl.textContent = thread.title;
    threadEngine = thread.engine;
    renderEngines();
    // A running turn's question is also the first thing its stream replays.
    for (const message of thread.running ? thread.messages.slice(0, -1) : thread.messages) {
      renderMessage(message, next);
    }
    if (thread.running) return attach(next);
    settle(next);
    setBusy(false);
  }

  async function start(fresh) {
    const status = await getJson("/_chat/status" + (fresh ? "?fresh=1" : ""));
    if (!status) {
      log.hidden = false;
      return showError("crescent didn't answer. Is it still running?");
    }
    engines = status.engines || [];
    if (!ready().length) return showSetup();
    setup.hidden = true;
    form.hidden = false;
    log.hidden = false;
    // The first time, the row under the box waits for the thread, which says
    // which engine it is for: drawn before, it showed a new chat's switch.
    if (loaded) return renderEngines();
    loaded = true;
    await loadThread();
  }

  // What the drawer shows, kept as each page goes, for the next to draw
  // before its first paint. In sessionStorage, which this window alone reads,
  // and only up to VIEW_LIMIT characters, well short of the quota the tabs'
  // own state shares: a longer thread is drawn when the server sends it.
  const VIEW_KEY = "kb25.chat.view";
  const VIEW_LIMIT = 500000;

  function keepView() {
    // Not drawn on this page: what the last one kept still stands.
    if (!engines.length) return;
    const typing = log.querySelector(".chat-streaming");
    const thread =
      shownThread && shownThread === threadId
        ? {
            id: shownThread,
            title: titleEl.textContent,
            engine: threadEngine,
            messages: pane.messages,
            streaming: typing ? typing.textContent : "",
            running: busy,
            activity: activityLine.textContent,
            steps,
            // Null at the end of the log, where the next page opens it too.
            scroll: nearBottom() ? null : log.scrollTop,
          }
        : null;
    try {
      const text = JSON.stringify({ engines, thread });
      if (text.length > VIEW_LIMIT) sessionStorage.removeItem(VIEW_KEY);
      else sessionStorage.setItem(VIEW_KEY, text);
    } catch {
      try { sessionStorage.removeItem(VIEW_KEY); } catch {}
    }
  }

  // Draw what the last page kept, when it is of the chat this one opens. The
  // thread the server sends replaces it (settle), so it only has to be right
  // until then.
  function restoreView() {
    let view = null;
    try { view = JSON.parse(sessionStorage.getItem(VIEW_KEY) || "null"); } catch {}
    const thread = view && view.thread;
    if (!view || (thread ? thread.id : null) !== threadId) return;
    try {
      if (!view.engines.some((engine) => engine.status.state === "ok")) return;
      engines = view.engines;
      threadEngine = thread ? thread.engine : null;
      titleEl.textContent = thread ? thread.title : "New chat";
      renderEngines();
      const next = { thread: threadId, node: document.createDocumentFragment(), messages: [] };
      if (thread) {
        for (const message of thread.messages) renderMessage(message, next);
        // A running turn's steps, under its question and over its reply.
        if (thread.running) {
          const asked = thread.messages[thread.messages.length - 1];
          turnStart = Date.parse(asked && asked.at) || Date.now();
          next.node.append((stepBlock = stepsBlock(false, "")));
        }
        if (thread.streaming) next.node.append(el("div", "chat-msg chat-assistant chat-streaming", thread.streaming));
      }
      // The activity line goes up first: it takes its height from the log, so
      // shown after the log was scrolled to its end, it covered the last line
      // until the server's thread came and scrolled again, a jump with every
      // page while a turn runs.
      if (thread && thread.running) {
        setBusy(true);
        setActivity(thread.activity);
        setSteps(Array.isArray(thread.steps) ? thread.steps : []);
      }
      settle(next);
      if (thread && typeof thread.scroll === "number") log.scrollTop = thread.scroll;
    } catch {
      // One this page cannot read (an older crescent kept it, say): the
      // thread the server sends replaces whatever of it was drawn.
      try { sessionStorage.removeItem(VIEW_KEY); } catch {}
    }
  }

  const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml"];
  const IMAGE_EXTENSIONS = fileInput.accept.split(",").filter((ext) => ext.startsWith(".") && ext !== ".pdf");
  const isImage = (file) =>
    IMAGE_TYPES.includes(file.type) || IMAGE_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));
  const isPdf = (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  // A picked or restored file as an attachment: a PDF goes as it is.
  function attachment(file) {
    if (isPdf(file)) return { file, pdf: true, url: null, copy: Promise.resolve(null) };
    const url = URL.createObjectURL(file);
    return { file, pdf: false, url, copy: modelCopy(url) };
  }

  // The copy the model is shown: no more than 1568 pixels on its longer side,
  // which is as much as Claude looks at, drawn on white as a JPEG. Null when
  // the browser cannot draw the image, or will not let it be read back, as
  // some will not for an SVG; the agent then has only its path.
  async function modelCopy(url) {
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const width = img.naturalWidth || 1024;
      const height = img.naturalHeight || 1024;
      const scale = Math.min(1, 1568 / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const draw = canvas.getContext("2d");
      draw.fillStyle = "#fff";
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    } catch {
      return null;
    }
  }

  function renderAttachments() {
    strip.replaceChildren(
      ...attachments.map((item) => {
        const chip = el("div", item.pdf ? "chat-attachment chat-document" : "chat-attachment");
        chip.title = item.file.name;
        if (item.pdf) {
          chip.append(el("span", "chat-document-badge", "PDF"), el("span", "chat-document-name", item.file.name));
        } else {
          const img = el("img");
          img.src = item.url;
          img.alt = item.file.name;
          chip.append(img);
        }
        const remove = el("button", "chat-attachment-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove " + item.file.name);
        remove.addEventListener("click", () => {
          dropAttachments([item]);
          input.focus();
        });
        chip.append(remove);
        return chip;
      })
    );
    strip.hidden = !attachments.length;
  }

  function dropAttachments(items) {
    for (const item of items) if (item.url) URL.revokeObjectURL(item.url);
    attachments = attachments.filter((item) => !items.includes(item));
    renderAttachments();
    draftImages.set(attachments.map((item) => item.file));
  }

  // Put back the images a draft had on the last page, ahead of any attached
  // since this one loaded.
  async function restoreImages() {
    const stored = await draftImages.get();
    if (!Array.isArray(stored) || !stored.length) return;
    const restored = [];
    for (const item of stored) {
      if (!item || !(item.blob instanceof Blob)) continue;
      const file = new File([item.blob], item.name || "image", { type: item.type || item.blob.type });
      restored.push(attachment(file));
    }
    const since = attachments;
    attachments = restored.concat(since);
    renderAttachments();
    if (since.length) draftImages.set(attachments.map((item) => item.file));
  }

  // Take what was picked or dropped: each image and PDF the message still
  // has room for, by count and by size, and say what was left out.
  function attachFiles(files) {
    const list = Array.from(files || []);
    const pdfs = list.filter(isPdf);
    const images = list.filter((file) => !isPdf(file) && isImage(file));
    const others = list.filter((file) => !isPdf(file) && !isImage(file));
    // Codex can't read a PDF, so a Codex chat leaves them out (feedback #57).
    const codex = (threadEngine || chosenEngine()) === "codex";
    const weight = (items) => items.reduce((sum, item) => sum + item.file.size, 0);
    let imageCount = attachments.filter((item) => !item.pdf).length;
    let pdfCount = attachments.length - imageCount;
    let bytes = weight(attachments);
    let pdfBytes = weight(attachments.filter((item) => item.pdf));
    let tooManyImages = false;
    let tooManyPdfs = false;
    const overPdfBytes = [];
    const overBytes = [];
    for (const file of codex ? images : images.concat(pdfs)) {
      const pdf = isPdf(file);
      if (!pdf && imageCount >= MAX_IMAGES) tooManyImages = true;
      else if (pdf && pdfCount >= MAX_DOCUMENTS) tooManyPdfs = true;
      else if (pdf && pdfBytes + file.size > MAX_DOCUMENT_BYTES) overPdfBytes.push(file.name);
      else if (bytes + file.size > MAX_ATTACHMENT_BYTES) overBytes.push(file.name);
      else {
        attachments.push(attachment(file));
        bytes += file.size;
        if (pdf) {
          pdfCount += 1;
          pdfBytes += file.size;
        } else {
          imageCount += 1;
        }
      }
    }
    renderAttachments();
    draftImages.set(attachments.map((item) => item.file));
    const problems = [];
    const leftOut = (names) => names.join(", ") + (names.length === 1 ? " was" : " were") + " left out.";
    const megabytes = (limit) => Math.round(limit / (1024 * 1024)) + " MB";
    if (others.length) {
      const names = others.map((file) => file.name).join(", ");
      problems.push("Only images and PDFs can be attached; " + names + (others.length === 1 ? " is neither." : " are neither."));
    }
    if (tooManyImages) problems.push("A message can take " + MAX_IMAGES + " images at most.");
    if (codex && pdfs.length) problems.push("PDFs work only with Claude Code for now, so they were left out.");
    else if (tooManyPdfs) problems.push("A message can take " + MAX_DOCUMENTS + " PDFs at most.");
    if (overPdfBytes.length) {
      problems.push("A message can send the model " + megabytes(MAX_DOCUMENT_BYTES) + " of PDFs at most, so " + leftOut(overPdfBytes));
    }
    if (overBytes.length) {
      problems.push("A message can take " + megabytes(MAX_ATTACHMENT_BYTES) + " of attachments at most, so " + leftOut(overBytes));
    }
    if (problems.length) showError(problems.join(" "));
  }

  // A passage's number, as the model is told of it, and the page and heading it is from.
  function quoteSource(n, quote) {
    const line = el("span", "chat-quote-source");
    line.append(el("span", "chat-quote-number", String(n)), quote.section ? quote.title + " · " + quote.section : quote.title);
    return line;
  }

  // The passages in the box, in order, each after the words written before
  // it, in a box of their own where they can still be changed: always
  // between two passages, and before the first only when there are any.
  function renderQuotes() {
    const nodes = [];
    quotes.forEach((quote, at) => {
      if (at > 0 || quote.lead) {
        const box = el("textarea", "chat-input chat-lead");
        box.rows = 1;
        box.value = quote.lead;
        box.placeholder = at ? "Ask about passage " + at + "…" : "";
        box.setAttribute("aria-label", at ? "Message about passage " + at : "Message");
        box.addEventListener("keydown", sendOnEnter);
        box.addEventListener("input", () => {
          quote.lead = box.value;
          autosize(box);
          saveQuotes();
        });
        nodes.push(box);
      }
      const chip = el("div", "chat-quote");
      chip.title = quote.text;
      chip.append(el("span", "chat-quote-text", quote.text), quoteSource(at + 1, quote));
      const remove = el("button", "chat-attachment-remove", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", "Remove passage " + (at + 1));
      remove.addEventListener("click", () => {
        removeQuote(quote);
        input.focus();
      });
      chip.append(remove);
      nodes.push(chip);
    });
    quoteStrip.replaceChildren(...nodes);
    quoteStrip.hidden = !quotes.length;
    for (const box of quoteStrip.querySelectorAll("textarea")) autosize(box);
    setPlaceholder();
  }

  function saveQuotes() {
    session.set("quotes", quotes.length ? JSON.stringify(quotes) : null);
  }

  // Take a passage out: the words either side of it run on as one, where
  // the words after it were.
  function removeQuote(quote) {
    const at = quotes.indexOf(quote);
    if (at < 0) return;
    const next = quotes[at + 1];
    const joined = [quote.lead, next ? next.lead : input.value].filter((text) => text.trim()).join("\\n");
    quotes.splice(at, 1);
    if (next) next.lead = joined;
    else {
      input.value = joined;
      session.set("draft", joined || null);
      autosize();
    }
    renderQuotes();
    saveQuotes();
  }

  // Those that went with a message the server took.
  function dropQuotes(items) {
    quotes = quotes.filter((quote) => !items.includes(quote));
    renderQuotes();
    saveQuotes();
  }

  function restoreQuotes() {
    let list = [];
    try { list = JSON.parse(session.get("quotes") || "[]"); } catch {}
    quotes = Array.isArray(list)
      ? list.filter((quote) => quote && typeof quote.slug === "string" && typeof quote.text === "string")
      : [];
    for (const quote of quotes) if (typeof quote.lead !== "string") quote.lead = "";
    renderQuotes();
  }

  // Text as the reader sees it: runs of spaces as one, a blank line at most
  // between paragraphs, and none at either end; squashed, on one line. Every
  // backslash is doubled, as this is a template literal.
  const tidy = (text) =>
    text.replace(/\\r/g, "").replace(/[ \\t\\u00a0]+/g, " ").replace(/ ?\\n ?/g, "\\n").replace(/\\n{3,}/g, "\\n\\n").trim();
  const squash = (text) => text.replace(/\\s+/g, " ").trim();

  // The passage selected in this page's text, or null: its words, the page,
  // the heading it falls under, and up to QUOTE_CONTEXT characters before it
  // in the block it starts in and after it in the one it ends in, which tell
  // one "the pump" on the page from another.
  function selectedPassage() {
    const article = document.querySelector("article.prose");
    const selection = window.getSelection();
    if (!article || !slug || !selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) return null;
    const text = tidy(selection.toString());
    if (!text) return null;
    const blockOf = (node) => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      const block = element && element.closest("[data-src-line]");
      return block && article.contains(block) ? block : article;
    };
    const between = (from, fromOffset, to, toOffset) => {
      const span = document.createRange();
      span.setStart(from, fromOffset);
      span.setEnd(to, toOffset);
      return squash(span.toString());
    };
    const end = blockOf(range.endContainer);
    let before = between(blockOf(range.startContainer), 0, range.startContainer, range.startOffset);
    let after = between(range.endContainer, range.endOffset, end, end.childNodes.length);
    if (before.length > QUOTE_CONTEXT) before = "…" + before.slice(-QUOTE_CONTEXT).replace(/^\\S*\\s/, "");
    if (after.length > QUOTE_CONTEXT) after = after.slice(0, QUOTE_CONTEXT).replace(/\\s\\S*$/, "") + "…";
    let section = "";
    for (const heading of article.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
      const above =
        heading === range.startContainer ||
        heading.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (!above) break;
      section = squash(heading.textContent || "");
    }
    const title = document.querySelector(".page-head h1");
    return { slug, title: title ? squash(title.textContent || "") : "", text, section, before, after };
  }

  // "Add to chat" on a selection: the passage goes with the next message,
  // and the drawer opens on it. Said once the drawer has drawn its thread,
  // which would otherwise replace the words, when one can't go.
  document.addEventListener("kb25:add-to-chat", async () => {
    const passage = selectedPassage();
    if (!passage) return;
    window.getSelection().removeAllRanges();
    const opening = drawer.hidden ? openDrawer() : null;
    input.focus();
    const same = (quote) => quote.slug === passage.slug && quote.text === passage.text && quote.before === passage.before;
    let problem = "";
    if (passage.text.length > MAX_QUOTE_LENGTH) {
      problem = "A passage can be " + MAX_QUOTE_LENGTH.toLocaleString("en") + " characters at most. Select a shorter one.";
    } else if (!quotes.some(same)) {
      if (quotes.length >= MAX_QUOTES) problem = "A message can take " + MAX_QUOTES + " passages at most.";
      else {
        // What the box holds goes before the passage, and the box is left
        // for what is to be said about it.
        quotes.push({ ...passage, lead: input.value });
        input.value = "";
        session.set("draft", null);
        autosize();
        renderQuotes();
        saveQuotes();
      }
    }
    if (!problem) return;
    await opening;
    showError(problem);
  });

  function autosize(box = input) {
    box.style.height = "auto";
    box.style.height = Math.min(box.scrollHeight, 200) + "px";
  }

  function sendOnEnter(event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    const quoting = quotes.slice();
    // A message with passages goes as written: the words before each, the
    // passage, and the words after the last.
    const parts = [];
    for (const quote of quoting) {
      if (quote.lead.trim()) parts.push({ text: quote.lead.trim() });
      const { slug, section, before, after } = quote;
      parts.push({ quote: { slug, text: quote.text, section, before, after } });
    }
    if (text) parts.push({ text });
    if ((!parts.length && !attachments.length) || busy) return;
    if (!threadId) {
      threadId = newId();
      session.set("thread", threadId);
      // The new chat the log shows is this thread from here on.
      shownThread = threadId;
    }
    const engine = threadEngine || chosenEngine();
    const sending = attachments.slice();
    setBusy(true);
    setActivity(sending.length ? "Sending the attachments…" : "Thinking…");
    // A new chat says which engine to run on; a thread keeps its own.
    // Model and effort go with every message, unless left to the engine.
    const data = new FormData();
    data.append("text", text);
    if (pages.checked) data.append("forcePages", "true");
    data.append("slug", slug);
    if (!threadEngine && engine) data.append("engine", engine);
    if (modelPicker.value) data.append("model", modelPicker.value);
    if (effortPicker.value) data.append("effort", effortPicker.value);
    if (quoting.length) data.append("parts", JSON.stringify(parts));
    const copies = await Promise.all(sending.map((item) => item.copy));
    // The n-th image's copy is "view-<n>", counting images only. One too big
    // for the model would be dropped by the server, and could take the
    // message over what it reads, so it stays here.
    let n = 0;
    sending.forEach((item, at) => {
      if (item.pdf) return data.append("document", item.file, item.file.name);
      data.append("image", item.file, item.file.name);
      if (copies[at] && copies[at].size <= MAX_VIEW_BYTES) data.append("view-" + n, copies[at], "view.jpg");
      n += 1;
    });
    let res = null;
    try {
      res = await fetch("/_chat/threads/" + threadId + "/messages", { method: "POST", body: data });
    } catch {}
    const body = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) {
      setBusy(false);
      if (res && res.status === 503 && body.engine) {
        const problem = el("div", "chat-msg chat-error");
        problem.append(...engineHelp(body.engine), " Then send again.");
        log.querySelector(".chat-empty")?.remove();
        log.append(problem);
        return scrollDown();
      }
      return showError(res ? body.error || "That message couldn't be sent." : "crescent didn't answer. Is it still running?");
    }
    // Sent, so no longer a draft; until here a failed send leaves it all in place.
    input.value = "";
    session.set("draft", null);
    autosize();
    dropAttachments(sending);
    dropQuotes(quoting);
    if (body.title) titleEl.textContent = body.title;
    threadEngine = threadEngine || engine;
    renderEngines();
    attach();
  });

  input.addEventListener("keydown", sendOnEnter);
  input.addEventListener("input", () => {
    autosize();
    session.set("draft", input.value || null);
  });
  pages.addEventListener("change", () => setPages(pages.checked));
  attachButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    attachFiles(fileInput.files);
    fileInput.value = "";
    input.focus();
  });

  // Files dragged over the drawer are taken for attaching, with a sign saying
  // so; dropped anywhere else they are the browser's, as before. Entering a
  // child counts before leaving its parent, hence the depth.
  const carriesFiles = (event) =>
    !form.hidden && !!event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files");
  let dragDepth = 0;
  drawer.addEventListener("dragenter", (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    dropZone.hidden = false;
  });
  drawer.addEventListener("dragover", (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  drawer.addEventListener("dragleave", (event) => {
    if (!carriesFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropZone.hidden = true;
  });
  drawer.addEventListener("drop", (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    dropZone.hidden = true;
    attachFiles(event.dataTransfer.files);
    input.focus();
  });
  modelPicker.addEventListener("change", () => {
    saved.set("model." + (threadEngine || chosenEngine()), modelPicker.value || null);
    renderRun();
  });
  effortPicker.addEventListener("change", () => {
    saved.set("effort." + (threadEngine || chosenEngine()), effortPicker.value || null);
  });

  stopBtn.addEventListener("click", () => {
    if (threadId) fetch("/_chat/threads/" + threadId + "/stop", { method: "POST" }).catch(() => {});
  });

  $("[data-chat-new]").addEventListener("click", () => {
    threadId = null;
    session.set("thread", null);
    loadThread();
    input.focus();
  });

  async function showHistory() {
    const data = await getJson("/_chat/threads");
    const threads = data ? data.threads : [];
    const rows = threads.map((thread) => {
      const row = el("div", "chat-history-row");
      if (thread.id === threadId) row.classList.add("is-current");
      const open = el("button", "chat-history-open");
      open.type = "button";
      open.append(el("span", "chat-history-title", thread.title));
      const when = new Date(thread.updatedAt);
      const tags = (ready().length > 1 ? engineName(thread.engine) + " · " : "") + (thread.running ? "Answering · " : "");
      open.append(el("span", "chat-history-when", tags + when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })));
      open.addEventListener("click", () => {
        threadId = thread.id;
        session.set("thread", threadId);
        loadThread();
      });
      row.append(open);
      if (!thread.running) {
        const del = el("button", "chat-icon-button", "×");
        del.type = "button";
        del.setAttribute("aria-label", "Delete " + thread.title);
        del.title = "Delete this chat";
        del.addEventListener("click", async () => {
          await fetch("/_chat/threads/" + thread.id + "/delete", { method: "POST" }).catch(() => {});
          if (thread.id === threadId) {
            threadId = null;
            session.set("thread", null);
            await loadThread();
          }
          showHistory();
        });
        row.append(del);
      }
      return row;
    });
    if (!rows.length) rows.push(el("p", "chat-empty", "No earlier chats."));
    const deletable = threads.filter((thread) => !thread.running).length;
    if (deletable > 1) rows.push(deleteAllFoot(deletable, deletable < threads.length));
    history.replaceChildren(...rows);
    history.hidden = false;
  }

  // The foot of Earlier chats: Delete all, which asks first, in its place.
  function deleteAllFoot(count, keepsRunning) {
    const foot = el("div", "chat-history-foot");
    const ask = el("button", "chat-history-delete-all", "Delete all chats");
    ask.type = "button";
    ask.addEventListener("click", () => {
      const question = el(
        "p",
        "chat-history-confirm",
        "Delete all " + count + " chats? This can't be undone." + (keepsRunning ? " A chat still answering is kept." : "")
      );
      const cancel = el("button", "button secondary", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", () => {
        foot.replaceChildren(ask);
        ask.focus();
      });
      const confirm = el("button", "button danger", "Delete all");
      confirm.type = "button";
      confirm.addEventListener("click", async () => {
        cancel.disabled = confirm.disabled = true;
        await fetch("/_chat/threads/delete-all", { method: "POST" }).catch(() => {});
        // The open chat went too, unless it was still answering.
        if (threadId && !(await getJson("/_chat/threads/" + threadId))) {
          threadId = null;
          session.set("thread", null);
          await loadThread();
        }
        showHistory();
      });
      const actions = el("div", "chat-history-confirm-actions");
      actions.append(cancel, confirm);
      foot.replaceChildren(question, actions);
      cancel.focus();
    });
    foot.append(ask);
    return foot;
  }

  $("[data-chat-history-open]").addEventListener("click", () => {
    if (history.hidden) showHistory();
    else history.hidden = true;
  });

  $("[data-chat-close]").addEventListener("click", () => {
    setOpen(false);
    toggle.focus();
  });

  drawer.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // The drawer's Esc, which the find bar (FIND_SCRIPT) leaves alone.
    event.preventDefault();
    if (!history.hidden) history.hidden = true;
    else {
      setOpen(false);
      toggle.focus();
    }
  });

  // Open the drawer, drawing what the last page left until the server answers.
  function openDrawer() {
    setOpen(true);
    if (!engines.length) restoreView();
    const started = start(true);
    input.focus();
    return started;
  }

  toggle.addEventListener("click", () => {
    if (drawer.hidden) openDrawer();
    else setOpen(false);
  });

  window.addEventListener("pagehide", keepView);

  // What this page drew of the chat, and was doing with it, gone: the drawer
  // as its markup has it, the thread the window has open, and no turn
  // followed, for show to draw again. What the window keeps is left as it is.
  function forget() {
    // A thread still loading is not drawn.
    loads += 1;
    closeSource();
    setBusy(false);
    loaded = false;
    engines = [];
    threadId = session.get("thread");
    threadEngine = null;
    shownThread = null;
    pane = { node: log, messages: [] };
    log.replaceChildren();
    titleEl.textContent = "New chat";
    engineLabel.hidden = enginePicker.hidden = runRow.hidden = true;
    history.hidden = setup.hidden = true;
    form.hidden = log.hidden = false;
    // In memory only: the files themselves stay in the window's store.
    for (const item of attachments) if (item.url) URL.revokeObjectURL(item.url);
    attachments = [];
    renderAttachments();
  }

  // Draw the drawer from the chat as the window keeps it: open or closed, on
  // the thread it has open, with the message being written and Write to KB.
  // Before first paint, so a drawer that was open on the last page is simply
  // there, as that page left it.
  function show() {
    setPages(saved.get("pages") === "1");
    input.value = session.get("draft") || "";
    restoreImages();
    restoreQuotes();
    if (session.get("open") === "1") {
      setOpen(true);
      restoreView();
      start(false);
    } else setOpen(false);
  }

  // Put back from the back/forward cache, the page shows its drawer as it
  // was when the page was left, though the chat has gone on since, on other
  // pages: the drawer closed there came back open (feedback #129), and so
  // could an earlier chat, or a message since sent. So the page forgets it,
  // and draws the window's chat as a page that has just loaded does.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    forget();
    show();
  });

  show();
})();
`;
