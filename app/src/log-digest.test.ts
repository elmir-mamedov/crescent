import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { LIMITS } from "@elmir-mamedov/feedback";
import { makeTempKb } from "./test-helpers.js";
import { LOG_SHARE, logDigest, type LogFiles } from "./log-digest.js";

const HOME = "/Users/someone";
const NOW = new Date("2026-12-04T12:00:00.000Z");

/** A line in log.ts's shape. */
const at = (time: string, level: string, part: string, version: string, message: string) =>
  `${time} ${level} ${part} ${version} ${message}`;

/** A minute past `start`, plus `minutes`, as the log writes times. */
function minutesAfter(start: string, minutes: number): string {
  return new Date(Date.parse(start) + minutes * 60_000).toISOString();
}

/** Logs in a throwaway folder, written as given; each absent one stays missing. */
async function withLogs(
  logs: { log?: string[]; oldLog?: string[]; updateLog?: string[] },
  run: (files: LogFiles) => void
) {
  const tmp = await makeTempKb();
  try {
    const files: LogFiles = {
      log: path.join(tmp.dir, "kb25.log"),
      oldLog: path.join(tmp.dir, "kb25.old.log"),
      updateLog: path.join(tmp.dir, "update.log"),
    };
    for (const name of ["log", "oldLog", "updateLog"] as const) {
      const lines = logs[name];
      if (lines) await fs.writeFile(files[name], `${lines.join("\n")}\n`);
    }
    run(files);
  } finally {
    await tmp.cleanup();
  }
}

/** The digest's sections by header, each the lines under it. */
function sections(digest: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const block of digest.split("\n\n")) {
    const [header, ...lines] = block.split("\n");
    out.set(header, lines);
  }
  return out;
}

const SUMMARY = "== kb25.log: summary ==";
const EARLIER = "== kb25.log: earlier warnings and errors, past 30 days ==";
const LAST = "== kb25.log: last lines ==";

test("a copy with no logs carries none, and update.log alone carries its end", async () => {
  await withLogs({}, (files) => assert.equal(logDigest(files, { home: HOME, now: NOW }), null));
  await withLogs({ updateLog: ["Downloading crescent 0.25.0", "Updated crescent 0.24.0 → 0.25.0."] }, (files) => {
    assert.equal(
      logDigest(files, { home: HOME, now: NOW }),
      "== update.log ==\nDownloading crescent 0.25.0\nUpdated crescent 0.24.0 → 0.25.0."
    );
  });
});

test("the summary counts the whole log, and a short log is carried whole", async () => {
  const log = [
    "KB25 running at http://localhost:25250",
    at("2026-11-01T10:00:00.000Z", "INFO", "update", "0.24.0", "installed"),
    at("2026-11-01T10:00:01.000Z", "INFO", "server", "0.24.0", `running at http://localhost:25250 (content: ${HOME}/Crescent)`),
    at("2026-11-01T11:00:00.000Z", "INFO", "server", "0.24.0", "stopping: window closed"),
    at("2026-11-02T10:00:00.000Z", "INFO", "server", "0.24.0", "running at http://localhost:25250"),
    at("2026-11-03T10:00:00.000Z", "INFO", "server", "0.24.0", "running at http://localhost:25251"),
    at("2026-11-03T10:05:00.000Z", "ERROR", "http", "0.24.0", "POST /_pages/:slug answered 500: boom"),
    at("2026-11-03T10:06:00.000Z", "ERROR", "server", "0.24.0", "crashed: TypeError: x is undefined"),
    `    at f (${HOME}/KB25/app/server/server.mjs:1:2)`,
    at("2026-11-04T09:00:00.000Z", "INFO", "update", "0.24.0", "updating to 0.25.0"),
    at("2026-11-04T09:01:00.000Z", "INFO", "update", "0.25.0", "updated from 0.24.0, started in crescent"),
    at("2026-11-04T09:01:05.000Z", "INFO", "server", "0.25.0", "running at http://localhost:25250"),
    at("2026-11-04T09:02:00.000Z", "WARN", "telemetry", "0.25.0", "the daily usage report didn't go: offline"),
    "2026-11-04T09:03:00.1234567Z KB25 window: still closing after 8 s, so it ended itself",
  ];
  await withLogs({ log }, (files) => {
    const digest = logDigest(files, { home: HOME, now: NOW })!;
    const parts = sections(digest);
    assert.deepEqual([...parts.keys()], [SUMMARY, LAST], "no earlier problems when every line fits");
    assert.deepEqual(parts.get(SUMMARY), [
      "Covers 2026-11-01 to 2026-11-04: 12 lines.",
      "Versions: 0.24.0 from 2026-11-01, 0.25.0 from 2026-11-04",
      "Server: 4 starts, 1 stop, 1 crash; 1 ended with no stop or crash logged",
      "Updates: 1 started in crescent, 1 finished, 1 fresh install",
      "Errors: http 1, server 1",
      "Warnings: telemetry 1, window 1",
      "Lines with no time: 1 (written before 0.25.0, or by Node itself)",
    ]);
    // Every line, the crash's stack frame under it, with the home folder as ~.
    assert.deepEqual(parts.get(LAST), log.map((line) => line.split(HOME).join("~")));
  });
});

