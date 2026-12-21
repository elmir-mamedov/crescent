import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { silentLog, type Log } from "./log.js";

/**
 * Anonymous usage statistics, sent only once the person has agreed to them.
 *
 * crescent asks once, in a card in the bottom-right corner (views/telemetry.ts).
 * Until it is answered, and after a no, nothing is sent and crescent works the
 * same. After a yes, the server sends one small report a day while it runs.
 * The person can change the answer at any time in Help.
 *
 * The report carries no ID. The collector counts computers from flags
 * instead: each computer marks its first report of a week and of a month, and
 * the collector counts those marks. It keeps daily totals only, with no
 * address and no time of day, so no report can be told apart from another.
 *
 * A report also says how crescent was used on each day of the week before it:
 * how many pages were opened, how many written by each writer, how many chat
 * turns failed and how many MCP tool calls were refused, in ranges. Those days
 * are kept on this computer until a report carries them, by the server and by
 * every MCP server alike (makePageCounter, makeFailureCounter), since an AI
 * app can write pages while the window is closed.
 *
 * What a report may carry is limited by what the card and the dialog promise:
 * versions, the system, and counts of how crescent is used. Never what a page
 * says, the name of a page, space, file or label, a search, or anything that
 * tells this computer or its person apart. Every field has a plain meaning in
 * MEANINGS, which the dialog shows beside the report as it is sent, so a new
 * count comes into the report together with its meaning there.
 */

/** Where reports go when KB25_TELEMETRY_URL doesn't say otherwise. */
export const DEFAULT_TELEMETRY_URL = "https://telemetry.elmir-together.workers.dev/ping";

/** This app's id at the collector, which counts other apps too. */
export const TELEMETRY_APP = "kb25";

const CHECK_EVERY_MS = 60 * 60 * 1000;
const FIRST_CHECK_MS = 10 * 1000;
const SEND_TIMEOUT_MS = 5000;

/** The person's answer to the card; null until they give one. */
export type TelemetryChoice = "yes" | "no";

/**
 * Who saved a page's text: the person in the editor, the chat drawer, or
 * another AI app through the MCP server (Claude Code, the Claude app, Codex).
 */
export type PageWriter = "editor" | "chat" | "mcp";

/** What a day counts of pages: the pages opened, and the pages each writer wrote. */
export type PageEvent = "opened" | PageWriter;
const PAGE_EVENTS: readonly PageEvent[] = ["opened", "editor", "chat", "mcp"];

/**
 * What a day counts going wrong: chat turns that failed, and MCP tool calls
 * that were refused or failed, whichever app made them. Each one counts, as
 * kb25.log says why (chat.ts, mcp.ts).
 */
export type Failure = "chatFailed" | "mcpRefused";
const FAILURES: readonly Failure[] = ["chatFailed", "mcpRefused"];

/** Everything a day counts. */
type DayCount = PageEvent | Failure;
const DAY_COUNTS: readonly DayCount[] = [...PAGE_EVENTS, ...FAILURES];

/** The ranges a day's counts are sent in, never the counts themselves. The collector refuses any other value. */
export const PAGE_RANGES = ["0", "1", "2-4", "5-9", "10-29", "30+"] as const;
export type PageRange = (typeof PAGE_RANGES)[number];

/**
 * One UTC day crescent was used on: its date, the distinct pages opened and
 * written by each writer, and the chat turns that failed and MCP tool calls
 * refused, in ranges. A page opened ten times that day counts once, and so
 * does a page the chat saved three times; each failure counts.
 */
export type PageDay = { date: string } & Record<DayCount, PageRange>;

/** How many days before a report it carries: the collector refuses an older date. */
const DAYS_REPORTED = 7;
const DAY_MS = 86_400_000;

/** One day's report, exactly as sent. */
export interface TelemetryReport {
  app: string;
  version: string;
  os: "mac" | "windows" | "linux" | "other";
  firstThisWeek: boolean;
  firstThisMonth: boolean;
  /** The month statistics were turned on here, `2026-12`. */
  since: string;
  /** Each day of the week before this report that crescent was used, oldest first. */
  days: PageDay[];
}

/** What each field means, shown beside it in the dialog. A new field needs one here. */
export const MEANINGS: Readonly<Record<keyof TelemetryReport, string>> = {
  app: "Which app this is. The same server counts other apps by the same developer.",
  version: "The version of crescent you have.",
  os: "Your system: mac, windows or linux.",
  firstThisWeek:
    "Whether this is the first report from this computer this week. Counting these gives how many computers use crescent in a week, without telling them apart.",
  firstThisMonth: "The same, for this month.",
  since: "The month you turned statistics on, to see whether people keep using crescent.",
  days:
    "Each day in the week before this report that you used crescent, by its date in UTC: how many pages you opened, and how many were written in the editor, by the chat, and by other AI apps such as Claude Code; then how many chat replies failed, and how many requests from AI apps crescent turned down or couldn't carry out. Each is a range, such as 2-4, never the number itself, and no page is named.",
};

