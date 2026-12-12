import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Content, type PageNode } from "./content.js";
import { makeGit } from "./git.js";
import { makeKbWrites } from "./kb-writes.js";
import { makeSeenPages } from "./seen.js";
import { registerDashboardRoutes } from "./server/dashboards.js";
import { makeRender } from "./server/render.js";
import { registerVisitRoutes } from "./server/visits.js";
import { makeTempKb } from "./test-helpers.js";
import { REOPENED_KEY } from "./views/tabs.js";
import { VISIT_DWELL_MS, VISIT_SCRIPT } from "./views/visits.js";
import {
  dayOf,
  daysBefore,
  daysBetween,
  leastVisited,
  makeVisits,
  mostVisited,
  pageVisits,
  type VisitLog,
} from "./visits.js";

test("visits: a page counts once a day, by its id, from the day counting began", async () => {
  const kb = await makeTempKb();
  try {
    let now = new Date(2026, 11, 6, 10);
    const visits = makeVisits(kb.dir, () => now);
    // Reading starts nothing: there is no file until a page is visited.
    assert.deepEqual(await visits.read(), { since: "2026-12-06", pages: {} });
    await assert.rejects(fs.access(path.join(kb.dir, ".kb25", "visits.json")));

    await visits.add("a");
    await visits.add("a");
    now = new Date(2026, 11, 7, 9);
    await visits.add("a");
    await visits.add("b");
    const log = await makeVisits(kb.dir, () => now).read();
    assert.deepEqual(log, { since: "2026-12-06", pages: { a: ["2026-12-06", "2026-12-07"], b: ["2026-12-07"] } });
  } finally {
    await kb.cleanup();
  }
});

test("visits: two viewers on one KB keep each other's visits", async () => {
  const kb = await makeTempKb();
  try {
    const clock = () => new Date(2026, 11, 6, 10);
    const one = makeVisits(kb.dir, clock);
    const two = makeVisits(kb.dir, clock);
    await Promise.all([one.add("a"), one.add("b"), one.add("c")]);
    await two.add("d");
    await one.add("e");
    assert.deepEqual(Object.keys((await two.read()).pages).sort(), ["a", "b", "c", "d", "e"]);
  } finally {
    await kb.cleanup();
  }
});

test("visits: an unreadable log starts over from today", async () => {
  const kb = await makeTempKb();
  try {
    await fs.mkdir(path.join(kb.dir, ".kb25"));
    await fs.writeFile(path.join(kb.dir, ".kb25", "visits.json"), "{not json");
    const visits = makeVisits(kb.dir, () => new Date(2026, 11, 6, 10));
    assert.deepEqual(await visits.read(), { since: "2026-12-06", pages: {} });
    await visits.add("a");
    assert.deepEqual((await visits.read()).pages, { a: ["2026-12-06"] });
  } finally {
    await kb.cleanup();
  }
});

test("visits: days are the computer's own calendar days", () => {
  assert.equal(dayOf(new Date(2026, 0, 1, 0, 5)), "2026-01-01");
  assert.equal(dayOf(new Date(2026, 11, 31, 23, 55)), "2026-12-31");
  assert.equal(daysBefore("2026-03-01", 1), "2026-02-28");
  assert.equal(daysBefore("2026-12-06", 29), "2026-11-07");
  assert.equal(daysBetween("2026-12-31", "2027-01-02"), 2);
  assert.equal(daysBetween("2026-12-06", "2026-12-06"), 0);
});

/** A tree node for the ranking tests: a page unless `folder` says otherwise. */
function node(slug: string, id: string | undefined, extra: Partial<PageNode> = {}): PageNode {
  return {
    slug,
    id,
    title: slug.split("/").pop()!,
    fsPath: `/kb/${slug}.md`,
    isSection: false,
    isFolder: false,
    archived: false,
    children: [],
    ...extra,
  };
}

