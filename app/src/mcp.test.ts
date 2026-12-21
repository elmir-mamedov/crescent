import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempKb } from "./test-helpers.js";

test("feedback #62: the MCP server introduces itself as crescent, with its icon", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        // Its own KB, and no per-user settings file to read another from.
        env: { KB_DIR: kb.dir, XDG_CONFIG_HOME: kb.dir },
        stderr: "ignore",
      })
    );
    const info = client.getServerVersion();
    assert.equal(info?.name, "crescent");
    assert.equal(info?.title, "crescent");
    assert.deepEqual(
      info?.icons?.map((icon) => icon.sizes),
      [["64x64"], ["192x192"]]
    );
    for (const icon of info?.icons ?? []) {
      assert.equal(icon.mimeType, "image/png");
      // A PNG's signature, base64-encoded.
      assert.match(icon.src, /^data:image\/png;base64,iVBORw0KGgo/);
    }
    // What tells the person's Claude that "crescent" means these tools.
    assert.match(client.getInstructions() ?? "", /^crescent is the person's knowledge base app/);
  } finally {
    await client.close();
    await kb.cleanup();
  }
});

test("the instructions and every tool's description fit in what Claude Code passes on", async () => {
  // Claude Code 2.1.325 cuts a local server's instructions, and each tool's
  // description, at 4,096 characters, without a word to the agent: a rule past
  // that never reached it. See the note on the server in mcp.ts.
  const LIMIT = 4096;
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: { KB_DIR: kb.dir, XDG_CONFIG_HOME: kb.dir },
        stderr: "ignore",
      })
    );
    const instructions = client.getInstructions() ?? "";
    assert.ok(instructions.length <= LIMIT, `the instructions are ${instructions.length} characters, over ${LIMIT}`);
    const { tools } = await client.listTools();
    assert.ok(tools.length > 0);
    for (const tool of tools) {
      const length = tool.description?.length ?? 0;
      assert.ok(length <= LIMIT, `${tool.name}'s description is ${length} characters, over ${LIMIT}`);
    }
  } finally {
    await client.close();
    await kb.cleanup();
  }
});

