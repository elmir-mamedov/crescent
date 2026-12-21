import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { Content } from "./content.js";
import { makeGit } from "./git.js";
import { makeKbWrites } from "./kb-writes.js";
import { makeSeenPages } from "./seen.js";
import { makeTempKb } from "./test-helpers.js";
import { registerFormParser } from "./server/http.js";
import { makeRender } from "./server/render.js";
import { registerTelemetryRoutes } from "./server/telemetry.js";
import { makeVisits } from "./visits.js";
import {
  DEFAULT_TELEMETRY_URL,
  MEANINGS,
  makeFailureCounter,
  makePageCounter,
  makeTelemetry,
  pageRange,
  telemetryLocation,
  utcPeriods,
  type Failure,
  type PageEvent,
  type TelemetryOptions,
  type TelemetryReport,
} from "./telemetry.js";

const URL = "https://collector.test/ping";

/** A collector that answers with `answers` in turn (the last one repeats), recording each report. */
function fakeCollector(...answers: (Response | Error)[]) {
  const reports: TelemetryReport[] = [];
  const urls: string[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    urls.push(String(url));
    reports.push(JSON.parse(String(init?.body)));
    const answer = answers.length > 1 ? answers.shift()! : answers[0];
    if (answer instanceof Error) throw answer;
    return answer.clone();
  }) as typeof fetch;
  return { impl, reports, urls };
}

const accepted = () => new Response(null, { status: 204 });

/** Telemetry over a throwaway telemetry.json, and a page counter beside it, at a clock the test moves. */
async function setup(fetchImpl: typeof fetch, overrides: Partial<TelemetryOptions> = {}) {
  const tmp = await makeTempKb();
  const clock = { at: new Date("2026-12-02T10:00:00Z") };
  const warnings: string[] = [];
  const file = path.join(tmp.dir, "telemetry.json");
  const telemetry = makeTelemetry({
    file,
    url: URL,
    version: "0.25.0",
    platform: "darwin",
    fetch: fetchImpl,
    now: () => clock.at,
    log: { info() {}, warn: (m) => warnings.push(m), error() {} },
    ...overrides,
  });
  const counted = { file, url: "url" in overrides ? overrides.url! : URL, now: () => clock.at };
  const counter = makePageCounter(counted);
  /** Count each of `slugs` as `event`. */
  const count = (event: PageEvent, ...slugs: string[]) => slugs.forEach((slug) => counter.count(event, slug));
  const failures = makeFailureCounter(counted);
  /** Count `failure` `times` times. */
  const fail = (failure: Failure, times = 1) => Array.from({ length: times }, () => failures.count(failure));
  const daysDir = path.join(tmp.dir, "telemetry-days");
  return { telemetry, clock, file, count, fail, daysDir, warnings, cleanup: tmp.cleanup };
}

/** `n` distinct page slugs. */
const pages = (n: number, prefix = "docs/page") => Array.from({ length: n }, (_, i) => `${prefix}-${i}`);

test("telemetry: nothing is sent before the person answers, nor after a no", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, cleanup } = await setup(collector.impl);
  try {
    assert.equal(telemetry.status().choice, null);
    assert.equal(await telemetry.sendIfDue(), false);
    telemetry.choose("no");
    assert.equal(telemetry.status().choice, "no");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.equal(collector.reports.length, 0);
  } finally {
    await cleanup();
  }
});