/** What GET /_telemetry answers: the person's answer and the report as it would go now. */
export interface TelemetryStatus {
  choice: TelemetryChoice | null;
  report: TelemetryReport;
  fields: { name: keyof TelemetryReport; value: TelemetryReport[keyof TelemetryReport]; meaning: string }[];
}

/** What telemetry.json holds. */
interface Stored {
  choice: TelemetryChoice | null;
  since?: string;
  /** The UTC day, ISO week and month of the last report that arrived. */
  lastDay?: string;
  lastWeek?: string;
  lastMonth?: string;
}

export interface TelemetryOptions {
  /** telemetry.json: the answer, and when the last report went. The days not yet reported are kept beside it. */
  file: string;
  /** Where reports go, or null to never send (a checkout, unless KB25_TELEMETRY_URL is set). */
  url: string | null;
  version: string;
  platform?: NodeJS.Platform;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: Log;
}

export interface Telemetry {
  status(): TelemetryStatus;
  /** Record the person's answer. A no forgets everything but the answer itself. */
  choose(choice: TelemetryChoice): TelemetryStatus;
  /** Send today's report if one is due; resolves to whether one went. */
  sendIfDue(): Promise<boolean>;
  /** Check now and then while the server runs, without keeping the process alive for it. */
  start(): void;
}

export function makeTelemetry(options: TelemetryOptions): Telemetry {
  const { file, url, version } = options;
  const platform = options.platform ?? process.platform;
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const log = options.log ?? silentLog;
  let sending: Promise<boolean> | null = null;
  let failedOn: string | null = null;

  const read = () => readStored(file);

  function write(stored: Stored): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(stored, null, 2)}\n`);
    fs.renameSync(`${file}.tmp`, file);
  }

  function report(stored: Stored, at: Date): TelemetryReport {
    const periods = utcPeriods(at);
    return {
      app: TELEMETRY_APP,
      version,
      os: osName(platform),
      firstThisWeek: stored.lastWeek !== periods.week,
      firstThisMonth: stored.lastMonth !== periods.month,
      since: stored.since ?? periods.month,
      days: pageDays(file, at),
    };
  }

  function status(): TelemetryStatus {
    const stored = read();
    const r = report(stored, now());
    const fields = (Object.keys(MEANINGS) as (keyof TelemetryReport)[]).map((name) => ({
      name,
      value: r[name],
      meaning: MEANINGS[name],
    }));
    return { choice: stored.choice, report: r, fields };
  }

  function choose(choice: TelemetryChoice): TelemetryStatus {
    const stored = read();
    write(choice === "yes" ? { ...stored, choice, since: stored.since ?? utcPeriods(now()).month } : { choice });
    if (choice === "no") forgetDays(file, null);
    if (choice === "yes") void sendIfDue();
    return status();
  }

  async function send(): Promise<boolean> {
    const stored = read();
    if (stored.choice !== "yes" || !url) return false;
    const at = now();
    const periods = utcPeriods(at);
    if (stored.lastDay === periods.day) return false;
    // A day too old for any report to carry goes, sent or not.
    forgetDays(file, weekBefore(at)[0]);
    const body = report(stored, at);
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`the collector answered ${response.status}`);
    } catch (err) {
      // Tried again within the hour; said once a day, so an offline day is one line.
      if (failedOn !== periods.day) log.warn(`the daily usage report didn't go: ${err instanceof Error ? err.message : String(err)}`);
      failedOn = periods.day;
      return false;
    }
    // A no that came while the report was on its way wins.
    const latest = read();
    if (latest.choice !== "yes") return true;
    write({ ...latest, lastDay: periods.day, lastWeek: periods.week, lastMonth: periods.month });
    // Every finished day has now been reported, or was too old to be.
    forgetDays(file, periods.day);
    return true;
  }

  function sendIfDue(): Promise<boolean> {
    sending ??= send().finally(() => {
      sending = null;
    });
    return sending;
  }

  function start(): void {
    setTimeout(() => void sendIfDue(), FIRST_CHECK_MS).unref();
    setInterval(() => void sendIfDue(), CHECK_EVERY_MS).unref();
  }

  return { status, choose, sendIfDue, start };
}

/**
 * Where this copy keeps its answer, and where it sends reports. The server and
 * the MCP server both ask, so that both count into the same days. An installed
 * copy keeps the answer beside its other state; a checkout keeps it in its own
 * KB, so that dev:reset asks again, and never sends unless KB25_TELEMETRY_URL
 * names somewhere to.
 */
export function telemetryLocation(
  install: { home: string } | null,
  kbDir: string,
  env: NodeJS.ProcessEnv = process.env
): { file: string; url: string | null } {
  return {
    file: install ? path.join(install.home, "telemetry.json") : path.join(kbDir, ".kb25", "telemetry.json"),
    url: env.KB25_TELEMETRY_URL || (install ? DEFAULT_TELEMETRY_URL : null),
  };
}

export interface PageCounter {
  /** Count a page opened or written today; nothing unless the person said yes and there is somewhere to send. */
  count(event: PageEvent, slug: string): void;
}

export interface FailureCounter {
  /** Count a failure today, as PageCounter counts a page. */
  count(failure: Failure): void;
}

