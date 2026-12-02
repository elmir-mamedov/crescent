import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { SpawnOptions } from "node:child_process";
import { makeTempKb } from "./test-helpers.js";
import { compareVersions, findInstall, makeUpdater, type Install } from "./update.js";

const RELEASES = "https://example.test/releases";
const HOUR = 60 * 60 * 1000;

/** A KB25_HOME laid out the way the installer leaves it. */
async function makeInstallDir(platform: NodeJS.Platform = "darwin", version = "0.2.0") {
  const tmp = await makeTempKb();
  const home = tmp.dir;
  await fs.mkdir(path.join(home, "app", "server"), { recursive: true });
  await fs.mkdir(path.join(home, "app", "installer"), { recursive: true });
  await fs.writeFile(path.join(home, "app", "installer", "launcher.mjs"), "");
  if (version) await fs.writeFile(path.join(home, "app", "VERSION"), `${version}\n`);
  const node = platform === "win32" ? path.join(home, "node", "node.exe") : path.join(home, "node", "bin", "node");
  await fs.mkdir(path.dirname(node), { recursive: true });
  await fs.writeFile(node, "");
  return { home, serverDir: path.join(home, "app", "server"), node, cleanup: tmp.cleanup };
}

/** A fetch that answers the release VERSION with `body`, counting calls. */
function fakeFetch(body: string | Error, status = 200) {
  const calls: string[] = [];
  const impl = (async (url: string | URL | Request) => {
    calls.push(String(url));
    if (body instanceof Error) throw body;
    return new Response(body, { status });
  }) as typeof fetch;
  return { impl, calls };
}

/** A spawn that records its call and hands back a child the test can end. */
function fakeSpawn() {
  const calls: { command: string; args: string[]; options: SpawnOptions }[] = [];
  const child = Object.assign(new EventEmitter(), { unref() {} });
  const impl = (command: string, args: string[], options: SpawnOptions) => {
    calls.push({ command, args, options });
    return child as never;
  };
  return { impl, calls, child };
}

test("versions compare numerically, not as text", () => {
  assert.ok(compareVersions("0.1.10", "0.1.9") > 0);
  assert.ok(compareVersions("0.2.0", "0.10.0") < 0);
  assert.equal(compareVersions("v1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("0.1", "0.1.0"), 0);
});

test("an installed layout is found, with the platform's Node", async () => {
  for (const platform of ["darwin", "win32"] as const) {
    const dir = await makeInstallDir(platform);
    try {
      const install = findInstall(dir.serverDir, platform);
      assert.deepEqual(install, {
        version: "0.2.0",
        home: dir.home,
        node: dir.node,
        launcher: path.join(dir.home, "app", "installer", "launcher.mjs"),
        logFile: path.join(dir.home, "update.log"),
        pidFile: path.join(dir.home, "server.pid"),
        updatedFile: path.join(dir.home, "updated.json"),
      });
    } finally {
      await dir.cleanup();
    }
  }
});

test("a checkout is not an install: no VERSION, or no private Node", async () => {
  const noVersion = await makeInstallDir("darwin", "");
  const noNode = await makeInstallDir("darwin");
  try {
    assert.equal(findInstall(noVersion.serverDir, "darwin"), null);
    await fs.rm(noNode.node);
    assert.equal(findInstall(noNode.serverDir, "darwin"), null);
  } finally {
    await noVersion.cleanup();
    await noNode.cleanup();
  }
});

function install(home: string, version = "0.2.0"): Install {
  return {
    version,
    home,
    node: "/kb25/node/bin/node",
    launcher: "/kb25/app/installer/launcher.mjs",
    logFile: path.join(home, "update.log"),
    pidFile: path.join(home, "server.pid"),
    updatedFile: path.join(home, "updated.json"),
  };
}

test("a newer release is offered, with its release notes", async () => {
  const tmp = await makeTempKb();
  try {
    const { impl, calls } = fakeFetch("0.3.0\n");
    const status = await makeUpdater({ install: install(tmp.dir), releasesUrl: RELEASES, fetch: impl }).status();
    assert.deepEqual(calls, [`${RELEASES}/latest/download/VERSION`]);
    assert.equal(status.available, true);
    assert.equal(status.current, "0.2.0");
    assert.equal(status.latest, "0.3.0");
    assert.equal(status.notesUrl, `${RELEASES}/tag/v0.3.0`);
    assert.equal(status.state, "idle");
  } finally {
    await tmp.cleanup();
  }
});

test("the same or an older release is not offered", async () => {
  const tmp = await makeTempKb();
  try {
    for (const latest of ["0.2.0", "0.1.9"]) {
      const { impl } = fakeFetch(latest);
      const status = await makeUpdater({ install: install(tmp.dir), releasesUrl: RELEASES, fetch: impl }).status();
      assert.equal(status.available, false, latest);
    }
  } finally {
    await tmp.cleanup();
  }
});

test("the check runs at most every 6 hours", async () => {
  const tmp = await makeTempKb();
  try {
    let clock = 0;
    const { impl, calls } = fakeFetch("0.3.0");
    const updater = makeUpdater({ install: install(tmp.dir), releasesUrl: RELEASES, fetch: impl, now: () => clock });
    await Promise.all([updater.status(), updater.status()]);
    clock += 5 * HOUR;
    await updater.status();
    assert.equal(calls.length, 1);
    clock += 2 * HOUR;
    await updater.status();
    assert.equal(calls.length, 2);
  } finally {
    await tmp.cleanup();
  }
});

test("opening KB25 asks for a fresh check, unless one started within the last minute", async () => {
  const tmp = await makeTempKb();
  try {
    let clock = 0;
    let body = "0.2.0";
    const calls: string[] = [];
    const impl = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(body);
    }) as typeof fetch;
    const updater = makeUpdater({ install: install(tmp.dir), releasesUrl: RELEASES, fetch: impl, now: () => clock });
    // The check the server starts with, then the window opening right after.
    await Promise.all([updater.status(), updater.status({ fresh: true })]);
    clock += 30 * 1000;
    await updater.status({ fresh: true });
    assert.equal(calls.length, 1);
    // Opened again an hour later, by when a release is out.
    body = "0.3.0";
    clock += HOUR;
    assert.equal((await updater.status()).available, false, "a page's own check still waits its 6 hours");
    assert.equal((await updater.status({ fresh: true })).available, true);
    assert.equal(calls.length, 2);
  } finally {
    await tmp.cleanup();
  }
});