test("telemetry: a yes sends one report a day, marking a computer's first of the week and of the month", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, clock, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    assert.deepEqual(collector.reports, [
      { app: "kb25", version: "0.25.0", os: "mac", firstThisWeek: true, firstThisMonth: true, since: "2026-12", days: [] },
    ]);
    assert.equal(collector.urls[0], URL);

    // Later the same day: nothing more.
    clock.at = new Date("2026-12-02T22:00:00Z");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.equal(collector.reports.length, 1);

    // Thursday, the same week and month.
    clock.at = new Date("2026-12-03T08:00:00Z");
    assert.equal(await telemetry.sendIfDue(), true);
    assert.deepEqual(collector.reports[1], { ...collector.reports[0], firstThisWeek: false, firstThisMonth: false });

    // The next Monday starts a week; the month goes on.
    clock.at = new Date("2026-12-07T08:00:00Z");
    await telemetry.sendIfDue();
    assert.equal(collector.reports[2].firstThisWeek, true);
    assert.equal(collector.reports[2].firstThisMonth, false);

    // January starts a month, and the month statistics were turned on stays.
    clock.at = new Date("2027-01-05T08:00:00Z");
    await telemetry.sendIfDue();
    assert.equal(collector.reports[3].firstThisMonth, true);
    assert.equal(collector.reports[3].since, "2026-12");
  } finally {
    await cleanup();
  }
});

test("telemetry: a report that didn't go is tried again the same day, and said once in the log", async () => {
  const collector = fakeCollector(new Error("offline"), new Response("", { status: 503 }), accepted());
  const { telemetry, warnings, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.equal(await telemetry.sendIfDue(), false);
    assert.equal(await telemetry.sendIfDue(), true);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /offline/);
    // Each try was the day's first, since none had arrived.
    assert.ok(collector.reports.every((r) => r.firstThisWeek && r.firstThisMonth));
    assert.equal(await telemetry.sendIfDue(), false);
  } finally {
    await cleanup();
  }
});

test("telemetry: a no keeps only the answer, and a later yes starts afresh", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, clock, file, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    telemetry.choose("no");
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { choice: "no" });

    clock.at = new Date("2027-02-10T08:00:00Z");
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    assert.equal(collector.reports.at(-1)!.since, "2027-02");
    assert.equal(collector.reports.at(-1)!.firstThisWeek, true);
  } finally {
    await cleanup();
  }
});

test("telemetry: a checkout, which has nowhere to send, never sends", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, cleanup } = await setup(collector.impl, { url: null });
  try {
    telemetry.choose("yes");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.equal(collector.reports.length, 0);
  } finally {
    await cleanup();
  }
});

test("telemetry: a report carries each finished UTC day of the week before it, each page counted once, in ranges", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, clock, count, daysDir, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    assert.deepEqual(collector.reports[0].days, []);

    // Later on 2 December: pages opened again and again, and written by each writer.
    clock.at = new Date("2026-12-02T23:30:00Z");
    count("opened", "docs/a", "docs/a", "docs/b", "docs/a", "docs/c");
    count("editor", "docs/a");
    count("chat", "docs/x", "docs/y", "docs/x");
    count("mcp", ...pages(12), ...pages(12));
    // Just past midnight UTC: a new day, which the next report waits for.
    clock.at = new Date("2026-12-03T00:10:00Z");
    count("opened", "docs/a");
    assert.equal(await telemetry.sendIfDue(), true);
    assert.deepEqual(collector.reports[1].days, [
      { date: "2026-12-02", opened: "2-4", editor: "1", chat: "2-4", mcp: "10-29", chatFailed: "0", mcpRefused: "0" },
    ]);
    // A day that has been reported is forgotten; today's stays.
    assert.deepEqual(fs.readdirSync(daysDir), ["2026-12-03.log"]);

    // Nothing on 4 December: no entry for it.
    clock.at = new Date("2026-12-05T09:00:00Z");
    await telemetry.sendIfDue();
    assert.deepEqual(collector.reports[2].days, [
      { date: "2026-12-03", opened: "1", editor: "0", chat: "0", mcp: "0", chatFailed: "0", mcpRefused: "0" },
    ]);
    assert.deepEqual(fs.readdirSync(daysDir), []);

    // The file names no page.
    count("opened", "secret/plans");
    assert.doesNotMatch(fs.readFileSync(path.join(daysDir, "2026-12-05.log"), "utf8"), /secret|plans/);
  } finally {
    await cleanup();
  }
});

