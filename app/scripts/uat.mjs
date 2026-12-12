// crescent UAT: the maintainer's everyday crescent on this Mac. It runs `main`
// on their own pages, so what only shows in use shows before a release
// (kb25-feedback#136). It sits beside the other two:
//
// - crescent.app, installed with the one-line installer, is the release.
// - crescent dev (scripts/install-app.mjs) is any branch on the sample KB, for
//   hand tests on port 4000.
// - crescent UAT is `main` on the installed copy's KB, the one it is used on.
//
// `npm run uat:install` writes ~/Applications/crescent UAT.app, which runs the
// main checkout's server (the first worktree git lists, on main) on the KB the
// installed copy uses, on a port of its own, so neither a hand test nor the
// installed copy ever answers in its place. It runs on the Node the installed
// copy ships, as the release it becomes will. It also points the `crescent`
// connector in Claude Code and the Claude app at the main checkout's MCP
// server, so agents use main too.
//
// `npm run uat:update` fast-forwards the main checkout to origin/main, with
// `npm install` when the lockfile changed; ship-change runs it after a merge.
// UAT runs the new main from its next start. `npm run uat:uninstall` removes
// the app and gives the connector back to the installed copy.
//
// crescent.app stays installed: its settings are how a checkout knows which KB
// to refuse (src/dev-kb.ts), it is the fallback when main breaks, and it is
// where each release's update is tried.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installedHome, installedKbDir } from "../src/dev-kb.ts";
import { removeMacApp, sh, writeMacApp } from "../installer/mac-app.mjs";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NAME = "crescent UAT";
const BUNDLE_ID = "local.kb25.viewer.uat";
/** Beside the installed copy's 25250, and far from the 4000s dev servers take. */
const PORT = 25251;
/** The name both clients know the connector by, as the installer registers it. */
const MCP_NAME = "crescent";

const bundle = path.join(os.homedir(), "Applications", `${NAME}.app`);
const logPath = path.join(os.homedir(), "Library", "Logs", "kb25-uat.log");
const claudeAppDir = path.join(os.homedir(), "Library", "Application Support", "Claude");
const claudeAppConfig = path.join(claudeAppDir, "claude_desktop_config.json");

/**
 * The main checkout's app/ folder: the first worktree git lists from `from`,
 * which must have main checked out, since UAT is main.
 */
export function mainCheckout(from = appDir) {
  const list = execFileSync("git", ["-C", from, "worktree", "list", "--porcelain"], { encoding: "utf8" });
  const root = /^worktree (.+)$/m.exec(list)?.[1];
  if (!root) throw new Error(`git lists no worktree for ${from}.`);
  const branch = execFileSync("git", ["-C", root, "branch", "--show-current"], { encoding: "utf8" }).trim();
  if (branch !== "main") {
    throw new Error(`The main checkout, ${root}, has ${branch || "a detached HEAD"} checked out rather than main.`);
  }
  return path.join(root, "app");
}

/** The installed copy UAT runs beside: its folder, its KB and its Node. */
function installedCopy() {
  const home = installedHome();
  const kbDir = installedKbDir();
  const node = home && path.join(home, "node", "bin", "node");
  if (!home || !kbDir || !fs.existsSync(node) || !fs.existsSync(kbDir)) {
    throw new Error(
      "crescent UAT runs on the installed crescent's knowledge base and Node, and found no " +
        "installed crescent here. Install it first with the one-line installer (README.md)."
    );
  }
  return { home, kbDir, node };
}

/** The connector as UAT sets it: the main checkout's MCP server, on `kbDir`. */
export function uatConnector(mainApp, node, kbDir) {
  return {
    command: node,
    args: [path.join(mainApp, "node_modules", "tsx", "dist", "cli.mjs"), path.join(mainApp, "src", "mcp.ts")],
    env: { KB_DIR: kbDir },
  };
}

/** The connector as the installer sets it (installer/setup.mjs), which uninstall puts back. */
export function installedConnector(home) {
  return {
    command: path.join(home, "node", "bin", "node"),
    args: [path.join(home, "app", "server", "mcp.mjs")],
  };
}

/** Whether a connector (an entry, or what `claude mcp get` prints) runs the main checkout's MCP server. */
export function namesUatServer(current, mainApp) {
  const server = path.join(mainApp, "src", "mcp.ts");
  return typeof current === "string" ? current.includes(server) : Boolean(current?.args?.includes(server));
}

