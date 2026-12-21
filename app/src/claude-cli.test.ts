import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { AgentEvent } from "./agent-cli.js";
import {
  claudeCandidates,
  claudeConfigDir,
  claudeReader,
  claudeEngine,
  findClaude,
  forgetClaudeSessions,
  mcpConfig,
  modelsArgs,
  MODELS_REQUEST,
  parseAuthStatus,
  parseClaudeModels,
  projectFolderName,
  readFields,
  startTurn,
  turnArgs,
  turnInput,
} from "./claude-cli.js";
import { makeTempKb, pathExists, trySymlink } from "./test-helpers.js";

const FILES = { mcpConfig: "/kb/.kb25/chat/mcp.json", systemPrompt: "/kb/.kb25/chat/prompt.md" };

// Lines as `claude -p --output-format stream-json --verbose --include-partial-messages`
// printed them (2.1.302), trimmed to the fields that matter.
const INIT = JSON.stringify({
  type: "system",
  subtype: "init",
  session_id: "s-1",
  model: "claude-opus-5-5",
  mcp_servers: [{ name: "kb25", status: "connected", source: "dynamic" }],
  tools: ["WebSearch", "mcp__kb25__kb_list_spaces"],
});
const TOOL_USE = JSON.stringify({
  type: "assistant",
  message: {
    role: "assistant",
    content: [{ type: "tool_use", id: "toolu_1", name: "mcp__kb25__kb_list_spaces", input: {} }],
  },
  parent_tool_use_id: null,
  session_id: "s-1",
});
const TOOL_RESULT = JSON.stringify({
  type: "user",
  message: {
    role: "user",
    content: [{ tool_use_id: "toolu_1", type: "tool_result", content: [{ type: "text", text: '{"spaces":[]}' }] }],
  },
  parent_tool_use_id: null,
  session_id: "s-1",
});
const DELTA = JSON.stringify({
  type: "stream_event",
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "demo" } },
  parent_tool_use_id: null,
  session_id: "s-1",
});
const RESULT = JSON.stringify({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "demo",
  session_id: "s-1",
  total_cost_usd: 0.0174,
});

/** A piece of a message as it streams, as `--include-partial-messages` prints it. */
const streamed = (event: Record<string, unknown>) =>
  JSON.stringify({ type: "stream_event", event, parent_tool_use_id: null, session_id: "s-1" });

/** The events one turn's reader makes of these lines, read in order. */
function read(...lines: string[]): AgentEvent[] {
  const reader = claudeReader();
  return lines.flatMap((line) => reader(line));
}

test("KB25_CLAUDE_PATH, when set, is the only place looked", () => {
  assert.deepEqual(claudeCandidates({ KB25_CLAUDE_PATH: "/opt/claude", PATH: "/usr/bin" }, "darwin", "/Users/a"), [
    "/opt/claude",
  ]);
});

test("PATH comes first, then the folders installers use, which a launcher's bare PATH lacks", () => {
  const found = claudeCandidates({ PATH: "/usr/bin:/bin" }, "darwin", "/Users/a");
  assert.deepEqual(found.slice(0, 6), [
    "/usr/bin/claude",
    "/bin/claude",
    "/Users/a/.local/bin/claude",
    "/Users/a/.claude/local/claude",
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ]);
});