test("visits: the most visited are the pages visited on the most days, the least those left alone longest", () => {
  const today = "2026-12-06";
  const tree = [
    node("docs/a", "a"),
    node("docs/b", "b"),
    node("docs/c", "c"),
    node("docs/d", "d"),
    node("docs/e", "e"),
    node("docs/guides", "f", {
      isSection: true,
      isFolder: true,
      fsPath: "/kb/docs/guides/index.md",
      children: [node("docs/guides/g", "g")],
    }),
    node("docs/old", undefined),
  ];
  const log: VisitLog = {
    since: "2026-09-01",
    pages: {
      a: ["2026-11-20", "2026-11-25", "2026-12-01", "2026-12-04", "2026-12-06"],
      b: ["2026-11-10", "2026-11-30", "2026-12-05"],
      c: ["2026-11-08", "2026-11-09", "2026-12-02"],
      // Visited only before the last 30 days.
      e: ["2026-10-20"],
      // A folder isn't counted, whatever the log says.
      f: ["2026-12-06"],
      g: ["2026-12-03"],
    },
  };

  const pages = pageVisits(tree, log, "30", today);
  assert.deepEqual(
    pages.map((p) => p.slug),
    ["docs/a", "docs/b", "docs/c", "docs/d", "docs/e", "docs/guides/g"],
    "folders and pages without an id are left out"
  );
  const most = mostVisited(pages, 10);
  // b and c tie on three days; b was visited last.
  assert.deepEqual(most.map((p) => [p.slug, p.days]), [["docs/a", 5], ["docs/b", 3], ["docs/c", 3], ["docs/guides/g", 1]]);
  assert.deepEqual(mostVisited(pages, 2).map((p) => p.slug), ["docs/a", "docs/b"]);
  // Never visited first, then the one left alone longest.
  const least = leastVisited(pages, 10, new Set(most.map((p) => p.slug)));
  assert.deepEqual(least.map((p) => [p.slug, p.days, p.last]), [["docs/d", 0, null], ["docs/e", 0, "2026-10-20"]]);
  assert.deepEqual(leastVisited(pages, 3).map((p) => p.slug), ["docs/d", "docs/e", "docs/guides/g"]);

  // Over 30 days the edge is 2026-11-07 itself.
  assert.equal(pageVisits([node("docs/edge", "x")], { since: today, pages: { x: ["2026-11-06", "2026-11-07"] } }, "30", today)[0].days, 1);
  // All time counts e, and 90 days counts everything but nothing older.
  const all = pageVisits(tree, log, "all", today);
  assert.equal(all.find((p) => p.slug === "docs/e")?.days, 1);
  assert.equal(pageVisits(tree, log, "90", today).find((p) => p.slug === "docs/c")?.days, 3);
});

/** A space with a page, a folder holding a page, and the server routes that count and show visits. */
async function visitsSite() {
  const kb = await makeTempKb();
  const content = new Content(kb.dir);
  const git = makeGit(kb.dir);
  const writes = makeKbWrites({ content, git, via: "test" });
  await writes.createSpace("Docs");
  await writes.createPage("docs", "Deploy", "# Deploy\n");
  await writes.createPage("docs", "Runbook", "# Runbook\n");
  await writes.createFolder("docs", "Guides");
  await writes.createPage("docs/guides", "Setup", "# Setup\n");
  const visits = makeVisits(kb.dir);
  const site = {
    siteTitle: "KB",
    username: "",
    content,
    git,
    writes,
    seen: makeSeenPages(kb.dir, async () => []),
    pageCounter: { count: () => {} },
    visits,
  };
  const render = makeRender(site);
  const app = Fastify({ logger: false });
  registerVisitRoutes(app, { ...site, render });
  registerDashboardRoutes(app, { ...site, render });
  const idOf = async (slug: string) => (await content.load(slug))!.data.id!;
  return { kb, app, render, visits, idOf };
}

