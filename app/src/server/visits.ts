/**
 * Visits (feedback #128): a page reporting that it was visited, and the
 * dashboard of the pages in a space visited most and least. What counts as a
 * visit is in visits.ts and views/visits.ts.
 */
import type { FastifyInstance } from "fastify";
import { isFolderPage } from "../content.js";
import { dayOf, leastVisited, mostVisited, pageVisits, VISIT_WINDOWS, type VisitWindow } from "../visits.js";
import { visitsDashboardLayout } from "../views.js";
import type { ServerContext } from "./context.js";
import { queryString } from "./http.js";

/** How many pages each of the dashboard's lists shows. */
const LIST_LENGTH = 10;

export function registerVisitRoutes(app: FastifyInstance, ctx: ServerContext): void {
  const { siteTitle, username, content, visits } = ctx;
  const { dashboardSpace, spaceChrome } = ctx.render;

  /**
   * Sent by a page once it has been on screen a while. The page is checked
   * again here, so nothing but a page with an id is ever counted: not a
   * folder, and not a space's home page.
   */
  app.post("/_visit/*", async (req, reply) => {
    const slug = (req.params as { "*": string })["*"] ?? "";
    const page = await content.load(slug);
    if (!page) return reply.code(404).send({ ok: false, error: "Page not found." });
    const id = page.data.id;
    if (isFolderPage(page.data) || !id || page.slug === content.spaceKeyOf(page.slug)) {
      return reply.code(400).send({ ok: false, error: "Only a page is counted." });
    }
    await visits.add(id);
    return reply.send({ ok: true });
  });

  /**
   * The Visits dashboard for one space, over the last 30 days unless `days`
   * says 90 or all. An archived space counts its archived pages, as its other
   * reports do.
   */
  app.get("/_dashboard/visits", async (req, reply) => {
    const space = await dashboardSpace(req, reply);
    if (!space) return reply;
    const days = queryString(req.query, "days");
    const window: VisitWindow = VISIT_WINDOWS.find((w) => w === days) ?? "30";
    const filter = space.archived ? "all" : "live";
    const [spaces, { tree, labelSet }, titles, log] = await Promise.all([
      content.spaces(),
      spaceChrome(space.key, filter),
      content.titleIndex(),
      visits.read(),
    ]);
    const today = dayOf(new Date());
    const pages = pageVisits(tree, log, window, today);
    const most = mostVisited(pages, LIST_LENGTH);
    const least = leastVisited(pages, LIST_LENGTH, new Set(most.map((page) => page.slug)));

    return reply.type("text/html").send(
      visitsDashboardLayout({
        siteTitle,
        spaces,
        spaceKey: space.key,
        tree,
        labelSet,
        titles,
        spaceTitle: space.title,
        window,
        since: log.since,
        today,
        pages: pages.length,
        visited: pages.filter((page) => page.days > 0).length,
        most,
        least,
        username,
      })
    );
  });
}