/** The token a read_me result hands out. */
function readMeToken(result: { text: string }): string {
  const token = /Your token is `([^`]+)`/.exec(result.text)?.[1];
  assert.ok(token, result.text.slice(0, 200));
  return token;
}

test("feedback #34: read_me comes before every other tool, which refuses without its token", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    return { isError: !!result.isError, text: result.content[0]?.text ?? "" };
  };
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: { KB_DIR: kb.dir, XDG_CONFIG_HOME: kb.dir },
        stderr: "ignore",
      })
    );
    // What an agent sees before its first call sends it to read_me.
    assert.match(client.getInstructions() ?? "", /Before you use any other crescent tool, call read_me/);
    const { tools } = await client.listTools();
    const readMe = tools.find((tool) => tool.name === "read_me");
    assert.match(readMe?.description ?? "", /^Call this first, before any other crescent tool/);
    assert.ok(!readMe?.inputSchema.required?.includes("i_have_seen_read_me"));
    for (const tool of tools.filter((tool) => tool.name !== "read_me")) {
      assert.ok(tool.inputSchema.required?.includes("i_have_seen_read_me"), `${tool.name} does not require the token`);
    }

    // Without the token, or with a made-up one, a tool does nothing but say to read the guide.
    const none = await call("kb_list_spaces", {});
    assert.equal(none.isError, true);
    assert.match(none.text, /Call read_me first/);
    const guessed = await call("kb_list_spaces", { i_have_seen_read_me: "guess" });
    assert.equal(guessed.isError, true);
    assert.match(guessed.text, /Call read_me again/);

    // The first read gives the core and the token, which then opens every tool.
    const first = await call("read_me", {});
    assert.equal(first.isError, false);
    assert.match(first.text, /^# crescent: how to work here/);
    assert.match(first.text, /## Space instructions/);
    const token = readMeToken(first);
    assert.equal((await call("kb_list_spaces", { i_have_seen_read_me: token })).isError, false);

    // A module, asked for with the token, comes without the core again.
    const modules = await call("read_me", { modules: ["math", "figures"], i_have_seen_read_me: token });
    assert.doesNotMatch(modules.text, /## Space instructions/);
    assert.match(modules.text, /# Module: math[\s\S]*# Module: figures/);
    assert.equal(readMeToken(modules), token);
  } finally {
    await client.close();
    await kb.cleanup();
  }
});

test("feedback #118: a tool call that is refused is logged by tool, caller and reason, never its arguments", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
    cwd: path.join(import.meta.dirname, ".."),
    env: { KB_DIR: kb.dir, XDG_CONFIG_HOME: kb.dir },
    // A checkout's server logs on stderr, an installed one's in kb25.log.
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const exited = new Promise((resolve) => transport.stderr?.on("end", resolve));
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  try {
    await client.connect(transport);
    // Refused by the SDK, before any tool runs: no token, and an argument of the wrong kind.
    await call("kb_get_page", { slug: "private-plans" });
    const token = readMeToken({ text: (await call("read_me", {})).content[0].text });
    await call("kb_get_page", { slug: 42, i_have_seen_read_me: token });
    // Refused by crescent: an old token, and a page that isn't there.
    await call("kb_get_page", { slug: "private-plans", i_have_seen_read_me: "old" });
    assert.equal((await call("kb_get_page", { slug: "private-plans", i_have_seen_read_me: token })).isError, true);
    // A call that works writes nothing.
    assert.equal((await call("kb_list_spaces", { i_have_seen_read_me: token })).isError, undefined);
  } finally {
    await client.close();
    await exited;
    await kb.cleanup();
  }

  const lines = stderr.split("\n").filter((line) => / (WARN|ERROR) /.test(line));
  assert.deepEqual(
    lines.map((line) => line.replace(/^\S+ /, "")),
    [
      "WARN mcp checkout a call to kb_get_page from mcp.test was refused: no read_me token",
      "WARN mcp checkout a call to kb_get_page from mcp.test was refused: arguments the tool doesn't take",
      "WARN mcp checkout a call to kb_get_page from mcp.test was refused: an old read_me token",
      "WARN mcp checkout a call to kb_get_page from mcp.test was refused: page not found",
    ]
  );
  assert.doesNotMatch(stderr, /private-plans/);
});

test("a chat thread keeps its read_me token across turns, until the guide changes", async () => {
  const { threadReadMeToken } = await import("./read-me.js");
  assert.equal(threadReadMeToken("thread-a"), threadReadMeToken("thread-a"));
  assert.notEqual(threadReadMeToken("thread-a"), threadReadMeToken("thread-b"));
});

test("feedback #75: a chat turn writes with the instructions token an earlier turn was given", async () => {
  const { threadInstructionsNonce } = await import("./space-instructions.js");
  const kb = await makeTempKb();
  const README = "thread-read-me";
  // A turn's server, as the chat starts one: the thread's tokens, or none.
  const start = async (thread: boolean) => {
    const client = new Client({ name: "mcp.test", version: "0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: {
          KB_DIR: kb.dir,
          XDG_CONFIG_HOME: kb.dir,
          HOME: kb.dir,
          PATH: process.env.PATH ?? "",
          GIT_AUTHOR_NAME: "KB25 Test",
          GIT_AUTHOR_EMAIL: "test@kb25.local",
          GIT_COMMITTER_NAME: "KB25 Test",
          GIT_COMMITTER_EMAIL: "test@kb25.local",
          KB25_READ_ME_TOKEN: README,
          ...(thread && { KB25_INSTRUCTIONS_NONCE: threadInstructionsNonce("thread-a") }),
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        },
        stderr: "ignore",
      })
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = (await client.callTool({ name, arguments: { ...args, i_have_seen_read_me: README } })) as {
        isError?: boolean;
        content: { type: string; text: string }[];
      };
      return { isError: !!result.isError, text: result.content[0]?.text ?? "" };
    };
    return { call, close: () => client.close() };
  };
  const svg = (n: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="${n}"/></svg>\n`;
  const instructions = path.join(kb.dir, "physics", "_instructions.md");
  try {
    const first = await start(true);
    let token = "";
    try {
      assert.equal((await first.call("kb_create_space", { title: "Physics" })).isError, false);
      await fs.writeFile(instructions, "---\ntitle: Space instructions\n---\nLabel every axis.\n");
      const read = await first.call("kb_get_space_instructions", { space: "physics" });
      token = JSON.parse(read.text).token;
      assert.ok(token, read.text);
    } finally {
      await first.close();
    }

    const second = await start(true);
    try {
      const write = (n: number) =>
        second.call("kb_write_asset", { space: "physics", name: `dot-${n}.svg`, content: svg(n), spaceInstructionsToken: token });
      const written = await write(1);
      assert.equal(written.isError, false, written.text);
      // Out of date only once someone has edited the instructions.
      await fs.writeFile(instructions, "---\ntitle: Space instructions\n---\nLabel every axis, with units.\n");
      const edited = await write(2);
      assert.equal(edited.isError, true);
      assert.match(edited.text, /^The spaceInstructionsToken for "physics" is out of date/);
    } finally {
      await second.close();
    }

    // A server that is not the thread's never gave the token out, and says so.
    const elsewhere = await start(false);
    try {
      const refused = await elsewhere.call("kb_write_asset", { space: "physics", name: "dot-3.svg", content: svg(3), spaceInstructionsToken: token });
      assert.equal(refused.isError, true);
      assert.match(refused.text, /^The spaceInstructionsToken you passed is not one crescent gave out for "physics"/);
    } finally {
      await elsewhere.close();
    }
  } finally {
    await kb.cleanup();
  }
});