test("on Windows both the native exe and npm's cmd shim are candidates", () => {
  const found = claudeCandidates({ Path: "C:\\bin", APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "win32", "C:\\Users\\a");
  assert.deepEqual(found, [
    "C:\\bin\\claude.exe",
    "C:\\bin\\claude.cmd",
    "C:\\Users\\a\\.local\\bin\\claude.exe",
    "C:\\Users\\a\\.local\\bin\\claude.cmd",
    "C:\\Users\\a\\.claude\\local\\claude.exe",
    "C:\\Users\\a\\.claude\\local\\claude.cmd",
    "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.exe",
    "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd",
  ]);
});

test("findClaude takes the override when it exists and reports nothing when it does not", async () => {
  const kb = await makeTempKb();
  try {
    const fake = path.join(kb.dir, "claude");
    await fs.writeFile(fake, "");
    assert.equal(await findClaude({ KB25_CLAUDE_PATH: fake }), fake);
    assert.equal(await findClaude({ KB25_CLAUDE_PATH: path.join(kb.dir, "nope") }), null);
  } finally {
    await kb.cleanup();
  }
});

test("auth status reads loggedIn, falling back to the exit code", () => {
  assert.equal(parseAuthStatus(0, '{"loggedIn": true, "authMethod": "claude.ai"}'), true);
  assert.equal(parseAuthStatus(1, '{"loggedIn": false, "authMethod": "none"}'), false);
  assert.equal(parseAuthStatus(0, "Logged in"), true);
  assert.equal(parseAuthStatus(1, "Not logged in"), false);
});

test("the first turn names the session and later turns resume it", () => {
  const first = turnArgs({ sessionId: "abc", resume: false, files: FILES });
  const later = turnArgs({ sessionId: "abc", resume: true, files: FILES });
  assert.equal(first[first.indexOf("--session-id") + 1], "abc");
  assert.equal(first.includes("--resume"), false);
  assert.equal(later[later.indexOf("--resume") + 1], "abc");
  assert.equal(later.includes("--session-id"), false);
});

test("a turn gets kb25 alone, web tools only, and no prompts or person's settings", () => {
  const args = turnArgs({ sessionId: "abc", resume: false, files: FILES });
  const value = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(value("--mcp-config"), FILES.mcpConfig);
  assert.ok(args.includes("--strict-mcp-config"));
  assert.equal(value("--tools"), "WebSearch,WebFetch");
  assert.equal(value("--allowedTools"), "mcp__kb25,WebSearch,WebFetch");
  assert.equal(value("--permission-mode"), "dontAsk");
  assert.equal(value("--permission-prompts"), "none");
  assert.equal(value("--setting-sources"), "project");
  assert.equal(value("--append-system-prompt-file"), FILES.systemPrompt);
  // --safe-mode would also drop the --mcp-config server, and --bare the sign-in.
  assert.equal(args.includes("--safe-mode"), false);
  assert.equal(args.includes("--bare"), false);
});

test("a model and effort level are passed only when chosen", () => {
  const plain = turnArgs({ sessionId: "abc", resume: false, files: FILES });
  assert.equal(plain.includes("--model"), false);
  assert.equal(plain.includes("--effort"), false);
  // A resumed session would keep the model it last ran on.
  const resumed = turnArgs({ sessionId: "abc", resume: true, files: FILES });
  assert.equal(resumed[resumed.indexOf("--model") + 1], "default");
  assert.equal(resumed.includes("--effort"), false);
  const chosen = turnArgs({ sessionId: "abc", resume: true, files: FILES, model: "sonnet[1m]", effort: "xhigh" });
  assert.equal(chosen[chosen.indexOf("--model") + 1], "sonnet[1m]");
  assert.equal(chosen[chosen.indexOf("--effort") + 1], "xhigh");
});

// The answer to MODELS_REQUEST as 2.1.302 gave it, trimmed to a few models and fields.
const ALL_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MODELS_RESPONSE = JSON.stringify({
  type: "control_response",
  response: {
    subtype: "success",
    request_id: "models",
    response: {
      models: [
        {
          value: "default",
          resolvedModel: "claude-opus-5-5",
          displayName: "Default (recommended)",
          description: "Opus 5.5 · Best for everyday, complex tasks",
          supportsEffort: true,
          supportedEffortLevels: ALL_EFFORTS,
        },
        { value: "opus", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5", supportsEffort: true, supportedEffortLevels: ALL_EFFORTS },
        { value: "fable", resolvedModel: "claude-fable-5-1", displayName: "Fable 5.1", supportsEffort: true, supportedEffortLevels: ALL_EFFORTS },
        { value: "claude-haiku-4-5-20251001", resolvedModel: "claude-haiku-4-5-20251001", displayName: "Haiku 4.5", supportsThinkingOff: true },
      ],
      claude_code_version: "2.1.302",
    },
  },
});

test("the model list leaves out `default`, and lists efforts only for models that take one", () => {
  assert.deepEqual(parseClaudeModels(`not json\n${MODELS_RESPONSE}\n`), [
    { id: "opus", name: "Opus 5.5", efforts: ALL_EFFORTS },
    { id: "fable", name: "Fable 5.1", efforts: ALL_EFFORTS },
    { id: "claude-haiku-4-5-20251001", name: "Haiku 4.5", efforts: [] },
  ]);
  assert.equal(parseClaudeModels(RESULT), null);
  assert.equal(parseClaudeModels(""), null);
});

test("a chat on Claude Code starts on its latest Opus at extra high effort", () => {
  assert.deepEqual(claudeEngine.start, { models: ["opus"], effort: "xhigh" });
});

test("the models are asked for with a turn's isolation and no turn", () => {
  const args = modelsArgs();
  assert.equal(args[args.indexOf("--setting-sources") + 1], "project");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.equal(args.includes("--mcp-config"), false);
  assert.deepEqual(JSON.parse(MODELS_REQUEST), { type: "control_request", request_id: "models", request: { subtype: "initialize" } });
});

test("the MCP config attaches one stdio server named kb25", () => {
  const parsed = JSON.parse(mcpConfig("/usr/bin/node", ["mcp.mjs"], { KB_DIR: "/kb", KB25_COMMIT_VIA: "chat" }));
  assert.deepEqual(parsed, {
    mcpServers: {
      kb25: { type: "stdio", command: "/usr/bin/node", args: ["mcp.mjs"], env: { KB_DIR: "/kb", KB25_COMMIT_VIA: "chat" } },
    },
  });
});

test("the prompt goes in as one stream-json user message", () => {
  const line = turnInput('say "hi"\nplease');
  assert.ok(line.endsWith("\n"));
  assert.deepEqual(JSON.parse(line), { type: "user", message: { role: "user", content: 'say "hi"\nplease' } });
});

test("images go in the same message, before the text, as base64 JPEGs", () => {
  assert.deepEqual(JSON.parse(turnInput("what is this?", ["AAA", "BBB"])), {
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAA" } },
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "BBB" } },
        { type: "text", text: "what is this?" },
      ],
    },
  });
});

