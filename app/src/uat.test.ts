import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { promises as fs, existsSync, realpathSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { sameDir } from "./dev-kb.js";
import { git, makeTempKb } from "./test-helpers.js";

type Connector = { command: string; args: string[]; env?: Record<string, string> };

/** scripts/uat.mjs, plain JS outside tsc's reach, loaded by URL. */
async function uat() {
  const url = new URL("../scripts/uat.mjs", import.meta.url).href;
  return (await import(url)) as {
    mainCheckout(from: string): string;
    uatConnector(mainApp: string, node: string, kbDir: string): Connector;
    installedConnector(home: string): Connector;
    namesUatServer(current: unknown, mainApp: string): boolean;
    setClaudeAppConnector(file: string, entry: Connector, replaces?: (current: unknown) => boolean): string;
    startScript(options: { mainApp: string; node: string; kbDir: string; port?: number; log?: string }): string;
  };
}

const mainApp = path.join(path.sep, "dev", "Flux", "app");
const home = path.join(path.sep, "KB25");

test("uat: install points the Claude app's crescent connector at main and keeps the rest", async () => {
  const { uatConnector, installedConnector, setClaudeAppConnector } = await uat();
  const tmp = await makeTempKb();
  try {
    const file = path.join(tmp.dir, "claude_desktop_config.json");
    const other = { command: "other-server" };
    await fs.writeFile(
      file,
      JSON.stringify({ globalShortcut: "Alt+Space", mcpServers: { crescent: installedConnector(home), other } })
    );
    const entry = uatConnector(mainApp, path.join(home, "node", "bin", "node"), "/Users/me/Crescent");

    assert.equal(setClaudeAppConnector(file, entry), "set");
    const config = JSON.parse(await fs.readFile(file, "utf8"));
    assert.deepEqual(config.mcpServers.crescent, entry);
    assert.deepEqual(config.mcpServers.other, other);
    assert.equal(config.globalShortcut, "Alt+Space");
    assert.equal(setClaudeAppConnector(file, entry), "unchanged");
  } finally {
    await tmp.cleanup();
  }
});

test("uat: uninstall gives the connector back only where UAT set it", async () => {
  const { uatConnector, installedConnector, namesUatServer, setClaudeAppConnector } = await uat();
  const tmp = await makeTempKb();
  try {
    const file = path.join(tmp.dir, "claude_desktop_config.json");
    const installed = installedConnector(home);
    const ours = (current: unknown) => namesUatServer(current, mainApp);
    const write = (crescent?: Connector) => fs.writeFile(file, JSON.stringify({ mcpServers: crescent ? { crescent } : {} }));
    const read = async () => JSON.parse(await fs.readFile(file, "utf8")).mcpServers.crescent;

    await write(uatConnector(mainApp, "node", "/Users/me/Crescent"));
    assert.equal(setClaudeAppConnector(file, installed, ours), "set");
    assert.deepEqual(await read(), installed);

    // A worktree's server, set by hand for a hand test, is not UAT's to undo.
    const worktrees = uatConnector(path.join(path.sep, "wt", "app"), "node", "/wt/kb");
    await write(worktrees);
    assert.equal(setClaudeAppConnector(file, installed, ours), "kept");
    assert.deepEqual(await read(), worktrees);

    await write();
    assert.equal(setClaudeAppConnector(file, installed, ours), "kept");
    assert.equal(await read(), undefined);

    // What `claude mcp get` prints for each.
    assert.ok(namesUatServer(`crescent:\n  Args: ${uatConnector(mainApp, "node", "/kb").args.join(" ")}`, mainApp));
    assert.ok(!namesUatServer(`crescent:\n  Args: ${installed.args.join(" ")}`, mainApp));
  } finally {
    await tmp.cleanup();
  }
});

test("uat: a Claude app settings file that isn't JSON is left alone", async () => {
  const { uatConnector, setClaudeAppConnector } = await uat();
  const tmp = await makeTempKb();
  try {
    const file = path.join(tmp.dir, "claude_desktop_config.json");
    await fs.writeFile(file, "{ not json");
    assert.equal(setClaudeAppConnector(file, uatConnector(mainApp, "node", "/kb")), "unreadable");
    assert.equal(await fs.readFile(file, "utf8"), "{ not json");
  } finally {
    await tmp.cleanup();
  }
});

test("uat: the main checkout is found from a linked worktree, and only on main", async () => {
  const { mainCheckout } = await uat();
  const tmp = await makeTempKb();
  try {
    const root = path.join(tmp.dir, "Flux");
    await fs.mkdir(root);
    await git(root, "init", "-q", "-b", "main");
    await git(root, "commit", "-q", "--allow-empty", "-m", "start");
    const worktree = path.join(tmp.dir, "feature");
    await git(root, "worktree", "add", "-q", "-b", "feature", worktree);

    // The same folder, however git spells it (Windows may give a short 8.3 name).
    assert.ok(sameDir(path.dirname(mainCheckout(worktree)), root));
    assert.equal(path.basename(mainCheckout(worktree)), "app");

    await git(root, "switch", "-q", "-c", "other");
    assert.throws(() => mainCheckout(worktree), /has other checked out rather than main/);
  } finally {
    await tmp.cleanup();
  }
});

/** A port nothing is listening on now. */
async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test(
  "uat: the app starts main's server on the installed copy's KB, on its own port, with sign-in off",
  { skip: process.platform === "win32" && "crescent UAT is a macOS app" },
  async () => {
    const { startScript } = await uat();
    const tmp = await makeTempKb();
    try {
      // A "server" that answers on PORT, then records where and with what it ran.
      const app = path.join(tmp.dir, "app");
      const seen = path.join(tmp.dir, "seen.json");
      await fs.mkdir(path.join(app, "node_modules", "tsx", "dist"), { recursive: true });
      await fs.writeFile(
        path.join(app, "node_modules", "tsx", "dist", "cli.mjs"),
        `import fs from "node:fs";
import http from "node:http";
const keys = ["KB_DIR", "KB25_DEV_REAL_KB", "KB25_DESKTOP", "HOST", "PORT", "AUTH_DISABLED"];
const env = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ env, cwd: process.cwd(), argv: process.argv.slice(2) }));
const server = http.createServer((req, res) => res.end("ok")).listen(Number(process.env.PORT), "localhost");
setTimeout(() => server.close(), 3000);
`
      );
      const kbDir = path.join(tmp.dir, "Crescent");
      const port = await freePort();
      const script = startScript({ mainApp: app, node: process.execPath, kbDir, port, log: path.join(tmp.dir, "uat.log") });

      const printed = execFileSync("/bin/sh", ["-c", script], { encoding: "utf8", timeout: 20_000 });
      assert.equal(printed.trim(), `http://localhost:${port}`);
      const ran = JSON.parse(await fs.readFile(seen, "utf8"));
      assert.deepEqual(ran.env, {
        KB_DIR: kbDir,
        KB25_DEV_REAL_KB: "1",
        KB25_DESKTOP: "1",
        HOST: "localhost",
        PORT: String(port),
        AUTH_DISABLED: "1",
      });
      assert.equal(realpathSync(ran.cwd), realpathSync(app));
      assert.deepEqual(ran.argv, ["src/server.ts"]);

      // Once it answers, opening the app again only prints the address.
      await fs.rm(seen);
      execFileSync("/bin/sh", ["-c", script], { encoding: "utf8", timeout: 20_000 });
      assert.ok(!existsSync(seen));
    } finally {
      await tmp.cleanup();
    }
  }
);
