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
 * What a report may carry is limited by what the card and the dialog promise:
 * versions, the system, and counts of how crescent is used. Never what a page
 * says, the name of a page, space, file or label, a search, or anything that
 * tells this computer or its person apart. Every field has a plain meaning in
 * MEANINGS, which the dialog shows beside the report as it is sent.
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

/** One day's report, exactly as sent. */
export interface TelemetryReport {
  app: string;
  version: string;
  os: "mac" | "windows" | "linux" | "other";
  firstThisWeek: boolean;
  firstThisMonth: boolean;
  /** The month statistics were turned on here, `2026-12`. */
  since: string;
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
  /** telemetry.json: the answer, and when the last report went. */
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

  function read(): Stored {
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
    if (choice === "yes") void sendIfDue();
    return status();
  }

  async function send(): Promise<boolean> {
    const stored = read();
    if (stored.choice !== "yes" || !url) return false;
    const at = now();
    const periods = utcPeriods(at);
    if (stored.lastDay === periods.day) return false;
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