type CounterOptions = { file: string; url: string | null; now?: () => Date };

/**
 * Counts pages into today's file, one line per page opened or written: the
 * event and a hash of the page's slug, so the file names no page and a page
 * counts once a day however often it comes back. Many processes append at once
 * (the server, every Claude Code session's MCP server, each chat turn's); a
 * line is one small append, and nobody rewrites a file, so none is lost.
 */
export function makePageCounter(options: CounterOptions): PageCounter {
  const append = dayAppender(options);
  return { count: (event, slug) => append(`${event} ${pageHash(slug)}`) };
}

/** Counts failures into the same file, a line of the failure alone each, every one of which counts. */
export function makeFailureCounter(options: CounterOptions): FailureCounter {
  const append = dayAppender(options);
  return { count: (failure) => append(failure) };
}

/** Appends a line to today's file, once the person has said yes and there is somewhere to send. */
function dayAppender({ file, url, now = () => new Date() }: CounterOptions): (line: string) => void {
  return (line) => {
    if (!url || readStored(file).choice !== "yes") return;
    try {
      const dir = daysDir(file);
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, `${utcPeriods(now()).day}.log`), `${line}\n`);
    } catch {
      // Statistics never get in crescent's way: what can't be counted isn't.
    }
  };
}

function readStored(file: string): Stored {
  try {
    const stored: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (stored && typeof stored === "object") {
      const s = stored as Record<string, unknown>;
      const text = (key: string) => (typeof s[key] === "string" ? (s[key] as string) : undefined);
      const choice = s.choice === "yes" || s.choice === "no" ? s.choice : null;
      return { choice, since: text("since"), lastDay: text("lastDay"), lastWeek: text("lastWeek"), lastMonth: text("lastMonth") };
    }
  } catch {
    // Missing or unreadable: not answered yet.
  }
  return { choice: null };
}

/** The days not yet reported, one `<UTC day>.log` each. */
function daysDir(file: string): string {
  return path.join(path.dirname(file), "telemetry-days");
}

function pageHash(slug: string): string {
  return createHash("sha256").update(slug).digest("hex").slice(0, 16);
}

/** The UTC days of the week before `at`, oldest first. */
function weekBefore(at: Date): string[] {
  return Array.from({ length: DAYS_REPORTED }, (_, i) => utcPeriods(new Date(at.getTime() - (DAYS_REPORTED - i) * DAY_MS)).day);
}

/** The days of the week before `at` that crescent was used on, each counted into ranges. */
function pageDays(file: string, at: Date): PageDay[] {
  const days: PageDay[] = [];
  for (const date of weekBefore(at)) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(daysDir(file), `${date}.log`), "utf8");
    } catch {
      continue;
    }
    const pages = new Map(PAGE_EVENTS.map((event) => [event, new Set<string>()]));
    const failures = new Map(FAILURES.map((failure) => [failure, 0]));
    for (const line of text.split("\n")) {
      const [event, hash] = line.split(" ");
      if (hash) pages.get(event as PageEvent)?.add(hash);
      else if (failures.has(event as Failure)) failures.set(event as Failure, failures.get(event as Failure)! + 1);
    }
    const count = (what: DayCount) => pageRange(pages.get(what as PageEvent)?.size ?? failures.get(what as Failure) ?? 0);
    const day = { date, ...Object.fromEntries(DAY_COUNTS.map((what) => [what, count(what)])) } as PageDay;
    if (DAY_COUNTS.some((what) => day[what] !== "0")) days.push(day);
  }
  return days;
}

/**
 * Forget every day before `before`, or every day there is when it's null.
 * Today's and any later one stay, for a report to come. A file another process
 * holds open at that moment, which Windows won't delete, goes next time.
 */
function forgetDays(file: string, before: string | null): void {
  const dir = daysDir(file);
  try {
    if (before === null) return fs.rmSync(dir, { recursive: true, force: true });
    for (const name of fs.readdirSync(dir)) {
      const date = /^(\d{4}-\d{2}-\d{2})\.log$/.exec(name)?.[1];
      if (date && date < before) fs.rmSync(path.join(dir, name), { force: true });
    }
  } catch {
    // No days kept yet, or one held open: nothing to do until next time.
  }
}

export function pageRange(count: number): PageRange {
  if (count <= 0) return "0";
  if (count === 1) return "1";
  if (count < 5) return "2-4";
  if (count < 10) return "5-9";
  if (count < 30) return "10-29";
  return "30+";
}

function osName(platform: NodeJS.Platform): TelemetryReport["os"] {
  if (platform === "darwin") return "mac";
  if (platform === "win32") return "windows";
  if (platform === "linux") return "linux";
  return "other";
}

/** The UTC day (`2026-12-02`), ISO week (`2026-W49`) and month (`2026-12`) of `at`, the collector's periods. */
export function utcPeriods(at: Date): { day: string; week: string; month: string } {
  const day = at.toISOString().slice(0, 10);
  // The ISO week belongs to the year of its Thursday.
  const thursday = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.floor((thursday.getTime() - yearStart) / 86_400_000 / 7) + 1;
  return { day, week: `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`, month: day.slice(0, 7) };
}