test("each server answers with an id of its own, the same every time", async () => {
  const tmp = await makeTempKb();
  try {
    const options = { install: install(tmp.dir), releasesUrl: RELEASES, fetch: fakeFetch("0.3.0").impl };
    const first = makeUpdater(options);
    const { instance } = await first.status();
    assert.match(instance, /^[0-9a-f-]{36}$/);
    assert.equal((await first.status()).instance, instance);
    assert.notEqual((await makeUpdater(options).status()).instance, instance);
  } finally {
    await tmp.cleanup();
  }
});

test("a failed check offers nothing and retries after an hour", async () => {
  const tmp = await makeTempKb();
  try {
    for (const { body, status: code } of [
      { body: new Error("offline"), status: 200 },
      { body: "Not Found", status: 404 },
      { body: "<html>sign in</html>", status: 200 },
    ]) {
      let clock = 0;
      const { impl, calls } = fakeFetch(body, code);
      const updater = makeUpdater({ install: install(tmp.dir), releasesUrl: RELEASES, fetch: impl, now: () => clock });
      assert.equal((await updater.status()).available, false);
      clock += 30 * 60 * 1000;
      await updater.status();
      assert.equal(calls.length, 1);
      clock += HOUR;
      await updater.status();
      assert.equal(calls.length, 2);
    }
  } finally {
    await tmp.cleanup();
  }
});

test("start refuses when there is nothing to update to", async () => {
  const tmp = await makeTempKb();
  try {
    const spawn = fakeSpawn();
    const updater = makeUpdater({
      install: install(tmp.dir),
      releasesUrl: RELEASES,
      fetch: fakeFetch("0.2.0").impl,
      spawn: spawn.impl,
    });
    assert.deepEqual(await updater.start(), { ok: false, reason: "crescent is already up to date." });
    assert.equal(spawn.calls.length, 0);
  } finally {
    await tmp.cleanup();
  }
});

