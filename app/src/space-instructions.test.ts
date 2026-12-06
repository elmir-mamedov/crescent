import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { Content } from "./content.js";
import { makeGit } from "./git.js";
import { makeKbWrites } from "./kb-writes.js";
import { makeSeenPages } from "./seen.js";
import { registerFormParser } from "./server/http.js";
import { registerPageRoutes } from "./server/pages.js";
import { makeRender } from "./server/render.js";
import { registerSpaceRoutes } from "./server/spaces.js";
import {
  CHAR_CAP,
  INSTRUCTIONS_LEAF,
  capState,
  ensureSpaceInstructions,
  hasSpaceInstructions,
  REFRESH_AFTER,
  instructionsPayload,
  instructionsReminder,
  instructionsSlug,
  isInstructionsSlug,
  isReminder,
  loadSpaceInstructions,
  makeInstructionsLedger,
  makeInstructionsTokens,
  missingTokenMessage,
  threadInstructionsNonce,
  type SpaceInstructions,
} from "./space-instructions.js";
import { makePageCounter } from "./telemetry.js";
import { git, makeTempKb, pathExists, type TempKb } from "./test-helpers.js";
import { makeVisits } from "./visits.js";

/** A fixture for the pure helpers, with no filesystem involved. */
function instructions(over: Partial<SpaceInstructions> = {}): SpaceInstructions {
  const text = over.text ?? "Write in plain English. No em-dashes.";
  return {
    spaceKey: over.spaceKey ?? "de",
    text,
    chars: over.chars ?? text.length,
    truncated: over.truncated ?? false,
  };
}

/** Write instruction text into a space, bypassing the scaffolder. */
async function writeInstructions(kbDir: string, space: string, body: string): Promise<string> {
  const fsPath = path.join(kbDir, space, `${INSTRUCTIONS_LEAF}.md`);
  await fs.writeFile(fsPath, `---\ntitle: Space instructions\nid: abc123\n---\n${body}`, "utf8");
  return fsPath;
}

// --- slug helpers -----------------------------------------------------------

test("space instructions: slug helpers", () => {
  assert.equal(instructionsSlug("de"), "de/_instructions");

  assert.equal(isInstructionsSlug("de/_instructions"), true);
  assert.equal(isInstructionsSlug("/de/_instructions/"), true);
  assert.equal(isInstructionsSlug("de/notes"), false);
  // A page that merely mentions the word is not the instructions file.
  assert.equal(isInstructionsSlug("de/_instructions/child"), false);
  assert.equal(isInstructionsSlug("de/my-instructions"), false);
});

// --- loading ----------------------------------------------------------------

test("space instructions: absent file reads as no instructions", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");

    assert.equal(await loadSpaceInstructions(content, "de"), null);
    assert.equal(await hasSpaceInstructions(content, "de"), false);
    // An unknown space is simply "no instructions", not an error.
    assert.equal(await loadSpaceInstructions(content, "nope"), null);
    assert.equal(await loadSpaceInstructions(content, ""), null);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: authored text is read back trimmed", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    await writeInstructions(kb.dir, "de", "\n\nAnswer in German.\n\n");

    const loaded = await loadSpaceInstructions(content, "de");
    assert.equal(loaded?.text, "Answer in German.");
    assert.equal(loaded?.chars, "Answer in German.".length);
    assert.equal(loaded?.truncated, false);
    assert.equal(loaded?.spaceKey, "de");
    assert.equal(await hasSpaceInstructions(content, "de"), true);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: an empty body is not a rule set", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    // Exactly the state a freshly scaffolded file is in — it must not gate writes.
    await writeInstructions(kb.dir, "de", "\n   \n\n");

    assert.equal(await loadSpaceInstructions(content, "de"), null);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: text over the cap is truncated for delivery", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    await writeInstructions(kb.dir, "de", "x".repeat(CHAR_CAP + 250));

    const loaded = await loadSpaceInstructions(content, "de");
    assert.equal(loaded?.truncated, true);
    assert.equal(loaded?.chars, CHAR_CAP);
    assert.equal(loaded?.text.length, CHAR_CAP);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: a picked-up browser edit changes what is read", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    await writeInstructions(kb.dir, "de", "Answer in German.");
    assert.equal((await loadSpaceInstructions(content, "de"))?.text, "Answer in German.");

    // The parse cache is keyed on mtime, so a write from the other front-end is
    // visible on the next read with no coordination between the processes.
    await new Promise((r) => setTimeout(r, 10));
    await writeInstructions(kb.dir, "de", "Answer in Czech.");
    assert.equal((await loadSpaceInstructions(content, "de"))?.text, "Answer in Czech.");
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: invalid frontmatter degrades to no instructions", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    // No title — parsePage rejects it. That must not break the space's tooling.
    const fsPath = path.join(kb.dir, "de", `${INSTRUCTIONS_LEAF}.md`);
    await fs.writeFile(fsPath, "---\nid: abc\n---\nAnswer in German.", "utf8");

    assert.equal(await loadSpaceInstructions(content, "de"), null);
  } finally {
    await kb.cleanup();
  }
});

