import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { Log } from "./log.js";
import { registerErrorLog } from "./server/error-log.js";

function recordingLog() {
  const lines: string[] = [];
  const log: Log = { info: (m) => lines.push(`info ${m}`), warn: (m) => lines.push(`warn ${m}`), error: (m) => lines.push(`error ${m}`) };
  return { log, lines };
}

test("a reply of 500 or above is logged by its route, never its URL, with the error's first line", async () => {
  const { log, lines } = recordingLog();
  const app = Fastify({ logger: false });
  registerErrorLog(app, log);
  app.get("/:space/*", async () => {
    throw new Error("bad indentation of a mapping entry (3:5)\n\n 3 | title: secret");
  });
  app.post("/_gallery", async (_req, reply) => reply.code(500).send({ error: "Deleted, but Git commit failed" }));
  app.get("/fine", async () => "ok");
  app.get("/missing", async (_req, reply) => reply.code(404).send("no"));
  // A scoped plugin registered after it, as the uploads are, keeps the hooks.
  await app.register(async (scope) => {
    scope.get("/_chat/x", async () => {
      throw Object.assign(new Error("engine gone"), { statusCode: 503 });
    });
  });

  assert.equal((await app.inject({ method: "GET", url: "/private-space/secret-page" })).statusCode, 500);
  await app.inject({ method: "POST", url: "/_gallery" });
  await app.inject({ method: "GET", url: "/fine" });
  await app.inject({ method: "GET", url: "/missing" });
  await app.inject({ method: "GET", url: "/_chat/x" });
  await app.close();

  assert.deepEqual(lines, [
    "error GET /:space/* answered 500: bad indentation of a mapping entry (3:5)",
    "error POST /_gallery answered 500",
    "error GET /_chat/x answered 503: engine gone",
  ]);
});
