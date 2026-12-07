// Shared by the installed launcher and the setup wizard. Both run on KB25's
// own private Node, so nothing here may assume anything else is installed.
//
// Installed layout (KB25_HOME):
//   macOS    ~/Library/Application Support/KB25
//   Windows  %LOCALAPPDATA%\KB25
//
//   node/          private Node.js, fetched by install.sh / install.ps1
//   app/           the release (server/, public/, installer/, shell/, …), replaced
//                  on update
//   shell/<ver>/   KB25.exe, KB25's window on Windows, copied out of app/: Windows
//                  locks a running program's files, and an update replaces app/
//                  while the window is open
//   webview/       the Windows window's browser data (cookies, localStorage)
//   .env           settings, kept across updates; server.mjs and mcp.mjs read it
//                  as their ../../.env
//   kb25.log       the log: the server's output, and the lines of the launcher
//                  and the installer (logLine) and of KB25.exe (Program.Log)
//   kb25.old.log   what kb25.log held before it was last rotated (rotateLog)
//   server.pid     the running server, so updates and removal can stop it
//   updated.json   the last update, {"from","to"}, which the new version's pages
//                  announce until the person closes that card (src/update.ts)
//
// On macOS the window is ~/Applications/KB25.app itself (mac-app.mjs).
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const isMac = process.platform === "darwin";
export const isWindows = process.platform === "win32";

/** KB25_HOME: two levels above this file (app/installer/ or app.new/installer/). */
export function kb25Home() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

export function paths(home = kb25Home()) {
  const app = path.join(home, "app");
  return {
    home,
    app,
    node: isWindows ? path.join(home, "node", "node.exe") : path.join(home, "node", "bin", "node"),
    server: path.join(app, "server", "server.mjs"),
    mcp: path.join(app, "server", "mcp.mjs"),
    launcher: path.join(app, "installer", "launcher.mjs"),
    macShell: path.join(app, "shell", "mac", "KB25"),
    windowsShell: path.join(app, "shell", "windows"),
    shells: path.join(home, "shell"),
    envFile: path.join(home, ".env"),
    logFile: path.join(home, "kb25.log"),
    oldLogFile: path.join(home, "kb25.old.log"),
    pidFile: path.join(home, "server.pid"),
    updatedFile: path.join(home, "updated.json"),
  };
}

/**
 * Ask for the example space in a knowledge base setup has just made: the
 * server adds it as it starts, and removes this marker (src/example-space.ts,
 * whose EXAMPLE_MARKER is this path). Without the example the KB still opens,
 * so a failure here never fails the install.
 */
export function requestExampleSpace(kbDir) {
  try {
    fs.mkdirSync(path.join(kbDir, ".kb25"), { recursive: true });
    fs.writeFileSync(
      path.join(kbDir, ".kb25", "add-example"),
      "Left by the installer: crescent adds its example space here as it starts, then deletes this file.\n"
    );
  } catch {
    // An empty knowledge base, then.
  }
}

/**
 * Record an update from `from` to `to` in `file`, for the new version's pages
 * to say what it brought. On top of an update whose card is still unclosed,
 * the earlier `from` stays, so those pages name every release since. Only that
 * card depends on it, so a failure here never fails the update.
 */
export function recordUpdate(file, from, to) {
  try {
    let start = from;
    try {
      const prior = JSON.parse(fs.readFileSync(file, "utf8"));
      if (prior?.to === from && typeof prior.from === "string") start = prior.from;
    } catch {
      // No earlier update waiting to be seen.
    }
    fs.writeFileSync(file, `${JSON.stringify({ from: start, to })}\n`);
  } catch {
    // The update itself went through; only its card won't show.
  }
}

/** The empty file every install from 0.1.0 to 0.22.0 put in the skill folder it copied. */
const SKILL_MARKER = ".installed-by-kb25";

/**
 * SHA-256 of each SKILL.md a release shipped: one for 0.1.0 to 0.20.0, the
 * other for 0.21.0 to 0.22.0, the last release with the skill. Releases copied
 * it byte for byte. `git show v0.22.0:app/skills/kb-page-authoring/SKILL.md`
 * gives back the text, and before 0.12.2 it was in kb25-plugin/skills/.
 */
export const SHIPPED_SKILLS = [
  "ce4893db24423cc4adbb62c819ffdbf307580ecbfbdefc9e8822f6d029f4cd32",
  "a6fcb30bb1f1a3b46d242ee3f3001e19bf575b4bdc7922f44762c8b04a4e8db4",
];

/**
 * Remove the page-writing skill an earlier install copied into `dir`, but only
 * when every byte in it is crescent's: a real folder, not a link, holding the
 * empty marker and a SKILL.md exactly as a release shipped it, and nothing
 * else. A skill of the person's own by that name has no marker, and a copy of
 * ours they changed or added a file to fails the rest, so either stays as it
 * is. Returns whether the folder was removed.
 */
export function removeShippedSkill(dir, shipped = SHIPPED_SKILLS) {
  try {
    if (!fs.lstatSync(dir).isDirectory()) return false;
    const entries = fs.readdirSync(dir);
    if (entries.length !== 2 || !entries.includes(SKILL_MARKER) || !entries.includes("SKILL.md")) return false;
    const marker = fs.lstatSync(path.join(dir, SKILL_MARKER));
    const skill = fs.lstatSync(path.join(dir, "SKILL.md"));
    if (!marker.isFile() || marker.size !== 0 || !skill.isFile()) return false;
    const hash = createHash("sha256").update(fs.readFileSync(path.join(dir, "SKILL.md"))).digest("hex");
    if (!shipped.includes(hash)) return false;
    fs.rmSync(dir, { recursive: true });
    return true;
  } catch {
    // Not there, or not readable: either way, nothing of ours to take.
    return false;
  }
}