test("feedback #57: PDFs go in the same message, after the images and before the text, as titled documents", () => {
  assert.deepEqual(JSON.parse(turnInput("summarise", ["AAA"], [{ name: "a.pdf", data: "UERG" }])), {
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAA" } },
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: "UERG" }, title: "a.pdf" },
        { type: "text", text: "summarise" },
      ],
    },
  });
});

test("stream-json lines become init, text, tool and result events", () => {
  assert.deepEqual(read(INIT), [
    { type: "init", sessionId: "s-1", model: "claude-opus-5-5" },
  ]);
  assert.deepEqual(read(DELTA), [{ type: "text", text: "demo" }]);
  assert.deepEqual(read(TOOL_USE), [
    { type: "assistant", blocks: [{ type: "tool_use", id: "toolu_1", name: "mcp__kb25__kb_list_spaces", input: {} }] },
  ]);
  assert.deepEqual(read(TOOL_RESULT), [
    { type: "tool_result", toolUseId: "toolu_1", isError: false, text: '{"spaces":[]}' },
  ]);
  assert.deepEqual(read(RESULT), [
    { type: "result", isError: false, text: "demo", usage: { costUsd: 0.0174 } },
  ]);
});

test("what a turn used is summed over every model it called, for the log", () => {
  // As Claude Code 2.1 ends a turn that also made a side call to a smaller model.
  const result = JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "done",
    num_turns: 4,
    total_cost_usd: 0.2113,
    usage: { input_tokens: 2, cache_read_input_tokens: 9000, cache_creation_input_tokens: 1000, output_tokens: 300 },
    modelUsage: {
      "claude-opus-5-5": { inputTokens: 10, outputTokens: 300, cacheReadInputTokens: 9000, cacheCreationInputTokens: 1000 },
      "claude-haiku-5-5": { inputTokens: 500, outputTokens: 20, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
    },
  });
  assert.deepEqual(read(result), [
    {
      type: "result",
      isError: false,
      text: "done",
      usage: { modelCalls: 4, cachedTokens: 9000, inputTokens: 10510, outputTokens: 320, costUsd: 0.2113 },
    },
  ]);
});