test("feedback #118: a day also counts the chat turns that failed and the MCP calls refused, each one, in ranges", async () => {
  const collector = fakeCollector(accepted());
  const { telemetry, clock, count, fail, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    fail("chatFailed");
    fail("mcpRefused", 6);
    count("opened", "docs/a");
    // A day with failures alone is a day crescent was used.
    clock.at = new Date("2026-12-03T09:00:00Z");
    fail("chatFailed", 2);
    clock.at = new Date("2026-12-04T09:00:00Z");
    assert.equal(await telemetry.sendIfDue(), true);
    assert.deepEqual(collector.reports[1].days, [
      { date: "2026-12-02", opened: "1", editor: "0", chat: "0", mcp: "0", chatFailed: "1", mcpRefused: "5-9" },
      { date: "2026-12-03", opened: "0", editor: "0", chat: "0", mcp: "0", chatFailed: "2-4", mcpRefused: "0" },
    ]);
  } finally {
    await cleanup();
  }
});

test("telemetry: days wait while reports don't arrive, and one older than a week is dropped unsent", async () => {
  const collector = fakeCollector(accepted(), new Error("offline"), new Error("offline"), accepted());
  const { telemetry, clock, count, daysDir, cleanup } = await setup(collector.impl);
  try {
    telemetry.choose("yes");
    await telemetry.sendIfDue();
    count("opened", "docs/a");

    clock.at = new Date("2026-12-04T09:00:00Z");
    count("chat", "docs/b");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.deepEqual(fs.readdirSync(daysDir).sort(), ["2026-12-02.log", "2026-12-04.log"]);

    // A week and more later, 2 December is too old to report; 4 December isn't.
    clock.at = new Date("2026-12-10T09:00:00Z");
    assert.equal(await telemetry.sendIfDue(), false);
    assert.deepEqual(fs.readdirSync(daysDir), ["2026-12-04.log"]);
    assert.equal(await telemetry.sendIfDue(), true);
    assert.deepEqual(collector.reports.at(-1)!.days, [
      { date: "2026-12-04", opened: "0", editor: "0", chat: "1", mcp: "0", chatFailed: "0", mcpRefused: "0" },
    ]);
  } finally {
    await cleanup();
  }
});

test("telemetry: pages are counted only after a yes and where there is somewhere to send, and a no forgets them", async () => {
  const unanswered = await setup(fakeCollector(accepted()).impl);
  const checkout = await setup(fakeCollector(accepted()).impl, { url: null });
  try {
    unanswered.count("opened", "docs/a");
    assert.equal(fs.existsSync(unanswered.daysDir), false);
    checkout.telemetry.choose("yes");
    checkout.count("opened", "docs/a");
    assert.equal(fs.existsSync(checkout.daysDir), false);

    const { telemetry, clock, count, daysDir } = unanswered;
    telemetry.choose("yes");
    count("editor", "docs/a");
    clock.at = new Date("2026-12-03T09:00:00Z");
    assert.equal(telemetry.status().report.days.length, 1);
    telemetry.choose("no");
    assert.equal(fs.existsSync(daysDir), false);
    count("editor", "docs/a");
    assert.equal(fs.existsSync(daysDir), false);
    assert.deepEqual(telemetry.status().report.days, []);
  } finally {
    await unanswered.cleanup();
    await checkout.cleanup();
  }
});

test("telemetry: a day's counts are sent in ranges", () => {
  const ranges = [0, 1, 2, 4, 5, 9, 10, 29, 30, 1000].map(pageRange);
  assert.deepEqual(ranges, ["0", "1", "2-4", "2-4", "5-9", "5-9", "10-29", "10-29", "30+", "30+"]);
});