test("kb25.old.log is read before kb25.log", async () => {
  await withLogs(
    {
      oldLog: [at("2026-11-01T10:00:00.000Z", "INFO", "server", "0.24.0", "running at http://localhost:25250")],
      log: [at("2026-11-02T10:00:00.000Z", "INFO", "server", "0.24.0", "running at http://localhost:25251")],
    },
    (files) => {
      const parts = sections(logDigest(files, { home: HOME, now: NOW })!);
      assert.equal(parts.get(SUMMARY)?.[0], "Covers 2026-11-01 to 2026-11-02: 2 lines, in kb25.old.log and kb25.log.");
      assert.deepEqual(
        parts.get(LAST)?.map((line) => line.slice(0, 10)),
        ["2026-11-01", "2026-11-02"]
      );
    }
  );
});

test("a long log fits in its share, keeps the latest session whole, and says an earlier problem once", async () => {
  const log: string[] = [];
  // Over 30 days old: counted, never shown.
  log.push(at("2026-10-01T10:00:00.000Z", "ERROR", "kb", "0.24.0", "a write via web was saved but not committed: fatal: long ago"));
  // Weeks of launches, with the same 500 now and then.
  let time = "2026-11-10T00:00:00.000Z";
  for (let i = 0; i < 3000; i++) {
    time = minutesAfter(time, 10);
    log.push(at(time, "INFO", "launcher", "0.25.0", `started the server, which answered after ${i} ms`));
    if (i % 60 === 0) log.push(at(time, "ERROR", "http", "0.25.0", "POST /_pages/:slug answered 500: boom"));
  }
  // The session the report is about.
  time = "2026-12-04T11:00:00.000Z";
  log.push(at(time, "INFO", "server", "0.25.0", "running at http://localhost:25250"));
  for (let i = 0; i < 60; i++) log.push(at(minutesAfter(time, 1), "INFO", "server", "0.25.0", `step ${i}`));

  await withLogs({ log }, (files) => {
    const digest = logDigest(files, { home: HOME, now: NOW })!;
    assert.ok(digest.length <= Math.floor(LIMITS.logs * LOG_SHARE), `${digest.length} characters`);
    const parts = sections(digest);
    assert.deepEqual([...parts.keys()], [SUMMARY, EARLIER, LAST]);
    assert.match(parts.get(SUMMARY)!.join("\n"), /Errors: http 50, kb 1/);
    assert.doesNotMatch(digest, /long ago/);

    const earlier = parts.get(EARLIER)!;
    assert.equal(earlier.length, 1);
    assert.match(earlier[0], /ERROR http 0\.25\.0 POST \/_pages\/:slug answered 500: boom \(×\d+ since 2026-11-10T00:10Z\)$/);

    const last = parts.get(LAST)!;
    assert.ok(last.length > 100, `${last.length} last lines`);
    assert.ok(last.some((line) => line.includes("running at")), "the latest session from its start");
    assert.match(last[last.length - 1], /step 59$/);
  });
});

test("a latest session longer than the room is carried from its end, and leaves no room for earlier problems", async () => {
  const log = [at("2026-12-01T10:00:00.000Z", "ERROR", "http", "0.25.0", "GET /_chat/:id answered 500: boom")];
  const time = "2026-12-04T10:00:00.000Z";
  log.push(at(time, "INFO", "server", "0.25.0", "running at http://localhost:25250"));
  for (let i = 0; i < 2000; i++) log.push(at(time, "INFO", "server", "0.25.0", `step ${i}`));
  await withLogs({ log }, (files) => {
    const digest = logDigest(files, { home: HOME, now: NOW, limit: 4000 })!;
    assert.ok(digest.length <= 4000, `${digest.length} characters`);
    const parts = sections(digest);
    assert.deepEqual([...parts.keys()], [SUMMARY, LAST]);
    assert.match(parts.get(LAST)!.at(-1)!, /step 1999$/);
  });
});

test("a run of the same line is shown once, with how many times since when", async () => {
  const log = [at("2026-12-04T09:00:00.000Z", "INFO", "server", "0.25.0", "running at http://localhost:25250")];
  for (let i = 0; i < 5; i++) {
    log.push(at(`2026-12-04T09:0${i + 1}:00.000Z`, "WARN", "sync", "0.25.0", "push failed for notes — offline"));
  }
  log.push(at("2026-12-04T09:10:00.000Z", "INFO", "server", "0.25.0", "stopping: window closed"));
  await withLogs({ log }, (files) => {
    assert.deepEqual(sections(logDigest(files, { home: HOME, now: NOW })!).get(LAST), [
      log[0],
      `${log[5]} (×5 since 2026-12-04T09:01Z)`,
      log[6],
    ]);
  });
});

test("update.log is carried from its end, in its own few lines", async () => {
  const short = Array.from({ length: 100 }, (_, i) => `step ${i}`);
  const long = Array.from({ length: 100 }, (_, i) => `step ${i} ${"x".repeat(200)}`);
  await withLogs({ updateLog: short }, (files) => {
    assert.deepEqual(sections(logDigest(files, { home: HOME, now: NOW })!).get("== update.log =="), short.slice(-40));
  });
  await withLogs({ updateLog: long }, (files) => {
    const lines = sections(logDigest(files, { home: HOME, now: NOW })!).get("== update.log ==")!;
    assert.ok(lines.length < 40 && lines.join("\n").length <= 3000, `${lines.length} lines`);
    assert.match(lines.at(-1)!, /^step 99 /);
  });
});
