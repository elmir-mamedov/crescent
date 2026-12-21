/**
 * What the viewer's chat needs from an agent it runs as a program (Claude
 * Code's `claude -p`, Codex's `codex exec`): a way to find and check the
 * program, and to run one turn of a conversation as a child process whose
 * output becomes a few typed events. Each engine (claude-cli.ts,
 * codex-cli.ts) supplies its own arguments and its own reading of the output;
 * the process plumbing they share lives here.
 *
 * The program keeps each conversation in a log of its own, outside crescent,
 * which holds the text and every image shown in it. An engine knows where,
 * and deletes a thread's log when the thread is deleted (`forget`). Those
 * folders belong to the programs and change between versions, so forgetting
 * deletes only files named after the thread's sessions, never through a link,
 * and leaves whatever it does not find.
 */
import { execFile, spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import fs, { promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";

export type EngineId = "claude" | "codex";

export type AgentStatus =
  | { state: "ok"; path: string; version: string }
  | { state: "missing" }
  | { state: "signed-out"; path: string; version: string }
  | { state: "too-old"; path: string; version: string; minimum: string }
  | { state: "broken"; path: string; detail: string };

/** One thing a turn reported, reduced to what the chat shows or records. */
export type AgentEvent =
  /** The session has started (or resumed) under this id, on `model` when the engine says which. */
  | { type: "init"; sessionId: string; model?: string }
  /** A piece of the reply as it arrives; the whole of it follows in `assistant`. */
  | { type: "text"; text: string }
  /** The agent has started to think: about the question, or about what a tool returned. */
  | { type: "thinking" }
  /**
   * A tool call as far as it has arrived: sent as it starts, before its input
   * is written, and again as each field of the input is complete. The whole
   * call follows in `assistant`. An engine that learns of a call only once it
   * is whole sends just that.
   */
  | { type: "tool_call"; id: string; name: string; input: Record<string, unknown> }
  | { type: "assistant"; blocks: AssistantBlock[] }
  | { type: "tool_result"; toolUseId: string; isError: boolean; text: string }
  /** Something worth showing on the activity line that is not a tool call. */
  | { type: "notice"; text: string }
  /**
   * The turn's end, with what it used as far as the engine says. A failed one
   * may say what kind of failure it was, in the engine's own fixed terms
   * (`authentication_error (401)`), for the log, which never quotes `text`.
   */
  | { type: "result"; isError: boolean; text: string; failure?: string; usage?: TurnUsage };

/** What a turn used, for its line in the log: each part only when the engine reports it. */
export interface TurnUsage {
  /** How many times the agent called the model, which Claude Code counts as turns. */
  modelCalls?: number;
  /** Tokens read, cached ones included. */
  inputTokens?: number;
  /** Of those, the ones read from the cache. */
  cachedTokens?: number;
  outputTokens?: number;
  /** In US dollars, as the engine reckons it. */
  costUsd?: number;
}

/**
 * A tool call is named the way Claude Code names it — `mcp__kb25__<tool>`,
 * `WebSearch` — whichever engine made it, so the chat reads them one way.
 */
export type AssistantBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

export interface Turn {
  /** End the turn early. The engine keeps the conversation, so a later turn resumes it. */
  stop(): void;
  /** Settles when the process has exited. */
  done: Promise<{ code: number | null; stderr: string }>;
}

export type SpawnImpl = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

/** How to start the kb25 MCP server: `command args…` with `env`. */
export interface McpServerSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface EngineTurnOptions {
  /** The program, as `check` found it. */
  path: string;
  /**
   * A folder of the chat's own, outside the KB and any project, where the
   * engine keeps its files and working folder. Both programs read instruction
   * files (CLAUDE.md, AGENTS.md) in the folders above where they run, so a KB
   * kept inside a repository would otherwise hand them that repository's.
   */
  dir: string;
  mcp: McpServerSpec;
  /** The chat's instructions, added to the engine's own. */
  prompt: string;
  /**
   * Resume session `id`, or start a new one. An engine that lets the caller
   * name a new session uses `id` for it; one that names its own ignores it and
   * reports the id it chose in the `init` event.
   */
  session: { id: string; resume: boolean };
  /** The model and effort level to run with; the program's own default when absent. */
  model?: string;
  effort?: string;
  text: string;
  /** JPEG files to show the model with the text: copies of the images attached to it. */
  images?: string[];
  /** PDFs attached to it, each with its name, for an engine that `readsDocuments`. */
  documents?: { name: string; file: string }[];
  onEvent: (event: AgentEvent) => void;
  spawnImpl?: SpawnImpl;
}

/** A model a program offers, and the effort levels it takes (none, for some). */
export interface ModelOption {
  /** What the program takes for it: an alias such as `opus`, or a full name. */
  id: string;
  name: string;
  efforts: string[];
}

export interface Engine {
  id: EngineId;
  /** What the drawer calls it. */
  name: string;
  check(env?: NodeJS.ProcessEnv): Promise<AgentStatus>;
  /**
   * What the drawer starts on before the person picks: the first of `models`
   * the program offers, at `effort`.
   */
  start: { models: string[]; effort: string };
  /**
   * Ask the program (at `path`, as `check` found it) which models it offers
   * whoever is signed in, as it lists them, without running a turn. `dir` is
   * as for a turn. Null when it would not say.
   */
  models(path: string, dir: string): Promise<ModelOption[] | null>;
  startTurn(options: EngineTurnOptions): Promise<Turn>;
  /** Whether a turn can show the model the image at this path; every one when absent. */
  canShow?(file: string): boolean;
  /** True when a turn can hand the model a PDF whole; it can't when absent. */
  readsDocuments?: boolean;
  /** True when a resume failed because the engine no longer has the session. */
  lostSession(stderr: string): boolean;
  /**
   * Delete the program's own logs of sessions `ids`, which a deleted thread
   * leaves behind: they hold its conversation and every image shown in it.
   * `dir` is as for a turn, and the program's folders are found from `env`
   * as the program finds them. Quiet: it never throws, and leaves what it
   * cannot find or remove.
   */
  forget?(ids: readonly string[], dir: string, env?: NodeJS.ProcessEnv): Promise<void>;
}

/**
 * A model as a program takes it: an alias (`opus`), a full name
 * (`claude-opus-5-5`, `gpt-5.6-terra`), or one with a variant (`sonnet[1m]`).
 * Anything else is refused before it can reach a command line.
 */
export function isModelName(value: string): boolean {
  return /^[A-Za-z0-9][\w.:[\]-]{0,99}$/.test(value);
}

/** An effort level as a program takes it: `low`, `xhigh`, `max`. */
export function isEffortName(value: string): boolean {
  return /^[a-z]{1,20}$/.test(value);
}

/**
 * A session id as both programs make them, a UUID: a thread's own for Claude
 * Code, Codex's choice for Codex. That it is one is also the guard against
 * paths, since forgetting a session deletes files named after it.
 */
export function isSessionId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** Whether `fsPath` is a folder, and not a link to one. */
export async function isPlainFolder(fsPath: string): Promise<boolean> {
  try {
    return (await fsp.lstat(fsPath)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Delete the file or folder at `fsPath`, unless it is a link or is not there.
 * A link inside a folder goes as a link: what it points to stays. Quiet.
 */
export async function removePlain(fsPath: string): Promise<void> {
  try {
    const stat = await fsp.lstat(fsPath);
    if (stat.isFile()) await fsp.unlink(fsPath);
    else if (stat.isDirectory()) await fsp.rm(fsPath, { recursive: true, force: true });
  } catch {
    // Gone already, or not ours to remove: the thread goes regardless.
  }
}

/**
 * Where a program may be, in the order to try. A launcher-started server (the
 * app, the Start-menu shortcut) has a bare PATH, so the usual install folders
 * are listed after it. The override variable, when set, is the only candidate.
 */
export function programCandidates(
  program: string,
  overrideVar: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir()
): string[] {
  const override = env[overrideVar];
  if (override) return [override];
  const win = platform === "win32";
  const names = win ? [`${program}.exe`, `${program}.cmd`] : [program];
  const join = win ? path.win32.join : path.posix.join;
  const dirs = (env.PATH ?? env.Path ?? "").split(win ? ";" : ":").filter(Boolean);
  dirs.push(join(home, ".local", "bin"));
  if (program === "claude") dirs.push(join(home, ".claude", "local"));
  if (win) {
    if (env.APPDATA) dirs.push(join(env.APPDATA, "npm"));
  } else {
    dirs.push("/opt/homebrew/bin", "/usr/local/bin");
    dirs.push(...nvmBins(home));
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      out.push(candidate);
    }
  }
  return out;
}

/** `~/.nvm/versions/node/<v>/bin`, newest first: where `npm i -g` puts it under nvm. */
function nvmBins(home: string): string[] {
  const root = path.join(home, ".nvm", "versions", "node");
  try {
    return fs
      .readdirSync(root)
      .sort()
      .reverse()
      .map((version) => path.join(root, version, "bin"));
  } catch {
    return [];
  }
}

/** The first candidate that is a file, else (macOS/Linux) what a login shell finds. */
export async function findProgram(
  program: string,
  overrideVar: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<string | null> {
  for (const candidate of programCandidates(program, overrideVar, env)) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Not there; try the next.
    }
  }
  if (env[overrideVar] || process.platform === "win32") return null;
  const shell = env.SHELL || "/bin/sh";
  const found = await runQuiet(shell, ["-lc", `command -v ${program}`], 5000);
  const line = found?.code === 0 ? found.stdout.trim().split("\n").pop() : undefined;
  return line && path.isAbsolute(line) ? line : null;
}

/** Pull `2.1.302` out of `2.1.302 (Claude Code)` or `codex-cli 0.157.0`. */
export function parseVersion(output: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(output)?.[1] ?? null;
}

/** True when dotted version `a` is at least `b`. */
export function versionAtLeast(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/**
 * Find a program and check it: `--version` must answer with a version at
 * least `minimum`, and `signedIn` (given the program's path) must say yes.
 */
export async function checkProgram(options: {
  program: string;
  overrideVar: string;
  minimum: string;
  signedIn: (path: string) => Promise<boolean>;
  env?: NodeJS.ProcessEnv;
}): Promise<AgentStatus> {
  const found = await findProgram(options.program, options.overrideVar, options.env);
  if (!found) return { state: "missing" };
  const versionRun = await runQuiet(found, ["--version"], 15000);
  const version = versionRun?.code === 0 ? parseVersion(versionRun.stdout) : null;
  if (!version) {
    return { state: "broken", path: found, detail: (versionRun?.stderr || "no version").trim().slice(0, 300) };
  }
  if (!versionAtLeast(version, options.minimum)) {
    return { state: "too-old", path: found, version, minimum: options.minimum };
  }
  if (!(await options.signedIn(found))) return { state: "signed-out", path: found, version };
  return { state: "ok", path: found, version };
}

/**
 * Feed it stdout chunks; it calls `onLine` with each complete line, holding a
 * partial one until the rest arrives. `end()` flushes a final unterminated line.
 */
export function lineSplitter(onLine: (line: string) => void): { push(chunk: string): void; end(): void } {
  let pending = "";
  return {
    push(chunk) {
      pending += chunk;
      let newline: number;
      while ((newline = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, newline).replace(/\r$/, "");
        pending = pending.slice(newline + 1);
        if (line.trim()) onLine(line);
      }
    },
    end() {
      if (pending.trim()) onLine(pending.replace(/\r$/, ""));
      pending = "";
    },
  };
}

/**
 * Run one turn as a child process: write `input` to its stdin, hand each line
 * of its stdout to `readLine`, and pass on the events that come back.
 */
export function startProcessTurn(options: {
  command: string;
  args: string[];
  cwd: string;
  input: string;
  readLine: (line: string) => AgentEvent[];
  onEvent: (event: AgentEvent) => void;
  spawnImpl?: SpawnImpl;
}): Turn {
  const child = spawnAgent(options.command, options.args, { cwd: options.cwd }, options.spawnImpl ?? spawn);
  const splitter = lineSplitter((line) => {
    for (const event of options.readLine(line)) options.onEvent(event);
  });
  let stderr = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => splitter.push(chunk));
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    // Only the tail matters for an error message; don't let it grow unbounded.
    stderr = (stderr + chunk).slice(-4000);
  });
  child.stdin?.on("error", () => {
    // The process may exit before reading its input (a bad flag, a crash);
    // its exit code and stderr report that, not this.
  });
  child.stdin?.end(options.input);

  const done = new Promise<{ code: number | null; stderr: string }>((resolve) => {
    child.on("error", (err) => {
      stderr += `\n${err.message}`;
    });
    child.on("close", (code) => {
      splitter.end();
      resolve({ code, stderr: stderr.trim() });
    });
  });

  let stopping = false;
  return {
    done,
    stop() {
      if (stopping || child.exitCode !== null) return;
      stopping = true;
      stopProcess(child);
    },
  };
}

/**
 * SIGINT ends a turn cleanly on macOS and Linux; give it ten seconds before
 * insisting. Windows has no SIGINT for a child, so end the process tree.
 */
function stopProcess(child: ChildProcess): void {
  if (process.platform === "win32") {
    if (child.pid) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
    return;
  }
  child.kill("SIGINT");
  const timer = setTimeout(() => {
    if (child.exitCode === null) child.kill("SIGTERM");
  }, 10_000);
  timer.unref();
  child.once("close", () => clearTimeout(timer));
}

/** A Windows `.cmd` shim (an npm install) only runs through a shell. */
function isShim(command: string): boolean {
  return process.platform === "win32" && /\.(cmd|bat)$/i.test(command);
}

/**
 * Spawn the program. Through a shell, the arguments are joined with spaces,
 * so quote any that need it.
 */
function spawnAgent(command: string, args: string[], options: SpawnOptions, spawnImpl: SpawnImpl): ChildProcess {
  const env = { ...process.env, ...options.env };
  if (!isShim(command)) return spawnImpl(command, args, { ...options, env, windowsHide: true });
  const quote = (a: string) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
  return spawnImpl([command, ...args].map(quote).join(" "), [], { ...options, env, shell: true, windowsHide: true });
}

/**
 * Run a program to the end with `input` on its stdin: its exit code and
 * output, or null when it could not start or timed out. Unlike runQuiet, it
 * takes input, and its output may run past exec's 1 MB.
 */
export function runToEnd(
  command: string,
  args: string[],
  options: { cwd?: string; input?: string; timeoutMs: number; spawnImpl?: SpawnImpl }
): Promise<{ code: number | null; stdout: string; stderr: string } | null> {
  return new Promise((resolve) => {
    const child = spawnAgent(command, args, { cwd: options.cwd }, options.spawnImpl ?? spawn);
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, options.timeoutMs);
    let settled = false;
    function finish(value: { code: number | null; stdout: string; stderr: string } | null) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    }
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => (stdout += chunk));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-4000)));
    child.stdin?.on("error", () => {
      // It may exit without reading its input; its exit code says what happened.
    });
    child.stdin?.end(options.input ?? "");
    child.on("error", () => finish(null));
    child.on("close", (code) => finish({ code, stdout, stderr }));
  });
}

/** Run a short command; its exit code and output, or null when it could not start or timed out. */
export function runQuiet(
  command: string,
  args: string[],
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string } | null> {
  return new Promise((resolve) => {
    const shim = isShim(command);
    const quote = (a: string) => (/[\s"]/.test(a) ? `"${a}"` : a);
    const file = shim ? [command, ...args].map(quote).join(" ") : command;
    execFile(
      file,
      shim ? [] : args,
      { timeout: timeoutMs, shell: shim, windowsHide: true, encoding: "utf8" },
      (err, stdout, stderr) => {
        if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return resolve(null);
        if (err && (err as { killed?: boolean }).killed) return resolve(null);
        const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}
