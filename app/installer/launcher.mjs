// Starts KB25's server when nothing answers on its port, and prints the
// server's address. KB25's window runs this (KB25.app on macOS, KB25.exe on
// Windows; see shell/) with KB25's private Node, and opens the address. The
// server outlives this script and runs in desktop mode (KB25_DESKTOP), which
// lets the window stop it again when it closes.
//
// KB25_NO_BROWSER=1, which the windows set, only starts the server. Without it,
// the address also opens in the default browser, for this script run by hand.
// The address is /_launch, which opens on the update gate while a newer release
// is out (server/update.ts), and on the app otherwise.
//
// Both windows throw away what this prints to stderr, so it writes to kb25.log
// itself: each server it starts, with how long that took, and why it gave up
// when it does. A server it finds already answering adds no line, so that the
// log's tail, which a feedback report carries, still reaches back many launches.
import { pathToFileURL } from "node:url";
import { alertUser, isUp, logLine, openUrl, paths, serverUrl, startServer } from "./common.mjs";

const p = paths();

/** Say why crescent didn't start, in kb25.log and in a dialog, and stop. */
function fail(why) {
  logLine(p.logFile, `KB25 launcher: ${why}`);
  alertUser(`crescent did not start. Details are in ${p.logFile}`);
  process.exit(1);
}

// The windows close once this exits, taking its dialog as the reason, so a
// crash says so as well. The stack's first frames are enough to find it, and
// keep the rest of the log in the tail. They name files by URL, which a
// report's log tail wouldn't shorten to ~ on Windows (file:///C:/Users/…), so
// they name them by path instead.
function crashed(err) {
  const stack = String(err?.stack ?? err).split(pathToFileURL(p.home).href).join(p.home);
  fail(`crashed: ${stack.split("\n").slice(0, 4).join("\n")}`);
}
process.on("uncaughtException", crashed);
process.on("unhandledRejection", crashed);

const url = serverUrl(p);

if (!(await isUp(url))) {
  const started = await startServer(p, url);
  if (!started.ok) fail(started.reason);
  logLine(p.logFile, `KB25 launcher: started the server, which answered after ${(started.ms / 1000).toFixed(1)} s`);
}

const launch = `${url}/_launch`;
console.log(launch);
if (!process.env.KB25_NO_BROWSER) openUrl(launch);
