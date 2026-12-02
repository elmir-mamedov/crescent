import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { silentLog, type Log } from "./log.js";
import { UPDATE_MESSAGES } from "./update-messages.js";

/**
 * In-app updates for an installed copy. The check reads the VERSION file every
 * GitHub Release publishes; the update itself re-runs that release's own
 * installer unattended (KB25_UPDATE=1), so there is one update path, the one
 * release CI installs for real, and its fixes ship with the release that
 * needs them.
 */

export const DEFAULT_RELEASES_URL = "https://github.com/elmir-mamedov/crescent/releases";

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const RETRY_FAILED_CHECK_MS = 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 5000;
/** How old a check a fresh status, as opening KB25 asks for, still takes. */
const FRESH_CHECK_MS = 60 * 1000;

/** An installed copy of KB25: the one-line installer's layout around this server. */
export interface Install {
  version: string;
  /** KB25_HOME, which holds node/, app/ and .env. */
  home: string;
  node: string;
  launcher: string;
  /** Where the update's installer output goes, for the page to point at. */
  logFile: string;
  /** The running server's pid, which updates and removal stop it by. */
  pidFile: string;
  /**
   * Where setup.mjs records an update, `{"from":"0.20.0","to":"0.21.0"}`, for
   * the new version's pages to say what it brought; deleted once the person
   * closes the card that says so.
   */
  updatedFile: string;
}

/**
 * The install this server runs from, or null when it runs from a checkout.
 * The installer lays out KB25_HOME/{node/, app/{server/, installer/, VERSION}}
 * (installer/common.mjs); a checkout running src/ through tsx has no
 * app/VERSION and no private Node, so it never offers to update itself.
 */
export function findInstall(
  serverDir: string,
  platform: NodeJS.Platform = process.platform
): Install | null {
  const app = path.resolve(serverDir, "..");
  const home = path.dirname(app);
  const node =
    platform === "win32" ? path.join(home, "node", "node.exe") : path.join(home, "node", "bin", "node");
  const launcher = path.join(app, "installer", "launcher.mjs");
  let version: string;
  try {
    version = fs.readFileSync(path.join(app, "VERSION"), "utf8").trim();
  } catch {
    return null;
  }
  if (!version || !fs.existsSync(node) || !fs.existsSync(launcher)) return null;
  return {
    version,
    home,
    node,
    launcher,
    logFile: path.join(home, "update.log"),
    pidFile: path.join(home, "server.pid"),
    // installer/common.mjs names it too, for setup.mjs to write.
    updatedFile: path.join(home, "updated.json"),
  };
}

const VERSION = /^\d+\.\d+\.\d+$/;
const isVersion = (value: unknown): value is string => typeof value === "string" && VERSION.test(value);

/** Order two x.y.z versions numerically: negative, zero or positive. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v.trim().replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

export type UpdateState = "idle" | "updating" | "failed";

/** What GET /_update answers, and what the page's update card reads. */
export interface UpdateStatus {
  current: string;
  latest: string | null;
  available: boolean;
  notesUrl: string;
  state: UpdateState;
  logFile: string;
  /**
   * This server's own id. A page following an update sees it change when the
   * server restarts; a new one still on the old version means the update
   * failed after stopping this server.
   */
  instance: string;
  /** The update this install just had, until the person closes the card that says so. */
  updated: JustUpdated | null;
}

/** What the card a page shows after an update says. */
export interface JustUpdated {
  from: string;
  to: string;
  /** The release notes of `to`. */
  notesUrl: string;
  /** The developers' messages (update-messages.ts) for each version after `from` up to `to`, oldest first. */
  messages: { version: string; text: string }[];
}

export type StartResult = { ok: true } | { ok: false; reason: string };

type Spawner = (
  command: string,
  args: string[],
  options: SpawnOptions
) => Pick<ChildProcess, "on" | "unref">;

export interface UpdaterOptions {
  install: Install;
  releasesUrl: string;
  platform?: NodeJS.Platform;
  fetch?: typeof fetch;
  now?: () => number;
  spawn?: Spawner;
  /** The developers' messages by version; UPDATE_MESSAGES when absent. */
  messages?: Readonly<Record<string, string>>;
  /**
   * Where an update says it started, and why it failed while this server still
   * runs. The installer says where it landed (logLine in installer/common.mjs).
   */
  log?: Log;
}

export interface Updater {
  /** `fresh` checks again unless a check started within the last minute, for opening KB25. */
  status(options?: { fresh?: boolean }): Promise<UpdateStatus>;
  start(): Promise<StartResult>;
  /** The person closed the card saying what the update brought: forget the update. */
  seen(): Promise<void>;
}