/**
 * Set the Claude app's crescent connector to `entry` in `file`, keeping the
 * rest of its settings, when `replaces` accepts the entry there now (undefined
 * when there is none). Says what it did: "set", "unchanged", "kept" (refused
 * by `replaces`) or "unreadable" (not JSON, so left alone).
 */
export function setClaudeAppConnector(file, entry, replaces = () => true) {
  let config = {};
  if (fs.existsSync(file)) {
    try {
      config = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return "unreadable";
    }
  }
  const current = config.mcpServers?.[MCP_NAME];
  if (JSON.stringify(current) === JSON.stringify(entry)) return "unchanged";
  if (!replaces(current)) return "kept";
  config.mcpServers = { ...config.mcpServers, [MCP_NAME]: entry };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return "set";
}

/** Run the Claude Code CLI; its stdout, or null when it is missing or fails. */
function claudeCode(args) {
  try {
    return execFileSync("claude", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 });
  } catch {
    return null;
  }
}

/** As setClaudeAppConnector, through `claude mcp`, at user scope as the installer registers it. */
function setClaudeCodeConnector(entry, replaces = () => true) {
  if (claudeCode(["--version"]) === null) return "missing";
  const current = claudeCode(["mcp", "get", MCP_NAME]);
  if (!replaces(current ?? undefined)) return "kept";
  if (current !== null) claudeCode(["mcp", "remove", "--scope", "user", MCP_NAME]);
  const env = Object.entries(entry.env ?? {}).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
  // -e takes several values, so the name goes before it.
  const added = claudeCode(["mcp", "add", "--scope", "user", MCP_NAME, ...env, "--", entry.command, ...entry.args]);
  return added === null ? "failed" : "set";
}

/**
 * The app's KB25StartCommand: start the main checkout's server unless UAT's
 * port answers, then print its address. What it exports beats the checkout's
 * .env, which is crescent dev's.
 */
export function startScript({ mainApp, node, kbDir, port = PORT, log = logPath }) {
  const tsxCli = path.join(mainApp, "node_modules", "tsx", "dist", "cli.mjs");
  return `#!/bin/sh
URL="http://localhost:${port}"
LOG=${sh(log)}
# The server shells out to git, and Finder hands apps a bare PATH.
export PATH=${sh(path.dirname(node))}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
# Started without a terminal, so closing its window stops it.
export KB25_DESKTOP=1
# The installed copy's pages, which a checkout's server opens only when told to.
export KB_DIR=${sh(kbDir)} KB25_DEV_REAL_KB=1
# As the installed copy runs: on this computer alone, with sign-in off.
export HOST=localhost PORT=${port} AUTH_DISABLED=1

up() { curl -s -o /dev/null --max-time 1 "$URL/"; }

if ! up; then
  cd ${sh(mainApp)} || exit 1
  nohup ${sh(node)} ${sh(tsxCli)} src/server.ts >>"$LOG" 2>&1 &
  i=0
  until up; do
    i=$((i + 1))
    if [ "$i" -gt 60 ]; then
      osascript -e "display alert \\"${NAME} did not start\\" message \\"See $LOG\\"" >/dev/null
      exit 1
    fi
    sleep 0.25
  done
fi

echo "$URL"
`;
}

/** Write the app around the main checkout's window, so the window is main's too. */
async function writeApp(mainApp, copy) {
  if (!fs.existsSync(path.join(mainApp, "node_modules", "tsx"))) {
    throw new Error(`The main checkout has no dependencies installed; run \`npm install\` in ${mainApp} first.`);
  }
  const { buildMacShell } = await import(pathToFileURL(path.join(mainApp, "scripts", "build-shell.mjs")).href);
  const executable = buildMacShell();
  if (!executable) throw new Error("Building crescent's window needs swiftc; run `xcode-select --install` first.");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  writeMacApp({
    bundle,
    executable,
    start: ["/bin/sh", path.join(bundle, "Contents", "Resources", "start.sh")],
    resources: { "start.sh": startScript({ mainApp, node: copy.node, kbDir: copy.kbDir }) },
    iconPng: path.join(mainApp, "public", "favicon-512x512.png"),
    name: NAME,
    bundleId: BUNDLE_ID,
  });
}

