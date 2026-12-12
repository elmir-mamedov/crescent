/**
 * The Dashboards hub, which a space's corner button opens, for that space or
 * for every space, and its open-tasks report. Its other reports, the Labels
 * view and Visits, are in labels.ts and visits.ts.
 */
import type { FastifyInstance } from "fastify";
import type { SpaceInfo } from "../content.js";
import { collectNotes, groupNotesByPage, summarizeNotes } from "../note-index.js";
import { mapWithConcurrency } from "../search.js";
import { spaceStats } from "../space-overview.js";
import { allSpacesDashboardsLayout, dashboardLayout, dashboardsLayout, labelsHref, visitsHref } from "../views.js";
import { dayOf, pageVisits } from "../visits.js";
import type { ServerContext } from "./context.js";
import { queryString } from "./http.js";

export function registerDashboardRoutes(app: FastifyInstance, ctx: ServerContext): void {
  const { siteTitle, username, content, visits } = ctx;
  const { dashboardSpace, spaceChrome } = ctx.render;

  /**
   * The notes dashboard for one space: its open task notes, counted and grouped.
   *
   * `archived` widens the tree filter the way `/_search` does — a `live` tree drops
   * an archived space's own node and every page under it, so a dashboard scoped to
   * one would report nothing at all.
   */
  async function renderNotesDashboard(
    spaceKey: string,
    spaceTitle: string,
    archived: boolean
  ): Promise<string> {
    const filter = archived ? "all" : "live";
    const [spaces, { tree, labelSet }, titles, notes] = await Promise.all([
      content.spaces(),
      spaceChrome(spaceKey, filter),
      content.titleIndex(),
      collectNotes(content, filter, { space: spaceKey, kind: "task" }),
    ]);

    return dashboardLayout({
      siteTitle: siteTitle,
      spaces,
      spaceKey,
      tree,
      labelSet,
      titles,
      spaceTitle,
      groups: groupNotesByPage(notes),
      summary: summarizeNotes(notes),
      now: Date.now(),
      username: username,
    });
  }

  /**
   * The Dashboards hub for one space: how many pages, diagrams, images and
   * widgets it holds, then a card per report, each carrying the number that
   * sums it up. Same archived-space widening as the reports, so an archived
   * space counts its archived pages, and the diagrams on them, and a live one
   * leaves them out. The diagrams on the space's home page count, though the
   * home page is not one of its pages.
   */
  async function renderDashboardsHub(space: SpaceInfo): Promise<string> {
    const filter = space.archived ? "all" : "live";
    const [spaces, { tree, labelSet }, titles, top, log] = await Promise.all([
      content.spaces(),
      spaceChrome(space.key, filter),
      content.titleIndex(),
      content.tree(filter),
      visits.read(),
    ]);
    const { pages, diagrams, images, widgets, tasks: taskCount, labelledPages: labelledCount, labels: labelCount } =
      await spaceStats(content, space.key, top);
    const spacePages = top.find((node) => node.slug === space.key)?.children ?? [];
    const visitedCount = pageVisits(spacePages, log, "30", dayOf(new Date())).filter((page) => page.days > 0).length;
    const query = `?space=${encodeURIComponent(space.key)}`;

    return dashboardsLayout({
      siteTitle: siteTitle,
      spaces,
      spaceKey: space.key,
      tree,
      labelSet,
      titles,
      spaceTitle: space.title,
      overview: { pages, diagrams, images, widgets },
      cards: [
        {
          href: `/_dashboard/tasks${query}`,
          title: "Open tasks",
          description: "Task notes left on pages in this space, grouped by page.",
          value: String(taskCount),
          valueLabel: taskCount === 1 ? "open task" : "open tasks",
        },
        {
          href: labelsHref(space.key),
          title: "Labels",
          description: `${labelCount} ${labelCount === 1 ? "label" : "labels"} in this space. Filter and search pages by label.`,
          value: String(labelledCount),
          valueLabel: labelledCount === 1 ? "labelled page" : "labelled pages",
        },
        {
          href: visitsHref(space.key),
          title: "Visits",
          description: "The pages here you visit most, and the ones you have left alone.",
          value: String(visitedCount),
          valueLabel: `${visitedCount === 1 ? "page" : "pages"} visited in 30 days`,
        },
      ],
      username: username,
    });
  }

  /**
   * The Dashboards hub for every space, opened from `space`, whose sidebar it
   * keeps. Archived spaces, and the archived pages in the rest, are left out,
   * so one live tree serves every row; a few spaces are read at a time, each
   * reading its pages 32 at a time.
   */
  async function renderAllSpacesHub(space: SpaceInfo): Promise<string> {
    const [spaces, { tree, labelSet }, titles, top] = await Promise.all([
      content.spaces(),
      spaceChrome(space.key, space.archived ? "all" : "live"),
      content.titleIndex(),
      content.tree("live"),
    ]);
    const rows = await mapWithConcurrency(spaces, 4, async (s) => ({
      key: s.key,
      title: s.title,
      icon: s.icon,
      stats: await spaceStats(content, s.key, top),
    }));

    return allSpacesDashboardsLayout({
      siteTitle: siteTitle,
      spaces,
      spaceKey: space.key,
      tree,
      labelSet,
      titles,
      spaceTitle: space.title,
      rows,
      username: username,
    });
  }

  /** The Dashboards hub — what the corner button opens. `scope=all` reports on every space. */
  app.get("/_dashboard", async (req, reply) => {
    const space = await dashboardSpace(req, reply);
    if (!space) return reply;
    const html =
      queryString(req.query, "scope") === "all" ? await renderAllSpacesHub(space) : await renderDashboardsHub(space);
    return reply.type("text/html").send(html);
  });

  app.get("/_dashboard/tasks", async (req, reply) => {
    const space = await dashboardSpace(req, reply);
    if (!space) return reply;
    return reply
      .type("text/html")
      .send(await renderNotesDashboard(space.key, space.title, space.archived));
  });
}
