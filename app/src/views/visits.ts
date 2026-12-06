import { escapeHtml } from "./html.js";
import { REOPENED_KEY } from "./tabs.js";

/**
 * The script that tells the server a page was visited (feedback #128). What a
 * visit is and where visits are kept is in visits.ts; the dashboard that
 * shows them is in dashboards.ts.
 */

/** How long a page must stay on screen to count as visited. */
export const VISIT_DWELL_MS = 6000;

/**
 * What a page carries to be counted: the script, with the page's slug. Only a
 * page the person opened gets it; the server leaves it off a page drawn again
 * after a change made on it (a save, a label, a failed archive), and off
 * folders and a space's home page, which are not counted.
 */
export function visitScript(slug: string): string {
  return `<script data-visit="${escapeHtml(slug)}">${VISIT_SCRIPT}</script>`;
}

/**
 * Counts the page once it has been on screen for VISIT_DWELL_MS, added up
 * while it is shown, so a page passed through on the way somewhere doesn't
 * count, and neither does one left behind another window. Two arrivals the
 * person didn't make are not visits: a reload, which is what the change feed
 * and an update do to a page, and the tab the window puts back as it opens.
 * The server counts a page once a day, so this sends whenever it is due.
 */
export const VISIT_SCRIPT = `
(() => {
  const script = document.currentScript;
  const slug = script && script.getAttribute("data-visit");
  if (!slug) return;
  let type = "navigate";
  try {
    const nav = performance.getEntriesByType("navigation")[0];
    if (nav) type = nav.type;
  } catch {}
  if (type === "reload") return;
  try {
    const reopened = JSON.parse(sessionStorage.getItem(${JSON.stringify(REOPENED_KEY)}) || "null");
    if (reopened !== null) {
      sessionStorage.removeItem(${JSON.stringify(REOPENED_KEY)});
      if (reopened === location.pathname + location.search) return;
    }
  } catch {}

  let shown = 0;
  let since = null;
  let timer = 0;
  let sent = false;
  function send() {
    sent = true;
    since = null;
    const path = slug.split("/").map(encodeURIComponent).join("/");
    fetch("/_visit/" + path, { method: "POST", keepalive: true }).catch(() => {});
  }
  function start() {
    if (sent || since !== null || document.hidden) return;
    since = Date.now();
    timer = window.setTimeout(send, Math.max(0, ${VISIT_DWELL_MS} - shown));
  }
  function stop() {
    if (since === null) return;
    shown += Date.now() - since;
    since = null;
    window.clearTimeout(timer);
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  start();
})();
`;
