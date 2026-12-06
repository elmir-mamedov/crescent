/**
 * The days a person visited each page, for the Visits dashboard (feedback
 * #128): which pages they come back to, and which they have left alone.
 *
 * A visit is a day the person opened the page in the viewer and kept it on
 * screen for a while (views/visits.ts says how long, and what it leaves out).
 * Only a page counts: a folder has nothing to read, and a space's home page is
 * where every click on the space lands, so it would lead the list forever. A
 * page counts once a day however often it is opened, so reloads, tab switches
 * and the pages passed through on the way somewhere weigh little, and the
 * number says how often the person comes back to it.
 *
 * It is one JSON file, `<KB_DIR>/.kb25/visits.json`, beside seen.json and for
 * the same reasons: no space's repo commits it, and sync never carries it.
 * Keyed by page id, so a page keeps its visits when it moves or is renamed.
 * Every write re-reads the file first, so two viewers on one KB keep each
 * other's visits. It never leaves the computer: telemetry counts pages opened
 * on its own terms (telemetry.ts).
 *
 * `since` is the day the file began. There is nothing earlier to count, so the
 * dashboard says when counting started.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { flatten, isPageNode, type PageNode } from "./content.js";

/** A local calendar day, `2026-12-06`. */
export type Day = string;

export interface VisitLog {
  /** The day counting began. */
  since: Day;
  /** Each page id's visit days, oldest first, each once. */
  pages: Record<string, Day[]>;
}

export interface Visits {
  /** The log, begun today if there is none. */
  read(): Promise<VisitLog>;
  /** Record a visit to the page with this id, on today's date. */
  add(id: string): Promise<void>;
}

/** The local calendar day `at` falls on. */
export function dayOf(at: Date): Day {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The day `days` before `day`, counting calendar days. */
export function daysBefore(day: Day, days: number): Day {
  const [y, m, d] = day.split("-").map(Number);
  return dayOf(new Date(y, m - 1, d - days));
}

/** Whole calendar days from `from` to `to`. */
export function daysBetween(from: Day, to: Day): number {
  const utc = (day: Day) => {
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function makeVisits(kbDir: string, now: () => Date = () => new Date()): Visits {
  const file = path.join(kbDir, ".kb25", "visits.json");
  // As in seen.ts: this process's writes run one at a time, and the re-read
  // before each write covers other processes.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };

  /** The log on disk, or null when there is none or it can't be read. */
  async function load(): Promise<VisitLog | null> {
    try {
      const data = JSON.parse(await fs.readFile(file, "utf8"));
      if (typeof data?.since !== "string" || !DAY.test(data.since)) return null;
      const pages: Record<string, Day[]> = {};
      if (data.pages && typeof data.pages === "object") {
        for (const [id, days] of Object.entries(data.pages)) {
          if (!Array.isArray(days)) continue;
          pages[id] = days.filter((day): day is Day => typeof day === "string" && DAY.test(day));
        }
      }
      return { since: data.since, pages };
    } catch {
      return null;
    }
  }

  async function save(log: VisitLog): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Written aside, then swapped in, so a reader never catches it half-written.
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(log) + "\n");
    await fs.rename(tmp, file);
  }

  return {
    async read() {
      return (await load()) ?? { since: dayOf(now()), pages: {} };
    },
    add(id) {
      return serial(async () => {
        const today = dayOf(now());
        const log = (await load()) ?? { since: today, pages: {} };
        const days = log.pages[id] ?? [];
        if (days.includes(today)) return;
        log.pages[id] = [...days, today].sort();
        await save(log);
      });
    },
  };
}

/** How far back the dashboard counts: the last 30 or 90 days, or since counting began. */
export type VisitWindow = "30" | "90" | "all";
export const VISIT_WINDOWS: readonly VisitWindow[] = ["30", "90", "all"];

/** One page as the Visits dashboard lists it. */
export interface PageVisits {
  slug: string;
  title: string;
  /** The days it was visited within the window. */
  days: number;
  /** The last day it was visited, at any time; null when never since counting began. */
  last: Day | null;
}

/**
 * The pages that can be visited in a space's tree, which already leaves out
 * its home page. A page without an id predates ids and can't be tracked.
 */
function visitablePages(tree: PageNode[]): PageNode[] {
  return flatten(tree).filter((node) => node.id && isPageNode(node));
}

/**
 * Every page in `tree` (a space's pages, as `Content.spaceTree` gives them)
 * with its visits within `window`, ending today.
 */
export function pageVisits(tree: PageNode[], log: VisitLog, window: VisitWindow, today: Day): PageVisits[] {
  const from = window === "all" ? "" : daysBefore(today, Number(window) - 1);
  return visitablePages(tree).map((node) => {
    const days = log.pages[node.id!] ?? [];
    return {
      slug: node.slug,
      title: node.title,
      days: days.filter((day) => day >= from && day <= today).length,
      last: days.length ? days[days.length - 1] : null,
    };
  });
}

const byTitle = (a: PageVisits, b: PageVisits) => a.title.localeCompare(b.title);

/**
 * The pages visited on the most days, most first; a tie goes to the one
 * visited last. Only pages visited within the window.
 */
export function mostVisited(pages: PageVisits[], limit: number): PageVisits[] {
  return pages
    .filter((page) => page.days > 0)
    .sort((a, b) => b.days - a.days || (b.last ?? "").localeCompare(a.last ?? "") || byTitle(a, b))
    .slice(0, limit);
}

/**
 * The pages visited on the fewest days, fewest first; a tie goes to the one
 * left alone longest, so pages never visited lead. `exclude` keeps a small
 * space's pages from showing in both lists.
 */
export function leastVisited(pages: PageVisits[], limit: number, exclude: ReadonlySet<string> = new Set()): PageVisits[] {
  return pages
    .filter((page) => !exclude.has(page.slug))
    .sort((a, b) => a.days - b.days || (a.last ?? "").localeCompare(b.last ?? "") || byTitle(a, b))
    .slice(0, limit);
}