test("start runs the release's installer unattended and detached, the launcher only if it fails", async () => {
  const tmp = await makeTempKb();
  try {
    const spawn = fakeSpawn();
    const updater = makeUpdater({
      install: install(tmp.dir),
      releasesUrl: RELEASES,
      platform: "darwin",
      fetch: fakeFetch("0.3.0").impl,
      spawn: spawn.impl,
    });
    assert.deepEqual(await updater.start(), { ok: true });
    const [{ command, args, options }] = spawn.calls;
    assert.equal(command, "/bin/bash");
    assert.deepEqual(args.slice(2), [
      "kb25-update",
      `${RELEASES}/latest/download/install.sh`,
      "/kb25/node/bin/node",
      "/kb25/app/installer/launcher.mjs",
    ]);
    assert.match(args[1], /curl -fsSL "\$1" \| bash; code=\$\?; \[ \$code -eq 0 \] \|\| "\$2" "\$3"; exit \$code/);
    assert.equal(options.detached, true);
    assert.equal(options.cwd, tmp.dir);
    assert.equal(options.env?.KB25_UPDATE, "1");
    assert.equal(options.env?.KB25_HOME, tmp.dir);
    assert.equal((await updater.status()).state, "updating");
    assert.deepEqual(await updater.start(), { ok: false, reason: "An update is already running." });
    assert.equal(spawn.calls.length, 1);
  } finally {
    await tmp.cleanup();
  }
});

test("an installer that quits while this server still runs marks the update failed", async () => {
  const tmp = await makeTempKb();
  try {
    const spawn = fakeSpawn();
    const updater = makeUpdater({
      install: install(tmp.dir),
      releasesUrl: RELEASES,
      fetch: fakeFetch("0.3.0").impl,
      spawn: spawn.impl,
    });
    await updater.start();
    spawn.child.emit("exit", 1);
    assert.equal((await updater.status()).state, "failed");
    assert.deepEqual(await updater.start(), { ok: true }, "a failed update can be tried again");
  } finally {
    await tmp.cleanup();
  }
});

test("an update logs that it started, and why it failed while this server still runs", async () => {
  const tmp = await makeTempKb();
  try {
    // A child of its own for each try.
    const children: EventEmitter[] = [];
    const spawn = () => {
      children.push(Object.assign(new EventEmitter(), { unref() {} }));
      return children.at(-1) as never;
    };
    const lines: string[] = [];
    const log = { info: (m: string) => lines.push(`info ${m}`), warn() {}, error: (m: string) => lines.push(`error ${m}`) };
    const target = install(tmp.dir);
    const updater = makeUpdater({ install: target, releasesUrl: RELEASES, fetch: fakeFetch("0.3.0").impl, spawn, log });
    await updater.start();
    children[0].emit("exit", 1, null);
    await updater.start();
    children[1].emit("exit", null, "SIGKILL");
    // No installer ran at all: update.log, which the page points to, says why as well.
    await updater.start();
    children[2].emit("error", new Error("spawn powershell.exe ENOENT"));
    assert.deepEqual(lines, [
      "info updating to 0.3.0",
      "error the update to 0.3.0 failed: the installer exited with code 1 (its output is in update.log)",
      "info updating to 0.3.0",
      "error the update to 0.3.0 failed: the installer was ended by SIGKILL (its output is in update.log)",
      "info updating to 0.3.0",
      "error the update to 0.3.0 failed: could not run the installer: spawn powershell.exe ENOENT",
    ]);
    assert.equal(await fs.readFile(target.logFile, "utf8"), "crescent could not run the installer: spawn powershell.exe ENOENT\n");
    assert.equal((await updater.status()).state, "failed");
  } finally {
    await tmp.cleanup();
  }
});

test("on Windows the update runs install.ps1 in a hidden PowerShell", async () => {
  const tmp = await makeTempKb();
  try {
    const spawn = fakeSpawn();
    const updater = makeUpdater({
      install: { ...install(tmp.dir), node: "C:\\KB25\\node\\node.exe", launcher: "C:\\KB25\\app\\installer\\launcher.mjs" },
      releasesUrl: RELEASES,
      platform: "win32",
      fetch: fakeFetch("0.3.0").impl,
      spawn: spawn.impl,
    });
    await updater.start();
    const [{ command, args, options }] = spawn.calls;
    assert.match(command, /powershell\.exe$/);
    assert.ok(args.includes("-NonInteractive") && args.includes("Hidden"));
    const script = Buffer.from(args[args.indexOf("-EncodedCommand") + 1], "base64").toString("utf16le");
    assert.match(script, /irm 'https:\/\/example\.test\/releases\/latest\/download\/install\.ps1' \| iex/);
    // A download or installer that fails says why in update.log, rather than leaving it empty.
    assert.match(script, /catch \{ Write-Output "crescent could not download or run the installer: \$_"; \$code = 1 \}/);
    assert.match(script, /if \(\$code\) \{ & 'C:\\KB25\\node\\node\.exe' 'C:\\KB25\\app\\installer\\launcher\.mjs' \}/);
    assert.match(script, /exit \$code$/);
    assert.equal(options.windowsHide, true);
  } finally {
    await tmp.cleanup();
  }
});