// --- scaffolding ------------------------------------------------------------

test("space instructions: ensure creates an empty file, then is idempotent", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");

    const first = await ensureSpaceInstructions(content, "de");
    assert.equal(first.created, true);
    assert.equal(first.slug, "de/_instructions");
    assert.equal(first.fsPath, path.join(kb.dir, "de", "_instructions.md"));
    assert.deepEqual(first.changedFsPaths, [first.fsPath]);
    assert.equal(await pathExists(first.fsPath), true);

    // Scaffolded with valid frontmatter but no body — not yet a rule set.
    const raw = await fs.readFile(first.fsPath, "utf8");
    assert.match(raw, /title: Space instructions/);
    assert.match(raw, /^id: \w+$/m);
    assert.equal(await loadSpaceInstructions(content, "de"), null);

    const second = await ensureSpaceInstructions(content, "de");
    assert.equal(second.created, false);
    assert.deepEqual(second.changedFsPaths, []);
    assert.equal(second.fsPath, first.fsPath);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: ensure refuses an unknown space", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await assert.rejects(() => ensureSpaceInstructions(content, "ghost"), /Unknown space/);
    // A traversing key resolves to no space rather than escaping the KB.
    await assert.rejects(() => ensureSpaceInstructions(content, "../etc"), /Unknown space/);
  } finally {
    await kb.cleanup();
  }
});

test("space instructions: the instructions file stays out of the tree", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("DE");
    await writeInstructions(kb.dir, "de", "Answer in German.");

    // Invisible to navigation (the `_` rule), but resolvable by slug so the
    // existing editor and diff viewer work on it.
    const tree = await content.spaceTree("de", "all");
    assert.equal(tree.find((n) => n.slug.endsWith(INSTRUCTIONS_LEAF)), undefined);
    assert.notEqual(await content.resolve("de/_instructions"), null);
  } finally {
    await kb.cleanup();
  }
});

// --- editor -----------------------------------------------------------------

/** The page and space routes over a throwaway KB with one committed space, "DE". */
async function withEditor(run: (ctx: { app: FastifyInstance; kb: TempKb; content: Content }) => Promise<void>) {
  const kb = await makeTempKb();
  const app = Fastify();
  try {
    const content = new Content(kb.dir);
    const writes = makeKbWrites({ content, git: makeGit(kb.dir), via: "test" });
    await writes.createSpace("DE");
    const site = {
      siteTitle: "KB",
      username: "",
      content,
      git: makeGit(kb.dir),
      writes,
      seen: makeSeenPages(kb.dir, async () => []),
      pageCounter: makePageCounter({ file: path.join(kb.dir, ".kb25", "telemetry.json"), url: null }),
      visits: makeVisits(kb.dir),
    };
    const ctx = { ...site, render: makeRender(site) };
    registerFormParser(app);
    registerSpaceRoutes(app, ctx);
    registerPageRoutes(app, ctx);
    await run({ app, kb, content });
  } finally {
    await app.close();
    await kb.cleanup();
  }
}

/** The editor's textarea: its name, and the text a browser shows in it. */
function editorField(html: string): { name: string; text: string } {
  const match = /<textarea id="markdown" name="(\w+)" spellcheck="false">\n([\s\S]*?)<\/textarea>/.exec(html);
  assert.ok(match, "the editor has its textarea");
  return { name: match[1], text: match[2] };
}

function saveBody(app: FastifyInstance, body: string) {
  return app.inject({
    method: "POST",
    url: "/_edit/de/_instructions",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({ body }).toString(),
  });
}

