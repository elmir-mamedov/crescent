import fs from "node:fs";
import os from "node:os";
import { LIMITS } from "@elmir-mamedov/feedback";

/**
 * What a feedback report carries of crescent's logs, when "Diagnostic logs" is
 * ticked: built from the whole of kb25.log, not only its end, so that a report
 * says what happened over weeks as well as just before it was sent.
 *
 *   == kb25.log: summary ==       counts over the whole log
 *   == kb25.log: earlier warnings and errors ==
 *                                 the past 30 days' from before the last lines,
 *                                 a repeated one once, with how many times
 *   == kb25.log: last lines ==    as many of the newest lines as fit
 *   == update.log ==              the end of the last update's installer output
 *
 * The last lines always reach back to the latest server start when they can,
 * since that session is nearly always where the reported problem is; the
 * earlier warnings and errors take at most a third of the room, and only what
 * the latest session leaves.
 *
 * kb25.log is read with kb25.old.log, what it held before it was last rotated
 * (installer/common.mjs), and of each only its last READ_BYTES. The digest
 * takes at most LOG_SHARE of what a report may carry of logs (LIMITS.logs),
 * so the dialog never cuts it; the home folder is shown as ~.
 *
 * Lines are read in the shape log.ts writes (`<UTC time> <LEVEL> <part>
 * <version> <message>`). KB25.exe's lines have a time and no more, and lines
 * written before 0.25.0, or by Node itself, have neither: they still show in
 * the last lines, and the summary counts them.
 */

/** The share of LIMITS.logs the digest fills at most. */
export const LOG_SHARE = 0.8;

/** How far back the earlier warnings and errors reach. */
export const RECENT_DAYS = 30;

/** How much of each log is read: what kb25.log may hold before it is rotated (LOG_ROTATE_BYTES). */
const READ_BYTES = 1024 * 1024;

/** A longer line is cut here: an error's or a stack frame's can run on. */
const LINE_CHARS = 300;

/** update.log's last lines, and at most this many characters of them. */
const UPDATE_LINES = 40;
const UPDATE_CHARS = 3000;

/** The versions the summary names, the newest. */
const VERSIONS_SHOWN = 6;

const SUMMARY = "== kb25.log: summary ==";
const EARLIER = `== kb25.log: earlier warnings and errors, past ${RECENT_DAYS} days ==`;
const LAST = "== kb25.log: last lines ==";
const UPDATE = "== update.log ==";

export interface LogFiles {
  /** kb25.log. */
  log: string;
  /** kb25.old.log, what kb25.log held before it was last rotated. */
  oldLog: string;
  /** update.log, the last update's installer output. */
  updateLog: string;
}

export interface DigestOptions {
  /** The home folder, shown as ~. */
  home?: string;
  now?: Date;
  /** The most the digest may hold, in characters. */
  limit?: number;
}

type Level = "info" | "warn" | "error";

/** One line of the log, with the stack frames under it. */
interface Entry {
  index: number;
  /** When it was written, in ms, or null for a line with no time. */
  time: number | null;
  stamp: string | null;
  level: Level | null;
  part: string | null;
  version: string | null;
  message: string;
  /** As the digest shows it: home folder as ~, each line cut. */
  text: string;
  /** The same for entries that say the same thing at different times. */
  key: string;
}

/** Entries saying the same thing, shown once. */
interface Group {
  first: Entry;
  last: Entry;
  count: number;
}

const TIMED = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) (.*)$/;
const SHAPED = /^(INFO|WARN|ERROR) (\S+) (\S+) (.*)$/;
/** KB25.exe's lines (Program.Log), written only when something went wrong. */
const WINDOW = /^KB25 window: /;
const VERSION = /^\d+\.\d+\.\d+$/;