test("visits: a page reports its visit; a folder, a space's home page and a missing page are not counted", async () => {
  const { kb, app, visits, idOf } = await visitsSite();
  try {
    assert.equal((await app.inject({ method: "POST", url: "/_visit/docs/deploy" })).statusCode, 200);
    assert.equal((await app.inject({ method: "POST", url: "/_visit/docs/guides/setup" })).statusCode, 200);
    assert.equal((await app.inject({ method: "POST", url: "/_visit/docs/guides" })).statusCode, 400);
    assert.equal((await app.inject({ method: "POST", url: "/_visit/docs" })).statusCode, 400);
    assert.equal((await app.inject({ method: "POST", url: "/_visit/docs/nope" })).statusCode, 404);
    assert.equal((await app.inject({ url: "/_visit/docs/deploy" })).statusCode, 404, "a GET counts nothing");
    const today = dayOf(new Date());
    assert.deepEqual((await visits.read()).pages, {
      [await idOf("docs/deploy")]: [today],
      [await idOf("docs/guides/setup")]: [today],
    });
  } finally {
    await app.close();
    await kb.cleanup();
  }
});

test("visits: only a page the person opened carries the script that counts it", async () => {
  const { kb, app, render } = await visitsSite();
  try {
    const script = /<script data-visit="([^"]*)">/;
    assert.equal((await render.renderPage("docs/deploy", { visit: true })).html.match(script)?.[1], "docs/deploy");
    // Drawn again after a change made on it, with a notice.
    assert.doesNotMatch((await render.renderPage("docs/deploy", { notice: { tone: "error", text: "x" } })).html, script);
    assert.doesNotMatch((await render.renderPage("docs", { visit: true })).html, script, "a space's home page");
    assert.doesNotMatch((await render.renderPage("docs/guides", { visit: true })).html, script, "a folder");
  } finally {
    await app.close();
    await kb.cleanup();
  }
});

test("visits: the dashboard lists the pages visited most and least, and the hub sums it up", async () => {
  const { kb, app } = await visitsSite();
  try {
    const hub = async () => (await app.inject({ url: "/_dashboard?space=docs" })).body;
    assert.match(await hub(), /href="\/_dashboard\/visits\?space=docs"[\s\S]*?<span class="stat-value">0<\/span> <span class="stat-label">pages visited in 30 days</);

    await app.inject({ method: "POST", url: "/_visit/docs/runbook" });
    const res = await app.inject({ url: "/_dashboard/visits?space=docs" });
    assert.equal(res.statusCode, 200);
    const html = res.body;
    const list = (title: string) =>
      [...(html.match(new RegExp(`<h2>${title}</h2>[\\s\\S]*?</section>`))?.[0] ?? "").matchAll(/class="visit-title" href="\/([^"]+)"/g)].map(
        (m) => m[1]
      );
    assert.deepEqual(list("Most visited"), ["docs/runbook"]);
    assert.deepEqual(list("Least visited"), ["docs/deploy", "docs/guides/setup"]);
    assert.match(html, /<span class="visit-days">1 day<\/span>\s*<span class="visit-last">last today<\/span>/);
    assert.match(html, /<span class="visit-last">never visited<\/span>/);
    assert.match(html, /<a href="\/_dashboard\/visits\?space=docs" aria-current="page">Last 30 days<\/a>/);
    assert.match(html, /stays on screen for 6 seconds/);
    assert.match(await hub(), /<span class="stat-value">1<\/span> <span class="stat-label">page visited in 30 days</);

    const all = (await app.inject({ url: "/_dashboard/visits?space=docs&days=all" })).body;
    assert.match(all, /<a href="\/_dashboard\/visits\?space=docs&amp;days=all" aria-current="page">All time<\/a>/);
    const odd = (await app.inject({ url: "/_dashboard/visits?space=docs&days=7" })).body;
    assert.match(odd, /aria-current="page">Last 30 days</, "an unknown window falls back to 30 days");
    assert.equal((await app.inject({ url: "/_dashboard/visits?space=nope" })).statusCode, 404);
  } finally {
    await app.close();
    await kb.cleanup();
  }
});