test("feedback #113: the instructions editor shows only the text, and a save keeps the header", async () => {
  await withEditor(async ({ app, kb, content }) => {
    const opened = await app.inject({ url: "/_instructions?space=de" });
    assert.equal(opened.headers.location, "/_edit/de/_instructions");
    const fsPath = path.join(kb.dir, "de", "_instructions.md");
    const scaffold = await fs.readFile(fsPath, "utf8");
    const [header, id] = /^---\ntitle: Space instructions\nid: (\w+)\n---\n/.exec(scaffold) ?? [];
    assert.ok(header && id, scaffold);

    // The scaffold's body is the one empty line after its header.
    const empty = await app.inject({ url: "/_edit/de/_instructions" });
    assert.deepEqual(editorField(empty.body), { name: "body", text: "\n" });
    assert.match(empty.body, /<label class="editor-label" for="markdown">Instructions<\/label>/);
    assert.ok(!empty.body.includes("title: Space instructions") && !empty.body.includes(id));

    // A browser sends a textarea's lines with CRLF.
    const saved = await saveBody(app, "Answer in German.\r\n\r\nNo em-dashes.\r\n");
    assert.equal(saved.statusCode, 302);
    assert.equal(saved.headers.location, "/de/_instructions");
    assert.equal(await fs.readFile(fsPath, "utf8"), `${header}Answer in German.\n\nNo em-dashes.\n`);
    assert.equal((await loadSpaceInstructions(content, "de"))?.text, "Answer in German.\n\nNo em-dashes.");

    const reopened = await app.inject({ url: "/_edit/de/_instructions" });
    assert.deepEqual(editorField(reopened.body), { name: "body", text: "Answer in German.\n\nNo em-dashes.\n" });
  });
});

test("feedback #113: saving the instructions unchanged commits nothing, a leading blank line included", async () => {
  await withEditor(async ({ app, kb }) => {
    const fsPath = await writeInstructions(kb.dir, "de", "\nAnswer in German.\n");
    const raw = await fs.readFile(fsPath, "utf8");
    const repo = path.join(kb.dir, "de");
    await git(repo, "add", "_instructions.md");
    await git(repo, "commit", "-qm", "Write the instructions");
    const commits = await git(repo, "rev-list", "--count", "HEAD");

    // A browser drops the newline that opens a textarea, so the page sends one for it to drop.
    const { text } = editorField((await app.inject({ url: "/_edit/de/_instructions" })).body);
    assert.equal(text, "\nAnswer in German.\n");

    assert.equal((await saveBody(app, text)).statusCode, 302);
    assert.equal(await fs.readFile(fsPath, "utf8"), raw);
    assert.equal(await git(repo, "rev-list", "--count", "HEAD"), commits);
  });
});

// --- cap state --------------------------------------------------------------

test("space instructions: cap state reports the overage", () => {
  assert.deepEqual(capState(10), { chars: 10, cap: CHAR_CAP, over: false, excess: 0 });
  assert.deepEqual(capState(CHAR_CAP), { chars: CHAR_CAP, cap: CHAR_CAP, over: false, excess: 0 });
  assert.deepEqual(capState(CHAR_CAP + 7), {
    chars: CHAR_CAP + 7,
    cap: CHAR_CAP,
    over: true,
    excess: 7,
  });
});

// --- tokens -----------------------------------------------------------------

test("tokens: the same space and text produce a stable token", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const a = tokens.tokenFor("de", "Answer in German.");
  assert.equal(a, tokens.tokenFor("de", "Answer in German."));
  assert.equal(tokens.verify("de", "Answer in German.", a), true);
  assert.match(a, /^[0-9a-z]{19}$/);
});

test("tokens: a wrong or missing token fails", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const good = tokens.tokenFor("de", "Answer in German.");

  assert.equal(tokens.verify("de", "Answer in German.", undefined), false);
  assert.equal(tokens.verify("de", "Answer in German.", ""), false);
  assert.equal(tokens.verify("de", "Answer in German.", "not-a-token"), false);
  // Surrounding whitespace is forgiven; the value is not.
  assert.equal(tokens.verify("de", "Answer in German.", `  ${good} `), true);
});