export function makeUpdater(options: UpdaterOptions): Updater {
  const { install, releasesUrl } = options;
  const platform = options.platform ?? process.platform;
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const spawn: Spawner = options.spawn ?? ((command, args, opts) => nodeSpawn(command, args, opts));
  const messages = options.messages ?? UPDATE_MESSAGES;
  const log = options.log ?? silentLog;

  const instance = randomUUID();
  let latest: string | null = null;
  let nextCheckAt = 0;
  let checkedAt = -Infinity;
  let checking: Promise<void> | null = null;
  let state: UpdateState = "idle";

  /** Refresh `latest`. A failed check keeps what was known and retries sooner. */
  async function check(): Promise<void> {
    checkedAt = now();
    try {
      const response = await fetchImpl(`${releasesUrl}/latest/download/VERSION`, {
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
      const text = response.ok ? (await response.text()).trim() : "";
      if (!isVersion(text)) throw new Error(`no version in the release (${response.status})`);
      latest = text;
      nextCheckAt = now() + CHECK_EVERY_MS;
    } catch {
      nextCheckAt = now() + RETRY_FAILED_CHECK_MS;
    }
  }

  async function status({ fresh = false } = {}): Promise<UpdateStatus> {
    if (now() >= nextCheckAt || (fresh && now() - checkedAt >= FRESH_CHECK_MS)) {
      checking ??= check().finally(() => {
        checking = null;
      });
      await checking;
    }
    return {
      current: install.version,
      latest,
      available: latest !== null && compareVersions(latest, install.version) > 0,
      notesUrl: latest ? `${releasesUrl}/tag/v${latest}` : `${releasesUrl}/latest`,
      state,
      logFile: install.logFile,
      instance,
      updated: await justUpdated(),
    };
  }

  /**
   * The update setup.mjs recorded, read afresh each time so a card closed on
   * one page stays closed on the next. A record of an update to some other
   * version is none of this one's.
   */
  async function justUpdated(): Promise<JustUpdated | null> {
    let record: { from?: unknown; to?: unknown };
    try {
      record = JSON.parse(await fs.promises.readFile(install.updatedFile, "utf8")) ?? {};
    } catch {
      return null;
    }
    const { from, to } = record;
    if (!isVersion(from) || to !== install.version || compareVersions(from, to) >= 0) return null;
    return {
      from,
      to,
      notesUrl: `${releasesUrl}/tag/v${to}`,
      messages: Object.entries(messages)
        .filter(([version]) => isVersion(version) && compareVersions(version, from) > 0 && compareVersions(version, to) <= 0)
        .sort(([a], [b]) => compareVersions(a, b))
        .map(([version, text]) => ({ version, text })),
    };
  }

  async function seen(): Promise<void> {
    await fs.promises.rm(install.updatedFile, { force: true });
  }

  async function start(): Promise<StartResult> {
    if (state === "updating") return { ok: false, reason: "An update is already running." };
    if (!(await status()).available) return { ok: false, reason: "crescent is already up to date." };

    const [command, args] = updateCommand(platform, `${releasesUrl}/latest/download`, install);
    const to = latest;
    log.info(`updating to ${to}`);
    const output = fs.openSync(install.logFile, "w");
    let child: Pick<ChildProcess, "on" | "unref">;
    try {
      // Detached, so it outlives this server, which the installer stops before
      // swapping the app in and the launcher then starts again on the new one.
      child = spawn(command, args, {
        cwd: install.home,
        detached: true,
        stdio: ["ignore", output, output],
        windowsHide: true,
        // KB25_HOME pins the update to this install, wherever it was put.
        env: { ...process.env, KB25_UPDATE: "1", KB25_HOME: install.home },
      });
    } finally {
      fs.closeSync(output);
    }
    state = "updating";
    // Only heard while this server still runs, i.e. the installer quit before
    // it got as far as stopping the server: the update did not happen.
    child.on("exit", (code, signal) => {
      state = code === 0 ? "idle" : "failed";
      if (code === 0) return;
      const how = signal ? `was ended by ${signal}` : `exited with code ${code}`;
      log.error(`the update to ${to} failed: the installer ${how} (its output is in update.log)`);
    });
    // No installer ran, so update.log, which the page points to, says why too.
    child.on("error", (err) => {
      state = "failed";
      const why = `could not run the installer: ${err.message}`;
      log.error(`the update to ${to} failed: ${why}`);
      try {
        fs.appendFileSync(install.logFile, `crescent ${why}\n`);
      } catch {}
    });
    child.unref();
    return { ok: true };
  }

  return { status, start, seen };
}

/**
 * The installer one-liner for this platform, run unattended. A successful run
 * starts the server itself (setup.mjs); a failed one may have stopped it first,
 * so the launcher then brings it back on whichever app is in place. Only on
 * failure: a second launch racing the first would start a second server. Exits
 * with the installer's code. On Windows, an installer that couldn't be
 * downloaded, or stopped with an error, says why in update.log.
 */
export function updateCommand(
  platform: NodeJS.Platform,
  downloadUrl: string,
  install: Pick<Install, "node" | "launcher">
): [string, string[]] {
  if (platform === "win32") {
    const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
    const script = [
      `try { irm ${quote(`${downloadUrl}/install.ps1`)} | iex; $code = $LASTEXITCODE }`,
      'catch { Write-Output "crescent could not download or run the installer: $_"; $code = 1 }',
      `if ($code) { & ${quote(install.node)} ${quote(install.launcher)} }`,
      "exit $code",
    ].join("\n");
    const powershell = path.win32.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe"
    );
    return [
      powershell,
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
    ];
  }
  return [
    "/bin/bash",
    [
      "-c",
      'set -o pipefail; curl -fsSL "$1" | bash; code=$?; [ $code -eq 0 ] || "$2" "$3"; exit $code',
      "kb25-update",
      `${downloadUrl}/install.sh`,
      install.node,
      install.launcher,
    ],
  ];
}