const tilde = (p) => (p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p);

const claudeAppInstalled = () =>
  fs.existsSync(claudeAppDir) || ["/Applications/Claude.app", path.join(os.homedir(), "Applications", "Claude.app")].some(fs.existsSync);

async function install() {
  const mainApp = mainCheckout();
  const copy = installedCopy();
  await writeApp(mainApp, copy);
  const head = execFileSync("git", ["-C", mainApp, "log", "-1", "--format=%h %s"], { encoding: "utf8" }).trim();
  console.log(`Installed ${tilde(bundle)}: main at ${head}, on ${tilde(copy.kbDir)}, at http://localhost:${PORT}.`);
  console.log(`Open it from Spotlight: Cmd+Space, "${NAME}". Its log is ${tilde(logPath)}.`);

  const entry = uatConnector(mainApp, copy.node, copy.kbDir);
  const app = claudeAppInstalled() ? setClaudeAppConnector(claudeAppConfig, entry) : "missing";
  const code = setClaudeCodeConnector(entry);
  report("main's", app, code);
}

async function update() {
  const mainApp = mainCheckout();
  const root = path.dirname(mainApp);
  const rev = () => execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const before = rev();
  execFileSync("git", ["-C", root, "pull", "--ff-only", "origin", "main"], { stdio: "inherit" });
  const after = rev();
  if (before === after) {
    console.log("The main checkout is already at origin/main.");
    return;
  }
  const changed = execFileSync("git", ["-C", root, "diff", "--name-only", before, after], { encoding: "utf8" }).split("\n");
  if (changed.includes("app/package-lock.json")) {
    execFileSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: mainApp, stdio: "inherit" });
  }
  if (fs.existsSync(bundle) && changed.some((file) => file.startsWith("app/shell/"))) {
    await writeApp(mainApp, installedCopy());
    console.log(`Rebuilt ${NAME}'s window, which app/shell/ changed.`);
  }
  const head = execFileSync("git", ["-C", root, "log", "-1", "--format=%h %s"], { encoding: "utf8" }).trim();
  console.log(`The main checkout is at ${head}.`);
  if (fs.existsSync(bundle)) {
    console.log(
      `${NAME} runs it from its next start (the power button, then open it again). ` +
        "A new Claude Code session uses its MCP server now, and the Claude app once it is quit and reopened."
    );
  }
}

async function uninstall() {
  const mainApp = mainCheckout();
  const copy = installedCopy();
  removeMacApp(bundle);
  console.log(`Removed ${tilde(bundle)}.`);
  // Only UAT's own entry goes back: one set by hand, a worktree's for a hand test, stays.
  const entry = installedConnector(copy.home);
  const ours = (current) => namesUatServer(current, mainApp);
  const app = setClaudeAppConnector(claudeAppConfig, entry, ours);
  const code = setClaudeCodeConnector(entry, ours);
  report("the installed copy's", app, code);
}

/** What happened to each connector, and what the person does next. */
function report(whose, app, code) {
  const lines = {
    "Claude app": {
      set: `runs ${whose} MCP server once you quit and reopen the Claude app (Cmd+Q).`,
      unchanged: `already runs ${whose} MCP server.`,
      kept: "isn't one UAT set, so it was left alone.",
      unreadable: `wasn't changed: ${tilde(claudeAppConfig)} isn't valid JSON.`,
      missing: "wasn't changed: the Claude app isn't installed.",
    },
    "Claude Code": {
      set: `runs ${whose} MCP server from the next session.`,
      kept: "isn't one UAT set, so it was left alone.",
      failed: "wasn't changed: `claude mcp add` failed.",
      missing: "wasn't changed: `claude` isn't on PATH.",
    },
  };
  console.log(`The crescent connector in the Claude app ${lines["Claude app"][app]}`);
  console.log(`The crescent connector in Claude Code ${lines["Claude Code"][code]}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commands = { install, update, uninstall };
  const name = process.argv[2];
  if (!Object.hasOwn(commands, name)) {
    console.error("Usage: tsx scripts/uat.mjs install|update|uninstall");
    process.exit(1);
  }
  if (process.platform !== "darwin") {
    console.error(`${NAME} is a macOS app; on other systems run main's server by hand.`);
    process.exit(1);
  }
  try {
    await commands[name]();
  } catch (error) {
    console.error(`uat:${name}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
