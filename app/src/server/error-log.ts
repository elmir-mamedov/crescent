/**
 * A line in the log for every reply of 500 or above, which Fastify, its own
 * logger off, records nowhere: the method, the route as it was registered
 * (`/:space/*`) and never the URL, whose path names pages, the status, and
 * the first line of the error when one was thrown. A route that answers 500
 * itself, without throwing, gets the line too.
 *
 * Register it before any scoped plugin (the gallery's and feedback's uploads,
 * the chat's), which keeps only the hooks added before it.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { firstLine, type Log } from "../log.js";

export function registerErrorLog(app: FastifyInstance, log: Log): void {
  const thrown = new WeakMap<FastifyRequest, Error>();
  // Heard once the error handler has answered, before the reply is sent.
  app.addHook("onError", async (req, _reply, err) => {
    thrown.set(req, err);
  });
  app.addHook("onResponse", async (req, reply) => {
    if (reply.statusCode < 500) return;
    const err = thrown.get(req);
    const route = req.routeOptions.url ?? "(no route)";
    log.error(`${req.method} ${route} answered ${reply.statusCode}${err ? `: ${firstLine(err.message)}` : ""}`);
  });
}