/** installer/common.mjs, plain JS outside tsc's reach, loaded by URL. */
async function installerCommon() {
  const url = new URL("../installer/common.mjs", import.meta.url).href;
  return (await import(url)) as {
    recordUpdate(file: string, from: string, to: string): void;
    removeShippedSkill(dir: string, shipped?: string[]): boolean;
    SHIPPED_SKILLS: string[];
  };
}

const MESSAGES = {
  "0.1.0": "before the update",
  "0.1.5": "Restart Claude.",
  "0.2.0": "Your pages moved.",
  "0.3.0": "not out yet",
  "next": "not a version",
};

test("after an update, the status says from what, with the release notes and each message since", async () => {
  const tmp = await makeTempKb();
  try {
    const target = install(tmp.dir);
    await fs.writeFile(target.updatedFile, `${JSON.stringify({ from: "0.1.0", to: "0.2.0" })}\n`);
    const { impl } = fakeFetch("0.2.0\n");
    const status = await makeUpdater({ install: target, releasesUrl: RELEASES, fetch: impl, messages: MESSAGES }).status();
    assert.deepEqual(status.updated, {
      from: "0.1.0",
      to: "0.2.0",
      notesUrl: `${RELEASES}/tag/v0.2.0`,
      messages: [
        { version: "0.1.5", text: "Restart Claude." },
        { version: "0.2.0", text: "Your pages moved." },
      ],
    });
    assert.equal(status.available, false);
  } finally {
    await tmp.cleanup();
  }
});

test("an update with no message for its versions still says it happened", async () => {
  const tmp = await makeTempKb();
  try {
    const target = install(tmp.dir);
    await fs.writeFile(target.updatedFile, JSON.stringify({ from: "0.1.9", to: "0.2.0" }));
    const { impl } = fakeFetch("0.2.0\n");
    const status = await makeUpdater({ install: target, releasesUrl: RELEASES, fetch: impl, messages: {} }).status();
    assert.deepEqual(status.updated?.messages, []);
    assert.equal(status.updated?.to, "0.2.0");
  } finally {
    await tmp.cleanup();
  }
});

test("no record, a broken one, or one of an update to another version is no update", async () => {
  const tmp = await makeTempKb();
  try {
    const target = install(tmp.dir);
    const { impl } = fakeFetch("0.2.0\n");
    const updater = makeUpdater({ install: target, releasesUrl: RELEASES, fetch: impl, messages: MESSAGES });
    assert.equal((await updater.status()).updated, null);
    for (const record of [
      "{not json",
      "null",
      JSON.stringify({ from: "0.1.0", to: "0.1.9" }),
      JSON.stringify({ from: "0.2.0", to: "0.2.0" }),
      JSON.stringify({ from: "0.3.0", to: "0.2.0" }),
      JSON.stringify({ from: "old", to: "0.2.0" }),
    ]) {
      await fs.writeFile(target.updatedFile, record);
      assert.equal((await updater.status()).updated, null, record);
    }
  } finally {
    await tmp.cleanup();
  }
});

test("seen forgets the update, and is harmless with none to forget", async () => {
  const tmp = await makeTempKb();
  try {
    const target = install(tmp.dir);
    await fs.writeFile(target.updatedFile, JSON.stringify({ from: "0.1.0", to: "0.2.0" }));
    const { impl } = fakeFetch("0.2.0\n");
    const updater = makeUpdater({ install: target, releasesUrl: RELEASES, fetch: impl, messages: MESSAGES });
    assert.ok((await updater.status()).updated);
    await updater.seen();
    assert.equal((await updater.status()).updated, null);
    await assert.rejects(fs.stat(target.updatedFile));
    await updater.seen();
  } finally {
    await tmp.cleanup();
  }
});

