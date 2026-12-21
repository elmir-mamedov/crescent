/**
 * crescent has no sign-in. It answers on this computer alone (server.ts
 * refuses a HOST that is not loopback), and there every page and every write
 * is open to whatever reaches it, a page in the browser included. So the
 * browser's own headers are checked instead (crossSiteRefusal in loopback.ts):
 * a Host that is not loopback is a DNS-rebinding page reading the KB through a
 * name it controls, and a write whose Origin is another site, another port on
 * localhost included, is a forged form post. Registered before the routes, so
 * every route is behind it.
 */
import type { FastifyInstance } from "fastify";
import { crossSiteRefusal } from "../loopback.js";

export function registerLocalOnly(app: FastifyInstance): void {
  app.addHook("onRequest", async (req, reply) => {
    const secFetchSite = req.headers["sec-fetch-site"];
    const refusal = crossSiteRefusal({
      method: req.method,
      host: req.headers.host,
      origin: req.headers.origin,
      secFetchSite: Array.isArray(secFetchSite) ? secFetchSite[0] : secFetchSite,
    });
    if (refusal) return reply.code(403).type("text/plain").send(refusal);
  });
}