test("thinking, and a tool call as it starts and again as each field of its input is complete", () => {
  const input = (index: number, partial_json: string) =>
    streamed({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } });
  const call = (input: Record<string, unknown>): AgentEvent => ({
    type: "tool_call",
    id: "toolu_2",
    name: "mcp__kb25__kb_write_asset",
    input,
  });
  // As 2.1.334 printed them: the call's id and name come first, its input after.
  assert.deepEqual(
    read(
      streamed({ type: "message_start", message: { role: "assistant" } }),
      streamed({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }),
      streamed({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" } }),
      streamed({ type: "content_block_stop", index: 0 }),
      streamed({
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_2", name: "mcp__kb25__kb_write_asset", input: {} },
      }),
      input(1, ""),
      input(1, '{"space": "quant'),
      input(1, 'um", "na'),
      input(1, 'me": "figures/wave.svg", "content": "<svg viewBox=\\"0 0 1'),
      input(1, '0 10\\">…</svg>"}'),
      streamed({ type: "content_block_stop", index: 1 }),
      // Only a call's own block is read as its input.
      input(1, '{"space": "elsewhere"}')
    ),
    [
      { type: "thinking" },
      call({}),
      call({ space: "quantum" }),
      call({ space: "quantum", name: "figures/wave.svg" }),
      call({ space: "quantum", name: "figures/wave.svg", content: '<svg viewBox="0 0 10 10">…</svg>' }),
    ]
  );
});

test("a JSON object arriving in pieces is read a field at a time, each once it is whole", () => {
  const whole = { slug: "demo/a", limit: 12, tags: ["x", "y]"], where: { at: "}" }, text: 'say "hi" \\', last: true };
  const json = JSON.stringify(whole, null, 1);
  const into: Record<string, unknown> = {};
  let next = 0;
  const known: Record<number, string[]> = {};
  for (let n = 0; n <= json.length; n++) {
    next = readFields(json.slice(0, n), next, into);
    // Never a field half-written.
    for (const key of Object.keys(into)) assert.deepEqual(into[key], whole[key as keyof typeof whole]);
    known[n] = Object.keys(into);
  }
  assert.deepEqual(into, whole);
  // A number is whole only once something follows it.
  const twelve = json.indexOf("12") + 2;
  assert.deepEqual(known[twelve], ["slug"]);
  assert.deepEqual(known[twelve + 1], ["slug", "limit"]);
  // The short fields are known while the text after them is still arriving.
  assert.deepEqual(known[json.indexOf("say") + 3], ["slug", "limit", "tags", "where"]);
  // A field that could set a prototype is only a field.
  const odd: Record<string, unknown> = {};
  readFields('{"__proto__": {"slug": "x"}, "a": 1}', 0, odd);
  assert.deepEqual(Object.keys(odd), ["__proto__", "a"]);
  assert.equal(odd.slug, undefined);
});

test("a tool result given as a plain string, and an error result, keep their text", () => {
  const line = JSON.stringify({
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: "t", is_error: true, content: "Unknown space: x" }] },
    parent_tool_use_id: null,
  });
  assert.deepEqual(read(line), [{ type: "tool_result", toolUseId: "t", isError: true, text: "Unknown space: x" }]);
});

test("noise, framing, and subagent chatter yield nothing", () => {
  assert.deepEqual(read("Waiting for background work to finish"), []);
  assert.deepEqual(read('{"type":"rate_limit_event"}'), []);
  assert.deepEqual(read('{"type":"system","subtype":"status","status":"requesting"}'), []);
  assert.deepEqual(
    read(JSON.stringify({ type: "stream_event", event: { type: "message_stop" }, parent_tool_use_id: null })),
    []
  );
  const sub = JSON.parse(TOOL_USE);
  sub.parent_tool_use_id = "toolu_parent";
  assert.deepEqual(read(JSON.stringify(sub)), []);
});

test("a retry becomes a notice for the activity line", () => {
  const line = JSON.stringify({ type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, error: "overloaded" });
  assert.deepEqual(read(line), [{ type: "notice", text: "Claude is busy; trying again (2 of 10)…" }]);
});

test("a failed result with no text says what kind of failure it was", () => {
  const line = JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, session_id: "s-1" });
  assert.deepEqual(read(line), [
    { type: "result", isError: true, text: "Claude Code reported error_max_turns.", failure: "error_max_turns" },
  ]);
});

