import { desktop } from "./config.js";
import { SIDEBAR_STATE_SCRIPT } from "./sidebar.js";
import { STYLES } from "./styles.js";
import { PAGE_NAV_STATE_SCRIPT } from "./tabs.js";
import { DEFAULT_THEME_COLOR, THEME_COLORS } from "./theme.js";

/**
 * The <head> every page shares, and the scripts in it, which run before the body
 * paints: the theme, the two-finger swipe between pages, the sidebar's hidden
 * state, and a desktop server's Quit.
 */

/**
 * The shared document <head>: theming meta, favicons, the inlined stylesheet, the
 * FOUC-safe theme script, whether the sidebar is hidden (SIDEBAR_STATE_SCRIPT),
 * and whether Back and Forward have anywhere to go (PAGE_NAV_STATE_SCRIPT). The theme script sets `data-theme` on <html> before the
 * body paints (from localStorage, else the OS preference) and wires the gear's choices.
 * `extra` is for head markup only some pages need, such as KaTeX's stylesheet
 * or SIDEBAR_RENDER_HOLD.
 */
export function renderHead(title: string, extra = ""): string {
  return `<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
${FAVICON_TAGS}
<title>${title}</title>
<style>${STYLES}</style>${extra}
<script>${THEME_SCRIPT}</script>${desktop ? `\n<script>${QUIT_SCRIPT}</script>` : ""}
<script>${SWIPE_SCRIPT}</script>
<script>${SIDEBAR_STATE_SCRIPT}</script>
<script>${PAGE_NAV_STATE_SCRIPT}</script>
</head>`;
}

/**
 * Site icon links, shared by every page head. The files live in app/public and
 * are served from the site root (see server/static.ts). The .ico covers legacy
 * browsers and the automatic /favicon.ico request; the SVG and sized PNGs cover
 * modern tabs, bookmarks, and iOS home-screen shortcuts.
 */
const FAVICON_TAGS = `<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/svg+xml" href="/kb25.svg" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`;

/**
 * The Quit button of a launcher-started server (KB25_DESKTOP), for a page in an
 * ordinary browser tab; KB25's own window quits by being closed, and hides it.
 * The tab that quits tells the others over a BroadcastChannel, so each shows
 * that KB25 has quit instead of failing on its next click. Runs in <head> on
 * every page, to hear that.
 */
const QUIT_SCRIPT = `
(() => {
  const channel = window.BroadcastChannel ? new BroadcastChannel("kb25") : null;
  let quit = false;

  // The page stays as it is, so an editor still shows what was typed.
  function showQuit() {
    if (quit) return;
    quit = true;
    const el = (className, text) => {
      const node = document.createElement("p");
      node.className = className;
      node.textContent = text;
      return node;
    };
    const card = document.querySelector("[data-update]") || document.body.appendChild(document.createElement("div"));
    card.className = "update-card";
    card.setAttribute("role", "status");
    card.replaceChildren(el("update-title", "crescent has quit"), el("update-text", "Open crescent again to keep using it."));
    card.hidden = false;
  }

  if (channel) channel.addEventListener("message", (event) => { if (event.data === "quit") showQuit(); });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!target || !target.closest) return;
    const dialog = document.querySelector("[data-quit-dialog]");
    if (!dialog) return;
    const error = dialog.querySelector("[data-quit-error]");
    if (target.closest("[data-quit-open]")) {
      error.hidden = true;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      dialog.focus();
      return;
    }
    const confirm = target.closest("[data-quit-confirm]");
    if (!confirm) return;
    confirm.disabled = true;
    fetch("/_quit", { method: "POST" })
      .then((res) => {
        if (res.status !== 202) throw new Error("HTTP " + res.status);
        dialog.close();
        if (channel) channel.postMessage("quit");
        showQuit();
      })
      .catch(() => {
        error.textContent = "crescent didn't quit. Try again.";
        error.hidden = false;
        confirm.disabled = false;
      });
  });
})();
`;

/**
 * Applies the color theme and keeps it in sync. Runs in <head> before first
 * paint so there is no flash of the wrong theme: it reads the saved preference
 * (`kb:theme`), falling back to dark, KB25's default whatever the OS uses, and
 * sets `data-theme` on <html>. The theme's color goes the same way, from
 * `kb:color` to `data-color`. A single delegated handler wears and saves what is
 * picked in the corner's gear (theme.ts), and a new theme re-renders Mermaid
 * diagrams (if present) so they re-color live. A page Back or Forward puts back
 * from the back/forward cache wears the saved theme too, not the one it was
 * left in (feedback #129).
 */