export function logDigest(files: LogFiles, options: DigestOptions = {}): string | null {
  const home = options.home ?? os.homedir();
  const now = (options.now ?? new Date()).getTime();
  const limit = options.limit ?? Math.floor(LIMITS.logs * LOG_SHARE);
  const shown = (line: string) => cut(home ? line.split(home).join("~") : line);

  const old = lines(readTail(files.oldLog, READ_BYTES));
  const entries = parse([...old, ...lines(readTail(files.log, READ_BYTES))], shown);
  const update = lines(readTail(files.updateLog, READ_BYTES)).slice(-UPDATE_LINES).map(shown);
  while (update.length && cost(update) > UPDATE_CHARS) update.shift();

  const summary = entries.length ? [SUMMARY, ...summarize(entries, old.length > 0)].join("\n") : null;
  const updateSection = update.length ? [UPDATE, ...update].join("\n") : null;
  const fixed = [summary, updateSection].filter((s): s is string => s !== null);
  if (!entries.length) return fixed.length ? fixed.join("\n\n") : null;

  // What the last lines and the earlier warnings and errors share: the room
  // left, less each section's header and the blank line before it.
  const room = limit - fixed.reduce((n, s) => n + s.length + 2, 0) - (LAST.length + 2);
  const earlierOverhead = EARLIER.length + 2;
  const runs = foldRuns(entries);
  const sessionStart = lastIndex(runs, (g) => isStart(g.last));
  const sessionCost = sessionStart < 0 ? 0 : groupsCost(runs.slice(sessionStart));
  const earlierRoom = Math.max(0, Math.min(Math.floor(room / 3), room - sessionCost - earlierOverhead));

  const firstShown = (from: number) => runs[from]?.first.index ?? entries.length;
  let lastFrom = fromEnd(runs, earlierRoom ? room - earlierRoom - earlierOverhead : room);
  const reserved = earlierProblems(entries, firstShown(lastFrom), now, earlierRoom);
  const earlierCost = reserved.length ? groupsCost(reserved) + earlierOverhead : 0;
  // Whatever the earlier ones left goes to the last lines, which then reach
  // further back: the earlier ones are those from before them, in what
  // they had.
  lastFrom = fromEnd(runs, room - earlierCost);
  const earlier = earlierProblems(entries, firstShown(lastFrom), now, earlierCost - earlierOverhead);

  const sections = [summary];
  if (earlier.length) sections.push([EARLIER, ...earlier.map(render)].join("\n"));
  if (lastFrom < runs.length) sections.push([LAST, ...runs.slice(lastFrom).map(render)].join("\n"));
  sections.push(updateSection);
  return sections.filter((s): s is string => s !== null).join("\n\n");
}

/** The counts that say what happened over the whole log. */
function summarize(entries: Entry[], withOld: boolean): string[] {
  const out: string[] = [];
  const timed = entries.filter((e) => e.stamp !== null);
  if (timed.length) {
    const from = timed[0].stamp!.slice(0, 10);
    const to = timed[timed.length - 1].stamp!.slice(0, 10);
    out.push(`Covers ${from} to ${to}: ${timed.length} lines${withOld ? ", in kb25.old.log and kb25.log" : ""}.`);
  }

  const versions = new Map<string, string>();
  for (const e of timed) if (e.version && VERSION.test(e.version) && !versions.has(e.version)) versions.set(e.version, e.stamp!.slice(0, 10));
  if (versions.size) {
    out.push(`Versions: ${[...versions].slice(-VERSIONS_SHOWN).map(([v, day]) => `${v} from ${day}`).join(", ")}`);
  }

  const server = timed.filter((e) => e.part === "server");
  const starts = server.filter(isStart).length;
  if (starts) {
    const stops = server.filter((e) => e.message.startsWith("stopping")).length;
    const crashes = server.filter(isCrash).length;
    // A start followed by another start, with neither a stop nor a crash
    // between, ended unseen: killed, or the computer went off.
    let unseen = 0;
    const lifecycle = server.filter((e) => isStart(e) || isCrash(e) || e.message.startsWith("stopping"));
    lifecycle.forEach((e, i) => {
      if (isStart(e) && lifecycle[i + 1] && isStart(lifecycle[i + 1])) unseen++;
    });
    out.push(
      `Server: ${plural(starts, "start")}, ${plural(stops, "stop")}, ${plural(crashes, "crash", "crashes")}; ${unseen} ended with no stop or crash logged`
    );
  }

  const update = timed.filter((e) => e.part === "update");
  const updates = [
    count(update.filter((e) => e.message.startsWith("updating to ")).length, "started in crescent"),
    count(update.filter((e) => e.message.startsWith("updated from ")).length, "finished"),
    count(update.filter((e) => e.level === "error").length, "failed"),
    count(update.filter((e) => e.message === "installed").length, "fresh install", "fresh installs"),
  ].filter(Boolean);
  if (updates.length) out.push(`Updates: ${updates.join(", ")}`);

  for (const [level, label] of [["error", "Errors"], ["warn", "Warnings"]] as const) {
    const byPart = new Map<string, number>();
    for (const e of timed) if (e.level === level) byPart.set(e.part ?? "other", (byPart.get(e.part ?? "other") ?? 0) + 1);
    if (byPart.size) {
      out.push(`${label}: ${[...byPart].sort((a, b) => b[1] - a[1]).map(([part, n]) => `${part} ${n}`).join(", ")}`);
    }
  }

  const untimed = entries.length - timed.length;
  if (untimed) out.push(`Lines with no time: ${untimed} (written before 0.25.0, or by Node itself)`);
  return out.map(cut);
}

