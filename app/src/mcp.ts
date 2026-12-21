#!/usr/bin/env node

/**
 * crescent's MCP server: the tools an agent reads and writes the KB with, in
 * Claude Code, the Claude app and the viewer's own chat. A release bundles it
 * into mcp.mjs, which an installed copy registers with Claude Code and the
 * Claude app, and which its chat runs too, so a release is how a fix here
 * reaches people. A change they must restart Claude to load gets an update
 * message (update-messages.ts).
 *
 * How to write pages is said here, to every client: in the server's
 * instructions, the page-writing tools' descriptions and read_me
 * (read-me.ts), which every update replaces. crescent ships no skill: Cowork
 * and the Claude app take their skills from the person's Claude account,
 * which crescent can't reach, so a rule in a skill would reach Claude Code
 * alone. The page-writing tools pass a page's math through math-normalize.ts
 * before it is saved.
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, type Icon } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod/v4";
import { Content, flatten, isFolderPage, type PageNode, type TreeFilter } from "./content.js";
import { makeGit } from "./git.js";
import { readImageFile } from "./gallery.js";
import { readTextAsset } from "./text-assets.js";
import { makeKbWrites } from "./kb-writes.js";
import { makeFailureCounter, makePageCounter, telemetryLocation } from "./telemetry.js";
import { collectNotes } from "./note-index.js";
import { splitFrontmatter } from "./frontmatter.js";
import { parseNotes, type Note, type NoteKind } from "./notes.js";
import { addAgentNote, resolveAgentNote } from "./note-write.js";
import { searchPages } from "./search.js";
import { createRenderer, extractSections } from "./markdown.js";
import { checkPageMath, type MathCheck } from "./math-normalize.js";
import { READ_ME_MODULES, readMe } from "./read-me.js";
import {
  instructionsPayload,
  instructionsReminder,
  isInstructionsSlug,
  loadSpaceInstructions,
  makeInstructionsLedger,
  makeInstructionsTokens,
  missingTokenMessage,
  type InstructionsBlock,
  type TokenRefusal,
} from "./space-instructions.js";
import { syncFromEnv } from "./sync.js";
import { loadEnvFile } from "./env-file.js";
import { makeLogs, toFile, toStderr } from "./log.js";
import { findInstall } from "./update.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USER_ENV_FILE = path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"),
  "kb25",
  ".env"
);

// The .env files beside this server win (a checkout's, or an install's for its
// bundle), then the per-user one, for a copy of the server that runs away from
// both.
loadEnvFile(path.join(__dirname, "..", "..", ".env"));
loadEnvFile(path.join(__dirname, "..", ".env"));
loadEnvFile(USER_ENV_FILE);

const KB_DIR = path.resolve(
  expandHome(process.env.KB_DIR ?? path.join(__dirname, "..", "..", "kb"))
);
// Refuse to start rather than serve an empty KB: a client would show no spaces,
// and a kb_create_space would write into whatever directory this resolved to.
if (!fs.existsSync(KB_DIR)) {
  console.error(
    `crescent: no knowledge base at ${KB_DIR}. Set KB_DIR to its absolute path in ` +
      `${USER_ENV_FILE} or in the environment.`
  );
  process.exit(1);
}
const SITE_TITLE = process.env.SITE_TITLE ?? "Knowledge Base";
/**
 * The `by=` line on a note this server writes. Fixed, not a tool parameter: the
 * web side does not let a writer choose its own byline either (it signs none),
 * and a parameter would let a model sign a pink note with a person's name.
 */
const NOTE_AUTHOR = "agent";
/**
 * The `via` suffix on every commit this server makes. `mcp` unless whoever
 * started it says otherwise: the viewer's chat starts its own copy with
 * `chat`, so the history tells a chat edit from one made in another client.
 */
const COMMIT_VIA = /^[a-z]+$/.test(process.env.KB25_COMMIT_VIA ?? "") ? process.env.KB25_COMMIT_VIA! : "mcp";
const VERSION = "0.1.0";

const content = new Content(KB_DIR);
// Multi-machine sync, off unless KB_SYNC is set. This process writes to the same
// repos as the web server, so it hooks the same commit callback.
const sync = syncFromEnv(KB_DIR);
const git = makeGit(KB_DIR, sync ? (repoRoot) => sync.notifyCommit(repoRoot) : undefined);
// A write saved but not committed, and a tool call refused (logToolCall), are
// logged where the web server's lines are: in an installed copy's kb25.log,
// which a report's log digest carries, or else on stderr, which the client
// keeps. Nothing else of this server's goes there, not even its start, as
// every client and every chat turn starts one.
const install = findInstall(__dirname);
const logs = makeLogs(install?.version ?? "checkout", install ? toFile(path.join(install.home, "kb25.log")) : toStderr);
// Pages this server writes count toward the usage statistics, once the person
// has said yes to them: the chat's as the chat's, any other client's as an AI
// app's (telemetry.ts). So do the tool calls it refuses (logToolCall). They
// wait on this computer for the viewer's next report.
const telemetryAt = telemetryLocation(install, KB_DIR);
const pageCounter = makePageCounter(telemetryAt);
const failureCounter = makeFailureCounter(telemetryAt);
// Every write a tool makes goes through here, which commits it.
const writes = makeKbWrites({
  content,
  git,
  via: COMMIT_VIA,
  log: logs("kb"),
  pageWritten: (slug) => pageCounter.count(COMMIT_VIA === "chat" ? "chat" : "mcp", slug),
});

interface ListedPage {
  slug: string;
  /** Stable page id; use it in `[[id:<id>]]` links so they survive moves. */
  id?: string;
  title: string;
  path: string;
  isSection: boolean;
  /** True when this is a pure container (folder), not a content page. */
  isFolder: boolean;
  /** Set only in the archive's own listing, on a page that is in the archive. */
  archived?: true;
  archivedAt?: string;
  children: ListedPage[];
}

interface SearchMatch {
  slug: string;
  /** Stable page id; use it in `[[id:<id>]]` links so they survive moves. */
  id?: string;
  title: string;
  path: string;
  tags: string[];
  summary?: string;
  excerpt: string;
  /**
   * The heading the match falls under, for linking straight to that part of the
   * page. Absent when only the title/slug/tags matched, or when the match sits
   * above the page's first heading.
   */
  section?: { anchor: string; text: string };
  score: number;
}

function expandHome(filePath: string): string {
  if (filePath === "~") return os.homedir();
  if (filePath.startsWith("~/")) return path.join(os.homedir(), filePath.slice(2));
  return filePath;
}

function cleanSlug(slug: string): string {
  return slug.replace(/^\/+|\/+$/g, "");
}

function kbRelPath(fsPath: string): string {
  const relPath = path.relative(KB_DIR, fsPath);
  if (!relPath || relPath.startsWith("..") || path.isAbsolute(relPath)) {
    return "";
  }
  return relPath.split(path.sep).join("/");
}

function pageUri(slug: string): string {
  return `kb://page/${encodeURI(slug)}`;
}

/**
 * A tree node as the tools list it. `archive` is given only by the archive's
 * own tools, which mark the pages in it; the everyday tools see live pages
 * alone, so they have nothing to mark.
 */
function listedPage(node: PageNode, archive?: Set<string>): ListedPage {
  return {
    slug: node.slug,
    id: node.id,
    title: node.title,
    path: kbRelPath(node.fsPath),
    isSection: node.isSection,
    isFolder: node.isFolder,
    ...(archive?.has(node.slug) && { archived: true as const, archivedAt: node.archivedAt }),
    children: node.children.map((child) => listedPage(child, archive)),
  };
}

function asJsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function textResult(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: typeof value === "string" ? value : asJsonText(value),
      },
    ],
  };
}