test("tokens: passing the instruction text instead of the token fails", () => {
  // Observed in the wild: a model that had just read the instructions passed the
  // whole instruction text where the token belonged, because the read-result
  // block and the write parameter shared the name `spaceInstructions`. The
  // parameter is now `spaceInstructionsToken`; this pins the rejection.
  const tokens = makeInstructionsTokens("nonce-a");
  const instr = instructions();
  assert.equal(tokens.verify("de", instr.text, instr.text), false);
});

test("tokens: a token is scoped to one space", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const de = tokens.tokenFor("de", "Answer in German.");
  assert.equal(tokens.verify("cz", "Answer in German.", de), false);
});

test("tokens: editing the text invalidates outstanding tokens", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const before = tokens.tokenFor("de", "Answer in German.");
  // This is the freshness guarantee: a person saves a change in the browser and
  // the token the model is holding stops working, forcing a re-read.
  assert.equal(tokens.verify("de", "Answer in Czech.", before), false);
});

test("tokens: a token from another session does not carry over", () => {
  const first = makeInstructionsTokens();
  const second = makeInstructionsTokens();
  const fromFirst = first.tokenFor("de", "Answer in German.");
  assert.equal(second.verify("de", "Answer in German.", fromFirst), false);
});

test("feedback #75: a chat thread's turns share their tokens, which another thread's do not", () => {
  // Each turn starts a server of its own, with the thread's nonce.
  const turn1 = makeInstructionsTokens(threadInstructionsNonce("thread-a"));
  const turn2 = makeInstructionsTokens(threadInstructionsNonce("thread-a"));
  const other = makeInstructionsTokens(threadInstructionsNonce("thread-b"));
  const token = turn1.tokenFor("de", "Answer in German.");
  assert.equal(turn2.verify("de", "Answer in German.", token), true);
  assert.equal(other.verify("de", "Answer in German.", token), false);
});

test("feedback #75: a refused token is said to be out of date only when the text changed", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const before = tokens.tokenFor("de", "Answer in German.");
  assert.equal(tokens.refusal("de", undefined), "missing");
  assert.equal(tokens.refusal("de", "  "), "missing");
  // This session's token for the space, for text since edited.
  assert.equal(tokens.verify("de", "Answer in Czech.", before), false);
  assert.equal(tokens.refusal("de", before), "changed");
  // Another session's, another space's, or no token at all.
  assert.equal(tokens.refusal("de", makeInstructionsTokens("nonce-b").tokenFor("de", "Answer in German.")), "foreign");
  assert.equal(tokens.refusal("cz", before), "foreign");
  assert.equal(tokens.refusal("de", instructions().text), "foreign");
});

// --- result payloads --------------------------------------------------------

test("payload: carries the text and a usable token", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const payload = instructionsPayload(instructions(), tokens);

  assert.equal(payload.space, "de");
  assert.equal(payload.text, "Write in plain English. No em-dashes.");
  assert.equal(payload.chars, payload.text.length);
  assert.equal(tokens.verify("de", payload.text, payload.token), true);
  assert.equal(payload.truncated, undefined);
  assert.equal(payload.note, undefined);
});

test("payload: truncation is stated, never silent", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const payload = instructionsPayload(
    instructions({ text: "y".repeat(CHAR_CAP), chars: CHAR_CAP, truncated: true }),
    tokens
  );
  assert.equal(payload.truncated, true);
  assert.match(payload.note ?? "", new RegExp(`first ${CHAR_CAP} characters`));
});

test("payload: the token in a payload verifies against the delivered text", () => {
  // The token must cover what was *delivered*, not what was authored, or a
  // truncated space could never produce a valid write.
  const tokens = makeInstructionsTokens("nonce-a");
  const delivered = "z".repeat(CHAR_CAP);
  const payload = instructionsPayload(
    instructions({ text: delivered, chars: CHAR_CAP, truncated: true }),
    tokens
  );
  assert.equal(tokens.verify("de", delivered, payload.token), true);
});

// --- the delivery ledger ----------------------------------------------------

test("ledger: the first scoped result carries the text, the next does not", () => {
  const ledger = makeInstructionsLedger();
  assert.equal(ledger.deliver("de", "rules"), true);
  assert.equal(ledger.deliver("de", "rules"), false);
  assert.equal(ledger.deliver("de", "rules"), false);
});

test("ledger: spaces are tracked apart", () => {
  const ledger = makeInstructionsLedger();
  assert.equal(ledger.deliver("de", "german rules"), true);
  assert.equal(ledger.deliver("de", "german rules"), false);
  // Entering a second space still costs its own full delivery.
  assert.equal(ledger.deliver("eng", "english rules"), true);
  assert.equal(ledger.deliver("eng", "english rules"), false);
});