/**
 * The past RECENT_DAYS' warnings and errors from before entry `before`, each
 * said once however often it was, the newest that fit in `room`, oldest first.
 */
function earlierProblems(entries: Entry[], before: number, now: number, room: number): Group[] {
  if (room <= 0) return [];
  const since = now - RECENT_DAYS * 24 * 60 * 60 * 1000;
  const byKey = new Map<string, Group>();
  for (const e of entries.slice(0, before)) {
    if (e.time === null || e.time < since || (e.level !== "warn" && e.level !== "error")) continue;
    const group = byKey.get(e.key);
    if (group) {
      group.last = e;
      group.count++;
    } else byKey.set(e.key, { first: e, last: e, count: 1 });
  }
  const chosen: Group[] = [];
  let used = 0;
  for (const group of [...byKey.values()].sort((a, b) => b.last.index - a.last.index)) {
    const c = groupCost(group);
    if (used + c > room) break;
    chosen.push(group);
    used += c;
  }
  return chosen.sort((a, b) => a.last.index - b.last.index);
}

/** Entries in order, a run of the same one shown once. */
function foldRuns(entries: Entry[]): Group[] {
  const runs: Group[] = [];
  for (const e of entries) {
    const run = runs[runs.length - 1];
    if (run && run.last.key === e.key && e.stamp !== null) {
      run.last = e;
      run.count++;
    } else runs.push({ first: e, last: e, count: 1 });
  }
  return runs;
}

/** The first of the newest `runs` whose text fits in `room`: runs.length when none does. */
function fromEnd(runs: Group[], room: number): number {
  let used = 0;
  let i = runs.length;
  while (i > 0) {
    const c = groupCost(runs[i - 1]);
    if (used + c > room) break;
    used += c;
    i--;
  }
  return i;
}

/** A group as shown: its newest entry, and how many times since when it was said. */
function render(group: Group): string {
  if (group.count === 1) return group.last.text;
  const [line, ...frames] = group.last.text.split("\n");
  const since = group.first.stamp ? ` since ${group.first.stamp.slice(0, 16)}Z` : "";
  return [`${line} (×${group.count}${since})`, ...frames].join("\n");
}

const groupCost = (group: Group) => render(group).length + 1;
const groupsCost = (groups: Group[]) => groups.reduce((n, g) => n + groupCost(g), 0);
const cost = (texts: string[]) => texts.reduce((n, t) => n + t.length + 1, 0);

function parse(raw: string[], shown: (line: string) => string): Entry[] {
  const entries: Entry[] = [];
  for (const line of raw) {
    const previous = entries[entries.length - 1];
    // A stack frame, under the line that logged the crash.
    if (/^\s/.test(line) && previous?.stamp) {
      previous.text += `\n${shown(line)}`;
      previous.key += `\n${line.trim()}`;
      continue;
    }
    const timed = TIMED.exec(line);
    const entry: Entry = {
      index: entries.length,
      time: null,
      stamp: null,
      level: null,
      part: null,
      version: null,
      message: line,
      text: shown(line),
      key: line,
    };
    if (timed) {
      const [, stamp, rest] = timed;
      const time = Date.parse(stamp);
      entry.time = Number.isNaN(time) ? null : time;
      entry.stamp = stamp;
      entry.message = rest;
      entry.key = rest;
      const shaped = SHAPED.exec(rest);
      if (shaped) {
        entry.level = shaped[1].toLowerCase() as Level;
        entry.part = shaped[2];
        entry.version = shaped[3];
        entry.message = shaped[4];
      } else if (WINDOW.test(rest)) {
        entry.level = "warn";
        entry.part = "window";
      }
    }
    entries.push(entry);
  }
  return entries;
}

const isStart = (e: Entry) => e.part === "server" && e.level === "info" && e.message.startsWith("running at ");
const isCrash = (e: Entry) => e.part === "server" && e.level === "error" && e.message.startsWith("crashed");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** `n what`, or nothing when there are none. */
const count = (n: number, one: string, many = one) => (n ? plural(n, one, many) : "");
const cut = (line: string) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line);

function lastIndex<T>(items: T[], matches: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i--) if (matches(items[i])) return i;
  return -1;
}

/** A log's non-empty lines. */
function lines(text: string | null): string[] {
  return text ? text.split(/\r?\n/).filter((line) => line.trim()) : [];
}

/** The last `bytes` of `file`, from the first whole line in them; null when it can't be read. */
function readTail(file: string, bytes: number): string | null {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}