/** KEY=value lines, the same shape the server's loadEnvFile reads. */
export function readEnvFile(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

export function serverUrl(p) {
  return `http://localhost:${readEnvFile(p.envFile).PORT || "4000"}`;
}

/** Whether anything answers HTTP at `url`. */
export async function isUp(url) {
  try {
    await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Add a line to kb25.log in the server's shape (src/log.ts): the time in UTC,
 * the level, the part of crescent that wrote it and the version in app/, then
 * the message. For what the server can't write itself: the launcher's own
 * doings, which no window shows, since both throw away what it prints to
 * stderr, and the installer's. Appended, so each lands whole beside the
 * server's output, and never thrown: a log that can't be written mustn't stop
 * crescent starting.
 */
export function logLine(p, level, part, message) {
  let version = "unknown";
  try {
    version = fs.readFileSync(path.join(p.app, "VERSION"), "utf8").trim() || version;
  } catch {}
  try {
    fs.appendFileSync(p.logFile, `${new Date().toISOString()} ${level.toUpperCase()} ${part} ${version} ${message}\n`);
  } catch {}
}

/** kb25.log is started afresh once it is past this (rotateLog). */
export const LOG_ROTATE_BYTES = 1024 * 1024;

/**
 * Move kb25.log to kb25.old.log, replacing it, once it is past `maxBytes`, so
 * that the two hold the latest stretch of crescent's history without either
 * growing for good; a feedback report reads both (src/log-digest.ts). Done as
 * a server starts, when none runs: a running server writes to the file it was
 * started with, which stays open, while everything else appends by name, line
 * by line. Returns whether it moved; one that fails leaves the log as it
 * was, to try again at the next start.
 */
export function rotateLog(p, maxBytes = LOG_ROTATE_BYTES) {
  try {
    if (fs.statSync(p.logFile).size < maxBytes) return false;
    fs.renameSync(p.logFile, p.oldLogFile);
    return true;
  } catch {
    return false;
  }
}

/**
 * Start the server and wait for it to answer at `url`. Resolves with how long
 * that took, or with why it didn't happen: the server couldn't be started, it
 * exited, or `timeoutMs` passed. The server writes its own output to kb25.log,
 * so a server that fails as it starts has said why there.
 */
export async function startServer(p, url, { timeoutMs = 20_000, up = isUp } = {}) {
  const env = { ...process.env, KB25_DESKTOP: "1" };
  // Finder hands apps a bare PATH; the server looks for git, which may be
  // Homebrew's.
  if (isMac) env.PATH = `/opt/homebrew/bin:/usr/local/bin:${env.PATH ?? "/usr/bin:/bin"}`;

  const started = Date.now();
  rotateLog(p);
  const log = fs.openSync(p.logFile, "a");
  let server;
  try {
    server = spawn(p.node, [p.server], {
      cwd: p.home, // never inside app/, which an update replaces
      env,
      detached: true,
      stdio: ["ignore", log, log],
      windowsHide: true,
    });
  } finally {
    fs.closeSync(log);
  }
  // Heard on the next tick, when there is no such program to run.
  let failed = null;
  server.on("error", (err) => {
    failed = err;
  });
  // No server.pid here: the server writes it once it holds the port, so a
  // second launch's server, which loses the port, never replaces it.
  server.unref();

  // Answering comes first: a server that lost the port to another launch's
  // exits, while the one that won it answers.
  while (!(await up(url))) {
    if (failed) return { ok: false, reason: `could not start the server: ${failed.message}` };
    if (server.signalCode) return { ok: false, reason: `the server was ended by ${server.signalCode} before it answered` };
    if (server.exitCode !== null) return { ok: false, reason: `the server exited with code ${server.exitCode} before it answered` };
    if (Date.now() - started > timeoutMs) {
      return { ok: false, reason: `the server did not answer within ${timeoutMs / 1000} s` };
    }
    await sleep(250);
  }
  return { ok: true, ms: Date.now() - started };
}

/** Stop the server the launcher started, if it is still running. */
export async function stopServer(p) {
  let pid;
  try {
    pid = Number(fs.readFileSync(p.pidFile, "utf8").trim());
  } catch {
    return;
  }
  try {
    process.kill(pid);
    for (let waited = 0; waited < 5000; waited += 100) {
      process.kill(pid, 0); // throws once the process is gone
      await sleep(100);
    }
  } catch {}
  fs.rmSync(p.pidFile, { force: true });
}

/** Open `url` in the default browser. */
export function openUrl(url) {
  const [cmd, args] = isMac
    ? ["open", [url]]
    : isWindows
      ? ["cmd.exe", ["/d", "/c", "start", "", url]] // "" is start's window title
      : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

/** Tell the user something went wrong, in a dialog: a launcher has no terminal. */
export function alertUser(message) {
  console.error(message);
  try {
    if (isMac) {
      execFileSync("osascript", [
        "-e",
        `display alert "crescent" message ${JSON.stringify(message)}`,
      ]);
    } else if (isWindows) {
      powershell(
        `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show(${psQuote(message)}, 'crescent') | Out-Null`
      );
    }
  } catch {}
}

/** Single-quote a value for PowerShell. */
export function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** A script as PowerShell's -EncodedCommand wants it, which sidesteps all command-line quoting. */
export function psEncode(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

/** Run a PowerShell script, wait for it, and return what it printed. */
export function powershell(script) {
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", psEncode(script)],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
  );
}

/** Shorten a path under the home folder to ~/… for display. */
export function tildify(p) {
  const home = os.homedir();
  return p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}