test("feedback #118: a failed result names its kind from the API's error, for the log", () => {
  // As Claude Code 2.1 reports a model it can't use: subtype success, the API's error beside it.
  const line = JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: true,
    terminal_reason: "api_error",
    api_error_status: 404,
    api_error_type: "not_found_error",
    result: "There's an issue with the selected model (no-such-model).",
  });
  assert.deepEqual(read(line), [
    {
      type: "result",
      isError: true,
      text: "There's an issue with the selected model (no-such-model).",
      failure: "not_found_error (404)",
    },
  ]);
  // A field that isn't a plain word is left out rather than logged.
  const odd = JSON.stringify({ type: "result", subtype: "success", is_error: true, terminal_reason: "a sentence, with spaces", result: "x" });
  assert.deepEqual(read(odd), [{ type: "result", isError: true, text: "x" }]);
});

test("a turn writes the prompt to stdin and streams the events it prints", async () => {
  // A stand-in for claude: echo the stdin message back as text, then the canned lines.
  const script = `
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const prompt = JSON.parse(input).message.content;
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  process.stdout.write(${JSON.stringify(INIT)} + "\\n");
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: prompt } }, parent_tool_use_id: null });
  process.stdout.write(${JSON.stringify(RESULT)});
});`;
  const kb = await makeTempKb();
  try {
    const seen: { command?: string; args?: string[]; cwd?: string } = {};
    const events: AgentEvent[] = [];
    const turn = startTurn({
      claudePath: "/somewhere/claude",
      sessionId: "s-1",
      resume: false,
      files: FILES,
      cwd: kb.dir,
      text: "hello there",
      onEvent: (event) => events.push(event),
      spawnImpl: (command, args, options) => {
        Object.assign(seen, { command, args, cwd: options.cwd });
        return spawn(process.execPath, ["-e", script], options);
      },
    });
    const { code } = await turn.done;
    assert.equal(code, 0);
    assert.equal(seen.command, "/somewhere/claude");
    assert.equal(seen.cwd, kb.dir);
    assert.deepEqual(
      events.map((e) => e.type),
      ["init", "text", "result"]
    );
    assert.deepEqual(events[1], { type: "text", text: "hello there" });
  } finally {
    await kb.cleanup();
  }
});

test("stopping a turn ends the process", async () => {
  const turn = startTurn({
    claudePath: "/somewhere/claude",
    sessionId: "s-1",
    resume: true,
    files: FILES,
    cwd: process.cwd(),
    text: "x",
    onEvent: () => {},
    spawnImpl: (_command, _args, options) => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], options),
  });
  setTimeout(() => turn.stop(), 100);
  const { code } = await turn.done;
  assert.notEqual(code, 0);
});

test("the engine writes the MCP config and prompt, and runs from its own empty folder", async () => {
  const kb = await makeTempKb();
  try {
    const dir = path.join(kb.dir, "work");
    await fs.mkdir(dir, { recursive: true });
    const seen: { args?: string[]; cwd?: string } = {};
    const turn = await claudeEngine.startTurn({
      path: "/somewhere/claude",
      dir,
      mcp: { command: "/usr/bin/node", args: ["mcp.mjs"], env: { KB_DIR: kb.dir, KB25_COMMIT_VIA: "chat" } },
      prompt: "Be brief.",
      session: { id: "s-1", resume: false },
      text: "hi",
      onEvent: () => {},
      spawnImpl: (_command, args, options) => {
        Object.assign(seen, { args, cwd: options.cwd });
        return spawn(process.execPath, ["-e", "process.stdin.resume(); process.stdin.on('end', () => {})"], options);
      },
    });
    await turn.done;
    assert.equal(seen.cwd, path.join(dir, "claude"));
    const value = (flag: string) => seen.args?.[seen.args.indexOf(flag) + 1] ?? "";
    assert.equal(await fs.readFile(value("--append-system-prompt-file"), "utf8"), "Be brief.");
    assert.match(await fs.readFile(value("--mcp-config"), "utf8"), /"KB25_COMMIT_VIA": "chat"/);
    assert.equal(value("--session-id"), "s-1");
  } finally {
    await kb.cleanup();
  }
});