test("telemetry: a page shown counts as opened; a folder, a missing page and a page in the editor don't", async () => {
  const kb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    const git = makeGit(kb.dir);
    const writes = makeKbWrites({ content, git, via: "test" });
    await writes.createSpace("Docs");
    await writes.createPage("docs", "Deploy", "# Deploy\n");
    await writes.createFolder("docs", "Guides");
    const opened: string[] = [];
    const render = makeRender({
      siteTitle: "KB",
      content,
      git,
      writes,
      seen: makeSeenPages(kb.dir, async () => []),
      pageCounter: { count: (event, slug) => opened.push(`${event} ${slug}`) },
      visits: makeVisits(kb.dir),
    });

    assert.equal((await render.renderPage("docs/deploy")).status, 200);
    assert.equal((await render.renderPage("docs/guides")).status, 200);
    assert.equal((await render.renderPage("docs/nope")).status, 404);
    await render.renderEditPage("docs/deploy");
    assert.deepEqual(opened, ["opened docs/deploy"]);
  } finally {
    await kb.cleanup();
  }
});

test("telemetry: the server and the MCP server agree on where the answer is kept and where reports go", () => {
  const installed = telemetryLocation({ home: "/home/kb25" }, "/kb", {});
  assert.deepEqual(installed, { file: path.join("/home/kb25", "telemetry.json"), url: DEFAULT_TELEMETRY_URL });
  assert.deepEqual(telemetryLocation(null, "/kb", {}), { file: path.join("/kb", ".kb25", "telemetry.json"), url: null });
  assert.equal(telemetryLocation(null, "/kb", { KB25_TELEMETRY_URL: URL }).url, URL);
});

test("telemetry: the status lists every field of the report, each with its meaning", async () => {
  const { telemetry, cleanup } = await setup(fakeCollector(accepted()).impl, { platform: "win32" });
  try {
    const status = telemetry.status();
    assert.deepEqual(Object.keys(status.report).sort(), Object.keys(MEANINGS).sort());
    assert.deepEqual(
      status.fields.map((f) => f.name),
      Object.keys(MEANINGS)
    );
    for (const field of status.fields) {
      assert.equal(field.value, status.report[field.name]);
      assert.ok(field.meaning.length > 0);
    }
    assert.equal(status.report.os, "windows");
  } finally {
    await cleanup();
  }
});

test("telemetry: weeks are ISO weeks in UTC, which can belong to the year before or after", () => {
  assert.deepEqual(utcPeriods(new Date("2026-12-02T10:00:00Z")), { day: "2026-12-02", week: "2026-W49", month: "2026-12" });
  assert.equal(utcPeriods(new Date("2026-01-01T00:00:00Z")).week, "2026-W01");
  assert.equal(utcPeriods(new Date("2027-01-01T12:00:00Z")).week, "2026-W53");
  assert.equal(utcPeriods(new Date("2024-12-30T12:00:00Z")).week, "2025-W01");
  // A Sunday ends its week.
  assert.equal(utcPeriods(new Date("2026-12-06T23:59:59Z")).week, "2026-W49");
});

test("telemetry: the routes answer the status and record a yes or a no, and nothing else", async () => {
  const { telemetry, cleanup } = await setup(fakeCollector(accepted()).impl, { url: null });
  const app = Fastify({ logger: false });
  registerFormParser(app);
  registerTelemetryRoutes(app, telemetry);
  try {
    const before = await app.inject({ url: "/_telemetry" });
    assert.equal(before.json().choice, null);
    assert.equal(before.headers["cache-control"], "no-store");

    const form = { "content-type": "application/x-www-form-urlencoded" };
    const bad = await app.inject({ method: "POST", url: "/_telemetry", headers: form, payload: "choice=maybe" });
    assert.equal(bad.statusCode, 400);
    assert.equal(telemetry.status().choice, null);

    const yes = await app.inject({ method: "POST", url: "/_telemetry", headers: form, payload: "choice=yes" });
    assert.equal(yes.statusCode, 200);
    assert.equal(yes.json().choice, "yes");
    assert.equal((await app.inject({ url: "/_telemetry" })).json().choice, "yes");
  } finally {
    await app.close();
    await cleanup();
  }
});