test("read_me's pages module sets a default register", async () => {
  const { readMe, PROSE_STYLE } = await import("./read-me.js");
  const pages = readMe({ modules: ["pages"], withCore: false, token: "t", via: "mcp" });
  assert.ok(pages.includes(`- ${PROSE_STYLE}\n`));
  // The term alone reads several ways, so the rule says what it asks for.
  assert.match(PROSE_STYLE, /semi-formal register/);
  assert.match(PROSE_STYLE, /define a term where it first appears/);
  // The core says the module has it, so an agent knows to load it.
  const core = readMe({ modules: [], withCore: true, token: "t", via: "mcp" });
  assert.match(core, /`pages`: [^\n]*the register to write it in/);
});

test("feedback #91: read_me has a diagram drawn as an SVG, and in Mermaid only when asked", async () => {
  // Mermaid still renders, for the person who asks for it and the pages that
  // have it; it is no longer what an agent reaches for first.
  const { readMe } = await import("./read-me.js");
  const figures = readMe({ modules: ["figures"], withCore: false, token: "t", via: "mcp" });
  assert.match(figures, /An SVG drawing, for a still figure: a flowchart/);
  assert.match(figures, /write one only when the person asks for Mermaid by name, or the space's instructions do/);
  assert.match(figures, /already draws in Mermaid stays in Mermaid/);
  assert.doesNotMatch(figures, /^\d+\. A ```mermaid/m);
});

test("feedback #76: a page write puts its math into $…$ and refuses math that won't render", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  let token = "";
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: { ...args, i_have_seen_read_me: token } })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    return { isError: !!result.isError, text: result.content[0]?.text ?? "" };
  };
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        // git, and an identity to commit with, and nothing else of this machine's.
        env: {
          KB_DIR: kb.dir,
          XDG_CONFIG_HOME: kb.dir,
          HOME: kb.dir,
          PATH: process.env.PATH ?? "",
          GIT_AUTHOR_NAME: "KB25 Test",
          GIT_AUTHOR_EMAIL: "test@kb25.local",
          GIT_COMMITTER_NAME: "KB25 Test",
          GIT_COMMITTER_EMAIL: "test@kb25.local",
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        },
        stderr: "ignore",
      })
    );
    token = readMeToken(await call("read_me", {}));
    assert.equal((await call("kb_create_space", { title: "Math" })).isError, false);

    const created = await call("kb_create_page", {
      parent: "math",
      title: "Heat",
      body: String.raw`At \\(780^\\circ\\mathrm C\\), and \(T\) in kelvin.` + "\n",
    });
    assert.equal(created.isError, false, created.text);
    assert.match(JSON.parse(created.text).mathConverted, /^Converted 2 formulas/);
    const file = path.join(kb.dir, "math", "heat.md");
    assert.match(await fs.readFile(file, "utf8"), /At \$780\^\\circ\\mathrm C\$, and \$T\$ in kelvin\./);

    const refused = await call("kb_create_page", { parent: "math", title: "Broken", body: "Bad $\\frac{a}{b$.\n" });
    assert.equal(refused.isError, true);
    assert.match(refused.text, /^Not saved: math would not render in one place on this page\./);
    assert.match(refused.text, /- line 1, `\\frac\{a\}\{b`/);
    await assert.rejects(fs.access(path.join(kb.dir, "math", "broken.md")));

    // An update converts too, counting lines from the top of what it was sent.
    const raw = await fs.readFile(file, "utf8");
    const updated = await call("kb_update_page", {
      slug: "math/heat",
      markdown: raw + "\nAnd \\[ Q = mc\\,\\Delta T \\] too.\n",
    });
    assert.equal(updated.isError, false, updated.text);
    assert.match(JSON.parse(updated.text).mathConverted, /1 × \\\[…\\\] → \$\$…\$\$/);
    assert.match(await fs.readFile(file, "utf8"), /And \$\$ Q = mc\\,\\Delta T \$\$ too\./);

    const lines = (raw + "\n").split("\n").length;
    const broken = await call("kb_update_page", { slug: "math/heat", markdown: raw + "\nThen $\\frac{1}{2$.\n" });
    assert.equal(broken.isError, true);
    assert.match(broken.text, new RegExp(`- line ${lines}, `));
  } finally {
    await client.close();
    await kb.cleanup();
  }
});

test("feedback #135: the archive is out of the everyday tools' sight, and has tools of its own", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  const README = "archive-read-me";
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: { ...args, i_have_seen_read_me: README } })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    return { isError: !!result.isError, text: result.content[0]?.text ?? "" };
  };
  const json = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    assert.equal(result.isError, false, `${name}: ${result.text}`);
    return JSON.parse(result.text);
  };
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: {
          KB_DIR: kb.dir,
          XDG_CONFIG_HOME: kb.dir,
          HOME: kb.dir,
          PATH: process.env.PATH ?? "",
          GIT_AUTHOR_NAME: "KB25 Test",
          GIT_AUTHOR_EMAIL: "test@kb25.local",
          GIT_COMMITTER_NAME: "KB25 Test",
          GIT_COMMITTER_EMAIL: "test@kb25.local",
          KB25_READ_ME_TOKEN: README,
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        },
        stderr: "ignore",
      })
    );
    await json("kb_create_space", { title: "Docs" });
    const old = await json("kb_create_page", { parent: "docs", title: "Old", body: "The retired design, zebra.\n" });
    await json("kb_create_page", { parent: "docs", title: "Current", body: `Replaces [[id:${old.id}]]. Zebra.\n` });
    await json("kb_archive_page", { slug: "docs/old" });

    // No everyday tool can be asked to widen into the archive.
    const { tools } = await client.listTools();
    for (const name of ["kb_list_spaces", "kb_list_pages", "kb_search", "kb_list_notes", "kb_get_page"]) {
      const tool = tools.find((t) => t.name === name);
      assert.ok(tool, name);
      assert.ok(!("filter" in (tool.inputSchema.properties ?? {})), `${name} still takes a filter`);
    }
    const listed = await json("kb_list_pages", { space: "docs" });
    assert.deepEqual(listed.pages.map((page: { slug: string }) => page.slug), ["docs/current"]);
    assert.ok(!("archived" in listed.pages[0]));
    const found = await json("kb_search", { query: "zebra" });
    assert.deepEqual(found.matches.map((match: { slug: string }) => match.slug), ["docs/current"]);

    // A link into the archive says so, and leads nowhere from here.
    const current = await json("kb_get_page", { slug: "docs/current" });
    assert.deepEqual(current.archivedLinks, [{ slug: "docs/old", title: "Old" }]);
    for (const format of ["parsed", "raw"]) {
      const refused = await call("kb_get_page", { slug: "docs/old", format });
      assert.equal(refused.isError, true);
      assert.match(refused.text, /^Not read: docs\/old is in the archive\./);
      assert.match(refused.text, /read_me's `archive` module and read it with kb_get_archived_page/);
    }
    await assert.rejects(client.readResource({ uri: "kb://page/docs/old" }), /in the archive/);

    // The archive's own tools reach it, and only it.
    const archive = await json("kb_list_archive", { space: "docs" });
    assert.deepEqual(
      archive.pages.map((page: { slug: string; archived?: boolean }) => [page.slug, page.archived]),
      [["docs/old", true]]
    );
    const archivedHits = await json("kb_search_archive", { query: "zebra" });
    assert.deepEqual(archivedHits.matches.map((match: { slug: string }) => match.slug), ["docs/old"]);
    const page = await json("kb_get_archived_page", { slug: "docs/old" });
    assert.match(page.body, /The retired design/);
    assert.ok(!("archivedLinks" in page));
    const live = await call("kb_get_archived_page", { slug: "docs/current" });
    assert.equal(live.isError, true);
    assert.match(live.text, /^docs\/current is not in the archive: read it with kb_get_page\./);

    // read_me says when that is, in the core and in a module of its own.
    const first = (await client.callTool({ name: "read_me", arguments: {} })) as { content: { text: string }[] };
    const core = first.content[0].text;
    assert.match(core, /## The archive[\s\S]*never to widen a search that came up short/);
    const module = (await call("read_me", { modules: ["archive"] })).text;
    assert.match(module, /# Module: archive/);
    assert.match(module, /kb_get_archived_page reads a page in it/);
  } finally {
    await client.close();
    await kb.cleanup();
  }
});

test("the pages an MCP server writes count toward the usage statistics, as the chat's when the chat started it, and so do its refusals", async () => {
  const kb = await makeTempKb();
  // A person who said yes to statistics, in a checkout that has somewhere to send them.
  await fs.mkdir(path.join(kb.dir, ".kb25"), { recursive: true });
  await fs.writeFile(path.join(kb.dir, ".kb25", "telemetry.json"), JSON.stringify({ choice: "yes" }));
  const README = "usage-read-me";
  const write = async (via: string | null, title: string) => {
    const client = new Client({ name: "mcp.test", version: "0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: {
          KB_DIR: kb.dir,
          XDG_CONFIG_HOME: kb.dir,
          HOME: kb.dir,
          PATH: process.env.PATH ?? "",
          GIT_AUTHOR_NAME: "KB25 Test",
          GIT_AUTHOR_EMAIL: "test@kb25.local",
          GIT_COMMITTER_NAME: "KB25 Test",
          GIT_COMMITTER_EMAIL: "test@kb25.local",
          KB25_READ_ME_TOKEN: README,
          KB25_TELEMETRY_URL: "https://collector.test/ping",
          ...(via && { KB25_COMMIT_VIA: via }),
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        },
        stderr: "ignore",
      })
    );
    try {
      const call = (name: string, args: Record<string, unknown>) =>
        client.callTool({ name, arguments: { ...args, i_have_seen_read_me: README } }) as Promise<{ isError?: boolean }>;
      if (!via) assert.ok(!(await call("kb_create_space", { title: "Notes" })).isError);
      assert.ok(!(await call("kb_create_page", { parent: "notes", title, body: "Text.\n" })).isError);
      if (!via) assert.ok((await call("kb_get_page", { slug: "notes/nowhere" })).isError);
    } finally {
      await client.close();
    }
  };
  try {
    await write(null, "From Claude Code");
    await write("chat", "From the chat");
    // One file a UTC day: two, should the test run across midnight.
    const days = path.join(kb.dir, ".kb25", "telemetry-days");
    const files = (await fs.readdir(days)).sort();
    const text = (await Promise.all(files.map((file) => fs.readFile(path.join(days, file), "utf8")))).join("");
    assert.deepEqual(
      text.trim().split("\n").map((line) => line.split(" ")[0]),
      ["mcp", "mcpRefused", "chat"]
    );
  } finally {
    await kb.cleanup();
  }
});

test("feedback #43: write-up and write-up-off are prompts the person runs, not tools", async () => {
  const kb = await makeTempKb();
  const client = new Client({ name: "mcp.test", version: "0" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["--import", "tsx", path.join(import.meta.dirname, "mcp.ts")],
        cwd: path.join(import.meta.dirname, ".."),
        env: { KB_DIR: kb.dir, XDG_CONFIG_HOME: kb.dir },
        stderr: "ignore",
      })
    );
    const { prompts } = await client.listPrompts();
    const writeUp = prompts.find((prompt) => prompt.name === "write-up");
    const writeUpOff = prompts.find((prompt) => prompt.name === "write-up-off");
    assert.ok(writeUp && writeUpOff, prompts.map((prompt) => prompt.name).join(", "));
    // Claude Code passes one word per argument, so the topic must be optional:
    // the command run bare is how write-up is used there.
    assert.deepEqual(
      writeUp.arguments?.map((arg) => [arg.name, arg.required ?? false]),
      [["topic", false]]
    );
    assert.equal(writeUpOff.arguments?.length ?? 0, 0);
    for (const prompt of [writeUp, writeUpOff]) {
      assert.ok((prompt.description?.length ?? 0) <= 4096, `${prompt.name}'s description is too long`);
    }

    // The model must not be able to call them: they are not among the tools.
    const { tools } = await client.listTools();
    assert.ok(!tools.some((tool) => tool.name.startsWith("write-up")));

    const text = (result: Awaited<ReturnType<typeof client.getPrompt>>): string => {
      assert.equal(result.messages.length, 1);
      assert.equal(result.messages[0].role, "user");
      const content = result.messages[0].content;
      assert.equal(content.type, "text");
      return content.type === "text" ? content.text : "";
    };

    // With a topic, that topic, whole, is written up, and the agent is sent
    // to read_me's pages module for how.
    const topic = "what is a user-assigned managed identity?";
    const once = text(await client.getPrompt({ name: "write-up", arguments: { topic } }));
    assert.ok(once.includes(topic), once);
    assert.match(once, /instead of answering in the chat/);
    assert.match(once, /read_me with the `pages` module/);
    assert.doesNotMatch(once, /From now on/);

    // Without one, or with only spaces, it holds for the rest of the conversation.
    for (const args of [{}, { topic: "  " }] as Record<string, string>[]) {
      const ongoing = text(await client.getPrompt({ name: "write-up", arguments: args }));
      assert.match(ongoing, /^From now on in this conversation, answer each question I ask by writing it up as a page/);
      assert.match(ongoing, /read_me with the `pages` module/);
    }

    const off = text(await client.getPrompt({ name: "write-up-off" }));
    assert.match(off, /answer them in the chat again/);
  } finally {
    await client.close();
    await kb.cleanup();
  }
});
