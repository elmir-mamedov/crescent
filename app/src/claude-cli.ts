/**
 * The chat's Claude Code engine: the person's own `claude`, run
 * non-interactively (`claude -p`) one turn at a time.
 *
 * The first turn names the session (`--session-id`) and later turns
 * `--resume` it, so a chat thread is one Claude session that survives a
 * server restart. The kb25 MCP server is the only one attached
 * (`--strict-mcp-config`), the only built-in tools are web search and fetch,
 * and `--setting-sources project` from an empty working folder keeps the
 * person's own plugins, hooks and settings out of it — while still using
 * whatever they signed in with, which `--bare` would not. (`--safe-mode`
 * would also drop the `--mcp-config` server.)
 *
 * The MCP config and the system prompt travel as files rather than arguments:
 * a Windows `claude.cmd` has to go through cmd.exe, which mangles JSON.
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkProgram,
  findProgram,
  isEffortName,
  isModelName,
  isPlainFolder,
  isSessionId,
  programCandidates,
  removePlain,
  runQuiet,
  runToEnd,
  startProcessTurn,
  type AgentEvent,
  type TurnUsage,
  type AgentStatus,
  type AssistantBlock,
  type Engine,
  type ModelOption,
  type SpawnImpl,
  type Turn,
} from "./agent-cli.js";

/** `--permission-prompts` arrived in 2.1.259; older versions reject it. */
export const MIN_CLAUDE_VERSION = "2.1.259";

export function claudeCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home?: string
): string[] {
  return programCandidates("claude", "KB25_CLAUDE_PATH", env, platform, home);
}

export function findClaude(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return findProgram("claude", "KB25_CLAUDE_PATH", env);
}

/**
 * Whether `claude auth status` says someone is signed in. It exits 0 when
 * they are and 1 when not; the JSON's `loggedIn` decides when it parses.
 */
export function parseAuthStatus(code: number | null, stdout: string): boolean {
  try {
    const parsed = JSON.parse(stdout) as { loggedIn?: unknown };
    if (typeof parsed.loggedIn === "boolean") return parsed.loggedIn;
  } catch {
    // Older versions print text; fall back to the exit code.
  }
  return code === 0;
}

/** Find `claude` and check that it is new enough and signed in. */
export function checkClaude(env: NodeJS.ProcessEnv = process.env): Promise<AgentStatus> {
  return checkProgram({
    program: "claude",
    overrideVar: "KB25_CLAUDE_PATH",
    minimum: MIN_CLAUDE_VERSION,
    env,
    signedIn: async (found) => {
      const auth = await runQuiet(found, ["auth", "status"], 15000);
      return !!auth && parseAuthStatus(auth.code, auth.stdout);
    },
  });
}

export interface TurnFiles {
  /** JSON for `--mcp-config`: the kb25 server and nothing else. */
  mcpConfig: string;
  /** Text for `--append-system-prompt-file`. */
  systemPrompt: string;
}

/**
 * The arguments for one turn. The prompt itself goes on stdin (`turnInput`).
 * A model or effort level applies to this turn alone, so a resumed session
 * can change either. A resumed session otherwise keeps the model it last ran
 * on, so leaving the model to Claude Code there takes asking for `default`.
 */
export function turnArgs(options: {
  sessionId: string;
  resume: boolean;
  files: TurnFiles;
  model?: string;
  effort?: string;
}): string[] {
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    options.resume ? "--resume" : "--session-id",
    options.sessionId,
    "--setting-sources",
    "project",
    "--strict-mcp-config",
    "--mcp-config",
    options.files.mcpConfig,
    "--tools",
    "WebSearch,WebFetch",
    "--allowedTools",
    "mcp__kb25,WebSearch,WebFetch",
    "--permission-mode",
    "dontAsk",
    "--permission-prompts",
    "none",
    "--disable-slash-commands",
    "--append-system-prompt-file",
    options.files.systemPrompt,
    ...(options.model ? ["--model", options.model] : options.resume ? ["--model", "default"] : []),
    ...(options.effort ? ["--effort", options.effort] : []),
  ];
}

/** The `--mcp-config` document attaching kb25, run as `command args…` with `env`. */
export function mcpConfig(command: string, args: string[], env: Record<string, string>): string {
  return `${JSON.stringify({ mcpServers: { kb25: { type: "stdio", command, args, env } } }, null, 2)}\n`;
}