/**
 * Runs VISIT_SCRIPT for the page at `docs/deploy` with a clock the test moves
 * on, and reports what it sent.
 */
function runVisitScript(options: { navType?: string; reopened?: string; slug?: string } = {}) {
  let clock = 0;
  const timers = new Map<number, { due: number; run: () => void }>();
  let nextTimer = 1;
  const listeners: Record<string, () => void> = {};
  const storage = new Map<string, string>();
  if (options.reopened !== undefined) storage.set(REOPENED_KEY, JSON.stringify(options.reopened));
  const sent: { url: string; method: string }[] = [];
  const slug = options.slug ?? "docs/deploy";
  const doc = {
    hidden: false,
    currentScript: { getAttribute: (name: string) => (name === "data-visit" ? slug : null) },
    addEventListener: (type: string, listener: () => void) => (listeners[type] = listener),
  };
  const win = {
    setTimeout: (run: () => void, ms: number) => (timers.set(nextTimer, { due: clock + ms, run }), nextTimer++),
    clearTimeout: (id: number) => timers.delete(id),
  };
  new Function("window", "document", "performance", "sessionStorage", "location", "fetch", "Date", VISIT_SCRIPT)(
    win,
    doc,
    { getEntriesByType: () => [{ type: options.navType ?? "navigate" }] },
    {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    },
    { pathname: `/${slug}`, search: "" },
    (url: string, init: { method: string }) => (sent.push({ url, method: init.method }), Promise.resolve()),
    { now: () => clock }
  );
  return {
    sent,
    storage,
    advance(ms: number) {
      clock += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.due <= clock) {
          timers.delete(id);
          timer.run();
        }
      }
    },
    setHidden(hidden: boolean) {
      doc.hidden = hidden;
      listeners.visibilitychange?.();
    },
  };
}

test("visits: a page counts once it has been on screen for six seconds, and once only", () => {
  assert.equal(VISIT_DWELL_MS, 6000);
  const page = runVisitScript();
  page.advance(5999);
  assert.deepEqual(page.sent, []);
  page.advance(1);
  assert.deepEqual(page.sent, [{ url: "/_visit/docs/deploy", method: "POST" }]);
  page.setHidden(true);
  page.setHidden(false);
  page.advance(60_000);
  assert.equal(page.sent.length, 1);

  const spaced = runVisitScript({ slug: "docs/a b" });
  spaced.advance(6000);
  assert.equal(spaced.sent[0].url, "/_visit/docs/a%20b");
});

test("visits: time behind another window doesn't count towards the six seconds", () => {
  const page = runVisitScript();
  page.advance(4000);
  page.setHidden(true);
  page.advance(60_000);
  assert.deepEqual(page.sent, []);
  page.setHidden(false);
  page.advance(1999);
  assert.deepEqual(page.sent, []);
  page.advance(1);
  assert.equal(page.sent.length, 1);
});

test("visits: a reload, and the tab the window puts back as it opens, are not visits", () => {
  const reloaded = runVisitScript({ navType: "reload" });
  reloaded.advance(60_000);
  assert.deepEqual(reloaded.sent, []);

  const reopened = runVisitScript({ reopened: "/docs/deploy" });
  reopened.advance(60_000);
  assert.deepEqual(reopened.sent, []);
  assert.equal(reopened.storage.has(REOPENED_KEY), false, "the mark is used once");

  // A mark left for another page is cleared, and this page still counts.
  const other = runVisitScript({ reopened: "/docs/runbook" });
  other.advance(6000);
  assert.equal(other.sent.length, 1);
  assert.equal(other.storage.has(REOPENED_KEY), false);

  const back = runVisitScript({ navType: "back_forward" });
  back.advance(6000);
  assert.equal(back.sent.length, 1, "Back and Forward are the person's own steps");
});
