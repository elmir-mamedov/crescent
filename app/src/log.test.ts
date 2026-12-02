import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeTempKb } from "./test-helpers.js";
import { firstLine, formatLine, makeLogs, stackHead, toFile, type LogLevel } from "./log.js";

test("a log line starts with the time, the level, the part and the version", () => {
  const line = formatLine("warn", "sync", "0.25.0", "push failed", new Date("2026-12-02T10:14:03.123Z"));
  assert.equal(line, "2026-12-02T10:14:03.123Z WARN sync 0.25.0 push failed");
});

test("each part's log writes its own name, at the level asked for", () => {
  const written: [LogLevel, string][] = [];
  const logs = makeLogs("0.25.0", (level, line) => written.push([level, line]));
  logs("server").info("running");
  logs("update").error("failed");
  assert.deepEqual(
    written.map(([level, line]) => [level, line.replace(/^\S+ /, "")]),
    [
      ["info", "INFO server 0.25.0 running"],
      ["error", "ERROR update 0.25.0 failed"],
    ]
  );
});

test("a file log appends whole lines, and drops one it can't write", async () => {
  const tmp = await makeTempKb();
  try {
    const file = path.join(tmp.dir, "kb25.log");
    await fs.writeFile(file, "server output\n");
    toFile(file)("error", "first");
    toFile(file)("info", "second");
    assert.equal(await fs.readFile(file, "utf8"), "server output\nfirst\nsecond\n");
    assert.doesNotThrow(() => toFile(path.join(tmp.dir, "missing", "kb25.log"))("info", "lost"));
  } finally {
    await tmp.cleanup();
  }
});

test("an error's first line leaves out what it goes on to quote, and stays short", () => {
  assert.equal(firstLine("bad indentation of a mapping entry (3:5)\n\n 3 | title: secret\n"), "bad indentation of a mapping entry (3:5)");
  assert.equal(firstLine(`  ${"x".repeat(250)}`, 200), `${"x".repeat(200)}…`);
  assert.equal(firstLine(""), "");
});

test("a crash keeps its message and first frames, naming files by path", () => {
  const file = path.resolve("crescent", "app", "server", "server.mjs");
  const err = new Error("boom");
  err.stack = [
    "Error: boom",
    `    at start (${pathToFileURL(file).href}:12:5)`,
    "    at node:internal/modules/run_main:1:1",
    "    at two",
    "    at three",
  ].join("\n");
  assert.equal(
    stackHead(err),
    ["Error: boom", `    at start (${file}:12:5)`, "    at node:internal/modules/run_main:1:1", "    at two"].join("\n")
  );
  assert.equal(stackHead("not an error"), "not an error");
});
