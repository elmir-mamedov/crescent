import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { makeTempKb } from "./test-helpers.js";

type Started = { ok: true; ms: number } | { ok: false; reason: string };

/** installer/common.mjs, plain JS outside tsc's reach, loaded by URL. */
async function installerCommon() {
  const url = new URL("../installer/common.mjs", import.meta.url).href;
  return (await import(url)) as {
    logLine(p: { app: string; logFile: string }, level: string, part: string, message: string): void;
    LOG_ROTATE_BYTES: number;
    rotateLog(p: { logFile: string; oldLogFile: string }, maxBytes?: number): boolean;
    startServer(
      p: { home: string; node: string; server: string; logFile: string; oldLogFile: string },
      url: string,
      options?: { timeoutMs?: number; up?: (url: string) => Promise<boolean> }
    ): Promise<Started>;
  };
}

/**
 * kb25.log once the server has written "done" to it, or after 5 s. The server
 * outlives startServer, as it does the launcher, and on Windows its folder
 * can't be removed while it runs there.
 */
async function logOnceDone(logFile: string): Promise<string> {
  let text = "";
  for (let waited = 0; waited < 5000; waited += 50) {
    text = await fs.readFile(logFile, "utf8").catch(() => "");
    if (text.includes("done")) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return text;
}

/** A KB25_HOME whose "server" is `script`, run by this Node. */
async function withServer(
  script: string,
  run: (p: { home: string; node: string; server: string; logFile: string; oldLogFile: string }) => Promise<void>
) {
  const tmp = await makeTempKb();
  try {
    const server = path.join(tmp.dir, "server.mjs");
    await fs.writeFile(server, script);
    const logFile = path.join(tmp.dir, "kb25.log");
    await run({ home: tmp.dir, node: process.execPath, server, logFile, oldLogFile: path.join(tmp.dir, "kb25.old.log") });
    await logOnceDone(logFile);
  } finally {
    await tmp.cleanup();
  }
}

const never = async () => false;

test("the launcher's log lines are the server's shape, and an unwritable log is no error", async () => {
  const tmp = await makeTempKb();
  try {
    const { logLine } = await installerCommon();
    const p = { app: path.join(tmp.dir, "app"), logFile: path.join(tmp.dir, "kb25.log") };
    await fs.writeFile(p.logFile, "server output\n");
    // A copy that has no VERSION still logs.
    logLine(p, "error", "launcher", "gave up");
    await fs.mkdir(p.app);
    await fs.writeFile(path.join(p.app, "VERSION"), "0.25.0\n");
    logLine(p, "info", "launcher", "started the server");
    const lines = (await fs.readFile(p.logFile, "utf8")).split("\n");
    assert.equal(lines[0], "server output");
    assert.match(lines[1], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z ERROR launcher unknown gave up$/);
    assert.match(lines[2], /^\S+Z INFO launcher 0\.25\.0 started the server$/);
    assert.doesNotThrow(() => logLine({ ...p, logFile: path.join(tmp.dir, "missing", "kb25.log") }, "info", "launcher", "lost"));
  } finally {
    await tmp.cleanup();
  }
});

test("kb25.log is moved to kb25.old.log once it is past its size, replacing the one before", async () => {
  const tmp = await makeTempKb();
  try {
    const { LOG_ROTATE_BYTES, rotateLog } = await installerCommon();
    assert.equal(LOG_ROTATE_BYTES, 1024 * 1024);
    const p = { logFile: path.join(tmp.dir, "kb25.log"), oldLogFile: path.join(tmp.dir, "kb25.old.log") };
    assert.equal(rotateLog(p, 10), false, "no log yet");
    await fs.writeFile(p.logFile, "short\n");
    assert.equal(rotateLog(p, 10), false);
    assert.equal(await fs.readFile(p.logFile, "utf8"), "short\n");
    await fs.writeFile(p.oldLogFile, "older\n");
    await fs.appendFile(p.logFile, "past ten bytes\n");
    assert.equal(rotateLog(p, 10), true);
    assert.equal(await fs.readFile(p.oldLogFile, "utf8"), "short\npast ten bytes\n");
    await assert.rejects(fs.stat(p.logFile), { code: "ENOENT" });
  } finally {
    await tmp.cleanup();
  }
});

test("starting the server rotates a full kb25.log first, and its output starts the new one", async () => {
  await withServer('console.log("fresh"); console.log("done");', async (p) => {
    const { LOG_ROTATE_BYTES, startServer } = await installerCommon();
    const full = `${"x".repeat(99)}\n`.repeat(Math.ceil(LOG_ROTATE_BYTES / 100));
    await fs.writeFile(p.logFile, full);
    const started = await startServer(p, "http://localhost:1", { up: async () => true });
    assert.equal(started.ok, true);
    assert.equal(await fs.readFile(p.oldLogFile, "utf8"), full);
    assert.match(await logOnceDone(p.logFile), /^fresh\n/);
  });
});

test("starting the server waits for it to answer, and its output goes to kb25.log", async () => {
  await withServer(
    'console.log(`desktop=${process.env.KB25_DESKTOP}`); setTimeout(() => console.log("done"), 300);',
    async (p) => {
      const { startServer } = await installerCommon();
      let asked = 0;
      const started = await startServer(p, "http://localhost:1", { up: async () => ++asked > 2 });
      assert.equal(started.ok, true);
      assert.equal(asked, 3);
      if (started.ok) assert.ok(started.ms >= 0);
      assert.match(await logOnceDone(p.logFile), /desktop=1/);
    }
  );
});

test("a server that exits before it answers is named with its exit code", async () => {
  await withServer('console.error("port taken"); console.log("done"); process.exit(3);', async (p) => {
    const { startServer } = await installerCommon();
    const started = await startServer(p, "http://localhost:1", { up: never });
    assert.deepEqual(started, { ok: false, reason: "the server exited with code 3 before it answered" });
    // What the server said is in the log, above the launcher's line.
    assert.match(await logOnceDone(p.logFile), /port taken/);
  });
});

test("a server that never answers is given up on, and one that can't run says why", async () => {
  await withServer('setTimeout(() => console.log("done"), 600);', async (p) => {
    const { startServer } = await installerCommon();
    const started = await startServer(p, "http://localhost:1", { timeoutMs: 100, up: never });
    assert.deepEqual(started, { ok: false, reason: "the server did not answer within 0.1 s" });
  });
  await withServer("", async (p) => {
    const { startServer } = await installerCommon();
    const node = path.join(p.home, "no-such-node");
    const started = await startServer({ ...p, node }, "http://localhost:1", { up: never });
    assert.equal(started.ok, false);
    if (!started.ok) assert.match(started.reason, /^could not start the server: .*ENOENT/);
    await fs.appendFile(p.logFile, "done\n");
  });
});