const THEME_SCRIPT = `
(() => {
  const KEY = "kb:theme";
  const COLOR_KEY = "kb:color";
  const COLORS = ${JSON.stringify(THEME_COLORS)};
  const root = document.documentElement;
  const read = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
  const save = (key, value) => { try { localStorage.setItem(key, value); } catch (e) {} };
  const effective = () => {
    const s = read(KEY);
    return s === "light" || s === "dark" ? s : "dark";
  };
  const apply = (theme) => {
    root.dataset.theme = theme;
    if (typeof window.__renderMermaid === "function") window.__renderMermaid();
  };
  const effectiveColor = () => {
    const s = read(COLOR_KEY);
    return COLORS.includes(s) ? s : "${DEFAULT_THEME_COLOR}";
  };
  root.dataset.color = effectiveColor();
  apply(effective());
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (!input || !input.matches) return;
    if (input.matches("[data-theme-choice]")) {
      save(KEY, input.value);
      apply(input.value);
    } else if (input.matches("[data-theme-color]")) {
      save(COLOR_KEY, input.value);
      root.dataset.color = input.value;
    }
  });
  // Put back from the back/forward cache, a page wears the theme it was
  // left in, though it may have been switched since on another page.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    if (root.dataset.color !== effectiveColor()) root.dataset.color = effectiveColor();
    if (root.dataset.theme !== effective()) apply(effective());
  });
})();
`;

/**
 * In crescent's macOS window, two fingers across the trackpad go Back and
 * Forward at once (feedback #26, #27). The window's own swipe slid the page
 * aside under the fingers before changing it, and WebKit offers it with no
 * way to drop the slide; so the window turns it off and, before any page
 * script runs, sets `window.kbWindow.swipe` to whether System Settings
 * swipes between pages with two fingers. A browser swipes the way it does,
 * sets nothing, and gets none of this.
 *
 * A swipe is one run of wheel events, momentum included, which ends at a
 * pause or where the fingers come down again. It counts when its first
 * movement is mostly sideways, nothing under the pointer can still scroll
 * that way (a wide table, a code block), and it goes on far enough. Then it
 * goes back, for fingers moving right, or forward, once, and the rest of
 * the run is let go. A page that opens on the tail of a run waits for it to
 * end. The root's sideways rubber band goes too, since nothing slides any
 * more.
 *
 * Fingers coming down stop the momentum, and a swipe made then starts from
 * a standstill: a gap in the events, every 16 ms till then, and then
 * hardly any movement. Momentum never slows by half from one event to the
 * next, and a gap in it, while the page is busy, ends in more movement,
 * not less. With only the pause to end a run, a swipe made on the momentum
 * of the one before, which carries on for seconds, was taken for more of
 * it, and so was each one after it, until the fingers rested (feedback
 * #65). The momentum of a page put back from the cache starts it over.
 */
const SWIPE_SCRIPT = `
(() => {
  const shell = window.kbWindow;
  if (!shell || !shell.swipe) return;
  const DECIDE = 12;
  const GO = 90;
  const PAUSE = 250;
  const TOUCH = 30;
  // "wait" for a pause; "" to judge the next run; then "swipe", "scroll" or "done".
  let mode = "wait";
  let dx = 0;
  let dy = 0;
  // When the last wheel event in the run came, and how far it moved.
  let lastAt = 0;
  let lastMove = 0;
  let timer = 0;
  const begin = (next) => {
    mode = next;
    dx = 0;
    dy = 0;
    lastMove = 0;
  };
  const rest = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => begin(""), PAUSE);
  };
  rest();
  document.documentElement.style.overscrollBehaviorX = "none";

  function scrollsAcross(target, toward) {
    for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      const overflow = getComputedStyle(el).overflowX;
      if (!field && el !== document.scrollingElement && overflow !== "auto" && overflow !== "scroll") continue;
      if (toward < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
    }
    return false;
  }

  window.addEventListener(
    "wheel",
    (event) => {
      rest();
      const move = Math.abs(event.deltaX) + Math.abs(event.deltaY);
      if (event.timeStamp - lastAt >= TOUCH && move < lastMove / 2) begin("");
      lastAt = event.timeStamp;
      lastMove = move;
      if (mode === "wait" || mode === "scroll" || mode === "done") return;
      // A pinch, a scroll something on the page has taken, such as the
      // diagram viewer's, or one over a dialog: the feedback dialog draws
      // itself in a shadow root, where no selector here can see it open.
      const over = event.target instanceof Element ? event.target : null;
      const dialog = document.querySelector("dialog[open]") || (over && over.closest("dialog, feedback-widget"));
      if (event.ctrlKey || event.defaultPrevented || dialog) {
        mode = "scroll";
        return;
      }
      dx += event.deltaX;
      dy += event.deltaY;
      if (mode === "") {
        if (Math.abs(dx) + Math.abs(dy) < DECIDE) return;
        mode = Math.abs(dx) > Math.abs(dy) * 2 && !scrollsAcross(event.target, dx) ? "swipe" : "scroll";
        if (mode === "scroll") return;
      }
      if (Math.abs(dx) < GO) return;
      mode = "done";
      // Fingers moving right scroll left with natural scrolling, the macOS default.
      const natural = event.webkitDirectionInvertedFromDevice !== false;
      if ((dx < 0) === natural) history.back();
      else history.forward();
    },
    { passive: true }
  );
  // Put back from the back/forward cache, perhaps by the run still going.
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    begin("wait");
    rest();
  });
})();
`;
