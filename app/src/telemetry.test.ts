import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import { makeTempKb } from "./test-helpers.js";
import { registerFormParser } from "./server/http.js";
import { registerTelemetryRoutes } from "./server/telemetry.js";
import { MEANINGS, makeTelemetry, utcPeriods, type TelemetryOptions, type TelemetryReport } from "./telemetry.js";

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

/** Telemetry over a throwaway telemetry.json, at a clock the test moves. */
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
  return { telemetry, clock, file, warnings, cleanup: tmp.cleanup };
}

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
      { app: "kb25", version: "0.25.0", os: "mac", firstThisWeek: true, firstThisMonth: true, since: "2026-12" },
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