test("ledger: an edited file re-delivers in full", () => {
  const ledger = makeInstructionsLedger();
  ledger.deliver("de", "rules");
  assert.equal(ledger.deliver("de", "rules"), false);
  // What the model is holding is no longer what the author wrote.
  assert.equal(ledger.deliver("de", "rules, revised"), true);
  assert.equal(ledger.deliver("de", "rules, revised"), false);
});

test("ledger: the text rides again after the refresh interval", () => {
  const ledger = makeInstructionsLedger(3);
  assert.equal(ledger.deliver("de", "rules"), true);
  assert.deepEqual(
    [ledger.deliver("de", "rules"), ledger.deliver("de", "rules"), ledger.deliver("de", "rules")],
    [false, false, false]
  );
  // The interval is what bounds how long a compacted session writes blind.
  assert.equal(ledger.deliver("de", "rules"), true);
  assert.equal(ledger.deliver("de", "rules"), false);
});

test("ledger: the default interval is the exported one", () => {
  const ledger = makeInstructionsLedger();
  ledger.deliver("de", "rules");
  for (let i = 0; i < REFRESH_AFTER; i += 1) {
    assert.equal(ledger.deliver("de", "rules"), false, `call ${i + 1} should be quiet`);
  }
  assert.equal(ledger.deliver("de", "rules"), true);
});

test("ledger: a delivery by another route restarts the interval", () => {
  const ledger = makeInstructionsLedger(2);
  ledger.deliver("de", "rules");
  ledger.deliver("de", "rules");
  // kb_get_space_instructions and a refused write both hand back the whole
  // text, so neither should be followed by a redundant full re-send.
  ledger.noteDelivered("de", "rules");
  assert.equal(ledger.deliver("de", "rules"), false);
  assert.equal(ledger.deliver("de", "rules"), false);
  assert.equal(ledger.deliver("de", "rules"), true);
});

// --- the reminder block -----------------------------------------------------

test("reminder: carries a usable token and no text", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const instr = instructions();
  const reminder = instructionsReminder(instr, tokens);

  assert.equal(reminder.space, "de");
  assert.equal(reminder.unchanged, true);
  assert.equal("text" in reminder, false);
  // The saving is only worth having if a read -> write chain still works off it.
  assert.equal(tokens.verify("de", instr.text, reminder.token), true);
});

test("reminder: names the recovery route for a compacted session", () => {
  const reminder = instructionsReminder(instructions(), makeInstructionsTokens("nonce-a"));
  assert.match(reminder.note, /kb_get_space_instructions/);
  assert.match(reminder.note, /still govern/);
});

test("reminder: the two blocks are distinguishable", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const instr = instructions();
  assert.equal(isReminder(instructionsReminder(instr, tokens)), true);
  assert.equal(isReminder(instructionsPayload(instr, tokens)), false);
});

// --- the retry message ------------------------------------------------------

test("missing-token message hands back the text and a working token", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const instr = instructions();
  const message = missingTokenMessage(instr, tokens, "missing");

  assert.match(message, /has standing instructions/);
  assert.match(message, /Write in plain English/);
  const token = message.match(/spaceInstructionsToken: (\S+)/)?.[1];
  assert.equal(tokens.verify("de", instr.text, token), true);
});

test("missing-token message says whether the token is missing, out of date, or not this session's", () => {
  const tokens = makeInstructionsTokens("nonce-a");
  const instr = instructions();
  const lead = (why: "missing" | "changed" | "foreign") => missingTokenMessage(instr, tokens, why).split("\n")[0];

  assert.match(lead("missing"), /have not read them/);
  assert.match(lead("changed"), /out of date — these instructions changed since you read them/);
  // Not an edit nobody made.
  assert.equal(
    lead("foreign"),
    `The spaceInstructionsToken you passed is not one crescent gave out for "de": it may be from before crescent's tools restarted, or for another space.`
  );
  for (const why of ["missing", "changed", "foreign"] as const) {
    const token = missingTokenMessage(instr, tokens, why).match(/spaceInstructionsToken: (\S+)$/)?.[1];
    assert.equal(tokens.verify("de", instr.text, token), true);
  }
});