test("the installer records an update, keeping where an unseen one started", async () => {
  const tmp = await makeTempKb();
  try {
    const { recordUpdate } = await installerCommon();
    const file = path.join(tmp.dir, "updated.json");
    const read = async () => JSON.parse(await fs.readFile(file, "utf8"));
    recordUpdate(file, "0.20.0", "0.21.0");
    assert.deepEqual(await read(), { from: "0.20.0", to: "0.21.0" });
    // Updated again before that card was closed: the next page names both releases.
    recordUpdate(file, "0.21.0", "0.21.1");
    assert.deepEqual(await read(), { from: "0.20.0", to: "0.21.1" });
    // A record that doesn't lead to this update is someone else's.
    recordUpdate(file, "0.22.0", "0.23.0");
    assert.deepEqual(await read(), { from: "0.22.0", to: "0.23.0" });
    await fs.writeFile(file, "{broken");
    recordUpdate(file, "0.23.0", "0.24.0");
    assert.deepEqual(await read(), { from: "0.23.0", to: "0.24.0" });
    // Nowhere to write: the update goes on without its card.
    assert.doesNotThrow(() => recordUpdate(path.join(tmp.dir, "missing", "updated.json"), "0.1.0", "0.2.0"));
  } finally {
    await tmp.cleanup();
  }
});

/** A skill folder as an install left it: the marker and the SKILL.md it copied. */
async function makeSkill(dir: string, text: string) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "SKILL.md"), text);
  await fs.writeFile(path.join(dir, ".installed-by-kb25"), "");
}

const exists = (file: string) => fs.lstat(file).then(() => true, () => false);

test("the installer removes the skill it copied, and only when every byte in it is crescent's", async () => {
  const tmp = await makeTempKb();
  try {
    const { removeShippedSkill } = await installerCommon();
    const text = "---\nname: kb-page-authoring\n---\nThe page is the deliverable.\n";
    const shipped = [createHash("sha256").update(text).digest("hex")];
    const skill = (name: string) => path.join(tmp.dir, name, "kb-page-authoring");

    // As a release left it: gone.
    await makeSkill(skill("ours"), text);
    assert.equal(removeShippedSkill(skill("ours"), shipped), true);
    assert.equal(await exists(skill("ours")), false);

    // A copy the person edited.
    await makeSkill(skill("edited"), `${text}My own rule.\n`);
    // A copy they added a file to.
    await makeSkill(skill("added"), text);
    await fs.writeFile(path.join(skill("added"), "notes.md"), "mine");
    // A skill of their own, word for word ours but without the marker.
    await fs.mkdir(skill("own"), { recursive: true });
    await fs.writeFile(path.join(skill("own"), "SKILL.md"), text);
    // A marker with something written in it.
    await makeSkill(skill("marked"), text);
    await fs.writeFile(path.join(skill("marked"), ".installed-by-kb25"), "x");
    for (const name of ["edited", "added", "own", "marked"]) {
      assert.equal(removeShippedSkill(skill(name), shipped), false, name);
      assert.equal(await exists(path.join(skill(name), "SKILL.md")), true, name);
    }

    // A link to a folder elsewhere, even one that would pass: link and folder stay.
    await makeSkill(skill("target"), text);
    await fs.mkdir(path.join(tmp.dir, "linked"));
    await fs.symlink(skill("target"), skill("linked"), "junction");
    assert.equal(removeShippedSkill(skill("linked"), shipped), false);
    assert.equal(await exists(path.join(skill("target"), "SKILL.md")), true);

    // Nothing there.
    assert.equal(removeShippedSkill(skill("nowhere"), shipped), false);
  } finally {
    await tmp.cleanup();
  }
});

const repo = path.join(import.meta.dirname, "..", "..");
const hasTags = (() => {
  try {
    execFileSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", "v0.22.0^{commit}"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

test("the installer knows the SKILL.md of every release that shipped one", { skip: !hasTags && "needs the release tags (a shallow clone has none)" }, async () => {
  const { SHIPPED_SKILLS } = await installerCommon();
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "buffer" });
  const tags = git("tag", "--list", "v*").toString().split("\n").filter(Boolean);
  const found = new Set<string>();
  for (const tag of tags) {
    for (const dir of ["app/skills/kb-page-authoring", "kb25-plugin/skills/kb-page-authoring"]) {
      const files = git("ls-tree", "-r", "--name-only", tag, "--", dir).toString().split("\n").filter(Boolean);
      if (!files.length) continue;
      // The folder an install copied held SKILL.md alone, beside the marker.
      assert.deepEqual(files, [`${dir}/SKILL.md`], tag);
      found.add(createHash("sha256").update(git("show", `${tag}:${dir}/SKILL.md`)).digest("hex"));
    }
  }
  assert.deepEqual([...found].sort(), [...SHIPPED_SKILLS].sort());
});