/**
 * The stdin of a turn: one stream-json user message. Images, each a base64
 * JPEG, and PDFs, each a base64 document titled with its name, go before the
 * text, as the API advises.
 */
export function turnInput(
  text: string,
  images: readonly string[] = [],
  documents: readonly { name: string; data: string }[] = []
): string {
  const content =
    images.length || documents.length
      ? [
          ...images.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
          ...documents.map(({ name, data }) => ({
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data },
            title: name,
          })),
          { type: "text", text },
        ]
      : text;
  return `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
}

type Json = Record<string, unknown>;

/**
 * Ask for the models the way the Agent SDK does: an `initialize` request on
 * stream-json stdin, which `claude -p` answers and then exits, with no turn
 * run and nothing sent to a model.
 */
export const MODELS_REQUEST = `${JSON.stringify({
  type: "control_request",
  request_id: "models",
  request: { subtype: "initialize" },
})}\n`;

/** The arguments for MODELS_REQUEST: a turn's isolation, minus what only a turn needs. */
export function modelsArgs(): string[] {
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--setting-sources",
    "project",
    "--strict-mcp-config",
    "--disable-slash-commands",
  ];
}

/**
 * The models in the answer to MODELS_REQUEST (2.1.302), less `default`, which
 * only stands for one of the others. Effort levels are listed only for models
 * that take one.
 */
export function parseClaudeModels(stdout: string): ModelOption[] | null {
  for (const line of stdout.split("\n")) {
    let raw: Json;
    try {
      raw = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    if (raw?.type !== "control_response") continue;
    const listed = ((raw.response as Json | undefined)?.response as Json | undefined)?.models;
    if (!Array.isArray(listed)) continue;
    return listed
      .filter((m): m is Json => {
        const value = m && typeof m === "object" ? (m as Json).value : undefined;
        return typeof value === "string" && value !== "default" && isModelName(value);
      })
      .map((m) => ({
        id: m.value as string,
        name: typeof m.displayName === "string" && m.displayName ? m.displayName : (m.value as string),
        efforts:
          m.supportsEffort === true && Array.isArray(m.supportedEffortLevels)
            ? m.supportedEffortLevels.filter((e): e is string => typeof e === "string" && isEffortName(e))
            : [],
      }));
  }
  return null;
}

/**
 * A reader for one turn's stream-json output: each line in, the events it
 * means out. Lines that are not JSON, and kinds the chat has no use for
 * (status pings, rate-limit notices, message framing), yield nothing; so does
 * anything a subagent said. Stateful, because a tool call's input arrives in
 * pieces; use a new one per turn.
 */
export function claudeReader(): (line: string) => AgentEvent[] {
  // The tool calls of the message streaming now, by block index: the input
  // so far, the fields complete in it, and where reading it picks up.
  const calls = new Map<number, { id: string; name: string; json: string; input: Record<string, unknown>; next: number }>();

  const streamEvent = (event: Json): AgentEvent[] => {
    const index = Number(event.index);
    switch (event.type) {
      case "message_start":
        calls.clear();
        return [];
      case "content_block_start": {
        const block = (event.content_block ?? {}) as Json;
        if (block.type === "thinking" || block.type === "redacted_thinking") return [{ type: "thinking" }];
        if (block.type !== "tool_use" || typeof block.id !== "string") return [];
        const call = { id: block.id, name: String(block.name ?? ""), json: "", input: {}, next: 0 };
        calls.set(index, call);
        return [{ type: "tool_call", id: call.id, name: call.name, input: {} }];
      }
      case "content_block_delta": {
        const delta = (event.delta ?? {}) as Json;
        if (delta.type === "text_delta" && typeof delta.text === "string") return [{ type: "text", text: delta.text }];
        const call = calls.get(index);
        if (!call || delta.type !== "input_json_delta" || typeof delta.partial_json !== "string") return [];
        call.json += delta.partial_json;
        const next = readFields(call.json, call.next, call.input);
        if (next === call.next) return [];
        call.next = next;
        return [{ type: "tool_call", id: call.id, name: call.name, input: { ...call.input } }];
      }
      case "content_block_stop":
        calls.delete(index);
        return [];
      default:
        return [];
    }
  };

  return (line) => {
    let raw: Json;
    try {
      raw = JSON.parse(line) as Json;
    } catch {
      return [];
    }
    if (!raw || typeof raw !== "object") return [];
    if ("parent_tool_use_id" in raw && raw.parent_tool_use_id != null) return [];
    return raw.type === "stream_event" ? streamEvent((raw.event ?? {}) as Json) : wholeEvent(raw);
  };
}

/** The events in a line that is not a piece of a message being streamed. */
function wholeEvent(raw: Json): AgentEvent[] {
  switch (raw.type) {
    case "system": {
      if (raw.subtype === "init") {
        const model = plainWord(raw.model);
        return [{ type: "init", sessionId: String(raw.session_id ?? ""), ...(model && { model }) }];
      }
      if (raw.subtype === "api_retry") {
        return [
          {
            type: "notice",
            text: `Claude is busy; trying again (${Number(raw.attempt ?? 0)} of ${Number(raw.max_retries ?? 0)})…`,
          },
        ];
      }
      return [];
    }
    case "assistant": {
      const blocks: AssistantBlock[] = [];
      for (const block of messageContent(raw)) {
        if (block.type === "text" && typeof block.text === "string") {
          blocks.push({ type: "text", text: block.text });
        } else if (block.type === "tool_use" && typeof block.id === "string") {
          const input = block.input && typeof block.input === "object" ? (block.input as Record<string, unknown>) : {};
          blocks.push({ type: "tool_use", id: block.id, name: String(block.name ?? ""), input });
        }
      }
      return blocks.length > 0 ? [{ type: "assistant", blocks }] : [];
    }
    case "user": {
      const events: AgentEvent[] = [];
      for (const block of messageContent(raw)) {
        if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
        events.push({
          type: "tool_result",
          toolUseId: block.tool_use_id,
          isError: block.is_error === true,
          text: resultText(block.content),
        });
      }
      return events;
    }
    case "result": {
      const isError = raw.is_error === true;
      const text = typeof raw.result === "string" ? raw.result : "";
      const usage = claudeUsage(raw);
      if (!isError) return [{ type: "result", isError, text, ...(usage && { usage }) }];
      const failure = claudeFailure(raw);
      return [
        {
          type: "result",
          isError,
          text: text || `Claude Code reported ${String(raw.subtype ?? "an error")}.`,
          ...(failure && { failure }),
          ...(usage && { usage }),
        },
      ];
    }
    default:
      return [];
  }
}

/**
 * What kind of failure a result reports, from its fixed fields and not its
 * text: the API's error and status (`authentication_error (401)`), else why
 * the turn ended (`error_max_turns`).
 */
function claudeFailure(raw: Json): string | undefined {
  const type = plainWord(raw.api_error_type);
  const status = typeof raw.api_error_status === "number" ? raw.api_error_status : undefined;
  if (type || status) return [type ?? "API error", status && `(${status})`].filter(Boolean).join(" ");
  const subtype = plainWord(raw.subtype);
  if (subtype && subtype !== "success") return subtype;
  const reason = plainWord(raw.terminal_reason);
  return reason && reason !== "completed" ? reason : undefined;
}

/**
 * What a turn used: its model calls and cost, and its tokens summed over
 * every model it used (`modelUsage`, which counts a side call to a smaller
 * model too), else the main model's (`usage`).
 */
function claudeUsage(raw: Json): TurnUsage | undefined {
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);
  const usage: TurnUsage = {};
  const calls = count(raw.num_turns);
  if (calls !== undefined) usage.modelCalls = calls;
  const byModel = raw.modelUsage && typeof raw.modelUsage === "object" ? Object.values(raw.modelUsage as Json) : [];
  const models = byModel.filter((m): m is Json => !!m && typeof m === "object");
  const main = (raw.usage && typeof raw.usage === "object" ? raw.usage : null) as Json | null;
  const sum = (field: string) => models.reduce((n, m) => n + (count(m[field]) ?? 0), 0);
  if (models.length) {
    usage.cachedTokens = sum("cacheReadInputTokens");
    usage.inputTokens = sum("inputTokens") + usage.cachedTokens + sum("cacheCreationInputTokens");
    usage.outputTokens = sum("outputTokens");
  } else if (main) {
    usage.cachedTokens = count(main.cache_read_input_tokens) ?? 0;
    usage.inputTokens = (count(main.input_tokens) ?? 0) + usage.cachedTokens + (count(main.cache_creation_input_tokens) ?? 0);
    usage.outputTokens = count(main.output_tokens) ?? 0;
  }
  const cost = count(raw.total_cost_usd);
  if (cost !== undefined) usage.costUsd = cost;
  return Object.keys(usage).length ? usage : undefined;
}

/** A value fit for the log as it is: a short string of word characters, dots, dashes and brackets (`claude-opus-5-5[1m]`). */
function plainWord(value: unknown): string | undefined {
  return typeof value === "string" && /^[\w.\[\]-]{1,60}$/.test(value) ? value : undefined;
}

function messageContent(raw: Json): Json[] {
  const message = raw.message as Json | undefined;
  const content = message?.content;
  return Array.isArray(content) ? (content.filter((b) => b && typeof b === "object") as Json[]) : [];
}

/** A tool result's text: a plain string, or the text blocks of a block list. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is Json => !!b && typeof b === "object" && (b as Json).type === "text")
    .map((b) => String(b.text ?? ""))
    .join("\n");
}

/**
 * Read on through a JSON object that is arriving in pieces, `json` so far:
 * from `from` (0 at first), add each field now complete to `into`, and return
 * where to pick up once more of it has arrived. A field is complete once its
 * value is; one whose value is still being written waits, so a slug or a file
 * name is never read half-written, while the long text after it is.
 */
export function readFields(json: string, from: number, into: Record<string, unknown>): number {
  let next = from;
  for (;;) {
    let i = skipSpace(json, next);
    if (json[i] !== (next === 0 ? "{" : ",")) return next;
    const keyStart = skipSpace(json, i + 1);
    const keyEnd = json[keyStart] === '"' ? stringEnd(json, keyStart) : -1;
    if (keyEnd < 0) return next;
    i = skipSpace(json, keyEnd);
    if (json[i] !== ":") return next;
    const valueStart = skipSpace(json, i + 1);
    const valueEnd = jsonValueEnd(json, valueStart);
    if (valueEnd < 0) return next;
    try {
      const key = JSON.parse(json.slice(keyStart, keyEnd)) as string;
      const value = JSON.parse(json.slice(valueStart, valueEnd)) as unknown;
      Object.defineProperty(into, key, { value, enumerable: true, writable: true, configurable: true });
    } catch {
      return next;
    }
    next = valueEnd;
  }
}

function skipSpace(json: string, i: number): number {
  while (i < json.length && " \t\n\r".includes(json[i])) i++;
  return i;
}

/** Just past the string that opens at `start`, or -1 while it is unfinished. */
function stringEnd(json: string, start: number): number {
  for (let quote = json.indexOf('"', start + 1); quote >= 0; quote = json.indexOf('"', quote + 1)) {
    let backslashes = 0;
    while (json[quote - 1 - backslashes] === "\\") backslashes++;
    if (backslashes % 2 === 0) return quote + 1;
  }
  return -1;
}

/**
 * Just past the JSON value that starts at `start`, or -1 while it is
 * unfinished. A number or a literal is finished only once something follows
 * it, since more digits may be on the way.
 */
function jsonValueEnd(json: string, start: number): number {
  const first = json[start];
  if (first === undefined) return -1;
  if (first === '"') return stringEnd(json, start);
  if (first === "{" || first === "[") {
    let depth = 0;
    for (let i = start; i < json.length; i++) {
      const c = json[i];
      if (c === '"') {
        const end = stringEnd(json, i);
        if (end < 0) return -1;
        i = end - 1;
      } else if (c === "{" || c === "[") {
        depth++;
      } else if ((c === "}" || c === "]") && --depth === 0) {
        return i + 1;
      }
    }
    return -1;
  }
  let end = start;
  while (end < json.length && !",}] \t\n\r".includes(json[end])) end++;
  return end < json.length ? end : -1;
}

export interface TurnOptions {
  claudePath: string;
  sessionId: string;
  resume: boolean;
  files: TurnFiles;
  model?: string;
  effort?: string;
  /** The working folder: empty, so no project settings or CLAUDE.md come along. */
  cwd: string;
  text: string;
  /** Base64 JPEGs to show the model with the text. */
  images?: string[];
  /** Base64 PDFs to hand the model with the text, each with its name. */
  documents?: { name: string; data: string }[];
  onEvent: (event: AgentEvent) => void;
  spawnImpl?: SpawnImpl;
}

/** Start one turn: spawn `claude`, write the prompt, stream its events. */
export function startTurn(options: TurnOptions): Turn {
  return startProcessTurn({
    command: options.claudePath,
    args: turnArgs(options),
    cwd: options.cwd,
    input: turnInput(options.text, options.images, options.documents),
    readLine: claudeReader(),
    onEvent: options.onEvent,
    spawnImpl: options.spawnImpl,
  });
}

/**
 * Claude Code's own folder: `CLAUDE_CONFIG_DIR`, else `~/.claude`. A relative
 * one is taken from `cwd`, where a turn runs, as Claude Code takes it.
 */
export function claudeConfigDir(cwd: string, env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  return path.resolve(cwd, env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"));
}

/**
 * The folder under `<config dir>/projects` that Claude Code keeps the
 * sessions run from working folder `cwd` in (2.1.302): its path with every
 * character but a letter or digit turned into `-`.
 */
export function projectFolderName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/**
 * `fsPath` with its links resolved, as far as it still exists: the real path
 * of its nearest folder that does, then the rest as given. The system may
 * have cleared a turn's folder from its temporary files since.
 */
async function realPathSoFar(fsPath: string): Promise<string> {
  try {
    return await fs.realpath(fsPath);
  } catch {
    const parent = path.dirname(fsPath);
    return parent === fsPath ? fsPath : path.join(await realPathSoFar(parent), path.basename(fsPath));
  }
}

/**
 * Delete Claude Code's logs of sessions `ids`, run from working folder `cwd`:
 * in the project folder named after `cwd`, each `<id>.jsonl`, and the `<id>/`
 * folder beside it, where a fetch saves what it got. Claude Code names that
 * folder after the real path, `/private/var/folders/…` for macOS's temporary
 * folder, so the path as given is tried as well.
 */
export async function forgetClaudeSessions(ids: readonly string[], cwd: string, configDir: string): Promise<void> {
  const sessions = ids.filter(isSessionId);
  const projects = path.join(configDir, "projects");
  if (sessions.length === 0 || !(await isPlainFolder(projects))) return;
  const folders = new Set([projectFolderName(await realPathSoFar(cwd)), projectFolderName(cwd)]);
  for (const name of folders) {
    const folder = path.join(projects, name);
    if (!(await isPlainFolder(folder))) continue;
    for (const id of sessions) {
      await removePlain(path.join(folder, `${id}.jsonl`));
      await removePlain(path.join(folder, id));
    }
  }
}

export const claudeEngine: Engine = {
  id: "claude",
  name: "Claude Code",
  check: checkClaude,
  // `opus` is Claude Code's name for its latest Opus (Opus 5.5 in 2.1.302).
  start: { models: ["opus"], effort: "xhigh" },
  async models(claudePath, dir) {
    // The turns' own folder, so the same (absent) project settings apply.
    const cwd = path.join(dir, "claude");
    await fs.mkdir(cwd, { recursive: true });
    const run = await runToEnd(claudePath, modelsArgs(), { cwd, input: MODELS_REQUEST, timeoutMs: 15000 });
    return run?.code === 0 ? parseClaudeModels(run.stdout) : null;
  },
  async startTurn(options) {
    // Its own folder: Claude Code also reads AGENTS.md files, so it must not
    // share one with an engine that keeps its instructions in one.
    const cwd = path.join(options.dir, "claude");
    await fs.mkdir(cwd, { recursive: true });
    const files = { mcpConfig: path.join(options.dir, "mcp.json"), systemPrompt: path.join(options.dir, "prompt.md") };
    await fs.writeFile(files.mcpConfig, mcpConfig(options.mcp.command, options.mcp.args, options.mcp.env));
    await fs.writeFile(files.systemPrompt, options.prompt);
    return startTurn({
      claudePath: options.path,
      sessionId: options.session.id,
      resume: options.session.resume,
      files,
      model: options.model,
      effort: options.effort,
      cwd,
      text: options.text,
      images: await Promise.all((options.images ?? []).map(async (file) => (await fs.readFile(file)).toString("base64"))),
      documents: await Promise.all(
        (options.documents ?? []).map(async ({ name, file }) => ({ name, data: (await fs.readFile(file)).toString("base64") }))
      ),
      onEvent: options.onEvent,
      spawnImpl: options.spawnImpl,
    });
  },
  // `claude -p --input-format stream-json` takes a document block (#57).
  readsDocuments: true,
  lostSession: (stderr) => /no conversation found/i.test(stderr),
  async forget(ids, dir, env = process.env) {
    const cwd = path.join(dir, "claude");
    await forgetClaudeSessions(ids, cwd, claudeConfigDir(cwd, env)).catch(() => {});
  },
};