/**
 * Why a tool call came back as an error, for its line in the log
 * (logToolCall): a few fixed words, as the message itself names pages, spaces
 * and files. `failed` marks an error in crescent rather than a refusal of
 * what was asked.
 */
interface CallError {
  reason: string;
  failed?: true;
}

/** Each error result a tool returned, with why. */
const callErrors = new WeakMap<object, CallError>();

/** A refusal: `message` for the agent, and `reason` for the log, which never names anything in the KB. */
function errorResult(message: string, reason: string | CallError) {
  const result = {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
  };
  callErrors.set(result, typeof reason === "string" ? { reason } : reason);
  return result;
}

/** The error result for what a tool caught: the error's message for the agent, and its kind alone for the log. */
function failedResult(err: unknown) {
  return errorResult(errorMessage(err), thrownReason(err));
}

/**
 * What kind of error a tool caught, without its message: a system error by its
 * code (`EACCES`), a programming one by its name (`TypeError`), and any other
 * as what it nearly always is, a check in content.ts that turned the request
 * down ("The home page cannot be moved.").
 */
function thrownReason(err: unknown): CallError {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (typeof code === "string" && /^E[A-Z]+$/.test(code)) return { reason: code, failed: true };
  if (err instanceof Error && err.name !== "Error") return { reason: err.name, failed: true };
  return { reason: "the KB raised an error" };
}

/**
 * The commit half of a write's result. A write that landed on disk but could
 * not be committed still happened, so it is reported as done, with `commit:
 * null` and a `commitError` that says so, rather than as an error a model
 * would read as "nothing changed" and repeat, writing the page a second time.
 */
