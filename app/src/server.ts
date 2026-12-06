/**
 * The viewer's server: reads the configuration, builds what the routes share,
 * registers the routes, and listens. The routes live under server/, one module
 * per feature, so a new route belongs in one of those rather than here.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { describeOs } from "@elmir-mamedov/feedback/node";
import { Content, flatten } from "./content.js";
import { ChangeFeed } from "./changes.js";
import { examplesRoot, offerExampleSpace } from "./example-space.js";
import { makeGit } from "./git.js";
import { guideRoot } from "./guide.js";
import { makeKbWrites } from "./kb-writes.js";
import { makeOnboarding } from "./onboarding.js";
import { makeSeenPages } from "./seen.js";
import { isLoopbackHost } from "./loopback.js";
import { envFlag, envNumber, syncFromEnv } from "./sync.js";
import { loadEnvFile } from "./env-file.js";
import { firstLine, makeLogs, stackHead, toStdio } from "./log.js";
import { DEFAULT_FEEDBACK_RELAY, checkoutVersion, makeFeedback } from "./feedback.js";
import { claudeEngine } from "./claude-cli.js";
import { codexEngine } from "./codex-cli.js";
import { makeChat } from "./chat.js";
import { makeChatStore } from "./chat-store.js";
import { DEFAULT_RELEASES_URL, findInstall, makeUpdater } from "./update.js";
import { makePageCounter, makeTelemetry, telemetryLocation } from "./telemetry.js";
import { installedKbDir, sameDir } from "./dev-kb.js";
import { configureViews } from "./views.js";
import { registerArchiveRoutes } from "./server/archive.js";
import { registerAuth } from "./server/auth.js";
import { registerChangeRoutes } from "./server/changes.js";
import { registerChatRoutes } from "./server/chat.js";
import type { ServerContext, Site } from "./server/context.js";
import { registerDashboardRoutes } from "./server/dashboards.js";
import { registerDesktopRoutes } from "./server/desktop.js";
import { registerErrorLog } from "./server/error-log.js";
import { registerFeedbackRoutes } from "./server/feedback.js";
import { registerGalleryRoutes } from "./server/gallery.js";
import { registerGuideRoutes } from "./server/guide.js";
import { registerOnboardingRoutes } from "./server/onboarding.js";
import { registerPagePolicy } from "./server/page-policy.js";
import { registerFormParser } from "./server/http.js";
import { registerLabelRoutes } from "./server/labels.js";
import { forwardMovedPort } from "./server/moved-port.js";
import { registerMoveRoutes } from "./server/move.js";
import { registerNoteRoutes } from "./server/notes.js";
import { registerPageRoutes } from "./server/pages.js";
import { makeRender } from "./server/render.js";
import { registerSearchRoutes } from "./server/search.js";
import { registerSiteExportRoutes } from "./server/site-export.js";
import { registerSpaceRoutes } from "./server/spaces.js";
import { registerStaticRoutes } from "./server/static.js";
import { registerUnreadRoutes } from "./server/unread.js";
import { registerTelemetryRoutes } from "./server/telemetry.js";
import { registerUpdateRoutes } from "./server/update.js";
import { registerWidgetRoutes } from "./server/widgets.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- config ---------------------------------------------------------------
loadEnvFile(path.join(__dirname, "..", "..", ".env"));
loadEnvFile(path.join(__dirname, "..", ".env"));

const KB_DIR = path.resolve(
  process.env.KB_DIR ?? path.join(__dirname, "..", "..", "kb")
);
// The install this server runs from, or null in a checkout (update.ts).
const install = findInstall(__dirname);
const VERSION = install?.version ?? checkoutVersion(__dirname);
// Lines with the time, the part and the version (log.ts), on stdout and
// stderr, which the launcher points at kb25.log.
const logs = makeLogs(VERSION, toStdio);
const log = logs("server");
// A crash says so in the log before the server goes, as a stop does.
process.on("uncaughtException", crashed);
process.on("unhandledRejection", crashed);
// A checkout is for trying things, and every trial edit it makes is a commit:
// it refuses the KB an installed copy on this computer keeps its pages in, and
// opens the sample KB (dev-kb.ts) instead. KB25_DEV_REAL_KB=1 opens it anyway.
if (!install && !envFlag("KB25_DEV_REAL_KB")) {
  const installedKb = installedKbDir();
  if (installedKb && sameDir(installedKb, KB_DIR)) {
    log.error(
      `${KB_DIR} is where your installed crescent keeps its pages, and a checkout's ` +
        "server would commit every trial edit to them. Point KB_DIR at another folder " +
        "(npm run dev:reset makes a sample KB in kb/), or set KB25_DEV_REAL_KB=1 to open it anyway."
    );
    process.exit(1);
  }
}
// Loopback-only by default, so the viewer is reachable from this machine and
// nowhere else. Fastify binds both 127.0.0.1 and ::1 for "localhost". Leave it
// there: a wider bind publishes a sign-in form backed by one static credential
// pair, in cleartext unless something in front of it terminates TLS.
const HOST = process.env.HOST ?? "localhost";
const PORT = Number(process.env.PORT ?? 4000);
const SITE_TITLE = process.env.SITE_TITLE ?? "Knowledge Base";

// Sign-in off, for a personal install only this machine can reach (the
// one-line installer sets it). Refused on a wider bind, where it would publish
// the whole KB, editable, to the network. Off, AUTH_USERNAME is "", which the
// views read as "no account": no username, no Log out.
const AUTH_DISABLED = envFlag("AUTH_DISABLED");
if (AUTH_DISABLED && !isLoopbackHost(HOST)) {
  log.error(`AUTH_DISABLED needs a loopback HOST such as localhost, not "${HOST}".`);
  process.exit(1);
}
const AUTH_USERNAME = AUTH_DISABLED ? "" : requireEnv("AUTH_USERNAME");
const AUTH_PASSWORD = AUTH_DISABLED ? "" : requireEnv("AUTH_PASSWORD");
const AUTH_SESSION_SECRET = AUTH_DISABLED
  ? crypto.randomBytes(32).toString("base64url")
  : requireEnv("AUTH_SESSION_SECRET");
// A server a launcher started (KB25.app, the Start-menu shortcut) has no
// terminal to stop it. KB25's window stops it when it closes (POST /_quit),
// and a page in an ordinary browser tab gets a Quit button. Loopback only: on
// a wider bind it would let any visitor stop the server.
const DESKTOP = envFlag("KB25_DESKTOP") && isLoopbackHost(HOST);
// Writes to the KB that open pages should show: an agent's through MCP, a
// pull's, another editor's. Each page is rendered with the feed's cursor and
// follows it from there on GET /_changes.
const changes = new ChangeFeed(KB_DIR, { log });
changes.start();
configureViews({ desktop: DESKTOP, changeCursor: () => changes.cursor });

const content = new Content(KB_DIR);
// The pages opened in this viewer, and every page that was already there when
// the list began; the sidebar dots the rest as new.
const seen = makeSeenPages(KB_DIR, async () =>
  flatten(await content.tree("all")).flatMap((n) => (n.id ? [n.id] : []))
);
// Multi-machine sync, off unless KB_SYNC is set. Every auto-commit re-arms a
// debounced push; failures never reach the request that triggered them.
const sync = syncFromEnv(KB_DIR, logs("sync"));
const kbGit = makeGit(KB_DIR, sync ? (repoRoot) => sync.notifyCommit(repoRoot) : undefined);
// A knowledge base with no spaces, opened for the first time, gets the
// example space (example-space.ts), and onboarding begins on it: its first
// part starts with the first page (server/onboarding.ts), and the checklist
// keeps the rest. A failure here leaves the person an empty knowledge base,
// which is where they would have started anyway; Help has the guide.
const onboarding = makeOnboarding(KB_DIR);
let exampleAdded = false;
try {
  exampleAdded = (await offerExampleSpace(KB_DIR, examplesRoot(path.join(__dirname, "..")), kbGit)) !== null;
  if (exampleAdded) console.error("Added the Quantum Field Theory example space.");
} catch (err) {
  console.error(`Could not add the example space: ${err instanceof Error ? err.message : String(err)}`);
}
if (exampleAdded) {
  await onboarding.begin().catch((err) => {
    console.error(`Could not begin onboarding: ${err instanceof Error ? err.message : String(err)}`);
  });
}
// Every write this server makes ends in one of these commits, with the paths it
// wrote. The page that made the write already shows it, so the change feed
// leaves those paths out rather than reload that page over what it has open.
const git: typeof kbGit = {
  ...kbGit,
  commitFiles: (fsPaths, message) => {
    changes.ownWrite(fsPaths);
    return kbGit.commitFiles(fsPaths, message);
  },
  commitMovedPaths: (fsPaths, message) => {
    changes.ownWrite(fsPaths);
    return kbGit.commitMovedPaths(fsPaths, message);
  },
};
// Where the usage statistics' answer is kept and reports go (telemetry.ts),
// and what counts the pages opened here and saved in the editor, once the
// person has said yes to them.
const telemetryAt = telemetryLocation(install, KB_DIR);
const pageCounter = makePageCounter(telemetryAt);
// Every write the viewer makes goes through here, which commits it.
const writes = makeKbWrites({
  content,
  git,
  via: "web",
  log: logs("kb"),
  pageWritten: (slug) => pageCounter.count("editor", slug),
});
// TRUST_PROXY only when the viewer really does sit behind one: it makes Fastify
// believe `x-forwarded-*`, which is what lets `req.protocol` and `req.ip` report
// the client rather than the proxy. Believing those headers unproxied would let
// any caller spoof both, and `req.ip` keys the sign-in lockout.
const app = Fastify({
  logger: false,
  bodyLimit: 5 * 1024 * 1024,
  trustProxy: envFlag("TRUST_PROXY"),
});

// In-app updates, for an installed copy only: a checkout has no VERSION or
// private Node, so neither route exists there and the page's update card,
// finding no /_update, stays hidden. KB25_UPDATE_CHECK=0 turns the check off.
const updateCheck = !/^(0|false|no|off)$/i.test(process.env.KB25_UPDATE_CHECK?.trim() ?? "");
const updater =
  install && updateCheck
    ? makeUpdater({ install, releasesUrl: process.env.KB25_RELEASES_URL || DEFAULT_RELEASES_URL, log: logs("update") })
    : null;

// Feedback to the developer (feedback.ts), sent through the relay or queued
// while the relay is out of reach. KB25_FEEDBACK_RELAY points it elsewhere,
// e.g. at `wrangler dev`.
const feedback = makeFeedback({
  relay: process.env.KB25_FEEDBACK_RELAY || DEFAULT_FEEDBACK_RELAY,
  outboxDir: install
    ? path.join(install.home, "feedback-outbox")
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "kb25", "feedback-outbox"),
  version: VERSION,
  install: install ? "installed" : "checkout",
  logs: install
    ? { log: path.join(install.home, "kb25.log"), oldLog: path.join(install.home, "kb25.old.log"), updateLog: install.logFile }
    : null,
});
feedback.startRetrying();

// Anonymous usage statistics, sent once a day only after the person agrees
// (telemetry.ts). A checkout never sends unless KB25_TELEMETRY_URL names
// somewhere to.
const telemetry = makeTelemetry({ ...telemetryAt, version: VERSION, log: logs("telemetry") });
telemetry.start();

// The chat drawer: the person's own Claude Code or Codex, run one turn at a
// time with the kb25 MCP server attached (chat.ts). The MCP server is this
// install's bundle when there is one, else the checkout's source through tsx.
const BUNDLED_MCP = path.join(__dirname, "mcp.mjs");
const chat = makeChat({
  store: makeChatStore(KB_DIR),
  engines: [claudeEngine, codexEngine],
  mcp: {
    command: process.execPath,
    args: fs.existsSync(BUNDLED_MCP)
      ? [BUNDLED_MCP]
      : ["--import", import.meta.resolve("tsx"), path.join(__dirname, "mcp.ts")],
    // Where reports go, so the chat's pages count wherever this server's do
    // (telemetry.ts): an engine needn't pass its own environment on.
    env: { KB_DIR, KB25_COMMIT_VIA: "chat", ...(telemetryAt.url && { KB25_TELEMETRY_URL: telemetryAt.url }) },
  },
  // One per KB, so a checkout's server and an installed one never share it.
  workDir: path.join(os.tmpdir(), `kb25-chat-${crypto.createHash("sha256").update(KB_DIR).digest("hex").slice(0, 12)}`),
  pages: async () => flatten(await content.tree("all")),
});

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    log.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return value;
}

// --- routes ---------------------------------------------------------------
// One module per feature under server/. A hook reaches every route of this
// instance, whenever it was added, but a scoped plugin (the gallery's and
// feedback's uploads) keeps only the hooks added before it: the error log and
// sign-in go first.
const site: Site = { siteTitle: SITE_TITLE, username: AUTH_USERNAME, content, git, writes, seen, pageCounter };
const ctx: ServerContext = { ...site, render: makeRender(site) };

registerErrorLog(app, logs("http"));
registerFormParser(app);
registerPagePolicy(app);
registerAuth(app, {
  siteTitle: SITE_TITLE,
  disabled: AUTH_DISABLED,
  username: AUTH_USERNAME,
  password: AUTH_PASSWORD,
  sessionSecret: AUTH_SESSION_SECRET,
  desktop: DESKTOP,
});
await registerStaticRoutes(app, { kbDir: KB_DIR, content, appDir: path.join(__dirname, "..") });
registerWidgetRoutes(app, ctx);
registerGuideRoutes(app, { guideDir: guideRoot(path.join(__dirname, "..")) });
registerOnboardingRoutes(app, { onboarding, startFirstPart: exampleAdded });
registerSpaceRoutes(app, ctx);
registerPageRoutes(app, ctx);
registerSiteExportRoutes(app, ctx, path.join(__dirname, ".."));
registerArchiveRoutes(app, ctx);
registerMoveRoutes(app, ctx);
registerNoteRoutes(app, ctx);
registerLabelRoutes(app, ctx);
registerUnreadRoutes(app, ctx);
registerSearchRoutes(app, ctx);
registerDashboardRoutes(app, ctx);
await registerGalleryRoutes(app, ctx);
registerUpdateRoutes(app, { siteTitle: SITE_TITLE, updater });
await registerFeedbackRoutes(app, feedback);
registerTelemetryRoutes(app, telemetry);
await registerChatRoutes(app, ctx, chat);
const changeStreams = registerChangeRoutes(app, changes);
const windows = registerDesktopRoutes(app, { desktop: DESKTOP, chat, shutdown, log });

let shuttingDown = false;
/**
 * Stop serving and exit. `closeWindow` tells KB25's window to close as well
 * (the Quit button); a signal (logout, or an update stopping this server to
 * restart it) leaves the window open for the server that comes next.
 */