test("Claude Code's folder is CLAUDE_CONFIG_DIR, else ~/.claude", () => {
  const cwd = path.resolve("/tmp/kb25-chat-1/claude");
  assert.equal(claudeConfigDir(cwd, {}, path.resolve("/home/ada")), path.resolve("/home/ada/.claude"));
  assert.equal(claudeConfigDir(cwd, { CLAUDE_CONFIG_DIR: path.resolve("/cfg") }, "/home/ada"), path.resolve("/cfg"));
});

test("a working folder's sessions are in a folder named after its path, every other character a dash", () => {
  assert.equal(
    projectFolderName("/private/var/folders/d9/6l7q_f6n5/T/kb25-chat-178b077b286c/claude"),
    "-private-var-folders-d9-6l7q-f6n5-T-kb25-chat-178b077b286c-claude"
  );
  assert.equal(projectFolderName("C:\\Users\\Ada Byron\\Temp\\kb25-chat-1\\claude"), "C--Users-Ada-Byron-Temp-kb25-chat-1-claude");
});

const SESSION = "0b6f3a52-6d3e-4b8e-9a51-2f6c1d9e7a10";
const OTHER_SESSION = "7734d77e-ddac-4254-8bc6-e214183b936a";

test("feedback #52: a deleted thread's Claude Code log goes, and nothing else, even once its folder is cleared", async () => {
  const kb = await makeTempKb();
  try {
    const dir = path.join(kb.dir, "work");
    const config = path.join(kb.dir, "claude-config");
    // The turn's folder is gone, as the system clears temporary files; Claude
    // Code named the project after its real path (/private/var/… on macOS).
    const project = path.join(config, "projects", projectFolderName(path.join(await fs.realpath(kb.dir), "work", "claude")));
    await fs.mkdir(path.join(project, SESSION, "tool-results"), { recursive: true });
    await fs.mkdir(path.join(project, "memory"));
    await fs.writeFile(path.join(project, `${SESSION}.jsonl`), "{}\n");
    await fs.writeFile(path.join(project, SESSION, "tool-results", "page.pdf"), "%PDF-");
    await fs.writeFile(path.join(project, `${OTHER_SESSION}.jsonl`), "{}\n");

    await claudeEngine.forget?.([SESSION, "../memory"], dir, { CLAUDE_CONFIG_DIR: config });
    assert.equal(await pathExists(path.join(project, `${SESSION}.jsonl`)), false);
    assert.equal(await pathExists(path.join(project, SESSION)), false);
    assert.equal(await pathExists(path.join(project, `${OTHER_SESSION}.jsonl`)), true);
    assert.equal(await pathExists(path.join(project, "memory")), true);

    // Nothing there to forget is no error.
    await claudeEngine.forget?.([SESSION], dir, { CLAUDE_CONFIG_DIR: path.join(kb.dir, "nowhere") });
  } finally {
    await kb.cleanup();
  }
});

test("feedback #52: forgetting a Claude Code session deletes nothing a link points to", async () => {
  const kb = await makeTempKb();
  try {
    const cwd = path.join(kb.dir, "work", "claude");
    const projects = path.join(kb.dir, "claude-config", "projects");
    const elsewhere = path.join(kb.dir, "elsewhere");
    await fs.mkdir(elsewhere, { recursive: true });
    await fs.mkdir(projects, { recursive: true });
    await fs.writeFile(path.join(elsewhere, `${SESSION}.jsonl`), "keep");
    // The project folder is a link to another folder holding a log by that name.
    if (!(await trySymlink(elsewhere, path.join(projects, projectFolderName(cwd)), "dir"))) return;
    await forgetClaudeSessions([SESSION], cwd, path.join(kb.dir, "claude-config"));
    assert.equal(await fs.readFile(path.join(elsewhere, `${SESSION}.jsonl`), "utf8"), "keep");
  } finally {
    await kb.cleanup();
  }
});

test("a resume of a session Claude no longer has counts as lost", () => {
  assert.equal(claudeEngine.lostSession("No conversation found with session ID: abc"), true);
  assert.equal(claudeEngine.lostSession("error: unknown option"), false);
});