function commitFields({ commit, commitError }: { commit: string | null; commitError?: string }) {
  if (!commitError) return { commit };
  return {
    commit: null,
    commitError: `Saved, but not committed to git. The change is in place; do not repeat it. Git said: ${commitError.trim()}`,
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function listPages(space?: string): Promise<ListedPage[]> {
  const nodes = space ? await content.spaceTree(space) : await content.tree();
  return nodes.map((node) => listedPage(node));
}

/**
 * The archive as a tree: each page in it, under the live pages that place it.
 * Everything a page in the archive holds is in the archive too, so a node in
 * it is kept whole.
 */
function pruneToArchive(nodes: PageNode[], archive: Set<string>): PageNode[] {
  return nodes.flatMap((node) => {
    if (archive.has(node.slug)) return [node];
    const children = pruneToArchive(node.children, archive);
    return children.length ? [{ ...node, children }] : [];
  });
}

async function listArchive(space?: string): Promise<ListedPage[]> {
  const [top, archive] = await Promise.all([content.tree("all"), content.archivedIndex()]);
  const key = space ? content.spaceKeyOf(space) : "";
  const nodes = key ? (top.find((n) => n.slug === key)?.children ?? []) : top;
  return pruneToArchive(nodes, archive).map((node) => listedPage(node, archive));
}

/**
 * `searchPages` reports each hit's absolute `fsPath`; MCP clients want the
 * KB-relative one, so swap it here and keep the tool's JSON shape unchanged.
 */
async function searchMatches(
  query: string,
  filter: TreeFilter,
  limit: number,
  space?: string
): Promise<SearchMatch[]> {
  const hits = await searchPages(content, query, { filter, limit, space });
  // Spelled out rather than spread so the emitted key order stays put.
  return hits.map((hit) => ({
    slug: hit.slug,
    id: hit.id,
    title: hit.title,
    path: kbRelPath(hit.fsPath),
    tags: hit.tags,
    summary: hit.summary,
    excerpt: hit.excerpt,
    section: hit.section,
    score: hit.score,
  }));
}

/** A note plus enough of its page to act on it without another lookup. */
interface ListedNote extends Note {
  page: { slug: string; id?: string; title: string; path: string };
}

/**
 * Every inline note across the KB, or within one space or page.
 *
 * The sweep itself lives in `note-index.ts`, shared with the web dashboard. This
 * only swaps each page's absolute `fsPath` for the KB-relative one MCP clients
 * expect — spelled out rather than spread so the emitted key order stays put.
 */
async function collectListedNotes(
  filter: TreeFilter,
  opts: { space?: string; slug?: string; kind?: NoteKind }
): Promise<ListedNote[]> {
  const found = await collectNotes(content, filter, opts);
  return found.map((note) => ({
    ...note,
    page: {
      slug: note.page.slug,
      id: note.page.id,
      title: note.page.title,
      path: kbRelPath(note.page.fsPath),
    },
  }));
}

/**
 * Per-space standing orders, and the read-before-write gate around them.
 *
 * The tokens are per-process, which is per-session: the server is stdio only and
 * the client spawns one process per connection, so a token cannot be carried
 * over from a previous session. See `space-instructions.ts` for why that matters.
 * crescent's chat starts a server for each turn of a thread and gives it the
 * thread's own nonce (`threadInstructionsNonce`), so a thread is one session.
 */
const instructionTokens = makeInstructionsTokens(process.env.KB25_INSTRUCTIONS_NONCE || undefined);

/**
 * Which spaces have already had their instruction text delivered this session,
 * so a ten-page read chain carries it once rather than ten times. Per-process
 * for the same reason the tokens are.
 */
const instructionLedger = makeInstructionsLedger();

/** The `spaceInstructionsToken` param shared by every space-scoped write tool. */
const instructionTokenSchema = z
  .string()
  .optional()
  .describe(
    "The `spaceInstructions.token` value from a tool result scoped to this space (or from kb_get_space_instructions) — a short opaque string. Pass that token only, never the instruction text itself. Required when the space has standing instructions; omit it for spaces that have none. If this call is refused, the current instructions and a fresh token come back with the refusal — follow them and retry once."
  );

/**
 * Attach a space's instructions to a result, when it has any.
 *
 * Still read from disk on every call. `Content.load` shares the mtime-keyed
 * parse cache, so a repeat read costs one `fs.stat` — which is what lets an
 * edit made in the browser reach the model on the very next tool call, with no
 * restart. What the ledger decides is only whether the *text* rides along or a
 * pointer to it does; the freshness check happens either way, and a changed
 * file re-delivers in full.
 */
async function withInstructions<T extends object>(
  spaceKey: string,
  payload: T
): Promise<T & { spaceInstructions?: InstructionsBlock }> {
  const instructions = await loadSpaceInstructions(content, spaceKey);
  if (!instructions) return payload;
  const spaceInstructions = instructionLedger.deliver(spaceKey, instructions.text)
    ? instructionsPayload(instructions, instructionTokens)
    : instructionsReminder(instructions, instructionTokens);
  return { ...payload, spaceInstructions };
}

/** Space keys that carry instructions — the roster for cross-space results. */
async function instructedSpaces(filter: TreeFilter): Promise<string[]> {
  const spaces = await content.spaces(filter);
  const flags = await Promise.all(
    spaces.map(async (space) => ((await loadSpaceInstructions(content, space.key)) ? space.key : null))
  );
  return flags.filter((key): key is string => key !== null);
}

/** Why a space instructions token was refused, for the log. */
const TOKEN_REFUSALS: Record<TokenRefusal, string> = {
  missing: "space instructions not read",
  changed: "space instructions changed since read",
  foreign: "a space instructions token from elsewhere",
};

/**
 * Refuse a write into an instructed space unless the caller proves it received
 * those instructions this session. Returns an error result to hand straight
 * back, or null when the write may proceed.
 *
 * A space with no instructions is never gated — otherwise adding this feature
 * would break every write in every space that has not authored a file yet.
 */
async function gateWrite(spaceKey: string, provided: string | undefined) {
  const instructions = await loadSpaceInstructions(content, spaceKey);
  if (!instructions) return null;
  if (instructionTokens.verify(spaceKey, instructions.text, provided)) return null;
  // The refusal hands back the whole text, so it is a delivery like any other.
  instructionLedger.noteDelivered(spaceKey, instructions.text);
  const why = instructionTokens.refusal(spaceKey, provided);
  return errorResult(missingTokenMessage(instructions, instructionTokens, why), TOKEN_REFUSALS[why]);
}

/**
 * A fresh token for a successful write's result, so a create → update chain
 * needs only the one read that opened it.
 */
async function writeToken(spaceKey: string): Promise<{ spaceInstructionsToken?: string }> {
  const instructions = await loadSpaceInstructions(content, spaceKey);
  if (!instructions) return {};
  return { spaceInstructionsToken: instructionTokens.tokenFor(spaceKey, instructions.text) };
}

/**
 * Keep the tools off a space's instructions file. These are the human's standing
 * orders; a model quietly loosening its own constraints is the failure you cannot
 * diagnose from the page it produced.
 */
function refuseInstructionsPath(slug: string) {
  if (!isInstructionsSlug(slug)) return null;
  return errorResult(
    "A space's instructions are edited only from the crescent web UI (the Space instructions button, top right). They are the space owner's standing orders, so the tools will not change them. You can read them with kb_get_space_instructions.",
    "a space's instructions file"
  );
}

/**
 * crescent's icon, for a client that shows one beside the server. Inline, as
 * the server may be all of crescent that is running, and the icon is the
 * viewer's own (public/, beside server/ in a release as beside src/ here).
 */
function serverIcons(): Icon[] {
  const icons: Icon[] = [];
  for (const size of [64, 192]) {
    try {
      const png = fs.readFileSync(path.join(__dirname, "..", "public", `favicon-${size}x${size}.png`));
      icons.push({ src: `data:image/png;base64,${png.toString("base64")}`, mimeType: "image/png", sizes: [`${size}x${size}`] });
    } catch {}
  }
  return icons;
}

/**
 * The server introduces itself as crescent, the name the person knows the app
 * by, and the installer registers it with Claude Code and the Claude app under
 * the same name (installer/setup.mjs), so that the person's Claude takes
 * "crescent" to mean these tools (feedback #62). The chat drawer attaches its
 * own copy as kb25, which nobody sees, and the instructions name crescent
 * there too.
 *
 * The instructions say only what an agent needs before its first call: that
 * crescent means these tools, and that read_me comes first. How to work here
 * is read_me's (read-me.ts). Claude Code passes on only the first 4,096
 * characters of a local server's instructions, and of each tool's
 * description, without a word to the agent or the person (2.1.325;
 * CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH raises it), and mcp.test.ts holds
 * every one of them to that; a tool's result has no such limit.
 */
const server = new McpServer(
  {
    name: "crescent",
    title: "crescent",
    version: VERSION,
    description: "The pages of your crescent knowledge base, to read and write.",
    websiteUrl: "https://github.com/elmir-mamedov/crescent",
    icons: serverIcons(),
  },
  {
    instructions:
      "crescent is the person's knowledge base app, and these tools read and write its Markdown pages: when they mention crescent, their knowledge base or their KB, they mean what these tools reach." +
      " Before you use any other crescent tool, call read_me: it is how crescent works and how to behave in it, written by its developers, and it returns the token every other tool requires as `i_have_seen_read_me`. They refuse without it. read_me is in modules, and says which to load before which work.",
  }
);

/**
 * Every tool call that comes back as an error is logged: the tool, who called
 * it and why, in a few fixed words, never its arguments (kb25-feedback#118).
 * It counts toward the usage statistics too, once the person has said yes.
 * The hook is the SDK's handler for `tools/call`, since the SDK refuses some
 * calls before any tool here runs: one with no read_me token, or with
 * arguments the tool's schema doesn't take. McpServer sets that handler as
 * the first tool is registered, so this comes before any is.
 */
const toolLog = logs("mcp");
const setRequestHandler = server.server.setRequestHandler.bind(server.server);
server.server.setRequestHandler = (schema, handler) =>
  setRequestHandler(
    schema,
    (schema as object) === CallToolRequestSchema
      ? async (request, extra) => {
          const result = await handler(request, extra);
          logToolCall(request, result);
          return result;
        }
      : handler
  );

function logToolCall(request: unknown, result: unknown): void {
  if (!isRecord(result) || result.isError !== true) return;
  const name = isRecord(request) && isRecord(request.params) ? request.params.name : undefined;
  const tool = typeof name === "string" && /^[\w-]{1,64}$/.test(name) ? name : "a tool";
  const { reason, failed } = callErrors.get(result) ?? sdkError(result);
  const line = `a call to ${tool} from ${caller()} ${failed ? "failed" : "was refused"}: ${reason}`;
  if (failed) toolLog.error(line);
  else toolLog.warn(line);
  failureCounter.count("mcpRefused");
}

/** Why the SDK turned a call down before any tool here ran, read from the one message it gives. */
function sdkError(result: Record<string, unknown>): CallError {
  const text = JSON.stringify(result.content ?? "");
  if (text.includes("no i_have_seen_read_me token")) return { reason: "no read_me token" };
  if (text.includes("Input validation error")) return { reason: "arguments the tool doesn't take" };
  if (/Tool \S+ not found/.test(text)) return { reason: "no such tool" };
  // A tool that threw rather than returning its error.
  return { reason: "an error the SDK caught", failed: true };
}

/** Who is calling: crescent's own chat, or the client by the name it gave (`claude-code`), which names no person. */
function caller(): string {
  if (COMMIT_VIA === "chat") return "crescent's chat";
  const name = server.server.getClientVersion()?.name;
  return name && /^[\w .@/-]{1,40}$/.test(name) ? name : "an MCP client";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * The token read_me hands out, which every other tool takes as
 * `i_have_seen_read_me`: proof that the agent calling has read the guide in
 * this conversation, since it can have the token from nowhere else. One
 * server serves one client, so it is made when the server starts, and a
 * restart or an update makes a new one, which sends the agent back to read
 * the guide again. crescent's chat starts a server for each turn of a thread
 * and gives it the thread's own (`threadReadMeToken`), so a thread reads the
 * guide once.
 */
const READ_ME_TOKEN = process.env.KB25_READ_ME_TOKEN || randomBytes(12).toString("base64url");

const READ_ME_FIRST =
  "Call read_me first, before any other crescent tool: it says how to work with crescent, and returns the token this takes.";

const readMeTokenSchema = z.string({ error: `Refused: no i_have_seen_read_me token. ${READ_ME_FIRST}` }).describe(`Required. ${READ_ME_FIRST}`);

/**
 * `server.registerTool`, with the read_me gate in front: every tool but
 * read_me takes the token, and refuses a call without the right one before it
 * does anything.
 */
const registerTool: typeof server.registerTool = (name, config, callback) => {
  const takesArgs = config.inputSchema !== undefined;
  const run = callback as (...args: unknown[]) => unknown;
  return server.registerTool(
    name,
    { ...config, inputSchema: { ...(config.inputSchema as object), i_have_seen_read_me: readMeTokenSchema } } as never,
    (async (args: { i_have_seen_read_me?: string }, extra: unknown) => {
      if (args.i_have_seen_read_me !== READ_ME_TOKEN) {
        return errorResult(
          "Refused: that is not this conversation's read_me token, or crescent has restarted or been updated since it was given. " +
            "Call read_me again, then make this call with the token it returns as `i_have_seen_read_me`.",
          "an old read_me token"
        );
      }
      return takesArgs ? run(args, extra) : run(extra);
    }) as never
  );
};

server.registerTool(
  "read_me",
  {
    title: "Read Me First",
    description:
      "Call this first, before any other crescent tool, in every conversation: it is how crescent works and how to behave in it, written by its developers, and it returns the token every other tool requires as `i_have_seen_read_me`. " +
      "The guide is in modules. The first call returns the core; before a kind of work, call this again with `modules` and your token to get its module: `pages` before writing or changing a page, `math` before writing a formula, `figures` before a diagram, drawing, widget or data table, `notes` before working with inline notes, `archive` only for a request about archived pages.",
    inputSchema: {
      modules: z
        .array(z.enum(READ_ME_MODULES))
        .optional()
        .describe("The modules for the work ahead: pages, math, figures, notes, archive. Several at once when the work needs them."),
      i_have_seen_read_me: z
        .string()
        .optional()
        .describe("Your token, once you have it: the core is then left out. Leave it out to get the core again."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ modules, i_have_seen_read_me }) =>
    textResult(
      readMe({
        modules: modules ?? [],
        withCore: i_have_seen_read_me !== READ_ME_TOKEN,
        token: READ_ME_TOKEN,
        via: COMMIT_VIA,
      })
    )
);

/** What a page write's result says about the math it converted, and the broken math it kept. */
function mathFields(math: MathCheck): Record<string, string> {
  return {
    ...(math.converted && { mathConverted: math.converted }),
    ...(math.existing && { mathNotRendering: math.existing }),
  };
}

registerTool(
  "kb_list_spaces",
  {
    title: "List KB Spaces",
    description: "Return the spaces — the top-level containers, each holding a tree of pages. Archived spaces are left out.",
    inputSchema: {},
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    const instructed = await instructedSpaces("live");
    return textResult({
      siteTitle: SITE_TITLE,
      spaces: (await content.spaces()).map(({ archived: _archived, ...space }) => ({
        ...space,
        hasInstructions: instructed.includes(space.key),
      })),
      // Named rather than merely flagged, so the obligation is legible without
      // re-reading the per-space objects.
      spacesWithInstructions: instructed,
      ...(instructed.length > 0 && {
        note: "The listed spaces marked hasInstructions carry standing instructions that govern what you write there. Read them (kb_get_space_instructions, or any tool call scoped to the space) before writing into one.",
      }),
    });
  }
);

registerTool(
  "kb_get_space_instructions",
  {
    title: "Get Space Instructions",
    description:
      "Read a space's standing instructions: the space owner's rules for what you write there, how you answer questions about it, and any standing domain context. Returns the text plus the `spaceInstructionsToken` value the write tools require for that space. Call this before writing into a space you have not yet read from in this session. A person edits these in the crescent web UI; the tools cannot change them.",
    inputSchema: {
      space: z.string().min(1).describe("Space key — its top-level folder name, e.g. kb25."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ space }) => {
    const spaceKey = content.spaceKeyOf(space);
    // Membership doubles as the traversal guard, as it does on the web routes.
    const known = (await content.spaces("all")).some((entry) => entry.key === spaceKey);
    if (!known) return errorResult(`Unknown space: ${space}`, "unknown space");

    const instructions = await loadSpaceInstructions(content, spaceKey);
    if (!instructions) {
      return textResult({
        space: spaceKey,
        hasInstructions: false,
        note: "This space has no standing instructions, so writes into it need no spaceInstructionsToken.",
      });
    }
    // Always the full text: this is the route a model takes precisely when it
    // can no longer see the rules, so it must never answer with a pointer.
    instructionLedger.noteDelivered(spaceKey, instructions.text);
    return textResult({
      hasInstructions: true,
      ...instructionsPayload(instructions, instructionTokens),
    });
  }
);

registerTool(
  "kb_list_pages",
  {
    title: "List KB Pages",
    description:
      "Return the knowledge-base navigation tree, archived pages left out. Top-level entries are spaces; pass `space` to list one space's pages. Each listed page reports `isFolder` (a pure container, not a content page) and its stable `id` for `[[id:<id>]]` linking.",
    inputSchema: {
      space: z
        .string()
        .optional()
        .describe("Limit to a single space (its top-level folder key, e.g. kb25)."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ space }) => {
    const payload = {
      siteTitle: SITE_TITLE,
      space: space ?? null,
      pages: await listPages(space),
    };
    if (space) return textResult(await withInstructions(content.spaceKeyOf(space), payload));
    return textResult({ ...payload, spacesWithInstructions: await instructedSpaces("live") });
  }
);

/** What kb_get_page and the kb://page resource say when a slug is in the archive. */
function archivedRefusal(slug: string): string {
  return (
    `Not read: ${slug} is in the archive. The everyday tools leave it alone: its pages were put away, and what they say may no longer hold, so do not follow a link there. ` +
    "Only when the person's request is about the archive itself, load read_me's `archive` module and read it with kb_get_archived_page."
  );
}

/**
 * The archived pages a live page links to, so an agent knows which of its
 * links lead into the archive before it tries one, as a reader sees by the
 * `(archived)` after them. The page's own renderer finds them.
 */
async function archivedLinks(slug: string, body: string, archive: Set<string>) {
  if (!archive.size) return [];
  const [titles, ids] = await Promise.all([content.titleIndex(), content.idIndex()]);
  const env: Record<string, unknown> = {};
  createRenderer((s) => titles.get(s), slug, (id) => ids.get(id), (s) => archive.has(s)).parse(body, env);
  const found = (env.kb25ArchivedLinks as string[] | undefined) ?? [];
  return found.map((target) => ({ slug: target, title: titles.get(target) ?? target }));
}

/**
 * A page as kb_get_page and kb_get_archived_page return it, once the caller
 * has checked it is on their side of the archive. `inArchive` says which side:
 * a folder there lists what it holds in the archive, and a page there has no
 * links to mark, as everything around it is archived too.
 */
async function readPage(clean: string, format: "parsed" | "raw" | undefined, archive: Set<string>, inArchive: boolean) {
  if (format === "raw") {
    const page = await content.loadRaw(clean);
    if (!page) return errorResult(`Page not found: ${clean || "(home)"}`, "page not found");
    return textResult(
      await withInstructions(content.spaceKeyOf(page.slug), {
        slug: page.slug,
        path: kbRelPath(page.fsPath),
        raw: page.raw,
      })
    );
  }

  let page: Awaited<ReturnType<Content["load"]>>;
  try {
    page = await content.load(clean);
  } catch (err) {
    return failedResult(err);
  }
  if (!page) return errorResult(`Page not found: ${clean || "(home)"}`, "page not found");

  // A folder has no body — return its contents listing instead.
  if (isFolderPage(page.data)) {
    const tree = inArchive ? await content.tree("all") : await content.spaceTree(content.spaceKeyOf(page.slug));
    const node = flatten(tree).find((n) => n.slug === page.slug);
    return textResult(
      await withInstructions(content.spaceKeyOf(page.slug), {
        slug: page.slug,
        id: page.data.id,
        title: page.data.title,
        isFolder: true,
        frontmatter: page.data,
        path: kbRelPath(page.fsPath),
        children: (node?.children ?? []).map((child) => listedPage(child, inArchive ? archive : undefined)),
      })
    );
  }

  const linked = inArchive ? [] : await archivedLinks(page.slug, page.body, archive);
  return textResult(
    await withInstructions(content.spaceKeyOf(page.slug), {
      slug: page.slug,
      id: page.data.id,
      title: page.data.title,
      isFolder: false,
      frontmatter: page.data,
      path: kbRelPath(page.fsPath),
      body: page.body,
      // The headings with the anchors the rendered page actually gives them,
      // so a link to one section does not depend on guessing the slug rule.
      sections: extractSections(page.body),
      // Also parsed out, because `body` shows where each note sits but reading
      // the position out of raw comment syntax is needless work.
      notes: parseNotes(page.body),
      ...(linked.length > 0 && { archivedLinks: linked }),
    })
  );
}

const pageSlugSchema = z
  .string()
  .describe("Page slug, for example engineering/runbooks/deploy. Use an empty string for the home page.");
const pageFormatSchema = z.enum(["parsed", "raw"]).optional().describe("Defaults to parsed.");

registerTool(
  "kb_get_page",
  {
    title: "Get KB Page",
    description:
      "Read a page by slug as parsed Markdown or raw source. The result includes the page's stable `id` — use it to link here with `[[id:<id>]]` so the link survives future moves — and, in `parsed` form, a `sections` array giving every heading with the `anchor` that links to it (`[[id:<id>#<anchor>]]`), plus a `notes` array of the inline notes left on the page, already located for you. " +
      "A page in the archive is not read here: `archivedLinks` lists the links on a page that lead there.",
    inputSchema: {
      slug: pageSlugSchema,
      format: pageFormatSchema,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ slug, format }) => {
    const clean = cleanSlug(slug);
    const archive = await content.archivedIndex();
    if (archive.has(clean)) return errorResult(archivedRefusal(clean), "archived page");
    return readPage(clean, format, archive, false);
  }
);

registerTool(
  "kb_list_notes",
  {
    title: "List KB Notes",
    description:
      "Return the inline notes left on pages, archived pages left out — messages anchored to one specific block of a page's Markdown. Call this to find work waiting in the knowledge base (\"address my notes\"). A `task` note asks for a change to the page; a `remark` is context to read and respect, not act on; a `highlight` only marks a phrase the reader thought worth remembering, carries no text, and is not work — leave it exactly where it is; an `agent` note is one you left yourself, explaining something about the page to whoever reads it next, and is not work either — leave it alone unless it has gone wrong, and take it down with kb_resolve_agent_note rather than by hand. Each note reports the `quote` it was attached to, so you can find the exact text it refers to. Addressing a task means editing the prose AND deleting that note's `<!-- kb25:note ... -->` comment in the same kb_update_page call — a note is resolved by removing it, and git keeps the history. A note is written into the Markdown as `<!-- kb25:note id=... kind=task|remark|highlight|agent ... -->`, anchored directly above the block it refers to. Never delete a note without addressing it, and never leave one you have acted on.",
    inputSchema: {
      slug: z.string().optional().describe("Limit to a single page, by slug."),
      space: z
        .string()
        .optional()
        .describe("Limit to a single space (its top-level folder key, e.g. kb25)."),
      kind: z
        .enum(["task", "remark", "highlight", "agent"])
        .optional()
        .describe("Limit to one kind of note."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe("Maximum notes returned. Defaults to 50."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ slug, space, kind, limit }) => {
    const selectedLimit = limit ?? 50;
    const found = await collectListedNotes("live", { space, slug, kind });
    const payload = {
      space: space ?? null,
      slug: slug ?? null,
      kind: kind ?? null,
      total: found.length,
      notes: found.slice(0, selectedLimit),
    };
    // A slug pins the space more precisely than the `space` argument does.
    const scope = slug !== undefined ? slug : space;
    if (scope) return textResult(await withInstructions(content.spaceKeyOf(scope), payload));
    return textResult({ ...payload, spacesWithInstructions: await instructedSpaces("live") });
  }
);

registerTool(
  "kb_search",
  {
    title: "Search KB",
    description:
      "Search page titles, slugs, tags, summaries, and Markdown body text. Archived pages are left out, and folders, pure containers with no body, too. Each match reports the page's stable `id` for `[[id:<id>]]` linking, and — when the query hit the body under a heading — a `section` giving that heading's anchor, so you can link to the passage itself with `[[id:<id>#<anchor>]]`.",
    inputSchema: {
      query: z.string().min(1).describe("Search query."),
      limit: z.number().int().min(1).max(50).optional().describe("Maximum matches. Defaults to 10."),
      space: z
        .string()
        .optional()
        .describe("Limit search to a single space (its top-level folder key, e.g. kb25)."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ query, limit, space }) => {
    const selectedLimit = limit ?? 10;
    const payload = {
      query,
      limit: selectedLimit,
      space: space ?? null,
      matches: await searchMatches(query, "live", selectedLimit, space),
    };
    if (space) return textResult(await withInstructions(content.spaceKeyOf(space), payload));
    return textResult({ ...payload, spacesWithInstructions: await instructedSpaces("live") });
  }
);

registerTool(
  "kb_create_page",
  {
    title: "Create KB Page",
    description:
      "Create a new page from a title and Markdown body inside a space or page. Write the whole page in this one call, rather than creating it empty and filling it in with kb_update_page. The title becomes the page slug; a leaf-page parent is auto-promoted into a section. Every page must live inside a space, so the parent is required (a space key like `kb25`, or a deeper page slug); use kb_create_space for a new space. Load read_me's `pages` module before writing a page, and `math` or `figures` when it has formulas or figures: they have the rules for what to write, and how to hand the page back.",
    inputSchema: {
      parent: z
        .string()
        .describe("Parent slug — a space key or deeper page, e.g. kb25 or kb25/runbooks. A leaf parent becomes a section. Required; pages cannot be created at the root."),
      title: z.string().min(1).describe("Page title; also slugified into the filename."),
      body: z
        .string()
        .optional()
        .describe("The page's whole Markdown body (without frontmatter), written here in full. Defaults to a heading."),
      tags: z.array(z.string()).optional().describe("Optional frontmatter tags."),
      summary: z.string().optional().describe("Optional frontmatter summary."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ parent, title, body, tags, summary, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(parent ?? "");
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(parent ?? "");
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    const math = checkPageMath(body ?? "");
    if (math.refused) return errorResult(math.refused, "math that won't render");

    try {
      const written = await writes.createPage(parent ?? "", title, math.body, { tags, summary });
      const { mutation } = written;
      return textResult({
        created: true,
        slug: mutation.slug,
        id: mutation.id,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        ...mathFields(math),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_create_folder",
  {
    title: "Create KB Folder",
    description:
      "Create a folder — a pure container — inside a space or page. A folder only holds pages and other folders; it has no body and is not a content page (use kb_create_page for that). Drop items into it with kb_move_page or by creating them under it. A leaf-page parent is auto-promoted into a section. Every folder must live inside a space, so the parent is required; use kb_create_space for a new top-level space.",
    inputSchema: {
      parent: z
        .string()
        .describe("Parent slug — a space key or deeper page, e.g. kb25 or kb25/runbooks. Required; folders cannot be created at the root."),
      title: z.string().min(1).describe("Folder display name; also slugified into the (stable) folder URL."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ parent, title, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(parent ?? "");
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(parent ?? "");
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.createFolder(parent ?? "", title);
      const { mutation } = written;
      return textResult({
        created: true,
        slug: mutation.slug,
        id: mutation.id,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_add_image",
  {
    title: "Add KB Image",
    description:
      "Copy an image file from this machine into a space's `_assets` folder, where the space's gallery shows it, and return the `link` a page shows it by: `![alt text](<link>)`, written into the page with kb_create_page or kb_update_page. The link works on pages of that space only, so add the image to the space of the page that shows it. The file is saved under a lowercase, hyphenated form of its own name, and an image already there is never replaced (a second `plot.png` is saved as `plot-2.png`), so use the `link` this returns rather than one made from the file name. Takes PNG, JPEG, GIF, WebP, AVIF and SVG. To draw an SVG yourself, write it straight into the space with kb_write_asset instead.",
    inputSchema: {
      space: z.string().min(1).describe("Key of the space to add the image to, e.g. kb25."),
      file: z
        .string()
        .min(1)
        .describe("Absolute path of the image file on this machine, e.g. /Users/me/analysis/plot.png. A leading `~/` is the home folder."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ space, file, spaceInstructionsToken }) => {
    const spaceKey = content.spaceKeyOf(space);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const image = await readImageFile(expandHome(file));
      const written = await writes.addImages(spaceKey, [image]);
      const [saved] = written.mutation.saved;
      if (!saved) return errorResult(written.mutation.saveError ?? `Could not save ${image.name}.`, "image not saved");
      return textResult({
        added: true,
        link: `_assets/${saved.path}`,
        path: git.kbRelPath(saved.fsPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_delete_image",
  {
    title: "Delete KB Image",
    description:
      "Permanently delete an image from a space's `_assets` folder. Refused while any page, archived ones included, still links to it: the refusal names those pages, so take the image off them with kb_update_page first, then delete it. Undone only through Git history.",
    inputSchema: {
      space: z.string().min(1).describe("Key of the space the image is in, e.g. kb25."),
      link: z
        .string()
        .min(1)
        .describe("The image's link as that space's pages write it, e.g. `_assets/plot.png` (what kb_add_image returned)."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
  },
  async ({ space, link, spaceInstructionsToken }) => {
    const spaceKey = content.spaceKeyOf(space);
    const rel = /^_assets\/(.+)$/.exec(link.trim())?.[1];
    if (!rel) return errorResult(`Give the image's link as a page writes it, starting with _assets/ (e.g. _assets/plot.png), not ${link}.`, "not an _assets link");

    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.deleteImage(spaceKey, rel);
      if (!written) return errorResult(`There is no image at _assets/${rel} in the space "${spaceKey}".`, "image not found");
      const { mutation } = written;
      if (mutation.linkedFrom.length) {
        const pages = mutation.linkedFrom.map((page) => `${page.slug || "(home page)"} (${page.title})`).join(", ");
        return errorResult(
          `Not deleted: _assets/${mutation.path} is still linked from ${pages}. Take it off ${mutation.linkedFrom.length === 1 ? "that page" : "those pages"} with kb_update_page first, then delete it.`,
          "image still linked from a page"
        );
      }
      return textResult({
        deleted: true,
        link: `_assets/${mutation.path}`,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_write_asset",
  {
    title: "Write KB Asset",
    description:
      "Write a text file into a space's `_assets` folder from its full text, replacing the file of that name if there is one: an HTML widget (`.html`), an SVG drawing (`.svg`) or a CSV table (`.csv`). Returns the `link` a page uses: `![caption](<link>)` shows a widget or a drawing in the page, `[text](<link>)` links a table. To change the file later, read it with kb_get_asset and write it again under the same name; the page needs no edit. The link works on pages of that space only, so write the file into the space of the page that shows it. The name is saved lowercase and hyphenated, so use the `link` this returns. For an image file already on this machine (a PNG, a screenshot), use kb_add_image instead." +
      " Load read_me's `figures` module first: it has the rules an SVG and a widget follow.",
    inputSchema: {
      space: z.string().min(1).describe("Key of the space to write into, e.g. kb25."),
      name: z
        .string()
        .min(1)
        .describe("File name inside `_assets`, named for what it shows and ending in .html, .svg or .csv, e.g. `tcp-handshake.html` or `figures/tcp-handshake.html`."),
      content: z.string().describe("The file's whole text. It replaces what the file held before."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ space, name, content: text, spaceInstructionsToken }) => {
    const spaceKey = content.spaceKeyOf(space);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.writeAsset(spaceKey, name, text);
      const { mutation } = written;
      return textResult({
        written: true,
        created: mutation.created,
        link: `_assets/${mutation.path}`,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_get_asset",
  {
    title: "Get KB Asset",
    description:
      "Read the text of an HTML widget, SVG drawing or CSV table in a space's `_assets` folder, by the link a page uses for it (e.g. `_assets/tcp-handshake.html`), so you can change it and write it back with kb_write_asset. Images other than SVG can't be read this way.",
    inputSchema: {
      space: z.string().min(1).describe("Key of the space the file is in, e.g. kb25."),
      link: z.string().min(1).describe("The file's link as that space's pages write it, e.g. `_assets/tcp-handshake.html`."),
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ space, link }) => {
    const spaceKey = content.spaceKeyOf(space);
    try {
      const asset = await readTextAsset(content, spaceKey, link);
      if (!asset) return errorResult(`There is no file at ${link} in the space "${spaceKey}".`, "file not found");
      return textResult(
        await withInstructions(spaceKey, {
          link: `_assets/${asset.path}`,
          path: git.kbRelPath(asset.fsPath),
          content: asset.text,
        })
      );
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_rename_folder",
  {
    title: "Rename KB Folder",
    description:
      "Change a folder's display name. Only the name changes — the folder's URL slug stays stable (use kb_move_page to relocate it). Applies to folders only; content pages use kb_update_page / kb_rename_page.",
    inputSchema: {
      slug: z.string().min(1).describe("Folder slug, e.g. kb25/runbooks."),
      name: z.string().min(1).describe("New display name for the folder."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, name, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.renameFolder(slug, name);
      if (!written) return errorResult(`Folder not found: ${cleanSlug(slug)}`, "folder not found");
      const { mutation } = written;
      return textResult({
        renamed: true,
        slug: mutation.slug,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_update_page",
  {
    title: "Update KB Page",
    description:
      "Replace a page's entire Markdown source, including frontmatter. The frontmatter must be valid (a title is required), and it must keep the page's existing `id` — that id is what `[[id:<id>]]` links resolve through, so read the current source first with kb_get_page (format: raw) rather than composing frontmatter from scratch. Do not add or reword inline notes as a side effect of an unrelated edit; preserve the ones you were not asked about. To leave an explanation of your own, use kb_add_agent_note rather than writing `<!-- kb25:note ... -->` syntax by hand — a note written by hand gets no id, so nothing can resolve it afterwards. Folders have no body and are rejected — use kb_rename_folder to rename one. Load read_me's `pages` module before changing a page, and `math`, `figures` or `notes` when the change touches formulas, figures or notes: they have the rules for what to write, and how to hand the page back.",
    inputSchema: {
      slug: z.string().describe("Page slug, e.g. engineering/runbooks/deploy."),
      markdown: z.string().describe("Full replacement Markdown source, including YAML frontmatter."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, markdown, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      // The math is the body's; the frontmatter's bytes go through as they
      // came. What the page had before decides which broken math is this
      // write's to answer for.
      const { header, body } = splitFrontmatter(markdown);
      const current = await content.loadRaw(slug);
      const math = checkPageMath(body, {
        previous: current ? splitFrontmatter(current.raw).body : undefined,
        lineOffset: header.split("\n").length - 1,
      });
      if (math.refused) return errorResult(math.refused, "math that won't render");

      const written = await writes.updatePage(slug, header + math.body);
      if (!written) return errorResult(`Page not found: ${cleanSlug(slug) || "(home)"}`, "page not found");
      const { mutation } = written;
      return textResult({
        updated: true,
        slug: mutation.slug,
        path: git.kbRelPath(mutation.fsPath),
        ...commitFields(written),
        // Flagged when the submitted frontmatter dropped or altered the page's
        // stable id and the on-disk one was restored — read before you rewrite.
        ...(mutation.idPreserved && { idPreserved: true }),
        ...mathFields(math),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

/**
 * Write a page body back and commit it, for the two note tools below.
 *
 * The header's bytes are carried across untouched: leaving a note is not an
 * edit to the YAML, and reformatting someone's frontmatter as a side effect of
 * one would be a surprise in the diff.
 */
async function commitNoteWrite(slug: string, header: string, body: string, action: string) {
  const written = await writes.writeNotes(slug, header + body, action);
  if (!written) return null;
  const { mutation } = written;
  return { slug: mutation.slug, path: git.kbRelPath(mutation.fsPath), ...commitFields(written) };
}

registerTool(
  "kb_add_agent_note",
  {
    title: "Leave an Agent Note",
    description:
      "Leave a note of your own on one passage of a page: a short explanation, anchored to the words it is about and shown to the reader in place, in pink, as yours. This is how you say why a page reads the way it does — after an edit whose reason a diff will not show (why a figure changed, what you could not verify, which of two readings you took), or to flag something you noticed and were not asked to change. `quote` is the text to anchor to, copied as a reader sees it: plain words with no Markdown markup, from inside a single paragraph, list, heading, table or code block — kb_get_page returns the source to copy from. A quote that is not found, or that appears in more than one block, is refused rather than guessed at. `text` is required, unlike a human highlight: a pink mark with nothing written on it explains nothing. Leave one note per thing actually worth saying, not one per paragraph — a page fenced in pink marks is one nobody reads. A person can resolve your note but never edit it, so write it to be read once and taken down; take down your own with kb_resolve_agent_note.",
    inputSchema: {
      slug: z.string().describe("Page slug, e.g. engineering/runbooks/deploy."),
      quote: z
        .string()
        .min(1)
        .describe(
          "The passage to anchor the note to, as a reader sees it. Must appear in exactly one block of the page."
        ),
      text: z.string().min(1).describe("The note itself — what the reader should know here."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, quote, text, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const page = await content.loadRaw(slug);
      if (!page) return errorResult(`Page not found: ${cleanSlug(slug) || "(home)"}`, "page not found");
      const { header, body } = splitFrontmatter(page.raw);
      const written = addAgentNote(body, { quote, text, author: NOTE_AUTHOR });
      if (!written.ok) return errorResult(written.error, "note not added");

      // The same note was already on the page — a retried call, most likely. Say
      // where it is and write nothing, rather than leaving two identical marks.
      if (!written.added) {
        return textResult({
          added: false,
          reason: "An identical note is already on that passage.",
          slug: cleanSlug(slug),
          path: git.kbRelPath(page.fsPath),
          noteId: written.note.id,
          quote: written.note.quote,
          ...(await writeToken(spaceKey)),
        });
      }

      const mutation = await commitNoteWrite(slug, header, written.body, "Add note to");
      if (!mutation) return errorResult(`Page not found: ${cleanSlug(slug) || "(home)"}`, "page not found");
      return textResult({
        added: true,
        ...mutation,
        noteId: written.note.id,
        // The quote as stored, which is the page's own text: markup resolved
        // away and punctuation smartened, so it can be found again in the
        // rendered page. It may not be the string that was passed in.
        quote: written.note.quote,
        line: written.note.line,
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_resolve_agent_note",
  {
    title: "Resolve an Agent Note",
    description:
      "Take down one of your own notes by id — one you left that has become wrong, has been answered, or was about text that no longer exists. Only `agent` notes, the ones you wrote: a person's `task` or `remark` is not yours to clear with a tool call. A task is addressed by making the change it asks for AND deleting its `<!-- kb25:note ... -->` comment in the same kb_update_page call, which is deliberately the only way to close one. kb_list_notes with kind: agent reports the ids. Resolving deletes the note outright; git keeps it.",
    inputSchema: {
      slug: z.string().describe("Page slug the note sits on."),
      noteId: z.string().min(1).describe("The note's `id`, as reported by kb_list_notes."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, noteId, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const page = await content.loadRaw(slug);
      if (!page) return errorResult(`Page not found: ${cleanSlug(slug) || "(home)"}`, "page not found");
      const { header, body } = splitFrontmatter(page.raw);
      const written = resolveAgentNote(body, noteId);
      if (!written.ok) return errorResult(written.error, "note not resolved");

      const mutation = await commitNoteWrite(slug, header, written.body, "Resolve note on");
      if (!mutation) return errorResult(`Page not found: ${cleanSlug(slug) || "(home)"}`, "page not found");
      return textResult({
        resolved: true,
        ...mutation,
        noteId: written.note.id,
        quote: written.note.quote,
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

/**
 * The archive's own tools. The everyday ones see live pages alone, so that an
 * agent being thorough, or whose search came back thin, cannot widen into
 * pages that were put away because they no longer hold (feedback #135). These
 * are the way in for work that is about the archive, and their descriptions
 * and read_me's `archive` module say when that is.
 */
const ARCHIVE_ONLY =
  "Only for a request about the archive itself (finding an old page the person asks for, restoring one, cleaning up the archive), never to widen ordinary work or a search that came up short; load read_me's `archive` module first. ";

const archiveSpaceSchema = z
  .string()
  .optional()
  .describe("Limit to a single space (its top-level folder key, e.g. kb25).");

registerTool(
  "kb_list_archive",
  {
    title: "List the KB's Archive",
    description:
      ARCHIVE_ONLY +
      "Return the pages in the archive: archived ones, and whatever an archived page, folder or space holds. They come in a tree under the live pages that place them, each page in the archive marked `archived: true`. Pass `space` for one space's archive.",
    inputSchema: {
      space: archiveSpaceSchema,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ space }) => {
    const payload = { space: space ?? null, pages: await listArchive(space) };
    if (space) return textResult(await withInstructions(content.spaceKeyOf(space), payload));
    return textResult({ ...payload, spacesWithInstructions: await instructedSpaces("all") });
  }
);

registerTool(
  "kb_search_archive",
  {
    title: "Search the KB's Archive",
    description:
      ARCHIVE_ONLY +
      "Search the pages in the archive as kb_search searches the live ones: titles, slugs, tags, summaries and body text, with each match's `id` and, for a body hit, its `section`.",
    inputSchema: {
      query: z.string().min(1).describe("Search query."),
      limit: z.number().int().min(1).max(50).optional().describe("Maximum matches. Defaults to 10."),
      space: archiveSpaceSchema,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ query, limit, space }) => {
    const selectedLimit = limit ?? 10;
    const payload = {
      query,
      limit: selectedLimit,
      space: space ?? null,
      matches: await searchMatches(query, "archived", selectedLimit, space),
    };
    if (space) return textResult(await withInstructions(content.spaceKeyOf(space), payload));
    return textResult({ ...payload, spacesWithInstructions: await instructedSpaces("all") });
  }
);

registerTool(
  "kb_get_archived_page",
  {
    title: "Get Archived KB Page",
    description:
      ARCHIVE_ONLY +
      "Read a page in the archive by slug, as kb_get_page reads a live one: parsed Markdown or raw source, with its `id`, `sections` and `notes`.",
    inputSchema: {
      slug: pageSlugSchema,
      format: pageFormatSchema,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  async ({ slug, format }) => {
    const clean = cleanSlug(slug);
    const archive = await content.archivedIndex();
    if (!archive.has(clean)) {
      if (!(await content.resolve(clean))) return errorResult(`Page not found: ${clean || "(home)"}`, "page not found");
      return errorResult(`${clean || "The home page"} is not in the archive: read it with kb_get_page.`, "page not in the archive");
    }
    return readPage(clean, format, archive, true);
  }
);

registerTool(
  "kb_archive_page",
  {
    title: "Archive KB Page",
    description:
      "Archive a page (or an entire section subtree). Archiving sets frontmatter flags rather than deleting; it is reversible with kb_restore_page.",
    inputSchema: {
      slug: z.string().min(1).describe("Page or section slug to archive."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.setArchived(slug, true);
      if (!written) return errorResult(`Page not found: ${cleanSlug(slug)}`, "page not found");
      const { mutation } = written;
      return textResult({
        archived: true,
        slug: mutation.slug,
        isSection: mutation.isSection,
        changed: mutation.changedFsPaths.map(git.kbRelPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_restore_page",
  {
    title: "Restore KB Page",
    description: "Restore a previously archived page (or section subtree), clearing its archived frontmatter flags.",
    inputSchema: {
      slug: z.string().min(1).describe("Page or section slug to restore."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.setArchived(slug, false);
      if (!written) return errorResult(`Page not found: ${cleanSlug(slug)}`, "page not found");
      const { mutation } = written;
      return textResult({
        restored: true,
        slug: mutation.slug,
        isSection: mutation.isSection,
        changed: mutation.changedFsPaths.map(git.kbRelPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_move_page",
  {
    title: "Move KB Page",
    description:
      "Move or rename a page or section under a new parent. A leaf destination is converted into a section. The slug changes to reflect the new location.",
    inputSchema: {
      sourceSlug: z.string().min(1).describe("Slug of the page or section to move."),
      targetParent: z
        .string()
        .optional()
        .describe("Destination parent slug. Omit or use an empty string to move to the root."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ sourceSlug, targetParent, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(sourceSlug);
    if (refused) return refused;
    const refusedTarget = refuseInstructionsPath(targetParent ?? "");
    if (refusedTarget) return refusedTarget;

    const spaceKey = content.spaceKeyOf(sourceSlug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.movePage(sourceSlug, targetParent || null);
      if (!written) return errorResult(`Page not found: ${cleanSlug(sourceSlug)}`, "page not found");
      const { mutation } = written;
      return textResult({
        moved: true,
        oldSlug: mutation.oldSlug,
        newSlug: mutation.newSlug,
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_rename_page",
  {
    title: "Rename KB Page",
    description:
      "Change a page's URL slug — its last path segment — while keeping it in the same parent. Re-parent with kb_move_page instead. Collisions are auto-suffixed (e.g. notes -> notes-2).",
    inputSchema: {
      slug: z.string().min(1).describe("Current page or section slug."),
      newName: z.string().min(1).describe("New last path segment; slugified to be URL-safe."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ slug, newName, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.renamePage(slug, newName);
      if (!written) return errorResult(`Page not found: ${cleanSlug(slug)}`, "page not found");
      const { mutation } = written;
      if (mutation.newSlug === mutation.oldSlug) {
        return textResult({ renamed: false, slug: mutation.oldSlug, note: "Slug unchanged." });
      }
      return textResult({
        renamed: true,
        oldSlug: mutation.oldSlug,
        newSlug: mutation.newSlug,
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_delete_page",
  {
    title: "Delete KB Page",
    description:
      "Permanently delete a page, or an entire section subtree, from the knowledge base. This cannot be undone except via Git history; prefer kb_archive_page when in doubt.",
    inputSchema: {
      slug: z.string().min(1).describe("Page or section slug to delete."),
      spaceInstructionsToken: instructionTokenSchema,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
  },
  async ({ slug, spaceInstructionsToken }) => {
    const refused = refuseInstructionsPath(slug);
    if (refused) return refused;

    const spaceKey = content.spaceKeyOf(slug);
    const gate = await gateWrite(spaceKey, spaceInstructionsToken);
    if (gate) return gate;

    try {
      const written = await writes.deletePage(slug);
      if (!written) return errorResult(`Page not found: ${cleanSlug(slug)}`, "page not found");
      const { mutation } = written;
      return textResult({
        deleted: true,
        slug: mutation.slug,
        isSection: mutation.isSection,
        deletedPaths: mutation.deletedFsPaths.map(git.kbRelPath),
        ...commitFields(written),
        ...(await writeToken(spaceKey)),
      });
    } catch (err) {
      return failedResult(err);
    }
  }
);

registerTool(
  "kb_create_space",
  {
    title: "Create KB Space",
    description:
      "Create a new space: a top-level container with its own index.md home page. The title is slugified into the space key.",
    inputSchema: {
      title: z.string().min(1).describe("Space title; also slugified into the space key."),
    },
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
    },
  },
  async ({ title }) => {
    try {
      const written = await writes.createSpace(title);
      const { mutation } = written;
      return textResult({ created: true, slug: mutation.slug, id: mutation.id, path: git.kbRelPath(mutation.fsPath), ...commitFields(written) });
    } catch (err) {
      return failedResult(err);
    }
  }
);

/**
 * The person's commands: MCP prompts, which a client offers the person by
 * name (in the Claude app, the + menu; in Claude Code,
 * `/mcp__crescent__write-up`) and which the model cannot call. They are
 * prompts rather than a skill for the reason crescent ships no skill: every
 * client of this server gets them, and every update replaces them (feedback
 * #43). Each one only says what the person wants; how to write a page is
 * read_me's `pages` module, which the message sends the agent to.
 *
 * write-up's topic is optional because Claude Code splits what follows the
 * command on whitespace, one word per argument, and drops what is left over:
 * a topic typed there would arrive as its first word. Run without one,
 * write-up turns on writing pages for the rest of the conversation, so the
 * person runs the command and then asks as usual; write-up-off turns it off.
 * The Claude app asks for each argument in a field of its own, so a topic
 * typed there arrives whole and is written up on its own.
 */
const WRITE_UP_HOW =
  "Before writing, call crescent's read_me with the `pages` module, and any other module the page needs, and follow it: file the page beside similar ones, write it in one kb_create_page call, and hand it back the way that module says.";

server.registerPrompt(
  "write-up",
  {
    title: "Write up in crescent",
    description:
      "Have Claude answer by writing a page in crescent instead of in the chat. Give a topic to write up just that. Leave it out to have every question after this written up as a page, until you run write-up-off.",
    argsSchema: {
      topic: z
        .string()
        .optional()
        .describe("What to write up: a question or a topic. Leave it out to write up each question you ask after this."),
    },
  },
  ({ topic }) => {
    const subject = topic?.trim();
    const text = subject
      ? `Write this up as a page in my crescent knowledge base instead of answering in the chat:\n\n${subject}\n\n${WRITE_UP_HOW}`
      : "From now on in this conversation, answer each question I ask by writing it up as a page in my crescent knowledge base instead of answering in the chat, until I ask for answers in the chat again. " +
        `${WRITE_UP_HOW}\n\nFor now, reply in one line that you'll write my questions up as pages, and wait for my first question.`;
    return { messages: [{ role: "user", content: { type: "text", text } }] };
  }
);

server.registerPrompt(
  "write-up-off",
  {
    title: "Answer in the chat again",
    description: "Turn write-up off: Claude answers your questions in the chat again, and writes a page only when you ask for one.",
  },
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: "Stop writing my questions up as crescent pages: answer them in the chat again, and write a page only when I ask for one. Reply in one line that you will.",
        },
      },
    ],
  })
);

server.registerResource(
  "kb_page",
  new ResourceTemplate("kb://page/{+slug}", {
    list: async () => {
      const nodes = flatten(await content.tree("live"));
      return {
        resources: nodes.map((node) => ({
          uri: pageUri(node.slug),
          name: node.slug,
          title: node.title,
          description: "Knowledge-base page",
          mimeType: "text/markdown",
        })),
      };
    },
    complete: {
      slug: async (value) => {
        const nodes = flatten(await content.tree("live"));
        return nodes
          .map((node) => node.slug)
          .filter((slug) => slug.startsWith(value))
          .slice(0, 50);
      },
    },
  }),
  {
    title: "KB Page",
    description: "Markdown content for a knowledge-base page.",
    mimeType: "text/markdown",
  },
  async (uri, variables) => {
    const variable = variables.slug;
    const slug = cleanSlug(Array.isArray(variable) ? variable.join("/") : variable);
    // Live pages only, as the everyday tools: the archive has tools of its own.
    if ((await content.archivedIndex()).has(slug)) throw new Error(archivedRefusal(slug));
    const page = await content.loadRaw(slug);
    if (!page) {
      throw new Error(`Page not found: ${slug || "(home)"}`);
    }

    return {
      contents: [
        {
          uri: uri.toString(),
          mimeType: "text/markdown",
          text: page.raw,
        },
      ],
    };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`kb25 MCP server running on stdio; KB_DIR=${KB_DIR}`);
  // Pull *after* connecting, never before: MCP clients enforce a startup timeout
  // (10s by default per kb25/install-mcp-on-new-machine.md), and blocking that on
  // a network round-trip could stop the server coming up at all. A slightly stale
  // first tool call is the cheaper failure.
  void sync?.pullAll();
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  console.error(message);
  process.exit(1);
});