async function shutdown(reason: string, closeWindow = false): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`stopping: ${reason}`);
  windows.endAll(closeWindow);
  changes.close();
  changeStreams.endAll();
  // End chat turns cleanly, so their threads are saved and can be resumed.
  await Promise.race([chat.stopAll(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  // Let a save already under way finish, but never wait on it for long.
  await Promise.race([app.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))]);
  if (sync) {
    // Give the debounced push for the last edit a chance to land before exit.
    await sync.flush().catch(() => {});
    sync.stop();
  }
  removePidFile();
  process.exit(0);
}

/** Let go of server.pid, but only this server's own, which a newer server may already have replaced. */
function removePidFile(): void {
  if (!install) return;
  try {
    if (fs.readFileSync(install.pidFile, "utf8").trim() === String(process.pid)) {
      fs.rmSync(install.pidFile, { force: true });
    }
  } catch {}
}

/** Say what crashed, let go of server.pid as a stop does, and exit. */
function crashed(err: unknown): void {
  log.error(`crashed: ${stackHead(err)}`);
  removePidFile();
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void shutdown(signal));
}

if (sync) {
  // Pick up whatever the other machine pushed before serving a single stale page.
  await sync.pullAll();
  sync.startPeriodicPull(envNumber("KB_SYNC_INTERVAL_MS", 0));
}

try {
  await app.listen({ host: HOST, port: PORT });
  // An installed copy records its own pid, and only once it holds the port.
  // When two launches race (a double-click, or an update restarting KB25 as
  // it is opened), the losing server never gets here, so updates and removal
  // always stop the server that is actually answering.
  if (install) fs.writeFileSync(install.pidFile, String(process.pid));
  log.info(`running at http://${HOST}:${PORT} (content: ${KB_DIR}) on ${describeOs()}, Node ${process.version}`);
} catch (err) {
  log.error(`could not listen on ${HOST}:${PORT}: ${firstLine(err instanceof Error ? err.message : String(err))}`);
  process.exit(1);
}

// An update that moved KB25 off a dev-server port answers on the old one for a
// few minutes (server/moved-port.ts).
const MOVED_FROM = envNumber("KB25_MOVED_FROM", 0);
if (install && MOVED_FROM && MOVED_FROM !== PORT) {
  await forwardMovedPort({ host: HOST, port: PORT, from: MOVED_FROM, updater, log });
}
