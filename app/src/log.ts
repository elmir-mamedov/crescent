/**
 * crescent's log lines, one per event:
 *
 *   2026-12-02T10:14:03.123Z INFO server 0.25.0 running at http://localhost:25250 …
 *
 * The time in UTC, the level, the part of crescent that wrote it and its
 * version come first, so that what a feedback report carries of kb25.log
 * (log-digest.ts: a summary counted from these fields, the earlier warnings
 * and errors, and the last lines, each cut at 300 characters) dates every
 * line and says which release wrote it. The launcher and the installer write
 * the same shape (logLine in installer/common.mjs). A message that starts
 * the same way each time it is written, as the summary's counts read them
 * ("running at", "stopping", "crashed", "updating to"), keeps that start.
 *
 * A person attaches those lines to a report, so a line never carries page
 * text, a chat prompt or reply, a search, or a URL, whose path names pages.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export type LogLevel = "info" | "warn" | "error";

/** One part of crescent's log: `server`, `update`, `kb`, `sync`, … */
export interface Log {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Where finished lines go. */
export type LogSink = (level: LogLevel, line: string) => void;

/**
 * stdout for info, stderr for the rest. A server a window started has both
 * going to kb25.log (installer/launcher.mjs); a dev server, to its terminal.
 */
export const toStdio: LogSink = (level, line) => {
  (level === "info" ? process.stdout : process.stderr).write(`${line}\n`);
};

/** stderr alone, for the MCP server, whose stdout is the protocol. */
export const toStderr: LogSink = (_level, line) => {
  process.stderr.write(`${line}\n`);
};

/**
 * Appended to `file`, for a process whose output reaches no log of crescent's:
 * the MCP server, which Claude Code, the Claude app or the chat runs. Appending
 * only, so a line lands whole beside the server's; one that can't be written
 * is dropped rather than thrown.
 */
export function toFile(file: string): LogSink {
  return (_level, line) => {
    try {
      fs.appendFileSync(file, `${line}\n`);
    } catch {}
  };
}

export function formatLine(level: LogLevel, part: string, version: string, message: string, now = new Date()): string {
  return `${now.toISOString()} ${level.toUpperCase()} ${part} ${version} ${message}`;
}

/** The logs of each part of crescent at `version`, all written to `sink`. */
export function makeLogs(version: string, sink: LogSink): (part: string) => Log {
  return (part) => ({
    info: (message) => sink("info", formatLine("info", part, version, message)),
    warn: (message) => sink("warn", formatLine("warn", part, version, message)),
    error: (message) => sink("error", formatLine("error", part, version, message)),
  });
}

/** For a module made without a log, in tests. */
export const silentLog: Log = { info() {}, warn() {}, error() {} };

/**
 * The first line of `text`, cut to `max` characters. An error from git or
 * js-yaml goes on, on the lines after, to quote what it failed on.
 */
export function firstLine(text: string, max = 200): string {
  const line = text.trim().split(/\r?\n/, 1)[0] ?? "";
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

/**
 * An error's message and the first frames of its stack, for a crash: enough
 * to find it, and few enough to leave the rest of the log in the tail. Frames
 * name files by URL, which a report's log tail wouldn't shorten to ~ on
 * Windows (file:///C:/Users/…), so they name them by path instead.
 */
export function stackHead(err: unknown, frames = 3): string {
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  return lines
    .slice(0, 1 + frames)
    .map((line) =>
      line.replace(/file:\/\/[^\s)]+/g, (url) => {
        try {
          return fileURLToPath(url);
        } catch {
          return url;
        }
      })
    )
    .join("\n");
}
